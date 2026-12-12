// Type generator and JSON editor: a JSON document edited as a tree, as text, split or as a table,
// with a JSONPath filter, a shape lock and unlimited undo, and types for it generated as you type
// in ten languages. JSON Schema, TypeScript and GraphQL can be the source instead. Nothing leaves
// this computer.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const G = window.BsgTypegen;
  const el = Kit.el;
  const api = window.bsg.tools;
  const root = document.getElementById('ws-types');

  const SAMPLE = {
    project: 'Hinge bracket set.3mf',
    printer: 'X1 Carbon, workshop',
    layerHeight: 0.16,
    supports: false,
    plates: [
      { index: 1, ink: 'PLA Basic', minutes: 134, grams: 38.6 },
      { index: 2, ink: 'PETG HF', minutes: 96, grams: 27.4 },
    ],
  };
  const st = {
    source: 'json', name: 'print-job.json', texts: { schema: '', typescript: '', graphql: '' },
    value: SAMPLE, text: JSON.stringify(SAMPLE, null, 2), textBad: null,
    view: 'tree', sel: '$.layerHeight', shut: new Set(['$.plates[1]']),
    lock: false, locked: new Map(),
    lang: 'typescript', just: true, fromNode: false, opts: G.defaults(),
    hist: [{ label: 'Opened print-job.json', value: SAMPLE }], at: 0,
  };
  const pad2 = (n) => String(n).padStart(2, '0');
  const size = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} bytes`);
  const bytes = (s) => new TextEncoder().encode(s).length;
  const show = (v) => (typeof v === 'string' ? JSON.stringify(v) : v === null ? 'null' : Array.isArray(v) ? `[${v.length} ${v.length === 1 ? 'item' : 'items'}]` : typeof v === 'object' ? `{${Object.keys(v).length} ${Object.keys(v).length === 1 ? 'key' : 'keys'}}` : String(v));

  // ---------- Small parts ----------
  function seg(label, items, get, set) {
    const box = el('div', { class: 'g-seg g-tg-seg', role: 'group', 'aria-label': label });
    const draw = () => { for (const b of box.children) { const on = b.dataset.v === get(); b.setAttribute('aria-pressed', String(on)); b.firstChild.style.display = on ? '' : 'none'; } };
    for (const [v, t] of items) box.append(el('button', { type: 'button', dataset: { v }, onclick: () => { set(v); draw(); } }, Kit.icon('check', 16), t));
    draw();
    return { el: box, draw };
  }
  function sw(label, get, set) {
    const input = el('input', { type: 'checkbox', role: 'switch', 'aria-label': label });
    input.addEventListener('change', () => set(input.checked));
    const draw = () => { input.checked = !!get(); };
    draw();
    return { el: el('label', { class: 'g-switch' }, input, el('span')), draw };
  }

  // ---------- Head ----------
  const srcCap = el('p', { class: 'g-cap' });
  const srcSeg = seg('Source kind', G.SOURCES.map((s) => [s.id, s.label]), () => st.source, (v) => setSource(v));
  const openBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => openFile() }, Kit.icon('folder', 16), 'Open');
  const head = el('header', { class: 'g-glass g-tg-head', dataset: { g: 'panel' } },
    el('div', { class: 'g-grow' }, el('h1', { text: 'Type generator and JSON editor' }), srcCap),
    el('span', { class: 'g-tg-lbl', text: 'Source' }), srcSeg.el, openBtn);

  // ---------- Left: the editor ----------
  const viewSeg = seg('View', [['tree', 'Tree'], ['code', 'Code'], ['split', 'Split'], ['table', 'Table']], () => st.view, (v) => { st.view = v; drawLeft(); });
  const jq = Kit.search({ label: 'Filter the tree by JSONPath', placeholder: 'JSONPath, for example $.plates', onChange: () => drawTree() });
  const lockSw = sw('Lock the current shape', () => st.lock, (on) => {
    st.lock = on;
    st.locked = new Map(on ? G.flatten(st.value).map((n) => [n.path, n.type]) : []);
    remember(on ? 'Locked the shape' : 'Unlocked the shape', st.value, true);
  });
  const selPath = el('span', { class: 'g-tg-path' });
  const tySel = el('select', { 'aria-label': 'Type of the selected value' });
  tySel.addEventListener('change', () => {
    const n = node(st.sel);
    if (!n || !G.LEAF.includes(tySel.value)) return;
    change(G.setAt(st.value, st.sel, G.convert(n.value, tySel.value)), `${n.key} to ${tySel.value}`);
  });
  const lockRow = el('div', { class: 'g-tg-lockrow' },
    lockSw.el, el('div', { class: 'g-grow' }, el('b', { text: 'Lock the current shape' }), el('span', { class: 'g-cap', text: 'Edits that change a type are flagged.' })),
    selPath, el('div', { class: 'g-tg-ty' }, tySel));
  Kit.dropdown(tySel);
  const badText = el('span');
  const bad = el('div', { class: 'g-tg-bad', role: 'alert', hidden: true }, Kit.icon('warn', 18), badText,
    el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => fixShape() }, Kit.icon('undo', 16), 'Change it back'));
  const tree = el('div', { class: 'g-tg-tree', role: 'tree', 'aria-label': 'JSON tree', tabindex: '0' });
  const noTree = el('p', { class: 'g-cap g-tg-none', hidden: true });
  const codeIn = el('textarea', { class: 'g-field g-tg-code', spellcheck: 'false', 'aria-label': 'Source text' });
  const codeErr = el('p', { class: 'g-tg-err', role: 'alert', hidden: true });
  const table = el('div', { class: 'g-tg-table' });
  const tableCap = el('p', { class: 'g-cap' });
  const body = el('div', { class: 'g-tg-body' });
  const undoBtn = el('button', { type: 'button', class: 'g-tg-undo', 'aria-label': 'Undo', title: 'Undo (Ctrl+Z)', onclick: () => undo() }, Kit.icon('undo', 18));
  const redoBtn = el('button', { type: 'button', class: 'g-tg-undo', 'aria-label': 'Redo', title: 'Redo (Ctrl+Shift+Z)', onclick: () => redo() }, Kit.icon('refresh', 18));
  const chips = el('div', { class: 'g-tg-chips' });
  const left = el('section', { class: 'g-glass g-tg-left', dataset: { g: 'panel' } },
    el('div', { class: 'g-tg-row' }, viewSeg.el, jq.el), lockRow, bad, body,
    el('div', { class: 'g-tg-hist' }, undoBtn, redoBtn, el('span', { class: 'g-tg-lbl', text: 'History' }), chips));

  // ---------- Right: generated types ----------
  const genCap = el('p', { class: 'g-cap' });
  const langSel = el('select', { 'aria-label': 'Target language' }, G.LANGS.map((l) => el('option', { value: l.id, text: l.label })));
  langSel.addEventListener('change', () => { st.lang = langSel.value; remember(`Types in ${G.LANGS.find((l) => l.id === st.lang).label}`, st.value, true); drawRight(); });
  const justSw = sw('Just types, no serializers', () => st.just, (on) => { st.just = on; drawRight(); });
  const nodeSw = sw('From the selected node', () => st.fromNode, (on) => { st.fromNode = on; drawRight(); });
  const optBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => options() }, Kit.icon('tune', 16), 'Options');
  const codeBox = el('div', { class: 'g-tg-gen', role: 'region', 'aria-label': 'Generated code', tabindex: '0' });
  const lineCap = el('p', { class: 'g-cap g-tg-linecap' });
  const inferred = el('div', { class: 'g-tg-inf' });
  const copyBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => copyCode() }, Kit.icon('copy', 16), 'Copy code');
  const right = el('section', { class: 'g-glass g-tg-right', dataset: { g: 'panel-r' } },
    el('div', { class: 'g-tg-row' }, el('div', { class: 'g-grow' }, el('h2', { text: 'Generated types' }), genCap), el('div', { class: 'g-tg-lang' }, langSel), optBtn),
    el('div', { class: 'g-tg-row is-sw' },
      el('label', { class: 'g-tg-swl' }, justSw.el, el('b', { text: 'Just types, no serializers' })),
      el('label', { class: 'g-tg-swl' }, nodeSw.el, el('b', { text: 'From the selected node' }))),
    codeBox, lineCap,
    el('div', { class: 'g-tg-infcard' }, el('div', { class: 'g-tg-infhead' }, el('span', { class: 'g-tg-lbl', text: 'Inferred types' }), el('span', { class: 'g-cap', text: 'Matches the code above' })), inferred),
    el('div', { class: 'g-tg-foot' },
      el('p', { class: 'g-cap g-grow', text: 'Every engine option has its own control in Options, with its default shown.' }),
      el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => saveCode() }, Kit.icon('disk', 16), 'Save as file'), copyBtn));
  Kit.dropdown(langSel);

  root.append(el('div', { class: 'g-tg' }, head, el('div', { class: 'g-tg-grid' }, left, right)));

  // ---------- The document ----------
  let nodes = [];
  const node = (p) => nodes.find((n) => n.path === p);
  function remember(label, value, keepValue) {
    st.hist = st.hist.slice(0, st.at + 1);
    st.hist.push({ label, value });
    st.at = st.hist.length - 1;
    if (!keepValue) st.value = value;
    drawAll();
  }
  function change(value, label) {
    st.value = value;
    st.text = JSON.stringify(value, null, 2);
    st.textBad = null;
    remember(label, value);
  }
  function goTo(i) {
    st.at = Math.max(0, Math.min(st.hist.length - 1, i));
    st.value = st.hist[st.at].value;
    st.text = JSON.stringify(st.value, null, 2);
    st.textBad = null;
    drawAll();
  }
  const undo = () => goTo(st.at - 1);
  const redo = () => goTo(st.at + 1);
  function fixShape() {
    let v = st.value;
    for (const n of G.flatten(v)) {
      const want = st.locked.get(n.path);
      if (want && want !== n.type && G.LEAF.includes(want) && G.LEAF.includes(n.type)) v = G.setAt(v, n.path, G.convert(n.value, want));
    }
    change(v, 'Changed the shape back');
  }

  // ---------- Tree ----------
  let editing = null;
  function drawTree() {
    tree.textContent = '';
    if (st.source !== 'json') return drawModelTree();
    const m = jq.matcher();
    const q = jq.input.value.trim();
    let keep = null;
    let err = '';
    if (q.startsWith('$')) {
      try { keep = new Set(G.query(st.value, q)); } catch (e) { err = e.message; keep = new Set(); }
    } else if (!m.empty) keep = new Set(nodes.filter((n) => m.test(`${n.path} ${n.key} ${n.type === 'object' || n.type === 'array' ? '' : show(n.value)}`)).map((n) => n.path));
    // A match shows with its parents and, for a container, everything inside it.
    let shown = nodes;
    if (keep) {
      const vis = new Set();
      for (const p of keep) { let n = node(p); while (n) { vis.add(n.path); n = node(n.parent); } }
      shown = nodes.filter((n) => vis.has(n.path) || [...keep].some((k) => n.path.startsWith(k) && /^[.[]/.test(n.path.slice(k.length))));
    }
    const hidden = (n) => { let p = node(n.parent); while (p) { if (st.shut.has(p.path) && !keep) return true; p = node(p.parent); } return false; };
    let rows = 0;
    shown.forEach((n, i) => {
      if (n.depth === 0 || hidden(n)) return;
      rows++;
      const box = n.type === 'object' || n.type === 'array';
      const open = !st.shut.has(n.path) || !!keep;
      const on = n.path === st.sel;
      const locked = st.lock && st.locked.has(n.path) && st.locked.get(n.path) !== n.type;
      const val = editing === n.path
        ? editor(n)
        : el('span', { class: `g-tg-val is-${n.type}`, text: show(n.value), ondblclick: () => { if (!box) { editing = n.path; drawTree(); } } });
      const row = el('div', { class: `g-tg-r${on ? ' is-on' : ''}${locked ? ' is-bad' : ''}`, role: 'treeitem', 'aria-level': String(n.depth), 'aria-selected': String(on), 'aria-expanded': box ? String(open) : undefined,
        style: { paddingLeft: `${10 + (n.depth - 1) * 22}px`, animationDelay: `${Math.min(rows, 20) * 0.02}s` }, dataset: { path: n.path },
        onclick: (e) => { if (e.target.closest('input, button')) return; select(n.path); } },
      box ? el('button', { type: 'button', class: `g-tg-tw${open ? ' is-open' : ''}`, 'aria-label': open ? 'Collapse' : 'Expand', onclick: () => toggle(n.path) }, Kit.icon('chev', 14)) : el('span', { class: 'g-tg-tw is-leaf' }),
      el('b', { class: 'g-tg-key', text: typeof n.key === 'number' ? `[${n.key}]` : n.key }), val,
      on ? el('span', { class: 'g-tg-acts' },
        box && n.type === 'object' ? el('button', { type: 'button', class: 'g-tg-act', title: 'Add a key', 'aria-label': 'Add a key', onclick: () => addKey(n) }, Kit.icon('plus', 15)) : null,
        n.depth > 0 ? el('button', { type: 'button', class: 'g-tg-act', title: 'Duplicate', 'aria-label': 'Duplicate', onclick: () => duplicate(n) }, Kit.icon('copy', 15)) : null,
        !box ? el('button', { type: 'button', class: 'g-tg-act', title: 'Edit the value', 'aria-label': 'Edit the value', onclick: () => { editing = n.path; drawTree(); } }, Kit.icon('edit', 15)) : null,
        el('button', { type: 'button', class: 'g-tg-act is-danger', title: 'Delete', 'aria-label': 'Delete', onclick: () => remove(n) }, Kit.icon('trash', 15))) : null,
      el('span', { class: `g-chip g-tg-ty-chip is-${n.type}`, text: n.type }));
      tree.append(row);
      void i;
    });
    noTree.hidden = rows > 0;
    noTree.textContent = err || 'No node matches this JSONPath.';
    if (editing) { const i = tree.querySelector('.g-tg-edit'); if (i) { i.focus(); i.select(); } }
  }
  function editor(n) {
    const input = el('input', { class: 'g-field g-tg-edit', value: typeof n.value === 'string' ? n.value : JSON.stringify(n.value), 'aria-label': `Value of ${n.key}` });
    const done = (save) => {
      if (editing !== n.path) return;
      editing = null;
      if (save) {
        const typed = input.value;
        // A string stays a string unless what was typed is clearly another kind of value.
        const v = n.type === 'string' && !/^(-?\d+(\.\d+)?|true|false|null)$/.test(typed.trim()) ? typed : G.parseCell(typed);
        if (JSON.stringify(v) !== JSON.stringify(n.value)) { change(G.setAt(st.value, n.path, v), `${n.key} ${show(v).slice(0, 24)}`); return; }
      }
      drawTree();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); } });
    input.addEventListener('blur', () => done(true));
    return input;
  }
  function drawModelTree() {
    let model;
    try { model = readModel(); } catch (e) { noTree.hidden = false; noTree.textContent = e.message; return; }
    let rows = 0;
    for (const c of model.classes) {
      tree.append(el('div', { class: 'g-tg-r is-class', role: 'treeitem', 'aria-level': '1', style: { paddingLeft: '10px' } }, el('span', { class: 'g-tg-tw is-leaf' }), el('b', { class: 'g-tg-key', text: c.name }), el('span', { class: 'g-tg-val', text: `{${c.fields.length} fields}` }), el('span', { class: 'g-chip g-tg-ty-chip is-object', text: 'type' })));
      for (const f of c.fields) {
        rows++;
        tree.append(el('div', { class: 'g-tg-r', role: 'treeitem', 'aria-level': '2', style: { paddingLeft: '32px' } }, el('span', { class: 'g-tg-tw is-leaf' }), el('b', { class: 'g-tg-key', text: `${f.key}${f.optional ? '?' : ''}` }), el('span', { class: 'g-tg-val' }), el('span', { class: `g-chip g-tg-ty-chip is-${f.type.k === 'ref' ? 'object' : f.type.k}`, text: G.describe(f.type) })));
      }
    }
    noTree.hidden = rows > 0;
    noTree.textContent = 'This source has no fields yet.';
  }
  function select(p) {
    st.sel = p;
    editing = null;
    drawSel(); drawTree();
    if (st.fromNode) drawRight();
  }
  function toggle(p) { if (st.shut.has(p)) st.shut.delete(p); else st.shut.add(p); drawTree(); }
  function addKey(n) {
    let k = 'newKey', i = 2;
    while (Object.prototype.hasOwnProperty.call(n.value, k)) k = `newKey${i++}`;
    change(G.setAt(st.value, n.path, { ...n.value, [k]: '' }), `Added ${k}`);
    st.shut.delete(n.path);
    select(`${n.path}.${k}`);
  }
  function duplicate(n) {
    const parent = node(n.parent);
    if (!parent) return;
    let v;
    if (parent.type === 'array') {
      const copy = JSON.parse(JSON.stringify(n.value));
      if (copy && typeof copy === 'object' && typeof copy.index === 'number') copy.index = parent.value.length + 1;
      v = G.setAt(st.value, parent.path, [...parent.value, copy]);
      change(v, `Added ${G.singular(String(parent.key)).replace(/Item$/, ' item')} ${parent.value.length + 1}`);
    } else {
      let k = `${n.key}Copy`, i = 2;
      while (Object.prototype.hasOwnProperty.call(parent.value, k)) k = `${n.key}Copy${i++}`;
      change(G.setAt(st.value, parent.path, { ...parent.value, [k]: JSON.parse(JSON.stringify(n.value)) }), `Copied ${n.key}`);
    }
  }
  function remove(n) {
    const parent = node(n.parent);
    change(G.removeAt(st.value, n.path), `Deleted ${typeof n.key === 'number' ? `${parent ? parent.key : ''}[${n.key}]` : n.key}`);
    st.sel = parent && parent.depth > 0 ? parent.path : (nodes[1] || {}).path || '$';
    drawSel();
  }
  tree.addEventListener('keydown', (e) => {
    if (e.target.closest('input')) return;
    const vis = [...tree.querySelectorAll('.g-tg-r[data-path]')].map((r) => r.dataset.path);
    const i = vis.indexOf(st.sel);
    const n = node(st.sel);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const j = Math.max(0, Math.min(vis.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))); if (vis[j]) select(vis[j]); tree.focus(); }
    else if (n && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && (n.type === 'object' || n.type === 'array')) { e.preventDefault(); if ((e.key === 'ArrowLeft') !== st.shut.has(n.path)) toggle(n.path); }
    else if (n && e.key === 'Enter' && n.type !== 'object' && n.type !== 'array') { e.preventDefault(); editing = n.path; drawTree(); }
    else if (n && e.key === 'Delete') { e.preventDefault(); remove(n); tree.focus(); }
  });

  // ---------- Code ----------
  let typing = 0;
  codeIn.addEventListener('input', () => {
    if (st.source !== 'json') { st.texts[st.source] = codeIn.value; clearTimeout(typing); typing = setTimeout(() => { drawRight(); drawTree(); }, 250); return; }
    st.text = codeIn.value;
    const err = G.jsonError(st.text);
    st.textBad = err;
    drawCodeErr();
    clearTimeout(typing);
    if (!err) typing = setTimeout(() => { st.value = JSON.parse(st.text); remember('Edited the text', st.value, true); }, 400);
  });
  function drawCodeErr() {
    const err = st.source === 'json' ? st.textBad : null;
    codeErr.hidden = !err;
    codeErr.textContent = err ? `Not JSON yet: ${err.message} at line ${err.line}, column ${err.column}. The tree and the types keep the last good version.` : '';
    codeIn.classList.toggle('is-bad', !!err);
  }

  // ---------- Table ----------
  function drawTable() {
    table.textContent = '';
    if (st.source !== 'json') { tableCap.textContent = 'The table reads JSON. Switch the source to JSON to edit values as a table.'; return; }
    const cur = node(st.sel);
    const isRows = (n) => n && n.type === 'array' && n.value.length && n.value.every((x) => x && typeof x === 'object' && !Array.isArray(x));
    let arr = isRows(cur) ? cur : null;
    for (let p = cur && node(cur.parent); !arr && p; p = node(p.parent)) if (isRows(p)) arr = p;
    if (!arr) arr = nodes.find(isRows);
    if (!arr) { tableCap.textContent = 'No list of objects to show as a table. Select one in the tree.'; return; }
    const cols = [];
    for (const r of arr.value) for (const [k, v] of Object.entries(r)) if (!cols.includes(k) && (v === null || typeof v !== 'object')) cols.push(k);
    const t = el('table', {}, el('thead', {}, el('tr', {}, cols.map((c) => el('th', { scope: 'col', text: c[0].toUpperCase() + c.slice(1) })))));
    const tb = el('tbody');
    arr.value.forEach((r, i) => {
      tb.append(el('tr', { style: { animationDelay: `${i * 0.04}s` } }, cols.map((c) => {
        const path = `${arr.path}[${i}].${c}`;
        const td = el('td', { tabindex: '0', text: r[c] === undefined ? '' : typeof r[c] === 'string' ? r[c] : JSON.stringify(r[c]), title: 'Click to edit' });
        const edit = () => {
          if (td.querySelector('input')) return;
          const input = el('input', { class: 'g-field g-tg-edit', value: td.textContent, 'aria-label': `${c} of row ${i + 1}` });
          td.textContent = ''; td.append(input); input.focus(); input.select();
          const done = (save) => {
            if (!input.isConnected) return;
            const before = r[c];
            const v = typeof before === 'string' ? input.value : G.parseCell(input.value);
            if (save && JSON.stringify(v) !== JSON.stringify(before)) change(G.setAt(st.value, path, v), `${arr.key}[${i}].${c} ${show(v).slice(0, 18)}`);
            else drawTable();
          };
          input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); } });
          input.addEventListener('blur', () => done(true));
        };
        td.addEventListener('click', edit);
        td.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); edit(); } });
        return td;
      })));
    });
    t.append(tb);
    table.append(t);
    tableCap.textContent = `Table view lists the ${arr.key} array. Click a cell to edit in place.`;
  }

  // ---------- Drawing ----------
  function drawSel() {
    const n = st.source === 'json' ? node(st.sel) : null;
    lockRow.hidden = st.source !== 'json';
    selPath.textContent = n ? n.path : '';
    tySel.textContent = '';
    if (n && G.LEAF.includes(n.type)) {
      for (const t of G.LEAF) tySel.append(el('option', { value: t, text: t }));
      tySel.disabled = false;
      tySel.value = n.type;
    } else {
      tySel.append(el('option', { value: '', text: n ? `${n.type}, has children` : 'Nothing selected' }));
      tySel.disabled = true;
      tySel.value = '';
    }
  }
  function drawLeft() {
    body.textContent = '';
    body.className = `g-tg-body is-${st.view}`;
    const treePart = el('div', { class: 'g-tg-pane' }, tree, noTree);
    const codePart = el('div', { class: 'g-tg-pane is-code' }, codeIn, codeErr);
    if (st.view === 'tree') body.append(treePart);
    else if (st.view === 'code') body.append(codePart);
    else if (st.view === 'split') body.append(treePart, codePart);
    else body.append(el('div', { class: 'g-tg-pane' }, table, tableCap));
    const t = st.source === 'json' ? st.text : st.texts[st.source];
    if (codeIn.value !== t) codeIn.value = t;
    codeIn.placeholder = st.source === 'json' ? 'Paste JSON here' : `Paste ${G.SOURCES.find((s) => s.id === st.source).label} here`;
    drawCodeErr();
    drawTree();
    if (st.view === 'table') drawTable();
  }
  function drawHistory() {
    chips.textContent = '';
    const start = Math.max(0, st.hist.length - 6);
    st.hist.slice(start).forEach((h, k) => {
      const i = start + k;
      chips.append(el('button', { type: 'button', class: `g-tg-chip${i > st.at ? ' is-undone' : ''}${i === st.at ? ' is-now' : ''}`, title: i === st.at ? 'Where you are now' : 'Go back to this point', onclick: () => goTo(i) }, h.label));
    });
    if (start) chips.prepend(el('span', { class: 'g-cap', text: `${start} earlier` }));
    undoBtn.disabled = st.at === 0;
    redoBtn.disabled = st.at >= st.hist.length - 1;
  }
  function rootName() {
    if (st.opts.rootName) return G.pascal(st.opts.rootName);
    if (st.fromNode && st.source === 'json') { const n = node(st.sel); if (n && n.depth) return G.pascal(n.type === 'array' ? G.singular(String(n.key)) : String(n.key)); }
    return G.rootFromFile(st.name);
  }
  function readModel() {
    if (st.source !== 'json') return G.read(st.source, st.texts[st.source], rootName());
    let v = st.value;
    let name = rootName();
    if (st.fromNode) {
      const n = node(st.sel);
      if (n && n.depth) {
        v = n.value;
        // A list names its items after itself: plates gives Plate.
        if (n.type === 'array' && !st.opts.rootName) return G.fromJson(v, G.pascal(String(n.key)), st.opts);
      } else name = rootName();
    }
    return G.fromJson(v, name, st.opts);
  }
  let lastCode = '';
  function drawRight() {
    const n = node(st.sel);
    const fromNode = st.fromNode && st.source === 'json' && n && n.depth;
    genCap.textContent = `${fromNode ? `From ${n.path}${n.type === 'array' ? ', one class' : ''}. ` : 'From the whole document. '}${G.LANGS.length} target languages.`;
    let model, code = '', err = '';
    try { model = readModel(); code = G.generate(st.lang, model, { ...st.opts, justTypes: st.just }); } catch (e) { err = e.message; }
    lastCode = err ? '' : code;
    codeBox.textContent = '';
    codeBox.classList.toggle('is-bad', !!err);
    if (err) codeBox.append(el('div', { class: 'g-tg-generr' }, Kit.icon('warn', 18), el('span', { text: `Nothing generated: ${err}` })));
    const lines = err ? [] : code.split('\n');
    const KW = /\b(export|interface|type|class|struct|pub|public|private|partial|data|val|let|var|use|using|import|from|package|func|return|def|static|enum|case|schema|query|get|set|derive|dataclass|Serializable|Codable|TypedDict|true|false|null)\b/;
    lines.forEach((l, i) => {
      const row = el('div', { class: 'g-tg-line', style: { animationDelay: `${Math.min(i, 30) * 0.02}s` } }, el('span', { class: 'g-tg-ln', text: String(i + 1) }));
      const text = el('span', { class: 'g-tg-lt' });
      for (const part of l.split(/(\s+|[{}()[\]<>:;,=?]|"[^"]*"|`[^`]*`)/)) {
        if (!part) continue;
        text.append(KW.test(part) && part.replace(KW, '') === '' ? el('span', { class: 'is-kw', text: part }) : /^["`]/.test(part) ? el('span', { class: 'is-str', text: part }) : /^[A-Z][A-Za-z0-9]*$/.test(part) && model && model.classes.some((c) => c.name === part) ? el('span', { class: 'is-ty', text: part }) : document.createTextNode(part));
      }
      row.append(text);
      codeBox.append(row);
    });
    lineCap.textContent = err ? '' : `${lines.length} lines, ${size(bytes(code))}`;
    inferred.textContent = '';
    if (model) for (const c of G.summary(model)) inferred.append(el('div', { class: 'g-tg-infrow' }, el('b', { text: c.name }), el('span', { text: c.fields || 'no fields' })));
    if (langSel.value !== st.lang) langSel.value = st.lang;
    justSw.draw(); nodeSw.draw();
  }
  function drawHead() {
    const t = st.source === 'json' ? st.text : st.texts[st.source];
    srcCap.textContent = `${st.source === 'json' ? st.name : `${G.rootFromFile(st.name).replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()}.${({ schema: 'schema.json', typescript: 'ts', graphql: 'graphql' })[st.source]}`}, ${size(bytes(t))}. Generates on this computer as you type, no network.`;
    srcSeg.draw(); viewSeg.draw(); lockSw.draw();
  }
  function drawBad() {
    const flagged = st.lock && st.source === 'json' ? G.flatten(st.value).filter((n) => st.locked.has(n.path) && st.locked.get(n.path) !== n.type) : [];
    bad.hidden = !flagged.length;
    if (flagged.length) {
      const f = flagged[0];
      badText.textContent = `Shape lock: ${f.key} must stay ${st.locked.get(f.path)}, it is now ${f.type}.${flagged.length > 1 ? ` ${flagged.length - 1} more changed.` : ''}`;
      if (document.body.classList.contains('bsg-anim')) { bad.classList.remove('is-shake'); void bad.offsetWidth; bad.classList.add('is-shake'); }
    }
  }
  function drawAll() {
    nodes = st.source === 'json' ? G.flatten(st.value) : [];
    if (st.source === 'json' && !node(st.sel)) st.sel = (nodes[1] || nodes[0]).path;
    drawHead(); drawSel(); drawBad(); drawLeft(); drawHistory(); drawRight();
  }

  // ---------- Sources, files and options ----------
  function setSource(kind) {
    if (kind === st.source) return;
    // A source that is still empty starts as what the current document already says, in that language.
    if (kind !== 'json' && !st.texts[kind].trim()) {
      try { st.texts[kind] = G.generate(kind, readModel(), { ...st.opts, justTypes: true }); } catch { st.texts[kind] = ''; }
    }
    st.source = kind;
    if (kind !== 'json' && st.view === 'table') st.view = 'code';
    remember(`Source ${G.SOURCES.find((s) => s.id === kind).label}`, st.value, true);
  }
  async function openFile() {
    const f = await api.textOpen();
    if (!f) return;
    if (!f.ok) { Kit.toast(f.error, { error: true }); return; }
    const kind = /\.(ts|d\.ts)$/i.test(f.name) ? 'typescript' : /\.(graphql|gql)$/i.test(f.name) ? 'graphql' : /schema/i.test(f.name) ? 'schema' : 'json';
    if (kind === 'json') {
      const err = G.jsonError(f.text);
      if (err) { Kit.toast(`${f.name} is not JSON: ${err.message} at line ${err.line}.`, { error: true }); return; }
      st.value = JSON.parse(f.text);
      st.text = JSON.stringify(st.value, null, 2);
      st.textBad = null;
      st.shut = new Set();
      st.sel = '$';
    } else st.texts[kind] = f.text;
    st.name = f.name;
    st.source = kind;
    remember(`Opened ${f.name}`, st.value, true);
  }
  function codeName() {
    const l = G.LANGS.find((x) => x.id === st.lang);
    const base = G.rootFromFile(rootName()).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
    return `${base}.${l.ext}`;
  }
  async function copyCode() {
    if (!lastCode) { Kit.toast('There is no code to copy yet.', { error: true }); return; }
    try { await navigator.clipboard.writeText(lastCode); Kit.toast('Copied to the clipboard.'); } catch { Kit.toast('The clipboard is not available right now.', { error: true }); }
  }
  async function saveCode() {
    if (!lastCode) { Kit.toast('There is no code to save yet.', { error: true }); return; }
    const r = await api.textSave(lastCode, codeName());
    if (r && r.ok) Kit.toast(`Saved ${r.name}.`);
  }
  async function options() {
    const work = { ...st.opts };
    const rows = G.OPTIONS.map((o) => {
      let control;
      if (typeof o.def === 'boolean') {
        const input = el('input', { type: 'checkbox', role: 'switch', 'aria-label': o.label });
        input.checked = !!work[o.id];
        input.addEventListener('change', () => { work[o.id] = input.checked; });
        control = el('label', { class: 'g-switch' }, input, el('span'));
      } else if (o.choices) {
        const s = el('select', { 'aria-label': o.label }, o.choices.map(([v, t]) => el('option', { value: v, text: t })));
        s.value = work[o.id];
        s.addEventListener('change', () => { work[o.id] = s.value; });
        control = el('div', { class: 'g-tg-optsel' }, s);
        requestAnimationFrame(() => Kit.dropdown(s));
      } else {
        const input = el('input', { class: 'g-field', value: work[o.id], placeholder: G.rootFromFile(st.name), 'aria-label': o.label });
        input.addEventListener('input', () => { work[o.id] = input.value.trim(); });
        control = input;
      }
      const def = typeof o.def === 'boolean' ? (o.def ? 'on' : 'off') : o.choices ? o.choices.find((c) => c[0] === o.def)[1] : 'empty';
      return el('div', { class: 'g-tg-opt' }, el('div', { class: 'g-grow' }, el('b', { text: o.label }), el('span', { class: 'g-cap', text: `${o.hint} Default: ${def}.` })), control);
    });
    const r = await Kit.dialog({ title: 'Type generator options', body: [el('div', { class: 'g-tg-opts' }, rows)], actions: [{ label: 'Use the defaults', value: 'reset', icon: 'undo' }, { label: 'Cancel', value: null }, { label: 'Apply', value: 'ok', kind: 'filled' }] });
    if (r === 'reset') st.opts = G.defaults();
    else if (r === 'ok') st.opts = work;
    else return;
    remember('Changed the options', st.value, true);
  }

  root.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
  });

  drawAll();
  ui.types = {
    state: () => st, select, setSource, undo, redo, goTo, options,
    set(over) {
      if (over.value !== undefined) { st.value = over.value; st.text = JSON.stringify(over.value, null, 2); }
      for (const k of ['view', 'sel', 'lang', 'just', 'fromNode', 'source']) if (over[k] !== undefined) st[k] = over[k];
      if (over.lock !== undefined) { st.lock = over.lock; st.locked = new Map(over.lock ? G.flatten(st.value).map((n) => [n.path, n.type]) : []); }
      if (over.filter !== undefined) { jq.input.value = over.filter; }
      if (over.change) { const [p, v, label] = over.change; change(G.setAt(st.value, p, v), label); return; }
      drawAll();
    },
  };
  ui.addCommand({ label: 'Type generator and JSON editor', run: () => ui.showWorkspace('types') });
  ui.onShow('types', () => (st.view === 'code' ? codeIn : tree).focus());
})();
