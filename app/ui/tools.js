// The Base64 toolkit: text and files encoded and decoded on this computer, with the three
// variants, padding, line length, strict or lenient decoding, four text encodings, a round trip
// check, files streamed beside themselves, and a history with undo. Nothing leaves the device.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const B = window.BsgBase64;
  const el = Kit.el;
  const api = window.bsg.tools;
  const root = document.getElementById('ws-tools');

  const st = { mode: 'encode', variant: 'standard', pad: true, padSet: false, line: 0, lineSet: false, strict: true, enc: 'utf-8', text: { encode: 'Hinge bracket set, plate 1, PLA Basic', decode: '' } };
  const pad2 = (n) => String(n).padStart(2, '0');
  const hhmm = () => { const d = new Date(); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
  const size = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} ${n === 1 ? 'byte' : 'bytes'}`);
  const hexOf = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((x) => x.toString(16).padStart(2, '0')).join('');
  const shortHash = (h) => `${h.slice(0, 4)} ${h.slice(4, 8)} ... ${h.slice(-4)}`;

  // ---------- Segmented controls ----------
  function seg(label, items, get, set, cls = '') {
    const box = el('div', { class: `g-seg g-b64-seg ${cls}`, role: 'group', 'aria-label': label });
    const draw = () => { for (const b of box.children) b.setAttribute('aria-pressed', String(b.dataset.v === get())); };
    for (const [v, t, ic] of items) box.append(el('button', { type: 'button', dataset: { v }, onclick: () => { set(v); draw(); } }, ic ? Kit.icon(ic, 16) : null, t));
    draw();
    return { el: box, draw };
  }

  // ---------- Head ----------
  const dir = seg('Direction', [['encode', 'Encode', 'upload'], ['decode', 'Decode', 'download']], () => st.mode, (v) => { st.mode = v; drawAll(); });
  const varSeg = seg('Variant', B.VARIANTS.map((v) => [v.id, v.label]), () => st.variant, (v) => {
    st.variant = v;
    const d = B.variantOf(v);
    if (!st.padSet) st.pad = d.pad;
    if (!st.lineSet) st.line = d.line;
    drawOptions(); drawAll();
  });

  // ---------- Input ----------
  const inLabel = el('b');
  const inBytes = el('span', { class: 'g-chip' });
  const input = el('textarea', { class: 'g-field g-b64-in', spellcheck: 'false', 'aria-label': 'Input', rows: '4' });
  input.addEventListener('input', () => { st.text[st.mode] = input.value; drawOut(); });
  const importFile = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => pickText() }, Kit.icon('folder', 16), 'File');
  const importClip = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: async () => {
    try {
      const t = await navigator.clipboard.readText();
      setInput(t, 'Imported from the clipboard');
    } catch { Kit.toast('The clipboard could not be read.', { error: true }); }
  } }, Kit.icon('copy', 16), 'Clipboard');
  const pickerIn = el('input', { type: 'file', hidden: true });
  pickerIn.addEventListener('change', async () => {
    const f = pickerIn.files[0];
    pickerIn.value = '';
    if (!f) return;
    if (f.size > 4 * 1048576) { Kit.toast('That file is large, so it goes to the file strip below instead of the text box.'); runFile(await api.b64Dropped(f)); return; }
    if (st.mode === 'decode') setInput(await f.text(), `Imported ${f.name}`);
    else { const b = new Uint8Array(await f.arrayBuffer()); fileBytes = { name: f.name, bytes: b }; setInput(`[${f.name}, ${size(b.length)}]`, `Imported ${f.name}`, true); }
  });
  const pickText = () => pickerIn.click();
  let fileBytes = null; // bytes of a small file picked into the text box (encode only)
  function setInput(text, why, keepFile) {
    const before = { mode: st.mode, text: st.text[st.mode], file: fileBytes };
    if (!keepFile) fileBytes = null;
    st.text[st.mode] = text;
    const after = { mode: st.mode, text, file: fileBytes };
    remember(why, () => restore(before), () => restore(after));
    drawAll();
  }
  function restore(s) { st.mode = s.mode; st.text[s.mode] = s.text; fileBytes = s.file; dir.draw(); drawAll(); }

  // ---------- Output ----------
  const outLabel = el('b');
  const outMeta = el('span', { class: 'g-cap' });
  const outBox = el('div', { class: 'g-b64-out', role: 'region', 'aria-label': 'Result', 'aria-live': 'polite' });
  const errBox = el('p', { class: 'g-b64-err', role: 'alert' });
  let result = { text: '', bytes: null, error: '' };
  const copy = async (text, said) => {
    try { await navigator.clipboard.writeText(text); Kit.toast(said || 'Copied. Nothing was sent anywhere.'); return true; } catch { Kit.toast('The clipboard is not available right now.', { error: true }); return false; }
  };
  const act = (ic, label, run, cls = 'is-tonal') => el('button', { type: 'button', class: `g-btn ${cls}`, onclick: run }, Kit.icon(ic, 16), label);
  const actions = el('div', { class: 'g-b64-actions' },
    act('copy', 'Copy', async () => { if (result.error) return shake(); if (await copy(result.text)) remember('Copied the result', null, null); }),
    act('disk', 'Save as file', async () => {
      if (result.error) return shake();
      const name = st.mode === 'encode' ? `${(fileBytes && fileBytes.name) || 'text'}.base64.txt` : 'decoded.bin';
      const data = st.mode === 'encode' ? { text: result.text } : { base64: B.encode(result.bytes, { variant: 'standard', pad: true, line: 0 }) };
      const r = await api.b64Save(data, name);
      if (r.ok) { Kit.toast(`Saved ${r.name}.`); remember(`Saved ${r.name}`, null, null); }
    }),
    act('code', 'Copy as data: URL', async () => {
      if (result.error) return shake();
      const b64 = st.mode === 'encode' ? result.text : B.encode(result.bytes, { variant: 'standard', pad: true, line: 0 });
      if (await copy(B.dataUrl(b64, (st.mode === 'encode' && fileBytes) || result.notText ? 'application/octet-stream' : undefined), 'Copied as a data: URL. Nothing was sent anywhere.')) remember('Copied a data: URL', null, null);
    }),
    act('file', 'JSON record', async () => {
      if (result.error) return shake();
      const rec = { tool: 'Base64 toolkit', mode: st.mode, variant: st.variant, padding: st.pad, lineLength: st.line, decoding: st.strict ? 'strict' : 'lenient', textEncoding: st.enc, input: input.value, output: result.text, outputBytes: result.bytes ? result.bytes.length : undefined, at: new Date().toISOString() };
      if (await copy(JSON.stringify(rec, null, 2), 'Copied a JSON record of this step. Nothing was sent anywhere.')) remember('Copied a JSON record', null, null);
    }),
    act('refresh', 'Check round trip', () => roundTrip(), 'is-filled'));
  actions.lastChild.dataset.g = 'cta';

  function inputBytes() { return st.mode === 'encode' && fileBytes ? fileBytes.bytes : B.toBytes(st.text.encode, st.enc); }
  function compute() {
    const v = { variant: st.variant, pad: st.pad, line: st.line };
    if (st.mode === 'encode') {
      const bytes = inputBytes();
      const text = B.encode(bytes, v);
      return { text, bytes, error: '', meta: `${size(bytes.length)} in, ${text.length} characters out${bytes.lost ? `, ${bytes.lost} characters this encoding cannot hold became ?` : ''}` };
    }
    const r = B.decode(st.text.decode, { variant: st.variant, strict: st.strict, pad: st.pad });
    if (r.error) return { text: '', bytes: null, error: r.error, offset: r.offset, meta: 'Stopped' };
    const text = B.fromBytes(r.bytes, st.enc);
    return { text: text == null ? '' : text, notText: text == null, bytes: r.bytes, error: '', meta: `${size(r.bytes.length)} decoded${r.skipped ? `, ${r.skipped} ${r.skipped === 1 ? 'character' : 'characters'} skipped` : ''}` };
  }
  let lastErr = '';
  function drawOut() {
    result = compute();
    inBytes.textContent = st.mode === 'encode' ? size(inputBytes().length) : `${st.text.decode.length} characters`;
    outLabel.textContent = st.mode === 'encode' ? 'Base64' : 'Decoded text';
    outMeta.textContent = result.meta;
    outBox.textContent = '';
    const shown = result.error ? ['No output: fix the input or use lenient decoding.'] : result.notText ? ['These bytes are not valid text in this encoding. Save them as a file instead.'] : (result.text || ' ').split(/\r?\n/);
    shown.slice(0, 8).forEach((t, i) => outBox.append(el('div', { class: 'g-b64-line', style: { animationDelay: `${(i * 0.05).toFixed(2)}s` }, text: t || ' ' })));
    if (shown.length > 8) outBox.append(el('div', { class: 'g-cap', text: `${shown.length - 8} more lines. Copy or save to get them all.` }));
    outBox.classList.toggle('is-muted', !!(result.error || result.notText));
    errBox.textContent = result.error || '';
    errBox.hidden = !result.error;
    // Mark the bad character in the input, and shake once for each new error.
    if (result.error && result.offset >= 0 && result.offset < input.value.length) input.setSelectionRange(result.offset, result.offset + 1);
    if (result.error && result.error !== lastErr) shake();
    lastErr = result.error;
  }
  const card = el('section', { class: 'g-card g-b64-io', dataset: { g: 'card' } });
  function shake() { if (!document.body.classList.contains('bsg-anim')) return; card.classList.remove('is-shake'); void card.offsetWidth; card.classList.add('is-shake'); }

  // ---------- Round trip check ----------
  const rtLayer = el('div', { class: 'g-b64-rt', hidden: true, role: 'dialog', 'aria-modal': 'false', 'aria-label': 'Round trip check' });
  async function roundTrip() {
    if (result.error || !result.bytes) { shake(); return; }
    let ok, detail, hash;
    if (st.mode === 'encode') {
      const back = B.decode(result.text, { variant: st.variant, strict: true, pad: st.pad });
      const a = await hexOf(result.bytes);
      const b = back.error ? '' : await hexOf(back.bytes);
      ok = a === b; hash = a;
      detail = 'The Base64 was decoded again and its bytes hashed. The hash equals the hash of the input.';
    } else {
      const again = B.encode(result.bytes, { variant: st.variant, pad: st.pad, line: 0 });
      const norm = (s) => s.replace(/\s+/g, '').replace(/=+$/, '');
      const cleaned = norm(B.encode(B.decode(st.text.decode, { variant: st.variant, strict: false }).bytes, { variant: st.variant, pad: st.pad, line: 0 }));
      ok = norm(again) === cleaned;
      hash = await hexOf(result.bytes);
      detail = 'The decoded bytes were encoded again and compared with your input, ignoring skipped characters.';
    }
    rtLayer.textContent = '';
    rtLayer.append(el('div', { class: `g-b64-rtcard${ok ? '' : ' is-bad'}` },
      el('div', { class: 'g-b64-burst', 'aria-hidden': 'true' }, el('i'), el('i'), el('i')),
      el('span', { class: 'g-b64-rtic' }, Kit.icon(ok ? 'check' : 'warn', 34)),
      el('h2', { text: ok ? 'Round trip matches' : 'Round trip does not match' }),
      el('p', { text: ok ? detail : 'Going back the other way gave different bytes. The input may not be in its tidy form, such as extra bits after the last character.' }),
      el('div', { class: 'g-b64-rtrow' }, el('span', { class: 'g-chip', text: `SHA-256 ${shortHash(hash)}` }), el('span', { class: `g-chip ${ok ? 'is-ok' : 'is-warn'}`, text: ok ? 'Both sides equal' : 'The sides differ' })),
      el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => { rtLayer.hidden = true; } }, Kit.icon('arrow', 16), 'Back to the toolkit')));
    rtLayer.hidden = false;
    rtLayer.querySelector('button').focus();
    remember(ok ? 'Round trip matched' : 'Round trip did not match', null, null);
  }
  rtLayer.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); rtLayer.hidden = true; } });

  // ---------- Files: dropped or picked, streamed beside themselves ----------
  const fName = el('b', { text: 'No file yet' });
  const fMeta = el('span', { class: 'g-cap', text: 'Drop a file here or pick one.' });
  const fOut = el('b', { class: 'g-b64-fout' });
  const fNote = el('span', { class: 'g-cap' });
  const fBar = el('div', { class: 'g-progress g-b64-bar' }, el('div'));
  const fBtn = el('button', { type: 'button', class: 'g-btn is-tonal', hidden: true });
  const fCancel = el('button', { type: 'button', class: 'g-btn is-text', hidden: true, onclick: () => cur && api.b64Cancel(cur.id) }, Kit.icon('x', 16), 'Cancel');
  const fPick = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: async () => runFile(await api.b64Pick()) }, Kit.icon('folder', 16), 'Pick a file');
  const strip = el('section', { class: 'g-card g-b64-drop', dataset: { g: 'card' } },
    el('span', { class: 'g-b64-dropic' }, Kit.icon('upload', 26)),
    el('div', { class: 'g-b64-dropt' }, el('b', { text: 'Drop a file' }), el('span', { class: 'g-cap', text: 'Writes the result beside the file and never replaces one.' })),
    el('div', { class: 'g-b64-file' }, el('div', {}, fName, fMeta), Kit.icon('arrow', 16), el('div', {}, fOut, fNote)),
    fBar, el('div', { class: 'g-b64-factions' }, fPick, fBtn, fCancel));
  let cur = null;
  let paused = false;
  api.onB64Progress((p) => {
    if (!cur || p.id !== cur.id) return;
    fBar.firstChild.style.width = `${p.total ? Math.round((p.done / p.total) * 100) : 100}%`;
    fNote.textContent = `${paused ? 'Paused at' : 'Streaming'} ${size(p.done)} of ${size(p.total)}, constant memory`;
  });
  async function runFile(f) {
    if (!f) return;
    if (cur) { Kit.toast('A file is already being worked on. Pause or cancel it first.'); return; }
    const mode = st.mode;
    cur = { id: `b64-${Date.now()}`, f };
    paused = false;
    fName.textContent = f.name;
    fMeta.textContent = `${size(f.size)}, ${mode === 'encode' ? 'to encode' : 'to decode'}`;
    fOut.textContent = mode === 'encode' ? `${f.name}.base64.txt` : 'the decoded file';
    fNote.textContent = 'Starting';
    fBar.firstChild.style.width = '0%';
    strip.classList.add('is-busy'); strip.classList.remove('is-done', 'is-bad');
    fBtn.hidden = false; fCancel.hidden = false;
    fBtn.replaceChildren(Kit.icon('pause', 16), 'Pause');
    fBtn.onclick = async () => { paused = !paused; await api.b64Pause(cur.id, paused); fBtn.replaceChildren(Kit.icon(paused ? 'play' : 'pause', 16), paused ? 'Resume' : 'Pause'); };
    const r = await api.b64File(cur.id, f.path, { mode, variant: st.variant, pad: st.pad, line: st.line, strict: st.strict });
    cur = null;
    fCancel.hidden = true;
    strip.classList.remove('is-busy');
    if (!r.ok) {
      strip.classList.add('is-bad');
      fBtn.hidden = true;
      fOut.textContent = r.cancelled ? 'Cancelled' : 'Stopped';
      fNote.textContent = r.cancelled ? 'Nothing was written; the part file was removed.' : r.error;
      if (!r.cancelled) shake();
      return;
    }
    strip.classList.add('is-done');
    fBar.firstChild.style.width = '100%';
    fOut.textContent = r.name;
    fNote.textContent = `Done, ${size(r.bytesOut)} written${r.skipped ? `, ${r.skipped} skipped` : ''}. ${r.roundTrip ? 'SHA-256 round trip matches.' : 'The round trip did not match.'}`;
    const out = r.out;
    let undone = false;
    const undo = async () => { const u = await api.b64Undo(out); if (u.ok) { undone = true; fNote.textContent = `${r.name} was moved to the bin.`; fBtn.replaceChildren(Kit.icon('refresh', 16), 'Redo'); } else Kit.toast(u.error, { error: true }); };
    const redo = () => runFile(f);
    fBtn.replaceChildren(Kit.icon('undo', 16), 'Undo');
    fBtn.onclick = () => (undone ? redo() : undo());
    remember(`${mode === 'encode' ? 'Encoded' : 'Decoded'} ${r.from} to ${r.name}`, undo, redo, true);
  }
  for (const t of [strip, root]) {
    t.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.stopPropagation(); strip.classList.add('is-over'); } });
    t.addEventListener('dragleave', (e) => { if (e.target === strip) strip.classList.remove('is-over'); });
    t.addEventListener('drop', async (e) => {
      if (!e.dataTransfer || !e.dataTransfer.files.length) return;
      e.preventDefault(); e.stopPropagation();
      strip.classList.remove('is-over');
      runFile(await api.b64Dropped(e.dataTransfer.files[0]));
    });
  }

  // ---------- Options ----------
  const padSw = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Padding' });
  padSw.addEventListener('change', () => { st.pad = padSw.checked; st.padSet = true; drawOptions(); drawOut(); });
  const padDefault = el('span', { class: 'g-cap g-b64-def' });
  const lenRange = el('input', { type: 'range', min: '0', max: '120', step: '4', 'aria-label': 'Line length', class: 'g-b64-range' });
  lenRange.addEventListener('input', () => { st.line = Number(lenRange.value) || 0; st.lineSet = true; drawOptions(); drawOut(); });
  const lenVal = el('b', { class: 'g-b64-lenv' });
  const lenNote = el('span', { class: 'g-cap' });
  const strictSeg = seg('Decoding strictness', [['strict', 'Strict, exact offsets'], ['lenient', 'Lenient']], () => (st.strict ? 'strict' : 'lenient'), (v) => { st.strict = v === 'strict'; drawOut(); }, 'is-wide');
  const encSel = el('select', { 'aria-label': 'Text encoding' }, B.ENCODINGS.map((e) => el('option', { value: e.id, text: e.label })));
  encSel.addEventListener('change', () => { st.enc = encSel.value; drawOut(); });
  const resetOpts = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => { st.padSet = false; st.lineSet = false; const d = B.variantOf(st.variant); st.pad = d.pad; st.line = d.line; st.strict = true; st.enc = 'utf-8'; encSel.value = 'utf-8'; strictSeg.draw(); drawOptions(); drawOut(); } }, Kit.icon('undo', 16), 'Use the defaults');
  function drawOptions() {
    const d = B.variantOf(st.variant);
    padSw.checked = st.pad;
    padDefault.textContent = st.padSet ? `Changed by you; the ${d.label} default is ${d.pad ? 'on' : 'off'}` : `Default from the ${d.label} variant`;
    lenRange.value = String(st.line);
    lenVal.textContent = st.line ? `${st.line} characters` : 'One line';
    lenNote.textContent = st.variant === 'mime' ? 'MIME wraps at 76 by default.' : 'Wraps the output. 0 keeps one line.';
  }
  const options = el('section', { class: 'g-glass g-panel g-b64-opts', dataset: { g: 'panel-r' } },
    el('div', { class: 'g-card-head' }, el('h2', { text: 'Options' }), resetOpts),
    el('div', { class: 'g-b64-opt' }, el('div', { class: 'g-grow' }, el('b', { text: 'Padding' }), el('span', { class: 'g-cap', text: 'Adds = signs so the length is a multiple of 4.' }), padDefault), el('label', { class: 'g-switch' }, padSw, el('span'))),
    el('div', { class: 'g-b64-opt is-col' }, el('div', { class: 'g-b64-lenrow' }, el('div', { class: 'g-grow' }, el('b', { text: 'Line length' }), lenNote), lenVal), lenRange),
    el('div', { class: 'g-b64-opt is-col' }, el('b', { text: 'Decoding' }), strictSeg.el),
    el('div', { class: 'g-b64-opt is-col' }, el('b', { text: 'Text encoding' }), encSel, el('span', { class: 'g-cap', text: 'Default: UTF-8, which every system reads.' })));
  Kit.dropdown(encSel);

  // ---------- History, with undo ----------
  const hist = [];
  const histBox = el('div', { class: 'g-b64-hist', role: 'list', 'aria-label': 'History' });
  const histNone = el('p', { class: 'g-cap', hidden: true, text: 'No history entry matches.' });
  const hs = Kit.search({ label: 'Search history', placeholder: 'Search history', onChange: () => drawHist() });
  function remember(label, undo, redo, file) {
    hist.unshift({ time: hhmm(), label, undo, redo, undone: false, file });
    if (hist.length > 500) hist.length = 500;
    drawHist();
  }
  function drawHist() {
    const m = hs.matcher();
    histBox.textContent = '';
    let n = 0;
    for (const h of hist) {
      if (!m.empty && !m.test(h.label)) continue;
      n++;
      histBox.append(el('div', { class: `g-b64-h${h.undone ? ' is-undone' : ''}`, role: 'listitem' },
        el('span', { class: 'g-b64-ht', text: h.time }),
        el('span', { class: 'g-b64-hl', text: h.label, title: h.label }),
        h.undo ? el('button', { type: 'button', class: 'g-btn is-text', onclick: async () => {
          if (h.undone) { await h.redo(); h.undone = false; } else { await h.undo(); h.undone = true; }
          drawHist();
        } }, h.undone ? 'Redo' : 'Undo') : null));
    }
    histNone.hidden = n > 0 || !hist.length;
    if (!hist.length) histBox.append(el('p', { class: 'g-cap', text: 'Steps you take here are listed, newest first. Import and file steps can be undone.' }));
  }
  const history = el('section', { class: 'g-glass g-panel g-b64-histp', dataset: { g: 'panel-r' } },
    el('div', { class: 'g-card-head' }, el('h2', { text: 'History' }), el('span', { class: 'g-chip', text: 'Unlimited undo' })), hs.el, histBox, histNone);

  // ---------- Page ----------
  card.append(
    el('div', { class: 'g-b64-sect' },
      el('div', { class: 'g-b64-row' }, inLabel, inBytes, el('span', { class: 'g-spacer' }), el('span', { class: 'g-cap', text: 'Import from' }), importFile, importClip, pickerIn),
      input),
    el('div', { class: 'g-b64-sect' },
      el('div', { class: 'g-b64-row' }, outLabel, outMeta), outBox, errBox, actions));
  root.append(el('div', { class: 'g-b64' },
    el('header', { class: 'g-glass g-b64-head', dataset: { g: 'panel' } },
      el('span', { class: 'g-b64-badge' }, Kit.icon('code', 24)),
      el('div', { class: 'g-grow' }, el('h1', { text: 'Base64 toolkit' }), el('p', { class: 'g-cap', text: 'Text and files, encoded and decoded on this computer. Nothing leaves the device.' })),
      dir.el, varSeg.el),
    el('div', { class: 'g-b64-grid' },
      el('div', { class: 'g-b64-main' }, card, strip, rtLayer),
      el('div', { class: 'g-b64-side' }, options, history))));

  function drawAll() {
    inLabel.textContent = st.mode === 'encode' ? 'Text to encode' : 'Base64 to decode';
    input.placeholder = st.mode === 'encode' ? 'Type or paste text' : 'Paste Base64 here';
    if (input.value !== st.text[st.mode]) input.value = st.text[st.mode];
    input.readOnly = st.mode === 'encode' && !!fileBytes;
    drawOut();
  }
  drawOptions();
  drawAll();
  drawHist();

  ui.base64 = {
    set(over) { Object.assign(st, over.st || {}); if (over.st && over.st.variant) { const d = B.variantOf(st.variant); if (!st.padSet) st.pad = d.pad; if (!st.lineSet) st.line = d.line; } if (over.text) st.text[st.mode] = over.text; dir.draw(); varSeg.draw(); strictSeg.draw(); encSel.value = st.enc; drawOptions(); drawAll(); },
    roundTrip, remember, runFile, state: () => ({ ...st, result }),
  };
  ui.addCommand({ label: 'Base64 toolkit', run: () => ui.showWorkspace('tools') });
  ui.onShow('tools', () => { if (!rtLayer.hidden) rtLayer.querySelector('button').focus(); else input.focus(); });
})();
