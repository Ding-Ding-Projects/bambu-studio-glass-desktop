// The parts of the Workspace page that need no page: the cleaner every piece of rich text goes
// through, word counts, the G-code editors' fields and their starting points, and the dock layout
// record. workspace.js uses them in the browser, and the tests load this same file in Node, so what
// is tested is what visitors run.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  // ---------------------------------------------------------------- rich text cleaner
  // Every note, every paste and every restore goes through cleanHtml. It keeps a short list of
  // tags, keeps only safe links, drops scripts and styles with what is inside them, and closes
  // whatever it opened, so stored text can never run code or break the page around it.
  const KEEP = { p: 'p', div: 'p', h1: 'h1', h2: 'h2', h3: 'h3', h4: 'h3', h5: 'h3', h6: 'h3', strong: 'strong', b: 'strong', em: 'em', i: 'em', u: 'u', ul: 'ul', ol: 'ol', li: 'li', a: 'a', blockquote: 'blockquote', code: 'code', pre: 'pre', table: 'table', thead: 'thead', tbody: 'tbody', tr: 'tr', th: 'th', td: 'td', br: 'br' };
  const DROP = new Set(['script', 'style', 'iframe', 'object', 'embed', 'template', 'svg', 'math', 'noscript', 'title', 'head', 'textarea', 'select', 'button', 'canvas', 'video', 'audio', 'form', 'frameset', 'frame', 'xml', 'meta', 'link']);
  const VOID = new Set(['br', 'img', 'hr', 'input', 'meta', 'link', 'source', 'wbr', 'col', 'area', 'base', 'embed', 'param', 'track']);
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', deg: '°', times: '×', copy: '©' };
  function decode(s) {
    return s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, e) => {
      if (e[0] === '#') {
        const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return n > 0 && n < 0x110000 && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
      }
      return ENT[e.toLowerCase()] ?? m;
    });
  }
  const escText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const escAttr = (s) => escText(s).replace(/"/g, '&quot;');
  /** A link a note may keep: web addresses, mail and places on the same page. */
  function safeHref(raw) {
    const h = decode(String(raw || '')).replace(/[\u0000- \u007f]+/g, '');
    if (/^https?:\/\/[^\s]+$/i.test(h) || /^mailto:[^\s]+$/i.test(h) || /^#[\w-]*$/.test(h)) return h;
    return '';
  }
  const BLOCK = new Set(['p', 'h1', 'h2', 'h3', 'ul', 'ol', 'blockquote', 'pre', 'table']);
  /** Clean rich text. Returns HTML holding only the kept tags, at most `max` characters of text. */
  function cleanHtml(html, max = 200000) {
    const src = String(html ?? '').replace(/<!--[\s\S]*?(-->|$)/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '').replace(/<![^>]*>|<\?[^>]*>/g, '');
    const out = [];
    const stack = [];
    let dropping = null;
    let text = 0;
    const re = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)|(<)/g;
    let m;
    const close = (tag) => {
      const at = stack.lastIndexOf(tag);
      if (at < 0) return;
      while (stack.length > at) out.push(`</${stack.pop()}>`);
    };
    while ((m = re.exec(src))) {
      if (m[4] !== undefined || m[5] !== undefined) {
        if (dropping) continue;
        let t = decode(m[4] ?? '<');
        if (text + t.length > max) t = t.slice(0, Math.max(0, max - text));
        text += t.length;
        if (t) out.push(escText(t));
        continue;
      }
      const shut = m[1] === '/';
      const name = m[2].toLowerCase();
      if (dropping) { if (shut && name === dropping) dropping = null; continue; }
      if (DROP.has(name)) { if (!shut && !VOID.has(name) && !/\/\s*$/.test(m[3])) dropping = name; continue; }
      const tag = KEEP[name];
      if (!tag) continue;
      if (tag === 'br') { if (!shut) out.push('<br>'); continue; }
      if (shut) { close(tag); continue; }
      // a block never sits inside a paragraph or a heading: close those first
      if (BLOCK.has(tag) || tag === 'li') for (const t of ['p', 'h1', 'h2', 'h3']) if (stack.includes(t)) close(t);
      if (tag === 'li' && stack[stack.length - 1] === 'li') close('li');
      if (['tr'].includes(tag) && stack.includes('tr')) close('tr');
      if (['td', 'th'].includes(tag)) { if (stack.includes('td')) close('td'); if (stack.includes('th')) close('th'); }
      if (tag === 'a') {
        if (stack.includes('a')) close('a');
        const hm = /\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(m[3]);
        const href = safeHref(hm ? (hm[2] ?? hm[3] ?? hm[4]) : '');
        if (!href) continue;
        out.push(`<a href="${escAttr(href)}"${href.startsWith('#') ? '' : ' rel="noopener noreferrer" target="_blank"'}>`);
        stack.push('a');
        continue;
      }
      out.push(`<${tag}>`);
      stack.push(tag);
      if (stack.length > 40) close(stack[0]);
    }
    while (stack.length) out.push(`</${stack.pop()}>`);
    return out.join('').replace(/<(p|h1|h2|h3|li|strong|em|u|code|blockquote|a)( [^>]*)?><\/\1>/g, '');
  }
  /** The text of rich text, with a line break after each block. */
  function htmlText(html) {
    return decode(String(html || '').replace(/<br>/g, '\n').replace(/<\/(p|h1|h2|h3|li|tr|blockquote|pre)>/g, '\n').replace(/<\/t[dh]>/g, '\t').replace(/<[^>]+>/g, ''))
      .replace(/\t\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  const words = (html) => (htmlText(html).match(/[\p{L}\p{N}][\p{L}\p{N}'’.\-]*/gu) || []).length;

  // ---------------------------------------------------------------- notes
  const NOTE_MAX = 60;
  const TITLE_MAX = 80;
  const cleanTitle = (t) => String(t ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX);
  /** Read saved notes strictly: anything odd is left out. */
  function cleanNotes(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const n of list) {
      if (!n || typeof n !== 'object' || typeof n.id !== 'string' || !/^[a-z0-9]{4,24}$/.test(n.id) || seen.has(n.id)) continue;
      seen.add(n.id);
      const versions = Array.isArray(n.versions) ? n.versions.filter((v) => v && typeof v.html === 'string' && Number.isFinite(v.at)).slice(-12).map((v) => ({ at: v.at, html: cleanHtml(v.html), why: cleanTitle(v.why) })) : [];
      out.push({ id: n.id, title: cleanTitle(n.title) || 'Untitled note', html: cleanHtml(n.html), edited: Number.isFinite(n.edited) ? n.edited : 0, versions });
      if (out.length >= NOTE_MAX) break;
    }
    return out;
  }
  /** Starting points for a note that opens empty. Plain notes, nothing from another machine. */
  const NOTE_STARTS = [
    { id: 'print', title: 'Print notes', icon: 'print', sum: 'A heading, what each plate holds, settings to remember and a small table.', html: '<h2>Print notes</h2><p>Plate 1 holds </p><ul><li>Dry the Ink before the print.</li><li>Check the first layer.</li></ul><table><thead><tr><th>Plate</th><th>Ink</th><th>Layer</th></tr></thead><tbody><tr><td>Plate 1</td><td>PLA Basic</td><td>0.20 mm</td></tr></tbody></table>' },
    { id: 'calibration', title: 'Calibration log', icon: 'target', sum: 'A dated line for each calibration and what it changed.', html: '<h2>Calibration log</h2><ol><li><strong>Flow:</strong> </li><li><strong>Pressure advance:</strong> </li><li><strong>Max volumetric speed:</strong> </li></ol>' },
    { id: 'steps', title: 'Assembly steps', icon: 'steps', sum: 'Numbered steps with room for what each part needs.', html: '<h2>Assembly steps</h2><ol><li>Lay out the parts from each plate.</li><li>Put the parts together in order.</li><li>Check that every moving part moves freely.</li></ol>' },
    { id: 'checklist', title: 'Shipping checklist', icon: 'checklist', sum: 'A bulleted list to tick through before a box goes out.', html: '<h2>Shipping checklist</h2><ul><li>Every part printed and checked</li><li>Spare parts in the bag</li><li>Note for the customer</li></ul>' },
  ];

  // ---------------------------------------------------------------- G-code editors
  // The fields are the printer preset's own keys in Bambu Studio's profiles.
  const GCODE_FIELDS = [
    { key: 'machine_start_gcode', label: 'Machine start G-code', desc: 'Runs once before the first layer: homing, bed levelling, heating and the purge line.' },
    { key: 'machine_end_gcode', label: 'Machine end G-code', desc: 'Runs once after the last layer: lifting the nozzle, cooling and parking.' },
    { key: 'before_layer_change_gcode', label: 'Before layer change G-code', desc: 'Runs right before the Z move of every layer.' },
    { key: 'layer_change_gcode', label: 'Layer change G-code', desc: 'Runs right after the Z move of every layer.' },
    { key: 'change_filament_gcode', label: 'Change Ink G-code', desc: 'Runs when a print changes to another Ink.' },
    { key: 'machine_pause_gcode', label: 'Pause G-code', desc: 'Runs where a pause is placed on a layer.' },
    { key: 'time_lapse_gcode', label: 'Timelapse G-code', desc: 'Runs at each layer when a timelapse is recorded.' },
  ];
  const lines = (t) => (String(t || '').trim() ? String(t).replace(/\n+$/, '').split('\n').length : 0);
  /**
   * Follow a profile's inherits chain. files maps a profile's name to its parsed JSON.
   * Returns { values, from }: each key's value and the name of the profile that set it.
   */
  function resolveProfile(name, files) {
    const chain = [];
    const seen = new Set();
    let at = name;
    while (at && files[at] && !seen.has(at)) { seen.add(at); chain.unshift(at); at = files[at].inherits; }
    const values = {};
    const from = {};
    for (const n of chain) for (const [k, v] of Object.entries(files[n])) { if (k === 'inherits' || k === 'name') continue; values[k] = v; from[k] = n; }
    return { values, from, chain };
  }
  /**
   * Starting points for an empty G-code editor, built only from the printer defaults and the
   * pause template. printers: [{ id, name, values, from, file }]. Returns cards in the board's order.
   */
  function startingPoints(field, printerId, printers) {
    const me = printers.find((p) => p.id === printerId) || printers[0];
    const label = (GCODE_FIELDS.find((f) => f.key === field) || { label: field }).label;
    const def = String(me.values[field] ?? '');
    const out = [];
    out.push({ id: 'default', title: 'Printer default', text: def, sum: def ? `Exactly the ${lines(def)} lines Reset to defaults writes for ${label}.` : `The ${me.name} default for ${label} is empty too, so Reset to defaults leaves it empty.`, foot: 'Sets nothing else', empty: !def });
    for (const p of printers) {
      if (p.id === me.id) continue;
      const t = String(p.values[field] ?? '');
      if (!t || t === def || out.some((o) => o.text === t)) continue;
      out.push({ id: `printer:${p.id}`, title: `Printer default, ${p.name.replace(/^Bambu Lab /, '')}`, text: t, sum: `The same command block from the ${p.name} preset.`, foot: 'Sets nothing else' });
      break;
    }
    if (field === 'layer_change_gcode' || field === 'before_layer_change_gcode') {
      const pause = String(me.values.machine_pause_gcode || 'M400 U1');
      const t = `${def ? def.replace(/\n+$/, '') + '\n' : ''}{if layer_num == 42}\n${pause}\n{endif}`;
      out.push({ id: 'pause', title: 'Template: pause at a layer', text: t, sum: `${def ? 'The printer default plus a' : 'A'} pause at layer 42 from the pause template.`, foot: 'Change 42 after applying' });
    }
    const f = GCODE_FIELDS.find((x) => x.key === field);
    out.push({ id: 'comment', title: 'Comment header', text: `; ${label}\n; ${f ? f.desc : ''}`.trim(), sum: 'Two comment lines that say what this editor is for.', foot: 'Runs no commands' });
    return out;
  }
  /** Saved G-code edits: { printerId: { field: text } }, only known printers and fields. */
  // Printer comments name the hardware in the house words. Only the text after ';' changes, so every
  // command and {placeholder} reaches the printer exactly as the preset wrote it.
  function shownGcode(text) {
    return String(text).split('\n').map((line) => {
      const at = line.indexOf(';');
      if (at < 0) return line;
      const note = line.slice(at).replace(/\bAMS\b/g, 'Ink Dispenser').replace(/\b([Ff])ilaments\b/g, (m, f) => (f === 'F' ? 'Inks' : 'inks')).replace(/\b([Ff])ilament\b/g, (m, f) => (f === 'F' ? 'Ink' : 'ink'));
      return line.slice(0, at) + note;
    }).join('\n');
  }

  function cleanGcode(rec, printerIds) {
    const out = {};
    if (!rec || typeof rec !== 'object') return out;
    for (const id of printerIds) {
      const r = rec[id];
      if (!r || typeof r !== 'object') continue;
      for (const f of GCODE_FIELDS) if (typeof r[f.key] === 'string') (out[id] = out[id] || {})[f.key] = r[f.key].replace(/\r\n?/g, '\n').slice(0, 40000);
    }
    return out;
  }

  // ---------------------------------------------------------------- dock layout
  // Four places to dock (left, centre, right and below the centre) and floating windows.
  // Every panel is in exactly one place, or closed.
  const PLACES = ['left', 'center', 'right', 'bottom'];
  const PANELS = ['notes', 'editors', 'note', 'gcode', 'settings', 'history', 'outline'];
  const DEFAULT_LAYOUT = {
    places: { left: { tabs: ['notes', 'editors'], active: 'notes' }, center: { tabs: ['note', 'gcode'], active: 'note' }, right: { tabs: ['settings', 'history'], active: 'settings' }, bottom: { tabs: ['outline'], active: 'outline' } },
    floats: [], closed: [], sizes: { left: 300, right: 320, bottom: 210 },
  };
  const SIZE = { left: [220, 520], right: [240, 560], bottom: [140, 480] };
  const copy = (x) => JSON.parse(JSON.stringify(x));
  function cleanLayout(l, panels = PANELS) {
    const out = { places: {}, floats: [], closed: [], sizes: {} };
    const used = new Set();
    const take = (id) => typeof id === 'string' && panels.includes(id) && !used.has(id) && (used.add(id), true);
    const src = l && typeof l === 'object' ? l : DEFAULT_LAYOUT;
    for (const p of PLACES) {
      const g = src.places && src.places[p];
      const tabs = Array.isArray(g?.tabs) ? g.tabs.filter(take) : [];
      out.places[p] = { tabs, active: tabs.includes(g?.active) ? g.active : tabs[0] || null };
    }
    for (const f of Array.isArray(src.floats) ? src.floats : []) {
      if (!f || !take(f.id)) continue;
      out.floats.push({ id: f.id, x: clamp(Number(f.x) || 0, 0, 4000), y: clamp(Number(f.y) || 0, 0, 4000), w: clamp(Number(f.w) || 300, 220, 900), h: clamp(Number(f.h) || 240, 160, 900) });
      if (out.floats.length >= 4) break;
    }
    for (const id of Array.isArray(src.closed) ? src.closed : []) if (take(id)) out.closed.push(id);
    // a panel the record forgot goes back where the default keeps it
    for (const id of panels) {
      if (used.has(id)) continue;
      const home = PLACES.find((p) => DEFAULT_LAYOUT.places[p].tabs.includes(id)) || 'center';
      out.places[home].tabs.push(id); used.add(id);
      if (!out.places[home].active) out.places[home].active = id;
    }
    for (const p of ['left', 'right', 'bottom']) out.sizes[p] = clamp(Number(src.sizes?.[p]) || DEFAULT_LAYOUT.sizes[p], SIZE[p][0], SIZE[p][1]);
    return out;
  }
  /** Where a panel is now: a place, 'float' or 'closed'. */
  function whereIs(l, id) {
    for (const p of PLACES) if (l.places[p].tabs.includes(id)) return p;
    if (l.floats.some((f) => f.id === id)) return 'float';
    return l.closed.includes(id) ? 'closed' : null;
  }
  function lift(l, id) {
    for (const p of PLACES) {
      const g = l.places[p];
      const at = g.tabs.indexOf(id);
      if (at < 0) continue;
      g.tabs.splice(at, 1);
      if (g.active === id) g.active = g.tabs[Math.min(at, g.tabs.length - 1)] || null;
    }
    l.floats = l.floats.filter((f) => f.id !== id);
    l.closed = l.closed.filter((x) => x !== id);
  }
  /** Move a panel to a place, to float (with a box) or closed. Returns a new layout. */
  function movePanel(layout, id, to, box = {}) {
    const l = copy(layout);
    if (!PANELS.includes(id) && whereIs(l, id) === null) return l;
    lift(l, id);
    if (PLACES.includes(to)) { l.places[to].tabs.push(id); l.places[to].active = id; }
    else if (to === 'float') {
      if (l.floats.length >= 4) { const f = l.floats.shift(); l.places.center.tabs.push(f.id); }
      l.floats.push({ id, x: clamp(Number(box.x) || 80, 0, 4000), y: clamp(Number(box.y) || 60, 0, 4000), w: clamp(Number(box.w) || 320, 220, 900), h: clamp(Number(box.h) || 260, 160, 900) });
    } else l.closed.push(id);
    return l;
  }
  /** Put a panel before another in the same or another place (a tab dropped on a tab). */
  function placeBefore(layout, id, before) {
    const to = whereIs(layout, before);
    if (!PLACES.includes(to) || id === before) return copy(layout);
    const l = copy(layout);
    lift(l, id);
    const g = l.places[to];
    g.tabs.splice(g.tabs.indexOf(before), 0, id);
    g.active = id;
    return l;
  }
  const setActive = (layout, id) => { const l = copy(layout); const p = whereIs(l, id); if (PLACES.includes(p)) l.places[p].active = id; return l; };
  const setSize = (layout, place, px) => { const l = copy(layout); if (SIZE[place]) l.sizes[place] = clamp(Math.round(px), SIZE[place][0], SIZE[place][1]); return l; };
  /** Saved layouts by name, at most 8; Default is the built-in one and cannot be overwritten. */
  function cleanLayouts(rec) {
    const out = {};
    if (!rec || typeof rec !== 'object') return out;
    for (const [k, v] of Object.entries(rec)) {
      const name = cleanTitle(k).slice(0, 40);
      if (!name || name === 'Default' || Object.keys(out).length >= 8) continue;
      out[name] = cleanLayout(v);
    }
    return out;
  }

  const api = Object.freeze({ cleanHtml, htmlText, words, safeHref, decode, cleanTitle, cleanNotes, NOTE_STARTS, NOTE_MAX, GCODE_FIELDS, lines, resolveProfile, startingPoints, cleanGcode, shownGcode, PLACES, PANELS, DEFAULT_LAYOUT, cleanLayout, whereIs, movePanel, placeBefore, setActive, setSize, cleanLayouts });
  if (typeof module === 'object' && module.exports) module.exports = api;
  (typeof window !== 'undefined' ? window : globalThis).BSG_WS_CORE = api;
})();
