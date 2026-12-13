// Open in your editor: the editors found on this computer, with search and a remembered choice;
// what opens (the project folder as a workspace root, the current file, or the last export);
// and the order Visual Studio Code is looked for in. Ctrl+Alt+E opens straight away when the
// choice is remembered.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const el = Kit.el;
  const api = window.bsg && window.bsg.editors;
  const root = document.getElementById('ws-editor');
  if (!root) return;
  const motion = () => document.body.classList.contains('bsg-anim');
  const st = { editors: [], chosen: null, remember: true, what: 'folder', preview: null, busy: false, platform: '' };
  const WHAT = [['folder', 'Project folder', 'Workspace root'], ['file', 'Current file', 'Single file'], ['export', 'Last export', 'Exported file']];

  // The file in front: the open project, or the G-code in Preview.
  const currentFile = () => (ui.project && ui.project()?.path) || (ui.gcodePath && ui.gcodePath()) || null;
  const chosen = () => st.editors.find((e) => e.id === st.chosen && !e.missing) || null;

  // ---------- Left: the editors ----------
  const find = Kit.search({ label: 'Search editors', placeholder: 'Search editors', onChange: () => drawList() });
  const list = el('div', { class: 'g-ed-list', role: 'listbox', 'aria-label': 'Editors found on this computer' });
  const none = el('div', { class: 'g-ed-none', hidden: true },
    el('span', { class: 'g-ed-nonei' }, Kit.icon('warn', 40)),
    el('strong', { text: 'No editor found' }),
    el('p', { text: 'Checked the code command, per-user, machine-wide, Insiders and portable installs. Add an editor yourself, or get Visual Studio Code from its official download page.' }),
    el('div', { class: 'g-ed-noneacts' },
      el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => api && api.download() }, Kit.icon('download', 18), 'Get Visual Studio Code'),
      el('button', { type: 'button', class: 'g-btn is-text', onclick: () => addEditor() }, Kit.icon('plus', 18), 'Add an editor')));
  const noMatch = el('p', { class: 'g-cap g-ed-nomatch', text: 'No editor matches this search.', hidden: true });
  const rememberSw = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Remember this choice' });
  rememberSw.addEventListener('change', async () => { if (api) apply(await api.remember(rememberSw.checked)); });
  const left = el('section', { class: 'g-glass g-ed-left', dataset: { g: 'panel' } },
    el('div', { class: 'g-ed-head' }, el('h2', { text: 'Open with' }), el('p', { class: 'g-cap', text: 'Editors found on this computer. Your choice is remembered.' })),
    find.el, el('div', { class: 'g-ed-scroll' }, list, noMatch, none),
    el('div', { class: 'g-ed-row g-ed-addrow' }, el('span', { class: 'g-ed-plus' }, Kit.icon('plus', 20)),
      el('div', { class: 'g-grow' }, el('b', { text: 'Add an editor' }), el('span', { class: 'g-cap', text: 'Pick any program that opens a folder or a file.' })),
      el('button', { type: 'button', class: 'g-btn is-tonal', id: 'ed-add', onclick: () => addEditor() }, Kit.icon('folder', 18), 'Browse')),
    el('label', { class: 'g-ed-row' },
      el('div', { class: 'g-grow' }, el('b', { text: 'Remember this choice' }), el('span', { class: 'g-cap', text: 'Use the chosen editor without asking next time.' })),
      el('span', { class: 'g-switch' }, rememberSw, el('span'))));

  function row(e) {
    const on = e.id === st.chosen && !e.missing;
    const actions = [];
    if (e.kind === 'Added by you') actions.push(el('button', { type: 'button', class: 'g-btn is-text g-ed-x', 'aria-label': `Remove ${e.name}`, title: 'Remove', onclick: async (ev) => { ev.stopPropagation(); apply(await api.remove(e.id)); } }, Kit.icon('x', 16)));
    return el('div', { class: 'g-ed-item' + (on ? ' is-on' : '') + (e.missing ? ' is-missing' : ''), role: 'option', 'aria-selected': String(on), dataset: { id: e.id } },
      el('span', { class: 'g-ed-tile' }, Kit.icon('code', 22)),
      el('div', { class: 'g-grow g-ed-what' }, el('b', { text: e.name }), el('span', { class: 'g-cap g-ed-path', text: e.missing ? 'Not found any more: ' + e.file : e.file, title: e.file })),
      el('span', { class: 'g-chip', text: e.folders ? e.kind : e.kind + ', files only' }), ...actions,
      el('button', { type: 'button', class: 'g-btn ' + (on ? 'is-filled' : 'is-tonal') + ' g-ed-pick', 'aria-pressed': String(on), disabled: e.missing, onclick: () => pick(e.id) }, on ? Kit.icon('check', 16) : null, on ? 'Chosen' : 'Choose'));
  }
  function drawList() {
    const m = find.matcher();
    const shown = st.editors.filter((e) => m.test(`${e.name} ${e.kind} ${e.file}`));
    list.replaceChildren(...shown.map(row));
    none.hidden = st.editors.length > 0;
    noMatch.hidden = !st.editors.length || shown.length > 0;
    rememberSw.checked = st.remember;
  }

  // ---------- Right: what opens ----------
  const whatSeg = el('div', { class: 'g-seg g-ed-seg', role: 'group', 'aria-label': 'What to open' });
  const tree = el('div', { class: 'g-ed-tree', 'aria-live': 'polite' });
  const stage = el('div', { class: 'g-ed-stage' }, tree);
  const openBtn = el('button', { type: 'button', class: 'g-btn is-filled', id: 'ed-open', dataset: { g: 'cta' }, onclick: () => open() });
  const openCap = el('span', { class: 'g-cap' });
  const whatCard = el('section', { class: 'g-glass g-ed-whatcard', dataset: { g: 'panel-r' } },
    el('div', { class: 'g-ed-head' }, el('h2', { text: 'What opens' }), el('p', { class: 'g-cap', text: 'Folders open as a workspace root, files open on their own' })),
    whatSeg, stage,
    el('div', { class: 'g-ed-foot' }, openBtn, el('span', { class: 'g-kbd', text: 'Ctrl+Alt+E' }), el('span', { class: 'g-spacer' }), openCap));
  const order = el('div', { class: 'g-ed-order' });
  const orderCard = el('section', { class: 'g-glass g-ed-ordercard', dataset: { g: 'panel-r' } },
    el('span', { class: 'g-ed-lbl', text: 'Visual Studio Code is looked for in this order' }), order,
    el('p', { class: 'g-cap', text: 'Anything the app exports, such as G-code, can open the same way. Only files opened in this window, or the export you just saved, are handed to an editor.' }));

  const size = (n) => (n < 1024 ? `${n} bytes` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
  function drawWhat() {
    whatSeg.replaceChildren(...WHAT.map(([v, label]) => {
      const on = v === st.what;
      return el('button', { type: 'button', 'aria-pressed': String(on), dataset: { v }, onclick: () => { st.what = v; refreshPreview(); } }, on ? Kit.icon('check', 15) : null, label);
    }));
    const p = st.preview;
    const lines = [];
    if (!p) lines.push(el('div', { class: 'g-ed-line is-head' }, Kit.icon('info', 15), el('span', { text: st.what === 'export' ? 'Nothing has been exported in this session yet.' : 'Open a project or G-code first.' })));
    else if (p.folder) {
      lines.push(el('div', { class: 'g-ed-line is-head' }, Kit.icon('folder', 15), el('span', { text: p.name })));
      for (const it of p.items) lines.push(el('div', { class: 'g-ed-line', style: { paddingLeft: '22px' } }, Kit.icon(it.folder ? 'folder' : 'file', 15), el('span', { text: it.name })));
    } else {
      lines.push(el('div', { class: 'g-ed-line is-head' }, Kit.icon('file', 15), el('span', { text: p.name })));
      lines.push(el('div', { class: 'g-ed-line', style: { paddingLeft: '22px' } }, el('span', { text: st.what === 'export' ? 'Exported in this session' : 'Opens on its own, no folder around it' })));
      lines.push(el('div', { class: 'g-ed-line', style: { paddingLeft: '22px' } }, el('span', { text: `${size(p.size)}, changed ${new Date(p.modified).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short', hour12: false })}` })));
    }
    tree.replaceChildren(...lines);
    const e = chosen();
    const blocked = !api ? 'Opening an editor works in the desktop app' : !e ? 'Add or install an editor first' : !p ? 'Nothing to open yet' : st.what === 'folder' && !e.folders ? `${e.name} opens files, not folders` : '';
    openBtn.replaceChildren(Kit.icon('code', 18), e ? `Open in ${e.name}` : 'No editor to open with');
    openBtn.disabled = !!blocked || st.busy;
    openCap.textContent = blocked || WHAT.find((w) => w[0] === st.what)[2];
    const vs = st.platform === 'darwin'
      ? ['code on PATH', 'Applications folder', 'Your Applications folder', 'Insiders', 'Added by you']
      : st.platform === 'win32' ? ['code on PATH', 'Per-user install', 'Machine install', 'Insiders', 'Portable, added by you'] : ['code on PATH', 'code-insiders on PATH', 'VSCodium and others on PATH', 'Added by you'];
    order.replaceChildren(...vs.map((label, i) => el('span', { class: 'g-chip g-ed-step' }, el('b', { text: String(i + 1) }), label)));
  }

  async function refreshPreview() {
    st.preview = api ? await api.preview(st.what, currentFile()).catch(() => null) : null;
    drawWhat();
  }
  function apply(r) {
    if (!r) return;
    if (r.ok === false && r.error) Kit.toast(r.error, { tone: 'warn' });
    if (r.editors) { st.editors = r.editors; st.chosen = r.chosen; st.remember = r.remember; st.platform = r.platform || st.platform; }
    drawList();
    drawWhat();
  }
  async function pick(id) { if (api) apply(await api.choose(id)); }
  async function addEditor() {
    if (!api) return;
    const r = await api.add();
    if (r && r.canceled) return;
    apply(r);
  }

  // The folder flies toward the editor with a burst, then a toast says what was sent.
  function fly() {
    if (!motion()) return;
    const f = el('span', { class: 'g-ed-fly', 'aria-hidden': 'true' }, Kit.icon(st.what === 'folder' ? 'folder' : 'file', 22));
    const b = el('span', { class: 'g-burst g-ed-burst', 'aria-hidden': 'true' });
    stage.append(f, b);
    setTimeout(() => { f.remove(); b.remove(); }, 1400);
  }
  async function open() {
    const e = chosen();
    if (!api || !e || st.busy) return;
    st.busy = true;
    drawWhat();
    try {
      const r = await api.open(e.id, st.what, currentFile());
      if (r && r.ok) {
        fly();
        const name = st.preview ? st.preview.name : 'The file';
        Kit.toast(st.what === 'folder' ? `Sent to ${r.name}. ${name} opens as a workspace root.` : `Sent to ${r.name}. ${name} opens on its own.`);
      } else Kit.toast((r && r.error) || 'The editor could not be started.', { tone: 'warn' });
    } finally { st.busy = false; drawWhat(); }
  }

  root.append(el('div', { class: 'g-ed' }, left, el('div', { class: 'g-ed-right' }, whatCard, orderCard)));

  async function load() {
    if (!api) { drawList(); drawWhat(); return; }
    apply(await api.list());
    await refreshPreview();
  }
  document.addEventListener('bsg:project-switch', () => { if (!root.hidden) refreshPreview(); });
  ui.onShow('editor', () => load());
  load();

  // Ctrl+Alt+E: straight to the remembered editor, or to this page to choose one.
  document.addEventListener('keydown', async (ev) => {
    if (!(ev.ctrlKey && ev.altKey && !ev.shiftKey && ev.key.toLowerCase() === 'e')) return;
    ev.preventDefault();
    if (api && st.remember && chosen() && currentFile()) { st.what = 'folder'; await refreshPreview(); if (!openBtn.disabled) { open(); return; } }
    ui.showWorkspace('editor');
  });
  ui.addCommand({ label: 'Open in your editor', key: 'Ctrl+Alt+E', run: () => ui.showWorkspace('editor') });
  ui.editorHandOff = { load, pick, open, state: () => ({ ...st }) };
})();
