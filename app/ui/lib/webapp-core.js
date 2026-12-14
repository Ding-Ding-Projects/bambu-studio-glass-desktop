// The app's copy of the website's site/src/webapp-core.js, kept the same apart from this header.
// The page model, its HTML and CSS, and the project files that run it in Docker. SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BSG_WEBAPP = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ELEMENTS = [
    { type: 'section', label: 'Section', icon: 'wsection' },
    { type: 'heading', label: 'Heading', icon: 'wheading' },
    { type: 'text', label: 'Text', icon: 'text' },
    { type: 'image', label: 'Image', icon: 'image' },
    { type: 'button', label: 'Button', icon: 'wbutton' },
    { type: 'cards', label: 'Card grid', icon: 'wcards' },
    { type: 'form', label: 'Form', icon: 'wform' },
    { type: 'table', label: 'Data table', icon: 'table' },
  ];
  const EL = Object.fromEntries(ELEMENTS.map((e) => [e.type, e]));
  const BREAKPOINTS = [
    { id: 'desktop', label: 'Desktop', width: 1280, icon: 'desktop' },
    { id: 'tablet', label: 'Tablet', width: 834, icon: 'tablet' },
    { id: 'phone', label: 'Phone', width: 390, icon: 'phone' },
  ];
  const TONES = [
    { id: 'accent', label: 'Accent', hex: '#1fa84f' },
    { id: 'second', label: 'Second accent', hex: '#0aa6a6' },
    { id: 'amber', label: 'Amber', hex: '#e09b00' },
  ];
  const TONE = Object.fromEntries(TONES.map((t) => [t.id, t]));
  const BINDINGS = [
    { id: 'printers', label: 'Printers, live status', file: 'printers.json' },
    { id: 'queue', label: 'Print queue', file: 'queue.json' },
    { id: 'ink', label: 'Ink stock', file: 'ink.json' },
    { id: 'none', label: 'No binding', file: '' },
  ];
  const BIND = Object.fromEntries(BINDINGS.map((b) => [b.id, b]));
  const REFRESH = [5, 10, 30];
  const TARGETS = [
    { id: 'local', label: 'Local Docker on this computer' },
    { id: 'ssh', label: 'Docker host over SSH' },
    { id: 'appliance', label: 'Appliance OS image' },
    { id: 'aws', label: 'Amazon Web Services, Docker' },
    { id: 'awsimage', label: 'Amazon Web Services, appliance image' },
  ];

  // Sample data that the generated project serves as files under data/. The live page reads them back
  // every refresh, so a printer bridge or a script can rewrite them on the server.
  const SAMPLE = {
    printers: [
      { name: 'X1 Carbon, workshop', status: 'Printing Hinge bracket set.3mf', progress: 62, state: 'busy' },
      { name: 'P1S, office', status: 'Idle, PLA Basic ink loaded', progress: 0, state: 'idle' },
      { name: 'A1 mini, bench', status: 'Paused: ink ran out', progress: 35, state: 'warn' },
    ],
    queue: [
      { job: 'Hinge bracket set', printer: 'X1 Carbon, workshop', plates: 2, left: '1 h 12 min' },
      { job: 'Cable clips', printer: 'P1S, office', plates: 1, left: 'Waiting' },
      { job: 'Lamp shade', printer: 'A1 mini, bench', plates: 1, left: 'Paused' },
    ],
    ink: [
      { ink: 'PLA Basic, black', grams: 820, spools: 3 },
      { ink: 'PETG HF, clear', grams: 240, spools: 1 },
      { ink: 'TPU 95A, red', grams: 90, spools: 1 },
    ],
  };

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const safeHref = (h) => {
    const s = String(h || '').trim();
    if (!s) return '#';
    if (/^(https?:|mailto:)/i.test(s) || /^#[\w-]*$/.test(s) || /^\/?[\w./-]+$/.test(s)) return /\.\./.test(s) ? '#' : s;
    return '#';
  };
  const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'web-app';

  // ---------- the model
  function make(type, id) {
    const base = { id, type, hidePhone: false };
    switch (type) {
      case 'section': return Object.assign(base, { title: 'New section', children: [] });
      case 'heading': return Object.assign(base, { text: 'New heading', level: 2 });
      case 'text': return Object.assign(base, { text: 'Write something here.' });
      case 'image': return Object.assign(base, { alt: 'A picture', src: '', radius: 16 });
      case 'button': return Object.assign(base, { text: 'Open the printers', href: '#printers', tone: 'accent', radius: 22 });
      case 'cards': return Object.assign(base, { aria: 'Printer status overview', bind: 'printers', refresh: 10, cols: { desktop: 3, tablet: 2, phone: 1 }, radius: 16, tone: 'accent' });
      case 'form': return Object.assign(base, { text: 'Ask for a print', fields: 'Your name, What to print, Ink colour', submit: 'Send the request' });
      case 'table': return Object.assign(base, { aria: 'Print queue', bind: 'queue', refresh: 10 });
      default: throw new Error(`No element called ${type}`);
    }
  }

  function sample() {
    let n = 0;
    const id = () => 'e' + ++n;
    const page = {
      v: 1, name: 'Print farm', next: 0, items: [
        Object.assign(make('heading', id()), { text: 'Printers right now', level: 1 }),
        Object.assign(make('text', id()), { text: 'Updated every 10 seconds from the printers.' }),
        make('cards', id()),
        Object.assign(make('section', id()), { title: 'Queue', children: [Object.assign(make('table', id()), { aria: 'Print queue' })] }),
        Object.assign(make('button', id()), { text: 'Ask for a print', href: '#request' }),
      ],
    };
    page.next = n;
    return page;
  }

  // Every element with its depth, in page order.
  function flatten(page) {
    const out = [];
    const walk = (list, depth, parent) => { for (const it of list) { out.push({ item: it, depth, parent }); if (it.children) walk(it.children, depth + 1, it); } };
    walk(page.items, 0, null);
    return out;
  }
  const find = (page, id) => flatten(page).find((f) => f.item.id === id) || null;
  const listOf = (page, parent) => (parent ? parent.children : page.items);
  const label = (it) => {
    const name = EL[it.type].label;
    const words = it.type === 'section' ? it.title : it.type === 'cards' || it.type === 'table' ? (BIND[it.bind] || BIND.none).label.split(',')[0] : it.text || it.alt || '';
    return words ? `${name}, ${String(words).slice(0, 32)}` : name;
  };

  // Each change returns a new page, so history can keep the old one.
  function add(page, type, afterId) {
    const p = clone(page);
    p.next += 1;
    const it = make(type, 'e' + p.next);
    const at = afterId ? find(p, afterId) : null;
    if (at && at.item.type === 'section') at.item.children.push(it);
    else if (at) { const list = listOf(p, at.parent); list.splice(list.indexOf(at.item) + 1, 0, it); }
    else p.items.push(it);
    return { page: p, id: it.id };
  }
  function remove(page, id) {
    const p = clone(page);
    const at = find(p, id);
    if (!at) return { page, id: null };
    const list = listOf(p, at.parent);
    const i = list.indexOf(at.item);
    list.splice(i, 1);
    const next = list[i] || list[i - 1] || at.parent;
    return { page: p, id: next ? next.id : null };
  }
  function duplicate(page, id) {
    const p = clone(page);
    const at = find(p, id);
    if (!at) return { page, id: null };
    const copy = clone(at.item);
    const renumber = (it) => { p.next += 1; it.id = 'e' + p.next; if (it.children) it.children.forEach(renumber); };
    renumber(copy);
    const list = listOf(p, at.parent);
    list.splice(list.indexOf(at.item) + 1, 0, copy);
    return { page: p, id: copy.id };
  }
  function wrap(page, id) {
    const p = clone(page);
    const at = find(p, id);
    if (!at || at.parent) return { page, id: null };
    p.next += 1;
    const s = Object.assign(make('section', 'e' + p.next), { children: [at.item] });
    const list = listOf(p, at.parent);
    list.splice(list.indexOf(at.item), 1, s);
    return { page: p, id: s.id };
  }
  // dir -1 or +1 within its list; at an edge of a section it steps out of it.
  function move(page, id, dir) {
    const p = clone(page);
    const at = find(p, id);
    if (!at) return { page, id };
    const list = listOf(p, at.parent);
    const i = list.indexOf(at.item);
    const j = i + dir;
    if (j >= 0 && j < list.length) {
      const other = list[j];
      if (other.type === 'section' && at.item.type !== 'section') {
        list.splice(i, 1);
        if (dir > 0) other.children.unshift(at.item); else other.children.push(at.item);
      } else { list[i] = other; list[j] = at.item; }
      return { page: p, id };
    }
    if (at.parent) {
      const up = find(p, at.parent.id);
      const outer = listOf(p, up.parent);
      list.splice(i, 1);
      outer.splice(outer.indexOf(at.parent) + (dir > 0 ? 1 : 0), 0, at.item);
      return { page: p, id };
    }
    return { page, id };
  }
  // Put id before or after target, or inside target when it is a section.
  function place(page, id, targetId, where) {
    if (id === targetId) return { page, id };
    const p = clone(page);
    const at = find(p, id);
    const to = find(p, targetId);
    if (!at || !to) return { page, id };
    for (let up = to.parent; up; up = (find(p, up.id) || {}).parent) if (up.id === id) return { page, id };
    if (where === 'inside' && (to.item.type !== 'section' || at.item.type === 'section')) where = 'after';
    listOf(p, at.parent).splice(listOf(p, at.parent).indexOf(at.item), 1);
    if (where === 'inside') to.item.children.push(at.item);
    else { const list = listOf(p, find(p, targetId).parent); list.splice(list.indexOf(to.item) + (where === 'after' ? 1 : 0), 0, at.item); }
    return { page: p, id };
  }
  function update(page, id, patch) {
    const p = clone(page);
    const at = find(p, id);
    if (!at) return page;
    for (const [k, v] of Object.entries(patch)) {
      if (k === 'cols') at.item.cols = Object.assign({}, at.item.cols, v);
      else at.item[k] = v;
    }
    return p;
  }
  // A new element right before or after another, beside it in the same list (never inside it).
  function addNear(page, type, id, where) {
    const p = clone(page);
    const at = find(p, id);
    if (!at || !EL[type]) return { page, id: null };
    if (type === 'section' && at.parent) return { page, id: null };
    p.next += 1;
    const it = make(type, 'e' + p.next);
    const list = listOf(p, at.parent);
    list.splice(list.indexOf(at.item) + (where === 'before' ? 0 : 1), 0, it);
    return { page: p, id: it.id };
  }
  // Hiding leaves an element in the builder, ghosted, and out of the page it makes.
  // Locking keeps the builder from changing it until it is unlocked.
  const flag = (page, id, key, on) => update(page, id, { [key]: Boolean(on) });
  // A saved component is an element with its children, kept apart from any page.
  function component(page, id, name) {
    const at = find(page, id);
    if (!at) return null;
    const item = clone(at.item);
    const strip = (it) => { delete it.locked; if (it.children) it.children.forEach(strip); };
    strip(item);
    return { name: String(name || label(at.item)).slice(0, 60), item };
  }
  function insertComponent(page, comp, afterId) {
    if (!comp || !comp.item || !EL[comp.item.type]) return { page, id: null };
    // Check it the same way a page read from a file is checked.
    let item;
    try { item = check({ v: 1, name: 'Component', items: [Object.assign(clone(comp.item), { id: 'e1', children: comp.item.children ? comp.item.children.map((c, n) => Object.assign(clone(c), { id: 'e' + (n + 2) })) : undefined })] }).items[0]; } catch { return { page, id: null }; }
    if (!comp.item.children) delete item.children;
    const p = clone(page);
    const renumber = (it) => { p.next += 1; it.id = 'e' + p.next; if (it.children) it.children.forEach(renumber); };
    renumber(item);
    const at = afterId ? find(p, afterId) : null;
    if (at && at.parent && item.type === 'section') { const list = listOf(p, null); list.splice(list.indexOf(find(p, at.parent.id).item) + 1, 0, item); }
    else if (at && at.item.type === 'section' && item.type !== 'section') at.item.children.push(item);
    else if (at) { const list = listOf(p, at.parent); list.splice(list.indexOf(at.item) + 1, 0, item); }
    else p.items.push(item);
    return { page: p, id: item.id };
  }
  const STYLE_KEYS = ['radius', 'tone', 'cols', 'hidePhone'];
  const styleOf = (it) => Object.fromEntries(STYLE_KEYS.filter((k) => k in it).map((k) => [k, clone(it[k])]));
  function pasteStyle(page, id, style) {
    const at = find(page, id);
    if (!at) return page;
    return update(page, id, Object.fromEntries(Object.entries(style).filter(([k]) => k in at.item || k === 'hidePhone')));
  }

  // ---------- checking a page read back from a file
  function check(page) {
    const fail = (why) => { throw new Error(why); };
    if (!page || typeof page !== 'object' || page.v !== 1 || !Array.isArray(page.items)) fail('This is not a page from the web app builder.');
    if (typeof page.name !== 'string' || !page.name.trim() || page.name.length > 80) fail('The page needs a name of 1 to 80 characters.');
    const ids = new Set();
    let count = 0;
    const one = (it, depth) => {
      if (++count > 400) fail('A page holds 400 elements at most.');
      if (!it || !EL[it.type]) fail(`An element has a type this builder does not know: ${it && it.type}.`);
      if (typeof it.id !== 'string' || !/^e\d{1,6}$/.test(it.id) || ids.has(it.id)) fail('Two elements share a name, or one has none.');
      ids.add(it.id);
      const want = make(it.type, it.id);
      for (const [k, v] of Object.entries(want)) {
        if (!(k in it)) fail(`${EL[it.type].label} ${it.id} has no ${k}.`);
        if (Array.isArray(v) !== Array.isArray(it[k]) || typeof v !== typeof it[k]) fail(`${EL[it.type].label} ${it.id} has the wrong kind of value in ${k}.`);
        if (typeof v === 'string' && it[k].length > (k === 'src' ? 6e6 : 2000)) fail(`${EL[it.type].label} ${it.id} has too long a ${k}.`);
      }
      if (it.src && !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(it.src)) fail('A picture must be a PNG, JPEG, WebP or GIF kept inside the page.');
      if ('tone' in it && !TONE[it.tone]) fail(`An element has a colour this builder does not know: ${it.tone}.`);
      if ('bind' in it && !BIND[it.bind]) fail(`An element is bound to data this builder does not know: ${it.bind}.`);
      if ('refresh' in it && !REFRESH.includes(it.refresh)) fail('Refresh must be 5, 10 or 30 seconds.');
      if ('cols' in it) for (const b of BREAKPOINTS) if (!Number.isInteger(it.cols[b.id]) || it.cols[b.id] < 1 || it.cols[b.id] > 4) fail('Columns must be 1 to 4 at each size.');
      if ('radius' in it && !(Number.isInteger(it.radius) && it.radius >= 0 && it.radius <= 28)) fail('A corner radius must be 0 to 28 pixels.');
      if ('level' in it && ![1, 2, 3].includes(it.level)) fail('A heading level must be 1, 2 or 3.');
      for (const k of ['hidden', 'locked']) if (k in it && typeof it[k] !== 'boolean') fail(`${EL[it.type].label} ${it.id} has the wrong kind of value in ${k}.`);
      if (it.children) { if (depth > 0) fail('A section cannot hold another section.'); it.children.forEach((c) => one(c, depth + 1)); }
    };
    page.items.forEach((it) => one(it, 0));
    const top = Math.max(0, ...[...ids].map((i) => Number(i.slice(1))));
    return Object.assign(clone(page), { next: Math.max(top, Number(page.next) || 0) });
  }

  // ---------- HTML and CSS
  const pct = (v) => clamp(Math.round(Number(v) || 0), 0, 100);
  function dataHtml(bind, rows, tone) {
    if (bind === 'printers') return rows.map((r) => `<article class="wa-card" data-state="${esc(r.state)}"><div class="wa-card-top"><span class="wa-dot"></span><strong>${esc(r.name)}</strong></div><p>${esc(r.status)}</p><div class="wa-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct(r.progress)}" aria-label="${esc(r.name)}"><span style="width:${pct(r.progress)}%;background:${TONE[tone] ? TONE[tone].hex : TONE.accent.hex}"></span></div></article>`).join('');
    return rows.map((r) => `<article class="wa-card"><strong>${esc(Object.values(r)[0])}</strong><p>${Object.entries(r).slice(1).map(([k, v]) => `${esc(k)}: ${esc(v)}`).join(', ')}</p></article>`).join('');
  }
  function tableHtml(rows) {
    if (!rows.length) return '<p>No rows yet.</p>';
    const keys = Object.keys(rows[0]);
    const head = keys.map((k) => `<th scope="col">${esc(k[0].toUpperCase() + k.slice(1))}</th>`).join('');
    return `<table><thead><tr>${head}</tr></thead><tbody>${rows.map((r) => `<tr>${keys.map((k) => `<td>${esc(r[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }
  // opts.ids adds data-id for the builder's preview; opts.files maps image ids to file names for the project.
  function html(page, opts = {}) {
    const data = opts.data || SAMPLE;
    const one = (it) => {
      if (it.hidden && !opts.ids) return '';
      const id = opts.ids ? ` data-id="${esc(it.id)}"` : '';
      const cls = `wa-el wa-${it.type}${it.hidePhone ? ' wa-nophone' : ''}${it.hidden ? ' wa-hidden' : ''}`;
      const at = `class="${cls}"${id} id="${esc(it.id)}"`;
      switch (it.type) {
        case 'section': return `<section ${at} aria-label="${esc(it.title)}"><h2>${esc(it.title)}</h2>${it.children.map(one).join('')}</section>`;
        case 'heading': return `<h${it.level} ${at}>${esc(it.text)}</h${it.level}>`;
        case 'text': return `<p ${at}>${esc(it.text)}</p>`;
        case 'image': {
          const src = opts.files && opts.files[it.id] ? opts.files[it.id] : it.src;
          return src ? `<img ${at} src="${esc(src)}" alt="${esc(it.alt)}" style="border-radius:${it.radius}px">` : `<div ${at} role="img" aria-label="${esc(it.alt)}" style="border-radius:${it.radius}px"></div>`;
        }
        case 'button': return `<a ${at} href="${esc(safeHref(it.href))}" style="border-radius:${it.radius}px;background:${TONE[it.tone].hex}">${esc(it.text)}</a>`;
        case 'cards': {
          const rows = it.bind === 'none' ? [] : data[it.bind] || [];
          return `<div ${at} aria-label="${esc(it.aria)}" data-bind="${esc(it.bind)}" data-refresh="${it.refresh}" data-tone="${esc(it.tone)}" style="--r:${it.radius}px;--cd:${it.cols.desktop};--ct:${it.cols.tablet};--cp:${it.cols.phone}">${it.bind === 'none' ? '<p>Not bound to any data yet.</p>' : dataHtml(it.bind, rows, it.tone)}</div>`;
        }
        case 'form': {
          const fields = String(it.fields).split(',').map((f) => f.trim()).filter(Boolean).slice(0, 12);
          return `<form ${at} data-form><h3>${esc(it.text)}</h3>${fields.map((f, n) => `<label><span>${esc(f)}</span><input name="f${n}" autocomplete="off"></label>`).join('')}<button type="submit">${esc(it.submit)}</button><p class="wa-note" hidden>Kept on this screen only. Connect the form to a service to receive it.</p></form>`;
        }
        case 'table': {
          const rows = it.bind === 'none' ? [] : data[it.bind] || [];
          return `<div ${at} role="region" aria-label="${esc(it.aria)}" data-bind="${esc(it.bind)}" data-refresh="${it.refresh}">${it.bind === 'none' ? '<p>Not bound to any data yet.</p>' : tableHtml(rows)}</div>`;
        }
        default: return '';
      }
    };
    return `<div class="wa-page"><header class="wa-head"><span class="wa-logo"></span><strong>${esc(page.name)}</strong></header><main class="wa-main">${page.items.map(one).join('\n')}</main><footer class="wa-foot">Served from a Docker container.</footer></div>`;
  }

  const CSS = `*,*::before,*::after{box-sizing:border-box}
:host,body{container:page / inline-size}
body{margin:0}
.wa-page{min-height:100%;font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#14161c;background:linear-gradient(160deg,#f4f7fb,#e8f2ee);padding:24px;display:flex;flex-direction:column;gap:18px}
.wa-head{display:flex;align-items:center;gap:10px;font-size:16px}
.wa-logo{width:20px;height:20px;border-radius:7px;background:linear-gradient(135deg,#1fa84f,#0aa6a6)}
.wa-main{display:flex;flex-direction:column;gap:16px}
.wa-main h1{font-size:30px;margin:0;line-height:1.15}
.wa-main h2{font-size:21px;margin:0}
.wa-main h3{font-size:17px;margin:0}
.wa-main p{margin:0;color:#3c4150}
.wa-section{display:flex;flex-direction:column;gap:12px;padding:18px;border-radius:18px;background:rgba(255,255,255,.7);border:1px solid rgba(20,30,60,.1)}
.wa-cards{display:grid;grid-template-columns:repeat(var(--cd),minmax(0,1fr));gap:12px}
.wa-card{padding:14px;border-radius:var(--r,16px);background:#fff;border:1px solid rgba(20,30,60,.1);box-shadow:0 10px 24px -18px rgba(20,30,60,.5);display:flex;flex-direction:column;gap:8px;min-width:0}
.wa-card-top{display:flex;align-items:center;gap:8px}
.wa-dot{width:9px;height:9px;border-radius:50%;background:#8a90a0;flex:none}
.wa-card[data-state=busy] .wa-dot{background:#1fa84f;box-shadow:0 0 0 4px rgba(31,168,79,.18)}
.wa-card[data-state=warn] .wa-dot{background:#e09b00}
.wa-bar{height:8px;border-radius:5px;background:rgba(20,30,60,.1);overflow:hidden}
.wa-bar span{display:block;height:100%;border-radius:5px;transition:width .6s}
.wa-button{align-self:flex-start;display:inline-flex;align-items:center;min-height:44px;padding:0 22px;color:#fff;font-weight:700;text-decoration:none}
.wa-image{width:100%;max-height:360px;object-fit:cover;display:block}
div.wa-image{height:180px;background:linear-gradient(135deg,#c9e7d4,#cde6f0)}
.wa-form{display:flex;flex-direction:column;gap:10px;padding:18px;border-radius:18px;background:#fff;border:1px solid rgba(20,30,60,.1)}
.wa-form label{display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:600}
.wa-form input{font:inherit;padding:10px 12px;border-radius:10px;border:1px solid rgba(20,30,60,.2)}
.wa-form button{align-self:flex-start;font:inherit;font-weight:700;min-height:44px;padding:0 20px;border:0;border-radius:22px;background:#14161c;color:#fff}
.wa-table{overflow-x:auto}
.wa-table table{width:100%;border-collapse:collapse;font-size:14px;background:#fff;border-radius:14px;overflow:hidden}
.wa-table th,.wa-table td{text-align:left;padding:10px 12px;border-bottom:1px solid rgba(20,30,60,.08)}
.wa-table th{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#5a6070}
.wa-foot{font-size:12px;color:#5a6070}
@container page (max-width:1023px){.wa-cards{grid-template-columns:repeat(var(--ct),minmax(0,1fr))}}
@container page (max-width:599px){.wa-page{padding:16px}.wa-main h1{font-size:24px}.wa-cards{grid-template-columns:repeat(var(--cp),minmax(0,1fr))}.wa-nophone{display:none}}
`;

  // The script of the generated site lives in webapp-app.js; the page passes its text in.
  function page404() { return '<!doctype html><meta charset="utf-8"><title>Not found</title><p>Nothing here. <a href="./">Back to the page</a>.</p>\n'; }

  const RUN = {
    local: (s) => `Run it on this computer:\n\n    docker compose up -d --build\n\nThen open http://localhost:8080. Stop it with \`docker compose down\`.`,
    ssh: (s) => `Run it on a Docker host over SSH (replace farm-pi with your host):\n\n    docker context create farm --docker "host=ssh://you@farm-pi"\n    docker --context farm compose up -d --build\n\nThen open http://farm-pi:8080.`,
    appliance: (s) => `An appliance OS image is made by the desktop app, not by the website. This folder holds the site, its Dockerfile and its Compose file, which the app puts inside the image. To try the site now:\n\n    docker compose up -d --build`,
    aws: (s) => `Run it on Amazon Web Services: build the image, push it to your own registry and start it there. With an Amazon ECR registry (replace the account, region and name):\n\n    docker build -t ${s}:latest .\n    aws ecr get-login-password --region eu-west-1 | docker login --username AWS --password-stdin 123456789012.dkr.ecr.eu-west-1.amazonaws.com\n    docker tag ${s}:latest 123456789012.dkr.ecr.eu-west-1.amazonaws.com/${s}:latest\n    docker push 123456789012.dkr.ecr.eu-west-1.amazonaws.com/${s}:latest\n\nThen start it with the service you use there (ECS, App Runner or one EC2 machine with Docker), with port 8080 open.`,
    awsimage: (s) => `An appliance image for Amazon Web Services is made by the desktop app, not by the website. This folder holds the site, its Dockerfile and its Compose file. To try the site now:\n\n    docker compose up -d --build`,
  };

  // The files of the generated project. Pictures kept in the page become files under images/.
  // The host folder Compose mounts as the page's data. A path that would break the Compose line,
  // or that Compose would read as something else, is refused with the reason.
  const DATA_DIR = './data';
  function dataPath(v) {
    const p = String(v ?? '').trim();
    if (!p) return DATA_DIR;
    if (p.length > 200) throw new Error('The data folder path is longer than 200 characters.');
    if (/[\u0000-\u001f"'`$]/.test(p)) throw new Error('The data folder path has a quote, a $ sign or a line break, which Compose cannot take here.');
    const win = /^[A-Za-z]:[\\/]/.test(p);
    if (!win && !/^(\.{1,2}(\/|$)|\/|~\/)/.test(p)) throw new Error('A data folder path starts with ./, ../, ~/ or /, or with a drive such as C:\\ on Windows.');
    if ((win ? p.slice(2) : p).includes(':')) throw new Error('The data folder path has a colon, which Compose reads as the end of the path.');
    return p;
  }
  function project(page, target, version, data, appJs, opts = {}) {
    const dir = dataPath(opts.dataDir);
    const s = slug(page.name);
    const files = [];
    const pics = {};
    let n = 0;
    for (const { item } of flatten(page)) {
      if (item.type !== 'image' || !item.src) continue;
      const m = /^data:image\/(png|jpeg|webp|gif);base64,(.+)$/.exec(item.src);
      if (!m) continue;
      const name = `images/picture-${++n}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
      pics[item.id] = name;
      files.push({ name, data: fromBase64(m[2]) });
    }
    const body = html(page, { files: pics, data: data || SAMPLE });
    const index = `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>${esc(page.name)}</title>\n<link rel="stylesheet" href="styles.css">\n</head>\n<body>\n${body}\n<script src="app.js" defer></script>\n</body>\n</html>\n`;
    const T = TARGETS.find((t) => t.id === target) || TARGETS[0];
    files.unshift(
      { name: 'index.html', data: index },
      { name: 'styles.css', data: 'html,body{height:100%}\n' + CSS },
      { name: 'app.js', data: String(appJs || '') },
      { name: '404.html', data: page404() },
    );
    for (const b of BINDINGS) if (b.file) files.push({ name: `data/${b.file}`, data: JSON.stringify((data || SAMPLE)[b.id] || [], null, 2) + '\n' });
    files.push(
      { name: 'nginx.conf', data: 'server {\n  listen 8080;\n  root /usr/share/nginx/html;\n  index index.html;\n  error_page 404 /404.html;\n  location /data/ { add_header Cache-Control "no-store"; }\n  location = /healthz { access_log off; return 200 "ok\\n"; }\n}\n' },
      { name: 'Dockerfile', data: `FROM nginx:1.27-alpine\nCOPY nginx.conf /etc/nginx/conf.d/default.conf\nCOPY index.html styles.css app.js 404.html /usr/share/nginx/html/\nCOPY data /usr/share/nginx/html/data\n${n ? 'COPY images /usr/share/nginx/html/images\n' : ''}EXPOSE 8080\nHEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1\n` },
      { name: 'compose.yaml', data: `services:\n  ${s}:\n    build: .\n    image: ${s}:v${version}\n    ports:\n      - "8080:8080"\n    volumes:\n      - '${dir}:/usr/share/nginx/html/data:ro'\n    restart: unless-stopped\n` },
      { name: '.dockerignore', data: 'project.json\nREADME.md\n' },
      { name: 'project.json', data: JSON.stringify(Object.assign(clone(page), { version }), null, 1) + '\n' },
      { name: 'README.md', data: `# ${page.name}\n\nVersion ${version}, made with the web app builder on the Bambu Studio Glass website. Target: ${T.label}.\n\n${RUN[T.id](s)}\n\nThe page reads data/printers.json, data/queue.json and data/ink.json again at the refresh each element sets. Rewrite those files on the server, and the page follows; Compose mounts the data folder so they can change without a rebuild.${dir === DATA_DIR ? '' : `\n\nCompose reads the data from ${dir} on the host. Copy the data folder of this ZIP there before you start it.`}\n\nproject.json is the page as the builder keeps it. Open it in the builder to change the page and make a new version.\n` },
    );
    return { name: `${s}-v${version}.zip`, files };
  }

  function fromBase64(b64) {
    if (typeof atob === 'function') { const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }

  return Object.freeze({ ELEMENTS, EL, BREAKPOINTS, TONES, TONE, BINDINGS, BIND, REFRESH, TARGETS, SAMPLE, CSS, DATA_DIR, dataPath,
    make, sample, flatten, find, label, add, addNear, flag, component, insertComponent, remove, duplicate, wrap, move, place, update, styleOf, pasteStyle, check, html, project, safeHref, slug, esc });
});
