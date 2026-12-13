// Support Tickets: a pretend help desk on this computer for getting back into a locked element.
// Tickets are opened from a locked element's unlock prompt, from the Locks page or from Help. The
// desk always gives the same answer, plainly or playfully: a lock cannot be reset from inside the
// app, and removing the app data folder (shown here with its exact path) clears every lock. The
// desk can open that folder in the file manager; it never deletes anything, and nothing is sent.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const api = window.bsg;
  const Kit = window.Kit;
  const el = Kit.el;
  const root = document.getElementById('ws-tickets');

  const FROM = { prompt: 'the unlock prompt', setting: 'the lock setting', help: 'Help' };
  const STATUS = { open: 'Open', resolved: 'Resolved', closed: 'Closed' };
  const TONE_KEY = 'bsg.ticketTone';
  const state = { tickets: [], cur: 0, sel: new Set(), where: null, platform: '', stamp: 0, ready: false };
  const tone = () => (localStorage.getItem(TONE_KEY) === 'plain' ? 'plain' : 'playful');
  const when = (iso) => {
    const d = new Date(iso);
    const t = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return d.toDateString() === new Date().toDateString() ? `Today ${t}` : `${d.getDate()} ${d.toLocaleString('en', { month: 'short' })} ${t}`;
  };

  // ---------- Layout ----------
  const seg = el('div', { class: 'g-seg g-tk-seg', role: 'group', 'aria-label': 'Funny level' });
  const fromChip = el('span', { class: 'g-chip g-tk-from' });
  const head = el('section', { class: 'g-card g-tk-head' },
    el('span', { class: 'g-tk-badge' }, Kit.icon('book', 24)),
    el('div', { class: 'g-tk-htext' }, el('h1', { text: 'Support Tickets' }),
      el('div', { class: 'g-cap', text: 'A pretend help desk on this computer for getting back into a locked element.' })),
    fromChip, el('span', { class: 'g-cap g-tk-nowrap', text: 'Funny level' }), seg);

  const openCount = el('span', { class: 'g-chip' });
  const newBtn = el('button', { type: 'button', class: 'g-ibtn', 'aria-label': 'Open a new ticket', title: 'Open a new ticket' }, Kit.icon('plus', 20));
  const find = Kit.search({ label: 'Search tickets', placeholder: 'Search tickets', onChange: () => drawList() });
  const selAll = el('button', { type: 'button', class: 'g-btn is-text is-small' });
  const exportBtn = el('button', { type: 'button', class: 'g-btn is-tonal is-small' }, Kit.icon('download', 16), 'Export');
  const closeBtn = el('button', { type: 'button', class: 'g-btn is-tonal is-small' });
  const list = el('div', { class: 'g-tk-list', role: 'listbox', 'aria-label': 'Tickets' });
  const left = el('section', { class: 'g-card g-tk-left' },
    el('div', { class: 'g-tk-lhead' }, el('strong', { text: 'Tickets' }), openCount, newBtn),
    find.el, el('div', { class: 'g-tk-bulk' }, selAll, el('span', { class: 'g-spacer' }), exportBtn, closeBtn), list);

  const right = el('section', { class: 'g-card g-tk-right' });
  root.append(el('div', { class: 'g-tk' }, head, el('div', { class: 'g-tk-body' }, left, right)));

  function drawSeg() {
    seg.replaceChildren(...[['plain', 'Plain'], ['playful', 'Playful']].map(([k, label]) => el('button', { type: 'button', 'aria-pressed': String(tone() === k),
      onclick: () => { localStorage.setItem(TONE_KEY, k); drawSeg(); drawTicket(); } }, label)));
  }
  const current = () => state.tickets.find((t) => t.n === state.cur);
  function shown() { const m = find.matcher(); return state.tickets.filter((t) => m.test(`${t.label} ${t.title} ${t.lockName} ${STATUS[t.status]}`)); }

  function drawList() {
    const rows = shown();
    const open = state.tickets.filter((t) => t.status === 'open').length;
    openCount.textContent = `${open} open`;
    const allSel = rows.length > 0 && rows.every((t) => state.sel.has(t.n));
    selAll.textContent = allSel ? 'Clear selection' : 'Select all';
    selAll.disabled = rows.length === 0;
    closeBtn.textContent = `Close ${state.sel.size}`;
    closeBtn.disabled = state.sel.size === 0;
    exportBtn.disabled = state.tickets.length === 0;
    list.replaceChildren(...rows.map((t) => {
      const on = t.n === state.cur, s = state.sel.has(t.n);
      const box = el('button', { type: 'button', class: 'g-tk-check', 'aria-pressed': String(s), 'aria-label': `Select ticket ${t.label}`,
        onclick: () => { if (s) state.sel.delete(t.n); else state.sel.add(t.n); drawList(); } }, s ? Kit.icon('check', 14) : null);
      return el('div', { class: `g-tk-row${on ? ' is-on' : ''}`, dataset: { status: t.status } }, box,
        el('button', { type: 'button', class: 'g-tk-open', role: 'option', 'aria-selected': String(on), onclick: () => { state.cur = t.n; state.stamp = 0; draw(); } },
          el('span', { class: 'g-tk-rtext' }, el('b', { text: `${t.label} ${t.title}` }), el('span', { class: 'g-cap', text: when(t.made) })),
          el('span', { class: 'g-chip g-tk-st', text: STATUS[t.status] })));
    }), ...(rows.length ? [] : [el('p', { class: 'g-tk-none', text: state.tickets.length ? 'No ticket matches this search.' : 'No tickets yet. A locked element’s prompt can open one.' })]));
  }

  function desk(t) {
    const name = t.lockName || 'this element';
    return tone() === 'plain'
      ? [`A lock on ${name} cannot be reset from inside the app. The way back in is to remove the app data folder shown below.`,
        'Removing that folder clears every lock and every setting, so export anything you want to keep first.']
      : ['Our team of exactly zero people has reviewed your case at the speed of light. Verdict: the folder has to go.',
        'Fair warning: the folder takes every lock and setting with it. Export your favourites first, then wave goodbye.'];
  }

  function drawTicket() {
    const t = current();
    if (!t) {
      right.replaceChildren(el('div', { class: 'g-tk-empty' }, el('span', { class: 'g-tk-emptybadge' }, Kit.icon('book', 40)),
        el('h2', { text: 'Nothing to sort out' }), el('p', { class: 'g-cap', text: 'When an element is locked and its PIN, password or code is lost, open a ticket and the desk shows the way back in.' }),
        el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => newTicket(newBtn) }, Kit.icon('plus', 18), 'Open a ticket')));
      fromChip.hidden = true;
      return;
    }
    fromChip.hidden = false;
    fromChip.textContent = `Opened from ${FROM[t.route]}`;
    const replies = desk(t);
    const msgs = [
      { who: 'You', mine: true, text: `${t.title}. I cannot remember what I set.`, meta: `Opened from ${FROM[t.route]}` },
      { who: 'D', text: replies[0], meta: 'Desk reply, written by the app' },
      { who: 'D', text: replies[1], meta: 'Desk reply, written by the app' },
    ].map((m, i) => el('div', { class: `g-tk-msg${m.mine ? ' is-mine' : ''}`, style: { animationDelay: `${(0.15 + i * 0.12).toFixed(2)}s` } },
      el('span', { class: 'g-tk-av', text: m.who }), el('div', { class: 'g-tk-bubble' }, el('span', { text: m.text }), el('div', { class: 'g-cap', text: m.meta }))));

    const w = state.where;
    const plat = el('select', { class: 'g-field g-tk-plat', 'aria-label': 'Platform' },
      ...w.others.map((o) => el('option', { value: o.platform, selected: o.platform === (state.platform || w.platform) }, { win32: 'Windows', darwin: 'macOS', linux: 'Linux' }[o.platform] || o.platform)));
    const pick = () => w.others.find((o) => o.platform === (state.platform || w.platform)) || w.others[0];
    const here = pick().platform === w.platform;
    const openBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, disabled: !here }, Kit.icon('folder', 18), `Open in ${pick().manager === 'the file manager' ? 'file manager' : pick().manager}`);
    plat.addEventListener('change', () => { state.platform = plat.value; drawTicket(); });
    openBtn.addEventListener('click', async () => {
      const r = await api.tickets.openFolder([t.n]);
      if (!r.ok) { Kit.toast(r.error, { error: true }); return; }
      state.stamp = t.n;
      Kit.toast(`Opened in ${r.manager}. Nothing was deleted.`, { tone: 'ok' });
      await refresh();
    });
    const copy = el('button', { type: 'button', class: 'g-btn is-tonal' }, Kit.icon('copy', 16), 'Copy path');
    copy.addEventListener('click', async () => { const r = await api.tickets.copyPath(); Kit.toast(`Path copied: ${r.path}`); });
    const reopen = t.status !== 'open' ? el('button', { type: 'button', class: 'g-btn is-text is-small', onclick: async () => { await api.tickets.setStatus([t.n], 'open'); await refresh(); } }, 'Open it again') : null;
    right.replaceChildren(
      el('div', { class: 'g-tk-thead' },
        el('div', { class: 'g-tk-ttext' }, el('h2', { text: t.title }), el('div', { class: 'g-cap', text: `${t.label}, ${when(t.made)}, opened from ${FROM[t.route]}` })),
        ...(reopen ? [reopen] : []),
        el('span', { class: 'g-chip g-tk-st', dataset: { status: t.status } }, el('span', { class: `g-tk-dot${t.status === 'open' ? ' g-halo' : ''}` }), STATUS[t.status])),
      el('div', { class: 'g-tk-msgs', 'aria-live': 'polite' }, ...msgs),
      el('div', { class: `g-tk-res${t.status === 'open' ? ' is-open' : ''}` },
        el('div', { class: 'g-tk-reshead' }, Kit.icon('folder', 20), el('strong', { text: 'Resolution: open the app data folder' }), el('span', { class: 'g-cap', text: 'Removing it clears every lock' })),
        el('div', { class: 'g-tk-pathrow' }, el('div', { class: 'g-tk-path', title: pick().path, text: pick().path }), copy),
        el('div', { class: 'g-tk-pathrow' }, plat, openBtn,
          el('span', { class: 'g-cap g-tk-never', text: here ? 'The desk never deletes anything itself. Close the app before removing the folder.' : 'That is where the folder sits on that system. Open works only for this computer.' }))),
      el('p', { class: 'g-tk-sent', text: 'Nothing is sent anywhere and nobody is reading. This desk runs only on this computer.' }),
      ...(state.stamp === t.n ? [el('div', { class: 'g-tk-stampwrap', 'aria-hidden': 'true' }, el('div', { class: 'g-tk-stamp', text: 'RESOLVED' }))] : []));
    Kit.dropdown && Kit.dropdown(plat);
  }

  function draw() { if (!state.ready) return; drawList(); drawTicket(); }

  async function refresh() {
    const r = await api.tickets.list();
    if (!r.ok) return;
    state.tickets = r.tickets;
    state.where = { path: r.path, manager: r.manager, platform: r.platform, others: r.others };
    for (const n of [...state.sel]) if (!state.tickets.some((t) => t.n === n)) state.sel.delete(n);
    if (!current()) state.cur = (state.tickets[0] || {}).n || 0;
    state.ready = true;
    draw();
  }

  // Open a ticket for a lock: { lock, name, route }.
  async function openTicket(o) {
    const r = await api.tickets.open(o);
    if (!r.ok) { Kit.toast(r.error, { error: true }); return null; }
    state.cur = r.ticket.n; state.stamp = 0;
    await refresh();
    Kit.toast(r.again ? `${r.ticket.label} is already open for ${r.ticket.lockName || 'this element'}.` : `Ticket ${r.ticket.label} opened.`);
    return r.ticket;
  }
  async function newTicket(anchor) {
    const locked = (await api.locks.list()).locks.filter((l) => !l.open);
    const rect = anchor.getBoundingClientRect();
    Kit.menu(rect.left, rect.bottom + 6, [
      ...locked.map((l) => ({ label: `Locked out of ${l.name}`, run: () => openTicket({ lock: l.id, name: l.name, route: 'help' }) })),
      locked.length ? { sep: true } : null,
      { label: 'Something else is locked', run: () => openTicket({ route: 'help' }) },
    ].filter(Boolean), { label: 'Open a new ticket' });
  }
  newBtn.addEventListener('click', () => newTicket(newBtn));
  selAll.addEventListener('click', () => {
    const rows = shown();
    if (rows.every((t) => state.sel.has(t.n))) state.sel.clear(); else for (const t of rows) state.sel.add(t.n);
    drawList();
  });
  closeBtn.addEventListener('click', async () => {
    const n = state.sel.size;
    await api.tickets.setStatus([...state.sel], 'closed');
    state.sel.clear();
    await refresh();
    Kit.toast(`Closed ${n} ${n === 1 ? 'ticket' : 'tickets'}.`);
  });
  exportBtn.addEventListener('click', async () => {
    const r = await api.tickets.exportCsv([...state.sel]);
    if (r.ok) Kit.toast(`Exported ${r.count} ${r.count === 1 ? 'ticket' : 'tickets'} to ${r.file}. Nothing was sent.`, { tone: 'ok' });
  });

  ui.onShow('tickets', async (detail) => {
    await refresh();
    if (detail && (detail.lock || detail.create)) await openTicket({ lock: detail.lock || '', name: detail.name || '', route: detail.route || 'help' });
  });
  drawSeg();
  ui.tickets = { refresh, open: openTicket, state: () => state, stampNow: async () => { await api.tickets.setStatus([state.cur], 'resolved'); await refresh(); state.stamp = state.cur; drawTicket(); } };
  ui.addCommand && ui.addCommand({ label: 'Locked out? Open a support ticket', run: () => ui.showWorkspace('tickets', { create: true, route: 'help' }) });
})();
