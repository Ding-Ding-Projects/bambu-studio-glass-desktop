// Tidbyt status frames. Frames for a 64 by 32 pixel display would come from the Status Hub, a separate
// app, and they are suspended until the owner reinstates them. This page previews the dormant design:
// it draws the event and idle frames with the website's display core, plays them as the display
// would, encodes them as a looping lossless WebP or a GIF, reads each back and checks it against the
// display's limits, and can save the file. It lists the displays the Hub registered, if any. A send
// is only ever tried as a simulation, and it says plainly that nothing was sent.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const D = window.BSG_DISPLAY;
  const hub = window.bsg && window.bsg.hub;
  const root = document.getElementById('ws-tidbyt');
  if (!root || !D) return;
  root.classList.add('g-tb');
  const el = (tag, attrs, ...kids) => Kit.el(tag, attrs, ...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false));
  const put = (node, ...kids) => { node.replaceChildren(...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false)); return node; };
  const call = async (p) => { const r = await p; if (!r.ok) throw new Error(r.error); return r.v; };
  const motion = () => document.body.classList.contains('bsg-anim');
  const SCALE = 10;

  const st = { ev: 'push', idle: false, batch: false, pct: 62, format: 'webp', reach: true, sent: '', displays: null, frames: [], file: null, back: null, gate: [] };

  // The app's own news as an event: a printer that is printing, or the job that is running.
  function appEvent() {
    const p = (ui.printers && ui.printers()) || { list: [] };
    const busy = (p.list || []).find((x) => x.status && /print/i.test(x.status.state || ''));
    if (busy) return { id: 'app', label: 'This app right now', text: `PRINT  ${busy.name}`, led: D.C.warn, pct: busy.status.percent };
    const q = ((ui.jobs && ui.jobs.queues && ui.jobs.queues()) || []).find((x) => x.running || x.failed);
    if (q && q.failed) return { id: 'app', label: 'This app right now', text: `PAUSED  ${q.failed.label}`, led: D.C.bad };
    if (q && q.running) return { id: 'app', label: 'This app right now', text: `WORKING  ${q.running.label}`, led: D.C.warn };
    return { id: 'app', label: 'This app right now', text: 'NOTHING RUNNING', led: D.C.ok, pct: 100 };
  }
  const events = () => [...D.EVENTS, appEvent()];
  const event = () => events().find((e) => e.id === st.ev) || D.EVENTS[1];

  // ================= Header: suspended =================
  const head = el('header', { class: 'g-glass g-tb-head', dataset: { g: 'card' } },
    el('span', { class: 'g-tb-tile' }, Kit.icon('grid', 24)),
    el('div', { class: 'g-tb-titles' },
      el('h2', {}, 'Tidbyt status frames'),
      el('p', { class: 'g-cap', text: 'Frames would come from the Status Hub app, never from Bambu Studio Glass; this page previews the dormant design.' })),
    el('div', { class: 'g-tb-banner', role: 'status' },
      el('span', { class: 'g-tb-pause' }, Kit.icon('pause', 18)),
      el('span', { class: 'g-tb-btext' },
        el('strong', { text: `Suspended since ${D.SUSPENDED}, until the owner reinstates it` }),
        el('span', { class: 'g-cap', text: 'No frames are sent and a missing frame never blocks anything.' }))),
    el('span', { class: 'g-tb-chip is-scope' }, Kit.icon('shield', 14), 'Out of scope for Bambu Studio Glass'));

  // ================= The display =================
  const canvas = el('canvas', { class: 'g-tb-canvas', width: String(D.W * SCALE), height: String(D.H * SCALE), role: 'img' });
  const frameChip = el('span', { class: 'g-tb-chip is-acc' });
  const playBtn = el('button', { type: 'button', class: 'g-btn is-icon is-tonal', onclick: () => { st.paused = !st.paused; drawPlay(); if (!st.paused) tick(); } });
  const evSel = el('select', { 'aria-label': 'Event' });
  evSel.addEventListener('change', () => { st.ev = evSel.value; st.idle = false; rebuild(); });
  const modeSeg = el('div', { class: 'g-seg', role: 'group', 'aria-label': 'Which frame' });
  const batchSw = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Batch events' });
  batchSw.addEventListener('change', () => { st.batch = batchSw.checked; rebuild(); });
  const pctIn = el('input', { type: 'range', class: 'g-range', min: '0', max: '100', step: '1', 'aria-label': 'Progress' });
  pctIn.addEventListener('input', () => { st.pct = Number(pctIn.value); rebuild(); });
  const pctOut = el('strong', { class: 'g-tb-pct' });
  const sizeBar = el('span', { class: 'g-tb-sizefill' });
  const sizeText = el('span', { class: 'g-cap g-tb-sizetext' });
  const fmtSeg = el('div', { class: 'g-seg g-tb-fmt', role: 'group', 'aria-label': 'File format' });
  const saveBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => save() });
  const gateList = el('div', { class: 'g-tb-gates' });
  const displayCard = el('section', { class: 'g-glass g-tb-card g-tb-dispcard', dataset: { g: 'card' } },
    el('div', { class: 'g-tb-cardhead' }, el('h3', { text: 'Display frame preview' }), el('span', { class: 'g-cap', text: `${D.W} by ${D.H} pixel display, drawn at ${SCALE} times size` }), el('span', { class: 'g-spacer' }), frameChip, playBtn),
    el('div', { class: 'g-tb-bezel' }, canvas),
    el('div', { class: 'g-tb-controls' },
      el('label', { class: 'g-tb-field g-tb-evfield' }, el('span', { class: 'g-cap', text: 'Event' }), evSel),
      el('div', { class: 'g-tb-field' }, el('span', { class: 'g-cap', text: 'Frame' }), modeSeg),
      el('label', { class: 'g-tb-swrow' }, el('span', { class: 'g-switch' }, batchSw, el('span')), el('span', { text: 'Batch events' })),
      el('label', { class: 'g-tb-field g-tb-pctfield' }, el('span', { class: 'g-cap' }, 'Progress ', pctOut), pctIn)),
    el('p', { class: 'g-cap g-tb-rule', text: 'The idle frame stays animated at 100 percent; it is never a still image. Progress is factual, never estimated.' }));

  const fileCard = el('section', { class: 'g-glass g-tb-card g-tb-filecard', dataset: { g: 'card' } },
    el('div', { class: 'g-tb-cardhead' }, el('h3', { text: 'Frame file' }), el('span', { class: 'g-cap', text: 'Encoded, read back and checked' }), el('span', { class: 'g-spacer' }), fmtSeg),
    el('div', { class: 'g-tb-size' }, el('span', { class: 'g-tb-sizetrack' }, sizeBar), sizeText),
    gateList, saveBtn);

  // ================= Registered displays and receipts =================
  const find = Kit.search({ label: 'displays', placeholder: 'Search displays', onChange: () => drawDisplays() });
  const dispList = el('div', { class: 'g-tb-displays' });
  const dispNote = el('p', { class: 'g-cap g-tb-note' });
  const dispCard = el('section', { class: 'g-glass g-tb-card', dataset: { g: 'card' } },
    el('div', { class: 'g-tb-cardhead' }, el('h3', { text: 'Registered displays' })), el('p', { class: 'g-cap g-tb-note', text: 'Each frame would carry its installation ID.' }), dispNote, find.el, dispList);
  const reachSw = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Hub reachable' });
  reachSw.addEventListener('change', () => { st.reach = reachSw.checked; st.sent = ''; drawReceipts(); });
  const result = el('p', { class: 'g-tb-result', 'aria-live': 'polite' });
  const sendBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => trySend() }, Kit.icon('arrow', 16), el('span', { text: 'Try a send' }));
  const receiptCard = el('section', { class: 'g-glass g-tb-card', dataset: { g: 'card' } },
    el('div', { class: 'g-tb-cardhead' }, el('h3', { text: 'Delivery receipts' })),
    el('label', { class: 'g-tb-swrow' }, el('span', { class: 'g-switch' }, reachSw, el('span')), el('span', { class: 'g-tb-btext' }, el('span', { text: 'Hub reachable' }), el('span', { class: 'g-cap', text: 'Turn off to simulate the Status Hub being offline' }))),
    sendBtn, result, el('p', { class: 'g-cap', text: 'Not sent: display frames are suspended.' }));

  root.append(head, el('div', { class: 'g-tb-cols' },
    el('div', { class: 'g-tb-main' }, displayCard),
    el('aside', { class: 'g-tb-side' }, fileCard, dispCard, receiptCard)));

  // ================= Drawing the display =================
  const ctx = canvas.getContext('2d');
  const rgb = (i) => `rgb(${D.PALETTE[i].join(',')})`;
  function paint(px) {
    ctx.fillStyle = '#050605';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < D.H; y++) for (let x = 0; x < D.W; x++) {
      const c = px[y * D.W + x];
      ctx.fillStyle = c ? rgb(c) : 'rgba(255,255,255,.045)';
      ctx.beginPath();
      ctx.roundRect(x * SCALE + 1, y * SCALE + 1, SCALE - 2, SCALE - 2, 2.5);
      ctx.fill();
    }
  }
  let timer = 0; let at = 0;
  function tick() {
    clearTimeout(timer);
    if (!st.frames.length) return;
    const f = st.frames[at % st.frames.length];
    paint(f.px);
    if (st.paused || root.hidden || !motion()) return;
    at += 1;
    timer = setTimeout(tick, Math.max(20, f.delay * 10));
  }
  function drawPlay() {
    playBtn.setAttribute('aria-label', st.paused ? 'Play the frames' : 'Pause the frames');
    playBtn.title = st.paused ? 'Play' : 'Pause';
    put(playBtn, Kit.icon(st.paused ? 'play' : 'pause', 18));
  }

  function rebuild() {
    const e = event();
    const pct = e.pct != null && st.ev === 'app' ? e.pct : st.pct;
    st.frames = D.frames({ idle: st.idle, batch: st.batch, pct, text: e.text, led: e.led });
    at = st.idle ? 0 : Math.min(st.frames.length - 1, D.W);
    canvas.setAttribute('aria-label', st.idle ? 'Idle frame, animated, progress full' : `Scrolling frame: ${D.clean(e.text + (st.batch ? '  +2 MORE' : ''))}, ${pct} percent`);
    encode();
    drawControls();
    tick();
  }
  function encode() {
    try {
      st.file = st.format === 'gif' ? D.encodeGif(st.frames) : D.encodeWebp(st.frames);
      st.back = st.format === 'gif' ? D.readGif(st.file) : D.readWebp(st.file);
      st.gate = D.gate(st.file, st.back);
    } catch (err) { st.file = null; st.gate = [{ label: 'Encodes', ok: false, note: err.message }]; }
  }
  function drawControls() {
    put(evSel, events().map((e) => el('option', { value: e.id, text: e.label })));
    evSel.value = st.ev;
    put(modeSeg, [[false, 'Event frame'], [true, 'Idle frame']].map(([v, t]) => el('button', { type: 'button', 'aria-pressed': String(st.idle === v), onclick: () => { st.idle = v; rebuild(); } }, st.idle === v ? Kit.icon('check', 14) : null, t)));
    batchSw.checked = st.batch; batchSw.disabled = st.idle;
    pctIn.value = String(st.pct); pctIn.disabled = st.idle || st.ev === 'app';
    pctOut.textContent = st.idle ? '100%' : st.ev === 'app' && event().pct != null ? `${event().pct}%` : `${st.pct}%`;
    frameChip.textContent = st.idle ? 'Idle frame' : st.batch ? '3 events in one frame' : 'One event';
    put(fmtSeg, [['webp', 'WebP'], ['gif', 'GIF']].map(([v, t]) => el('button', { type: 'button', 'aria-pressed': String(st.format === v), onclick: () => { st.format = v; encode(); drawControls(); } }, st.format === v ? Kit.icon('check', 14) : null, t)));
    const n = st.file ? st.file.length : 0;
    const ok = st.gate.every((g) => g.ok);
    sizeBar.style.width = `${Math.min(100, Math.round((n / D.LIMIT_BYTES) * 100))}%`;
    sizeBar.className = `g-tb-sizefill ${n > D.LIMIT_BYTES ? 'is-bad' : ''}`;
    sizeText.textContent = `${st.format === 'gif' ? 'GIF' : 'WebP'} size ${(n / 1024).toFixed(1)} KiB of ${D.LIMIT_BYTES / 1024} KiB, ${st.frames.length} frames`;
    put(gateList, st.gate.map((g, i) => el('div', { class: `g-tb-gate ${g.ok ? 'is-ok' : 'is-bad'}`, style: { animationDelay: `${i * 60}ms` } },
      el('span', { class: 'g-tb-gic' }, Kit.icon(g.ok ? 'check' : 'warn', 14)), el('span', { class: 'g-tb-btext' }, el('strong', { text: g.label }), el('span', { class: 'g-cap', text: g.note })))));
    saveBtn.disabled = !st.file || !ok || !hub;
    const label = `Save as ${st.format === 'gif' ? 'GIF' : 'WebP'}`;
    put(saveBtn, Kit.icon('download', 18), el('span', { text: label }));
  }
  function drawDisplays() {
    const list = st.displays && st.displays.length ? st.displays : D.DISPLAYS.map((d) => ({ ...d, paused: true }));
    dispNote.textContent = st.displays && st.displays.length ? 'As the Status Hub registered them.' : 'Sample displays, until the Status Hub writes its list into its folder.';
    const m = find.matcher();
    const rows = list.filter((d) => m.test(`${d.name} ${d.installation}`));
    put(dispList, rows.length ? rows.map((d, i) => el('div', { class: 'g-tb-disp', style: { animationDelay: `${i * 60}ms` } },
      el('span', { class: 'g-tb-dicon' }, Kit.icon('grid', 16)),
      el('span', { class: 'g-tb-btext' }, el('strong', { text: d.name }), el('code', { class: 'g-tb-inst', text: `installation: ${d.installation}` })),
      el('span', { class: 'g-tb-chip is-warn' }, Kit.icon('pause', 12), 'Paused')))
      : el('p', { class: 'g-cap', text: 'No display matches.' }));
  }
  function drawReceipts() {
    reachSw.checked = st.reach;
    result.className = `g-tb-result ${st.sent ? 'is-warn' : ''}`;
    result.textContent = st.sent || 'Nothing tried yet. A receipt would be listed per event once frames are reinstated.';
  }
  function trySend() {
    st.sent = D.trySend(st.reach);
    drawReceipts();
    if (motion()) { result.classList.remove('g-tb-flash'); void result.offsetWidth; result.classList.add('g-tb-flash'); }
  }
  async function save() {
    if (!st.file || !hub) return;
    try {
      const r = await call(hub.saveFrame(st.file, `status-frame-${st.idle ? 'idle' : st.ev}`));
      if (r.saved) Kit.toast(`${r.name} is saved, ${(r.bytes / 1024).toFixed(1)} KiB. Nothing was sent to a display.`);
    } catch (e) { Kit.toast(e.message, { error: true }); }
  }
  async function load() {
    if (hub && hub.displays) { try { st.displays = await call(hub.displays()); } catch { st.displays = null; } }
    drawDisplays(); drawReceipts(); rebuild();
  }

  Kit.enhance(displayCard);
  drawPlay();
  ui.tidbyt = { load, set: (o) => { Object.assign(st, o); if (o.sent === undefined && (o.reach !== undefined)) st.sent = ''; rebuild(); drawReceipts(); }, trySend, pause: (on) => { st.paused = !!on; drawPlay(); tick(); }, state: () => ({ ...st, frames: st.frames.length }) };
  ui.onShow && ui.onShow('tidbyt', () => load());
  ui.addCommand && ui.addCommand({ label: 'Tidbyt status frames', icon: 'grid', run: () => ui.showWorkspace('tidbyt') });
  drawDisplays(); drawReceipts(); rebuild();
})();
