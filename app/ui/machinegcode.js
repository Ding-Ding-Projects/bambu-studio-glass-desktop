// The Machine G-code page: the printer preset's G-code fields with search, an editor for each, and
// starting points when a field is empty (the printer default, the same field from another printer,
// a pause template and a plain comment). Undo, Reset to defaults and Clear editor; a local history.
// Edits are kept per printer on this computer and go with every slice on that printer.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const G = window.BsgGcode;
  const P = window.BsgPrepare;
  const el = Kit.el;
  const root = document.getElementById('ws-gcode');
  const STORE_KEY = 'bsg.machineGcode';
  const HISTORY_KEY = 'bsg.machineGcode.history';

  const st = {
    full: false, vendor: 'BBL', printer: '', printers: [], preset: {}, others: [], key: G.FIELDS[0].key,
    writing: false, undo: [], readError: '', typedAt: 0, typedKey: '',
  };
  const cache = new Map();
  const label = (name) => (P ? P.printerLabel(name) : name);
  const short = (name) => label(name).replace(/, (\d+(?:\.\d+)?) mm nozzle$/, ' $1 nozzle');
  const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  const when = (t) => {
    const d = new Date(t), now = new Date();
    if (d.toDateString() === now.toDateString()) return `Today, ${clock(t)}`;
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return `Yesterday, ${clock(t)}`;
    return `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${clock(t)}`;
  };
  const readJson = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; } catch { return fallback; } };
  const writeJson = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };
  const store = () => G.tidyStore(readJson(STORE_KEY, {}));
  const editsFor = (printer) => store().printers[printer] || {};
  function saveEdit(printer, key, value) {
    const s = store();
    const mine = { ...(s.printers[printer] || {}) };
    if (value === undefined) delete mine[key]; else mine[key] = G.normal(value);
    if (Object.keys(mine).length) s.printers[printer] = mine; else delete s.printers[printer];
    if (!writeJson(STORE_KEY, s)) Kit.toast('This computer has no room left to keep the G-code edit.', { error: true });
  }
  const history = () => (Array.isArray(readJson(HISTORY_KEY, [])) ? readJson(HISTORY_KEY, []) : []);
  const remember = (text) => { writeJson(HISTORY_KEY, G.pushHistory(history(), { at: Date.now(), text })); drawHistory(); };
  const fieldNow = () => G.field(st.key);
  const valueNow = () => G.current(st.key, st.preset, editsFor(st.printer));

  // ---------- Left: the fields ----------
  const sub = el('p', { class: 'g-cap' });
  const find = Kit.search({ label: 'Search G-code fields', placeholder: 'Search fields', onChange: () => drawList() });
  const list = el('div', { class: 'g-gc-list', role: 'listbox', 'aria-label': 'G-code fields' });
  const none = el('p', { class: 'g-cap g-gc-none', text: 'No field matches.' });
  const left = el('section', { class: 'g-glass g-gc-left', dataset: { g: 'panel' } },
    el('h2', { text: 'Machine G-code' }), sub, find.el, list, none);
  function drawList() {
    const m = find.matcher();
    const edits = editsFor(st.printer);
    const shown = G.FIELDS.filter((f) => m.empty || m.test(`${f.label}\n${f.about}\n${f.key}\n${G.current(f.key, st.preset, edits)}`));
    list.replaceChildren(...shown.map((f, n) => {
      const v = G.current(f.key, st.preset, edits);
      const on = f.key === st.key;
      const edited = G.changed(f.key, st.preset, edits);
      return el('button', { type: 'button', role: 'option', 'aria-selected': String(on), class: `g-gc-item${on ? ' is-on' : ''}`, style: { animationDelay: `${n * 40}ms` },
        onclick: () => pick(f.key) },
      Kit.icon('code', 20), el('b', { class: 'g-grow', text: f.short, title: f.label }),
      edited ? el('i', { class: 'g-gc-dot', title: 'Changed from the printer preset', 'aria-label': 'Changed' }) : null,
      el('span', { class: `g-gc-count${G.isEmpty(v) ? ' is-empty' : ''}`, text: G.countLabel(v) }));
    }));
    none.hidden = shown.length > 0;
  }

  // ---------- Centre: one field ----------
  const title = el('h1');
  const about = el('p', { class: 'g-cap' });
  const badge = el('span', { class: 'g-gc-badge' });
  const undoBtn = el('button', { type: 'button', class: 'g-btn is-tonal g-gc-undo', onclick: () => undo() }, Kit.icon('undo', 18), 'Undo');
  const resetBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => resetField() }, Kit.icon('refresh', 18), 'Reset to defaults');
  const clearBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => clearField() }, Kit.icon('x', 18), 'Clear editor');
  const bar = el('div', { class: 'g-gc-bar' }, undoBtn, el('span', { class: 'g-kbd', text: 'Ctrl+Z' }), el('span', { class: 'g-spacer' }), resetBtn, clearBtn);
  const code = el('textarea', { class: 'g-gc-code', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'G-code', wrap: 'off' });
  const gutter = el('div', { class: 'g-gc-gutter', 'aria-hidden': 'true' });
  const editor = el('div', { class: 'g-gc-editor' }, gutter, code);
  const foot = el('p', { class: 'g-cap g-gc-foot', 'aria-live': 'polite' });
  const emptyCard = el('div', { class: 'g-gc-emptycard' }, Kit.icon('file', 28),
    el('div', { class: 'g-grow' }, el('b', { text: 'This editor is empty' }),
      el('span', { class: 'g-cap', text: 'Nothing runs here until it holds G-code. Start from one of these, built only from the printer presets and templates.' })));
  const startList = el('div', { class: 'g-gc-starts' });
  const typeBtn = el('button', { type: 'button', class: 'g-btn is-text g-gc-type', onclick: () => { st.writing = true; drawField(); code.focus(); } }, Kit.icon('edit', 18), 'Type my own instead');
  const emptyView = el('div', { class: 'g-gc-emptyview' }, emptyCard, startList, typeBtn);
  const mid = el('section', { class: 'g-glass g-gc-mid', dataset: { g: 'panel' } },
    el('div', { class: 'g-gc-head' }, el('div', { class: 'g-grow' }, title, about), badge), bar, emptyView, editor, foot);

  function drawGutter() {
    const n = Math.max(1, G.normal(code.value).split('\n').length);
    gutter.textContent = Array.from({ length: Math.min(n, 9999) }, (_, i) => i + 1).join('\n');
    gutter.scrollTop = code.scrollTop;
  }
  code.addEventListener('scroll', () => { gutter.scrollTop = code.scrollTop; });
  let typing = 0;
  code.addEventListener('input', () => {
    if (!st.printer) return;
    if (st.typedKey !== st.key || Date.now() - st.typedAt > 4000) st.undo.push({ printer: st.printer, key: st.key, before: rawEdit(st.key), what: 'typing' });
    st.typedKey = st.key; st.typedAt = Date.now();
    saveEdit(st.printer, st.key, code.value);
    drawGutter(); drawList(); drawStatus(); notifyPrepare();
    clearTimeout(typing);
    const f = fieldNow(), who = short(st.printer);
    typing = setTimeout(() => remember(`Edited ${f.label} on ${who}`), 1500);
  });
  const rawEdit = (key) => { const e = editsFor(st.printer); return Object.prototype.hasOwnProperty.call(e, key) ? e[key] : undefined; };

  function drawStatus() {
    const v = valueNow();
    const edited = G.changed(st.key, st.preset, editsFor(st.printer));
    badge.textContent = edited ? 'Edited' : G.countLabel(v);
    badge.className = `g-gc-badge${G.isEmpty(v) ? ' is-empty' : ''}${edited ? ' is-edited' : ''}`;
    undoBtn.disabled = !st.undo.some((u) => u.printer === st.printer);
    resetBtn.disabled = !edited;
    clearBtn.disabled = G.isEmpty(v) && !st.writing;
    const { long } = G.overrides(st.preset, editsFor(st.printer));
    if (!st.printer) foot.textContent = 'Pick a printer in Prepare first.';
    else if (!st.full) foot.textContent = 'Your edits are kept. They go with slices once the full slicing engine is installed.';
    else if (long.includes(st.key)) foot.textContent = `This field is ${v.length} characters, more than the ${G.MAX_SENT} one slice can carry yet, so slices use the printer preset's.`;
    else if (edited) foot.textContent = `Goes with every slice on ${short(st.printer)}. Reset to defaults goes back to the preset.`;
    else foot.textContent = `Same as the ${short(st.printer)} preset.`;
    foot.classList.toggle('is-warn', st.full && long.includes(st.key));
  }

  function drawField() {
    const f = fieldNow();
    title.textContent = f.label;
    about.replaceChildren(`${f.about} Stored as `, el('code', { text: f.key }), '.');
    const v = valueNow();
    const empty = G.isEmpty(v) && !st.writing;
    emptyView.hidden = !empty;
    editor.hidden = empty;
    if (empty) drawStarts();
    if (code.value !== v) code.value = v;
    drawGutter();
    drawStatus();
    drawSide();
  }

  function drawStarts() {
    const f = fieldNow();
    const items = G.starts(f.key, { preset: st.preset, presetName: short(st.printer), other: otherFor(f.key) });
    startList.replaceChildren(...items.map((s, n) => el('article', { class: `g-gc-start${n === 0 ? ' is-first' : ''}`, style: { animationDelay: `${n * 70}ms` } },
      el('div', { class: 'g-gc-starthead' }, el('div', { class: 'g-grow' }, el('b', { text: s.title }), el('span', { class: 'g-cap', text: s.about })),
        el('button', { type: 'button', class: `g-btn ${n === 0 ? 'is-filled' : 'is-tonal'}`, dataset: n === 0 ? { g: 'cta' } : {}, onclick: () => apply(s) }, Kit.icon('check', 18), 'Apply')),
      el('pre', { class: 'g-gc-preview', text: s.text.split('\n').slice(0, 6).join('\n') + (G.lines(s.text) > 6 ? '\n…' : '') }),
      el('span', { class: 'g-cap g-gc-note', text: `${G.countLabel(s.text)}. ${s.note}` }))));
  }

  // The first other printer whose field holds something different from this printer's.
  function otherFor(key) {
    const own = G.normal(st.preset[key]);
    const o = st.others.find((x) => !G.isEmpty(x.preset[key]) && G.normal(x.preset[key]) !== own);
    return o ? { printer: o.name, label: short(o.name), value: o.preset[key] } : null;
  }

  function change(value, what, { history: line } = {}) {
    if (!st.printer) return;
    st.undo.push({ printer: st.printer, key: st.key, before: rawEdit(st.key), what });
    saveEdit(st.printer, st.key, value);
    st.writing = false; st.typedKey = '';
    drawField(); drawList(); notifyPrepare();
    if (line) remember(line);
    if (document.body.classList.contains('bsg-anim')) { editor.classList.remove('is-flash'); void editor.offsetWidth; editor.classList.add('is-flash'); }
  }
  function apply(s) {
    const f = fieldNow();
    change(s.text, 'apply', { history: `Applied ${s.title} to ${f.label}` });
  }
  function resetField() {
    const f = fieldNow();
    change(undefined, 'reset', { history: `Reset ${f.label} to the ${short(st.printer)} preset` });
  }
  function clearField() {
    const f = fieldNow();
    change('', 'clear', { history: `Cleared ${f.label}` });
    Kit.toast(`${f.label} is empty now. Undo brings it back.`, { action: { label: 'Undo', icon: 'undo', run: () => undo() } });
  }
  function undo() {
    let i = st.undo.length - 1;
    while (i >= 0 && st.undo[i].printer !== st.printer) i -= 1;
    if (i < 0) return;
    const [u] = st.undo.splice(i, 1);
    saveEdit(u.printer, u.key, u.before);
    st.key = u.key; st.writing = false; st.typedKey = '';
    drawField(); drawList(); notifyPrepare();
    remember(`Undid a change to ${G.field(u.key).label}`);
  }
  function pick(key) {
    st.key = key; st.writing = false; st.typedKey = '';
    drawList(); drawField();
  }
  root.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && e.target !== code) { e.preventDefault(); undo(); }
  });

  // ---------- Right: local history and the agreement card ----------
  const histFind = Kit.search({ label: 'Search history', placeholder: 'Search history', onChange: () => drawHistory() });
  const histList = el('div', { class: 'g-gc-hist' });
  const histNone = el('p', { class: 'g-cap' });
  const agreeText = el('p', { class: 'g-cap' });
  const agreeKey = el('code', { class: 'g-gc-key' });
  const agree = el('div', { class: 'g-gc-agree' }, el('div', { class: 'g-cp-row' }, Kit.icon('check', 18), el('b', { text: 'Preset and Reset agree' })), agreeText, agreeKey);
  const sendText = el('p', { class: 'g-cap' });
  const send = el('div', { class: 'g-gc-agree is-send' }, el('div', { class: 'g-cp-row' }, Kit.icon('spark', 18), el('b', { text: 'What goes with a slice' })), sendText);
  const right = el('section', { class: 'g-glass g-gc-right', dataset: { g: 'panel' } },
    el('div', { class: 'g-cp-row' }, Kit.icon('history', 22), el('h2', { text: 'Local history' })), histFind.el, histList, histNone,
    el('div', { class: 'g-spacer' }), send, agree);
  function drawHistory() {
    const m = histFind.matcher();
    const rows = history().filter((h) => m.empty || m.test(h.text)).slice(0, 30);
    histList.replaceChildren(...rows.map((h) => el('div', { class: 'g-gc-hrow' }, el('i'), el('div', { class: 'g-grow' }, el('b', { text: h.text }), el('span', { class: 'g-cap', text: when(h.at) })))));
    histNone.hidden = rows.length > 0;
    histNone.textContent = history().length ? 'Nothing in the history matches.' : 'Changes you make here are listed here, on this computer only.';
  }
  function drawSide() {
    const f = fieldNow();
    const own = G.normal(st.preset[f.key]);
    agreeText.textContent = !st.printer || !st.full
      ? 'Reset to defaults and the Printer default starting point both read the printer preset once the full slicing engine is installed.'
      : `Reset to defaults and the Printer default starting point both read the same ${G.countLabel(own).toLowerCase()} from the ${short(st.printer)} preset, so they cannot disagree.`;
    agreeKey.textContent = `${st.printer || 'printer'} : ${f.key}`;
    const { set, long } = G.overrides(st.preset, editsFor(st.printer));
    const names = (keys) => keys.map((k) => G.field(k).label).join(', ');
    const sent = Object.keys(set);
    sendText.textContent = !sent.length && !long.length ? 'Every field is the printer preset\'s, so slices send nothing extra.'
      : `${sent.length ? `${names(sent)} ${sent.length === 1 ? 'goes' : 'go'} with every slice on this printer.` : ''}${long.length ? ` ${names(long)} ${long.length === 1 ? 'is' : 'are'} too long to go yet.` : ''}`.trim();
  }
  const draw = () => { drawList(); drawField(); drawHistory(); };

  root.replaceChildren(el('div', { class: 'g-gc' }, left, mid, right));

  // ---------- The printer from Prepare ----------
  async function readPreset(name) {
    if (!name) return {};
    if (cache.has(name)) return cache.get(name);
    const api = window.bsg.presets;
    let out = {};
    try {
      const r = api && api.settings ? await api.settings({ vendor: st.vendor, kind: 'printer', name, set: 'gcode' }) : null;
      if (r && r.ok) { out = r.settings || {}; cache.set(name, out); } else st.readError = r && r.error ? r.error : '';
    } catch (e) { st.readError = String(e && e.message || e); }
    return out;
  }
  async function refresh() {
    const p = ui.preparePanel && ui.preparePanel.state ? ui.preparePanel.state() : {};
    st.full = p.mode === 'full';
    st.vendor = p.vendor || 'BBL';
    st.printers = Array.isArray(p.printers) ? p.printers : [];
    if (p.printer !== st.printer) { st.printer = p.printer || ''; st.writing = false; }
    st.preset = st.full ? await readPreset(st.printer) : {};
    // Up to six other printers, other models first, for the "from another printer" starting point.
    const model = (n) => label(n).split(',')[0];
    const others = st.printers.filter((n) => n !== st.printer).sort((a, b) => (model(a) === model(st.printer)) - (model(b) === model(st.printer))).slice(0, 6);
    st.others = st.full ? await Promise.all(others.map(async (name) => ({ name, preset: await readPreset(name) }))) : [];
    sub.textContent = !st.printer ? 'Pick a printer in Prepare to see its G-code.'
      : st.full ? `${short(st.printer)}, your printer preset` : `${short(st.printer)}. Install the full slicing engine to read its preset G-code.`;
    draw();
  }
  function notifyPrepare() { drawSide(); document.dispatchEvent(new CustomEvent('bsg:machinegcode')); }
  ui.onShow('gcode', () => refresh());
  ui.addCommand({ label: 'Machine G-code', run: () => ui.showWorkspace('gcode') });

  ui.machineGcode = {
    state: () => ({ printer: st.printer, key: st.key, full: st.full, value: valueNow(), edits: editsFor(st.printer) }),
    refresh, pick, apply: (id) => { const s = G.starts(st.key, { preset: st.preset, presetName: short(st.printer), other: otherFor(st.key) }).find((x) => x.id === id); if (s) apply(s); },
    clear: clearField, reset: resetField, undo, type(text) { st.writing = true; code.value = text; code.dispatchEvent(new Event('input')); drawField(); },
    // What Prepare sends with a slice for this printer: changed fields that fit.
    overrides(printer) {
      if (!printer) return {};
      const preset = printer === st.printer && st.full ? st.preset : cache.get(printer);
      if (preset) return G.overrides(preset, editsFor(printer)).set;
      // The preset was not read yet: every kept edit goes, as an edit equal to the preset changes nothing.
      const out = {};
      for (const [k, v] of Object.entries(editsFor(printer))) if (v.length <= G.MAX_SENT) out[k] = v;
      return out;
    },
  };
})();
