// Workspace page: notes in a bundled rich text editor, the printer preset's G-code editors with
// starting points for an empty one, a local history of both, and panels that can be moved, split,
// docked and floated, with the layout saved. Everything stays in this browser.
// The parts that need no page are in workspace-core.js, which the tests load.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const B = window.BSG;
  const K = window.BSG_WS_CORE;
  const root = document.querySelector('[data-ws]');
  if (!B || !K || !root) return;
  const { $, $$, icon, esc, toast, when } = B;

  // ---------------------------------------------------------------- storage
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
  let full = false;
  const keep = (k, v) => {
    try { localStorage.setItem(k, JSON.stringify(v)); full = false; return true; } catch {
      if (!full) toast('This browser would not keep that change: its storage for this website is full. Remove old notes or prune history on the Activity page.', { kind: 'warn' });
      full = true;
      return false;
    }
  };
  const id = () => Date.now().toString(36).slice(-6) + Math.random().toString(36).slice(2, 6);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  // ---------------------------------------------------------------- local history
  let hist = Array.isArray(load('bsg-ws-history', [])) ? load('bsg-ws-history', []).filter((h) => h && typeof h.what === 'string' && Number.isFinite(h.at)).slice(-80) : [];
  const histList = $('[data-hist-list]', root);
  const histEmpty = $('[data-hist-empty]', root);
  let histTest = () => true;
  function logHist(what, snap) {
    const last = hist[hist.length - 1];
    // typing saves often: one entry per note for each five minutes of typing
    if (snap?.kind === 'note' && snap.typing && last?.snap?.kind === 'note' && last.snap.typing && last.snap.id === snap.id && Date.now() - last.at < 300000) { last.at = Date.now(); }
    else hist.push({ id: id(), at: Date.now(), what, snap: snap || null });
    hist = hist.slice(-80);
    keep('bsg-ws-history', hist);
    drawHist();
  }
  function drawHist() {
    const shown = hist.slice().reverse().filter((h) => histTest(`${h.what} ${when(h.at)}`));
    histList.innerHTML = shown.map((h) => `<li><i class="dot" aria-hidden="true"></i><span class="w"><strong>${esc(h.what)}</strong><time datetime="${new Date(h.at).toISOString()}">${esc(when(h.at))}</time></span>${h.snap ? `<button type="button" class="btn text sm" data-restore="${esc(h.id)}">${icon('undo', 's')}<span>Restore before this</span></button>` : ''}</li>`).join('');
    histEmpty.hidden = shown.length > 0;
    histEmpty.textContent = hist.length ? 'Nothing in the history matches this search.' : 'Nothing yet. Saving a note, applying a starting point, resetting or clearing an editor each adds a line here.';
  }
  B.wireSearch($('[data-hist-search]', root), ({ test }) => { histTest = test; drawHist(); });
  histList.addEventListener('click', (e) => {
    const b = e.target.closest('[data-restore]');
    if (!b) return;
    const h = hist.find((x) => x.id === b.dataset.restore);
    if (!h?.snap) return;
    if (h.snap.kind === 'note') {
      const n = notes.find((x) => x.id === h.snap.id);
      if (!n) { toast('That note was deleted, so there is nothing to restore it into.', { kind: 'warn' }); return; }
      openNote(n.id);
      setNoteHtml(h.snap.html, `Restored "${n.title}" to before: ${h.what}`);
      show('note');
    } else if (h.snap.kind === 'gcode') {
      pick.printer = h.snap.printer; pick.field = h.snap.field;
      setGcode(h.snap.text, `Restored ${fieldOf(h.snap.field).label} to before: ${h.what}`);
      show('gcode');
    }
  });

  // ---------------------------------------------------------------- rich text: notes
  let notes = K.cleanNotes(load('bsg-notes', []));
  const prefs = Object.assign({ save: true, spell: 'device', bar: 'full' }, load('bsg-note-prefs', {}));
  let current = notes.find((n) => n.id === load('bsg-note-open', '')) || notes[0] || null;
  const ed = $('[data-rte]', root);
  const titleIn = $('[data-note-title]', root);
  const noteList = $('[data-note-list]', root);
  const savedChip = $('[data-saved]', root);
  const stats = $('[data-rte-stats]', root);
  const pathOut = $('[data-rte-path]', root);
  const starts = $('[data-rte-starts]', root);
  const none = $('[data-rte-none]', root);
  const work = $('[data-rte-work]', root);
  let noteTest = () => true;
  let dirty = false;
  let timer = 0;

  function saveNotes() { keep('bsg-notes', notes); }
  function drawNotes() {
    const shown = notes.slice().sort((a, b) => b.edited - a.edited).filter((n) => noteTest(`${n.title} ${K.htmlText(n.html)}`));
    noteList.innerHTML = shown.map((n) => `<li><button type="button" class="nrow" data-note="${esc(n.id)}" title="${plural(K.words(n.html), 'word')}" aria-current="${n === current}">${icon('file', 's')}<span class="w"><strong>${esc(n.title)}</strong><span>${n.edited ? `Edited ${esc(when(n.edited))}` : 'Not saved yet'}</span></span></button></li>`).join('');
    $('[data-note-empty]', root).hidden = shown.length > 0;
    $('[data-note-empty]', root).textContent = notes.length ? 'No note matches this search.' : 'No notes yet. A new note opens empty and offers starting points.';
    $('[data-note-count]', root).textContent = plural(notes.length, 'note');
  }
  B.wireSearch($('[data-note-search]', root), ({ test }) => { noteTest = test; drawNotes(); });
  noteList.addEventListener('click', (e) => { const b = e.target.closest('[data-note]'); if (b) { openNote(b.dataset.note); show('note'); } });

  function openNote(nid) {
    if (dirty) saveNote();
    current = notes.find((n) => n.id === nid) || null;
    keep('bsg-note-open', current ? current.id : '');
    drawNote();
    drawNotes();
  }
  function drawNote() {
    none.hidden = Boolean(current);
    work.hidden = !current;
    if (!current) { drawOutline(); return; }
    titleIn.value = current.title;
    ed.innerHTML = current.html;
    savedChip.textContent = current.edited ? `Saved at ${when(current.edited, 'hm')}` : 'Not saved yet';
    refresh();
  }
  function emptyNote() { return !K.htmlText(ed.innerHTML).trim() && !$('table,li', ed); }
  function refresh() {
    const html = ed.innerHTML;
    const w = K.words(html);
    stats.textContent = `${plural(w, 'word')} · ${plural(K.htmlText(html).length, 'character')}`;
    starts.hidden = !emptyNote();
    drawOutline();
  }
  function saveNote(why = 'Saved') {
    if (!current) return;
    clearTimeout(timer);
    const html = K.cleanHtml(ed.innerHTML);
    const changed = html !== current.html;
    const title = K.cleanTitle(titleIn.value) || 'Untitled note';
    if (changed) {
      const last = current.versions[current.versions.length - 1];
      if (!last || Date.now() - last.at > 60000) current.versions = [...current.versions, { at: Date.now(), html: current.html, why }].slice(-12);
      logHist(`${why} "${title}"`, { kind: 'note', id: current.id, html: current.html, typing: why === 'Saved' });
    }
    current.html = html;
    current.title = title;
    current.edited = Date.now();
    saveNotes();
    dirty = false;
    savedChip.textContent = `Saved at ${when(current.edited, 'hm')}`;
    savedChip.classList.remove('busy');
    drawNotes();
  }
  function setNoteHtml(html, why) {
    if (!current) return;
    const before = current.html;
    ed.innerHTML = K.cleanHtml(html);
    current.versions = [...current.versions, { at: Date.now(), html: before, why }].slice(-12);
    logHist(why, { kind: 'note', id: current.id, html: before });
    current.html = K.cleanHtml(ed.innerHTML);
    current.edited = Date.now();
    saveNotes();
    dirty = false;
    savedChip.textContent = `Saved at ${when(current.edited, 'hm')}`;
    refresh();
    drawNotes();
  }
  function touched() {
    dirty = true;
    savedChip.textContent = prefs.save ? 'Saving soon' : 'Not saved';
    savedChip.classList.add('busy');
    clearTimeout(timer);
    if (prefs.save) timer = setTimeout(() => saveNote(), 2000);
    refresh();
  }
  ed.addEventListener('input', touched);
  titleIn.addEventListener('input', () => { $('[data-title-count]', root).textContent = `${titleIn.value.length} of 80 characters. The title is a plain text box: it never keeps formatting.`; touched(); });
  addEventListener('beforeunload', () => { if (dirty && prefs.save) saveNote(); });

  $('[data-new-note]', root).addEventListener('click', () => {
    if (notes.length >= K.NOTE_MAX) { toast(`This browser keeps up to ${K.NOTE_MAX} notes. Delete one to make room.`, { kind: 'warn' }); return; }
    const n = { id: id(), title: 'Untitled note', html: '', edited: Date.now(), versions: [] };
    notes.push(n);
    saveNotes();
    logHist('Made a new note');
    openNote(n.id);
    show('note');
    titleIn.focus();
    titleIn.select();
  });
  $('[data-new-note2]', root)?.addEventListener('click', () => $('[data-new-note]', root).click());

  // starting points for an empty note
  starts.querySelector('[data-starts]').innerHTML = K.NOTE_STARTS.map((s) => `<article class="startc"><header><strong>${esc(s.title)}</strong><span class="chip mute">${plural(K.words(s.html), 'word')}</span></header><p>${esc(s.sum)}</p><button type="button" class="btn tone" data-start="${s.id}">${icon('check', 's')}<span>Apply</span></button></article>`).join('');
  starts.addEventListener('click', (e) => {
    const b = e.target.closest('[data-start]');
    if (!b || !current) return;
    const s = K.NOTE_STARTS.find((x) => x.id === b.dataset.start);
    if (current.title === 'Untitled note') titleIn.value = current.title = s.title;
    setNoteHtml(s.html, `Applied starting point ${s.title} to "${current.title}"`);
    toast(`${s.title} is in the note. Restore it from Local history if you change your mind.`, { kind: 'ok' });
    ed.focus();
  });

  // the toolbar
  const tb = $('[data-rte-bar]', root);
  const exec = (cmd, val = null) => { ed.focus(); document.execCommand(cmd, false, val); touched(); state(); };
  tb.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cmd]');
    if (!b) return;
    const cmd = b.dataset.cmd;
    if (cmd === 'link') { askLink(b); return; }
    exec(cmd);
  });
  B.wireCombo($('[data-block] .combo', root), (v) => { exec('formatBlock', `<${v}>`); });
  const blockCombo = $('[data-block] .combo', root);
  const BLOCK_LABEL = { p: 'Paragraph', h1: 'Heading 1', h2: 'Heading 2', h3: 'Heading 3', blockquote: 'Quote' };
  function state() {
    for (const b of $$('[data-cmd]', tb)) {
      if (!['bold', 'italic', 'underline', 'insertUnorderedList', 'insertOrderedList'].includes(b.dataset.cmd)) continue;
      let on = false;
      try { on = document.queryCommandState(b.dataset.cmd); } catch { /* an older browser */ }
      b.setAttribute('aria-pressed', String(on));
    }
    const sel = getSelection();
    if (!sel.rangeCount || !ed.contains(sel.anchorNode)) return;
    const parts = [];
    let blk = 'p';
    for (let n = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement; n && n !== ed; n = n.parentElement) {
      const t = n.tagName.toLowerCase();
      parts.unshift(t);
      if (BLOCK_LABEL[t]) blk = t;
    }
    pathOut.textContent = `Path: note${parts.length ? ' > ' + parts.join(' > ') : ''}`;
    const lab = $('.combo-btn span', blockCombo);
    if (lab) lab.textContent = BLOCK_LABEL[blk];
    for (const o of $$('[role=option]', blockCombo)) o.setAttribute('aria-selected', String(o.dataset.value === blk));
  }
  document.addEventListener('selectionchange', () => { if (ed.contains(getSelection().anchorNode)) state(); });
  ed.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveNote(); toast('Note saved', { kind: 'ok' }); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); askLink($('[data-cmd=link]', tb)); }
  });
  // paste and drop go through the same cleaner as everything else
  const insertClean = (html) => { ed.focus(); document.execCommand('insertHTML', false, K.cleanHtml(html)); touched(); };
  const fromText = (t) => t.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  ed.addEventListener('paste', (e) => {
    const html = e.clipboardData?.getData('text/html');
    const text = e.clipboardData?.getData('text/plain') || '';
    e.preventDefault();
    insertClean(html || fromText(text));
  });
  ed.addEventListener('drop', (e) => {
    const html = e.dataTransfer?.getData('text/html');
    const text = e.dataTransfer?.getData('text/plain');
    if (!html && !text) return;
    e.preventDefault();
    insertClean(html || fromText(text));
  });
  $('[data-paste-web]', root).addEventListener('click', async () => {
    if (!current) return;
    try {
      if (navigator.clipboard?.read) {
        for (const item of await navigator.clipboard.read()) {
          if (item.types.includes('text/html')) { insertClean(await (await item.getType('text/html')).text()); toast('Pasted, with only plain formatting kept', { kind: 'ok' }); return; }
        }
      }
      const t = await navigator.clipboard.readText();
      insertClean(fromText(t));
      toast('Pasted as plain paragraphs', { kind: 'ok' });
    } catch {
      toast('This browser would not let the page read the clipboard. Click in the note and press Ctrl+V (Cmd+V on a Mac) instead: it goes through the same cleaner.', { kind: 'info' });
    }
  });

  // a link: one small field under the toolbar
  const linkBox = $('[data-linkbox]', root);
  let saved = null;
  function askLink() {
    const sel = getSelection();
    saved = sel.rangeCount && ed.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    linkBox.hidden = false;
    $('input', linkBox).value = '';
    $('[data-link-msg]', linkBox).textContent = 'A web address (https://), a mail address (mailto:) or a place on the page (#).';
    $('input', linkBox).focus();
  }
  linkBox.addEventListener('submit', (e) => {
    e.preventDefault();
    const href = K.safeHref($('input', linkBox).value.trim());
    if (!href) { $('[data-link-msg]', linkBox).textContent = 'That is not a link a note keeps. Start it with https://, http://, mailto: or #.'; return; }
    ed.focus();
    const sel = getSelection();
    if (saved) { sel.removeAllRanges(); sel.addRange(saved); }
    if (sel.isCollapsed) document.execCommand('insertHTML', false, `<a href="${esc(href)}">${esc(href)}</a>`);
    else document.execCommand('createLink', false, href);
    linkBox.hidden = true;
    touched();
  });
  $('[data-link-cancel]', linkBox).addEventListener('click', () => { linkBox.hidden = true; ed.focus(); });

  // Note settings
  const sw = $('[data-save-type]', root);
  sw.setAttribute('aria-checked', String(prefs.save));
  sw.addEventListener('click', () => {
    prefs.save = !prefs.save;
    sw.setAttribute('aria-checked', String(prefs.save));
    keep('bsg-note-prefs', prefs);
    if (prefs.save && dirty) saveNote();
    toast(prefs.save ? 'Notes save two seconds after you stop typing' : 'Notes now save only when you press Save or Ctrl+S', { kind: 'info' });
  });
  $('[data-save-now]', root).addEventListener('click', () => { saveNote(); toast('Note saved', { kind: 'ok' }); });
  const SPELL = { device: '', 'en-US': 'en-US', 'en-GB': 'en-GB', 'yue-HK': 'yue-Hant-HK', off: '' };
  const applySpell = () => { ed.spellcheck = prefs.spell !== 'off'; if (SPELL[prefs.spell]) ed.lang = SPELL[prefs.spell]; else ed.removeAttribute('lang'); };
  const spellCombo = $('[data-spell] .combo', root);
  B.wireCombo(spellCombo, (v) => { prefs.spell = v; keep('bsg-note-prefs', prefs); applySpell(); });
  const pickCombo = (combo, v) => { const o = $$('[role=option]', combo).find((x) => x.dataset.value === v); if (!o) return; for (const x of $$('[role=option]', combo)) x.setAttribute('aria-selected', String(x === o)); $('.combo-btn span', combo).textContent = o.dataset.label; const lead = $('.combo-btn svg', combo); if (lead && window.BSG_ICONS?.[o.dataset.icon]) lead.innerHTML = window.BSG_ICONS[o.dataset.icon]; };
  pickCombo(spellCombo, prefs.spell);
  applySpell();
  const barSeg = $('[data-bar]', root);
  const applyBar = () => { tb.dataset.bar = prefs.bar; for (const b of $$('button', barSeg)) b.setAttribute('aria-pressed', String(b.dataset.value === prefs.bar)); };
  barSeg.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; prefs.bar = b.dataset.value; keep('bsg-note-prefs', prefs); applyBar(); });
  applyBar();
  const download = (name, type, text) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000); };
  const fileName = () => (current ? current.title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase() || 'note' : 'note');
  $('[data-export-html]', root).addEventListener('click', () => { if (!current) return; saveNote(); download(`${fileName()}.html`, 'text/html', `<!doctype html>\n<meta charset="utf-8">\n<title>${esc(current.title)}</title>\n<h1>${esc(current.title)}</h1>\n${current.html}\n`); });
  $('[data-export-text]', root).addEventListener('click', () => { if (!current) return; saveNote(); download(`${fileName()}.txt`, 'text/plain', `${current.title}\n\n${K.htmlText(current.html)}\n`); });
  $('[data-note-hist]', root).addEventListener('click', () => { if (!current) return; const box = $('[data-hist-search] input', root); box.value = current.title; box.dispatchEvent(new Event('input', { bubbles: true })); show('history'); });
  $('[data-del-note]', root).addEventListener('click', () => {
    if (!current) return;
    const n = current;
    B.confirmKeys({
      ask: `<strong>Delete the note "${esc(n.title)}"?</strong> Its text and its saved versions go with it. Turn both keys, then slide all the way.`,
      slideLabel: 'Slide all the way to delete the note', armedLine: 'Both keys turned. Armed: slide all the way to delete the note.', doneLine: 'Deleting the note now.', keepLabel: 'Keep the note',
      fire: () => {
        notes = notes.filter((x) => x !== n);
        saveNotes();
        logHist(`Deleted the note "${n.title}"`);
        current = notes[0] || null;
        dirty = false;
        drawNote(); drawNotes();
        toast(`"${n.title}" is deleted`, { kind: 'ok' });
      },
    });
  });

  // the outline of the open note
  const outline = $('[data-outline]', root);
  function drawOutline() {
    const hs = current ? $$('h1,h2,h3', ed) : [];
    outline.innerHTML = hs.length ? hs.map((h, i) => `<li class="o-${h.tagName.toLowerCase()}"><button type="button" data-o="${i}">${icon('right', 's')}<span>${esc(h.textContent.trim() || 'Empty heading')}</span></button></li>`).join('') : `<li class="none">${current ? 'This note has no headings yet. Pick Heading 1, 2 or 3 in the toolbar to add one.' : 'Open a note to see its headings.'}</li>`;
    const t = current ? K.htmlText(ed.innerHTML) : '';
    $('[data-o-stats]', root).textContent = current ? `${plural(K.words(ed.innerHTML), 'word')}, ${plural($$('p,li', ed).length, 'paragraph')}, ${plural(hs.length, 'heading')}, ${plural($$('a', ed).length, 'link')}, about ${Math.max(1, Math.round(K.words(ed.innerHTML) / 230))} minute${K.words(ed.innerHTML) > 345 ? 's' : ''} to read` : '';
    void t;
  }
  outline.addEventListener('click', (e) => {
    const b = e.target.closest('[data-o]');
    if (!b) return;
    const h = $$('h1,h2,h3', ed)[Number(b.dataset.o)];
    if (!h) return;
    show('note');
    h.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const r = document.createRange(); r.selectNodeContents(h); r.collapse(true);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    ed.focus({ preventScroll: true });
  });

  // ---------------------------------------------------------------- G-code editors
  let printers = [];
  try { printers = JSON.parse($('#ws-printers').textContent); } catch { printers = []; }
  const ids = printers.map((p) => p.id);
  let edits = K.cleanGcode(load('bsg-gcode', {}), ids);
  const pick = Object.assign({ printer: ids.find((x) => x.includes('x1-carbon')) || ids[0], field: 'layer_change_gcode' }, load('bsg-gcode-pick', {}));
  if (!ids.includes(pick.printer)) pick.printer = ids[0];
  if (!K.GCODE_FIELDS.some((f) => f.key === pick.field)) pick.field = K.GCODE_FIELDS[0].key;
  const fieldOf = (k) => K.GCODE_FIELDS.find((f) => f.key === k) || K.GCODE_FIELDS[0];
  const printer = () => printers.find((p) => p.id === pick.printer) || printers[0];
  const defOf = (pr, f) => String(pr.values[f] ?? '');
  const valOf = (pr, f) => (edits[pr.id] && typeof edits[pr.id][f] === 'string' ? edits[pr.id][f] : defOf(pr, f));
  const ta = $('[data-gcode]', root);
  const undo = [];
  let typeTimer = 0;
  const pCombo = $('[data-printer] .combo', root);
  if (printers.length) {
    B.wireCombo(pCombo, (v) => { pick.printer = v; keep('bsg-gcode-pick', pick); undo.length = 0; drawGcode(); });
    pickCombo(pCombo, pick.printer);
  }
  function saveEdits() { keep('bsg-gcode', edits); }
  let edTest = () => true;
  B.wireSearch($('[data-ed-search]', root), ({ test }) => { edTest = test; drawEditors(); });
  function drawEditors() {
    const pr = printer();
    if (!pr) return;
    $('[data-ed-sub]', root).textContent = `${pr.name}, your printer preset`;
    const shown = K.GCODE_FIELDS.filter((f) => edTest(`${f.label} ${f.key}`));
    $('[data-ed-empty]', root).hidden = shown.length > 0;
    $('[data-ed-list]', root).innerHTML = shown.map((f) => { const n = K.lines(valOf(pr, f.key)); return `<li><button type="button" class="erow" data-field="${f.key}" aria-current="${f.key === pick.field}">${icon('code', 's')}<strong>${esc(f.label)}</strong><span class="chip ${n ? 'mute' : 'warn'}">${n ? plural(n, 'line') : 'Empty'}</span></button></li>`; }).join('');
  }
  $('[data-ed-list]', root).addEventListener('click', (e) => { const b = e.target.closest('[data-field]'); if (!b) return; pick.field = b.dataset.field; keep('bsg-gcode-pick', pick); undo.length = 0; drawGcode(); show('gcode'); });
  function drawGcode() {
    const pr = printer();
    if (!pr) return;
    const f = fieldOf(pick.field);
    const v = valOf(pr, f.key);
    $('[data-g-title]', root).textContent = f.label;
    $('[data-g-desc]', root).textContent = `${f.desc} Stored as ${f.key} in the printer preset.`;
    const n = K.lines(v);
    const chip = $('[data-g-chip]', root);
    chip.textContent = n ? plural(n, 'line') : 'Empty';
    chip.className = `chip ${n ? 'mute' : 'warn'}`;
    if (document.activeElement !== ta) ta.value = v;
    $('[data-g-undo]', root).disabled = !undo.length;
    const empty = !v.trim();
    $('[data-g-empty]', root).hidden = !empty;
    const pts = K.startingPoints(f.key, pr.id, printers);
    $('[data-g-starts]', root).hidden = !empty;
    $('[data-g-starts]', root).innerHTML = empty ? pts.map((p, i) => `<article class="startc${i === 0 ? ' best' : ''}"><header><strong>${esc(p.title)}</strong><span class="chip ${p.empty ? 'warn' : 'acc'}">${p.empty ? 'Empty' : plural(K.lines(p.text), 'line')}</span></header><p>${esc(p.sum)}</p>${p.text ? `<pre><code>${esc(p.text.split('\n').slice(0, 4).join('\n'))}${K.lines(p.text) > 4 ? '\n…' : ''}</code></pre>` : ''}<footer><span>${esc(p.foot)}</span><button type="button" class="btn tone" data-apply="${esc(p.id)}"${p.empty ? ' disabled' : ''}>${icon('check', 's')}<span>Apply</span></button></footer></article>`).join('') : '';
    const def = defOf(pr, f.key);
    const agree = pts[0].text === def;
    const from = pr.from[f.key] || pr.name;
    $('[data-g-agree]', root).innerHTML = `<header>${icon(agree ? 'okcircle' : 'warn', 's')}<strong>${agree ? 'Preset and Reset agree' : 'Preset and Reset differ'}</strong></header><p>${def ? `Reset to defaults and the Printer default starting point both read the same ${plural(K.lines(def), 'line')} from the ${esc(pr.name)} preset, so they cannot disagree.` : `The ${esc(pr.name)} preset leaves ${esc(f.label)} empty, so Reset to defaults empties it and the Printer default starting point offers nothing.`}</p><code>${esc(from)} : ${esc(f.key)}</code>`;
    $('[data-g-changed]', root).hidden = v === def;
    drawEditors();
  }
  function setGcode(text, why) {
    const pr = printer();
    const f = pick.field;
    const before = valOf(pr, f);
    if (before === text) { toast('The editor already holds exactly that.', { kind: 'info' }); return; }
    undo.push(before);
    if (undo.length > 30) undo.shift();
    if (text === defOf(pr, f)) { if (edits[pr.id]) delete edits[pr.id][f]; } else (edits[pr.id] = edits[pr.id] || {})[f] = text;
    saveEdits();
    logHist(why, { kind: 'gcode', printer: pr.id, field: f, text: before });
    ta.value = text;
    drawGcode();
  }
  $('[data-g-starts]', root).addEventListener('click', (e) => {
    const b = e.target.closest('[data-apply]');
    if (!b) return;
    const pr = printer();
    const p = K.startingPoints(pick.field, pr.id, printers).find((x) => x.id === b.dataset.apply);
    if (!p || !p.text) return;
    setGcode(p.text, `Applied starting point ${p.title} to ${fieldOf(pick.field).label}`);
    toast(`${p.title} is in ${fieldOf(pick.field).label}. Undo puts it back.`, { kind: 'ok' });
    ta.focus();
  });
  $('[data-g-reset]', root).addEventListener('click', () => { setGcode(defOf(printer(), pick.field), `Reset ${fieldOf(pick.field).label} to defaults`); toast(`${fieldOf(pick.field).label} is back to the printer default`, { kind: 'ok' }); });
  $('[data-g-clear]', root).addEventListener('click', () => { setGcode('', `Cleared ${fieldOf(pick.field).label}`); toast('The editor is empty. Starting points are under it, or Undo puts the text back.', { kind: 'info' }); });
  const undoOnce = () => {
    if (!undo.length) return;
    const pr = printer();
    const f = pick.field;
    const back = undo.pop();
    if (back === defOf(pr, f)) { if (edits[pr.id]) delete edits[pr.id][f]; } else (edits[pr.id] = edits[pr.id] || {})[f] = back;
    saveEdits();
    ta.value = back;
    logHist(`Undid the last change to ${fieldOf(f).label}`);
    drawGcode();
  };
  $('[data-g-undo]', root).addEventListener('click', undoOnce);
  ta.addEventListener('input', () => {
    const pr = printer();
    const f = pick.field;
    const before = valOf(pr, f);
    clearTimeout(typeTimer);
    if (!undo.length || undo[undo.length - 1] !== before) { undo.push(before); if (undo.length > 30) undo.shift(); }
    if (ta.value === defOf(pr, f)) { if (edits[pr.id]) delete edits[pr.id][f]; } else (edits[pr.id] = edits[pr.id] || {})[f] = ta.value.slice(0, 40000);
    typeTimer = setTimeout(() => { saveEdits(); logHist(`Edited ${fieldOf(f).label}`); }, 1200);
    drawGcode();
  });
  ta.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && undo.length && ta.value === valOf(printer(), pick.field)) {
      // the browser's own undo first; once it has nothing left, the editor's record takes over
      setTimeout(() => { if (ta.value === valOf(printer(), pick.field)) undoOnce(); }, 0);
    }
  });

  // ---------------------------------------------------------------- the dock layout
  const panels = new Map($$('[data-panel]', root).map((p) => [p.dataset.panel, p]));
  const store = $('[data-store]', root);
  const ws = $('[data-dock]', root);
  const groups = Object.fromEntries(K.PLACES.map((p) => [p, $(`[data-place="${p}"]`, ws)]));
  const view = Object.assign({ wide: true, targets: true, name: 'Default' }, load('bsg-ws-view', {}));
  let layout = K.cleanLayout(load('bsg-ws-layout', null) || K.DEFAULT_LAYOUT, [...panels.keys()]);
  let saved2 = K.cleanLayouts(load('bsg-ws-layouts', {}));
  const pTitle = (pid) => panels.get(pid)?.dataset.title || pid;
  const pIcon = (pid) => panels.get(pid)?.dataset.icon || 'tab';
  const PLACE_LABEL = { left: 'Dock left', center: 'Dock in the centre', right: 'Dock right', bottom: 'Dock below the centre', float: 'Float' };
  const PLACE_SAY = { left: 'docked left', center: 'docked in the centre', right: 'docked right', bottom: 'docked below the centre', float: 'floating' };
  const narrow = matchMedia('(max-width: 899.98px)');

  function commit(next, say) {
    layout = K.cleanLayout(next, [...panels.keys()]);
    keep('bsg-ws-layout', layout);
    render();
    if (say) $('[data-ws-live]', root).textContent = say;
  }
  function stripHtml(place) {
    const g = layout.places[place];
    return g.tabs.map((t) => `<div class="wstab${t === g.active ? ' on' : ''}" data-t="${t}"><button type="button" role="tab" id="tab-${t}" aria-selected="${t === g.active}" aria-controls="panel-${t}" data-tab="${t}" tabindex="${t === g.active ? 0 : -1}">${icon(pIcon(t), 's')}<span>${esc(pTitle(t))}</span></button><button type="button" class="wsx" data-close="${t}" aria-label="Close ${esc(pTitle(t))}" title="Close ${esc(pTitle(t))}">${icon('x', 's')}</button></div>`).join('');
  }
  function render() {
    const solo = !view.wide || narrow.matches;
    ws.classList.toggle('narrow', solo);
    ws.style.setProperty('--wl', `${layout.sizes.left}px`);
    ws.style.setProperty('--wr', `${layout.sizes.right}px`);
    ws.style.setProperty('--wb', `${layout.sizes.bottom}px`);
    for (const place of K.PLACES) {
      const g = layout.places[place];
      const el = groups[place];
      ws.classList.toggle(`no-${place}`, !g.tabs.length);
      el.hidden = !g.tabs.length && place !== 'center';
      $('.wstabs', el).innerHTML = stripHtml(place);
      $('[data-g-name]', el).textContent = g.active ? pTitle(g.active) : 'Empty';
      const body = $('.wsbody', el);
      for (const t of g.tabs) { const p = panels.get(t); if (p.parentElement !== body) body.append(p); p.hidden = t !== g.active; }
      $('[data-grp-empty]', el).hidden = g.tabs.length > 0;
    }
    // floating panels
    for (const f of $$('.wsfloat', ws)) if (!layout.floats.some((x) => x.id === f.dataset.float)) { for (const p of $$('[data-panel]', f)) store.append(p); f.remove(); }
    for (const f of layout.floats) {
      let w = $(`.wsfloat[data-float="${f.id}"]`, ws);
      if (!w) {
        w = document.createElement('section');
        w.className = 'wsfloat';
        w.dataset.float = f.id;
        w.setAttribute('aria-label', `${pTitle(f.id)}, floating`);
        w.innerHTML = `<header class="wsfh" data-fdrag><span class="ic">${icon(pIcon(f.id), 's')}</span><strong>${esc(pTitle(f.id))}</strong><span class="chip mute">Floating</span><span class="grow"></span><button type="button" class="btn icon text sm" data-menu="${f.id}" aria-label="Move ${esc(pTitle(f.id))}" title="Move ${esc(pTitle(f.id))}">${icon('more', 's')}</button><button type="button" class="btn icon text sm" data-close="${f.id}" aria-label="Close ${esc(pTitle(f.id))}" title="Close">${icon('x', 's')}</button></header><div class="wsbody"></div>`;
        ws.append(w);
        resizeWatch.observe(w);
      }
      const p = panels.get(f.id);
      if (p.parentElement !== $('.wsbody', w)) $('.wsbody', w).append(p);
      p.hidden = false;
      if (!solo) Object.assign(w.style, { left: `${Math.min(f.x, Math.max(0, ws.clientWidth - 240))}px`, top: `${Math.min(f.y, Math.max(0, ws.clientHeight - 160))}px`, width: `${f.w}px`, height: `${f.h}px` });
      else w.removeAttribute('style');
    }
    for (const t of layout.closed) { const p = panels.get(t); store.append(p); p.hidden = true; }
    const closed = $('[data-closed]', root);
    closed.hidden = !layout.closed.length;
    $('[data-closed-list]', root).innerHTML = layout.closed.map((t) => `<button type="button" class="chip pickchip" data-reopen="${t}">${icon('plus', 's')}${esc(pTitle(t))}</button>`).join('');
    for (const s of $$('[data-split]', ws)) s.setAttribute('aria-valuenow', String(layout.sizes[s.dataset.split]));
    tabFilter();
  }
  // a floating panel's own resize handle
  let rsTimer = 0;
  const resizeWatch = new ResizeObserver((entries) => {
    clearTimeout(rsTimer);
    rsTimer = setTimeout(() => {
      if (ws.classList.contains('narrow')) return;
      let l = layout; let ch = false;
      for (const e of entries) {
        const f = l.floats.find((x) => x.id === e.target.dataset.float);
        if (!f) continue;
        const w = Math.round(e.target.offsetWidth); const h = Math.round(e.target.offsetHeight);
        if (Math.abs(w - f.w) > 2 || Math.abs(h - f.h) > 2) { l = JSON.parse(JSON.stringify(l)); Object.assign(l.floats.find((x) => x.id === f.id), { w, h }); ch = true; }
      }
      if (ch) { layout = K.cleanLayout(l, [...panels.keys()]); keep('bsg-ws-layout', layout); }
    }, 250);
  });
  function show(pid) {
    const at = K.whereIs(layout, pid);
    if (at === 'closed') commit(K.movePanel(layout, pid, K.PLACES.find((p) => K.DEFAULT_LAYOUT.places[p].tabs.includes(pid)) || 'center'), `${pTitle(pid)} opened`);
    else if (K.PLACES.includes(at) && layout.places[at].active !== pid) commit(K.setActive(layout, pid));
    const p = panels.get(pid);
    if (ws.classList.contains('narrow')) p.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  // tabs: pick, close, keyboard
  ws.addEventListener('click', (e) => {
    const c = e.target.closest('[data-close]');
    if (c) { commit(K.movePanel(layout, c.dataset.close, 'closed'), `${pTitle(c.dataset.close)} closed. Open it again from Closed panels above.`); return; }
    const t = e.target.closest('[data-tab]');
    if (t && !dragged) { commit(K.setActive(layout, t.dataset.tab)); if (e.detail === 0) $(`#tab-${t.dataset.tab}`)?.focus(); return; }
    const m = e.target.closest('[data-menu],[data-gmenu]');
    if (m) openMenu(m, m.dataset.menu || layout.places[m.closest('[data-place]').dataset.place].active);
  });
  ws.addEventListener('keydown', (e) => {
    const t = e.target.closest('[data-tab]');
    if (!t) return;
    const strip = [...t.closest('.wstabs').querySelectorAll('[data-tab]')];
    const at = strip.indexOf(t);
    let to = -1;
    if (e.key === 'ArrowRight') to = (at + 1) % strip.length;
    if (e.key === 'ArrowLeft') to = (at - 1 + strip.length) % strip.length;
    if (e.key === 'Home') to = 0;
    if (e.key === 'End') to = strip.length - 1;
    if (to >= 0) { e.preventDefault(); commit(K.setActive(layout, strip[to].dataset.tab)); $(`#tab-${strip[to].dataset.tab}`)?.focus(); }
    if (e.key === 'Delete') { e.preventDefault(); commit(K.movePanel(layout, t.dataset.tab, 'closed'), `${pTitle(t.dataset.tab)} closed`); }
    if (e.key === 'F10' && e.shiftKey || e.key === 'ContextMenu') { e.preventDefault(); openMenu(t, t.dataset.tab); }
  });
  ws.addEventListener('contextmenu', (e) => { const t = e.target.closest('[data-tab], .wsfh'); if (!t) return; e.preventDefault(); e.stopPropagation(); openMenu(t, t.dataset.tab || t.closest('[data-float]').dataset.float, e); });
  $('[data-closed-list]', root).addEventListener('click', (e) => { const b = e.target.closest('[data-reopen]'); if (b) show(b.dataset.reopen); });

  // the move menu: one list for the mouse, the keyboard and a finger
  let menu = null;
  function closeMenu() { if (!menu) return; menu.remove(); menu = null; }
  function openMenu(btn, pid, ev) {
    closeMenu();
    const at = K.whereIs(layout, pid);
    menu = document.createElement('div');
    menu.className = 'wsmenu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', `Move ${pTitle(pid)}`);
    const items = [['left', 'dockleft'], ['center', 'tab'], ['right', 'dockright'], ['bottom', 'dockbottom'], ['float', 'float']].filter(([p]) => p !== at);
    menu.innerHTML = `<p class="lbl">${esc(pTitle(pid))}: ${esc(PLACE_SAY[at] || '')}</p>${items.map(([p, ic]) => `<button type="button" role="menuitem" data-to="${p}">${icon(ic, 's')}<span>${PLACE_LABEL[p]}</span></button>`).join('')}<hr><button type="button" role="menuitem" data-to="closed">${icon('x', 's')}<span>Close</span></button>`;
    document.body.append(menu);
    const r = ev ? { left: ev.clientX, bottom: ev.clientY } : btn.getBoundingClientRect();
    const mw = menu.offsetWidth; const mh = menu.offsetHeight;
    menu.style.left = `${Math.max(8, Math.min(innerWidth - mw - 8, r.left))}px`;
    menu.style.top = `${Math.max(8, Math.min(innerHeight - mh - 8, r.bottom + 4))}px`;
    $('button', menu).focus();
    menu.addEventListener('click', (e) => {
      const b = e.target.closest('[data-to]');
      if (!b) return;
      const to = b.dataset.to;
      const box = to === 'float' ? { x: 60 + layout.floats.length * 28, y: 40 + layout.floats.length * 28, w: 340, h: 300 } : {};
      closeMenu();
      commit(K.movePanel(layout, pid, to, box), `${pTitle(pid)} ${to === 'closed' ? 'closed' : PLACE_SAY[to]}`);
      if (to !== 'closed') (to === 'float' ? $(`.wsfloat[data-float="${pid}"] [data-menu]`, ws) : $(`#tab-${pid}`))?.focus();
      else btn.isConnected ? btn.focus() : $('[data-tab]', ws)?.focus();
    });
    menu.addEventListener('keydown', (e) => {
      const its = $$('[role=menuitem]', menu);
      const i = its.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); its[(i + 1) % its.length].focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); its[(i - 1 + its.length) % its.length].focus(); }
      if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); closeMenu(); btn.focus?.(); }
    });
  }
  document.addEventListener('pointerdown', (e) => { if (menu && !menu.contains(e.target)) closeMenu(); });
  addEventListener('resize', closeMenu);

  // dragging a tab: dock targets show where it can land
  let drag = null;
  let dragged = false;
  ws.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || ws.classList.contains('narrow')) return;
    const t = e.target.closest('[data-tab]');
    const fh = !t && e.target.closest('[data-fdrag]');
    if (fh && !e.target.closest('button')) {
      const w = fh.closest('.wsfloat');
      const f = layout.floats.find((x) => x.id === w.dataset.float);
      drag = { kind: 'float', w, f, x0: e.clientX, y0: e.clientY, l0: w.offsetLeft, t0: w.offsetTop };
      w.setPointerCapture(e.pointerId);
      return;
    }
    if (!t) return;
    dragged = false;
    drag = { kind: 'tab', id: t.dataset.tab, x0: e.clientX, y0: e.clientY, on: false };
  });
  const hit = (x, y) => {
    const els = document.elementsFromPoint(x, y);
    const tab = els.map((el) => el.closest && el.closest('.wstab')).find(Boolean);
    if (tab) return { tab: tab.dataset.t };
    const zone = els.map((el) => el.closest && el.closest('[data-drop]')).find(Boolean);
    if (zone) return { place: zone.dataset.drop };
    const g = els.map((el) => el.closest && el.closest('[data-place]')).find(Boolean);
    return g ? { place: g.dataset.place } : null;
  };
  addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (drag.kind === 'float') {
      const x = Math.max(0, Math.min(ws.clientWidth - 120, drag.l0 + e.clientX - drag.x0));
      const y = Math.max(0, Math.min(ws.clientHeight - 48, drag.t0 + e.clientY - drag.y0));
      drag.w.style.left = `${x}px`; drag.w.style.top = `${y}px`;
      drag.nx = x; drag.ny = y;
      return;
    }
    if (!drag.on && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 7) return;
    if (!drag.on) {
      drag.on = true; dragged = true;
      ws.classList.add('dragging');
      ws.classList.toggle('targets', view.targets);
      drag.ghost = document.createElement('div');
      drag.ghost.className = 'wsghost';
      drag.ghost.innerHTML = `${icon(pIcon(drag.id), 's')}<span>${esc(pTitle(drag.id))}</span>`;
      document.body.append(drag.ghost);
    }
    drag.ghost.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 12}px)`;
    const h = hit(e.clientX, e.clientY);
    for (const z of $$('[data-drop]', ws)) z.classList.toggle('hot', Boolean(h && h.place === z.dataset.drop && !h.tab));
    for (const z of $$('.wstab', ws)) z.classList.toggle('hot', Boolean(h && h.tab === z.dataset.t && h.tab !== drag.id));
    const say = h?.tab ? `Drop to put it before ${pTitle(h.tab)}` : h?.place ? `Drop here: ${PLACE_LABEL[h.place].toLowerCase()}` : 'Drop on a target to dock it';
    $('[data-drop-say]', ws).textContent = `${pTitle(drag.id)}. ${say}`;
  });
  addEventListener('pointerup', (e) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.kind === 'float') {
      if (Number.isFinite(d.nx)) { const l = JSON.parse(JSON.stringify(layout)); Object.assign(l.floats.find((x) => x.id === d.f.id), { x: d.nx, y: d.ny }); commit(l); }
      return;
    }
    if (!d.on) return;
    d.ghost.remove();
    ws.classList.remove('dragging', 'targets');
    for (const z of $$('.hot', ws)) z.classList.remove('hot');
    const h = hit(e.clientX, e.clientY);
    setTimeout(() => { dragged = false; }, 0);
    if (!h) return;
    if (h.tab && h.tab !== d.id) { commit(K.placeBefore(layout, d.id, h.tab), `${pTitle(d.id)} moved before ${pTitle(h.tab)}`); return; }
    if (h.place === 'float') {
      const r = ws.getBoundingClientRect();
      commit(K.movePanel(layout, d.id, 'float', { x: e.clientX - r.left - 60, y: e.clientY - r.top - 16, w: 340, h: 300 }), `${pTitle(d.id)} floating`);
      return;
    }
    if (h.place && K.whereIs(layout, d.id) !== h.place) commit(K.movePanel(layout, d.id, h.place), `${pTitle(d.id)} ${PLACE_SAY[h.place]}`);
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && drag?.on) { drag.ghost.remove(); ws.classList.remove('dragging', 'targets'); drag = null; dragged = false; } });

  // splitters
  for (const s of $$('[data-split]', ws)) {
    const place = s.dataset.split;
    const sign = place === 'left' ? 1 : -1;
    s.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      s.setPointerCapture(e.pointerId);
      const start = layout.sizes[place];
      const x0 = e.clientX; const y0 = e.clientY;
      const mv = (ev) => {
        const px = place === 'bottom' ? start - (ev.clientY - y0) : start + sign * (ev.clientX - x0);
        layout = K.setSize(layout, place, px);
        ws.style.setProperty(place === 'left' ? '--wl' : place === 'right' ? '--wr' : '--wb', `${layout.sizes[place]}px`);
      };
      const up = () => { s.removeEventListener('pointermove', mv); s.removeEventListener('pointerup', up); commit(layout); };
      s.addEventListener('pointermove', mv);
      s.addEventListener('pointerup', up);
    });
    s.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 64 : 16;
      const grow = place === 'bottom' ? { ArrowUp: step, ArrowDown: -step } : { ArrowRight: step * sign, ArrowLeft: -step * sign };
      if (!(e.key in grow)) return;
      e.preventDefault();
      commit(K.setSize(layout, place, layout.sizes[place] + grow[e.key]), `${place === 'bottom' ? 'Bottom' : place === 'left' ? 'Left' : 'Right'} side ${layout.sizes[place]} pixels`);
    });
  }

  // the bar above: saved layouts, search, wide or narrow, dock targets
  const lbox = $('[data-layouts]', root);
  function drawLayoutCombo() {
    const names = ['Default', ...Object.keys(saved2)];
    if (!names.includes(view.name)) view.name = 'Default';
    lbox.innerHTML = `<div class="combo"><button type="button" class="combo-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="Layout">${icon('dash', 's')}<span>${esc(view.name)}</span>${icon('chev')}</button><div class="pop" hidden><div class="search" role="search"><div class="filter"><label class="field">${icon('search', 's')}<span class="vh">Filter layout options</span><input type="search" placeholder="Filter options" autocomplete="off" spellcheck="false"></label><button type="button" class="rx" aria-pressed="false" aria-label="Search with a pattern (regular expression)" title="Search with a pattern">${icon('regex')}</button></div><div class="rxhelp" hidden></div></div><div class="opts" role="listbox" aria-label="Layout">${names.map((n) => `<button type="button" role="option" aria-selected="${n === view.name}" data-value="${esc(n)}" data-label="${esc(n)}" data-icon="dash">${icon('dash', 's')}<span>${esc(n)}</span>${icon('check', 's tick')}</button>`).join('')}</div><p class="empty" hidden>No option matches.</p></div></div>`;
    B.wireCombo($('.combo', lbox), (v) => {
      view.name = v;
      keep('bsg-ws-view', view);
      commit(v === 'Default' ? K.DEFAULT_LAYOUT : saved2[v], `Layout ${v} applied`);
      $('[data-del-layout]', root).hidden = v === 'Default';
    });
    $('[data-del-layout]', root).hidden = view.name === 'Default';
  }
  const saveDlg = $('[data-save-dlg]', root);
  $('[data-save-layout]', root).addEventListener('click', () => {
    $('input', saveDlg).value = view.name === 'Default' ? '' : view.name;
    $('[data-save-msg]', saveDlg).textContent = `Up to 8 saved layouts. ${Object.keys(saved2).length} saved now.`;
    saveDlg.showModal();
  });
  saveDlg.addEventListener('submit', (e) => {
    if (e.submitter?.value !== 'save') return;
    const name = K.cleanTitle($('input', saveDlg).value).slice(0, 40);
    if (!name || name === 'Default') { e.preventDefault(); $('[data-save-msg]', saveDlg).textContent = name ? 'Default is the built-in layout. Pick another name.' : 'Give the layout a name first.'; return; }
    if (!saved2[name] && Object.keys(saved2).length >= 8) { e.preventDefault(); $('[data-save-msg]', saveDlg).textContent = 'Eight layouts are saved already. Delete one first.'; return; }
    saved2 = { ...saved2, [name]: layout };
    keep('bsg-ws-layouts', saved2);
    view.name = name;
    keep('bsg-ws-view', view);
    drawLayoutCombo();
    toast(`Layout ${name} saved`, { kind: 'ok' });
  });
  $('[data-del-layout]', root).addEventListener('click', () => {
    const name = view.name;
    if (name === 'Default') return;
    const { [name]: gone, ...rest } = saved2;
    void gone;
    saved2 = rest;
    keep('bsg-ws-layouts', saved2);
    view.name = 'Default';
    keep('bsg-ws-view', view);
    drawLayoutCombo();
    toast(`Layout ${name} deleted. The panels stay where they are.`, { kind: 'ok' });
  });
  $('[data-reset-layout]', root).addEventListener('click', () => {
    view.name = 'Default';
    keep('bsg-ws-view', view);
    drawLayoutCombo();
    commit(K.DEFAULT_LAYOUT, 'Layout reset to Default');
    toast('Every panel is back where it started', { kind: 'ok' });
  });
  const wideSeg = $('[data-wide]', root);
  const applyWide = () => { for (const b of $$('button', wideSeg)) b.setAttribute('aria-pressed', String((b.dataset.value === 'wide') === view.wide)); render(); };
  wideSeg.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; view.wide = b.dataset.value === 'wide'; keep('bsg-ws-view', view); applyWide(); });
  const tsw = $('[data-targets]', root);
  tsw.setAttribute('aria-checked', String(view.targets));
  tsw.addEventListener('click', () => { view.targets = !view.targets; tsw.setAttribute('aria-checked', String(view.targets)); keep('bsg-ws-view', view); });
  let tabTest = () => true;
  let tabQuery = false;
  function tabFilter() {
    for (const t of $$('.wstab', ws)) t.classList.toggle('dim', tabQuery && !tabTest(pTitle(t.dataset.t)));
    for (const f of $$('.wsfloat', ws)) f.classList.toggle('dim', tabQuery && !tabTest(pTitle(f.dataset.float)));
  }
  const tabSearch = B.wireSearch($('[data-tab-search]', root), ({ test, q }) => { tabTest = test; tabQuery = Boolean(q ?? $('[data-tab-search] input', root).value); tabFilter(); });
  $('[data-tab-search] input', root).addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const hitId = [...panels.keys()].find((p) => tabTest(pTitle(p)));
    if (hitId) { show(hitId); (K.whereIs(layout, hitId) === 'float' ? $(`.wsfloat[data-float="${hitId}"] [data-menu]`, ws) : $(`#tab-${hitId}`))?.focus(); }
  });
  void tabSearch;
  narrow.addEventListener?.('change', render);

  // ---------------------------------------------------------------- start
  drawLayoutCombo();
  applyWide();
  drawNotes();
  drawNote();
  drawHist();
  if (printers.length) drawGcode();
  root.classList.add('ready');
})();
