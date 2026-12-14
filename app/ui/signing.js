// Signing only where it is required. A release output is signed only when its format refuses it
// unsigned, and then with a key the project made itself: never a paid certificate, a signing service
// or a timestamp service. This page lists each release output and whether it needs a signature, makes
// a project key in this window (its private half cannot be read out and is gone when the window
// closes), signs a real CRX3 package with it and checks it as a browser would, can check a CRX file
// from disk, and scans a folder for private key material with the website's rules.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const S = window.BSG_SIGN;
  const api = window.bsg && window.bsg.sign;
  const root = document.getElementById('ws-signing');
  if (!root || !S) return;
  root.classList.add('g-sg');
  const el = (tag, attrs, ...kids) => Kit.el(tag, attrs, ...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false));
  const put = (node, ...kids) => { node.replaceChildren(...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false)); return node; };
  const call = async (p) => { const r = await p; if (!r.ok) throw new Error(r.error); return r.v; };
  const motion = () => document.body.classList.contains('bsg-anim');

  const STORES = [
    { value: 'window', label: 'This window only', note: 'The private key cannot be read out of this window and is gone when it closes. This is where the app keeps it.' },
    ...S.STORES.filter((s) => s.value !== 'tab').map((s) => ({ ...s, note: s.note.replace('The website cannot', 'This app does not') })),
  ];
  const st = { kind: 'all', store: 'window', keys: null, spki: null, fp: '', made: '', making: false, crx: null, crxName: '', tiles: null, verdict: null, tampered: -1, scan: null, leak: false, scanning: false };

  // ================= A small real ZIP for the sample package =================
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(files) {
    const enc = new TextEncoder();
    const parts = []; const dir = []; let off = 0;
    for (const f of files) {
      const name = enc.encode(f.name); const data = enc.encode(f.text); const crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      parts.push(new Uint8Array(h.buffer), name, data); dir.push(new Uint8Array(c.buffer), name);
      off += 30 + name.length + data.length;
    }
    const size = dir.reduce((a, p) => a + p.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
    const all = [...parts, ...dir, new Uint8Array(e.buffer)];
    const out = new Uint8Array(all.reduce((a, p) => a + p.length, 0)); let o = 0;
    for (const p of all) { out.set(p, o); o += p.length; }
    return out;
  }
  const SAMPLE_ZIP = () => zip([
    { name: 'manifest.json', text: '{\n  "manifest_version": 3,\n  "name": "Bambu Studio Glass helper (example)",\n  "version": "0.1.0"\n}\n' },
    { name: 'README.txt', text: 'An example package, signed with this project\'s own key to show the check.\n' },
  ]);

  // ================= Header =================
  const head = el('header', { class: 'g-glass g-sg-head', dataset: { g: 'card' } },
    el('span', { class: 'g-sg-tile' }, Kit.icon('key', 24)),
    el('div', { class: 'g-sg-titles' },
      el('h2', {}, 'Signing only where it is required'),
      el('p', { class: 'g-cap', text: 'Outputs are signed only when their format or runtime refuses them unsigned, and then with a key this project made itself.' })),
    el('span', { class: 'g-sg-chip is-acc' }, Kit.icon('shield', 14), 'Required-format self-signing'));

  // ================= Outputs =================
  const outFind = Kit.search({ label: 'outputs', placeholder: 'Search outputs', onChange: () => drawOutputs() });
  const kindSeg = el('div', { class: 'g-seg', role: 'group', 'aria-label': 'Which outputs' });
  const outList = el('div', { class: 'g-sg-outs' });
  const outCount = el('span', { class: 'g-cap' });
  const outCard = el('section', { class: 'g-glass g-sg-card', dataset: { g: 'card' } },
    el('div', { class: 'g-sg-cardhead' }, el('h3', { text: 'Signing status for each release output' }), outCount, el('span', { class: 'g-spacer' }), kindSeg),
    outFind.el, outList);

  // ================= Verify a CRX3 package =================
  const tileRow = el('ol', { class: 'g-sg-tiles' });
  const verdict = el('div', { class: 'g-sg-verdict', role: 'status', 'aria-live': 'polite' });
  const verifyLabel = 'Verify signature';
  const verifyBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => verify(false) }, Kit.icon('check', 18), el('span', { text: verifyLabel }));
  const tamperLabel = 'Simulate a changed byte';
  const tamperBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => verify(true) }, Kit.icon('warn', 16), el('span', { text: tamperLabel }));
  const openLabel = 'Check a CRX file';
  const openBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => openCrx() }, Kit.icon('folder', 16), el('span', { text: openLabel }));
  const pkgLine = el('p', { class: 'g-cap g-sg-pkg' });
  const verifyCard = el('section', { class: 'g-glass g-sg-card', dataset: { g: 'card' } },
    el('div', { class: 'g-sg-cardhead' }, el('h3', { text: 'Verify a CRX3 package before release' }), el('span', { class: 'g-sg-chip is-warn' }, 'Example only: applies if an extension package is added')),
    pkgLine, tileRow, verdict,
    el('div', { class: 'g-sg-actions' }, verifyBtn, tamperBtn, openBtn),
    el('p', { class: 'g-sg-statement' }, Kit.icon('info', 14), el('span', { text: `Every release states it: ${S.STATEMENT.charAt(0).toLowerCase()}${S.STATEMENT.slice(1)}` })));

  // ================= Project key =================
  const fpText = el('code', { class: 'g-sg-fp' });
  const keyMeta = el('p', { class: 'g-cap g-sg-keymeta' });
  const storeSel = el('select', { 'aria-label': 'Where the key is kept' }, STORES.map((s) => el('option', { value: s.value, text: s.label })));
  storeSel.addEventListener('change', () => { st.store = storeSel.value; drawKey(); });
  const storeNote = el('p', { class: 'g-cap g-sg-note' });
  const copyBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => copyFp() }, Kit.icon('copy', 16), el('span', { text: 'Copy fingerprint' }));
  const saveBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => savePub() }, Kit.icon('download', 16), el('span', { text: 'Save public key' }));
  const newBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => makeKey() }, Kit.icon('refresh', 16), el('span', { text: 'Make a new key' }));
  const keyCard = el('section', { class: 'g-glass g-sg-card', dataset: { g: 'card' } },
    el('div', { class: 'g-sg-cardhead' }, el('h3', { text: 'Project key' }), el('span', { class: 'g-sg-chip is-ok' }, Kit.icon('check', 12), 'Self-signed, owned by this project')),
    keyMeta,
    el('div', { class: 'g-sg-fpbox' }, el('span', { class: 'g-cap', text: 'Public key fingerprint, SHA-256' }), fpText),
    el('label', { class: 'g-sg-field' }, el('span', { class: 'g-cap', text: 'Where the key is kept' }), storeSel), storeNote,
    el('div', { class: 'g-sg-never' }, el('span', { class: 'g-cap', text: 'Never used for signing' }), el('div', { class: 'g-sg-nevers' }, S.NEVER.map((n) => el('span', { class: 'g-sg-chip is-no' }, Kit.icon('x', 12), n)))),
    el('div', { class: 'g-sg-actions' }, copyBtn, saveBtn, newBtn));

  // ================= Key material scan =================
  const scanFind = Kit.search({ label: 'scanned places', placeholder: 'Search scanned places', onChange: () => drawScan() });
  const scanChip = el('span', { class: 'g-sg-chip' });
  const scanWhere = el('p', { class: 'g-cap g-sg-note' });
  const placeList = el('div', { class: 'g-sg-places' });
  const foundList = el('div', { class: 'g-sg-found' });
  const leakSw = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Simulate a missed key' });
  leakSw.addEventListener('change', () => { st.leak = leakSw.checked; drawScan(); });
  const scanBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => scan(true) }, Kit.icon('folder', 16), el('span', { text: 'Scan a folder' }));
  const scanCard = el('section', { class: 'g-glass g-sg-card', dataset: { g: 'card' } },
    el('div', { class: 'g-sg-cardhead' }, el('h3', { text: 'Key material scan' }), el('span', { class: 'g-spacer' }), scanChip),
    scanWhere, scanFind.el, placeList, foundList,
    el('label', { class: 'g-sg-swrow' }, el('span', { class: 'g-switch' }, leakSw, el('span')), el('span', { class: 'g-sg-btext' }, el('span', { text: 'Simulate a missed key' }), el('span', { class: 'g-cap', text: 'Adds a sample key file to the results, to show what a finding stops' }))),
    scanBtn);

  root.append(head, el('div', { class: 'g-sg-cols' },
    el('div', { class: 'g-sg-main' }, outCard, verifyCard),
    el('aside', { class: 'g-sg-side' }, keyCard, scanCard)));

  // ================= Drawing =================
  function drawOutputs() {
    const m = outFind.matcher();
    const rows = S.OUTPUTS.filter((o) => (st.kind === 'all' || (st.kind === 'signed') === o.need) && m.test(`${o.name} ${o.kind} ${o.why}`));
    put(kindSeg, [['all', 'All'], ['signed', 'Signed'], ['unsigned', 'Unsigned']].map(([v, t]) => el('button', { type: 'button', 'aria-pressed': String(st.kind === v), onclick: () => { st.kind = v; drawOutputs(); } }, st.kind === v ? Kit.icon('check', 14) : null, t)));
    outCount.textContent = `${S.OUTPUTS.filter((o) => o.need).length} of ${S.OUTPUTS.length} need a signature, none of them in this release yet`;
    put(outList, rows.length ? rows.map((o, i) => el('div', { class: `g-sg-out ${o.need ? 'is-need' : ''} ${o.here ? '' : 'is-example'}`, style: { animationDelay: `${i * 50}ms` } },
      el('span', { class: 'g-sg-oic' }, Kit.icon(o.need ? 'key' : 'file', 16)),
      el('span', { class: 'g-sg-btext' }, el('strong', { text: o.name }), el('span', { class: 'g-cap', text: `${o.kind}. ${o.why}` }),
        el('span', { class: `g-sg-chip ${o.need ? 'is-ok' : ''}` }, Kit.icon(o.need ? 'key' : 'check', 12), o.need ? 'Self-signed, example' : 'Unsigned by design'))))
      : el('p', { class: 'g-cap', text: 'No output matches this search and filter.' }));
  }
  function drawKey() {
    storeSel.value = st.store;
    storeNote.textContent = (STORES.find((s) => s.value === st.store) || STORES[0]).note;
    fpText.textContent = st.making ? 'Making the key...' : st.fp || 'No key yet';
    fpText.classList.toggle('is-making', st.making);
    keyMeta.textContent = st.keys ? `RSA 4096, made ${st.made} in this window. Only its public half can leave it.` : 'RSA 4096. Made in this window when the page opens.';
    copyBtn.disabled = !st.fp; saveBtn.disabled = !st.spki || !api; newBtn.disabled = st.making;
  }
  const STAGES = ['Read header', 'Format check', 'Hash signed data', 'Check signature', 'Match id'];
  function stageOf(msg) {
    if (/not a CRX|version/i.test(msg)) return 1;
    if (/header|field|ends early/i.test(msg) && !/signature|id/i.test(msg)) return 0;
    if (/signed data/i.test(msg)) return 2;
    if (/extension id/i.test(msg)) return 4;
    return 3;
  }
  function drawVerify() {
    const v = st.verdict;
    const failAt = v && !v.ok ? stageOf(v.message) : -1;
    const details = [
      st.crx ? `CRX3 file, ${(st.crx.length / 1024).toFixed(1)} KiB` : 'No package yet',
      'Starts with Cr24, version 3', 'SHA-256 over the signed header and archive', 'RSA signature against the key in the header', 'Extension id from the same public key'];
    put(tileRow, STAGES.map((label, i) => {
      const s = !v ? 'wait' : failAt < 0 || i < failAt ? 'ok' : i === failAt ? 'bad' : 'skip';
      const detail = s === 'bad' ? (st.tampered >= 0 && i === 3 ? `Does not match: 1 byte changed at offset 0x${st.tampered.toString(16).toUpperCase()}` : v.message) : s === 'skip' ? 'Not run' : details[i];
      return el('li', { class: `g-sg-t is-${s}`, style: { animationDelay: `${0.15 + i * 0.12}s` } },
        el('span', { class: 'g-sg-tic' }, s === 'ok' ? Kit.icon('check', 14) : s === 'bad' ? Kit.icon('x', 14) : el('span', { text: String(i + 1) })),
        el('span', { class: 'g-sg-btext' }, el('strong', { text: label }), el('span', { class: 'g-cap', text: detail })));
    }));
    pkgLine.textContent = st.crxName ? `Package: ${st.crxName}` : 'Package: an example extension signed with the project key in this window.';
    verdict.className = `g-sg-verdict ${!v ? '' : v.ok ? 'is-ok' : 'is-bad'}`;
    put(verdict, !v ? el('span', { class: 'g-cap', text: 'Press Verify signature to check the package the way a browser does.' }) : [
      el('span', { class: 'g-sg-vic' }, Kit.icon(v.ok ? 'shield' : 'warn', 20)),
      el('span', { class: 'g-sg-btext' },
        el('strong', { text: v.ok ? 'Signature verified mathematically' : 'Signature check failed: release stops here' }),
        el('span', { class: 'g-cap', text: v.ok ? `Header, hash, signature and extension id ${v.id} all match.` : 'The package changed after signing, or was never signed. Nothing is published until it is rebuilt and signed again.' }))]);
    if (v && motion()) { verdict.classList.remove('g-sg-pop'); void verdict.offsetWidth; verdict.classList.add('g-sg-pop'); }
    verifyBtn.disabled = st.making || (!st.keys && !st.crxName);
    tamperBtn.disabled = st.making || !st.keys;
    openBtn.disabled = !api;
  }
  function drawScan() {
    const sc = st.scan;
    const m = scanFind.matcher();
    const places = sc ? sc.places : [];
    const findings = [...(sc ? sc.findings : []), ...(st.leak ? S.scanText(S.LEAK_SAMPLE.name, S.LEAK_SAMPLE.text).found.map((f) => ({ name: S.LEAK_SAMPLE.name, line: f.line, what: f.what, sim: true })) : [])];
    const n = findings.length;
    scanWhere.textContent = st.scanning ? 'Scanning...' : sc ? `${sc.files} files in ${sc.dir}${sc.capped ? ', stopped at the file limit' : ''}${sc.skipped ? `, ${sc.skipped} too large to read` : ''}.` : 'Pick a folder to scan, such as this project\'s folder. Nothing leaves this computer.';
    scanChip.className = `g-sg-chip ${!sc && !st.leak ? '' : n ? 'is-bad' : 'is-ok'}`;
    put(scanChip, Kit.icon(n ? 'warn' : 'check', 12), !sc && !st.leak ? 'Not scanned yet' : n ? `${n} finding${n === 1 ? '' : 's'}: release stops` : 'No key material found');
    const shown = places.filter((p) => m.test(p.place));
    if (st.leak && m.test('scripts') && !shown.some((p) => p.place === 'scripts')) shown.push({ place: 'scripts', files: 1, found: 0, sim: true });
    put(placeList, shown.length ? shown.map((p, i) => {
      const f = p.found + (st.leak && p.place === 'scripts' ? 1 : 0);
      return el('div', { class: `g-sg-place ${f ? 'is-bad' : ''}`, style: { animationDelay: `${i * 40}ms` } },
        el('span', { class: 'g-sg-pic' }, Kit.icon(f ? 'warn' : 'check', 14)),
        el('strong', { text: p.place }), el('span', { class: 'g-spacer' }),
        el('span', { class: 'g-cap', text: `${p.files} file${p.files === 1 ? '' : 's'}, ${f} finding${f === 1 ? '' : 's'}${p.sim ? ', simulated' : ''}` }));
    }) : el('p', { class: 'g-cap', text: sc || st.leak ? 'No scanned place matches this search.' : 'No folder scanned yet.' }));
    put(foundList, findings.slice(0, 8).map((f) => el('div', { class: 'g-sg-hit' }, Kit.icon('warn', 14), el('span', { class: 'g-sg-btext' }, el('strong', { text: `${f.name}${f.line ? `, line ${f.line}` : ''}` }), el('span', { class: 'g-cap', text: `${f.what}${f.sim ? ' (simulated, not a real key)' : ''}` })))));
    leakSw.checked = st.leak; scanBtn.disabled = st.scanning || !api;
  }

  // ================= Actions =================
  let making = null;
  function makeKey() {
    if (!making) making = makeKeyNow().finally(() => { making = null; });
    return making;
  }
  async function makeKeyNow() {
    st.making = true; st.verdict = null; st.crx = null; st.crxName = ''; drawKey(); drawVerify();
    try {
      const keys = await S.makeKey(4096);
      st.keys = keys;
      st.spki = await S.spkiOf(keys.publicKey);
      st.fp = await S.fingerprint(st.spki);
      st.made = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
      st.crx = (await S.makeCrx(SAMPLE_ZIP(), keys)).bytes;
    } catch (e) { Kit.toast(`The key could not be made: ${e.message}`, { error: true }); }
    st.making = false; drawKey(); drawVerify();
  }
  async function verify(tamper) {
    if (!st.crx) return;
    let bytes = st.crx;
    st.tampered = -1;
    if (tamper) {
      bytes = st.crx.slice();
      st.tampered = Math.max(12, bytes.length - 40);
      bytes[st.tampered] ^= 0x01;
    }
    st.verdict = await S.verifyCrx(bytes);
    drawVerify();
  }
  async function openCrx() {
    if (!api) return;
    try {
      const r = await call(api.openCrx());
      if (!r) return;
      st.crx = new Uint8Array(r.bytes); st.crxName = r.name; st.tampered = -1;
      st.verdict = await S.verifyCrx(st.crx);
      drawVerify();
    } catch (e) { Kit.toast(e.message, { error: true }); }
  }
  async function copyFp() {
    if (!st.fp) return;
    try { await navigator.clipboard.writeText(st.fp); Kit.toast('Fingerprint copied. It names the public key only.'); } catch { Kit.toast('The fingerprint could not be copied.', { error: true }); }
  }
  async function savePub() {
    if (!st.spki || !api) return;
    try { const r = await call(api.savePublicKey(S.pem(st.spki))); if (r.saved) Kit.toast(`${r.name} is saved. It holds the public key only.`); } catch (e) { Kit.toast(e.message, { error: true }); }
  }
  async function scan(pick) {
    if (!api || st.scanning) return;
    st.scanning = true; drawScan();
    try { const r = await call(api.scan(!!pick)); if (r) st.scan = r; } catch (e) { Kit.toast(e.message, { error: true }); }
    st.scanning = false; drawScan();
  }
  async function load() {
    drawOutputs(); drawScan();
    if (!st.keys || st.making) await makeKey();
  }

  Kit.enhance(keyCard);
  ui.signing = { load, verify, scan, makeKey, set: (o) => { Object.assign(st, o); drawOutputs(); drawKey(); drawVerify(); drawScan(); }, state: () => ({ ...st, keys: !!st.keys, crx: st.crx ? st.crx.length : 0 }) };
  ui.onShow && ui.onShow('signing', () => load());
  ui.addCommand && ui.addCommand({ label: 'Signing only where it is required', icon: 'key', run: () => ui.showWorkspace('signing') });
  drawOutputs(); drawKey(); drawVerify(); drawScan();
})();
