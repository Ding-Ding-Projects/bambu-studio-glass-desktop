// Project board. The roadmap of a repository folder on this computer as three columns: To do, In
// progress and Done. Cards come from ROADMAP.md; a ticked line is Done with when it was ticked and the
// commit that ticked it as proof. Start moves a card to In progress on this computer only, and Back to
// To do moves it back. Simulate a Projects limitation shows what happens where GitHub Projects does
// not work. Nothing is sent anywhere.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const api = window.bsg && window.bsg.board;
  const root = document.getElementById('ws-board');
  if (!root) return;
  root.classList.add('g-pb');
  const el = (tag, attrs, ...kids) => Kit.el(tag, attrs, ...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false));
  const put = (node, ...kids) => { node.replaceChildren(...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false)); return node; };
  const call = async (p) => { const r = await p; if (!r.ok) throw new Error(r.error); return r.v; };
  const motion = () => document.body.classList.contains('bsg-anim');
  const replay = (node, cls) => { if (!motion() || !node) return; node.classList.remove(cls); void node.offsetWidth; node.classList.add(cls); };
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const when = (s) => `${fmt.format(new Date(s * 1000)).replace(',', '')} Eastern`;

  const st = { data: null, started: {}, label: '', sim: false, busy: false, error: '', landed: '' };

  // ================= Header and repository line =================
  const find = Kit.search({ label: 'the board', placeholder: 'Search the board', onChange: () => drawCols() });
  const labelSel = el('select', { 'aria-label': 'Label' });
  labelSel.addEventListener('change', () => { st.label = labelSel.value; drawCols(); });
  const head = el('header', { class: 'g-glass g-pb-head', dataset: { g: 'card' } },
    el('span', { class: 'g-pb-tile' }, Kit.icon('branch', 24)),
    el('div', { class: 'g-pb-titles' }, el('h2', {}, 'Project board'),
      el('p', { class: 'g-cap', text: 'The roadmap as a board. Ticking a line in ROADMAP.md moves its card to Done with the commit as proof.' })),
    find.el, el('label', { class: 'g-pb-field' }, labelSel));
  const repoTitle = el('strong', { text: 'Glass desktop roadmap' });
  const repoCap = el('span', { class: 'g-cap' });
  const link = el('span', { class: 'g-pb-chip is-ok' });
  const count = el('span', { class: 'g-cap g-pb-count', role: 'status' });
  const readLabel = el('span', { text: 'Read again' });
  const readBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => load(false) }, Kit.icon('refresh', 16), readLabel);
  const pickLabel = el('span', { text: 'Read another folder' });
  const pickBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => load(true) }, Kit.icon('folder', 16), pickLabel);
  const repo = el('section', { class: 'g-glass g-pb-repo', dataset: { g: 'card' } },
    el('span', { class: 'g-pb-ric' }, Kit.icon('branch', 20)),
    el('div', { class: 'g-pb-rtext' }, repoTitle, repoCap), link, count, readBtn, pickBtn);

  // ================= Columns =================
  const COLS = [
    { id: 'todo', title: 'To do', icon: 'info', none: 'Every roadmap line is ticked.' },
    { id: 'doing', title: 'In progress', icon: 'refresh', none: 'Nothing started. Press Start on a card in To do.' },
    { id: 'done', title: 'Done', icon: 'check', none: 'Nothing is ticked yet.' },
  ];
  const colEls = Object.fromEntries(COLS.map((c, i) => {
    const n = el('span', { class: 'g-pb-chip' });
    const box = el('div', { class: 'g-pb-cards' });
    const sec = el('section', { class: `g-glass g-pb-col is-${c.id}`, dataset: { g: 'card' }, 'aria-label': c.title, style: { animationDelay: `${0.08 + i * 0.07}s` } },
      el('header', {}, el('span', { class: 'g-pb-cic' }, Kit.icon(c.icon, 16)), el('h3', { text: c.title }), n), box);
    return [c.id, { sec, n, box, def: c }];
  }));

  // ================= Side =================
  const simSw = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Simulate a Projects limitation' });
  simSw.addEventListener('change', () => { st.sim = simSw.checked; drawRepo(); drawSide(); if (st.sim) { replay(limit, 'g-pb-land'); Kit.toast('Simulated: GitHub Projects is off. The board carries on from ROADMAP.md.', { tone: 'warn' }); } });
  const limit = el('p', { class: 'g-pb-limit' }, Kit.icon('warn', 14), el('span', { text: 'Simulated: GitHub Projects is not available for this repository. In that case it is recorded once in HANDOFF.md, and the work carries on here from ROADMAP.md. Nothing was written.' }));
  const how = el('section', { class: 'g-glass g-pb-how', dataset: { g: 'card' } },
    el('h3', {}, Kit.icon('info', 16), 'How cards move'),
    el('ol', {}, [
      'A new unticked line in ROADMAP.md is a card in To do the next time the board is read.',
      'Start moves it to In progress on this computer. Back to To do moves it back.',
      'Ticking the line moves the card to Done, with when it was ticked and the commit that did it.',
    ].map((t, i) => el('li', { style: { animationDelay: `${0.25 + i * 0.08}s` } }, el('b', { text: String(i + 1) }), el('span', { text: t })))));
  const sim = el('section', { class: 'g-glass g-pb-sim', dataset: { g: 'card' } },
    el('div', { class: 'g-pb-simrow' },
      el('div', {}, el('h3', { text: 'Simulate a Projects limitation' }), el('p', { class: 'g-cap', text: 'Default off. Shows what happens where GitHub Projects does not work for this repository.' })),
      el('span', { class: 'g-switch' }, simSw, el('span'))),
    limit);

  Kit.enhance(head);
  root.append(head, repo, el('div', { class: 'g-pb-wrap' },
    el('div', { class: 'g-pb-cols' }, COLS.map((c) => colEls[c.id].sec)),
    el('aside', { class: 'g-pb-side' }, how, sim)));

  // ================= Drawing =================
  function drawLabels() {
    const d = st.data;
    const opts = [el('option', { value: '', text: 'Every label' })].concat(d ? d.labels.map((l) => el('option', { value: String(l.s), text: `${l.label}, ${l.n}` })) : []);
    put(labelSel, opts);
    if (![...labelSel.options].some((o) => o.value === st.label)) st.label = '';
    labelSel.value = st.label;
  }
  function drawRepo() {
    const d = st.data;
    repoCap.textContent = st.busy ? 'Reading ROADMAP.md and its history on this computer.' : st.error ? st.error
      : d ? `Linked to ${d.repo}, read from ROADMAP.md${d.head ? ` at commit ${d.head.slice(0, 7)}` : ''}. Last changed ${when(d.updated)}.` : 'Pick a repository folder with ROADMAP.md.';
    link.className = `g-pb-chip ${st.sim ? 'is-warn' : d ? 'is-ok' : ''}`;
    put(link, Kit.icon(st.sim ? 'warn' : 'check', 12), st.sim ? 'Projects off, board carries on' : d ? 'Linked' : 'Not read');
    count.textContent = d ? `${d.cards.length} cards` : '';
    readBtn.disabled = st.busy || !api || !d; pickBtn.disabled = st.busy || !api;
    root.classList.toggle('is-nopj', st.sim);
  }
  function card(c, col, i) {
    const started = st.started[c.key];
    const note = col === 'doing' ? `Started ${fmt.format(new Date(started)).replace(',', '')} Eastern on this computer` : c.added ? `Added ${when(c.added)}` : 'Added before the history was kept';
    const foot = c.done
      ? el('div', { class: 'g-pb-proof' },
        el('span', { class: 'g-pb-chip is-ok' }, Kit.icon('check', 12), `Completion ${c.at ? when(c.at) : 'not recorded'}`),
        c.proof ? el('span', { class: 'g-pb-chip is-acc', title: 'The commit that ticked this line' }, Kit.icon('shield', 12), `Remote proof ${c.proof.slice(0, 7)}`)
          : el('span', { class: 'g-pb-chip' }, Kit.icon('shield', 12), 'Ticked before the history was kept'))
      : el('div', { class: 'g-pb-go' },
        el('span', { class: 'g-cap', text: col === 'doing' ? 'In progress until its line is ticked' : 'Moves to In progress when the task starts' }),
        col === 'doing'
          ? el('button', { type: 'button', class: 'g-btn is-text', onclick: () => back(c) }, Kit.icon('refresh', 16), el('span', { text: 'Back to To do' }))
          : el('button', { type: 'button', class: 'g-btn is-tonal', dataset: { g: 'cta' }, onclick: () => start(c) }, Kit.icon('arrow', 16), el('span', { text: 'Start' })));
    return el('article', { class: `g-pb-card ${c.done ? 'is-done' : ''} ${col === 'doing' ? 'is-doing' : ''} ${st.landed === c.key ? 'g-pb-land' : ''}`, dataset: { key: c.key }, style: { animationDelay: `${0.12 + Math.min(i, 10) * 0.04}s` } },
      el('header', {}, el('p', { class: 'g-pb-t', text: c.text }), c.done ? el('span', { class: 'g-pb-ok', 'aria-label': 'Done' }, Kit.icon('check', 14)) : null),
      el('div', { class: 'g-pb-meta' }, el('span', { class: 'g-pb-chip' }, Kit.icon('branch', 12), c.label), el('span', { class: 'g-cap', text: note })),
      foot);
  }
  function drawCols() {
    const d = st.data;
    const m = find.matcher();
    const lists = { todo: [], doing: [], done: [] };
    for (const c of d ? d.cards : []) (c.done ? lists.done : st.started[c.key] ? lists.doing : lists.todo).push(c);
    lists.doing.sort((a, b) => st.started[b.key] - st.started[a.key]);
    lists.done.sort((a, b) => b.at - a.at);
    let shownAll = 0;
    for (const col of COLS) {
      const all = lists[col.id];
      const shown = all.filter((c) => (st.label === '' || String(c.s) === st.label) && m.test(`${c.text} ${c.label}`));
      shownAll += shown.length;
      const e = colEls[col.id];
      e.n.textContent = shown.length === all.length ? String(all.length) : `${shown.length} of ${all.length}`;
      put(e.box, shown.length ? shown.map((c, i) => card(c, col.id, i))
        : el('p', { class: 'g-cap g-pb-none', text: !d ? 'No board read yet.' : all.length ? 'No card here matches the search and label filter.' : col.none }));
    }
    root.classList.toggle('is-filtered', !!d && !shownAll);
    st.landed = '';
  }
  function drawSide() { simSw.checked = st.sim; limit.hidden = !st.sim; }
  function drawAll() { drawLabels(); drawRepo(); drawCols(); drawSide(); }

  // ================= Actions =================
  async function load(pick) {
    if (!api || st.busy) return;
    st.busy = true; st.error = ''; drawRepo();
    try {
      const d = await call(api.read(!!pick));
      if (d) { st.data = d; st.started = d.started || {}; }
    } catch (e) { st.error = e.message; Kit.toast(e.message, { error: true }); }
    st.busy = false; drawAll();
  }
  async function start(c) {
    try {
      st.started = await call(api.start(c.key)); st.landed = c.key; drawCols();
      Kit.toast('Moved to In progress on this computer.');
    } catch (e) { Kit.toast(e.message, { error: true }); }
  }
  async function back(c) {
    try {
      st.started = await call(api.back(c.key)); st.landed = c.key; drawCols();
      Kit.toast('Back in To do.');
    } catch (e) { Kit.toast(e.message, { error: true }); }
  }

  let first = true;
  ui.board = { load: () => load(false), start: (key) => { const c = st.data && st.data.cards.find((x) => x.key === key); return c ? start(c) : null; }, back: (key) => { const c = st.data && st.data.cards.find((x) => x.key === key); return c ? back(c) : null; }, set: (o) => { Object.assign(st, o); drawAll(); }, state: () => ({ ...st }) };
  ui.onShow && ui.onShow('board', () => { if (first && api) { first = false; load(false); } else drawAll(); });
  ui.addCommand && ui.addCommand({ label: 'Project board', icon: 'branch', run: () => ui.showWorkspace('board') });
  drawAll();
})();
