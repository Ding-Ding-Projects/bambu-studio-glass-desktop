// The Local models page: the model store with a fit verdict for each tag on this computer, what this
// computer has (graphics memory, system memory, disk for models), and a pull queue that Ollama works
// through one model at a time. Models already on this PC can be removed with two keys.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const el = Kit.el;
  const api = window.bsg && window.bsg.llm;
  const root = document.getElementById('ws-llm');
  if (!root || !api) return;

  const VERDICT = { runs: ['Runs well', 'is-ok'], limits: ['With limits', 'is-warn'], unlikely: ['Unlikely', 'is-bad'], unknown: ['Unknown', 'is-off'] };
  const FILTERS = [['all', 'All'], ['runs', 'Runs well'], ['limits', 'With limits'], ['unlikely', 'Unlikely'], ['unknown', 'Unknown']];
  const st = { v: null, filter: 'all', pick: {}, loaded: false, queue: [], running: null, done: false };
  const put = (node, ...kids) => { node.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false)); return node; };
  const motion = () => document.body.classList.contains('bsg-anim') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const size = (b) => (b == null ? '?' : b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`);
  const whole = (b) => `${Math.round(b / 1e9)} GB`;
  // Memory is counted the way Windows and nvidia-smi count it (1024 MB to a GB), so an 8 GB card reads 8 GB.
  const mem = (b) => `${Math.round(b / 2 ** 30)} GB`;
  const date = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const sw = (on, label, onChange) => {
    const input = el('input', { type: 'checkbox', role: 'switch', 'aria-label': label, checked: !!on });
    input.addEventListener('change', () => onChange(input.checked));
    return el('span', { class: 'g-switch' }, input, el('span'));
  };
  const live = () => st.v && !st.v.error;
  async function apply(r) {
    if (!r.ok) { Kit.toast(r.error, { error: true }); return false; }
    st.v = r; st.queue = r.queue; st.running = r.running; draw(); return true;
  }

  // ---------- Top ----------
  const top = el('section', { class: 'g-glass g-llm-top', dataset: { g: 'panel' } });
  function drawTop() {
    const v = st.v;
    const ok = live();
    const chip = !v ? ['Looking for Ollama', ''] : ok ? ['Runtime found, local API answering', 'is-ok'] : v.offline ? ['Runtime found, offline', 'is-warn'] : ['Ollama is not answering', 'is-bad'];
    top.replaceChildren();
    put(top,
      el('span', { class: 'g-llm-tile', 'aria-hidden': 'true' }, Kit.icon('cube', 26)),
      el('div', { class: 'g-llm-title' }, el('h1', { text: 'Local models' }),
        el('p', { class: 'g-cap', text: 'Ask about stringing, warping or a failed first layer without sending files anywhere. Models run through Ollama on this computer.' })),
      el('span', { class: `g-chip g-llm-rt ${chip[1]}`, title: v ? `Ollama at ${v.address}${v.version ? `, version ${v.version}` : ''}` : '' }, el('i', { class: 'g-llm-dot' }), chip[0]),
      el('label', { class: 'g-llm-off' }, el('span', { class: 'g-cap', text: 'Simulate offline' }), sw(v && v.offline, 'Simulate offline', async (on) => apply(await api.offline(on)))));
  }

  // ---------- Left: the model store ----------
  const store = el('section', { class: 'g-glass g-llm-store', dataset: { g: 'panel' } });
  const find = Kit.search({ label: 'Search the model store', placeholder: 'Search models', onChange: () => drawRows() });
  const rows = el('div', { class: 'g-llm-rows', role: 'list', 'aria-label': 'Model store' });
  const head = el('div', { class: 'g-llm-head' });
  const segBox = el('div', { class: 'g-seg g-llm-seg', role: 'group', 'aria-label': 'Fit on this computer' });
  store.append(head, el('div', { class: 'g-llm-tools' }, find.el, segBox), rows);
  // The tag a row shows: the one picked, else one queued, else one on this PC, else the largest that runs well.
  const chosen = (f) => f.tags.find((t) => t.tag === st.pick[f.id]) || f.tags.find((t) => inQueue(t.name)) || f.tags.find((t) => t.installed)
    || f.tags.filter((t) => t.verdict === 'runs' && t.size).pop() || f.tags[0];
  const inQueue = (name) => st.queue.some((q) => q.name === name && ['waiting', 'pulling'].includes(q.state));
  function drawStore() {
    const v = st.v;
    const shown = v.store.filter(match);
    head.replaceChildren(
      el('h2', { text: 'Model store' }),
      el('span', { class: 'g-cap g-grow', text: live() ? `Common Ollama library families, sizes as listed on ${date(v.refreshed)}` : `Offline. List from ${date(v.refreshed)}, marked stale. Installed models still run.` }),
      el('span', { class: 'g-cap', text: `${shown.length} of ${v.store.length} families shown` }));
    segBox.replaceChildren(...FILTERS.map(([id, t]) => el('button', { type: 'button', 'aria-pressed': String(st.filter === id), onclick: () => { st.filter = id; drawStore(); } }, st.filter === id ? Kit.icon('check', 14) : null, t)));
    drawRows();
  }
  function match(f) {
    const t = chosen(f);
    if (st.filter !== 'all' && t.verdict !== st.filter) return false;
    const m = find.matcher();
    return m.empty || m.test(`${f.id} ${f.about} ${t.name}`);
  }
  function drawRows() {
    const v = st.v;
    const shown = v.store.filter(match);
    rows.replaceChildren();
    if (!shown.length) { rows.append(el('p', { class: 'g-cap g-llm-none', text: 'No model matches this search and fit filter.' })); return; }
    shown.forEach((f, i) => {
      const t = chosen(f);
      const [word, cls] = VERDICT[t.verdict];
      const sel = el('select', { class: 'g-field', 'aria-label': `${f.id} size` }, f.tags.map((x) => el('option', { value: x.tag, selected: x.tag === t.tag, text: x.installed ? `${x.tag}, on this PC` : x.tag })));
      sel.addEventListener('change', () => { st.pick[f.id] = sel.value; drawStore(); });
      const q = inQueue(t.name);
      const btn = t.installed
        ? el('button', { type: 'button', class: 'g-btn is-tonal g-llm-act is-have', title: `Remove ${t.name} from this PC`, onclick: () => remove(t.name) }, Kit.icon('check', 16), 'On this PC')
        : q ? el('button', { type: 'button', class: 'g-btn is-tonal g-llm-act is-q', 'aria-pressed': 'true', title: 'Take it out of the queue', onclick: () => drop(t.name) }, Kit.icon('arrow', 16), 'Queued')
          : el('button', { type: 'button', class: 'g-btn is-tonal g-llm-act', disabled: !live(), title: live() ? `Add ${t.name} to the pull queue` : 'Ollama is not answering', onclick: () => add(t.name) }, Kit.icon('arrow', 16), 'Add');
      const row = el('div', { class: 'g-llm-row', role: 'listitem', title: t.why },
        el('span', { class: 'g-llm-ic', 'aria-hidden': 'true' }, Kit.icon(f.vision ? 'image' : 'cube', 20)),
        el('div', { class: 'g-llm-name' }, el('b', { text: f.id }), el('span', { class: 'g-cap', text: f.about })),
        el('div', { class: 'g-llm-tag' }, sel),
        el('span', { class: 'g-llm-size', text: size(t.size) }),
        el('span', { class: `g-chip g-llm-v ${cls}` }, el('i', { class: 'g-llm-dot' }), word),
        btn);
      row.style.setProperty('--i', i);
      rows.append(row);
    });
    Kit.enhance(rows);
  }

  // ---------- Right: this computer and the pull queue ----------
  const pc = el('section', { class: 'g-glass g-llm-pc', dataset: { g: 'panel' } });
  function bar(label, pct, val) {
    const i = el('i'); i.style.setProperty('--p', `${Math.max(0, Math.min(100, pct))}%`);
    return el('div', { class: 'g-llm-hw' }, el('span', { class: 'g-cap', text: label }), el('span', { class: 'g-llm-meter', role: 'img', 'aria-label': `${label}: ${val}` }, i), el('b', { text: val }));
  }
  function drawPc() {
    const m = st.v.machine;
    const used = (f, t) => (t ? (100 * (t - f)) / t : 0);
    pc.replaceChildren(el('h2', { text: 'This computer' }),
      m.gpu ? bar('Graphics memory', used(m.gpu.free, m.gpu.total), `${m.gpu.name}, ${mem(m.gpu.total)}`) : bar('Graphics memory', 0, 'No NVIDIA card found'),
      bar('System memory', used(m.ram.free, m.ram.total), `${mem(m.ram.total)}, ${mem(m.ram.free)} free`),
      m.disk.free != null ? bar('Model disk', used(m.disk.free, m.disk.total), `${whole(m.disk.free)} free`) : bar('Model disk', 0, 'Not known'),
      el('p', { class: 'g-cap', text: 'Fit verdicts come from measured memory and each tag\'s size, never from a model\'s name.' }));
  }
  const qbox = el('section', { class: 'g-glass g-llm-q', dataset: { g: 'panel' } });
  const qfind = Kit.search({ label: 'Search the pull queue', placeholder: 'Search the queue', onChange: () => drawQueue() });
  const qlist = el('ol', { class: 'g-llm-qlist', 'aria-label': 'Pull queue' });
  const qhead = el('div', { class: 'g-llm-head' });
  const qfoot = el('div', { class: 'g-llm-qfoot' });
  qbox.append(qhead, qfind.el, qlist, qfoot);
  const QWORD = { waiting: 'Waiting', pulling: 'Pulling', done: 'Pulled', failed: 'Failed', stopped: 'Stopped' };
  function drawQueue() {
    const waiting = st.queue.filter((q) => q.state === 'waiting').length;
    const active = st.queue.filter((q) => ['waiting', 'pulling'].includes(q.state)).length;
    qhead.replaceChildren(el('h2', { text: 'Pull queue' }), el('span', { class: 'g-grow' }), el('span', { class: 'g-cap', text: `${active} queued` }));
    const m = qfind.matcher();
    const shown = st.queue.filter((q) => m.empty || m.test(q.name));
    qlist.replaceChildren();
    if (!st.queue.length) qlist.append(el('li', { class: 'g-cap g-llm-none', text: 'Nothing queued here. Add a model from the store.' }));
    else if (!shown.length) qlist.append(el('li', { class: 'g-cap g-llm-none', text: 'Nothing matches this filter.' }));
    for (const q of shown) {
      const f = q.total ? q.completed / q.total : q.state === 'done' ? 1 : 0;
      const i = el('i'); i.style.transform = `scaleX(${f})`;
      const word = q.state === 'pulling' && q.total ? `${Math.round(f * 100)}%` : QWORD[q.state];
      qlist.append(el('li', { class: `g-llm-qi is-${q.state}` },
        el('div', { class: 'g-llm-qrow' }, el('code', { text: q.name }), el('span', { class: 'g-cap g-llm-qs', text: q.state === 'failed' || q.state === 'stopped' ? q.status : q.state === 'pulling' ? `${q.status}${q.total ? `, ${size(q.completed)} of ${size(q.total)}` : ''}` : '' }),
          el('span', { class: 'g-cap', text: word }),
          ['waiting', 'pulling'].includes(q.state) ? el('button', { type: 'button', class: 'g-btn is-icon g-llm-x', 'aria-label': q.state === 'pulling' ? `Stop pulling ${q.name}` : `Take ${q.name} out of the queue`, onclick: () => drop(q.name) }, Kit.icon('x', 14)) : null),
        el('span', { class: `g-llm-qbar${q.state === 'pulling' && !q.total ? ' is-flow' : ''}` }, i)));
    }
    const finished = st.queue.filter((q) => q.state === 'done').length;
    const label = st.running ? `Pulling ${active} model${active === 1 ? '' : 's'}` : waiting ? `Pull ${waiting} model${waiting === 1 ? '' : 's'}` : finished ? `Pulled ${finished} model${finished === 1 ? '' : 's'}` : 'Queue is empty';
    qfoot.replaceChildren(
      el('p', { class: 'g-cap', text: finished && !active ? 'Pulled into the local model folder. Run one with ollama run and its name.' : 'Batch pull only. Nothing is bought and there is no payment.' }),
      el('div', { class: 'g-llm-qbtns' },
        finished && !active ? el('button', { type: 'button', class: 'g-btn is-tonal', onclick: async () => { const r = await api.clear(); if (r.ok) { st.queue = r.queue; drawQueue(); } } }, Kit.icon('trash', 16), 'Clear finished') : null,
        el('button', { type: 'button', class: 'g-btn is-filled g-llm-pull', dataset: { g: 'cta' }, disabled: !waiting || !!st.running || !live(), onclick: pull }, Kit.icon(st.running ? 'refresh' : finished && !waiting ? 'check' : 'download', 18), label)));
  }

  // ---------- Acts ----------
  async function add(name) {
    const r = await api.add(name);
    if (!r.ok) return Kit.toast(r.error, { error: true });
    st.queue = r.queue; drawRows(); drawQueue();
  }
  async function drop(name) {
    const r = await api.drop(name);
    if (!r.ok) return Kit.toast(r.error, { error: true });
    st.queue = r.queue; st.running = r.running; drawRows(); drawQueue();
  }
  async function pull() {
    const r = await api.pull();
    if (!r.ok) return Kit.toast(r.error, { error: true });
    st.queue = r.queue; st.running = r.running; drawQueue();
    if (motion()) { const b = qfoot.querySelector('.g-llm-pull'); if (b) { b.classList.remove('is-go'); void b.offsetWidth; b.classList.add('is-go'); } }
  }
  async function remove(name) {
    const go = await Kit.confirmTwoKey({ title: `Remove ${name}?`, body: 'Ollama deletes this model from the models folder. Other models and your settings stay. Pulling it again downloads it again.', confirmLabel: 'Remove model' });
    if (!go) return;
    if (await apply(await api.remove(name))) Kit.toast(`${name} removed from this PC`);
  }
  api.onQueue((q) => {
    const wasRunning = st.running;
    st.queue = q.queue; st.running = q.running;
    if (st.v) { drawQueue(); if (!q.running && wasRunning) drawRows(); }
  });
  api.onChanged(async () => {
    const finishedOk = st.queue.some((q) => q.state === 'done');
    await load();
    if (finishedOk && !st.running && motion()) { const b = qfoot.querySelector('.g-llm-pull'); if (b) { const r = b.getBoundingClientRect(); Kit.celebrate(r.left + r.width / 2, r.top); } }
  });

  function draw() { drawTop(); if (!st.v) return; drawStore(); drawPc(); drawQueue(); }
  async function load(again) {
    const r = await api.state(again);
    st.loaded = true;
    await apply(r);
  }
  root.append(top, el('div', { class: 'g-llm-cols' }, store, el('div', { class: 'g-llm-side' }, pc, qbox)));
  drawTop();
  new MutationObserver(() => { if (!root.hidden && !st.loaded) load(); }).observe(root, { attributes: true, attributeFilter: ['hidden'] });
  if (!root.hidden) load();

  ui.llm = { state: () => st, load, add, drop, pull, remove, filter: (id) => { st.filter = id; drawStore(); }, pick: (fam, tag) => { st.pick[fam] = tag; drawStore(); }, search: (q) => { const i = find.el.querySelector('input'); i.value = q; i.dispatchEvent(new Event('input', { bubbles: true })); drawRows(); } };
  ui.addCommand({ label: 'Local models', run: () => ui.showWorkspace('llm') });
})();
