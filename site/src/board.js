// The project board (board.html): the roadmap in three columns. The page is built with every card in
// To do or Done; this script moves the cards started in this browser to In progress, keeps the column
// counts in step with the search and the label filter, and runs Simulate a Projects limitation.
// Starting a card is kept in this browser only, under bsg-board; nothing is sent anywhere.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const B = window.BSG;
  const board = document.querySelector('[data-board]');
  if (!B || !board) return;
  const { $, $$, toast } = B;
  const KEY = 'bsg-board';
  const load = () => {
    try {
      const o = JSON.parse(localStorage.getItem(KEY) || '{}');
      return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    } catch { return {}; }
  };
  let st = load();
  if (!st.started || typeof st.started !== 'object') st.started = {};
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ schemaVersion: 1, started: st.started })); } catch { /* storage full or off: the move lasts for this visit */ } };
  const col = (id) => $(`[data-col="${id}"]`, board);
  const cards = (id) => $$('[data-item]', $('[data-cards]', col(id)));
  const fmt = (ms) => {
    try {
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
      return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute} ${p.timeZoneName}`;
    } catch { return new Date(ms).toISOString().slice(0, 16).replace('T', ' '); }
  };

  // the roadmap order, so a card that goes back lands where it was
  $$('[data-item]', board).forEach((c, n) => { c.dataset.ord = String(n); });
  // Remember each To do card's own note, so Back to To do puts it back.
  for (const c of cards('todo')) { const n = $('[data-pb-note]', c); if (n) c.dataset.addedNote = n.innerHTML; }
  const land = (c) => {
    if (!B.moving()) return;
    c.classList.remove('pbland'); void c.offsetWidth; c.classList.add('pbland');
  };
  const setStarted = (c, at) => {
    const note = $('[data-pb-note]', c);
    if (at) {
      note.textContent = `Started ${fmt(at)} in this browser`;
      $('[data-pb-hint]', c).textContent = 'In progress until its line is ticked';
    } else {
      note.innerHTML = c.dataset.addedNote || '';
      $('[data-pb-hint]', c).textContent = 'Moves to In progress when the task starts';
    }
    $('[data-start]', c).hidden = !!at;
    $('[data-back]', c).hidden = !at;
    c.classList.toggle('doing', !!at);
  };
  // Started cards whose line has since been ticked, or taken out, are dropped from the record.
  const todoKeys = new Set(cards('todo').map((c) => c.dataset.key));
  let dropped = 0;
  for (const k of Object.keys(st.started)) if (!todoKeys.has(k) || !Number.isFinite(st.started[k])) { delete st.started[k]; dropped++; }
  if (dropped) keep();
  const doing = $('[data-cards]', col('doing'));
  for (const c of cards('todo')) {
    const at = st.started[c.dataset.key];
    if (at) { doing.append(c); setStarted(c, at); }
  }

  // counts per column, after every search or filter
  const recount = () => {
    for (const id of ['todo', 'doing', 'done']) {
      const all = cards(id);
      const shown = all.filter((c) => !c.hidden).length;
      const box = col(id);
      $('[data-n]', box).textContent = shown === all.length ? String(all.length) : `${shown} of ${all.length}`;
      $('[data-col-empty]', box).hidden = !(all.length && !shown);
      $('[data-col-none]', box).hidden = all.length > 0;
    }
  };
  board.addEventListener('bsg:filtered', recount);

  const move = (c, to) => {
    const target = $('[data-cards]', col(to));
    // In progress keeps the newest start first; To do keeps the roadmap's order.
    if (to === 'doing') target.prepend(c);
    else {
      const after = cards('todo').find((x) => Number(x.dataset.ord) > Number(c.dataset.ord));
      target.insertBefore(c, after || null);
    }
    document.dispatchEvent(new Event('bsg:lists'));
    land(c);
  };

  board.addEventListener('click', (e) => {
    const s = e.target.closest('[data-start]');
    const b = e.target.closest('[data-back]');
    const c = (s || b) && (s || b).closest('[data-item]');
    if (!c) return;
    if (s) {
      const at = Date.now();
      st.started[c.dataset.key] = at; keep();
      setStarted(c, at); move(c, 'doing');
      $('[data-back]', c).focus();
      toast('Moved to In progress in this browser.', { kind: 'ok' });
    } else {
      delete st.started[c.dataset.key]; keep();
      setStarted(c, 0); move(c, 'todo');
      $('[data-start]', c).focus();
      toast('Back in To do.', { kind: 'info' });
    }
  });

  // Simulate a Projects limitation: what the page says where GitHub Projects does not work.
  const sim = $('[data-pb-sim]', board);
  const limit = $('[data-pb-limit]', board);
  const link = $('[data-pb-link]', board);
  sim.addEventListener('click', () => {
    const on = sim.getAttribute('aria-checked') !== 'true';
    sim.setAttribute('aria-checked', String(on));
    limit.hidden = !on;
    board.classList.toggle('nopj', on);
    link.className = `chip ${on ? 'warn' : 'ok'} pblink`;
    $('span', link).textContent = on ? 'Projects off, board carries on' : 'Linked';
    if (on) { land(limit); toast('Simulated: GitHub Projects is off. The board carries on from ROADMAP.md.', { kind: 'warn' }); }
  });

  // The switch is a demonstration and always starts off.
  document.dispatchEvent(new Event('bsg:lists'));
  recount();
})();
