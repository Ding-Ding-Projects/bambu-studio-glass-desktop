// The page "Discussion records": categories, sort, the record you pick with its comments, the
// coverage check of the feature records, a simulated new build that moves the app's pin, and ideas
// written here. Ideas are kept in this browser under "bsg-ideas"; nothing is posted anywhere.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = document.querySelector('[data-records]');
  const B = window.BSG;
  if (!root || !B) return;
  const { $, $$, toast, esc, icon } = B;
  let data = { recs: [], features: [], head: '', docs: 'docs/features' };
  try { data = JSON.parse($('#dr-data', root).textContent); } catch { /* the list still shows */ }
  const KEY = 'bsg-ideas';
  const CATS = ['Every record', 'Announcements', 'Progress', 'Feature records', 'Ideas'];
  const KIND = { 1: 'upload', 2: 'edit', 3: 'book', 4: 'spark' };
  const rows = $('[data-dr-rows]', root);
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const when = (s) => `${fmt.format(new Date(s * 1000)).replace(',', '')} Eastern`;
  const motion = () => document.documentElement.dataset.motion === 'full';
  const st = { sel: '', sort: 'new', built: null, checked: false };

  // Ideas kept here
  const loadIdeas = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && v.schemaVersion === 1 && Array.isArray(v.ideas) ? v.ideas : []; } catch { return []; } };
  let ideas = loadIdeas();
  const saveIdeas = () => { try { localStorage.setItem(KEY, JSON.stringify({ schemaVersion: 1, ideas })); } catch { toast('This browser would not keep the idea.', { kind: 'warn' }); } };
  const ideaRec = (i) => ({ k: `idea-${i.id}`, c: 4, t: `Idea: ${i.t}`, u: i.at, p: '', h: '', n: 1, mine: true, m: [['spark', i.b || 'No details written.', i.at, '']] });

  const all = () => (st.built ? [st.built] : []).concat(data.recs, ideas.map(ideaRec));
  const recOf = (k) => all().find((r) => r.k === k);
  const pinOf = (r) => (r.p === 'owner' ? 'owner' : st.built ? (r === st.built ? 'app' : '') : r.p);

  const rowHtml = (r) => {
    const p = pinOf(r);
    return `<button type="button" class="drrow${r.sim ? ' sim' : ''}" data-item data-key="${esc(r.k)}" data-group="c${r.c}" data-u="${r.u}" data-n="${r.n}" data-text="${esc(`${r.t} ${CATS[r.c]}`)}" aria-pressed="false"><span class="dric" aria-hidden="true">${icon(KIND[r.c], 's')}</span><span class="w"><strong>${esc(r.t)}</strong><span class="cap">${CATS[r.c]}${r.c === 4 ? ', kept in this browser' : `, ${r.n} ${r.c === 1 ? `commit${r.n === 1 ? '' : 's'}` : r.c === 2 ? (r.n === 1 ? 'line ticked' : 'lines ticked') : `change${r.n === 1 ? '' : 's'}`}`}, updated ${esc(r.sim ? 'just now' : when(r.u))}</span></span>${p ? `<span class="chip ${p === 'owner' ? 'mute' : 'acc'} drpin">${icon('pinned', 's')}<span>${p === 'owner' ? 'Project' : 'Pinned'}</span></span>` : ''}</button>`;
  };
  function order(list) {
    const pinRank = (r) => (pinOf(r) === 'owner' ? 2 : pinOf(r) === 'app' ? 1 : 0);
    if (st.sort === 'most') return list.slice().sort((a, b) => b.n - a.n || b.u - a.u);
    if (st.sort === 'az') return list.slice().sort((a, b) => a.t.localeCompare(b.t));
    return list.slice().sort((a, b) => pinRank(b) - pinRank(a) || b.u - a.u);
  }
  function drawRows() {
    rows.innerHTML = order(all()).map(rowHtml).join('');
    for (const b of $$('.drrow', rows)) b.setAttribute('aria-pressed', String(b.dataset.key === st.sel));
    const n = [0, 1, 2, 3, 4].map((c) => all().filter((r) => !c || r.c === c).length);
    for (const el of $$('[data-cat-n]', root)) el.textContent = n[+el.dataset.catN];
    document.dispatchEvent(new Event('bsg:lists'));
  }
  const about = (r) => (r.k === 'welcome' ? 'Pinned by the project to explain how these records are made. Automation never edits or unpins it.' : r.c === 1 ? (r.sim ? 'Simulated: nothing was posted. A real build adds this record from its release tag.' : 'One announcement per release. Its comments carry every commit pushed for that build, each linking the exact commit, and the published release.')
    : r.c === 2 ? `One rolling progress record for this roadmap section, with each ticked line as a short milestone and the commit that ticked it.${r.open ? ` ${r.open} line${r.open === 1 ? '' : 's'} still open.` : ''}`
      : r.c === 3 ? `Made once from the feature catalogue and kept under ${data.docs}, so a later build amends it instead of adding it again. Its comments are the commits that changed its article.`
        : 'Written in this browser. Kept as written; automation never edits it.');
  function drawDetail() {
    const r = recOf(st.sel) || order(all())[0];
    if (!r) return;
    st.sel = r.k;
    const p = pinOf(r);
    $('[data-dr-cat]', root).textContent = CATS[r.c];
    $('[data-dr-pin]', root).textContent = p === 'owner' ? 'Pinned by the project' : p ? 'Pinned by the app' : 'Not pinned';
    $('[data-dr-pin]', root).className = `chip ${p ? 'acc' : 'mute'}`;
    const t = $('[data-dr-title]', root);
    t.innerHTML = r.h ? `<a href="${esc(r.h)}"${/^https:/.test(r.h) ? ' rel="noopener"' : ''}>${esc(r.t)}</a>` : esc(r.t);
    $('[data-dr-about]', root).textContent = about(r);
    $('[data-dr-ctitle]', root).textContent = r.c === 1 ? 'Build comments' : r.c === 2 ? 'Milestones' : 'Comments';
    const tone = (k) => (k === 'warn' ? 'warn' : k === 'check' ? 'ok' : 'acc');
    $('[data-dr-coms]', root).innerHTML = r.m.map((c, n) => `<li class="t-${tone(c[0])}" style="--d:${Math.min(n, 12)}"><span class="drci" aria-hidden="true">${icon(c[0], 's')}</span><span class="w"><span>${c[3] ? `<a href="${esc(c[3])}"${/^https:/.test(c[3]) ? ' rel="noopener"' : ''}>${esc(c[1])}</a>` : esc(c[1])}</span><span class="cap">${esc(r.sim ? 'Just now, simulated' : when(c[2]))}</span></span></li>`).join('')
      + (r.mine ? `<li class="drmine"><button type="button" class="btn text" data-dr-del="${esc(r.k)}">${icon('trash', 's')}<span>Delete this idea</span></button></li>` : '');
    for (const b of $$('.drrow', rows)) b.setAttribute('aria-pressed', String(b.dataset.key === st.sel));
    const d = $('[data-dr-detail]', root);
    if (motion()) { d.classList.remove('drin'); void d.offsetWidth; d.classList.add('drin'); }
  }

  rows.addEventListener('click', (e) => {
    const b = e.target.closest('.drrow'); if (!b) return;
    st.sel = b.dataset.key; drawDetail();
    if (matchMedia('(max-width: 56rem)').matches) $('[data-dr-detail]', root).scrollIntoView({ behavior: motion() ? 'smooth' : 'auto', block: 'start' });
  });
  // The rail picks a category through the list's own house combo, so the two always agree.
  const catCombo = $('.drlist .head .combo', root);
  for (const b of $$('[data-cat]', root)) b.addEventListener('click', () => {
    const opt = $$('.opts button', catCombo).find((o) => o.dataset.value === b.dataset.cat);
    if (opt) opt.click();
  });
  for (const o of $$('.opts button', catCombo)) o.addEventListener('click', () => { for (const b of $$('[data-cat]', root)) b.setAttribute('aria-pressed', String(b.dataset.cat === o.dataset.value)); });
  B.wireCombo($('[data-dr-sort]', root), (v) => { st.sort = v; drawRows(); });

  // Coverage: every feature in the catalogue has exactly one record, and no two records share a title.
  $('[data-dr-check]', root).addEventListener('click', () => {
    const feat = data.recs.filter((r) => r.c === 3);
    const ids = new Map(); for (const r of feat) ids.set(r.id, (ids.get(r.id) || 0) + 1);
    const missing = data.features.filter((id) => !ids.has(id));
    const twice = [...ids].filter(([, n]) => n > 1).map(([id]) => id);
    const titles = new Set(); const sameTitle = feat.filter((r) => (titles.has(r.t) ? true : (titles.add(r.t), false)));
    const ok = !missing.length && !twice.length && !sameTitle.length;
    $('[data-dr-cov]', root).textContent = `${data.features.length - missing.length} of ${data.features.length}`;
    $('[data-dr-covtext]', root).textContent = ok ? `Checked: nothing missing and nothing recorded twice. ${feat.length} records, one for each feature id.`
      : `Checked: ${missing.length} missing${missing.length ? ` (${missing.slice(0, 3).join(', ')})` : ''}, ${twice.length + sameTitle.length} recorded twice.`;
    const c = $('.drcov', root); c.classList.toggle('ok', ok); c.classList.toggle('bad', !ok);
    if (motion()) { c.classList.remove('drpass'); void c.offsetWidth; c.classList.add('drpass'); }
    toast(ok ? 'Coverage checked: nothing missing, nothing recorded twice.' : 'Coverage checked: some features have no record.', { kind: ok ? 'ok' : 'warn' });
  });
  // A simulated build: a new announcement at the top takes the app's pin; the project's pin stays.
  $('[data-dr-build]', root).addEventListener('click', () => {
    const top = data.recs.filter((r) => r.c === 1 && r.k.startsWith('rel-'))[0];
    const m = top && top.t.match(/(\d+)\.(\d+)\.(\d+)(?:-ci\.(\d+))?/);
    const next = m ? `${m[1]}.${m[2]}.${+m[3] + 1}${m[4] ? `-ci.${+m[4] + 1}` : ''}` : 'next';
    const sha = (data.head || '').slice(0, 7) || 'unknown';
    const at = Math.floor(Date.now() / 1000);
    st.built = { k: 'sim-build', c: 1, sim: true, t: `Build ${next} changelog (simulated)`, u: at, p: 'app', h: '', n: 1,
      m: [['upload', `Pushed ${sha}, the commit this website was built from`, at, ''], ['check', 'Release workflow: would publish one normal release for this push', at, ''], ['download', `Release v${next} with its installer, simulated`, at, '']] };
    st.sel = 'sim-build';
    drawRows(); drawDetail();
    $('[data-dr-rule]', root).textContent = `Simulated: the new announcement is pinned. ${top ? `"${top.t}" was pinned by the app, so it was unpinned.` : ''} The project's own pin on the welcome record stays as it is. Nothing was posted.`;
    const r = $('.drrow.sim', rows); if (r && motion()) r.classList.add('drzoom');
    toast('Simulated a new build: its announcement took the pin. Nothing was posted.', { kind: 'info' });
  });
  // Ideas
  const form = $('[data-dr-idea]', root);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const t = form.elements.t.value.trim(); const b = form.elements.b.value.trim();
    if (!t) { form.elements.t.focus(); return; }
    const i = { id: Date.now().toString(36), t, b, at: Math.floor(Date.now() / 1000) };
    ideas = [i].concat(ideas).slice(0, 200); saveIdeas();
    form.reset(); st.sel = `idea-${i.id}`;
    drawRows(); drawDetail();
    toast('Idea added. It is kept in this browser as you wrote it.');
  });
  root.addEventListener('click', (e) => {
    const d = e.target.closest('[data-dr-del]'); if (!d) return;
    const k = d.dataset.drDel;
    const gone = ideas.find((i) => `idea-${i.id}` === k);
    ideas = ideas.filter((i) => `idea-${i.id}` !== k); saveIdeas();
    st.sel = ''; drawRows(); drawDetail();
    toast('Idea deleted.', { kind: 'info', actions: gone ? [{ label: 'Undo', icon: 'undo', run: () => { ideas = [gone].concat(ideas); saveIdeas(); st.sel = k; drawRows(); drawDetail(); } }] : [] });
  });
  addEventListener('storage', (e) => { if (e.key === KEY) { ideas = loadIdeas(); drawRows(); drawDetail(); } });

  drawRows(); drawDetail();
})();
