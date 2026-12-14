// Dim sum surprise: at about one start in ten, never the first, a small card names one dish in
// English and Cantonese with its picture. It flies in at the bottom right, never blocks the
// window, never takes focus, and closes by itself after 8 seconds. It is held back while School
// mode is on, a blocking problem or the Problems page is showing, the first-start guide is open,
// a dialog or two-key confirmation is open, or a task such as a slice is running. Its switch in
// Preferences springs back on: the surprise cannot be turned off. The Dim sum surprise page
// lists the dishes, simulates starts and keeps a log of the real ones.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const api = window.bsg;
  const Kit = window.Kit;
  const el = Kit.el;
  const SVG = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs, ...kids) => { const n = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v); n.append(...kids); return n; };
  const moving = () => document.body.classList.contains('bsg-anim') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const yue = () => ui.look().language === 'yue';
  const SHOW_MS = 8000;

  // ---------- What holds a surprise back ----------
  const CONDITIONS = [
    { id: 'first', label: 'First start', now: () => !!(state.launch && state.launch.first) },
    { id: 'problem', label: 'Problem screen open', now: () => ui.current() === 'problems' || (ui.problems && ui.problems.counts().blocking > 0) },
    { id: 'update', label: 'Update installing', now: () => !!(ui.updateInstalling && ui.updateInstalling()) },
    { id: 'task', label: 'Task in progress', now: () => document.body.classList.contains('g-busy') || !!(ui.firstStart && ui.firstStart.isOpen())
      || !!document.querySelector('dialog[open], .g-twokey:not([hidden]), .g-dialog-back:not([hidden])') },
    { id: 'school', label: 'School mode', now: () => !!ui.inForce().school },
    { id: 'motion', label: 'Reduced motion', now: () => !moving(), soft: true },
  ];
  const holdNow = () => CONDITIONS.find((c) => !c.soft && c.now()) || null;

  const state = { launch: null, card: null, timer: 0, left: SHOW_MS, since: 0, log: [], sims: [], dishes: [], simN: 0, simOn: new Set(), roll: null, simOut: '' };

  // ---------- The card ----------
  function closeCard() {
    const n = state.card;
    if (!n) return;
    state.card = null;
    clearTimeout(state.timer);
    n.classList.add('is-out');
    setTimeout(() => n.remove(), moving() ? 420 : 0);
  }
  function steam() {
    return svg('svg', { class: 'g-ds-steam', viewBox: '0 0 60 40', width: '60', height: '40', 'aria-hidden': 'true' },
      ...[14, 30, 46].map((x) => svg('path', { d: `M${x} 36 Q${x - 6} 26 ${x} 18 Q${x + 6} 10 ${x} 2` })));
  }
  function ring() {
    return svg('svg', { class: 'g-ds-ring', viewBox: '0 0 36 36', width: '28', height: '28', 'aria-hidden': 'true' },
      svg('circle', { cx: '18', cy: '18', r: '15', class: 'g-ds-ring-bg' }),
      svg('circle', { cx: '18', cy: '18', r: '15', pathLength: '100', class: 'g-ds-ring-fg', transform: 'rotate(-90 18 18)' }));
  }
  function startTimer(card) {
    state.since = Date.now();
    clearTimeout(state.timer);
    state.timer = setTimeout(() => { if (state.card === card) closeCard(); }, state.left);
  }
  // The ring empties as the 8 seconds run out, and stops while the card is held.
  function tickRing(card) {
    if (state.card !== card) return;
    const left = card.classList.contains('is-held') ? state.left : Math.max(0, state.left - (Date.now() - state.since));
    const fg = card.querySelector('.g-ds-ring-fg');
    if (fg) fg.style.strokeDashoffset = String(Math.round(1000 * (1 - left / SHOW_MS)) / 10);
    requestAnimationFrame(() => tickRing(card));
  }
  function showCard(d) {
    closeCard();
    const pic = d.photo
      ? el('img', { class: 'g-ds-img', src: d.photo, width: 112, height: 112, alt: yue() ? d.altYue : d.alt, draggable: 'false' })
      : el('span', { class: 'g-ds-plate', role: 'img', 'aria-label': `No picture of ${d.en}` }, Kit.icon('image', 34));
    const desc = (yue() && d.descYue) || d.desc;
    const card = el('aside', { class: 'g-ds', role: 'status', 'aria-live': 'polite', 'aria-label': 'Dim sum surprise', dataset: { g: 'card', tilt: String(Math.random() < 0.5 ? 'a' : 'b') } },
      el('span', { class: 'g-ds-burst', 'aria-hidden': 'true' }, el('i'), el('i'), el('i')),
      el('div', { class: 'g-ds-left' }, steam(), pic,
        el('span', { class: 'g-chip g-ds-src', text: d.photo ? 'Public catalogue' : 'No picture' })),
      el('div', { class: 'g-ds-text' },
        el('div', { class: 'g-ds-top' }, el('span', { class: 'g-lbl', text: 'Dim sum surprise' }), ring(),
          el('button', { type: 'button', class: 'g-ibtn g-ds-x', 'aria-label': 'Close the dim sum card', onclick: closeCard }, Kit.icon('x', 16))),
        el('strong', { class: 'g-ds-en', text: d.en, dataset: { noWords: '' } }),
        el('div', { class: 'g-ds-zh', lang: 'zh-HK', text: d.zh, dataset: { noWords: '' } }),
        d.jyutping ? el('div', { class: 'g-cap', text: `Cantonese: ${d.jyutping}` }) : null,
        desc ? el('p', { class: 'g-cap g-ds-desc', text: desc, lang: yue() && d.descYue ? 'zh-HK' : 'en' }) : null,
        el('div', { class: 'g-cap g-ds-foot', text: d.photo ? 'Photo from the public dim sum catalogue. Closes by itself in 8 s.' : `${d.why || 'No picture of this dish could be fetched.'} Closes by itself in 8 s.` })));
    // Hovering or tabbing in holds the card and its countdown.
    const hold = () => { if (state.card !== card) return; clearTimeout(state.timer); state.left = Math.max(1200, state.left - (Date.now() - state.since)); card.classList.add('is-held'); };
    const go = () => { if (state.card !== card || card.matches(':hover, :focus-within')) return; card.classList.remove('is-held'); startTimer(card); };
    card.addEventListener('mouseenter', hold); card.addEventListener('focusin', hold);
    card.addEventListener('mouseleave', go); card.addEventListener('focusout', () => setTimeout(go, 0));
    card.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeCard(); });
    document.body.append(card);
    state.card = card;
    state.left = SHOW_MS;
    requestAnimationFrame(() => card.isConnected && card.classList.add('is-in'));
    startTimer(card);
    tickRing(card);
    if (ui.voice) ui.voice.narrate(`Dim sum surprise. ${d.en}.`, 'reminder');
  }

  /** Fetches one dish and shows it. force: from a button, so it skips the holds but School mode. */
  async function show(force = false, pick = null) {
    if (ui.inForce().school) { if (force) Kit.toast('The dim sum surprise is left out while School mode is on.', { tone: 'warn' }); return { held: 'School mode' }; }
    const held = !force && holdNow();
    if (held) return { held: held.label };
    let d;
    try { d = await api.dimsum.dish(pick ? { pick } : {}); } catch (e) { d = { none: true, why: String(e && e.message || e) }; }
    if (d.none) { if (force) Kit.toast(d.why, { tone: 'warn' }); return { held: 'no dish could be read' }; }
    if (!force && holdNow()) return { held: holdNow().label };
    showCard(d);
    return { shown: d.en };
  }

  // ---------- Each start: one draw ----------
  async function atStart() {
    try { state.launch = await api.dimsum.launch(); } catch { return; }
    const L = state.launch;
    if (!L.drawn) { refreshLog(); return; }
    setTimeout(async () => {
      const r = await show(false);
      const o = r.shown ? { kind: 'shown', out: `Shown: ${r.shown}`, dish: r.shown } : { kind: 'held', out: `Drawn, held back: ${String(r.held).toLowerCase()}` };
      await api.dimsum.outcome({ k: L.k, ...o });
      refreshLog();
    }, 1500);
  }

  // ---------- The switch that springs back (here and in Preferences) ----------
  function springSwitch() {
    const input = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Dim sum surprise', checked: true });
    const note = el('div', { class: 'g-ds-note', role: 'status', hidden: true }, Kit.icon('info', 16), el('span', { text: 'This surprise cannot be turned off. The switch is back on.' }));
    let n = 0;
    input.addEventListener('change', () => {
      if (input.checked) return;
      n += 1;
      const box = input.closest('.g-switch');
      box && box.classList.add('is-spring');
      setTimeout(() => { input.checked = true; box && box.classList.remove('is-spring'); }, moving() ? 650 : 0);
      note.hidden = false;
      note.classList.remove('is-shake-a', 'is-shake-b');
      void note.offsetWidth;
      note.classList.add(n % 2 ? 'is-shake-a' : 'is-shake-b');
    });
    return { input, note, node: el('label', { class: 'g-switch g-ds-switch' }, input, el('span')) };
  }

  // ---------- The page ----------
  const root = document.getElementById('ws-dimsum');
  const find = Kit.search({ label: 'Search dishes', placeholder: 'Search dishes', onChange: () => drawDishes() });
  const dishCount = el('span', { class: 'g-chip' });
  const grid = el('div', { class: 'g-ds-grid', role: 'list', 'aria-label': 'Dishes' });
  const showNow = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => show(true) }, Kit.icon('spark', 18), 'Show one now');
  const stage = el('section', { class: 'g-glass g-stage g-ds-stage', 'aria-label': 'Dishes in the surprise' },
    el('div', { class: 'g-ds-shead' },
      el('div', { class: 'g-ds-htext' }, el('h1', { text: 'Dim sum surprise' }),
        el('div', { class: 'g-cap', text: 'The dishes this app\'s releases are named after. Pick one to see its card.' })),
      dishCount, showNow),
    find.el, grid);

  const rollNum = el('span', { class: 'g-ds-roll', text: '?' });
  const rollRing = svg('svg', { viewBox: '0 0 100 100', width: '96', height: '96', class: 'g-ds-rring', 'aria-hidden': 'true' },
    svg('circle', { cx: '50', cy: '50', r: '42', class: 'g-ds-rring-bg' }),
    svg('circle', { cx: '50', cy: '50', r: '42', pathLength: '100', class: 'g-ds-rring-fg', transform: 'rotate(-90 50 50)' }));
  const simLine = el('div', { class: 'g-ds-simline' });
  const simOut = el('div', { class: 'g-ds-simout' });
  const simCard = el('section', { class: 'g-card g-ds-sim' },
    el('div', {}, el('strong', { text: 'Launch simulator' }), el('div', { class: 'g-cap', text: 'A fresh draw each start, at most one surprise, about 1 in 10.' })),
    el('div', { class: 'g-ds-simrow' }, el('div', { class: 'g-ds-rollbox' }, rollRing, rollNum),
      el('div', { class: 'g-ds-simtext' }, simLine, simOut,
        el('button', { type: 'button', class: 'g-btn is-filled is-small', dataset: { g: 'cta' }, onclick: () => simulate() }, Kit.icon('play', 16), 'Simulate a start'))));

  const condBox = el('div', { class: 'g-ds-conds', role: 'group', 'aria-label': 'Conditions at the next start' });
  const condCard = el('section', { class: 'g-card g-ds-condcard' },
    el('strong', { text: 'Conditions at the next start' }),
    el('div', { class: 'g-cap', text: 'Held back during any of these. A dot marks what is true now.' }),
    condBox);

  const sw = springSwitch();
  const swCard = el('section', { class: 'g-card g-ds-swcard' },
    el('div', { class: 'g-ds-swrow' },
      el('div', { class: 'g-ds-swtext' }, el('strong', { text: 'Dim sum surprise' }),
        el('div', { class: 'g-cap', text: 'Shows one dish at some starts. Cannot be turned off.' })), sw.node),
    sw.note);

  const which = el('select', { 'aria-label': 'Which starts to show' }, ['All starts', 'Surprises only', 'Held back only', 'Simulated only'].map((t, i) => el('option', { value: String(i), text: t })));
  which.addEventListener('change', () => drawLog());
  const logFind = Kit.search({ label: 'Search the launch log', placeholder: 'Search starts or dishes', onChange: () => drawLog() });
  const logList = el('div', { class: 'g-ds-log', role: 'list', 'aria-label': 'Launch log' });
  const logCard = el('section', { class: 'g-card g-ds-logcard' },
    el('div', { class: 'g-ds-loghead' }, el('strong', { text: 'Launch log' }), el('div', { class: 'g-ds-which' }, which)),
    logFind.el, logList);
  Kit.dropdown(which);

  root.append(el('div', { class: 'g-ds-page' }, stage, el('div', { class: 'g-ds-side' }, simCard, condCard, swCard, logCard)),
    el('div', { class: 'g-ds-omit', hidden: true }, Kit.icon('lock', 24), el('p', { text: 'The dim sum surprise is left out while School mode is on.' })));

  // Tile pictures arrive one at a time as tiles scroll into view, and are kept on this computer.
  const thumbs = new Map();
  let thumbQueue = Promise.resolve();
  const seen = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      seen.unobserve(e.target);
      const en = e.target.dataset.dish;
      thumbQueue = thumbQueue.then(async () => {
        if (!thumbs.has(en)) { try { thumbs.set(en, await api.dimsum.thumb(en)); } catch { thumbs.set(en, null); } }
        const src = thumbs.get(en);
        if (src && e.target.isConnected) putThumb(e.target, src);
      });
    }
  });
  function putThumb(box, src) {
    const img = el('img', { src, alt: '', draggable: 'false' });
    img.addEventListener('load', () => img.classList.add('is-on'));
    box.append(img);
  }
  function thumbFor(d, i) {
    const box = el('span', { class: 'g-ds-thumb', dataset: { n: String(i % 3), dish: d.en }, 'aria-hidden': 'true' }, Kit.icon(d.hasPhoto ? 'image' : 'spark', 26));
    if (!d.hasPhoto) return box;
    if (thumbs.get(d.en)) putThumb(box, thumbs.get(d.en));
    else if (!thumbs.has(d.en)) seen.observe(box);
    return box;
  }
  function drawDishes() {
    const m = find.matcher();
    const rows = state.dishes.filter((d) => m.test(`${d.en} ${d.zh} ${d.release}`));
    dishCount.textContent = `${state.dishes.length} ${state.dishes.length === 1 ? 'dish' : 'dishes'}`;
    grid.replaceChildren(...rows.map((d, i) => el('button', { type: 'button', role: 'listitem', class: 'g-ds-tile', style: { animationDelay: `${Math.min(i, 12) * 40}ms` },
      'aria-label': `${d.en}, ${d.zh}. Show its card`, onclick: () => show(true, d.en) },
      thumbFor(d, i),
      el('strong', { text: d.en, dataset: { noWords: '' } }),
      el('span', { class: 'g-ds-tzh', lang: 'zh-HK', text: d.zh, dataset: { noWords: '' } }),
      el('span', { class: 'g-cap', text: `${d.release}${d.hasPhoto ? '' : ', no photo'}` }))),
      ...(rows.length ? [] : [el('p', { class: 'g-cap g-ds-empty', text: state.dishes.length ? 'No dish matches this search.' : 'No dish yet. The dishes come from the release notes, read from GitHub when a surprise shows.' })]));
  }
  function drawConds() {
    condBox.replaceChildren(...CONDITIONS.map((c) => el('button', { type: 'button', class: 'g-ds-cond', 'aria-pressed': String(state.simOn.has(c.id)), title: 'Press to try it in the simulator',
      onclick: () => { state.simOn.has(c.id) ? state.simOn.delete(c.id) : state.simOn.add(c.id); drawConds(); } },
      ...(c.now() ? [el('i', { class: 'g-ds-now', title: 'True now', 'aria-label': 'True now' })] : []), el('span', { text: c.label }))));
  }
  function simulate(fixed = null) {
    state.simN += 1;
    const roll = Number.isInteger(fixed) && fixed >= 1 && fixed <= 100 ? fixed : 1 + Math.floor(Math.random() * 100);
    const held = CONDITIONS.find((c) => !c.soft && state.simOn.has(c.id));
    let kind = 'none'; let out = 'No surprise this start';
    if (roll <= 10 && held) { kind = 'held'; out = `Drawn, held back: ${held.label.toLowerCase()}`; }
    else if (roll <= 10) { kind = 'shown'; out = 'Shown'; }
    rollNum.textContent = String(roll);
    rollNum.classList.remove('is-pop'); void rollNum.offsetWidth; rollNum.classList.add('is-pop');
    simLine.textContent = `Simulated start ${state.simN}: rolled ${roll} of 100`;
    const entry = { k: state.simN, roll, kind, out, sim: true, dish: null };
    state.sims.unshift(entry);
    state.sims = state.sims.slice(0, 40);
    if (kind === 'shown') {
      const pool = state.dishes;
      const d = pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
      entry.out = d ? `Shown: ${d.en}` : 'Shown, but no dish could be read';
      entry.dish = d ? d.en : null;
      if (d && fixed === null) show(true, d.en);
    }
    simOut.textContent = entry.out;
    simOut.dataset.kind = kind;
    drawLog();
  }
  function drawLog() {
    const m = logFind.matcher();
    const w = Number(which.value);
    const all = [...state.sims.map((l) => ({ ...l, name: `Simulated ${l.k}` })), ...state.log.map((l) => ({ ...l, name: `Start ${l.k}` }))];
    const rows = all.filter((l) => (w === 0 || (w === 1 ? l.kind === 'shown' : w === 2 ? l.kind === 'held' : l.sim)) && m.test(`${l.name} ${l.out}`));
    logList.replaceChildren(...rows.map((l) => el('div', { class: 'g-ds-lrow', role: 'listitem', dataset: { kind: l.kind } },
      el('span', { class: 'g-ds-lk', text: l.name }), el('span', { class: 'g-ds-lroll', text: `roll ${l.roll}` }), el('span', { class: 'g-ds-lout', text: l.out }))),
      ...(rows.length ? [] : [el('p', { class: 'g-cap', text: all.length ? 'No start matches.' : 'No start yet.' })]));
  }
  async function refreshLog() {
    try { state.log = (await api.dimsum.log()).log || []; } catch { state.log = []; }
    if (state.launch && state.roll === null) { state.roll = state.launch.roll; rollNum.textContent = String(state.launch.roll); simLine.textContent = `This start, ${state.launch.k}: rolled ${state.launch.roll} of 100`;
      simOut.textContent = state.launch.first ? 'First start: never shown' : state.launch.drawn ? 'Drawn this start' : 'No surprise this start'; }
    drawLog();
  }
  async function refreshDishes() {
    try { state.dishes = await api.dimsum.list(); } catch { state.dishes = []; }
    drawDishes();
  }
  function drawSchool() {
    const off = !!ui.inForce().school;
    root.querySelector('.g-ds-page').hidden = off;
    root.querySelector('.g-ds-omit').hidden = !off;
  }

  ui.onShow('dimsum', () => { drawSchool(); drawConds(); refreshLog(); refreshDishes(); });
  ui.onPrefs(() => { if (ui.current() === 'dimsum') { drawSchool(); drawConds(); } });
  ui.addCommand({ label: 'Show a dim sum surprise now', when: () => !ui.inForce().school, run: () => show(true) });
  ui.addCommand({ label: 'Open the dim sum surprise page', when: () => !ui.inForce().school, run: () => ui.showWorkspace('dimsum') });
  ui.ready.then(() => atStart());

  ui.dimsum = { show, showCard, closeCard, springSwitch, simulate, conditions: () => CONDITIONS.map((c) => ({ id: c.id, label: c.label, now: !!c.now() })),
    state, setSim: (ids) => { state.simOn = new Set(ids); drawConds(); }, refresh: () => { refreshLog(); refreshDishes(); } };
  drawConds();
  drawDishes();
  drawLog();
})();
