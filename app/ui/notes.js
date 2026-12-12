// Project notes: a rich text editor for notes kept with the open project. A list of the project's
// notes with search, the editor with its toolbar, and the note's settings: save as you type,
// spelling language, a full or minimal toolbar, a plain text plate label, paste from a web page
// (cleaned to words, lists and tables), and the note's own history.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const el = Kit.el;
  const R = window.BsgRichDoc;
  const api = window.bsg.notes;
  const root = document.getElementById('ws-notes');
  const LABEL_MAX = 40;

  const st = { project: '', name: '', notes: [], labels: {}, note: null, saved: 0, dirty: false, settings: { autosave: true, spell: 'en-GB', toolbar: 'full' }, langs: [], plate: 1, timer: 0 };
  const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  const when = (t) => {
    const d = new Date(t), now = new Date();
    if (d.toDateString() === now.toDateString()) return `Edited today at ${clock(t)}`;
    return `Edited ${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}`;
  };
  const projectNow = () => { const p = ui.project && ui.project(); return p && p.path ? p : null; };

  // ---------- Left: the project's notes ----------
  const find = Kit.search({ label: 'Search notes', placeholder: 'Search notes', onChange: () => drawList() });
  const list = el('div', { class: 'g-nt-list', role: 'listbox', 'aria-label': 'Notes' });
  const none = el('p', { class: 'g-cap g-nt-none' });
  const left = el('section', { class: 'g-glass g-nt-left', dataset: { g: 'panel' } },
    el('h2', { text: 'Project notes' }), find.el, list, none, el('div', { class: 'g-spacer' }),
    el('button', { type: 'button', class: 'g-btn is-tonal g-nt-new', onclick: () => newNote() }, Kit.icon('plus', 16), 'New note'));
  function drawList() {
    const m = find.matcher();
    const shown = st.notes.filter((n) => m.empty || m.test(`${n.title}\n${n.text}`));
    list.textContent = '';
    for (const n of shown) {
      const on = st.note && st.note.id === n.id;
      list.append(el('button', { type: 'button', role: 'option', 'aria-selected': String(on), class: `g-nt-item${on ? ' is-on' : ''}`, onclick: () => open(n.id) },
        Kit.icon('file', 20), el('span', { class: 'g-grow' }, el('b', { text: n.title }), el('span', { class: 'g-cap', text: when(n.at) }))));
    }
    none.hidden = shown.length > 0;
    none.textContent = st.notes.length ? 'No note matches.' : 'No notes yet. New note starts one.';
  }

  // ---------- Centre: the editor ----------
  const title = el('h1', { text: 'Notes' });
  const sub = el('p', { class: 'g-cap' });
  const saved = el('span', { class: 'g-nt-saved', 'aria-live': 'polite' });
  const blockSel = el('select', { 'aria-label': 'Text style' },
    ...[['p', 'Paragraph'], ['h1', 'Heading'], ['h2', 'Subheading'], ['quote', 'Quote']].map(([v, t]) => el('option', { value: v, text: t })));
  blockSel.addEventListener('change', () => { exec('formatBlock', blockSel.value === 'quote' ? 'blockquote' : blockSel.value); editor.focus(); });
  const tool = (icon, label, fn, full) => el('button', { type: 'button', class: 'g-nt-tool', 'aria-label': label, title: label, dataset: { full: full ? '1' : '' },
    onmousedown: (e) => e.preventDefault(), onclick: () => { fn(); editor.focus(); changed(); } }, typeof icon === 'string' ? Kit.icon(icon, 18) : icon);
  const glyph = (t, style) => el('span', { class: 'g-nt-glyph', style, text: t });
  const bBtn = tool(glyph('B', { fontWeight: '800' }), 'Bold', () => exec('bold'));
  const iBtn = tool(glyph('I', { fontStyle: 'italic', fontFamily: 'Georgia, serif' }), 'Italic', () => exec('italic'));
  const uBtn = tool(glyph('U', { textDecoration: 'underline' }), 'Underline', () => exec('underline'));
  const ulBtn = tool(listIcon(false), 'Bulleted list', () => exec('insertUnorderedList'));
  const olBtn = tool(listIcon(true), 'Numbered list', () => exec('insertOrderedList'));
  const linkBtn = tool(chainIcon(), 'Link', () => link());
  const tableBtn = tool('grid', 'Table', () => table(), true);
  const undoBtn = tool('undo', 'Undo', () => exec('undo'));
  const redoBtn = tool(el('span', { class: 'g-nt-flip' }, Kit.icon('undo', 18)), 'Redo', () => exec('redo'));
  const bar = el('div', { class: 'g-glass g-nt-bar', role: 'toolbar', 'aria-label': 'Text tools' },
    el('div', { class: 'g-nt-block' }, blockSel), el('span', { class: 'g-nt-sep' }), bBtn, iBtn, uBtn, el('span', { class: 'g-nt-sep' }), ulBtn, olBtn, linkBtn, tableBtn,
    el('div', { class: 'g-spacer' }), undoBtn, redoBtn);
  Kit.dropdown(blockSel);
  const editor = el('div', { class: 'g-nt-doc', contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Note text', spellcheck: 'true' });
  const words = el('span');
  const where = el('span');
  const mid = el('section', { class: 'g-glass g-nt-mid', dataset: { g: 'panel' } },
    el('div', { class: 'g-nt-head' }, el('div', { class: 'g-grow' }, title, sub), saved),
    bar, el('div', { class: 'g-nt-paper' }, editor),
    el('div', { class: 'g-nt-foot' }, words, where, el('div', { class: 'g-spacer' }), el('span', { text: 'Bundled editor, no cloud script, no API key' })));

  function listIcon(numbered) {
    const ns = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(ns, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '18'); s.setAttribute('height', '18'); s.setAttribute('aria-hidden', 'true');
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round');
    for (const y of [6, 12, 18]) {
      const l = document.createElementNS(ns, 'path'); l.setAttribute('d', `M10 ${y}h10`); s.append(l);
      const m = document.createElementNS(ns, 'path');
      m.setAttribute('d', numbered ? `M4 ${y - 2}h1.5v4` : `M4.5 ${y}h.01`);
      if (!numbered) m.setAttribute('stroke-width', '3');
      s.append(m);
    }
    return s;
  }
  function chainIcon() {
    const ns = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(ns, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '18'); s.setAttribute('height', '18'); s.setAttribute('aria-hidden', 'true');
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round');
    for (const d of ['M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1', 'M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1']) {
      const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); s.append(p);
    }
    return s;
  }
  // The editor's own commands. They act on the selection and keep the browser's undo history.
  function exec(cmd, value) { document.execCommand(cmd, false, value); state(); }
  function state() {
    const q = (c) => { try { return document.queryCommandState(c); } catch { return false; } };
    for (const [b, c] of [[bBtn, 'bold'], [iBtn, 'italic'], [uBtn, 'underline'], [ulBtn, 'insertUnorderedList'], [olBtn, 'insertOrderedList']]) b.setAttribute('aria-pressed', String(q(c)));
    const sel = window.getSelection();
    const n = sel && sel.anchorNode && editor.contains(sel.anchorNode) ? sel.anchorNode : null;
    where.textContent = n ? `Path: ${R.pathOf(n.nodeType === 1 ? n : n.parentNode, editor)}` : '';
    let b = n && (n.nodeType === 1 ? n : n.parentNode);
    while (b && b !== editor && !/^(P|H1|H2|BLOCKQUOTE)$/.test(b.tagName)) b = b.parentNode;
    const v = b && b !== editor ? ({ P: 'p', H1: 'h1', H2: 'h2', BLOCKQUOTE: 'quote' })[b.tagName] : 'p';
    if (blockSel.value !== v) blockSel.value = v;
    linkBtn.setAttribute('aria-pressed', String(!!(n && (n.nodeType === 1 ? n : n.parentNode).closest('a'))));
  }
  async function link() {
    const sel = window.getSelection();
    const range = sel && sel.rangeCount && editor.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    const input = el('input', { class: 'g-field', type: 'url', placeholder: 'https://', 'aria-label': 'Web address', spellcheck: 'false' });
    const err = el('p', { class: 'g-cap g-nt-err', hidden: true });
    const v = await Kit.dialog({ title: 'Add a link', body: (done) => {
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done('ok'); } });
      setTimeout(() => input.focus(), 30);
      return [el('p', { text: 'Only https web addresses and mail addresses stay links. The link opens in your browser, never inside the app.' }), input, err];
    }, actions: [{ label: 'Cancel', value: null }, { label: 'Remove link', value: 'off', icon: 'trash' }, { label: 'Add link', value: 'ok', kind: 'filled', icon: 'check' }] });
    editor.focus();
    if (range) { sel.removeAllRanges(); sel.addRange(range); }
    if (v === 'off') { exec('unlink'); changed(); return; }
    if (v !== 'ok') return;
    const href = R.safeHref(input.value);
    if (!href) { Kit.toast('Only https and mail addresses can be links.', { error: true }); return; }
    if (range && range.collapsed) exec('insertText', href);
    if (range && range.collapsed) { const s2 = window.getSelection(); s2.modify('extend', 'backward', 'character'); for (let i = 1; i < href.length; i++) s2.modify('extend', 'backward', 'character'); }
    exec('createLink', href);
    changed();
  }
  function table() {
    const doc = { blocks: [{ t: 'table', head: true, rows: [['Plate', 'Ink', 'Layer', 'Time'], ['', '', '', '']] }, { t: 'p', runs: [] }] };
    insertNodes(R.toNodes(doc, document));
  }
  function insertNodes(nodes) {
    const sel = window.getSelection();
    let range = sel && sel.rangeCount && editor.contains(sel.anchorNode) ? sel.getRangeAt(0) : null;
    if (!range) { range = document.createRange(); range.selectNodeContents(editor); range.collapse(false); }
    // Blocks go after the block the caret is in, never inside a paragraph.
    let b = range.endContainer;
    while (b && b.parentNode !== editor && b !== editor) b = b.parentNode;
    const frag = document.createDocumentFragment();
    for (const n of nodes) frag.append(n);
    const last = frag.lastChild;
    if (b && b !== editor) b.after(frag); else editor.append(frag);
    if (last) { const r = document.createRange(); r.selectNodeContents(last); r.collapse(false); sel.removeAllRanges(); sel.addRange(r); }
    changed();
  }
  // Pasting never brings a page's own markup in: it is read into an inert document and only words,
  // headings, lists, tables, marks and safe links come through.
  function pasteHtml(html, text) {
    if (html) {
      const d = new DOMParser().parseFromString(html, 'text/html');
      const doc = R.fromDom(d.body);
      if (doc.blocks.length) {
        if (doc.blocks.length === 1 && doc.blocks[0].runs) {
          const span = document.createDocumentFragment();
          for (const n of R.toNodes(doc, document)[0].childNodes) span.append(n.cloneNode(true));
          const sel = window.getSelection();
          if (sel && sel.rangeCount && editor.contains(sel.anchorNode)) { const r = sel.getRangeAt(0); r.deleteContents(); const last = span.lastChild; r.insertNode(span); if (last) { r.setStartAfter(last); r.collapse(true); sel.removeAllRanges(); sel.addRange(r); } changed(); return doc.blocks.length; }
        }
        insertNodes(R.toNodes(doc, document));
        return doc.blocks.length;
      }
    }
    if (text) { exec('insertText', text); changed(); return 1; }
    return 0;
  }
  editor.addEventListener('paste', (e) => {
    e.preventDefault();
    pasteHtml(e.clipboardData.getData('text/html'), e.clipboardData.getData('text/plain'));
  });
  editor.addEventListener('drop', (e) => { e.preventDefault(); pasteHtml(e.dataTransfer.getData('text/html'), e.dataTransfer.getData('text/plain')); });
  // A link inside the editor opens in the browser only with Ctrl or Cmd, so a click still places the caret.
  editor.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a');
    if (a && (e.ctrlKey || e.metaKey)) { e.preventDefault(); const h = R.safeHref(a.getAttribute('href')); if (/^https:/.test(h)) window.open(h, '_blank', 'noopener'); }
  });
  editor.addEventListener('input', () => changed());
  editor.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); link(); }
  });
  document.addEventListener('selectionchange', () => { if (editor.contains(document.activeElement) || document.activeElement === editor) state(); });

  function count() { words.textContent = `${R.words(R.fromDom(editor))} words`; }
  function changed() {
    if (!st.note) return;
    st.dirty = true;
    count();
    saved.className = 'g-nt-saved is-dirty';
    saved.replaceChildren(el('i'), st.settings.autosave ? 'Saving soon' : 'Not saved yet');
    clearTimeout(st.timer);
    if (st.settings.autosave) st.timer = setTimeout(save, 2000);
  }
  async function save() {
    clearTimeout(st.timer);
    if (!st.note || !st.dirty) return;
    const doc = R.fromDom(editor);
    st.dirty = false;
    const r = await api.save(st.project, st.note.id, doc);
    if (!r.ok) { st.dirty = true; Kit.toast(r.error, { error: true }); saved.className = 'g-nt-saved is-bad'; saved.replaceChildren(el('i'), 'Not saved'); return; }
    st.saved = r.at;
    showSaved();
    await refresh(false);
  }
  function showSaved() {
    saved.className = 'g-nt-saved';
    saved.replaceChildren(el('i'), st.saved ? `Saved at ${clock(st.saved)}` : 'Saved');
  }

  // ---------- Right: note settings ----------
  const autoSw = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Save as I type' });
  autoSw.addEventListener('change', () => setSettings({ autosave: autoSw.checked }));
  const spellSel = el('select', { 'aria-label': 'Spelling language' });
  spellSel.addEventListener('change', () => setSettings({ spell: spellSel.value }));
  const toolSeg = el('div', { class: 'g-seg g-nt-seg', role: 'group', 'aria-label': 'Toolbar' },
    ...[['full', 'Full'], ['minimal', 'Minimal']].map(([v, t]) => el('button', { type: 'button', dataset: { v }, onclick: () => setSettings({ toolbar: v }) }, Kit.icon('check', 16), t)));
  const plateSel = el('select', { 'aria-label': 'Plate' });
  plateSel.addEventListener('change', () => { st.plate = Number(plateSel.value); drawLabel(); });
  const labelCap = el('span', { class: 'g-nt-lbl' });
  const labelIn = el('textarea', { class: 'g-field g-nt-label', rows: '2', maxlength: String(LABEL_MAX), 'aria-label': 'Plate label, plain text', spellcheck: 'true' });
  const labelNote = el('p', { class: 'g-cap' });
  let labelTimer = 0;
  labelIn.addEventListener('input', () => {
    // A plain field stays plain: no new lines, no marks.
    if (/\n/.test(labelIn.value)) labelIn.value = labelIn.value.replace(/\n+/g, ' ');
    labelNote.textContent = `${labelIn.value.length} of ${LABEL_MAX} characters. Plain fields stay plain text boxes.`;
    clearTimeout(labelTimer);
    labelTimer = setTimeout(async () => { const r = await api.label(st.project, st.plate, labelIn.value); if (r.ok) st.labels[String(st.plate)] = r.label; else Kit.toast(r.error, { error: true }); }, 700);
  });
  const pasteBtn = el('button', { type: 'button', class: 'g-btn is-tonal g-nt-wide', onclick: () => pasteWeb() }, Kit.icon('copy', 16), 'Paste from a web page');
  const histBtn = el('button', { type: 'button', class: 'g-btn is-tonal g-nt-wide', onclick: () => history() }, Kit.icon('history', 16), 'Open this note’s history');
  const plateRow = el('div', { class: 'g-nt-platerow' }, labelCap, el('div', { class: 'g-nt-platesel' }, plateSel));
  const right = el('section', { class: 'g-glass g-nt-right', dataset: { g: 'panel-r' } },
    el('h2', { text: 'Note settings' }),
    el('label', { class: 'g-nt-switch' }, el('b', { class: 'g-grow', text: 'Save as I type' }), el('span', { class: 'g-switch' }, autoSw, el('span'))),
    el('p', { class: 'g-cap', text: 'Saves two seconds after you stop typing. Notes are kept with this project on this computer; the project file is never changed.' }),
    el('span', { class: 'g-nt-lbl', text: 'Spelling language' }), el('div', { class: 'g-nt-full' }, spellSel),
    el('span', { class: 'g-nt-lbl', text: 'Toolbar' }), toolSeg,
    plateRow, labelIn, labelNote, pasteBtn,
    el('div', { class: 'g-spacer' }), histBtn);
  Kit.dropdown(spellSel);
  Kit.dropdown(plateSel);

  const LANG_NAMES = { 'en-GB': 'English (UK)', 'en-US': 'English (US)', 'en-CA': 'English (Canada)', 'en-AU': 'English (Australia)', 'fr-FR': 'French', 'fr-CA': 'French (Canada)', 'de-DE': 'German', 'es-ES': 'Spanish', 'it-IT': 'Italian', 'pt-BR': 'Portuguese (Brazil)', 'nl-NL': 'Dutch', 'pl-PL': 'Polish', 'sv-SE': 'Swedish', 'ja-JP': 'Japanese', 'ko-KR': 'Korean', 'zh-HK': 'Chinese (Hong Kong)' };
  function drawSettings() {
    autoSw.checked = !!st.settings.autosave;
    const langs = st.langs.length ? st.langs : Object.keys(LANG_NAMES);
    spellSel.textContent = '';
    for (const l of [...new Set([st.settings.spell, ...langs])]) spellSel.append(el('option', { value: l, text: LANG_NAMES[l] || l }));
    spellSel.value = st.settings.spell;
    editor.setAttribute('lang', st.settings.spell);
    for (const b of toolSeg.children) { const on = b.dataset.v === st.settings.toolbar; b.setAttribute('aria-pressed', String(on)); b.firstChild.style.display = on ? '' : 'none'; }
    bar.classList.toggle('is-minimal', st.settings.toolbar === 'minimal');
  }
  async function setSettings(over) {
    const r = await api.settings(over);
    if (r.ok) { st.settings = r.settings; st.langs = r.languages || []; }
    drawSettings();
    if ('autosave' in over && over.autosave && st.dirty) changed();
  }
  function drawLabel() {
    const p = projectNow();
    const plates = p && p.plates ? p.plates.length : 0;
    plateRow.hidden = labelIn.hidden = labelNote.hidden = !plates;
    if (!plates) return;
    if (st.plate > plates) st.plate = 1;
    plateSel.textContent = '';
    for (let i = 1; i <= plates; i++) plateSel.append(el('option', { value: String(i), text: `Plate ${i}` }));
    plateSel.value = String(st.plate);
    labelCap.textContent = 'Plate label, plain text';
    labelIn.value = st.labels[String(st.plate)] || '';
    labelNote.textContent = `${labelIn.value.length} of ${LABEL_MAX} characters. Plain fields stay plain text boxes.`;
  }
  async function pasteWeb() {
    if (!st.note) return;
    const c = await window.bsg.notes.clipboard();
    editor.focus();
    const n = pasteHtml(c.html, c.text);
    Kit.toast(n ? `Pasted ${n} ${n === 1 ? 'part' : 'parts'}. Scripts, styles and pictures were left out.` : 'The clipboard holds no text or web page.', { error: !n });
  }
  async function history() {
    if (!st.note) return;
    await save();
    const r = await api.history(st.project, st.note.id);
    if (!r.ok) { Kit.toast(r.error, { error: true }); return; }
    const rows = r.revisions;
    const v = await Kit.dialog({ title: `History of ${st.note.title}`, wide: true, body: (done) => [
      el('p', { text: rows.length ? 'Earlier versions of this note, newest first. Putting one back keeps the current text as a version too.' : 'No earlier versions yet. One is kept each time the note changes after a few minutes.' }),
      el('div', { class: 'g-nt-hist' }, ...rows.map((x) => el('div', { class: 'g-nt-hrow' },
        el('div', { class: 'g-grow' }, el('b', { text: `${new Date(x.at).toLocaleDateString([], { day: 'numeric', month: 'short' })} at ${clock(x.at)}` }),
          el('span', { class: 'g-cap', text: `${x.words} words. ${x.text.replace(/\n/g, ' ').slice(0, 140)}` })),
        el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => done(x.at) }, Kit.icon('undo', 16), 'Put back')))),
    ], actions: [{ label: 'Close', value: null }] });
    if (v == null) return;
    const back = await api.restore(st.project, st.note.id, v);
    if (!back.ok) { Kit.toast(back.error, { error: true }); return; }
    show(back.note);
    Kit.toast('The earlier version is back. The text it replaced is in the history.');
    await refresh(false);
  }

  root.append(el('div', { class: 'g-nt' }, left, mid, right));

  // ---------- Loading ----------
  function show(note) {
    st.note = note;
    st.dirty = false;
    st.saved = note ? note.at : 0;
    editor.replaceChildren(...(note ? R.toNodes(note.doc, document) : []));
    editor.contentEditable = note ? 'true' : 'false';
    editor.classList.toggle('is-empty', !note);
    if (!note) editor.append(el('p', { class: 'g-nt-hint', text: 'Pick a note on the left or start a new one.' }));
    title.textContent = note ? note.title : 'Notes';
    bar.classList.toggle('is-off', !note);
    histBtn.disabled = pasteBtn.disabled = !note;
    if (note) showSaved(); else saved.replaceChildren();
    count();
    where.textContent = '';
    drawList();
  }
  async function refresh(reopen) {
    const p = projectNow();
    const path = p ? p.path : '';
    if (path !== st.project) { await save(); st.project = path; reopen = true; }
    const r = await api.list(st.project);
    if (!r.ok) { Kit.toast(r.error, { error: true }); return; }
    st.notes = r.notes; st.labels = r.labels || {};
    st.name = r.project ? r.project.name : '';
    sub.textContent = st.name ? `${st.name}, rich text kept with this project` : 'No project open, so these notes are kept on this computer';
    if (reopen || !st.note) { if (st.notes[0]) await open(st.notes[0].id, true); else show(null); }
    else { const n = st.notes.find((x) => x.id === st.note.id); if (n) { st.note.title = n.title; title.textContent = n.title; } drawList(); }
    drawLabel();
  }
  async function open(id, skipSave) {
    if (!skipSave) await save();
    const r = await api.get(st.project, id);
    if (!r.ok) { Kit.toast(r.error, { error: true }); return; }
    show(r.note);
  }
  async function newNote() {
    await save();
    const r = await api.create(st.project);
    if (!r.ok) { Kit.toast(r.error, { error: true }); return; }
    await refresh(false);
    show(r.note);
    // The new note's heading is selected, so typing replaces it.
    const h = editor.querySelector('h1');
    if (h) { editor.focus(); const range = document.createRange(); range.selectNodeContents(h); const s = window.getSelection(); s.removeAllRanges(); s.addRange(range); }
  }
  window.addEventListener('beforeunload', () => { if (st.dirty && st.note) api.save(st.project, st.note.id, R.fromDom(editor)); });

  ui.onShow('notes', () => refresh(false));
  (async () => { await setSettings({}); await refresh(true); })();
  ui.notes = { plate: (n) => { st.plate = Number(n) || 1; drawLabel(); }, state: () => st, refresh, open, newNote, save, pasteHtml, editor, history, setSettings };
  ui.addCommand({ label: 'Project notes', run: () => ui.showWorkspace('notes') });
})();
