// Discussion records. A running record of the work, read with git from a repository folder on this
// computer: one announcement per release tag with the commits it carried, one progress record per
// roadmap section with the lines ticked in it, and one record per feature with the commits that
// changed its article. It checks that every feature has exactly one record, simulates a new build
// (its announcement takes the app's pin, the project's own pin stays), and keeps ideas written here in
// this computer's app profile. Nothing is posted anywhere.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const R = window.BSG_RECORDS;
  const api = window.bsg && window.bsg.records;
  const root = document.getElementById('ws-records');
  if (!root || !R) return;
  root.classList.add('g-rc');
  const el = (tag, attrs, ...kids) => Kit.el(tag, attrs, ...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false));
  const put = (node, ...kids) => { node.replaceChildren(...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false)); return node; };
  const call = async (p) => { const r = await p; if (!r.ok) throw new Error(r.error); return r.v; };
  const motion = () => document.body.classList.contains('bsg-anim');
  const replay = (node, cls) => { if (!motion()) return; node.classList.remove(cls); void node.offsetWidth; node.classList.add(cls); };
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const when = (s) => `${fmt.format(new Date(s * 1000)).replace(',', '')} Eastern`;
  const CATS = ['Every record', 'Announcements', 'Progress', 'Feature records', 'Ideas'];
  const KIND = ['list', 'download', 'check', 'file', 'info'];
  const COM = { upload: 'branch', download: 'download', pin: 'lock', edit: 'check', book: 'file', check: 'check', warn: 'warn', spark: 'info' };

  const st = { data: null, ideas: [], cat: 0, sort: 'new', sel: '', built: null, rule: '', cov: null, busy: false, error: '' };

  // ================= Header =================
  const repoLine = el('p', { class: 'g-cap' });
  const pickLabel = 'Read another folder';
  const pickBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => load(true) }, Kit.icon('folder', 16), el('span', { text: pickLabel }));
  const reloadLabel = 'Read again';
  const reloadBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => load(false) }, Kit.icon('refresh', 16), el('span', { text: reloadLabel }));
  const head = el('header', { class: 'g-glass g-rc-head', dataset: { g: 'card' } },
    el('span', { class: 'g-rc-tile' }, Kit.icon('file', 24)),
    el('div', { class: 'g-rc-titles' }, el('h2', {}, 'Discussion records'), repoLine),
    el('span', { class: 'g-rc-chip' }, Kit.icon('lock', 12), 'Nothing is posted'),
    reloadBtn, pickBtn);

  // ================= Categories and coverage =================
  const catNav = el('nav', { class: 'g-glass g-rc-cats', 'aria-label': 'Categories', dataset: { g: 'card' } });
  const covBig = el('strong', { class: 'g-rc-big' });
  const covText = el('p', { class: 'g-cap' });
  const checkLabel = 'Check coverage';
  const checkBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => checkCoverage() }, Kit.icon('check', 18), el('span', { text: checkLabel }));
  const buildLabel = el('span', { text: 'Simulate a new build' });
  const buildBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => simulate() }, Kit.icon('refresh', 16), buildLabel);
  const covCard = el('section', { class: 'g-glass g-rc-cov', dataset: { g: 'card' }, 'aria-label': 'Feature records coverage' },
    el('span', { class: 'g-rc-lbl', text: 'Feature records coverage' }), covBig, covText,
    el('div', { class: 'g-rc-btns' }, checkBtn, buildBtn));

  // ================= List =================
  const find = Kit.search({ label: 'the records', placeholder: 'Search the records', onChange: () => drawRows() });
  const catSel = el('select', { 'aria-label': 'Category' }, CATS.map((c, n) => el('option', { value: String(n), text: c })));
  catSel.addEventListener('change', () => { st.cat = +catSel.value; drawRows(); drawCats(); });
  const sortSel = el('select', { 'aria-label': 'Sort' },
    el('option', { value: 'new', text: 'Newest activity' }), el('option', { value: 'most', text: 'Most changes' }), el('option', { value: 'az', text: 'Title, A to Z' }));
  sortSel.addEventListener('change', () => { st.sort = sortSel.value; drawRows(); });
  const count = el('span', { class: 'g-cap g-rc-count', role: 'status' });
  const rowsBox = el('div', { class: 'g-rc-rows', role: 'list' });
  const listCard = el('section', { class: 'g-glass g-rc-list', dataset: { g: 'card' }, 'aria-label': 'Records' },
    el('div', { class: 'g-rc-tools' }, find.el, el('label', { class: 'g-rc-field' }, catSel), el('label', { class: 'g-rc-field' }, sortSel)),
    count, rowsBox);

  // ================= Detail =================
  const dCat = el('span', { class: 'g-rc-chip' });
  const dPin = el('span', { class: 'g-rc-chip' });
  const dTitle = el('h3', { class: 'g-rc-title' });
  const dAbout = el('p', { class: 'g-cap' });
  const dCtitle = el('h4');
  const dComs = el('ol', { class: 'g-rc-coms' });
  const dRule = el('p', { class: 'g-rc-rule' });
  const ideaT = el('input', { type: 'text', 'aria-label': 'Idea title', placeholder: 'A short title for the idea', maxlength: 120 });
  const ideaB = el('textarea', { 'aria-label': 'Idea details', placeholder: 'Details (optional)', rows: 3, maxlength: 2000 });
  const ideaLabel = el('span', { text: 'Add idea' });
  const ideaBtn = el('button', { type: 'submit', class: 'g-btn is-tonal' }, Kit.icon('check', 16), ideaLabel);
  const ideaForm = el('form', { class: 'g-rc-idea', 'aria-label': 'Write an idea' },
    el('span', { class: 'g-rc-lbl', text: 'Write an idea' }), ideaT, ideaB,
    el('div', { class: 'g-rc-btns' }, ideaBtn, el('span', { class: 'g-cap', text: 'Kept on this computer as you wrote it.' })));
  ideaForm.addEventListener('submit', (e) => { e.preventDefault(); addIdea(); });
  const detail = el('section', { class: 'g-glass g-rc-detail', dataset: { g: 'card' }, 'aria-live': 'polite' },
    el('div', { class: 'g-rc-dh' }, dCat, dPin), dTitle, dAbout, dCtitle, dComs, dRule, ideaForm);

  Kit.enhance(listCard);
  root.append(head, el('div', { class: 'g-rc-cols' }, el('aside', { class: 'g-rc-side' }, catNav, covCard), listCard, detail));

  // ================= Model =================
  const ideaRec = (i) => ({ k: `idea-${i.id}`, id: i.id, c: 4, t: `Idea: ${i.t}`, u: i.at, p: '', n: 1, mine: true, m: [['spark', i.b || 'No details written.', i.at, '']] });
  const all = () => (st.built ? [st.built] : []).concat(st.data ? st.data.recs : [], st.ideas.map(ideaRec));
  const recOf = (k) => all().find((r) => r.k === k);
  const pinOf = (r) => (r.p === 'owner' ? 'owner' : st.built ? (r === st.built ? 'app' : '') : r.p);
  const pinRank = (r) => (pinOf(r) === 'owner' ? 2 : pinOf(r) === 'app' ? 1 : 0);
  function order(list) {
    if (st.sort === 'most') return list.slice().sort((a, b) => b.n - a.n || b.u - a.u);
    if (st.sort === 'az') return list.slice().sort((a, b) => a.t.localeCompare(b.t));
    return list.slice().sort((a, b) => pinRank(b) - pinRank(a) || b.u - a.u);
  }
  const shown = () => { const m = find.matcher(); return order(all()).filter((r) => (!st.cat || r.c === st.cat) && m.test(`${r.t} ${CATS[r.c]}`)); };
  const meta = (r) => `${CATS[r.c]}${r.c === 4 ? ', kept on this computer' : `, ${r.n} ${r.c === 1 ? `commit${r.n === 1 ? '' : 's'}` : r.c === 2 ? (r.n === 1 ? 'line ticked' : 'lines ticked') : `change${r.n === 1 ? '' : 's'}`}`}, updated ${r.sim ? 'just now' : when(r.u)}`;
  const about = (r) => (r.k === 'welcome' ? 'Pinned by the project to explain how these records are made. Automation never edits or unpins it.'
    : r.c === 1 ? (r.sim ? 'Simulated: nothing was posted. A real build adds this record from its release tag.' : 'One announcement per release. Its comments carry the commits pushed for that build, newest last, and the release tag.')
      : r.c === 2 ? `One rolling progress record for this roadmap section, with each ticked line as a short milestone and the commit that ticked it.${r.open ? ` ${r.open} line${r.open === 1 ? '' : 's'} still open.` : ''}`
        : r.c === 3 ? `Made once from the feature catalogue and kept under ${st.data ? st.data.docs : 'docs/features'}, so a later build amends it instead of adding it again. Its comments are the commits that changed its article.`
          : 'Written in this app. Kept as written; automation never edits it.');

  // ================= Drawing =================
  function drawHead() {
    const d = st.data;
    repoLine.textContent = st.busy ? 'Reading the history with git on this computer.' : st.error ? st.error
      : d ? `Read from ${d.repo} at ${String(d.head).slice(0, 7)}: ${d.tags} release tag${d.tags === 1 ? '' : 's'}, ${d.features.length} features.` : 'Pick a repository folder to read its records.';
    pickBtn.disabled = st.busy || !api; reloadBtn.disabled = st.busy || !api || !d;
  }
  function drawCats() {
    put(catNav, CATS.map((c, n) => el('button', { type: 'button', 'aria-pressed': String(st.cat === n), style: { animationDelay: `${0.1 + n * 0.05}s` }, onclick: () => { st.cat = n; catSel.value = String(n); drawRows(); drawCats(); } },
      Kit.icon(KIND[n], 16), el('span', { text: c }), el('b', { text: String(all().filter((r) => !n || r.c === n).length) }))));
    catSel.value = String(st.cat);
  }
  function drawCov() {
    const d = st.data;
    const featN = d ? d.recs.filter((r) => r.c === 3).length : 0;
    const c = st.cov;
    covBig.textContent = c ? `${c.have} of ${c.total}` : d ? `${featN} of ${d.features.length}` : '0 of 0';
    covText.textContent = c ? (c.ok ? `Checked: nothing missing and nothing recorded twice. ${c.records} records, one for each feature id.`
      : `Checked: ${c.missing.length} missing${c.missing.length ? ` (${c.missing.slice(0, 3).join(', ')})` : ''}, ${c.twice.length + c.sameTitle.length} recorded twice.`)
      : 'Each feature has one record, found by its id before anything is added, so a later build amends it instead of adding it again.';
    covCard.classList.toggle('is-ok', !!(c && c.ok)); covCard.classList.toggle('is-bad', !!(c && !c.ok));
    checkBtn.disabled = !d; buildBtn.disabled = !d;
    buildLabel.textContent = st.built ? 'Undo the simulated build' : 'Simulate a new build';
  }
  function drawRows() {
    const list = shown();
    sortSel.value = st.sort;
    count.textContent = `${list.length} record${list.length === 1 ? '' : 's'}`;
    put(rowsBox, list.length ? list.map((r, i) => {
      const p = pinOf(r);
      return el('button', { type: 'button', role: 'listitem', class: `g-rc-row ${r.sim ? 'is-sim' : ''}`, 'aria-pressed': String(r.k === st.sel), style: { animationDelay: `${0.12 + Math.min(i, 14) * 0.03}s` }, onclick: () => { st.sel = r.k; drawRows(); drawDetail(); } },
        el('span', { class: `g-rc-ric is-c${r.c}` }, Kit.icon(KIND[r.c], 16)),
        el('span', { class: 'g-rc-rtext' }, el('strong', { text: r.t }), el('span', { class: 'g-cap', text: meta(r) })),
        p ? el('span', { class: `g-rc-chip ${p === 'owner' ? '' : 'is-acc'}` }, Kit.icon('lock', 12), p === 'owner' ? 'Project' : 'Pinned') : null);
    }) : el('p', { class: 'g-cap g-rc-none', text: st.data ? 'No record matches this category and search.' : 'No records read yet.' }));
  }
  function drawDetail() {
    const r = recOf(st.sel) || order(all())[0];
    detail.classList.toggle('is-empty', !r);
    if (!r) { put(dCat); put(dPin); dTitle.textContent = 'No record yet'; dAbout.textContent = 'Pick a repository folder to read its records.'; put(dComs); dCtitle.textContent = ''; return; }
    st.sel = r.k;
    const p = pinOf(r);
    put(dCat, Kit.icon(KIND[r.c], 12), CATS[r.c]);
    dPin.className = `g-rc-chip ${p ? 'is-acc' : ''}`;
    put(dPin, Kit.icon('lock', 12), p === 'owner' ? 'Pinned by the project' : p ? 'Pinned by the app' : 'Not pinned');
    dTitle.textContent = r.t;
    dAbout.textContent = about(r);
    dCtitle.textContent = r.c === 1 ? 'Build comments' : r.c === 2 ? 'Milestones' : 'Comments';
    const tone = (k) => (k === 'warn' ? 'is-warn' : k === 'check' || k === 'edit' ? 'is-ok' : '');
    put(dComs, r.m.map((c, n) => el('li', { class: tone(c[0]), style: { animationDelay: `${0.08 + Math.min(n, 12) * 0.05}s` } },
      el('span', { class: 'g-rc-ci' }, Kit.icon(COM[c[0]] || 'info', 14)),
      el('span', { class: 'g-rc-rtext' }, el('span', { text: c[1] }), el('span', { class: 'g-cap', text: r.sim ? 'Just now, simulated' : `${when(c[2])}${c[3] ? `, commit ${c[3].slice(0, 7)}` : ''}` })))),
    r.mine ? el('li', { class: 'g-rc-mine' }, el('button', { type: 'button', class: 'g-btn is-text', onclick: () => removeIdea(r) }, Kit.icon('x', 16), el('span', { text: 'Delete this idea' }))) : null);
    dRule.hidden = !st.rule; dRule.textContent = st.rule;
    replay(detail, 'g-rc-in');
  }
  function drawAll() { drawHead(); drawCats(); drawCov(); drawRows(); drawDetail(); }

  // ================= Actions =================
  async function load(pick) {
    if (!api || st.busy) return;
    st.busy = true; st.error = ''; drawHead();
    try {
      const d = await call(api.read(!!pick));
      if (d) { st.data = d; st.built = null; st.rule = ''; st.cov = null; st.sel = ''; }
    } catch (e) { st.error = e.message; Kit.toast(e.message, { error: true }); }
    try { st.ideas = await call(api.ideas()); } catch { /* the records still show */ }
    st.busy = false; drawAll();
  }
  function checkCoverage() {
    if (!st.data) return;
    st.cov = R.coverage(st.data); drawCov(); replay(covCard, st.cov.ok ? 'g-rc-pass' : 'g-rc-shake');
    Kit.toast(st.cov.ok ? 'Coverage checked: nothing missing, nothing recorded twice.' : 'Coverage checked: some features have no record.', { error: !st.cov.ok });
  }
  function simulate() {
    if (!st.data) return;
    if (st.built) { st.built = null; st.rule = ''; st.sel = ''; drawAll(); Kit.toast('The simulated build is gone. The app pin is back where it was.'); return; }
    const s = R.simulateBuild(st.data);
    st.built = s.rec; st.sel = s.rec.k; st.cat = 0;
    st.rule = `Simulated: the new announcement is pinned.${s.unpinned ? ` "${s.unpinned}" was pinned by the app, so it was unpinned.` : ''} The project's own pin on the welcome record stays as it is. Nothing was posted.`;
    drawAll();
    const row = rowsBox.querySelector('.is-sim'); if (row) replay(row, 'g-rc-zoom');
    Kit.toast('Simulated a new build: its announcement took the pin. Nothing was posted.');
  }
  async function addIdea() {
    if (!api) return;
    const t = ideaT.value.trim();
    if (!t) { ideaT.focus(); return; }
    try {
      const i = await call(api.addIdea(t, ideaB.value));
      st.ideas = await call(api.ideas()); ideaForm.reset(); st.sel = `idea-${i.id}`;
      drawAll(); Kit.toast('Idea added. It is kept on this computer as you wrote it.');
    } catch (e) { Kit.toast(e.message, { error: true }); }
  }
  async function removeIdea(r) {
    try {
      const gone = await call(api.removeIdea(r.id));
      st.ideas = await call(api.ideas()); st.sel = ''; drawAll();
      Kit.toast('Idea deleted.', gone ? { action: { label: 'Undo', icon: 'refresh', run: async () => { try { st.ideas = await call(api.restoreIdea(gone)); st.sel = r.k; drawAll(); } catch (e) { Kit.toast(e.message, { error: true }); } } } } : {});
    } catch (e) { Kit.toast(e.message, { error: true }); }
  }

  let first = true;
  ui.records = { load: () => load(false), check: checkCoverage, simulate, select: (k) => { st.sel = k; drawRows(); drawDetail(); }, set: (o) => { Object.assign(st, o); drawAll(); }, state: () => ({ ...st }) };
  ui.onShow && ui.onShow('records', () => { if (first && api) { first = false; load(false); } else drawAll(); });
  ui.addCommand && ui.addCommand({ label: 'Discussion records', icon: 'file', run: () => ui.showWorkspace('records') });
  drawAll();
})();
