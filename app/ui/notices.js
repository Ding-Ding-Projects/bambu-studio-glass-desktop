// The Notices page: every notice the app showed, kept on this computer (also after a restart),
// newest first and grouped by day, with search, a Problems, Warnings or Done filter, Mark all read
// and Clear all. A notice that had a button keeps it for as long as the window stays open.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const N = window.BsgNotices;
  const root = document.getElementById('ws-notices');
  if (!root || !N) return;
  root.classList.add('g-nt');
  const el = (tag, attrs, ...kids) => Kit.el(tag, attrs, ...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false));
  const KEY = 'bsg.notices';
  const runs = new Map(); // notice id to its button's action, for this window only

  const st = { list: N.parse(localStorage.getItem(KEY)), show: 'all' };
  const listeners = [];
  let saveTimer = 0;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(st.list)); } catch { /* kept for this window only */ } }, 150);
    for (const fn of listeners) fn(N.counts(st.list));
  }

  Kit.onToast((t) => {
    const r = N.add(st.list, { text: t.text, tone: t.tone, at: t.at, action: t.action ? t.action.label : '' });
    st.list = r.list;
    if (t.action && typeof t.action.run === 'function') runs.set(r.notice.id, t.action);
    save();
    if (!root.hidden) draw();
  });

  // ---------- Head ----------
  const markBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => markAll() }, Kit.icon('check', 18), 'Mark all read');
  const clearBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => clearAll() }, Kit.icon('trash', 18), 'Clear all');
  const head = el('header', { class: 'g-nt-head' },
    el('div', { class: 'g-nt-titles' }, el('span', { class: 'g-eyebrow', text: 'Notices' }), el('h1', { class: 'g-hero', text: 'Notices' }),
      el('p', { class: 'g-cap', text: 'Every notice the app showed is kept here on this computer, newest first, also after a restart. Search them, show only problems, and act on a notice again where it had a button. The bell still shows the newest ones.' })),
    el('div', { class: 'g-nt-acts' }, markBtn, clearBtn));

  // ---------- Side: at a glance and the filter ----------
  const statEl = (label) => { const b = el('b', { class: 'g-nt-num', text: '0' }); return { b, el: el('div', { class: 'g-nt-stat' }, el('span', { class: 'g-eyebrow', text: label }), b) }; };
  const sKept = statEl('Kept'), sUnread = statEl('Not read'), sDanger = statEl('Problems'), sToday = statEl('Today');
  const glance = el('section', { class: 'g-glass g-nt-card', dataset: { g: 'card' }, style: { animationDelay: '.05s' } },
    el('h3', { class: 'g-nt-ch' }, el('span', { class: 'g-nt-cic' }, Kit.icon('bell', 18)), 'At a glance'),
    el('div', { class: 'g-nt-stats' }, sKept.el, sUnread.el, sDanger.el, sToday.el));
  const segBtns = N.SHOW.map((s) => el('button', { type: 'button', 'aria-pressed': 'false', onclick: () => { st.show = s.id; draw(); } }, s.label));
  const showCard = el('section', { class: 'g-glass g-nt-card', dataset: { g: 'card' }, style: { animationDelay: '.12s' } },
    el('h3', { class: 'g-nt-ch' }, el('span', { class: 'g-nt-cic' }, Kit.icon('filter', 18)), 'Show'),
    el('div', { class: 'g-seg g-nt-seg', role: 'group', 'aria-label': 'Show' }, segBtns),
    el('p', { class: 'g-cap', text: `Up to ${N.MAX} notices are kept. The oldest go first.` }));

  // ---------- The list ----------
  const find = Kit.search({ label: 'Search notices', placeholder: 'Search notices', onChange: () => drawList() });
  const listBox = el('div', { class: 'g-nt-list', role: 'list', 'aria-label': 'Notices' });
  const count = el('p', { class: 'g-cap g-nt-count', role: 'status' });
  const main = el('section', { class: 'g-glass g-nt-card g-nt-main', dataset: { g: 'card' }, style: { animationDelay: '.18s' } }, find.el, count, listBox);

  root.append(head, el('div', { class: 'g-nt-grid' }, el('div', { class: 'g-nt-side' }, glance, showCard), main));

  const TONE = { ok: { icon: 'check', name: 'Done' }, warn: { icon: 'warn', name: 'Warning' }, danger: { icon: 'warn', name: 'Problem' } };
  function row(n, i) {
    const run = runs.get(n.id);
    const r = el('div', { class: `g-nt-row is-${n.tone}${n.read ? '' : ' is-unread'}`, role: 'listitem', style: { '--i': String(Math.min(i, 12)) } },
      el('span', { class: 'g-nt-tic', title: TONE[n.tone].name }, Kit.icon(TONE[n.tone].icon, 16)),
      el('div', { class: 'g-nt-text' }, el('b', { text: n.text }), el('small', { text: `${TONE[n.tone].name}, ${N.time(n.at)}` })),
      run ? el('button', { type: 'button', class: 'g-btn is-tonal g-nt-act', onclick: () => { n.read = true; save(); run.run(); } }, Kit.icon(run.icon || 'arrow', 16), run.label) : null,
      n.read ? null : el('button', { type: 'button', class: 'g-nt-dot', 'aria-label': `Mark read: ${n.text}`, title: 'Mark read', onclick: () => { n.read = true; save(); draw(); } }));
    return r;
  }
  function drawList() {
    const m = find.matcher();
    const shown = N.filter(st.list, st.show, m.error ? null : (t) => m.test(t));
    const g = N.groups(shown);
    listBox.replaceChildren(...(shown.length
      ? g.map((d) => [el('span', { class: 'g-eyebrow g-nt-day', role: 'presentation', text: d.name }), d.items.map(row)])
      : [el('div', { class: 'g-nt-empty' }, Kit.icon('bell', 30), el('b', { text: st.list.length ? 'No notice matches.' : 'No notices yet.' }),
        el('span', { class: 'g-cap', text: st.list.length ? 'Clear the search or show All.' : 'Notices show here as the app tells you things.' }))]).flat(2));
    count.textContent = shown.length === st.list.length ? `${st.list.length} kept` : `${shown.length} of ${st.list.length} shown`;
  }
  function draw() {
    const c = N.counts(st.list);
    sKept.b.textContent = String(c.all); sUnread.b.textContent = String(c.unread); sDanger.b.textContent = String(c.danger); sToday.b.textContent = String(c.today);
    segBtns.forEach((b, i) => { const on = N.SHOW[i].id === st.show; b.setAttribute('aria-pressed', String(on)); b.classList.toggle('is-on', on); });
    markBtn.disabled = c.unread === 0;
    clearBtn.disabled = c.all === 0;
    drawList();
  }
  function markAll() { for (const n of st.list) n.read = true; save(); draw(); }
  async function clearAll() {
    const n = st.list.length;
    const ok = await Kit.dialog({ title: 'Clear every notice?', body: `All ${n} notices kept on this computer go. New notices are kept again from now.`,
      actions: [{ label: 'Keep them', value: false }, { label: `Clear ${n} notices`, value: true, kind: 'filled', danger: true }] });
    if (!ok) return;
    st.list = []; runs.clear(); save(); draw();
  }

  ui.onShow('notices', () => draw());
  ui.addCommand({ label: 'Notices', run: () => ui.showWorkspace('notices') });
  ui.notices = {
    open: () => ui.showWorkspace('notices'),
    counts: () => N.counts(st.list),
    recent: (k = 12) => st.list.slice(0, k).map((n) => ({ ...n, hasAction: runs.has(n.id) })),
    run: (id) => { const a = runs.get(id); if (a) a.run(); },
    markRead: (id) => { const n = st.list.find((x) => x.id === id); if (n) { n.read = true; save(); } },
    markAll, show: (id) => { st.show = id; draw(); },
    search: (t) => { find.input.value = t; find.input.dispatchEvent(new Event('input')); },
    onChange: (fn) => listeners.push(fn),
    seed: (list) => { st.list = list.map((x) => ({ ...x })); save(); draw(); },
    remember: (id, action) => runs.set(id, action),
  };
  draw();
})();
