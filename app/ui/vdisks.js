// The Virtual disks page: the VHD, VHDX, VHD Set and ISO files this app knows, read from their own
// bytes; a disk card with its usage ring, its chain and the diskpart lines for each action; attach,
// detach, compact, resize and a two-key merge on Windows; convert and new disks on any computer; and
// Quick pack, which turns dropped files or a folder into a new VHDX beside them and checks every
// file by SHA-256. Nothing is uploaded.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const VD = window.BSG_VD;
  const el = Kit.el;
  const api = window.bsg.vdisk;
  const root = document.getElementById('ws-vdisks');
  if (!root || !api || !VD) return;

  const st = { platform: 'win32', disks: [], sel: '', filter: 'all', gb: 0, to: '', express: true, pack: null, step: '', copy: null, result: null, busy: '' };
  const pad2 = (n) => String(n).padStart(2, '0');
  const hhmm = (t) => { const d = new Date(t); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
  const size = (n) => (n >= 1073741824 ? VD.gbText(n) : VD.mbText(n));
  const windows = () => st.platform === 'win32';
  const selected = () => st.disks.find((d) => d.path === st.sel) || null;
  const fname = (p) => String(p).split(/[\\/]/).pop();
  const stem = (p) => fname(p).replace(/\.[^.]+$/, '');
  const motion = () => document.body.classList.contains('bsg-anim') && !matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- Left: the list ----------
  const find = Kit.search({ label: 'Search disks', placeholder: 'Search disks', onChange: () => drawList() });
  const seg = el('div', { class: 'g-seg g-vd-seg', role: 'group', 'aria-label': 'Disk filter' });
  for (const [v, t] of [['all', 'All'], ['attached', 'Attached'], ['sets', 'Sets']]) {
    seg.append(el('button', { type: 'button', dataset: { v }, onclick: () => { st.filter = v; drawList(); } }, el('span', { class: 'g-ck', 'aria-hidden': 'true' }, Kit.icon('check', 14)), t));
  }
  const listBox = el('div', { class: 'g-vd-list', role: 'listbox', 'aria-label': 'Disks' });
  const osNote = el('p', { class: 'g-cap g-vd-os' });
  const left = el('section', { class: 'g-glass g-vd-left', dataset: { g: 'panel' } },
    el('div', { class: 'g-vd-lhead' },
      el('div', { class: 'g-grow' }, el('h2', { text: 'Virtual disks' }), el('p', { class: 'g-cap', text: 'VHD, VHDX, VHD Set and ISO files known to this app.' })),
      el('button', { type: 'button', class: 'g-ibtn', title: 'Add disk files', 'aria-label': 'Add disk files', onclick: () => addFiles() }, Kit.icon('plus', 18)),
      el('button', { type: 'button', class: 'g-ibtn', title: 'New disk', 'aria-label': 'New disk', onclick: () => newDisk() }, Kit.icon('disk', 18))),
    find.el, seg, listBox, osNote);

  const tone = (d) => (d.missing ? 'var(--warn)' : d.attached ? 'var(--acc)' : d.format === 'iso' ? 'var(--acc2)' : 'var(--muted)');
  const stateText = (d) => (d.missing ? 'Missing' : d.format === 'iso' ? 'Read only' : d.attached ? (d.readonly ? 'Attached, read only' : 'Attached') : 'Not attached');
  const metaOf = (d) => (d.missing ? d.note : `${d.kind}${d.type ? `, ${d.type}` : ''} · ${size(d.virtualSize || d.fileSize)} · ${size(d.fileSize)} on disk`);
  function drawList() {
    for (const b of seg.children) b.setAttribute('aria-pressed', String(b.dataset.v === st.filter));
    const m = find.matcher();
    listBox.textContent = '';
    const shown = st.disks.filter((d) => (st.filter === 'all' || (st.filter === 'attached' ? d.attached : d.format === 'vhds')) && (m.empty || m.test(d.name) || m.test(d.path)));
    for (const d of shown) {
      const on = d.path === st.sel;
      listBox.append(el('button', { type: 'button', role: 'option', 'aria-selected': String(on), class: `g-vd-row${on ? ' is-on' : ''}`, title: d.path, onclick: () => pick(d.path),
        oncontextmenu: (e) => { e.preventDefault(); rowMenu(d, e.clientX, e.clientY); } },
      el('span', { class: 'g-vd-tone', style: { background: tone(d) } }),
      el('span', { class: 'g-grow' }, el('b', { text: d.name }), el('span', { class: 'g-cap', text: metaOf(d) })),
      el('span', { class: 'g-vd-st', text: stateText(d) })));
    }
    // The chosen disk stays in sight when the list is longer than its panel, such as a disk that just came back.
    const onRow = listBox.querySelector('.is-on');
    if (onRow) requestAnimationFrame(() => {
      const box = listBox.getBoundingClientRect(); const row = onRow.getBoundingClientRect();
      if (row.bottom > box.bottom) listBox.scrollTop += row.bottom - box.bottom + 8;
      else if (row.top < box.top) listBox.scrollTop -= box.top - row.top + 8;
    });
    if (!shown.length) listBox.append(el('p', { class: 'g-cap g-vd-none', text: st.disks.length ? 'No disk matches.' : 'No disks yet. Add a disk file, make a new disk, or drop files on Quick pack.' }));
    osNote.textContent = windows() ? 'Attach, detach, compact, resize and merge ask Windows for administrator rights.' : 'Attach, detach, compact, resize and merge need Microsoft Windows. Here they show the diskpart lines; new disks, convert and Quick pack work on this computer.';
  }
  function rowMenu(d, x, y) {
    Kit.menu(x, y, [
      { label: 'Show in folder', icon: 'folder', run: () => api.show(d.path) },
      { label: 'Copy path', icon: 'copy', run: () => navigator.clipboard.writeText(d.path).then(() => Kit.toast('Path copied.')) },
      { label: 'Remove from this list', icon: 'minus', run: async () => { await api.forget(d.path); Kit.toast(`${d.name} left the list. The file was not touched.`); load(); } },
    ], { label: d.name });
  }

  // ---------- Centre: the disk ----------
  const selName = el('h1');
  const selMeta = el('p', { class: 'g-cap g-vd-meta' });
  const winChip = el('span', { class: 'g-chip g-vd-win' }, Kit.icon('home', 16), 'Works on Windows Home');
  const uacChip = el('span', { class: 'g-chip' });
  const chips = el('div', { class: 'g-vd-chips' },
    el('span', { class: 'g-chip' }, Kit.icon('target', 14), 'Route: Windows virtual disk API'),
    el('span', { class: 'g-chip', text: 'Hyper-V module not needed' }), uacChip);
  const ringArc = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  const ring = (() => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 170 170'); svg.setAttribute('width', '170'); svg.setAttribute('height', '170'); svg.setAttribute('aria-hidden', 'true');
    const track = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    for (const c of [track, ringArc]) { c.setAttribute('cx', '85'); c.setAttribute('cy', '85'); c.setAttribute('r', '70'); c.setAttribute('fill', 'none'); c.setAttribute('stroke-width', '16'); }
    track.setAttribute('class', 'g-vd-track');
    ringArc.setAttribute('class', 'g-vd-arc'); ringArc.setAttribute('stroke-linecap', 'round'); ringArc.setAttribute('transform', 'rotate(-90 85 85)');
    svg.append(track, ringArc);
    return svg;
  })();
  const usedTxt = el('strong');
  const ofTxt = el('span', { class: 'g-cap' });
  const chainTitle = el('span', { class: 'g-vd-lbl' });
  const chainBox = el('div', { class: 'g-vd-chain' });
  const lastAct = el('p', { class: 'g-cap' });
  const attachBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => attachOrDetach() });
  const compactBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => act('compact') }, Kit.icon('min', 16), 'Compact');
  const convSel = el('select', { 'aria-label': 'Convert to format' });
  const convBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => convert() }, Kit.icon('refresh', 16), 'Convert');
  const gbVal = el('span', { class: 'g-vd-gb' });
  const gbDn = el('button', { type: 'button', class: 'g-ibtn g-vd-step', 'aria-label': 'Less', onclick: () => stepGb(-1) }, Kit.icon('minus', 18));
  const gbUp = el('button', { type: 'button', class: 'g-ibtn g-vd-step', 'aria-label': 'More', onclick: () => stepGb(1) }, Kit.icon('plus', 18));
  const resizeBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => act('resize') }, Kit.icon('scale', 16), 'Resize');
  const sizeNote = el('span', { class: 'g-cap g-grow' });
  const scriptBox = el('div', { class: 'g-vd-script', 'aria-label': 'diskpart lines' });
  const scriptHead = el('span', { class: 'g-vd-lbl', text: 'Equivalent script, diskpart' });
  const mergeTitle = el('b');
  const mergeNote = el('span', { class: 'g-cap' });
  const mergeBtn = el('button', { type: 'button', class: 'g-btn is-danger', onclick: () => merge() }, Kit.icon('layers', 16), 'Merge');
  const mergeRow = el('div', { class: 'g-vd-merge' }, el('span', { class: 'g-vd-mergeic' }, Kit.icon('warn', 20)), el('div', { class: 'g-grow' }, mergeTitle, mergeNote), mergeBtn);
  const emptyCard = el('div', { class: 'g-vd-empty' }, el('span', { class: 'g-vd-emptyic' }, Kit.icon('disk', 54)),
    el('h1', { text: 'Pick a disk' }), el('p', { class: 'g-cap', text: 'Add a disk file, make a new disk, or drop files on Quick pack to make one.' }),
    el('div', { class: 'g-vd-acts' },
      el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => addFiles() }, Kit.icon('plus', 16), 'Add disk files'),
      el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => newDisk() }, Kit.icon('disk', 16), 'New disk')));
  const detail = el('div', { class: 'g-vd-detail' },
    el('div', { class: 'g-vd-head' }, el('div', { class: 'g-grow' }, selName, selMeta), winChip),
    chips,
    el('div', { class: 'g-vd-usage' }, el('div', { class: 'g-vd-ring' }, ring, el('div', { class: 'g-vd-ringtxt' }, usedTxt, ofTxt)),
      el('div', { class: 'g-vd-chainbox' }, chainTitle, chainBox, lastAct)),
    el('div', { class: 'g-vd-acts' }, attachBtn, compactBtn, el('div', { class: 'g-vd-conv' }, convSel), convBtn),
    el('div', { class: 'g-vd-acts' }, el('b', { text: 'Size' }), el('div', { class: 'g-vd-gbgroup', role: 'group', 'aria-label': 'Disk size in GB' }, gbDn, gbVal, gbUp), el('span', { class: 'g-cap', text: 'GB' }), resizeBtn, sizeNote),
    el('div', { class: 'g-vd-scriptbox' }, el('div', { class: 'g-vd-scripthead' }, scriptHead, el('span', { class: 'g-spacer' }),
      el('button', { type: 'button', class: 'g-btn is-text', onclick: () => copyScript() }, Kit.icon('copy', 16), 'Copy')), scriptBox),
    mergeRow);
  const centre = el('main', { class: 'g-glass g-vd-centre', dataset: { g: 'card' } }, emptyCard, detail);

  let lastLines = [];
  let scriptAction = 'attach';
  function drawScript(action) {
    const d = selected();
    if (!d) return;
    scriptAction = action || scriptAction;
    // Merge only fits a differencing disk; any other disk shows its attach lines.
    if (scriptAction === 'merge' && d.type !== 'differencing') scriptAction = 'attach';
    const lines = VD.diskpart(scriptAction, { file: d.path, gb: st.gb, readonly: false, format: st.to || 'vhdx' });
    const same = lines.join('\n') === lastLines.join('\n');
    lastLines = lines;
    if (same) return;
    scriptBox.textContent = '';
    lines.forEach((l, i) => scriptBox.append(el('div', { class: 'g-vd-line', style: { animationDelay: `${i * 70}ms` }, text: l })));
    scriptHead.textContent = `Equivalent script, diskpart: ${scriptAction}`;
  }
  function drawDetail() {
    const d = selected();
    emptyCard.hidden = !!d;
    detail.hidden = !d;
    if (!d) return;
    selName.textContent = d.name;
    selMeta.textContent = d.missing ? `${d.path} · ${d.note}` : `${d.kind}${d.type ? `, ${d.type}` : ''} · ${d.path}${d.note ? ` · ${d.note}` : ''}`;
    uacChip.textContent = windows() ? 'Asks for administrator rights' : 'Needs Microsoft Windows';
    uacChip.classList.toggle('is-warn', !windows());
    const total = d.virtualSize || d.fileSize || 1;
    const used = d.format === 'iso' ? total : Math.min(d.used || 0, total);
    const frac = Math.max(0, Math.min(1, used / total));
    const len = 2 * Math.PI * 70;
    ringArc.setAttribute('stroke-dasharray', `${len * frac} ${len}`);
    ringArc.classList.remove('is-draw'); void ringArc.getBoundingClientRect(); ringArc.classList.add('is-draw');
    usedTxt.textContent = d.missing ? '?' : size(used);
    ofTxt.textContent = d.missing ? 'file missing' : `used of ${size(total)}`;
    // The chain: parent, this disk, and what it is for.
    chainBox.textContent = '';
    const chain = d.type === 'differencing'
      ? [{ label: d.parent ? fname(d.parent) : 'Parent disk', sub: 'Parent' }, { label: d.name, sub: 'Child, holds the changes' }]
      : [{ label: d.name, sub: d.format === 'iso' ? 'Read-only image' : `${d.type || 'Disk'}, ${size(d.fileSize)} file` }];
    chainTitle.textContent = d.type === 'differencing' ? 'Differencing chain' : 'Disk chain';
    chain.forEach((c, i) => {
      if (i) chainBox.append(el('span', { class: 'g-vd-arrow', 'aria-hidden': 'true' }, Kit.icon('arrow', 16)));
      chainBox.append(el('div', { class: `g-vd-link${c.label === d.name ? ' is-this' : ''}`, style: { animationDelay: `${i * 90}ms` } }, el('b', { text: c.label }), el('span', { class: 'g-cap', text: c.sub })));
    });
    lastAct.textContent = d.last ? `Last: ${d.last.text} at ${hhmm(d.last.at)}` : 'Nothing done to this disk from this app yet.';
    attachBtn.textContent = '';
    attachBtn.append(Kit.icon(d.attached ? 'upload' : 'download', 16), d.attached ? 'Detach' : d.format === 'iso' ? 'Attach read-only' : 'Attach');
    const vhdLike = d.format === 'vhd' || d.format === 'vhdx';
    compactBtn.disabled = !vhdLike || d.missing;
    convSel.textContent = '';
    for (const [v, t] of [['vhdx', 'To VHDX'], ['vhd', 'To VHD']]) if (v !== d.format) convSel.append(el('option', { value: v, text: t }));
    if (!st.to || st.to === d.format) st.to = convSel.options[0] ? convSel.options[0].value : '';
    convSel.value = st.to;
    Kit.enhance(detail);
    convBtn.disabled = !vhdLike || d.type === 'differencing' || d.missing || st.busy === 'convert';
    if (!st.gb) st.gb = Math.max(1, Math.ceil(total / 1073741824));
    gbVal.textContent = String(st.gb);
    resizeBtn.disabled = !vhdLike || d.missing;
    const err = vhdLike ? VD.resizeCheck({ format: d.format, usedGb: 0, newGb: st.gb }) : '';
    sizeNote.textContent = err || (st.gb * 1073741824 <= total ? 'diskpart only makes a disk bigger. Shrinking stops at the last used block.' : `Grows the disk from ${size(total)} to ${st.gb} GB.`);
    sizeNote.classList.toggle('is-warn', !!err);
    mergeRow.hidden = d.type !== 'differencing';
    mergeTitle.textContent = `Merge ${d.name}, child into its parent`;
    mergeNote.textContent = 'Needs two turn keys and a full slide. Nothing to type.';
    drawScript();
  }
  function stepGb(dir) {
    const d = selected();
    if (!d) return;
    st.gb = Math.max(1, st.gb + dir * (st.gb >= 64 ? 8 : 1));
    drawDetail();
    drawScript('resize');
  }
  convSel.addEventListener('change', () => { st.to = convSel.value; drawScript('convert'); });
  function copyScript() {
    navigator.clipboard.writeText(lastLines.join('\r\n')).then(() => Kit.toast('diskpart lines copied.'), () => Kit.toast('The clipboard could not be written.', { error: true }));
  }

  // ---------- Right: Quick pack ----------
  const STEPS = [
    ['size', 'Size', 'Estimates the disk from the files, with room to spare'],
    ['create', 'Create', 'New VHDX in the same folder, never replacing a file'],
    ['copy', 'Copy', 'Copies files, grows the disk without asking if needed'],
    ['verify', 'Verify', 'Every file checked by SHA-256'],
    ['leave', 'Leave', 'Sources are never moved or deleted'],
  ];
  const drop = el('button', { type: 'button', class: 'g-vd-drop', onclick: () => pickPack() },
    el('span', { class: 'g-vd-dropic' }, Kit.icon('upload', 30)), el('b', { text: 'Drop files or folders' }), el('span', { class: 'g-cap', text: 'A new VHDX appears beside them.' }));
  const expressIn = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Express mode' });
  expressIn.addEventListener('change', async () => { st.express = expressIn.checked; await api.express(st.express); drawPack(); });
  const expressSw = el('span', { class: 'g-switch' }, expressIn, el('span'));
  const srcBox = el('div', { class: 'g-vd-src' });
  const stepList = el('ol', { class: 'g-vd-steps' });
  const bar = el('div', { class: 'g-vd-bar' }, el('i'));
  const packBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => runPack() });
  const hostedBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => setHosted(!st.hosted) });
  const resultBox = el('div', { class: 'g-vd-result', role: 'status', hidden: true });
  const expressRow = el('label', { class: 'g-vd-express' }, el('div', { class: 'g-grow' }, el('b', { text: 'Express mode' }), el('span', { class: 'g-cap', text: 'Creates the disk the moment files are dropped.' })), expressSw);

  // ---------- Quick pack on a hosted runner ----------
  const hapi = api.hosted;
  const RQ = [
    ['Encrypt', 'Each file is encrypted on this PC with a password made for the job.'],
    ['Split', 'The encrypted stream is cut into parts of at most 1.5 GB.'],
    ['Upload', 'Parts go to a new temporary public repository. The password is only its Actions secret.'],
    ['Pack on runner', 'A hosted Windows runner decrypts, packs a VHDX and checks every file.'],
    ['Encrypt again', 'The runner encrypts the VHDX and splits it again.'],
    ['Download', 'Each part is checked against its recorded hash.'],
    ['Rejoin and check', 'Decrypted beside the source; every file checked by SHA-256.'],
    ['Delete repository', 'Deleted and read back to confirm it is gone.'],
  ];
  const rq = { gh: null, stages: RQ.map(() => ({ state: '', text: 'Waiting' })), log: [], up: [], down: [], checks: [], code: null, busy: false };
  const ghCard = el('div', { class: 'g-vd-gh' });
  const checkList = el('ul', { class: 'g-vd-checks' });
  const rqSteps = el('ol', { class: 'g-vd-steps g-vd-rqsteps' });
  const partsBox = el('div', { class: 'g-vd-parts' });
  const logList = el('ol', { class: 'g-vd-rqlog', 'aria-label': 'Public run log' });
  const rqBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => (rq.busy ? stopHosted() : startHosted()) });
  const hostedBox = el('div', { class: 'g-vd-hosted', hidden: true },
    ghCard, checkList, rqSteps, partsBox,
    el('div', { class: 'g-vd-logcard' }, el('div', { class: 'g-vd-loghead' }, el('b', { text: 'Public run log' }), el('span', { class: 'g-cap', text: 'Counts and sizes only, never a file name' })), logList));

  const right = el('aside', { class: 'g-glass g-vd-right', dataset: { g: 'panel' } },
    el('h2', { text: 'Quick pack' }),
    drop, expressRow,
    srcBox, stepList, bar, hostedBox, el('div', { class: 'g-vd-acts' }, packBtn, rqBtn, hostedBtn), resultBox);

  async function setHosted(on) {
    if (rq.busy) return;
    st.hosted = on; st.result = null; st.step = ''; st.copy = null;
    if (on) { rq.gh = await hapi.state(); if (st.pack) { const p = await hapi.preflight(st.pack.paths); rq.checks = p.ok ? p.checks : []; } }
    drawPack();
  }
  function drawHosted() {
    hostedBox.hidden = !st.hosted;
    rqBtn.hidden = !st.hosted;
    hostedBtn.textContent = '';
    hostedBtn.append(Kit.icon(st.hosted ? 'disk' : 'cloud', 16), st.hosted ? 'Pack on this PC' : 'Use a hosted runner');
    hostedBtn.disabled = rq.busy;
    if (!st.hosted) return;
    const g = rq.gh || {};
    ghCard.textContent = '';
    const ready = g.signedIn && g.ready;
    ghCard.append(el('span', { class: `g-vd-ghic${ready ? ' is-ok' : ''}` }, Kit.icon(ready ? 'check' : 'user', 20)),
      el('div', { class: 'g-grow' }, el('b', { text: 'GitHub' }),
        el('span', { class: 'g-cap', text: !rq.gh ? 'Checking the GitHub CLI...' : !g.installed ? 'The GitHub CLI (gh) is not installed on this PC.' : !g.signedIn ? 'Not signed in. The job runs on your own account.' : g.ready ? `Signed in as ${g.login}. Jobs run on this account.` : `Signed in as ${g.login}. It still needs the workflow and delete repository permissions.` })),
      ready ? el('span', { class: 'g-chip is-ok' }, 'Ready') : el('button', { type: 'button', class: 'g-btn is-tonal', disabled: !g.installed, onclick: () => signIn() }, Kit.icon('key', 16), 'Sign in'));
    if (rq.code) ghCard.append(el('div', { class: 'g-vd-code' }, el('span', { class: 'g-cap', text: 'Enter this code on GitHub\'s device page, which just opened:' }), el('b', { text: rq.code })));
    checkList.textContent = '';
    for (const c of rq.checks) checkList.append(el('li', { class: c.ok ? 'is-ok' : 'is-warn' }, Kit.icon(c.ok ? 'check' : 'warn', 14), el('span', { text: c.label }), el('b', { text: c.val })));
    checkList.hidden = !rq.checks.length;
    rqSteps.textContent = '';
    RQ.forEach(([t, sub], i) => {
      const s = rq.stages[i];
      rqSteps.append(el('li', { class: `g-vd-stepi${s.state ? ` is-${s.state}` : ''}` },
        el('span', { class: 'g-vd-num' }, s.state === 'done' ? Kit.icon('check', 14) : s.state === 'bad' ? Kit.icon('x', 14) : String(i + 1)),
        el('div', { class: 'g-grow' }, el('b', { text: t }), el('span', { class: 'g-cap', text: sub })),
        el('span', { class: `g-chip${s.state === 'done' ? ' is-ok' : s.state === 'bad' ? ' is-warn' : s.state === 'now' ? ' is-on' : ''}` }, s.text)));
    });
    partsBox.textContent = '';
    const partRow = (p, mark) => el('li', { class: p.bad ? 'is-bad' : '' }, Kit.icon(p.bad ? 'warn' : mark, 14), el('b', { text: p.name }), el('span', { class: 'g-cap', text: size(p.size) }), el('code', { text: `${p.sha256.slice(0, 12)}...` }), p.bad ? el('span', { class: 'g-cap is-warn', text: p.bad }) : null);
    if (rq.up.length) partsBox.append(el('b', { class: 'g-vd-parthead', text: 'Sent' }), el('ul', {}, rq.up.map((p) => partRow(p, 'upload'))));
    if (rq.down.length) partsBox.append(el('b', { class: 'g-vd-parthead', text: 'Back' }), el('ul', {}, rq.down.map((p) => partRow(p, 'download'))));
    partsBox.hidden = !rq.up.length;
    logList.textContent = '';
    for (const l of rq.log.slice(-60).reverse()) logList.append(el('li', {}, el('time', { text: l.slice(0, 8) }), el('span', { text: l.slice(10) })));
    if (!rq.log.length) logList.append(el('li', { class: 'g-cap' }, el('span', { text: 'Nothing has run yet.' })));
    rqBtn.textContent = '';
    rqBtn.append(Kit.icon(rq.busy ? 'stop' : 'cloud', 16), rq.busy ? 'Stop' : st.pack ? 'Pack on a hosted runner' : 'Pick files to pack');
    rqBtn.disabled = !rq.busy && !!st.pack && !ready;
    if (rq.busy) delete rqBtn.dataset.g; else rqBtn.dataset.g = 'cta';
  }
  async function signIn() {
    rq.code = null; drawPack();
    const r = await hapi.signIn();
    rq.code = null;
    rq.gh = await hapi.state();
    drawPack();
    if (!r.ok) Kit.toast(r.error, { error: true });
    else Kit.toast(`Signed in to GitHub as ${r.login}.`);
  }
  async function startHosted() {
    if (!st.pack) { pickPack(); return; }
    const g = rq.gh || {};
    // The name is asked again now, because a disk packed since may have taken the plain one.
    const pre = await hapi.preflight(st.pack.paths);
    const target = (pre && pre.ok && pre.target) || st.pack.target;
    const ok = await Kit.dialog({ title: 'Pack on a hosted runner?', body: [
      el('p', { text: `This makes a temporary public repository on the GitHub account ${g.login}, runs one job on a hosted Windows runner and deletes the repository afterwards.` }),
      el('ul', { class: 'g-vd-confirm' },
        el('li', { text: 'Every file is encrypted on this PC first, with a password made for this job.' }),
        el('li', { text: 'The password is only the repository\'s Actions secret. The parts sit on a draft release, and the run log holds no file names.' }),
        el('li', { text: `The disk comes back as ${target}, beside the source, and is checked file by file.` })),
    ], actions: [{ label: 'Cancel', value: false }, { label: 'Start the job', value: true, kind: 'filled', icon: 'cloud' }] });
    if (!ok) return;
    rq.busy = true; rq.log = []; rq.up = []; rq.down = []; st.result = null;
    rq.stages = RQ.map(() => ({ state: '', text: 'Waiting' }));
    drawPack();
    const r = await hapi.start(st.pack.paths);
    rq.busy = false;
    if (r.ok) {
      st.result = { ...r, planned: r.size, disk: r.size, grew: false, hosted: true };
      drawPack();
      if (motion() && r.matched === r.files) { const b = resultBox.getBoundingClientRect(); Kit.celebrate(b.left + b.width / 2, b.top + 30); }
      Kit.toast(r.matched === r.files ? `${r.name} came back from the hosted runner. Every file matches.` : `${r.bad.length} files in ${r.name} differ.`, { error: r.matched !== r.files });
      await load(r.file);
    } else {
      drawPack();
      Kit.toast(`${r.error}${r.deleted === false ? ' The temporary repository is still there; delete it on GitHub.' : ''}`, { error: true });
    }
  }
  function stopHosted() { hapi.stop(); }
  hapi.onCode((c) => { rq.code = c.code; drawPack(); });
  hapi.onStage((s) => { rq.stages[s.n] = { state: s.state, text: s.text }; drawPack(); });
  hapi.onLog((l) => { rq.log.push(l); drawPack(); });
  hapi.onParts((p) => { rq.up = p.up || []; rq.down = p.down || []; drawPack(); });

  function drawPack() {
    expressIn.checked = st.express;
    expressRow.hidden = !!st.hosted; stepList.hidden = !!st.hosted; packBtn.hidden = !!st.hosted;
    drawHosted();
    const p = st.pack;
    srcBox.textContent = '';
    if (p) {
      srcBox.append(el('span', { class: 'g-vd-srcic' }, Kit.icon('folder', 22)),
        el('div', { class: 'g-grow' }, el('b', { text: p.base }), el('span', { class: 'g-cap', text: `${p.files} ${p.files === 1 ? 'file' : 'files'}, ${size(p.total)}, in ${p.dir}` }),
          el('span', { class: 'g-cap', text: `Becomes ${p.target}` })));
    } else srcBox.append(el('span', { class: 'g-cap', text: 'Nothing picked yet. Drop files or a folder above, or press it to pick.' }));
    stepList.textContent = '';
    const at = STEPS.findIndex((s) => s[0] === st.step);
    STEPS.forEach(([id, t, sub], i) => {
      const state = st.result ? 'done' : at < 0 ? '' : i < at ? 'done' : i === at ? 'now' : '';
      stepList.append(el('li', { class: `g-vd-stepi${state ? ` is-${state}` : ''}` },
        el('span', { class: 'g-vd-num' }, state === 'done' ? Kit.icon('check', 14) : String(i + 1)),
        el('div', { class: 'g-grow' }, el('b', { text: t }), el('span', { class: 'g-cap', text: sub }))));
    });
    const pct = st.result ? 100 : st.copy ? Math.round((st.copy.done / Math.max(1, st.copy.total)) * 100) : 0;
    bar.firstChild.style.width = `${pct}%`;
    bar.hidden = st.hosted || (!st.busy && !st.result);
    bar.classList.toggle('is-grew', !!(st.result && st.result.grew));
    packBtn.textContent = '';
    packBtn.append(Kit.icon(st.busy === 'pack' ? 'refresh' : 'box', 16), st.busy === 'pack' ? 'Packing...' : p ? `Pack ${p.target}` : 'Pick files to pack');
    packBtn.disabled = st.busy === 'pack';
    const r = st.result;
    resultBox.hidden = !r;
    resultBox.textContent = '';
    if (r) {
      const ok = r.matched === r.files && !r.bad.length;
      resultBox.classList.toggle('is-bad', !ok);
      resultBox.append(el('div', { class: 'g-vd-burst', 'aria-hidden': 'true' }, el('i'), el('i'), el('i')),
        el('b', { text: ok ? `${r.name} is ready` : `${r.name} was written, but some files differ` }),
        el('span', { class: 'g-cap', text: r.hosted ? `Packed on a hosted runner in ${r.parts} ${r.parts === 1 ? 'part' : 'parts'} each way, and the temporary repository ${r.deleted ? 'is deleted' : 'could not be deleted; delete it on GitHub'}.` : r.grew ? `Planned ${size(r.planned)}. The files needed more, so the disk grew to ${size(r.disk)} without asking.` : `Planned ${size(r.planned)}, and the files fit.` }),
        el('div', { class: 'g-vd-facts' },
          r.hosted ? el('span', { class: 'g-chip' }, Kit.icon('disk', 14), `Disk file ${size(r.size)}`) : el('span', { class: 'g-chip' }, Kit.icon('disk', 14), `Planned size ${size(r.planned)}`),
          r.hosted ? el('span', { class: `g-chip${r.deleted ? ' is-ok' : ' is-warn'}` }, Kit.icon(r.deleted ? 'trash' : 'warn', 14), r.deleted ? 'Repository deleted' : 'Repository still there') : el('span', { class: `g-chip${r.grew ? ' is-on' : ''}` }, Kit.icon('scale', 14), r.grew ? `Automatic growth to ${size(r.disk)}` : 'No growth needed'),
          el('span', { class: `g-chip${ok ? ' is-ok' : ' is-warn'}` }, Kit.icon(ok ? 'check' : 'warn', 14), `${r.matched} of ${r.files} files match by SHA-256`),
          el('span', { class: 'g-chip' }, Kit.icon('shield', 14), 'Nothing overwritten, moved or deleted')),
        ok ? null : el('span', { class: 'g-cap is-warn', text: `Differ: ${r.bad.slice(0, 5).join(', ')}${r.bad.length > 5 ? ` and ${r.bad.length - 5} more` : ''}` }),
        el('div', { class: 'g-vd-acts' },
          el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => api.show(r.file) }, Kit.icon('folder', 16), 'Show in folder'),
          el('button', { type: 'button', class: 'g-btn is-filled', onclick: () => { st.result = null; st.pack = null; st.step = ''; st.copy = null; drawPack(); } }, Kit.icon('check', 16), 'Done')));
    }
  }
  async function setPack(paths) {
    if (!paths || !paths.length) return;
    const s = await api.summary(paths);
    if (!s.ok) { Kit.toast(s.error, { error: true }); return; }
    st.pack = { ...s, paths };
    st.result = null; st.step = ''; st.copy = null;
    if (st.hosted) { const p = await hapi.preflight(paths); rq.checks = p.ok ? p.checks : []; }
    drawPack();
    if (s.tooBig) Kit.toast(`These come to ${size(s.total)}. Quick pack in the app makes disks up to 256 GB.`, { error: true });
    else if (st.express && !st.hosted) runPack();
  }
  async function pickPack() { setPack(await api.pickPack()); }
  async function runPack() {
    if (!st.pack) { pickPack(); return; }
    if (st.busy) return;
    st.busy = 'pack'; st.step = 'size'; st.copy = null; st.result = null;
    drawPack();
    const r = await api.pack(st.pack.paths);
    st.busy = '';
    if (!r.ok) { st.step = ''; drawPack(); Kit.toast(r.error, { error: true }); return; }
    st.result = r;
    drawPack();
    if (motion() && r.matched === r.files) { const b = resultBox.getBoundingClientRect(); Kit.celebrate(b.left + b.width / 2, b.top + 30); }
    Kit.toast(r.matched === r.files ? `${r.name} is ready. Every file matches.` : `${r.bad.length} files in ${r.name} differ.`, { error: r.matched !== r.files });
    await load(r.file);
  }
  api.onStep((s) => {
    if (s.step === 'copy') st.copy = s;
    st.step = s.step;
    drawPack();
  });

  // ---------- Actions ----------
  async function load(focus) {
    const r = await api.list();
    st.platform = r.platform; st.express = r.express;
    st.disks = r.disks;
    if (focus && focus !== st.sel) { st.sel = focus; st.gb = 0; st.to = ''; scriptAction = 'attach'; }
    if (!selected() && st.disks[0]) st.sel = st.disks[0].path;
    drawList(); drawDetail(); drawPack();
  }
  function pick(p) { st.sel = p; st.gb = 0; st.to = ''; scriptAction = 'attach'; drawList(); drawDetail(); }
  async function addFiles(paths) {
    const r = await api.add(paths);
    if (!r) return;
    if (r.added.length) Kit.toast(`Added ${r.added.length} ${r.added.length === 1 ? 'disk' : 'disks'}.`);
    if (r.skipped) Kit.toast(`${r.skipped} ${r.skipped === 1 ? 'file is' : 'files are'} not a VHD, VHDX, VHD Set or ISO file.`, { error: true });
    await load(r.added[0]);
  }
  async function newDisk() {
    let fmt = 'vhdx';
    const name = el('input', { class: 'g-field', value: 'New disk', 'aria-label': 'Disk name', 'data-autofocus': '' });
    const gb = el('input', { class: 'g-field', type: 'number', min: '1', value: '16', 'aria-label': 'Size in GB' });
    const fseg = el('div', { class: 'g-seg', role: 'group', 'aria-label': 'Format' });
    const drawSeg = () => { for (const b of fseg.children) b.setAttribute('aria-pressed', String(b.dataset.v === fmt)); };
    for (const [v, t] of [['vhdx', 'VHDX'], ['vhd', 'VHD']]) fseg.append(el('button', { type: 'button', dataset: { v }, onclick: () => { fmt = v; drawSeg(); } }, t));
    drawSeg();
    const ok = await Kit.dialog({ title: 'New disk', body: [
      el('p', { class: 'g-cap', text: 'An empty, expandable disk file. It starts small and grows as you fill it. You pick the folder next; no file is ever replaced.' }),
      el('label', { class: 'g-vd-field' }, el('b', { text: 'Name' }), name),
      el('label', { class: 'g-vd-field' }, el('b', { text: 'Size in GB' }), gb),
      el('div', { class: 'g-vd-field' }, el('b', { text: 'Format' }), fseg)],
    actions: [{ label: 'Cancel', value: false }, { label: 'Pick a folder and create', value: true, kind: 'filled', icon: 'disk' }] });
    if (!ok) return;
    const r = await api.create({ name: name.value, gb: Number(gb.value), format: fmt });
    if (!r) return;
    if (!r.ok) { Kit.toast(r.error, { error: true }); return; }
    Kit.toast(`${fname(r.file)} created.`);
    await load(r.file);
  }
  function attachOrDetach() {
    const d = selected();
    if (!d) return;
    if (d.attached) act('detach');
    else act('attach', { readonly: d.format === 'iso' });
  }
  async function act(action, opts = {}) {
    const d = selected();
    if (!d || st.busy) return;
    drawScript(action);
    if (!windows()) { Kit.toast(`${action[0].toUpperCase()}${action.slice(1)} needs Microsoft Windows. The diskpart lines for it are below.`); return; }
    st.busy = action;
    const r = await api.act(d.path, action, { ...opts, gb: st.gb });
    st.busy = '';
    if (!r.ok) { Kit.toast(r.error, { error: true }); return; }
    Kit.toast(r.merged ? `${d.name} was merged into its parent and moved to the bin.` : `${d.name}: ${action} done.`);
    await load(r.merged ? '' : d.path);
  }
  async function convert() {
    const d = selected();
    if (!d || st.busy) return;
    drawScript('convert');
    st.busy = 'convert'; drawDetail();
    Kit.toast(`Copying the used blocks of ${d.name} into a new ${st.to.toUpperCase()} file...`);
    const r = await api.convert(d.path, st.to);
    st.busy = '';
    if (!r.ok) { drawDetail(); Kit.toast(r.error, { error: true }); return; }
    Kit.toast(r.blocks ? `${r.name} is ready beside ${d.name}. All ${r.blocks} used blocks were read back and match.` : `${r.name} is ready beside ${d.name}. The disk was empty, so there were no blocks to copy.`);
    await load(r.file);
  }
  async function merge() {
    const d = selected();
    if (!d) return;
    drawScript('merge');
    if (!windows()) { Kit.toast('Merge needs Microsoft Windows. The diskpart lines for it are below.'); return; }
    const go = await Kit.confirmTwoKey({ title: `Merge ${d.name} into its parent`,
      body: `The child's changes are written into ${d.parent ? fname(d.parent) : 'the parent disk'} and ${d.name} goes to the bin. This cannot be undone.`, confirmLabel: 'Slide to merge' });
    if (go) act('merge');
  }

  // Drops: disk files join the list; anything else goes to Quick pack.
  for (const target of [left, centre, right]) {
    target.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); target.classList.add('is-over'); } });
    target.addEventListener('dragleave', (e) => { if (e.target === target) target.classList.remove('is-over'); });
    target.addEventListener('drop', async (e) => {
      if (!e.dataTransfer || !e.dataTransfer.files.length) return;
      e.preventDefault(); e.stopPropagation();
      target.classList.remove('is-over');
      const paths = api.droppedPaths(e.dataTransfer.files);
      const disks = paths.filter((p) => /\.(vhdx?|vhds|iso)$/i.test(p));
      if (target !== right && disks.length === paths.length) addFiles(disks);
      else setPack(paths);
    });
  }

  root.append(el('div', { class: 'g-vd-grid' }, left, centre, right));
  drawPack(); drawDetail();
  load();
  ui.vdisks = { state: () => st, hosted: () => rq, setHosted, startHosted, load, pick, setPack, pickPack, runPack, convert, act, drawScript, stem };
  ui.addCommand({ label: 'Virtual disks', run: () => ui.showWorkspace('vdisks') });
  ui.addCommand({ label: 'Quick pack files into a VHDX', run: () => { ui.showWorkspace('vdisks'); pickPack(); } });
})();
