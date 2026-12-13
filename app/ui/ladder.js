// The unlock ladder: while a lock is in its wait after five wrong tries, the person can play their
// way out of the wait. Rungs from the top: name a dish from its picture, ten easy sums, hit three
// moles in a 30 second round, and the clock. A wrong answer moves them down a rung. Winning ends the
// wait only: the lock still needs its PIN, password or code, used tries are not given back, and the
// waits keep doubling. The app's background service makes and grades every challenge; this window
// only shows it. School mode leaves the dish rung out.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const api = window.bsg;
  const Kit = window.Kit;
  const el = Kit.el;

  const RUNGS = [
    { key: 'dish', name: 'A dish', cap: 'One picture, four names', title: 'Name this dish', sub: 'Pick the right name and the waiting ends.' },
    { key: 'sums', name: 'Ten easy sums', cap: 'One wrong answer moves you down', title: 'Ten easy sums', sub: 'Answer all ten to end the waiting.' },
    { key: 'moles', name: 'Moles', cap: 'Three moles in 30 seconds', title: 'Hit the moles', sub: 'Hit three moles before the round ends.' },
    { key: 'clock', name: 'The clock', cap: 'Wait out the lockout', title: 'Wait out the clock', sub: 'Nothing to play on this rung.' },
  ];
  const DISHES = ['Har gow', 'Siu mai', 'Char siu bao', 'Egg tart'];
  const WAITS = [['1 min', 12], ['2 min', 22], ['4 min', 40], ['8 min', 72]];

  // ---------- The four dishes, drawn ----------
  const steam = '<g class="g-ld-steam"><path d="M90 40 q-10 -14 0 -28"/></g><g class="g-ld-steam" style="animation-delay:.9s"><path d="M130 34 q-10 -14 0 -28"/></g><g class="g-ld-steam" style="animation-delay:1.7s"><path d="M170 40 q-10 -14 0 -28"/></g>';
  const basket = '<ellipse cx="130" cy="150" rx="118" ry="38" fill="#a8763e"/><rect x="12" y="100" width="236" height="50" fill="#c08a4c"/><path d="M12 112 H248 M12 126 H248 M12 140 H248" stroke="rgba(90,55,20,.35)" stroke-width="2"/><ellipse cx="130" cy="100" rx="118" ry="38" fill="#d9a865"/><ellipse cx="130" cy="100" rx="104" ry="30" fill="#e9dcc0"/>';
  const plate = '<ellipse cx="130" cy="138" rx="118" ry="40" fill="#e9eef2" stroke="rgba(60,80,100,.25)" stroke-width="2"/><ellipse cx="130" cy="132" rx="92" ry="28" fill="#f7fafc"/>';
  const dumpling = (x, y) => `<ellipse cx="${x}" cy="${y}" rx="30" ry="24" fill="#f3ece0" stroke="rgba(120,90,60,.4)" stroke-width="2"/>${[0, 1, 2, 3, 4].map((k) => `<path d="M${x - 18 + k * 9} ${y + 4} q3 -16 6 -18" fill="none" stroke="rgba(120,90,60,.35)" stroke-width="2"/>`).join('')}<ellipse cx="${x - 8}" cy="${y - 12}" rx="12" ry="5" fill="rgba(255,255,255,.7)"/>`;
  const siumai = (x, y) => `<rect x="${x - 22}" y="${y - 14}" width="44" height="34" rx="12" fill="#f2c94c" stroke="rgba(150,110,20,.45)" stroke-width="2"/><ellipse cx="${x}" cy="${y - 14}" rx="22" ry="9" fill="#e9a66b"/><ellipse cx="${x}" cy="${y - 16}" rx="7" ry="4" fill="#e2582d"/><path d="M${x - 20} ${y + 2} q20 8 40 0" fill="none" stroke="rgba(150,110,20,.35)" stroke-width="2"/>`;
  const bao = (x, y) => `<path d="M${x - 32} ${y + 16} q0 -40 32 -40 q32 0 32 40 z" fill="#fbf6ee" stroke="rgba(130,110,90,.35)" stroke-width="2"/><path d="M${x - 10} ${y - 18} l10 -6 l10 6 l-10 10 z" fill="#b94a3c"/><path d="M${x - 14} ${y - 16} q14 12 28 0" fill="none" stroke="rgba(130,110,90,.4)" stroke-width="2"/>`;
  const tart = (x, y) => `<path d="M${x - 36} ${y - 6} ${Array.from({ length: 12 }, (_, i) => `l6 ${i % 2 ? -4 : 4}`).join(' ')} l-6 24 h-60 z" fill="#d79a4e" stroke="rgba(120,70,20,.45)" stroke-width="2"/><ellipse cx="${x}" cy="${y - 4}" rx="32" ry="11" fill="#f7cf3d"/><ellipse cx="${x - 10}" cy="${y - 8}" rx="10" ry="3" fill="rgba(255,255,255,.6)"/>`;
  const PICTURES = [
    { label: 'A steamer basket of pleated, see-through prawn dumplings', svg: steam + basket + dumpling(92, 96) + dumpling(150, 88) + dumpling(126, 112) + dumpling(182, 106) },
    { label: 'A steamer basket of open-topped yellow pork dumplings with an orange dot on top', svg: steam + basket + siumai(96, 96) + siumai(160, 90) + siumai(130, 116) + siumai(188, 110) },
    { label: 'A steamer basket of fluffy white buns, split on top to show red filling', svg: steam + basket + bao(96, 100) + bao(166, 96) + bao(130, 116) },
    { label: 'A plate of round tarts with fluted pastry and bright yellow custard', svg: plate + tart(92, 128) + tart(168, 128) + tart(130, 112) },
  ];
  const picture = (i) => {
    const p = PICTURES[i] || PICTURES[0];
    const box = el('span', { class: 'g-ld-dishart' });
    box.innerHTML = `<svg viewBox="0 0 260 200" role="img" aria-label="${p.label}">${p.svg}</svg>`;
    return box;
  };
  const MOLE = '<svg viewBox="0 0 60 50" aria-hidden="true"><ellipse cx="30" cy="30" rx="20" ry="20" fill="#8a6a52"/><ellipse cx="30" cy="36" rx="10" ry="7" fill="#e8c7aa"/><circle cx="23" cy="24" r="3" fill="#1a1a1a"/><circle cx="37" cy="24" r="3" fill="#1a1a1a"/><ellipse cx="30" cy="31" rx="4" ry="3" fill="#d46a7a"/></svg>';

  const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const schoolForced = () => !!(ui.inForce && ui.inForce().school);

  let open = null;   // the dialog now showing

  // open(lock): lock is { id, name, lockouts, kinds } from the Locks list.
  async function openLadder(lock, { rung: wanted } = {}) {
    if (open) open.close();
    const st = { lock, school: schoolForced(), rung: 0, floor: 0, ch: null, fail: '', waitMs: 0, uses: 0, usesMax: 3, timers: [], hits: [], step: 0 };
    const first = await api.locks.ladderState(lock.id, { school: st.school });
    if (!first.ok) { Kit.toast(first.error, { tone: 'warn' }); return; }
    Object.assign(st, { floor: first.floor, waitMs: first.waitMs, uses: first.uses, usesMax: first.usesMax });
    st.waitEnds = Date.now() + st.waitMs;
    // The whole wait this lockout started with: 1, 2, 4 or 8 minutes.
    st.fullWait = Math.max(st.waitMs, Math.min(60000 * 2 ** Math.max(0, (lock.lockouts || 1) - 1), 480000));

    const rungList = el('div', { class: 'g-ld-rungs', role: 'group', 'aria-label': 'Rungs of the ladder' });
    const schoolSw = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'School mode', checked: st.school, disabled: schoolForced() });
    const schoolRow = el('div', { class: 'g-ld-school' },
      el('div', { class: 'g-ld-schooltext' }, el('b', { text: 'School mode' }), el('span', { class: 'g-cap', text: 'Starts at the sums.' }),
        el('small', { text: schoolForced() ? 'On, because School mode is on in Preferences' : 'Default from School mode in Preferences' })),
      el('label', { class: 'g-switch' }, schoolSw, el('span')));
    const left = el('section', { class: 'g-card g-ld-left' },
      el('div', { class: 'g-ld-lhead' }, el('span', { class: 'g-ld-badge' }, Kit.icon('arrow', 20)),
        el('div', {}, el('h2', { text: 'The way back in' }), el('span', { class: 'g-cap', text: 'Win a rung and the wait ends' }))),
      rungList, el('p', { class: 'g-cap g-ld-schoolnote', hidden: true, text: 'School mode is on, so the dish rung is left out and the ladder starts at the sums.' }), schoolRow);

    const title = el('h1', { class: 'g-ld-title' });
    const sub = el('div', { class: 'g-cap' });
    const chip = el('span', { class: 'g-chip g-ld-chip' }, el('span', { class: 'g-ld-dot' }), el('span', { text: 'One-use challenge, 2 min' }));
    const fail = el('div', { class: 'g-ld-fail', role: 'alert', hidden: true });
    const stage = el('div', { class: 'g-ld-stage' });
    const foot = el('span', { class: 'g-cap g-ld-foot' });
    const closeBtn = el('button', { type: 'button', class: 'g-btn is-text' }, 'Close');
    const mid = el('section', { class: 'g-card g-ld-mid' },
      el('div', { class: 'g-ld-mhead' }, el('div', { class: 'g-ld-mtext' }, title, sub), chip), fail, stage,
      el('div', { class: 'g-ld-mfoot' }, foot, closeBtn));

    const usesText = el('strong');
    const usesBar = el('span', { class: 'g-ld-usesbar' });
    const waitText = el('strong');
    const esc = el('div', { class: 'g-ld-esc' }, ...WAITS.map((w, i) => el('div', { class: 'g-ld-escbar' },
      el('span', { class: 'g-ld-escfill', style: { height: `${w[1]}px`, animationDelay: `${(0.3 + i * 0.06).toFixed(2)}s` }, dataset: { now: String(i === Math.min(3, Math.max(0, (lock.lockouts || 1) - 1))) } }),
      el('span', { class: 'g-cap', text: w[0] }))));
    const right = el('section', { class: 'g-card g-ld-right' },
      el('strong', { class: 'g-ld-rhead', text: 'What the ladder can and cannot do' }),
      el('div', { class: 'g-ld-fact' }, el('div', { class: 'g-ld-factrow' }, el('span', { class: 'g-lbl', text: 'Wait left' }), waitText),
        el('div', { class: 'g-cap', text: 'Winning a rung ends it. Then one try, not five: used tries are not given back.' })),
      el('div', { class: 'g-ld-fact' }, el('div', { class: 'g-ld-factrow' }, el('span', { class: 'g-lbl', text: 'Ladder this hour' }), usesText),
        el('div', { class: 'g-ld-uses' }, usesBar), el('div', { class: 'g-cap', text: 'Capped over a rolling hour, across every lock.' })),
      el('div', { class: 'g-ld-fact' }, el('span', { class: 'g-lbl', text: 'Waits after each lockout' }), esc,
        el('div', { class: 'g-cap', text: 'Doubles every time, up to 8 minutes. The ladder never changes this.' })),
      el('div', { class: 'g-ld-rules' }, ...['Clears the waiting, never the PIN, password or code.', 'Never gives used tries back.', 'Leaves the doubling waits as they are.']
        .map((t) => el('div', { class: 'g-ld-rule' }, Kit.icon('check', 16), el('span', { text: t })))));

    const box = el('div', { class: 'g-dialog g-ld', role: 'dialog', 'aria-modal': 'true', 'aria-label': `The unlock ladder for ${lock.name}` }, left, mid, right);
    const scrim = el('div', { class: 'g-scrim g-ld-scrim' }, box);
    const clearTimers = () => { for (const t of st.timers) { clearTimeout(t); clearInterval(t); } st.timers = []; };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    const ticker = setInterval(() => tick(), 1000);
    function close() {
      clearTimers(); clearInterval(ticker);
      scrim.remove(); document.removeEventListener('keydown', key, true);
      if (open && open.box === box) open = null;
      ui.locks && ui.locks.refresh();
    }
    closeBtn.addEventListener('click', close);
    document.addEventListener('keydown', key, true);

    function tick() {
      const left = st.waitEnds - Date.now();
      waitText.textContent = clock(left);
      if (st.rung === 3) drawClock();
      if (left <= 0 && !st.won) { Kit.toast(`${lock.name}: the wait is over. One more try is open.`, { tone: 'ok' }); close(); }
    }
    function drawSide() {
      usesText.textContent = `${st.uses} of ${st.usesMax}`;
      usesBar.style.width = `${Math.round(Math.min(1, st.uses / st.usesMax) * 100)}%`;
      left.querySelector('.g-ld-schoolnote').hidden = !st.school;
      rungList.replaceChildren(...RUNGS.map((r, i) => ({ r, i })).filter((o) => !(st.school && o.i === 0)).map((o, n) => {
        const on = o.i === st.rung, closed = o.i < st.floor;
        return el('button', { type: 'button', class: `g-ld-rung${on ? ' is-on' : ''}${closed ? ' is-closed' : ''}`, 'aria-current': on ? 'step' : 'false', disabled: closed,
          onclick: () => go(o.i) },
          el('span', { class: `g-ld-n${on ? ' g-halo' : ''}`, text: String(n + 1) }),
          el('span', { class: 'g-ld-rtext' }, el('b', { text: o.r.name }), el('span', { class: 'g-cap', text: closed ? 'Closed for this wait' : o.r.cap })));
      }));
    }
    function heading() {
      const r = RUNGS[st.rung];
      title.textContent = r.title;
      sub.textContent = st.rung === 1 && st.ch ? `Answer all ten to end the waiting. ${10 - st.step} to go.` : r.sub;
      chip.hidden = st.rung === 3;
      foot.textContent = st.rung === 3 ? 'Answers are graded by the app’s background service, never in this window.'
        : 'Each answer is checked once against a one-use challenge. A replayed or expired one is refused.';
    }
    function showFail(text) {
      fail.replaceChildren(Kit.icon('warn', 18), el('span', { text }));
      fail.hidden = !text;
      if (text) { fail.classList.remove('g-shake'); void fail.offsetWidth; fail.classList.add('g-shake'); }
    }

    async function go(i, keepFail) {
      clearTimers();
      if (!keepFail) showFail('');
      st.rung = i; st.ch = null; st.step = 0; st.hits = [];
      heading(); drawSide();
      if (i === 3) { stage.replaceChildren(); drawClock(); return; }
      stage.replaceChildren(el('div', { class: 'g-ld-wait g-cap', text: 'Getting a challenge…' }));
      const r = await api.locks.ladderStart(lock.id, RUNGS[i].key, { school: st.school });
      if (!r.ok) {
        showFail(r.error);
        if (r.capped) { st.floor = 3; st.rung = 3; heading(); drawSide(); stage.replaceChildren(); drawClock(); }
        return;
      }
      Object.assign(st, { ch: r, floor: r.floor, uses: r.uses });
      heading(); drawSide();
      ({ dish: drawDish, sums: drawSums, moles: drawMoles })[RUNGS[i].key]();
    }
    async function reply(answer) {
      const r = await api.locks.ladderAnswer(st.ch.challenge, answer);
      if (!r.ok) { showFail(r.error); if (r.expired) go(st.rung, true); return null; }
      if (r.won) { won(); return r; }
      if (r.down) { st.floor = r.floor; showFail(r.error); go(r.floor, true); return r; }
      return r;
    }
    function won() {
      st.won = true; clearTimers();
      const back = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' } }, Kit.icon('key', 18), 'Back to the unlock prompt');
      const done = el('div', { class: 'g-ld-won' }, el('div', { class: 'g-ld-wonbox g-glass' },
        el('span', { class: 'g-ld-wonicon' }, Kit.icon('check', 44)),
        el('h2', { text: 'Waiting cleared' }),
        el('p', { class: 'g-cap', text: `You can try ${lock.name} again now. Its ${lock.kinds.map((k) => ({ pin: 'PIN', password: 'password', otp: 'code' }[k])).join(' and ')} ${lock.kinds.length > 1 ? 'are' : 'is'} still needed, and you have one try before the next, longer wait.` }), back));
      box.append(done);
      const r = box.getBoundingClientRect();
      Kit.celebrate(r.left + r.width / 2, r.top + r.height / 2);
      back.addEventListener('click', () => { close(); ui.locks && ui.locks.focusPrompt && ui.locks.focusPrompt(lock.id); });
      back.focus();
    }

    function drawDish() {
      const opts = st.ch.options.map((name) => el('button', { type: 'button', class: 'g-btn is-tonal g-ld-opt', onclick: () => reply({ name }) }, name));
      stage.replaceChildren(el('div', { class: 'g-ld-swap g-ld-dish' }, el('span', { class: 'g-ld-float' }, picture(st.ch.dish)), el('div', { class: 'g-ld-dishopts' }, ...opts)));
      opts[0].focus();
    }
    function drawSums() {
      const s = st.ch.sums[st.step];
      const opts = s.options.map((v) => el('button', { type: 'button', class: 'g-btn is-tonal g-ld-sumopt', onclick: async () => {
        for (const b of opts) b.disabled = true;
        const r = await reply({ index: st.step, value: v });
        if (r && r.ok && !r.won && !r.down) { st.step = r.next; heading(); drawSums(); }
      } }, String(v)));
      stage.replaceChildren(el('div', { class: 'g-ld-swap g-ld-sums' },
        el('span', { class: 'g-lbl', text: `Sum ${st.step + 1} of 10` }),
        el('div', { class: 'g-ld-sum', text: s.text, 'aria-live': 'polite' }),
        el('div', { class: 'g-ld-sumopts' }, ...opts),
        el('div', { class: 'g-ld-pips' }, ...Array.from({ length: 10 }, (_, i) => el('span', { class: i < st.step ? 'is-done' : i === st.step ? 'is-now' : '' })))));
      opts[0].focus();
    }
    function drawMoles() {
      const c = st.ch;
      const began = performance.now();
      const got = new Set();
      const holes = Array.from({ length: c.holes }, (_, i) => el('button', { type: 'button', class: 'g-ld-hole', 'aria-label': `Empty hole ${i + 1}` }));
      const count = el('strong', { text: `0 of ${c.need} moles` });
      const bar = el('span', { class: 'g-ld-roundbar' });
      const paint = () => { bar.style.transform = `scaleX(${Math.max(0, 1 - (performance.now() - began) / c.roundMs).toFixed(3)})`; };
      paint();
      st.timers.push(setInterval(paint, 100));
      const up = new Map();   // hole to mole index
      holes.forEach((h, i) => h.addEventListener('pointerdown', () => {
        const m = up.get(i);
        if (m == null || got.has(m)) return;
        got.add(m);
        st.hits.push({ mole: m, at: Math.round(performance.now() - began) });
        h.classList.add('is-got'); h.setAttribute('aria-label', `Mole ${m + 1}, already counted`);
        count.textContent = `${got.size} of ${c.need} moles`;
        if (got.size >= c.need) count.classList.add('is-enough');
      }));
      // Keyboard: Enter or Space on a hole counts too.
      holes.forEach((h) => h.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); h.dispatchEvent(new PointerEvent('pointerdown')); } }));
      c.moles.forEach((m, n) => {
        st.timers.push(setTimeout(() => {
          const h = holes[m.hole];
          up.set(m.hole, n);
          h.classList.remove('is-got'); h.classList.add('is-up');
          h.setAttribute('aria-label', `Mole in hole ${m.hole + 1}`);
          const mole = el('span', { class: 'g-ld-mole' }); mole.innerHTML = MOLE;
          h.replaceChildren(mole);
          st.timers.push(setTimeout(() => {
            if (up.get(m.hole) === n) up.delete(m.hole);
            h.classList.remove('is-up');
            if (!got.has(n)) h.replaceChildren();
            h.setAttribute('aria-label', `Empty hole ${m.hole + 1}`);
          }, c.upMs));
        }, m.at));
      });
      st.timers.push(setTimeout(() => reply({ hits: st.hits }), c.roundMs + 400));
      stage.replaceChildren(el('div', { class: 'g-ld-swap g-ld-moles' },
        el('div', { class: 'g-ld-holes' }, ...holes),
        el('div', { class: 'g-ld-round' }, bar),
        el('div', { class: 'g-ld-moleline' }, count, el('span', { class: 'g-cap', text: 'Each mole counts once. The round cannot end early.' }))));
      st.moleState = { holes, up, got, began };
    }
    function drawClock() {
      const leftMs = Math.max(0, st.waitEnds - Date.now());
      const total = Math.max(st.fullWait || st.waitMs, 1);
      let ring = stage.querySelector('.g-ld-clock');
      if (!ring) {
        ring = el('div', { class: 'g-ld-swap g-ld-clock' });
        const dial = el('div', { class: 'g-ld-dial' });
        dial.innerHTML = '<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52" class="g-ld-track"/><circle cx="60" cy="60" r="52" class="g-ld-arc" pathLength="100" transform="rotate(-90 60 60)"/><g class="g-ld-hand"><line x1="60" y1="60" x2="60" y2="16"/></g></svg>';
        dial.append(el('div', { class: 'g-ld-clocktext' }, el('strong'), el('span', { class: 'g-cap' })));
        ring.append(dial, el('p', { class: 'g-cap g-ld-clocknote' }));
        stage.replaceChildren(ring);
      }
      ring.querySelector('.g-ld-arc').style.strokeDasharray = `${Math.round(leftMs / total * 100)} 100`;
      ring.querySelector('strong').textContent = clock(leftMs);
      ring.querySelector('.g-ld-clocktext .g-cap').textContent = `left of ${clock(total)}`;
      const at = new Date(st.waitEnds);
      ring.querySelector('.g-ld-clocknote').textContent = `The last rung is simply waiting. Your next try opens at ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}. Nothing here shortens it.`;
    }

    schoolSw.addEventListener('change', async () => {
      st.school = schoolSw.checked;
      const s = await api.locks.ladderState(lock.id, { school: st.school });
      if (s.ok) st.floor = Math.max(st.floor, s.floor);
      if (st.school && st.rung === 0) go(Math.max(1, st.floor)); else drawSide();
    });

    document.body.append(scrim);
    open = { box, close, st, go };
    tick();
    const startAt = wanted != null ? Math.max(RUNGS.findIndex((r) => r.key === wanted), st.floor) : Math.max(st.floor, st.school ? 1 : 0);
    await go(startAt);
    return open;
  }

  ui.ladder = { open: openLadder, close: () => open && open.close(), state: () => open && open.st, go: (i) => open && open.go(i), hitMole: (n) => {
    const ms = open && open.st.moleState; if (!ms) return false;
    for (const [hole, m] of ms.up) if (m === n || n == null) { ms.holes[hole].dispatchEvent(new PointerEvent('pointerdown')); return true; }
    return false;
  } };
  ui.addCommand && ui.addCommand({ label: 'Play to shorten a lock’s wait', run: () => {
    const l = (ui.locks && ui.locks.state().locks || []).find((x) => x.waitMs > 0);
    if (l) openLadder(l); else Kit.toast('No lock is waiting right now.');
  } });
})();
