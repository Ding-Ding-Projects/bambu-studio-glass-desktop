// The Extensions page: the extensions built into the app and the ones you add, each with its
// permissions to read and allow one by one, version review when an update asks for more, its manifest
// and the limits each call runs under, and a searchable process log. Run now starts the program as its
// own process, sends only what its allowed permissions cover with secrets removed, stops it at the
// time limit and refuses an answer over the size limit. Changes an extension answers with are shown
// and checked, and are not written into the project yet.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const E = window.BSG_EXT;
  const el = Kit.el;
  const api = window.bsg && window.bsg.ext;
  const root = document.getElementById('ws-extensions');
  if (!root || !api || !E) return;

  const st = { items: [], app: { callSeconds: 5, answerKB: 256 }, sizes: [16, 32, 64, 128, 256, 512, 1024, 2048, 4096], log: [], sel: '', show: 'all', busy: '', last: null };
  const selected = () => st.items.find((x) => x.id === st.sel) || null;
  const motion = () => document.body.classList.contains('bsg-anim') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const sw = (on, label, onChange, disabled) => {
    const input = el('input', { type: 'checkbox', role: 'switch', 'aria-label': label, checked: !!on, disabled: !!disabled });
    input.addEventListener('change', () => onChange(input.checked, input));
    return el('span', { class: 'g-switch' }, input, el('span'));
  };

  // ---------- Left: the list ----------
  const countTxt = el('p', { class: 'g-cap' });
  const installBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => install() }, Kit.icon('download', 16), 'Install from file');
  const find = Kit.search({ label: 'Search extensions', placeholder: 'Search extensions', onChange: () => drawList() });
  const showSel = el('select', { 'aria-label': 'Show' });
  for (const [v, t] of [['all', 'Show: all'], ['builtin', 'Show: built in'], ['added', 'Show: added by you'], ['review', 'Show: needs your review']]) showSel.append(el('option', { value: v, text: t }));
  showSel.addEventListener('change', () => { st.show = showSel.value; drawList(); });
  const showCount = el('span', { class: 'g-cap g-ex-showcount' });
  const listBox = el('div', { class: 'g-ex-list', role: 'listbox', 'aria-label': 'Extensions' });
  const left = el('section', { class: 'g-glass g-ex-left', dataset: { g: 'panel' } },
    el('div', { class: 'g-ex-lhead' }, el('div', { class: 'g-grow' }, el('h2', { text: 'Extensions' }), countTxt), installBtn),
    find.el, el('div', { class: 'g-ex-showrow' }, showSel, showCount), listBox,
    el('div', { class: 'g-ex-own' },
      el('div', { class: 'g-ex-ownhead' },
        el('span', { class: 'g-ex-av is-acc2', 'aria-hidden': 'true' }, Kit.icon('code', 18)),
        el('b', { text: 'Write your own' })),
      el('span', { class: 'g-cap', text: 'A manifest and a program that reads one JSON-RPC call on standard input and answers on standard output. Python, JavaScript and PowerShell work.' }),
      el('button', { type: 'button', class: 'g-btn is-text', onclick: () => starter() }, Kit.icon('file', 16), 'Starter package')));
  Kit.enhance(left);

  const stateOf = (x) => (x.review ? ['Review', 'is-warn'] : x.on ? ['On', 'is-ok'] : ['Off', '']);
  const shows = (x) => st.show === 'all' || (st.show === 'builtin' && x.builtin) || (st.show === 'added' && !x.builtin) || (st.show === 'review' && x.review);
  function drawList() {
    const m = find.matcher();
    listBox.textContent = '';
    const shown = st.items.filter((x) => shows(x) && (m.empty || m.test(x.name) || m.test(x.desc) || m.test(x.by)));
    shown.forEach((x, i) => {
      const on = x.id === st.sel;
      const [txt, tone] = stateOf(x);
      const row = el('div', { class: `g-ex-row${on ? ' is-on' : ''}`, style: { animationDelay: `${i * 50}ms` } },
        el('button', { type: 'button', role: 'option', 'aria-selected': String(on), class: 'g-ex-pick', title: x.review ? `${x.name}: an update waits for your review` : x.name, onclick: () => pick(x.id) },
          el('span', { class: `g-ex-av ${x.builtin ? 'is-acc' : 'is-acc2'}`, 'aria-hidden': 'true' }, Kit.icon(x.builtin ? 'shield' : 'spark', 18)),
          el('span', { class: 'g-grow' }, el('b', { text: x.name }), el('span', { class: 'g-cap', text: `${x.version}, ${x.builtin ? 'built in' : 'added by you'}` })),
          el('span', { class: `g-ex-chip ${tone}`, text: txt })),
        sw(x.on && !x.review, `Turn ${x.name} ${x.on ? 'off' : 'on'}`, (v) => setOn(x, v), x.review || x.bare));
      listBox.append(row);
    });
    if (!shown.length) listBox.append(el('p', { class: 'g-cap g-ex-none', text: 'No extension matches this search and filter.' }));
    countTxt.textContent = `${plural(st.items.length, 'extension', 'extensions')}, ${st.items.filter((x) => x.on && !x.review).length} on`;
    showCount.textContent = `${shown.length} of ${st.items.length} shown`;
  }

  // ---------- Centre: the extension ----------
  const nameH = el('h1');
  const verTxt = el('p', { class: 'g-cap' });
  const descTxt = el('p');
  const byTxt = el('p', { class: 'g-cap' });
  const allowBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => allow() });
  const declineBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => decline() }, Kit.icon('x', 16), 'Keep the old version');
  const runBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => run() }, Kit.icon('play', 16), 'Run now');
  const removeBtn = el('button', { type: 'button', class: 'g-btn is-text is-danger', onclick: () => remove() }, Kit.icon('trash', 16), 'Remove');
  const folderBtn = el('button', { type: 'button', class: 'g-ibtn', title: 'Show its folder', 'aria-label': 'Show its folder', onclick: () => { const x = selected(); if (x && x.folder) api.show(x.id); } }, Kit.icon('folder', 18));
  const head = el('div', { class: 'g-ex-head' },
    el('span', { class: 'g-ex-big', 'aria-hidden': 'true' }, Kit.icon('spark', 30)),
    el('div', { class: 'g-grow' }, nameH, verTxt, descTxt, byTxt),
    el('div', { class: 'g-ex-acts' }, allowBtn, declineBtn, runBtn, folderBtn, removeBtn));
  const reviewBox = el('p', { class: 'g-ex-review', role: 'status' }, Kit.icon('warn', 18), el('span'));
  const permCount = el('span', { class: 'g-cap' });
  const permList = el('ul', { class: 'g-ex-perms' });
  const permCard = el('section', { class: 'g-ex-card' }, el('div', { class: 'g-ex-chead' }, el('h3', { text: 'Permissions' }), el('span', { class: 'g-spacer' }), permCount), reviewBox, permList);
  const neverCard = el('section', { class: 'g-ex-card g-ex-never' },
    el('span', { class: 'g-ex-av is-ok', 'aria-hidden': 'true' }, Kit.icon('shield', 18)),
    el('div', { class: 'g-grow' }, el('b', { text: 'Never sent to any extension' }),
      el('span', { class: 'g-cap', text: 'Printer access codes, cloud sign-in tokens, Wi-Fi passwords and the serial numbers of your printers. A manifest that asks for one is refused.' })));
  const answerHead = el('div', { class: 'g-ex-chead' }, el('h3', { text: 'Last answer' }), el('span', { class: 'g-spacer' }));
  const answerMsg = el('p', { class: 'g-ex-msg' });
  const answerPre = el('pre', { class: 'g-ex-pre' });
  const answerCard = el('section', { class: 'g-ex-card g-ex-answer', hidden: true, role: 'status' }, answerHead, answerMsg, answerPre,
    el('p', { class: 'g-cap', text: 'Changes an extension answers with are checked against its permissions and shown here. They are not written into the project yet.' }));
  const emptyCard = el('div', { class: 'g-ex-empty' }, Kit.icon('spark', 40), el('b', { text: 'Pick an extension' }), el('span', { class: 'g-cap', text: 'Or install one from a .bsgx package.' }));
  const detail = el('div', { class: 'g-ex-detail' }, head, permCard, neverCard, answerCard);
  const centre = el('main', { class: 'g-glass g-ex-centre', dataset: { g: 'card' } }, emptyCard, detail);

  function drawDetail() {
    const x = selected();
    emptyCard.hidden = !!x;
    detail.hidden = !x;
    if (!x) return;
    head.querySelector('.g-ex-big').replaceChildren(Kit.icon(x.builtin ? 'shield' : 'spark', 30));
    head.querySelector('.g-ex-big').classList.toggle('is-acc2', !x.builtin);
    nameH.textContent = x.name;
    verTxt.textContent = x.review ? `Version ${x.version}, update to ${x.pending.version} waits for you` : `Version ${x.version}${x.runs ? `, run ${plural(x.runs, 'time', 'times')}` : ''}`;
    descTxt.textContent = x.desc;
    byTxt.textContent = x.by;
    allowBtn.hidden = declineBtn.hidden = !x.review;
    if (x.review) allowBtn.replaceChildren(Kit.icon('check', 16), `Allow ${x.pending.version}`);
    runBtn.hidden = x.review;
    runBtn.disabled = !!st.busy || x.bare;
    runBtn.classList.toggle('is-busy', st.busy === x.id);
    removeBtn.hidden = x.builtin;
    folderBtn.hidden = x.builtin;
    const perms = x.review ? x.pending.permissions : x.manifest.permissions || [];
    permCount.textContent = plural(perms.length, 'permission', 'permissions');
    reviewBox.hidden = !x.review;
    if (x.review) reviewBox.lastChild.textContent = `Version ${x.pending.version} asks for ${plural(x.added.length, 'new permission', 'new permissions')}. It will not run until you allow it.`;
    permList.textContent = '';
    perms.forEach((p, i) => {
      const d = E.describe(p);
      const fresh = x.added.includes(p);
      permList.append(el('li', { class: `g-ex-perm${fresh ? ' is-new' : ''}`, style: { animationDelay: `${i * 60}ms` } },
        el('span', { class: `g-ex-av ${d.net ? 'is-warn' : d.write ? 'is-acc2' : 'is-acc'}`, 'aria-hidden': 'true' }, Kit.icon(d.net ? 'globe' : d.write ? 'edit' : 'eye', 16)),
        el('span', { class: 'g-grow' }, el('b', { text: d.label || p }),
          el('span', { class: 'g-cap', text: fresh ? `${d.detail}. New in ${x.pending.version}` : d.net ? `${d.detail}. This app cannot block the network for a program, so this is the author's word.` : d.detail })),
        sw(fresh ? false : !!x.perms[p], d.label || p, (v) => setPerm(x, p, v), fresh)));
    });
    if (!perms.length) permList.append(el('li', { class: 'g-cap', text: 'This extension asks for nothing, so it gets no data from the app.' }));
    const show = st.last && st.last.id === x.id ? st.last : null;
    answerCard.hidden = !show;
    if (show) {
      answerCard.classList.toggle('is-bad', !show.ok);
      answerMsg.textContent = show.ok ? `${show.result.message || 'Done.'} (${show.ms} ms)` : show.reason;
      const shown = show.ok ? Object.assign({}, show.result) : null;
      if (shown && shown.changes) shown.changes = Object.fromEntries(Object.entries(shown.changes).map(([k, v]) => [k, show.refused.includes(k) ? '(refused: its permission is off)' : v]));
      answerPre.hidden = !shown;
      answerPre.textContent = shown ? JSON.stringify(shown, null, 2) : '';
    }
    drawManifest();
  }

  // ---------- Right: manifest, limits and the process log ----------
  const validChip = el('span', { class: 'g-ex-chip is-ok' }, Kit.icon('check', 14), 'Valid');
  const kvBox = el('dl', { class: 'g-ex-kv' });
  const tlIn = el('input', { type: 'range', class: 'g-range', min: String(E.LIMITS.callSeconds.min), max: String(E.LIMITS.callSeconds.max), step: '1', 'aria-label': 'Time limit per call' });
  const tlOut = el('b');
  const alIn = el('input', { type: 'range', class: 'g-range', min: '0', max: '8', step: '1', 'aria-label': 'Answer size limit' });
  const alOut = el('b');
  tlIn.addEventListener('input', () => { tlOut.textContent = `${tlIn.value} s`; });
  alIn.addEventListener('input', () => { alOut.textContent = E.size(st.sizes[Number(alIn.value)] * 1024); });
  tlIn.addEventListener('change', () => setLimits());
  alIn.addEventListener('change', () => setLimits());
  const manCard = el('section', { class: 'g-ex-card' },
    el('div', { class: 'g-ex-chead' }, el('h3', { text: 'Manifest and limits' }), el('span', { class: 'g-spacer' }), validChip),
    kvBox,
    el('div', { class: 'g-ex-lim' }, el('div', { class: 'g-ex-limhead' }, el('span', { text: 'Time limit per call' }), tlOut), tlIn,
      el('span', { class: 'g-cap', text: `Calls that run longer are stopped. Default from the app: ${E.LIMITS.callSeconds.def} s.` })),
    el('div', { class: 'g-ex-lim' }, el('div', { class: 'g-ex-limhead' }, el('span', { text: 'Answer size limit' }), alOut), alIn,
      el('span', { class: 'g-cap', text: `Larger answers are refused, not cut. Default from the app: ${E.size(E.LIMITS.answerKB.def * 1024)}.` })));
  const runState = el('span', { class: 'g-ex-chip', text: 'Idle' });
  const logFind = Kit.search({ label: 'Search the log', placeholder: 'Search the log', onChange: () => drawLog() });
  const logList = el('ol', { class: 'g-ex-log', 'aria-live': 'polite' });
  const logCard = el('section', { class: 'g-ex-card g-ex-logcard' },
    el('div', { class: 'g-ex-chead' }, el('h3', { text: 'Process log' }), el('span', { class: 'g-spacer' }), runState), logFind.el, logList);
  const right = el('aside', { class: 'g-glass g-ex-right', dataset: { g: 'panel' } }, manCard, logCard);

  function drawManifest() {
    const x = selected();
    if (!x) { kvBox.textContent = ''; return; }
    const m = x.review ? x.pending : x.manifest;
    const lim = x.limits;
    const kv = [['manifest', String(m.manifest)], ['id', m.id], ['version', m.version], ['protocol', m.protocol], ['run', x.builtin ? 'built into the app' : m.run],
      ['limits', m.limits ? `callSeconds ${m.limits.callSeconds ?? 'app'}, answerKB ${m.limits.answerKB ?? 'app'}` : 'from the app'], ['permissions', String((m.permissions || []).length)], ['this call', `${lim.callSeconds} s, ${E.size(lim.answerKB * 1024)}`]];
    kvBox.textContent = '';
    for (const [k, v] of kv) kvBox.append(el('dt', { text: k }), el('dd', { text: v }));
  }
  function drawLimits() {
    tlIn.value = String(st.app.callSeconds);
    tlOut.textContent = `${st.app.callSeconds} s`;
    alIn.value = String(Math.max(0, st.sizes.indexOf(st.app.answerKB)));
    alOut.textContent = E.size(st.app.answerKB * 1024);
  }
  function drawLog() {
    const m = logFind.matcher();
    logList.textContent = '';
    const shown = st.log.filter((l) => m.empty || m.test(l.text));
    for (const l of shown.slice(0, 120)) logList.append(el('li', { class: `g-ex-line${l.kind ? ` is-${l.kind}` : ''}` }, el('time', { text: l.at }), el('span', { text: l.text })));
    if (!shown.length) logList.append(el('li', { class: 'g-cap', text: st.log.length ? 'No log line matches this search.' : 'Nothing has run yet.' }));
    runState.textContent = st.busy ? 'Running' : 'Idle';
    runState.classList.toggle('is-acc', !!st.busy);
  }

  // A package dropped anywhere on the page is installed, after the same checks as Install from file.
  root.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); root.classList.add('is-over'); } });
  root.addEventListener('dragleave', (e) => { if (e.target === root) root.classList.remove('is-over'); });
  root.addEventListener('drop', async (e) => {
    if (!e.dataTransfer || !e.dataTransfer.files.length) return;
    e.preventDefault();
    root.classList.remove('is-over');
    for (const p of api.droppedPaths(e.dataTransfer.files)) await install(p);
  });
  root.append(el('div', { class: 'g-ex-grid' }, left, centre, right));

  // ---------- Actions ----------
  async function load(focus) {
    const r = await api.list();
    Object.assign(st, { items: r.items, app: r.app, log: r.log, sizes: r.sizes || st.sizes });
    if (focus) st.sel = focus;
    if (!selected()) st.sel = (st.items.find((x) => x.review) || st.items[0] || {}).id || '';
    drawList(); drawDetail(); drawLimits(); drawLog();
    return st;
  }
  function pick(id) { st.sel = id; drawList(); drawDetail(); }
  async function setOn(x, v) {
    const r = await api.on(x.id, v);
    if (r && r.message) Kit.toast(r.message, { error: !r.ok });
    await load();
  }
  async function setPerm(x, p, v) { await api.perm(x.id, p, v); await load(); }
  async function setLimits() {
    await api.limits({ callSeconds: Number(tlIn.value), answerKB: st.sizes[Number(alIn.value)] });
    await load();
  }
  async function install(file) {
    const r = await api.install(file || '');
    if (!r || r.cancelled) return r;
    if (r.refused) { await load(); refusedDialog(r); return r; }
    Kit.toast(r.message, { error: !r.ok });
    await load(r.id);
    if (r.ok && motion()) { const b = centre.querySelector('.g-ex-big'); b.classList.remove('is-pop'); void b.offsetWidth; b.classList.add('is-pop'); }
    return r;
  }
  function refusedDialog(r) {
    return Kit.dialog({ title: 'Install refused', alarm: true,
      body: [el('p', { class: 'g-cap', text: `${r.name}. Nothing was installed or run.` }),
        el('ul', { class: 'g-ex-refused' }, ...r.problems.map((p) => el('li', {}, Kit.icon('x', 16), el('span', { text: p }))))],
      actions: [{ label: 'Close', value: true, kind: 'filled' }] });
  }
  async function allow() {
    const x = selected();
    if (!x || !x.review) return;
    const r = await api.allow(x.id);
    Kit.toast(r.message, { error: !r.ok });
    if (r.ok && motion()) { const b = allowBtn.getBoundingClientRect(); Kit.celebrate(b.left + b.width / 2, b.top + b.height / 2); }
    await load(x.id);
  }
  async function decline() {
    const x = selected();
    if (!x || !x.review) return;
    await api.decline(x.id);
    Kit.toast(`${x.name} stays at ${x.version}. The update was set aside.`);
    await load(x.id);
  }
  async function remove() {
    const x = selected();
    if (!x || x.builtin) return;
    const go = await Kit.confirmTwoKey({ title: `Remove ${x.name}?`, body: 'Its program, its folder and its permission choices are deleted. You can install it again from its package.', confirmLabel: 'Slide to remove the extension' });
    if (!go) return;
    await api.remove(x.id);
    Kit.toast(`${x.name} is removed.`);
    st.sel = '';
    await load();
  }
  // What the app knows right now, in the shapes extensions read. The main side sends only the parts
  // the extension's allowed permissions cover, and removes every secret first.
  function appData() {
    const data = {};
    try {
      const s = ui.plate && ui.plate.snapshotProject && ui.plate.snapshotProject();
      if (s && (s.all || []).length) {
        const title = (ui.project && ui.project() && ui.project().title) || 'Untitled project';
        data.project = { file: title, plates: (s.plates || []).map((id, i) => ({ name: (s.settings && s.settings[id] && s.settings[id].name) || `Plate ${i + 1}`, objects: s.all.filter((o) => o.plate === id).map((o) => o.name) })) };
      }
    } catch { /* no project open */ }
    try {
      const sum = ui.previewPage && ui.previewPage.summary && ui.previewPage.summary();
      if (sum && (sum.inks || []).length) data.usage = { slots: sum.inks.map((k, i) => ({ slot: k.slot || i + 1, grams: Number(k.grams) || 0, metres: Number(k.metres || k.meters) || 0 })) };
      else if (sum && sum.grams) data.usage = { slots: [{ slot: 1, grams: Number(sum.grams) || 0 }] };
    } catch { /* nothing sliced */ }
    try {
      const p = ui.selectedPrinter && ui.selectedPrinter();
      if (p) data.printer = { name: p.name || '', model: p.model || '' };
    } catch { /* no printer */ }
    return data;
  }
  async function run() {
    const x = selected();
    if (!x || st.busy) return;
    st.busy = x.id;
    drawDetail(); drawLog();
    let r;
    try { r = await api.run(x.id, appData()); } finally { st.busy = ''; }
    st.last = Object.assign({ id: x.id }, r);
    if (!r.ok) Kit.toast(r.reason, { error: true });
    else if (r.refused && r.refused.length) Kit.toast(`${r.result.message || 'Done.'} ${plural(r.refused.length, 'change was', 'changes were')} refused because its permission is off.`);
    await load(x.id);
    return r;
  }
  async function starter() {
    const r = await api.starter();
    if (r && r.ok) Kit.toast('Saved a starter package. Install it from file to try it.');
    await load();
  }

  ui.extensions = { load, pick, install, allow, decline, run, remove, state: () => st, appData };
  ui.addCommand({ label: 'Extensions', run: () => ui.showWorkspace('extensions') });
  ui.addCommand({ label: 'Install an extension from file', run: () => { ui.showWorkspace('extensions'); install(); } });
  load();
})();
