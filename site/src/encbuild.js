// The page "Sealed builds on a public builder": the private side with where its release lands, a payload
// key and a real sealed payload made in this tab, the public builder's files with a scan for private
// names, and the builder's own workflow and script (rules in encbuild-core.js). Nothing is uploaded.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = document.querySelector('[data-eb]');
  const B = window.BSG;
  const E = window.BSG_ENCB;
  const X = window.BSG_EXPORT;
  if (!root || !B || !E || !window.crypto || !crypto.subtle) return;
  const { $, $$, icon, esc, toast } = B;
  const motion = () => document.documentElement.dataset.motion === 'full';
  const clock = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).replace(',', '');
  const say = (el, text, kind) => { el.hidden = false; el.className = `mcres ${kind || 'ok'}`; el.innerHTML = icon(kind === 'bad' || kind === 'warn' ? 'warn' : 'okcircle', 's') + '<span></span>'; el.lastChild.textContent = text; };
  const save = (bytes, name, type) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type }));
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  };

  let view = 'owner';
  let down = false;
  let key = null;
  let payload = null; // { id, bytes, plain, count }
  let changed = false;
  let leak = false;
  let show = 'all';
  let scanned = false;

  // The private side and the route a run takes
  const drawRoute = () => {
    $('[data-eb-route]', root).innerHTML = E.route(down).map((s, i) => `<li data-state="${s.state}"><span class="mcdot" aria-hidden="true">${s.state === 'bad' ? icon('x', 's') : i + 1}</span><span>${esc(s.text)}</span></li>`).join('');
    const land = $('[data-eb-land]', root);
    land.className = `ebland-state ${down ? 'bad' : 'ok'}`;
    land.textContent = down ? 'Not built: the builder is unavailable' : 'Would land here after a manual dispatch';
    const btn = $('[data-eb-down]', root);
    btn.lastChild.textContent = down ? 'Bring the builder back' : 'Simulate builder unavailable';
  };
  $('[data-eb-down]', root).addEventListener('click', () => { down = !down; drawRoute(); drawScan(); });

  // View: owner or public visitor
  for (const b of $$('[data-eb-view] button', root)) b.addEventListener('click', () => {
    for (const o of $$('[data-eb-view] button', root)) o.setAttribute('aria-pressed', String(o === b));
    view = b.dataset.value;
    root.dataset.view = view;
    for (const el of $$('[data-eb-owner]', root)) el.hidden = view !== 'owner';
    $('[data-eb-viewcap]', root).textContent = view === 'owner' ? 'Owner view: the private repository and its public builder, sample.' : 'Public visitor: only the builder is there to see. Nothing names the private repository.';
    document.dispatchEvent(new Event('bsg:lists'));
  });

  // Payload key and sealed payload
  const box = $('[data-eb-key]', root) || $('.ebkey', root);
  $('[data-eb-make]', root).addEventListener('click', async () => {
    key = await E.makeKey();
    $('[data-eb-print]', root).textContent = await E.keyPrint(key);
    $('[data-eb-made]', root).textContent = `AES-256-GCM, made ${clock()} Eastern, in this tab. The builder keeps the same key as a secret named PAYLOAD_KEY.`;
    box.dataset.state = 'ok';
    for (const b of $$('[data-eb-needkey]', root)) b.disabled = false;
    for (const b of $$('[data-eb-needseal]', root)) b.disabled = true;
    payload = null;
    $('[data-eb-info]', root).textContent = 'Seal the sample payload, or files of your own.';
    $('[data-eb-openres]', root).hidden = true;
    $('[data-eb-make]', root).lastChild.textContent = 'Make a new key';
    drawFiles();
  });
  $('[data-eb-copykey]', root).addEventListener('click', async () => {
    if (!key) return;
    try { await navigator.clipboard.writeText(await E.keyText(key)); toast('Secret value copied. Keep it only in the builder\'s PAYLOAD_KEY secret.'); } catch { toast('The browser did not allow copying.', { kind: 'warn' }); }
  });
  const sealFiles = async (list, label) => {
    const zip = X && X.zip ? X.zip(list) : new TextEncoder().encode(list.map((f) => f.data).join(''));
    const id = E.opaqueId();
    payload = { id, bytes: await E.seal(zip, key, id), plain: zip.length, count: list.length };
    $('[data-eb-info]', root).textContent = `${label}: ${list.length} ${list.length === 1 ? 'file' : 'files'}, ${E.size(zip.length)} zipped, sealed as payloads/${id}.enc (${E.size(payload.bytes.length)}). Opaque id ${id} is kept only here.`;
    for (const b of $$('[data-eb-needseal]', root)) b.disabled = false;
    scanned = false;
    drawFiles();
    drawScan();
    await openIt();
  };
  $('[data-eb-seal]', root).addEventListener('click', () => { if (key) sealFiles(E.SAMPLE_FILES, 'Sample payload'); });
  const pick = $('[data-eb-file]', root);
  $('[data-eb-sealown]', root).addEventListener('click', () => pick.click());
  pick.addEventListener('change', async () => {
    const chosen = [...pick.files].slice(0, 200);
    pick.value = '';
    if (!chosen.length || !key) return;
    if (chosen.reduce((n, f) => n + f.size, 0) > 100 * 1048576) { toast('Those files are over 100 MB, so they were not read.', { kind: 'warn' }); return; }
    const list = [];
    for (const f of chosen) list.push({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) });
    sealFiles(list, 'Your files');
  });
  const openIt = async () => {
    if (!payload) return;
    const bytes = payload.bytes.slice();
    if (changed) bytes[bytes.length - 20] ^= 1;
    const res = $('[data-eb-openres]', root);
    if (motion()) { say(res, 'Opening with PAYLOAD_KEY…', 'warn'); await new Promise((r) => setTimeout(r, 350)); }
    const out = await E.open(bytes, key, payload.id);
    say(res, out.ok ? `${out.message} The builder would unzip it and run its build.` : out.message, out.ok ? 'ok' : 'bad');
  };
  $('[data-eb-open]', root).addEventListener('click', openIt);
  const flip = $('[data-eb-flip]', root);
  flip.addEventListener('click', () => { changed = flip.getAttribute('aria-checked') !== 'true'; flip.setAttribute('aria-checked', String(changed)); openIt(); });
  $('[data-eb-save]', root).addEventListener('click', () => { if (payload) save(payload.bytes, `${payload.id}.enc`, 'application/octet-stream'); });

  // The public builder and its scan
  const files = () => E.publicFiles(payload, leak);
  const drawFiles = () => {
    const rows = files().filter((f) => show === 'all' || f.kind === show);
    $('[data-eb-files]', root).innerHTML = rows.map((f) => `<li data-item data-text="${esc(`${f.name} ${f.note}`)}" class="ebfile ${f.kind}"><span class="vdicon ${f.kind === 'sealed' ? 'acc' : ''}" aria-hidden="true">${icon(f.kind === 'sealed' ? 'lock' : 'file', 's')}</span><span class="w"><strong>${esc(f.name)}</strong><span class="cap">${esc(f.note)}</span></span><span class="chip ${f.kind === 'sealed' ? 'ok' : ''}">${icon(f.kind === 'sealed' ? 'lock' : 'globe', 's')}<span>${f.kind === 'sealed' ? 'Sealed' : 'Public'}</span></span></li>`).join('');
    document.dispatchEvent(new Event('bsg:lists'));
  };
  B.wireCombo($('[data-eb-show] .combo', root), (v) => { show = v; drawFiles(); });
  const names = $('[data-eb-names]', root);
  names.value = E.PRIVATE_NAMES.join('\n');
  const drawScan = () => {
    const res = $('[data-eb-res]', root);
    let state = 'idle';
    let head = 'Leak scan not run yet';
    let text = 'Checks every public file of the builder for anything that names the private side.';
    if (down) { state = 'bad'; head = 'Exact blocker: builder unavailable'; text = 'The run stops here and says so. It never falls back to building an unsealed installer.'; }
    else if (scanned) {
      const list = files();
      const hits = E.scan(list, names.value.split('\n')).filter((r) => r.found.length);
      if (hits.length) { state = 'bad'; head = `${hits.length} public ${hits.length === 1 ? 'file names' : 'files name'} the private side`; text = hits.map((h) => `${h.name}: ${h.found.join(', ')}`).join('; '); }
      else { state = 'ok'; head = 'No private name found'; text = `${list.length} public files checked for ${names.value.split('\n').filter((n) => n.trim().length >= 3).length} private names at ${clock()} Eastern.`; }
    }
    res.dataset.state = state;
    $('[data-eb-reshead]', root).textContent = head;
    $('[data-eb-restext]', root).textContent = text;
    res.querySelector('.vdicon').innerHTML = icon(state === 'bad' ? 'error' : state === 'ok' ? 'verified' : 'shield', 's');
  };
  $('[data-eb-scan]', root).addEventListener('click', () => { scanned = true; drawScan(); });
  const leakBtn = $('[data-eb-leak]', root);
  leakBtn.addEventListener('click', () => { leak = leakBtn.getAttribute('aria-checked') !== 'true'; leakBtn.setAttribute('aria-checked', String(leak)); drawFiles(); drawScan(); });
  names.addEventListener('input', () => { if (scanned) drawScan(); });

  // The builder's own files
  let which = 'wf';
  const fileText = () => (which === 'wf' ? E.WORKFLOW : E.SCRIPT);
  const fileName = () => (which === 'wf' ? 'build.yml' : 'payload.mjs');
  const drawCode = () => { $('[data-eb-code]', root).textContent = fileText(); };
  B.wireCombo($('[data-eb-pick] .combo', root), (v) => { which = v; drawCode(); });
  $('[data-eb-copyfile]', root).addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(fileText()); toast(`${fileName()} copied.`); } catch { toast('The browser did not allow copying.', { kind: 'warn' }); }
  });
  $('[data-eb-savefile]', root).addEventListener('click', () => save(fileText(), fileName(), which === 'wf' ? 'text/yaml' : 'text/javascript'));

  drawRoute();
  drawFiles();
  drawScan();
  drawCode();
})();
