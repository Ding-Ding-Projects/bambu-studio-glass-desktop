// Sealed builds on a public builder. If a product's repository is private, it can still build on a
// public builder: the source is sealed with AES-256-GCM on the owner's side under an opaque id, the
// builder holds only generic files and sealed payloads, opens one with a key kept as its secret, and
// returns a sealed release to the private repository. This page seals a real payload with a key made
// in the window, opens it with the builder's own rules, scans the builder's public files for private
// names, shows what a visitor sees, and can write the builder's files into a folder. It never sends
// anything, and when the builder is unavailable it stops: there is no unsealed fallback.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const E = window.BSG_ENCB;
  const api = window.bsg && window.bsg.seal;
  const root = document.getElementById('ws-sealed');
  if (!root || !E) return;
  root.classList.add('g-eb');
  const el = (tag, attrs, ...kids) => Kit.el(tag, attrs, ...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false));
  const put = (node, ...kids) => { node.replaceChildren(...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false)); return node; };
  const call = async (p) => { const r = await p; if (!r.ok) throw new Error(r.error); return r.v; };
  const motion = () => document.body.classList.contains('bsg-anim');

  const st = { view: 'owner', key: null, print: '', id: '', payload: null, source: '', opened: null, down: false, leak: false, scan: null, busy: false };

  // A small real ZIP of the sample source, so the sealed payload is what a build would open.
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(files) {
    const te = new TextEncoder(); const parts = []; const dir = []; let off = 0;
    for (const f of files) {
      const name = te.encode(f.name); const data = te.encode(f.data); const crc = crc32(data);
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

  // ================= Header =================
  const viewSeg = el('div', { class: 'g-seg', role: 'group', 'aria-label': 'Whose view' });
  const head = el('header', { class: 'g-glass g-eb-head', dataset: { g: 'card' } },
    el('span', { class: 'g-eb-tile' }, Kit.icon('lock', 24)),
    el('div', { class: 'g-eb-titles' },
      el('h2', {}, 'Sealed builds on a public builder'),
      el('p', { class: 'g-cap', text: 'If this product\'s repository is private, it builds this way: sealed before upload, built on a generic public builder, released back to the private repository.' })),
    viewSeg);

  // ================= Owner side =================
  const facts = el('div', { class: 'g-eb-facts' });
  const keyLine = el('p', { class: 'g-cap g-eb-keyline' });
  const sealLabel = 'Seal a payload';
  const sealBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => seal(false) }, Kit.icon('lock', 18), el('span', { text: sealLabel }));
  const pickLabel = 'Seal a file of mine';
  const pickBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => seal(true) }, Kit.icon('folder', 16), el('span', { text: pickLabel }));
  const payLine = el('div', { class: 'g-eb-pay' });
  const openLabel = 'Open it as the builder would';
  const openBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => openIt(false) }, Kit.icon('key', 16), el('span', { text: openLabel }));
  const wrongLabel = 'Try a wrong key';
  const wrongBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => openIt(true) }, Kit.icon('warn', 16), el('span', { text: wrongLabel }));
  const saveLabel = 'Save sealed payload';
  const saveBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => savePayload() }, Kit.icon('download', 16), el('span', { text: saveLabel }));
  const openResult = el('p', { class: 'g-eb-open', 'aria-live': 'polite' });
  const route = el('ol', { class: 'g-eb-route' });
  const landTag = el('div', { class: 'g-eb-land' });
  const downLabel = 'Simulate builder unavailable';
  const downBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => { st.down = !st.down; drawAll(); shakeRoute(); } }, Kit.icon('warn', 16), el('span', { class: 'g-eb-downtext', text: downLabel }));
  const ownerCard = el('section', { class: 'g-glass g-eb-card', dataset: { g: 'card' } },
    el('div', { class: 'g-eb-cardhead' }, el('h3', { text: 'Private repository' }), el('span', { class: 'g-eb-chip is-acc' }, Kit.icon('eye', 12), 'Owner view')),
    facts, keyLine,
    el('div', { class: 'g-eb-actions' }, sealBtn, pickBtn), payLine,
    el('div', { class: 'g-eb-actions' }, openBtn, wrongBtn, saveBtn), openResult);
  const routeCard = el('section', { class: 'g-glass g-eb-card', dataset: { g: 'card' } },
    el('div', { class: 'g-eb-cardhead' }, el('h3', { text: 'Where the release lands' }), el('span', { class: 'g-spacer' }), downBtn),
    route, landTag);
  const hiddenCard = el('section', { class: 'g-glass g-eb-card g-eb-hidden', dataset: { g: 'card' } },
    el('span', { class: 'g-eb-ghost' }, Kit.icon('eye', 28)),
    el('div', { class: 'g-eb-btext' }, el('h3', { text: 'Not visible to the public' }),
      el('p', { class: 'g-cap', text: 'A visitor sees no trace of the private repository: not its name, products, build details or release target. Only the public builder, shown here as anyone sees it.' })));

  // ================= Public builder =================
  const find = Kit.search({ label: 'public files', placeholder: 'Search public files', onChange: () => drawFiles() });
  const fileList = el('div', { class: 'g-eb-files' });
  const leakSw = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Simulate a leaky README' });
  leakSw.addEventListener('change', () => { st.leak = leakSw.checked; st.scan = null; drawFiles(); drawScan(); });
  const scanLabel = 'Scan public files for private names';
  const scanBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => runScan() }, Kit.icon('search', 18), el('span', { text: scanLabel }));
  const scanResult = el('div', { class: 'g-eb-result', role: 'status', 'aria-live': 'polite' });
  const writeLabel = 'Write the builder files';
  const writeBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => writeBuilder() }, Kit.icon('folder', 16), el('span', { text: writeLabel }));
  const pubCard = el('section', { class: 'g-glass g-eb-card g-eb-pub', dataset: { g: 'card' } },
    el('div', { class: 'g-eb-cardhead' }, el('span', { class: 'g-eb-ptile' }, Kit.icon('globe', 18)), el('div', { class: 'g-eb-btext' }, el('h3', { text: E.BUILDER }), el('span', { class: 'g-cap', text: 'Public builder, seen the same by anyone' }))),
    find.el, scanResult, el('div', { class: 'g-eb-actions' }, scanBtn, writeBtn), fileList,
    el('label', { class: 'g-eb-swrow' }, el('span', { class: 'g-switch' }, leakSw, el('span')), el('span', { class: 'g-eb-btext' }, el('span', { text: 'Simulate a leaky README' }), el('span', { class: 'g-cap', text: 'Adds a line that names the private side, to show what the scan stops' }))));

  root.append(head, el('div', { class: 'g-eb-cols' },
    el('div', { class: 'g-eb-main' }, ownerCard, routeCard, hiddenCard),
    el('aside', { class: 'g-eb-side' }, pubCard)));

  // ================= Drawing =================
  const files = () => E.publicFiles(st.payload ? { id: st.id, bytes: st.payload } : null, st.leak);
  function drawView() {
    put(viewSeg, [['owner', 'Owner view'], ['visitor', 'Public visitor']].map(([v, t]) => el('button', { type: 'button', 'aria-pressed': String(st.view === v), onclick: () => { st.view = v; drawAll(); } }, st.view === v ? Kit.icon('check', 14) : null, t)));
    ownerCard.hidden = st.view !== 'owner'; routeCard.hidden = st.view !== 'owner'; hiddenCard.hidden = st.view === 'owner';
    root.classList.toggle('is-visitor', st.view === 'visitor');
  }
  function drawOwner() {
    put(facts, E.PRIVATE_FACTS.map((f, i) => el('div', { class: 'g-eb-fact', style: { animationDelay: `${0.2 + i * 0.06}s` } },
      el('span', { class: 'g-eb-fic' }, Kit.icon('check', 14)),
      el('span', { class: 'g-eb-btext' }, el('strong', { text: i === 2 && st.id ? `Opaque id ${st.id}` : f.title }), el('span', { class: 'g-cap', text: f.cap })))));
    keyLine.textContent = st.key ? `Payload key made in this window, AES-256, print ${st.print}. The builder would keep it as its PAYLOAD_KEY secret.` : 'A payload key is made in this window when you seal.';
    put(payLine, st.payload ? [el('span', { class: 'g-eb-pic' }, Kit.icon('lock', 16)),
      el('span', { class: 'g-eb-btext' }, el('strong', { text: `payloads/${st.id}.enc` }), el('span', { class: 'g-cap', text: `${E.size(st.payload.length)} sealed from ${st.source}. No names inside.` }))]
      : el('span', { class: 'g-cap', text: 'Nothing sealed yet.' }));
    payLine.classList.toggle('is-on', !!st.payload);
    openBtn.disabled = wrongBtn.disabled = !st.payload; saveBtn.disabled = !st.payload || !api; pickBtn.disabled = !api || st.busy; sealBtn.disabled = st.busy;
    openResult.className = `g-eb-open ${!st.opened ? '' : st.opened.ok ? 'is-ok' : 'is-bad'}`;
    put(openResult, st.opened ? [Kit.icon(st.opened.ok ? 'check' : 'warn', 14), el('span', { text: st.opened.message })] : null);
  }
  function drawRoute() {
    put(route, E.route(st.down).map((s, i) => el('li', { class: `g-eb-step is-${s.state}`, style: { animationDelay: `${i * 0.1}s` } },
      el('span', { class: 'g-eb-sic' }, s.state === 'ok' ? Kit.icon('check', 14) : Kit.icon('x', 14)), el('span', { text: s.text }))));
    put(landTag, el('span', { class: 'g-eb-tag', text: E.TAG }),
      el('span', { class: 'g-eb-btext' },
        el('strong', { text: st.down ? 'Not built: the builder is unavailable' : 'Would land here after a manual dispatch' }),
        el('span', { class: 'g-cap', text: st.down ? 'The run stops here and says so. It never falls back to building an unsealed installer.' : 'Releases of the private repository only. Nothing has been published: this tag is sample data.' })));
    landTag.classList.toggle('is-bad', st.down);
    downBtn.querySelector('.g-eb-downtext').textContent = st.down ? 'Bring the builder back' : downLabel;
  }
  function shakeRoute() { if (motion()) { route.classList.remove('g-eb-shake'); void route.offsetWidth; route.classList.add('g-eb-shake'); } }
  function drawFiles() {
    const m = find.matcher();
    const found = st.scan ? new Map(st.scan.map((r) => [r.name, r.found])) : new Map();
    const rows = files().filter((f) => m.test(`${f.name} ${f.note}`));
    put(fileList, rows.length ? rows.map((f, i) => {
      const hit = (found.get(f.name) || []).length;
      return el('div', { class: `g-eb-file is-${f.kind} ${hit ? 'is-bad' : ''}`, style: { animationDelay: `${0.2 + i * 0.05}s` } },
        el('span', { class: 'g-eb-fic2' }, Kit.icon(f.kind === 'sealed' ? 'lock' : 'file', 15)),
        el('span', { class: 'g-eb-btext' }, el('strong', { text: f.name }), el('span', { class: 'g-cap', text: hit ? `Names the private side: ${found.get(f.name).join(', ')}` : f.note })),
        el('span', { class: `g-eb-chip ${f.kind === 'sealed' ? 'is-acc' : ''}` }, f.kind === 'sealed' ? 'Sealed' : 'Public'));
    }) : el('p', { class: 'g-cap', text: 'No public file matches this search.' }));
    writeBtn.disabled = !api;
  }
  function drawScan() {
    const n = st.scan ? st.scan.filter((r) => r.found.length).length : 0;
    const state = st.down ? 'bad' : !st.scan ? 'idle' : n ? 'bad' : 'ok';
    scanResult.className = `g-eb-result is-${state}`;
    put(scanResult, el('span', { class: 'g-eb-ric' }, Kit.icon(state === 'ok' ? 'shield' : state === 'bad' ? 'warn' : 'search', 18)),
      el('span', { class: 'g-eb-btext' },
        el('strong', { text: st.down ? 'Exact blocker: builder unavailable' : !st.scan ? 'Leak scan not run yet' : n ? `${n} public ${n === 1 ? 'file names' : 'files name'} the private side: nothing is pushed` : 'No private identifier found' }),
        el('span', { class: 'g-cap', text: st.down ? 'No unsealed installer was made as a fallback.' : !st.scan ? 'Checks every public file of the builder for anything that names the private side.' : `${st.scan.length} public files checked for the repository name, product names, build details and release target.` })));
    scanBtn.disabled = st.down;
    if (st.scan && motion()) { scanResult.classList.remove('g-eb-pop'); void scanResult.offsetWidth; scanResult.classList.add('g-eb-pop'); }
  }

  // ================= Actions =================
  async function seal(pick) {
    if (st.busy) return;
    let bytes; let source;
    if (pick) {
      if (!api) return;
      try { const r = await call(api.pick()); if (!r) return; bytes = new Uint8Array(r.bytes); source = r.name; } catch (e) { Kit.toast(e.message, { error: true }); return; }
    } else { bytes = zip(E.SAMPLE_FILES); source = 'the sample source zip'; }
    st.busy = true; drawOwner();
    try {
      if (!st.key) { st.key = await E.makeKey(); st.print = await E.keyPrint(st.key); }
      st.id = E.opaqueId();
      st.payload = await E.seal(bytes, st.key, st.id);
      st.source = source; st.opened = null; st.scan = null;
    } catch (e) { Kit.toast(`It could not be sealed: ${e.message}`, { error: true }); }
    st.busy = false; drawAll();
  }
  async function openIt(wrong) {
    if (!st.payload) return;
    const key = wrong ? await E.makeKey() : st.key;
    st.opened = await E.open(st.payload, key, st.id);
    drawOwner();
    if (!st.opened.ok && motion()) { openResult.classList.remove('g-eb-shake'); void openResult.offsetWidth; openResult.classList.add('g-eb-shake'); }
  }
  function runScan() {
    if (st.down) return;
    st.scan = E.scan(files(), E.PRIVATE_NAMES);
    drawFiles(); drawScan();
  }
  async function savePayload() {
    if (!st.payload || !api) return;
    try { const r = await call(api.save(st.payload, st.id)); if (r.saved) Kit.toast(`${r.name} is saved. It is sealed and names nothing.`); } catch (e) { Kit.toast(e.message, { error: true }); }
  }
  async function writeBuilder() {
    if (!api) return;
    const scanned = E.scan(files(), E.PRIVATE_NAMES);
    if (scanned.some((r) => r.found.length)) { st.scan = scanned; drawFiles(); drawScan(); Kit.toast('A public file names the private side, so nothing was written.', { error: true }); return; }
    try {
      const list = files().filter((f) => !f.bytes || f.bytes.length).map((f) => (f.bytes ? { name: f.name, bytes: f.bytes } : { name: f.name, text: f.text }));
      const r = await call(api.builder(E.BUILDER, list));
      if (r) Kit.toast(`${r.files} builder files written to ${r.folder}. Nothing was pushed anywhere.`);
    } catch (e) { Kit.toast(e.message, { error: true }); }
  }
  function drawAll() { drawView(); drawOwner(); drawRoute(); drawFiles(); drawScan(); }

  ui.sealed = { load: () => drawAll(), seal, open: openIt, scan: runScan, set: (o) => { Object.assign(st, o); if (o.leak !== undefined || o.down !== undefined) st.scan = o.scan || null; leakSw.checked = st.leak; drawAll(); }, state: () => ({ ...st, key: !!st.key, payload: st.payload ? st.payload.length : 0 }) };
  ui.onShow && ui.onShow('sealed', () => drawAll());
  ui.addCommand && ui.addCommand({ label: 'Sealed builds on a public builder', icon: 'lock', run: () => ui.showWorkspace('sealed') });
  drawAll();
})();
