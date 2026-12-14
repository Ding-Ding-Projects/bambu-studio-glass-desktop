// Choosing a build machine. A build job runs on a self-hosted runner only when one is online, idle and
// carries every label the job asks for; otherwise it goes to a pinned GitHub-hosted image, and a
// pull_request on a public repository never runs on a self-hosted runner. This page reads the runner
// list that `gh api .../actions/runners` prints (a sample, pasted text or a saved file), shows the
// choice live for each trigger and job, and saves a workflow file that makes the same choice at run
// time. It never calls GitHub, and a dispatch here is only ever a preview.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const R = window.BSG_RUNNERS;
  const api = window.bsg && window.bsg.runners;
  const root = document.getElementById('ws-runners');
  if (!root || !R) return;
  root.classList.add('g-rn');
  const el = (tag, attrs, ...kids) => Kit.el(tag, attrs, ...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false));
  const put = (node, ...kids) => { node.replaceChildren(...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false)); return node; };
  const call = async (p) => { const r = await p; if (!r.ok) throw new Error(r.error); return r.v; };
  const motion = () => document.body.classList.contains('bsg-anim');

  const st = { source: 'sample', runners: R.parse(R.SAMPLE), from: `Sample read at ${R.READ_AT}, ${R.SAMPLE.runners.length} runners`, off: new Set(), trigger: 'push', job: 'build-installer', publicRepo: true, sent: '', paste: false, err: '' };
  const live = () => st.runners.map((r) => (st.off.has(r.name) ? { ...r, online: false } : r));

  // ================= Header =================
  const head = el('header', { class: 'g-glass g-rn-head', dataset: { g: 'card' } },
    el('span', { class: 'g-rn-tile' }, Kit.icon('branch', 24)),
    el('div', { class: 'g-rn-titles' },
      el('h2', {}, 'Choosing a build machine'),
      el('p', { class: 'g-cap', text: 'Each job runs on a free self-hosted runner with every label it asks for, otherwise on a pinned hosted image. Nothing here calls GitHub.' })),
    el('span', { class: 'g-rn-chip is-acc' }, Kit.icon('shield', 14), 'Live runner selection'));

  // ================= Inventory =================
  const srcSeg = el('div', { class: 'g-seg', role: 'group', 'aria-label': 'Runner list' });
  const find = Kit.search({ label: 'runners', placeholder: 'Search runners and labels', onChange: () => drawRunners() });
  const list = el('div', { class: 'g-rn-list', role: 'list' });
  const fromLine = el('p', { class: 'g-cap g-rn-from' });
  const pasteBox = el('textarea', { class: 'g-rn-paste', rows: '5', spellcheck: 'false', 'aria-label': 'Runner list as gh api prints it', placeholder: 'Paste what the gh api command prints' });
  const readLabel = 'Read this list';
  const readBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => readPaste() }, Kit.icon('check', 16), el('span', { text: readLabel }));
  const openLabel = 'Open a saved list';
  const openBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => openFile() }, Kit.icon('folder', 16), el('span', { text: openLabel }));
  const errLine = el('p', { class: 'g-rn-err', role: 'alert' });
  const pasteArea = el('div', { class: 'g-rn-pastearea' }, pasteBox, el('div', { class: 'g-rn-actions' }, readBtn, openBtn), errLine);
  const copyCmd = el('button', { type: 'button', class: 'g-btn is-icon is-text', 'aria-label': 'Copy the command', title: 'Copy the command', onclick: () => copy(R.COMMAND, 'Command copied. Run it in a terminal signed in to GitHub.') }, Kit.icon('copy', 16));
  const invCard = el('section', { class: 'g-glass g-rn-card', dataset: { g: 'card' } },
    el('div', { class: 'g-rn-cardhead' }, el('h3', { text: 'Self-hosted runner inventory' }), el('span', { class: 'g-spacer' }), srcSeg),
    el('div', { class: 'g-rn-cmd' }, el('span', { class: 'g-rn-prompt', text: '$' }), el('code', { text: R.COMMAND }), copyCmd),
    fromLine, pasteArea, find.el,
    el('div', { class: 'g-rn-thead' }, el('span', { text: 'Runner and labels' }), el('span', { text: 'State' }), el('span', { text: 'Capacity' }), el('span', { text: 'Online' })),
    list,
    el('p', { class: 'g-cap g-rn-note', text: 'The Online switches only change this preview, to see where a job would go if a runner went down.' }));

  // ================= Decision =================
  const trigSel = el('select', { 'aria-label': 'Trigger' }, R.TRIGGERS.map((t) => el('option', { value: t.value, text: t.label })));
  trigSel.addEventListener('change', () => { st.trigger = trigSel.value; st.sent = ''; drawDecision(true); });
  const jobSel = el('select', { 'aria-label': 'Job' }, R.JOBS.map((j) => el('option', { value: j.value, text: j.value })));
  jobSel.addEventListener('change', () => { st.job = jobSel.value; st.sent = ''; drawDecision(true); drawRunners(); drawWorkflow(); });
  const pubSw = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Public repository' });
  pubSw.addEventListener('change', () => { st.publicRepo = pubSw.checked; st.sent = ''; drawDecision(true); });
  const runsOn = el('code', { class: 'g-rn-runson' });
  const flow = el('div', { class: 'g-rn-flow' });
  const why = el('div', { class: 'g-rn-why', role: 'status', 'aria-live': 'polite' });
  const rules = el('ul', { class: 'g-rn-rules' });
  const sendLabel = 'Dispatch sample job';
  const sendBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => dispatch() }, Kit.icon('play', 18), el('span', { text: sendLabel }));
  const sentLine = el('p', { class: 'g-rn-sent', 'aria-live': 'polite' });
  const decCard = el('section', { class: 'g-glass g-rn-card g-rn-dec', dataset: { g: 'card' } },
    el('div', { class: 'g-rn-cardhead' }, el('h3', { text: 'Where this job runs' }), el('span', { class: 'g-cap', text: 'Decided from the inventory' })),
    el('div', { class: 'g-rn-pickers' },
      el('label', { class: 'g-rn-field' }, el('span', { class: 'g-cap', text: 'Trigger' }), trigSel),
      el('label', { class: 'g-rn-field' }, el('span', { class: 'g-cap', text: 'Job' }), jobSel)),
    el('label', { class: 'g-rn-swrow' }, el('span', { class: 'g-switch' }, pubSw, el('span')), el('span', { class: 'g-rn-btext' }, el('span', { text: 'Public repository' }), el('span', { class: 'g-cap', text: 'Forks can open pull requests on a public repository' }))),
    el('div', { class: 'g-rn-jobline' }, el('strong', { class: 'g-rn-jobname' }), runsOn),
    flow, why, rules,
    el('div', { class: 'g-rn-actions' }, sendBtn), sentLine);

  // ================= Workflow =================
  const pre = el('pre', { class: 'g-rn-yaml', tabindex: '0', 'aria-label': 'Workflow file' });
  const saveLabel = 'Save workflow file';
  const saveBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => saveWorkflow() }, Kit.icon('download', 16), el('span', { text: saveLabel }));
  const copyLabel = 'Copy';
  const copyBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => copy(R.workflow(st.job), 'Workflow copied.') }, Kit.icon('copy', 16), el('span', { text: copyLabel }));
  const wfCard = el('section', { class: 'g-glass g-rn-card', dataset: { g: 'card' } },
    el('div', { class: 'g-rn-cardhead' }, el('h3', { text: 'The same choice at run time' }), el('span', { class: 'g-spacer' }), el('span', { class: 'g-rn-chip' }, Kit.icon('file', 12), 'Workflow file')),
    el('p', { class: 'g-cap g-rn-note', text: 'A small pick job reads the runner list with a read-only token, then the job runs where it chose. Without the token it runs on the hosted image.' }),
    pre, el('div', { class: 'g-rn-actions' }, saveBtn, copyBtn));

  root.append(head, el('div', { class: 'g-rn-cols' },
    el('div', { class: 'g-rn-main' }, invCard),
    el('aside', { class: 'g-rn-side' }, decCard, wfCard)));

  // ================= Drawing =================
  function drawSource() {
    put(srcSeg, [['sample', 'Sample'], ['mine', 'My runners']].map(([v, t]) => el('button', { type: 'button', 'aria-pressed': String(st.source === v), onclick: () => setSource(v) }, st.source === v ? Kit.icon('check', 14) : null, t)));
    pasteArea.hidden = st.source !== 'mine';
    fromLine.textContent = st.from;
    errLine.textContent = st.err; errLine.hidden = !st.err;
    openBtn.disabled = !api;
  }
  function drawRunners() {
    const need = (R.JOBS.find((j) => j.value === st.job) || R.JOBS[0]).labels;
    const d = R.decide(live(), st.trigger, st.job, { publicRepo: st.publicRepo });
    const m = find.matcher();
    const rows = live().filter((r) => m.test(`${r.name} ${r.plat} ${r.labels.join(' ')}`));
    put(list, rows.length ? rows.map((r, i) => {
      const state = R.stateOf(r);
      const picked = d.runner && d.runner.name === r.name;
      const sw = el('input', { type: 'checkbox', role: 'switch', 'aria-label': `${r.name} online` });
      sw.checked = r.online;
      sw.disabled = !st.runners.find((x) => x.name === r.name).online;
      sw.addEventListener('change', () => { if (sw.checked) st.off.delete(r.name); else st.off.add(r.name); st.sent = ''; drawRunners(); drawDecision(true); });
      return el('div', { class: `g-rn-row ${picked ? 'is-picked' : ''} is-${state.toLowerCase()}`, role: 'listitem', style: { animationDelay: `${i * 60}ms` } },
        el('span', { class: 'g-rn-who' },
          el('span', { class: 'g-rn-name' }, el('strong', { text: r.name }), picked ? el('span', { class: 'g-rn-chip is-acc' }, Kit.icon('check', 12), 'Chosen') : null),
          el('span', { class: 'g-cap', text: `${r.plat}, ${r.access}` }),
          el('span', { class: 'g-rn-labels' }, r.labels.map((l) => el('span', { class: `g-rn-label ${need.some((n) => n.toLowerCase() === l.toLowerCase()) ? 'is-need' : ''}`, text: l })))),
        el('span', { class: 'g-rn-state' }, el('span', { class: 'g-rn-dot' }), state),
        el('span', { class: 'g-rn-cap' }, el('span', { class: 'g-rn-captrack' }, el('span', { class: 'g-rn-capfill', style: { width: !r.online ? '0%' : r.busy ? '100%' : '8%' } })),
          el('span', { class: 'g-cap', text: !r.online ? 'Not reachable' : r.busy ? '1 of 1 slot in use' : '0 of 1 slot in use' })),
        el('span', { class: 'g-switch' }, sw, el('span')));
    }) : el('p', { class: 'g-cap', text: 'No runner matches this search.' }));
  }
  function drawDecision(animate) {
    const d = R.decide(live(), st.trigger, st.job, { publicRepo: st.publicRepo });
    trigSel.value = st.trigger; jobSel.value = st.job; pubSw.checked = st.publicRepo;
    decCard.querySelector('.g-rn-jobname').textContent = d.job;
    runsOn.textContent = `runs-on: ${d.where === 'self' ? d.need.slice(1).join(', ') : R.HOSTED.name}`;
    const node = (on, icon, label, name, cap) => el('div', { class: `g-rn-node ${on ? 'is-on' : ''}` },
      el('span', { class: 'g-rn-nic' }, Kit.icon(icon, 18)),
      el('span', { class: 'g-rn-btext' }, el('span', { class: 'g-cap', text: label }), el('strong', { text: name }), el('span', { class: 'g-cap', text: cap })));
    put(flow,
      el('span', { class: 'g-rn-src' }, Kit.icon('branch', 16), el('span', { text: st.trigger })),
      el('span', { class: `g-rn-wires is-${d.where}` }, el('span', { class: 'g-rn-wire is-a' }), el('span', { class: 'g-rn-wire is-b' })),
      el('span', { class: 'g-rn-nodes' },
        node(d.where === 'self', 'disk', 'Self-hosted', d.runner ? d.runner.name : 'none free', d.runner ? 'Chosen from the live inventory' : 'Skipped for this job'),
        node(d.where === 'hosted', 'cloud', 'GitHub-hosted, pinned', R.HOSTED.name, `Image ${R.HOSTED.image}, pinned`)));
    why.className = `g-rn-why ${d.fork ? 'is-warn' : ''}`;
    put(why, Kit.icon(d.fork ? 'warn' : 'info', 16), el('span', { text: d.reason }));
    if (animate && d.fork && motion()) { why.classList.remove('g-rn-shake'); void why.offsetWidth; why.classList.add('g-rn-shake'); }
    put(rules, d.rules.map((r) => el('li', { class: r.warn ? 'is-warn' : 'is-ok' }, Kit.icon(r.warn ? 'warn' : 'check', 14), el('span', { text: r.text }))));
    sentLine.textContent = st.sent;
    sentLine.classList.toggle('is-on', !!st.sent);
  }
  function drawWorkflow() { pre.textContent = R.workflow(st.job); saveBtn.disabled = !api; }

  // ================= Actions =================
  function setSource(v) {
    st.source = v; st.err = ''; st.off = new Set(); st.sent = '';
    if (v === 'sample') { st.runners = R.parse(R.SAMPLE); st.from = `Sample read at ${R.READ_AT}, ${R.SAMPLE.runners.length} runners`; }
    else if (!st.mine) { st.runners = []; st.from = 'Paste the list the command prints, or open one you saved. It stays on this computer.'; }
    else { st.runners = st.mine.runners; st.from = st.mine.from; }
    drawAll();
  }
  function useList(text, from) {
    try {
      const runners = R.parse(text);
      st.mine = { runners, from: `${from}, ${runners.length} runner${runners.length === 1 ? '' : 's'}` };
      st.runners = runners; st.from = st.mine.from; st.err = ''; st.off = new Set(); st.sent = '';
    } catch (e) { st.err = e.message; }
    drawAll();
  }
  function readPaste() { useList(pasteBox.value, `Pasted at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}`); }
  async function openFile() {
    if (!api) return;
    try { const r = await call(api.open()); if (r) useList(r.text, `Read from ${r.name}`); } catch (e) { st.err = e.message; drawSource(); }
  }
  function dispatch() {
    const d = R.decide(live(), st.trigger, st.job, { publicRepo: st.publicRepo });
    st.sent = `Sample dispatch of ${d.job} to ${d.runner ? d.runner.name : R.HOSTED.name}. Nothing was queued.`;
    drawDecision(false);
    if (motion()) { const n = flow.querySelector('.g-rn-node.is-on'); if (n) { n.classList.remove('g-rn-burst'); void n.offsetWidth; n.classList.add('g-rn-burst'); } }
  }
  async function copy(text, done) {
    try { await navigator.clipboard.writeText(text); Kit.toast(done); } catch { Kit.toast('That could not be copied.', { error: true }); }
  }
  async function saveWorkflow() {
    if (!api) return;
    try { const r = await call(api.saveWorkflow(R.workflow(st.job), st.job)); if (r.saved) Kit.toast(`${r.name} is saved. Add it under .github/workflows to use it.`); } catch (e) { Kit.toast(e.message, { error: true }); }
  }
  function drawAll() { drawSource(); drawRunners(); drawDecision(false); drawWorkflow(); }

  Kit.enhance(decCard);
  ui.runners = {
    load: () => drawAll(),
    set: (o) => { if (o.source && o.source !== st.source) setSource(o.source); const { source, ...rest } = o; Object.assign(st, rest); if (o.off) st.off = new Set(o.off); drawAll(); },
    paste: (text) => { pasteBox.value = text; readPaste(); },
    dispatch,
    state: () => ({ ...st, off: [...st.off], decision: R.decide(live(), st.trigger, st.job, { publicRepo: st.publicRepo }) }),
  };
  ui.onShow && ui.onShow('runners', () => drawAll());
  ui.addCommand && ui.addCommand({ label: 'Choosing a build machine', icon: 'branch', run: () => ui.showWorkspace('runners') });
  drawAll();
})();
