// Calibration workspace: pick a test, read the test print, save the value for a printer and Ink.
// Prepare slices with a saved value from then on. This app does not slice the test plates yet, so
// the Print step says where to print one; the Result and Save steps work with any test print.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const C = window.BsgCalibration;
  const api = window.bsg;
  const el = Kit.el;
  const VENDOR = 'BBL';
  const NS = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs = {}) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };

  const st = {
    kind: 0, step: 0, pick: C.middle(C.KINDS[0]), fine: 0, showCur: true, useAll: true, keepOld: true,
    printers: [], inks: [], printer: '', ink: '', inkSet: {}, noz: null, bed: null,
    checks: [false, false, false], history: [], applied: {}, fresh: null, full: false, loaded: false,
  };
  const CHECKS = ['Textured PEI plate is clean', 'Ink is dry and loaded', 'Front door and lid are closed'];
  const kind = () => C.KINDS[st.kind];

  // ---------- Layout, built once ----------
  const ws = document.getElementById('ws-calib');
  const kfind = Kit.search({ label: 'calibrations', placeholder: 'Search calibrations', onChange: renderKinds });
  const hfind = Kit.search({ label: 'calibration history', placeholder: 'Search Ink, printer, kind', onChange: renderHistory });
  const kindsBox = el('div', { class: 'g-cal-kinds', role: 'group', 'aria-label': 'Calibrations' });
  const checksBox = el('div', { class: 'g-cal-checks' });
  const left = el('aside', { class: 'g-glass g-cal-left', 'data-g': 'panel-l', 'aria-label': 'Calibrations' },
    el('span', { class: 'g-eyebrow', text: 'Calibrations' }), kfind.el, kindsBox, el('span', { class: 'g-spacer' }),
    el('div', { class: 'g-card g-cal-before', 'data-g': 'card' }, el('span', { class: 'g-eyebrow', text: 'Before the test print' }), checksBox));

  const headName = el('h1', { class: 'g-cal-title' });
  const headAbout = el('p', { class: 'g-cap g-cal-about' });
  const headTime = el('span', { class: 'g-chip' });
  const headGrams = el('span', { class: 'g-chip' });
  const head = el('section', { class: 'g-card g-cal-head', 'data-g': 'card' },
    el('div', { class: 'g-cal-headtext' }, headName, headAbout), el('div', { class: 'g-cal-headchips' }, headTime, headGrams));

  const stepList = el('ol', { class: 'g-cal-steps' });
  const stepBar = el('i');
  const stepsCard = el('section', { class: 'g-card g-cal-stepcard', 'data-g': 'card', 'aria-label': 'Steps' }, stepList, el('div', { class: 'g-cal-stepbar' }, stepBar));

  const nowTitle = el('h2', { class: 'g-cal-nowtitle' });
  const nowText = el('p', { class: 'g-cap g-cal-nowtext' });
  const body = el('div', { class: 'g-cal-body' });
  const backBtn = el('button', { class: 'g-btn is-tonal', type: 'button', id: 'cal-back' }, Kit.icon('arrow', 18), 'Back');
  backBtn.querySelector('svg').style.transform = 'scaleX(-1)';
  const stepCount = el('span', { class: 'g-cap g-cal-count' });
  const nextLabel = el('span');
  const nextBtn = el('button', { class: 'g-btn is-filled', type: 'button', id: 'cal-next', 'data-g': 'cta' }, nextLabel, Kit.icon('arrow', 18));
  const work = el('section', { class: 'g-card g-cal-work', 'data-g': 'card', 'aria-live': 'polite' },
    el('div', { class: 'g-cal-now' }, nowTitle, nowText), body, el('span', { class: 'g-spacer' }),
    el('div', { class: 'g-cal-foot' }, backBtn, el('span', { class: 'g-spacer' }), stepCount, nextBtn));
  const main = el('div', { class: 'g-cal-main' }, head, stepsCard, work);

  const sparkTitle = el('b');
  const sparkLine = el('span', { class: 'g-cap' });
  const sparkSvg = svg('svg', { viewBox: '0 0 280 80', width: '100%', height: '76', role: 'img' });
  const histList = el('div', { class: 'g-cal-hist', role: 'list', 'aria-label': 'Saved calibration values' });
  const right = el('aside', { class: 'g-glass g-cal-right', 'data-g': 'panel-r', 'aria-label': 'History' },
    el('div', { class: 'g-cal-histhead' }, el('h2', { text: 'History' }), el('span', { class: 'g-cap', text: 'Saved calibration values on this computer' })),
    hfind.el, el('div', { class: 'g-card g-cal-spark', 'data-g': 'card' }, sparkTitle, sparkLine, sparkSvg), histList);
  ws.append(left, main, right);

  // ---------- Left: the kinds and the checklist ----------
  function lastLine(k) {
    const h = C.historyRows(st.history).find((r) => r.kind === k.id);
    if (!h) return 'Not saved yet';
    return `Last: ${h.valueText}, ${new Date(h.when).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
  }
  function renderKinds() {
    const m = kfind.matcher();
    kindsBox.textContent = '';
    const shown = C.KINDS.map((k, i) => ({ k, i })).filter(({ k }) => m.test(`${k.name} ${k.line}`));
    for (const { k, i } of shown) {
      const on = i === st.kind;
      kindsBox.append(el('button', { class: `g-cal-kind${on ? ' is-on' : ''}`, type: 'button', 'aria-pressed': String(on), onclick: () => pickKind(i) },
        el('span', { class: 'g-cal-kindico' }, Kit.icon(k.icon, 22)),
        el('span', { class: 'g-cal-kindtext' },
          el('span', { class: 'g-cal-kindname' }, el('b', { text: k.name }),
            // The order to run them in: flow dynamics first, as Bambu Studio's calibration guide does, then the rest.
            i === 0 ? el('span', { class: 'g-cal-start', title: 'Run this one first: the others measure better once the flow is right' }, Kit.icon('spark', 12), 'Start here')
              : el('span', { class: 'g-cal-order', text: `Step ${i + 1}` })),
          el('span', { class: 'g-cap', text: k.line }), el('span', { class: 'g-cal-last', text: lastLine(k) }))));
    }
    if (!shown.length) kindsBox.append(el('p', { class: 'g-cap', text: 'No calibration matches this search.' }));
  }
  function pickKind(i) {
    st.kind = i; st.step = 0; st.fine = 0;
    st.pick = startLine();
    render();
  }
  function renderChecks() {
    checksBox.textContent = '';
    CHECKS.forEach((label, i) => {
      const on = st.checks[i];
      checksBox.append(el('button', { class: `g-cal-check${on ? ' is-on' : ''}`, type: 'button', 'aria-pressed': String(on), onclick: () => { st.checks[i] = !on; renderChecks(); } },
        el('span', { class: 'g-cal-box' }, on ? Kit.icon('check', 16) : null), label));
    });
  }

  // ---------- The current value, from your calibration or the Ink preset ----------
  function current() {
    const k = kind();
    const own = st.applied[C.slot(st.printer, st.ink)];
    if (own && own[k.key] !== undefined) return { value: Number(own[k.key]), from: 'yours' };
    const v = C.first(st.inkSet[k.key]);
    return v === undefined ? null : { value: v, from: 'preset' };
  }
  // A new test starts on the line of the current value when it is on the print, else in the middle.
  function startLine() {
    const c = current();
    const at = c ? C.lineOf(kind(), c.value) : -1;
    return at >= 0 ? at : C.middle(kind());
  }

  // ---------- Steps ----------
  function renderSteps() {
    stepList.textContent = '';
    C.STEPS.forEach((s, i) => {
      const cls = i < st.step ? 'is-done' : i === st.step ? 'is-now' : '';
      stepList.append(el('li', {}, el('button', { class: `g-cal-step ${cls}`, type: 'button', 'aria-current': i === st.step ? 'step' : 'false', onclick: () => go(i) },
        el('span', { class: 'g-cal-stepdot' }, i < st.step ? Kit.icon('check', 16) : String(i + 1)),
        el('span', { class: 'g-cal-steptext' }, el('b', { text: s[0] }), el('span', { class: 'g-cap', text: i < st.step ? 'Done' : i === st.step ? 'Now' : 'Next' })))));
    });
    stepBar.style.width = `${Math.round((st.step / 3) * 100)}%`;
  }
  function go(i) { st.step = Math.max(0, Math.min(3, i)); render(); }

  // ---------- The test print drawing: one shape per line, as on the board ----------
  function pathFor(k, i) {
    const N = k.count, gap = N > 9 ? 21 : 27, y = 22 + i * gap;
    if (k.shape === 'lines') return `M120 ${y} H250 L262 ${y - 6} L274 ${y} H420 L432 ${y - 6} L444 ${y} H596`;
    if (k.shape === 'patch') return `M140 ${y - 8} H580 V${y - 4} H140 V${y} H580 V${y + 4} H140`;
    if (k.shape === 'tower') { let s = `M250 ${y}`; const a = 2 + i * 1.3; for (let j = 1; j <= 10; j++) s += ` L${250 + j * 16} ${(y - (j % 2 ? a : 0)).toFixed(1)}`; return s; }
    if (k.shape === 'floors') return `M230 ${y + 8} V${y - 10} H410 V${y + 8} M410 ${y - 2} H560`;
    const amp = (N - 1 - i) * 1.6;
    return `M240 ${y + 9} V${y - 9} M400 ${y + 9} V${y - 9} M240 ${y} Q320 ${(y + amp).toFixed(1)} 400 ${y}`;
  }
  function drawing({ pick = -1, mark = -1, printing = false } = {}) {
    const k = kind();
    const gap = k.count > 9 ? 21 : 27;
    const box = svg('svg', { viewBox: '0 0 640 260', width: '100%', height: '100%', role: 'img', 'aria-label': printing ? 'The test pattern' : 'Test pattern with the picked line highlighted' });
    if (mark >= 0) box.append(svg('rect', { class: 'g-cal-mark', x: 104, y: 22 + mark * gap - gap / 2, width: 500, height: gap, rx: 8 }));
    for (let i = 0; i < k.count; i++) {
      const on = i === pick;
      const p = svg('path', { class: `g-cal-line${on ? ' is-on' : ''}${printing ? ' is-print' : ''}`, d: pathFor(k, i), pathLength: 100 });
      p.style.animationDelay = `${(0.3 + i * 0.07).toFixed(2)}s`;
      box.append(p);
      if (!printing) { const t = svg('text', { x: 96, y: 22 + i * gap + 4, 'text-anchor': 'end', class: `g-cal-lbl${on ? ' is-on' : ''}` }); t.textContent = C.fmt(k, C.lineValue(k, i)); box.append(t); }
    }
    if (pick >= 0) {
      const g = svg('g', { class: 'g-cal-pick' });
      g.style.transform = `translateY(${22 + pick * gap}px)`;
      g.append(svg('rect', { x: 612, y: -11, width: 22, height: 22, rx: 11 }), svg('path', { d: 'M618 0 l4 4 l7 -8' }));
      box.append(g);
    }
    return el('div', { class: 'g-cal-stage', 'data-g': 'stage' }, printing ? el('span', { class: 'g-cal-scan', 'aria-hidden': 'true' }) : null, box);
  }

  // ---------- Step bodies ----------
  function field(label, select) { return el('label', { class: 'g-cal-field' }, el('span', { class: 'g-eyebrow', text: label }), select); }
  function slider(label, value, min, max, note, set) {
    const out = el('strong', { text: `${value} °C` });
    const input = el('input', { type: 'range', min, max, value, 'aria-label': label });
    input.addEventListener('input', () => { out.textContent = `${input.value} °C`; set(Number(input.value)); });
    return el('div', { class: 'g-cal-slide' }, el('div', { class: 'g-cal-slidehead' }, el('b', { text: label }), out), input, el('span', { class: 'g-cap', text: note }));
  }
  function stepPreset() {
    const pSel = el('select', { id: 'cal-printer', 'aria-label': 'Printer' });
    const iSel = el('select', { id: 'cal-ink', 'aria-label': 'Ink' });
    for (const p of st.printers) pSel.append(el('option', { value: p.name, text: p.name }));
    for (const f of st.inks) iSel.append(el('option', { value: f.name, text: f.name }));
    if (!st.printers.length) pSel.append(el('option', { value: '', text: 'No printer presets' }));
    if (!st.inks.length) iSel.append(el('option', { value: '', text: 'No Ink presets' }));
    pSel.value = st.printer; iSel.value = st.ink;
    pSel.disabled = !st.printers.length; iSel.disabled = !st.inks.length;
    pSel.addEventListener('change', () => choosePrinter(pSel.value));
    iSel.addEventListener('change', () => chooseInk(iSel.value));
    const pre = { noz: C.first(st.inkSet.nozzle_temperature), bed: C.first(st.inkSet.textured_plate_temp) ?? C.first(st.inkSet.hot_plate_temp) };
    const nodes = [el('div', { class: 'g-cal-grid2' }, field('Printer', pSel), field('Ink', iSel))];
    if (!st.full) nodes.push(el('p', { class: 'g-cal-note' }, Kit.icon('info', 18), el('span', { text: 'Calibration values belong to printer and Ink presets, which come with the full slicing engine. This computer has the walls-only engine, so there are no presets to pick.' })));
    nodes.push(slider('Nozzle temperature', st.noz ?? pre.noz ?? 220, 190, 260, 'For the whole test print. Default from the Ink preset.', (v) => { st.noz = v; }));
    nodes.push(slider('Bed temperature', st.bed ?? pre.bed ?? 55, 30, 90, 'Keeps the test lines stuck down. Default from the Ink preset.', (v) => { st.bed = v; }));
    const frag = el('div', { class: 'g-cal-stack' }, ...nodes);
    Kit.enhance(frag);
    return frag;
  }
  function stepPrint() {
    const k = kind();
    const p = ui.printers ? ui.printers() : { list: [], connected: [] };
    const rows = window.BsgFarm ? window.BsgFarm.rows(p.list, p.connected) : [];
    const busy = rows.find((r) => r.connected && (r.state === 'Printing' || r.state === 'Preparing'));
    const status = busy
      ? el('div', { class: 'g-cal-progress' },
        el('div', { class: 'g-cal-proghead' }, el('span', { class: 'g-cal-dot' }), el('b', { text: `${busy.name} is printing ${busy.job || 'a job'}` }), el('span', { class: 'g-spacer' }), el('span', { class: 'g-cap', text: `${busy.pct ?? 0}%, ${busy.leftText || ''}` })),
        el('div', { class: 'g-cal-progbar' }, el('i', { style: { width: `${busy.pct ?? 0}%` } })))
      : el('div', { class: 'g-cal-progress' }, el('div', { class: 'g-cal-proghead' }, el('span', { class: 'g-cal-dot is-off' }), el('b', { text: rows.some((r) => r.connected) ? 'No connected printer is printing right now' : 'No printer is connected' }),
        el('span', { class: 'g-spacer' }), el('span', { class: 'g-cap', text: 'Progress shows here while one prints' })));
    const temps = el('div', { class: 'g-cal-chips' },
      el('span', { class: 'g-chip', text: `Nozzle ${st.noz ?? C.first(st.inkSet.nozzle_temperature) ?? '?'} °C` }),
      el('span', { class: 'g-chip', text: `Bed ${st.bed ?? C.first(st.inkSet.textured_plate_temp) ?? C.first(st.inkSet.hot_plate_temp) ?? '?'} °C` }),
      el('span', { class: 'g-chip', text: st.ink || 'No Ink picked' }),
      el('span', { class: 'g-chip', text: `${k.count} lines from ${C.full(k, C.lineValue(k, 0))} to ${C.full(k, C.lineValue(k, k.count - 1))}` }));
    return el('div', { class: 'g-cal-stack' }, drawing({ printing: true }), status, temps);
  }
  function stepResult() {
    const k = kind();
    const c = current();
    const curLine = c ? C.lineOf(k, c.value) : -1;
    const v = C.value(k, st.pick, st.fine);
    const range = el('input', { type: 'range', min: 0, max: k.count - 1, value: st.pick, 'aria-label': 'Cleanest line on the test print', id: 'cal-pick' });
    range.addEventListener('input', () => { st.pick = Number(range.value); st.fine = 0; render(); document.getElementById('cal-pick')?.focus(); });
    const fine = (d) => { st.fine = Math.max(-4, Math.min(4, st.fine + d)); render(); };
    const showSw = el('input', { type: 'checkbox', role: 'switch', 'aria-label': "Show the current value's line", checked: st.showCur });
    showSw.addEventListener('change', () => { st.showCur = showSw.checked; render(); });
    const curNote = !c ? 'This Ink preset has no value of its own for this'
      : curLine < 0 ? `Now ${C.full(k, c.value)}, ${c.from === 'yours' ? 'your calibration' : 'from the Ink preset'}, off this print's range`
        : `Now ${C.full(k, c.value)}, ${c.from === 'yours' ? 'your calibration' : 'from the Ink preset'}: line ${curLine + 1}`;
    return el('div', { class: 'g-cal-stack' },
      drawing({ pick: st.pick, mark: st.showCur ? curLine : -1 }),
      el('div', { class: 'g-cal-readrow' },
        el('div', { class: 'g-cal-value' }, el('span', { class: 'g-eyebrow', text: k.short }), el('strong', { class: 'g-hero', 'aria-live': 'polite', text: C.fmt(k, v) }), el('span', { class: 'g-cap', text: k.unit })),
        el('div', { class: 'g-cal-pickbox' }, el('div', { class: 'g-cal-slidehead' }, el('b', { text: 'Cleanest line' }), el('strong', { text: `Line ${st.pick + 1} of ${k.count}` })),
          range, el('div', { class: 'g-cal-ends' }, el('span', { text: C.fmt(k, C.lineValue(k, 0)) }), el('span', { text: C.fmt(k, C.lineValue(k, k.count - 1)) }))),
        el('div', { class: 'g-cal-fine' }, el('b', { text: 'Fine adjust' }),
          el('div', { class: 'g-cal-finerow', role: 'group', 'aria-label': 'Fine adjust' },
            el('button', { class: 'g-ibtn', type: 'button', 'aria-label': 'Lower by one fine step', onclick: () => fine(-1) }, Kit.icon('minus', 18)),
            el('strong', { text: `${st.fine > 0 ? '+' : ''}${C.fmt(k, st.fine * k.fine)}` }),
            el('button', { class: 'g-ibtn', type: 'button', 'aria-label': 'Raise by one fine step', onclick: () => fine(1) }, Kit.icon('plus', 18))))),
      el('label', { class: 'g-cal-switchrow' }, el('span', {}, el('b', { text: "Show the current value's line" }), el('span', { class: 'g-cap', text: curNote })), el('span', { class: 'g-switch' }, showSw, el('span'))));
  }
  function stepSave() {
    const k = kind();
    const v = C.value(k, st.pick, st.fine);
    const sw = (label, note, key) => {
      const input = el('input', { type: 'checkbox', role: 'switch', 'aria-label': label, checked: st[key] });
      input.addEventListener('change', () => { st[key] = input.checked; });
      return el('label', { class: 'g-cal-switchrow' }, el('span', {}, el('b', { text: label }), el('span', { class: 'g-cap', text: note })), el('span', { class: 'g-switch' }, input, el('span')));
    };
    const tile = (label, value, hot) => el('div', { class: `g-cal-tile${hot ? ' is-hot' : ''}`, 'data-g': 'tile' }, el('span', { class: 'g-eyebrow', text: label }), el('b', { text: value }));
    return el('div', { class: 'g-cal-stack' },
      el('div', { class: 'g-cal-grid2' }, tile('Printer', st.printer || 'None picked'), tile('Ink', st.ink || 'None picked'), tile('Calibration', k.name), tile('New value', C.full(k, v), true)),
      // What Save does, as one plain line: nothing here is typed, so it is no field.
      st.ink && st.printer
        ? el('div', { class: 'g-cal-savefor', id: 'cal-savefor', role: 'note' },
          el('span', { class: 'g-cal-savefor-ic' }, Kit.icon('disk', 20)),
          el('span', {}, el('span', { class: 'g-eyebrow', text: 'Save keeps it for' }),
            el('b', { text: `${C.full(k, v)} for ${st.ink} on ${st.printer}` })))
        : el('div', { class: 'g-cal-savefor is-missing', id: 'cal-savefor', role: 'note' },
          el('span', { class: 'g-cal-savefor-ic' }, Kit.icon('warn', 20)),
          el('span', {}, el('b', { text: 'Pick a printer and an Ink on the Preset step first.' }))),
      sw('Use it for every print with this Ink', `Prepare slices with this ${k.short} in place of the Ink preset's own. Default on.`, 'useAll'),
      sw('Keep the old value in history', 'Lets you go back to it later. Default on.', 'keepOld'));
  }

  // ---------- Saving ----------
  async function saveNow() {
    const k = kind();
    const v = C.value(k, st.pick, st.fine);
    if (!st.printer || !st.ink) { Kit.toast('Pick a printer and an Ink on the Preset step first.', { error: true }); go(0); return; }
    nextBtn.disabled = true;
    const r = await api.calibration.save({ kind: k.id, printer: st.printer, ink: st.ink, value: v, useAll: st.useAll, keepOld: st.keepOld });
    nextBtn.disabled = false;
    if (!r || !r.ok) { Kit.toast(r && r.error ? r.error : 'The value could not be saved.', { error: true }); return; }
    st.history = r.history; st.applied = r.applied; st.fresh = r.entry.when;
    document.dispatchEvent(new CustomEvent('bsg:calibration'));
    render();
    const rect = nextBtn.getBoundingClientRect();
    Kit.celebrate(rect.left + rect.width / 2, rect.top);
    const pickAgain = await Kit.dialog({
      title: 'Calibration saved',
      body: el('div', { class: 'g-cal-saved' },
        el('span', { class: 'g-cal-savedico', 'aria-hidden': 'true' }, el('i'), el('i'), Kit.icon('check', 30)),
        el('strong', { class: 'g-hero', text: C.full(k, v) }),
        el('p', { text: st.useAll ? `Kept for ${st.ink} on ${st.printer}. Prepare slices with it from the next slice.` : `Kept in history for ${st.ink} on ${st.printer}. Prepare goes on using the Ink preset's value.` })),
      actions: [
        { label: 'Calibrate another Ink', value: 'again', icon: 'refresh', kind: 'tonal', id: 'cal-again' },
        { label: 'Done', value: 'done', icon: 'check', kind: 'filled', cta: true, id: 'cal-done' },
      ],
      dismissValue: 'done',
    });
    if (pickAgain === 'again') { st.step = 0; st.fine = 0; render(); }
  }

  // ---------- Right: history and the small chart ----------
  function renderHistory() {
    const m = hfind.matcher();
    const rows = C.historyRows(st.history, (t) => m.test(t));
    histList.textContent = '';
    for (const h of rows.slice(0, 60)) {
      const inUse = (st.applied[C.slot(h.printer, h.ink)] || {})[C.kind(h.kind).key] === h.value && h.used !== false;
      histList.append(el('div', { class: `g-card g-cal-hrow${h.when === st.fresh ? ' is-fresh' : ''}`, role: 'listitem', 'data-g': 'card' },
        el('div', { class: 'g-cal-hrowhead' }, el('b', { text: h.ink }), el('span', { class: `g-chip${inUse ? ' is-ok' : ''}`, text: h.valueText })),
        el('span', { class: 'g-cap', text: `${h.kindName}, ${h.printer}` }),
        el('span', { class: 'g-cap', text: `${new Date(h.when).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })}${inUse ? ', in use' : ''}` }),
        h.when === st.fresh ? el('span', { class: 'g-cal-freshbar' }) : null));
    }
    if (!rows.length) histList.append(el('p', { class: 'g-cap', text: st.history.length ? 'No saved value matches this search.' : 'Values you save show here, newest first.' }));
    const k = kind();
    const sp = C.spark(st.history, k.id, st.printer, st.ink);
    sparkTitle.textContent = st.ink ? `${st.ink}, ${k.name.toLowerCase()}` : k.name;
    sparkLine.textContent = sp.points.length ? `${k.short} over the last ${sp.points.length === 1 ? 'run' : `${sp.points.length} runs`}` : 'No saved runs for this printer and Ink yet';
    sparkSvg.textContent = '';
    sparkSvg.style.display = sp.points.length ? '' : 'none';
    sparkSvg.setAttribute('aria-label', `${k.short} trend`);
    sparkSvg.append(svg('path', { d: 'M0 70 H280', class: 'g-cal-sparkbase' }));
    if (sp.path) sparkSvg.append(svg('path', { d: sp.path, class: 'g-cal-sparkline', pathLength: 100 }));
    for (const p of sp.points) sparkSvg.append(svg('circle', { cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: p.last ? 5 : 3.5, class: p.last ? 'is-last' : '' }));
  }

  // ---------- Presets ----------
  async function choosePrinter(name) {
    const r = await api.slicer.profiles({ vendor: VENDOR, printer: name });
    if (!r || !r.ok) return;
    st.printer = r.printer || name;
    st.inks = r.filaments || [];
    const keep = st.inks.some((f) => f.name === st.ink) ? st.ink : (r.default_filament || (st.inks[0] && st.inks[0].name) || '');
    await chooseInk(keep, { quiet: true });
    render();
  }
  async function chooseInk(name, { quiet } = {}) {
    st.ink = name;
    st.noz = null; st.bed = null;
    try { const r = await api.presets.settings({ vendor: VENDOR, kind: 'ink', name }); st.inkSet = r && r.ok ? r.settings : {}; } catch { st.inkSet = {}; }
    st.pick = startLine(); st.fine = 0;
    if (!quiet) render();
  }
  async function load() {
    try { const h = await api.calibration.list(); if (h && h.ok) { st.history = h.history; st.applied = h.applied; } } catch { /* the list stays empty */ }
    const r = await api.slicer.profiles({ vendor: VENDOR }).catch(() => null);
    st.full = !!(r && r.ok && (r.printers || []).length);
    st.printers = st.full ? r.printers : [];
    if (st.full) {
      const info = ui.prepareSettings && ui.prepareSettings.info();
      const want = info && info.full && st.printers.some((p) => p.name === info.printer) ? info.printer : st.printers[0].name;
      await choosePrinter(want);
      if (info && info.full && info.printer === st.printer && info.slots[info.picked] && st.inks.some((f) => f.name === info.slots[info.picked])) await chooseInk(info.slots[info.picked], { quiet: true });
    }
    st.loaded = true;
    render();
  }

  // ---------- Everything ----------
  function render() {
    const k = kind();
    renderKinds();
    renderChecks();
    headName.textContent = k.name;
    headAbout.textContent = k.about;
    headTime.textContent = ''; headTime.append(Kit.icon('clock', 16), k.time);
    headGrams.textContent = ''; headGrams.append(Kit.icon('box', 16), k.grams);
    renderSteps();
    const s = C.STEPS[st.step];
    nowTitle.textContent = s[1];
    nowText.textContent = st.step === 1 ? `Test plates are not sliced here yet. Print the ${k.name.toLowerCase()} test from Bambu Studio on this printer and Ink, then read it in the next step.`
      : st.step === 2 ? k.look : s[2];
    body.textContent = '';
    body.append([stepPreset, stepPrint, stepResult, stepSave][st.step]());
    backBtn.disabled = st.step === 0;
    stepCount.textContent = `Step ${st.step + 1} of 4`;
    nextLabel.textContent = ['Next: the test print', 'The print is done', 'Next: save', `Save ${C.full(k, C.value(k, st.pick, st.fine))}`][st.step];
    nextBtn.disabled = st.step === 3 && (!st.printer || !st.ink);
    renderHistory();
  }
  backBtn.addEventListener('click', () => go(st.step - 1));
  nextBtn.addEventListener('click', () => { if (st.step === 3) saveNow(); else go(st.step + 1); });

  ui.onShow('calib', () => { if (!st.loaded) load(); else render(); });
  ui.calibration = { pickKind, go, state: () => ({ ...st }) };
  render();
})();
