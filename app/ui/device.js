// Device workspace, laid out as its board: the printer chooser, the camera, the job, temperatures, speed and the Ink Dispenser.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const api = window.bsg.printers;
  const hosted = window.bsg.hosted === true;
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const Match = window.BsgMatch;
  const Models = window.BsgPrinterModels;
  let printers = [];
  let listAvailable = false;
  let selected = null;
  const connected = new Set();
  const leaving = new Set();      // printers the person is disconnecting on purpose
  const lastState = new Map();    // the last state each printer reported, to spot a print that fails
  const ACTIVE = ['RUNNING', 'PREPARE', 'PAUSE'];
  const baseName = (p) => String(p).split(/[\\/]/).pop();
  const byId = (id) => printers.find((x) => x.id === id) || {};
  function clearProblems(id) { for (const k of ['printer-connect', 'printer-lost', 'printer-fault', 'send-failed']) ui.problems.resolve(k, id); }

  const STATE_TEXT = { OFFLINE: 'Offline', IDLE: 'Idle', PREPARE: 'Preparing', RUNNING: 'Printing', PAUSE: 'Paused', FINISH: 'Finished', FAILED: 'Failed', SLICING: 'Slicing' };
  const text = (s) => STATE_TEXT[s] || s || 'Unknown';
  const fmt = (v) => (v === undefined || Number.isNaN(v) ? '0' : Math.round(v));

  const pick = $('dv-printer');
  Kit.dropdown(pick);
  pick.addEventListener('change', () => { selected = pick.value || null; renderList(); renderDetail(); });

  function changed() { document.dispatchEvent(new CustomEvent('bsg:printers')); }

  // The printer chooser at the top: one entry a printer, searchable like every list.
  function renderList() {
    const want = printers.map((p) => `${p.id}\u0000${Models.label(p)}\u0000${connected.has(p.id)}`).join('|');
    if (pick.dataset.list !== want) {
      pick.dataset.list = want;
      pick.textContent = '';
      for (const p of printers) pick.append(Kit.el('option', { value: p.id, text: connected.has(p.id) ? Models.label(p) : `${Models.label(p)}, not connected` }));
    }
    if (selected && pick.value !== selected) pick.value = selected;
    pick.disabled = printers.length === 0;
    $('device-empty').hidden = !listAvailable || printers.length > 0;
    // With no printer the top bar keeps only Add printer and the menu: an empty picker and a dead switch read as broken.
    for (const sel of ['.g-dv-pick', '.g-dv-light', '.g-dv-sep']) { const n = document.querySelector('#dv-top ' + sel); if (n) n.hidden = printers.length < 1; }
  }

  // Temperatures of the last ten minutes, for the small lines beside each reading.
  const history = new Map();
  const WINDOW = 10 * 60 * 1000;
  // A printer with two toolheads reports each nozzle in its extruder list: 0 right, 1 left.
  function nozzles(s) {
    const ex = Array.isArray(s.extruders) ? s.extruders : [];
    const right = ex.find((e) => e.id === 0 && Number.isFinite(e.temp));
    const left = ex.find((e) => e.id === 1 && Number.isFinite(e.temp));
    if (!right || !left) return { dual: false, nozzle: s.nozzle, nozzleTarget: s.nozzleTarget };
    return { dual: true, nozzle: right.temp, nozzleTarget: right.target, left: left.temp, leftTarget: left.target };
  }
  function remember(id, s) {
    const h = history.get(id) || { nozzle: [], bed: [], chamber: [], left: [] };
    h.left = h.left || [];
    history.set(id, h);
    const now = Date.now();
    const n = nozzles(s);
    const read = { nozzle: n.nozzle, bed: s.bed, chamber: s.chamber, left: n.left };
    for (const k of ['nozzle', 'bed', 'chamber', 'left']) {
      const v = Number(read[k]);
      if (read[k] === undefined || read[k] === null || !Number.isFinite(v)) continue;
      const list = h[k];
      const last = list[list.length - 1];
      if (last && now - last.t < 4000) last.v = v; else list.push({ t: now, v });
      while (list.length && now - list[0].t > WINDOW) list.shift();
    }
  }
  // A temperature line: the area under it, a dashed target and a pulsing dot on the newest reading.
  const NS = 'http://www.w3.org/2000/svg';
  const svgEl = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); return n; };
  // The area under a line fades from the accent colour to clear.
  function fade(id) {
    const defs = svgEl('defs', {}), grad = svgEl('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 });
    grad.append(svgEl('stop', { offset: 0, class: 'is-fade-top' }), svgEl('stop', { offset: 1, class: 'is-fade-end' }));
    defs.append(grad);
    return defs;
  }
  function sparkline(svg, list, target) {
    svg.textContent = '';
    const g = window.BsgLiveChart.sparkGeometry(list, target);
    if (!g) return;
    svg.append(fade(svg.id + '-fade'));
    svg.append(svgEl('path', { class: 'is-area', d: g.area, fill: `url(#${svg.id}-fade)` }));
    if (g.target !== null) svg.append(svgEl('line', { class: 'is-target', x1: 0, x2: 142, y1: g.target, y2: g.target }));
    svg.append(svgEl('path', { class: 'is-line', d: g.line, pathLength: 100 }));
    svg.append(svgEl('circle', { class: 'is-pulse', cx: g.head.x, cy: g.head.y, r: 4 }));
    svg.append(svgEl('circle', { class: 'is-now', cx: g.head.x, cy: g.head.y, r: 3.4 }));
  }

  // The print's progress over time, one line per printer, kept while the window is open.
  const progressLines = new Map();
  function renderProgressChart(p, s, active) {
    const box = $('dv-prog-chart'), svg = $('dv-prog-svg');
    const line = progressLines.get(p.id);
    const g = active && line && line.points.length >= 2 ? window.BsgLiveChart.progressGeometry(line.points, Date.now() + (Number(s.remainingMin) || 0) * 60000) : null;
    box.hidden = !g;
    if (!g) return;
    svg.textContent = '';
    for (const v of [25, 50, 75]) {
      const y = 150 - v * 1.5;
      svg.append(svgEl('line', { class: 'is-grid', x1: 0, x2: 540, y1: y, y2: y }));
      const t = svgEl('text', { class: 'is-gridtext', x: 536, y: y - 4, 'text-anchor': 'end' }); t.textContent = `${v}%`; svg.append(t);
    }
    svg.append(fade('dv-prog-fade'));
    svg.append(svgEl('path', { class: 'is-area', d: g.area, fill: 'url(#dv-prog-fade)' }));
    svg.append(svgEl('path', { class: 'is-ahead', d: g.ahead }));
    svg.append(svgEl('path', { class: 'is-line', d: g.line }));
    svg.append(svgEl('circle', { class: 'is-pulse', cx: g.head.x, cy: g.head.y, r: 6 }));
    svg.append(svgEl('circle', { class: 'is-now', cx: g.head.x, cy: g.head.y, r: 6 }));
    const label = svgEl('text', { class: 'is-nowtext', x: Math.min(500, Math.max(40, g.head.x)), y: Math.max(14, g.head.y - 14), 'text-anchor': 'middle' });
    label.textContent = `${fmt(g.head.v)}% now`; svg.append(label);
    $('dv-prog-start').textContent = `Started ${fmtTime(new Date(g.start))}`;
    $('dv-prog-now').textContent = `Now ${fmtTime(new Date(g.now))}`;
    $('dv-prog-end').textContent = `Finishes about ${fmtTime(new Date(g.end))}`;
    const pace = window.BsgLiveChart.paceText(window.BsgLiveChart.pace(line.points, g.now));
    $('dv-pace').hidden = !pace;
    $('dv-pace-text').textContent = pace;
    box.setAttribute('aria-label', `Print progress over time: ${fmt(g.head.v)}% now, started ${fmtTime(new Date(g.start))}, finishes about ${fmtTime(new Date(g.end))}.${pace ? ' ' + pace + '.' : ''}`);
  }
  // A temperature ring: the share of the heater's top temperature, drawn as an arc.
  function ring(svg, share, of, value) {
    const f = svg && svg.querySelector('.is-fill');
    if (!f) return;
    const v = Math.max(0, Math.min(1, Number(share) || 0)) * 100;
    f.setAttribute('stroke-dasharray', `${v.toFixed(1)} 100`);
    const n = Number(value);
    svg.querySelector('.is-val').textContent = value === null || value === undefined || !Number.isFinite(n) ? '-' : `${Math.round(n)}°`;
    svg.querySelector('.is-of').textContent = of;
  }
  const deg = (v) => (Number.isFinite(Number(v)) && v !== undefined ? `${Number(v).toFixed(1)} °C` : 'Not reported');
  function heaterState(cur, target) {
    if (!(target > 0)) return cur > 45 ? ['Cooling down', ''] : ['Off', ''];
    if (Math.abs(cur - target) <= 2) return ['Holding at target', 'is-ok'];
    return cur < target ? [`Heating to ${Math.round(target)} °C`, 'is-warn'] : [`Cooling to ${Math.round(target)} °C`, 'is-warn'];
  }
  function trend(list) {
    if (!list || list.length < 2) return 'Reads only';
    const d = list[list.length - 1].v - list[Math.max(0, list.length - 6)].v;
    return d > 0.4 ? 'Rising slowly' : d < -0.4 ? 'Falling slowly' : 'Steady';
  }

  const SPEEDS = { 1: 'Silent, 50 %', 2: '100 %, as sliced', 3: 'Sport, 124 %', 4: 'Ludicrous, 166 %' };
  const fmtTime = (d) => window.BsgTime.clock(d);
  let uploading = false;

  // On a wide window the printer bar becomes the Connection card at the foot of the right column,
  // as on the board; with no printer, or on a narrow window, it stays a bar at the top.
  const wideDevice = typeof window.matchMedia === 'function'
    ? window.matchMedia('(min-width: 1101px) and (min-height: 700px)') : { matches: false, addEventListener() {} };
  const topHome = typeof document.createComment === 'function' ? document.createComment('printer bar') : null;
  if (topHome && $('dv-top') && $('dv-top').before) $('dv-top').before(topHome);
  function placeTop(hasPrinter) {
    const side = document.querySelector && document.querySelector('#device-detail .g-dv-side');
    const top = $('dv-top');
    if (!topHome || !top || !top.classList) return;
    const inSide = !!(hasPrinter && wideDevice.matches && side && document.body.dataset && document.body.dataset.shell2 !== undefined);
    if (inSide && top.parentNode !== side) side.append(top);
    else if (!inSide && top.previousSibling !== topHome) topHome.after(top);
    top.classList.toggle('is-conn', inSide);
  }
  wideDevice.addEventListener('change', () => placeTop(printers.some((x) => x.id === selected)));
  function renderDetail() {
    document.dispatchEvent(new CustomEvent('bsg:device-detail'));   // the door cards follow the chosen printer
    const p = printers.find((x) => x.id === selected);
    placeTop(!!p);
    $('device-detail').hidden = !p;
    $('d-connect').hidden = !p;
    $('d-state').hidden = !p;
    if (!p) { renderDispenser(); return; }
    const s = p.status || {};
    const on = connected.has(p.id);
    // Status and connection pills.
    const st = $('d-state');
    $('d-state-text').textContent = on ? text(s.state) : 'Offline';
    st.className = 'g-pill ' + (!on ? 'is-muted' : s.state === 'FAILED' ? 'is-danger' : s.state === 'PAUSE' ? 'is-warn' : ['RUNNING', 'PREPARE', 'FINISH'].includes(s.state) ? 'is-ok' : 'is-muted');
    $('d-connect-label').textContent = on ? `LAN, ${p.host}` : 'Connect';
    $('dv-conn-where').textContent = on ? 'On your network' : 'Not connected';
    $('dv-conn-detail').textContent = on ? `${p.host}, access code saved` : `${p.host}. Connect to watch and control it.`;
    $('d-connect').title = on ? 'Connected over your network. Press to disconnect.' : 'Connect to this printer on your network';
    $('d-connect').classList.toggle('is-ok', false);
    $('d-light').disabled = !on;
    $('d-light').checked = !!s.light;
    // The job card.
    const printing = on && (s.state === 'RUNNING' || s.state === 'PREPARE');
    const paused = on && s.state === 'PAUSE';
    const active = printing || paused;
    // A printer that is not connected has no progress to show: its last reading may be old.
    const pct = on ? Math.max(0, Math.min(100, Number(s.percent) || 0)) : 0;
    $('d-job').textContent = !on ? `${p.name} is not connected`
      : active ? (s.job || 'Printing')
      : s.state === 'FINISH' ? `${s.job || 'The print'} finished`
      : s.state === 'FAILED' ? `${s.job || 'The print'} failed`
      : 'Ready for the next job';
    $('d-layer').textContent = !on ? `${p.host}. Connect to see its status and send a print.`
      : active ? `Layer ${fmt(s.layer)} of ${fmt(s.totalLayers)}${s.nozzleDiameter ? `, ${s.nozzleDiameter} mm nozzle` : ''}`
      : 'Nothing is printing.';
    $('d-pct').textContent = `${fmt(pct)}%`;
    $('d-pct').hidden = !on;
    $('d-progress').hidden = !on;
    $('d-bar').style.width = `${pct}%`;
    $('d-progress').setAttribute('aria-valuenow', String(Math.round(pct)));
    $('d-progress').classList.toggle('is-busy', printing);
    $('dv-run').hidden = !active;
    $('dv-idle').hidden = active;
    $('d-left').textContent = `${fmt(s.remainingMin)} min left`;
    $('d-finish').textContent = `Finishes ${fmtTime(new Date(Date.now() + (Number(s.remainingMin) || 0) * 60000))}`;
    if (on && active) progressLines.set(p.id, window.BsgLiveChart.track(progressLines.get(p.id), { t: Date.now(), percent: s.percent, job: s.job }));
    renderProgressChart(p, s, on && active);
    $('d-pause').disabled = !printing; $('d-pause').hidden = paused;
    $('d-resume').disabled = !paused; $('d-resume').hidden = !paused;
    $('d-stop').disabled = !active;
    $('d-send-plate').disabled = !on || !ui.gcodePath();
    $('d-send-file').disabled = !on;
    if (!uploading) $('d-upload').textContent = !on ? 'Connect the printer to send a print.' : ui.gcodePath() ? 'A sliced plate is ready to send.' : 'Slice a plate in Prepare, or choose a file.';
    $('dv-cam-layer').textContent = active ? `Layer ${fmt(s.layer)} of ${fmt(s.totalLayers)}` : on ? 'No print' : 'Not connected';
    // Temperatures.
    if (on) remember(p.id, s);
    const h = history.get(p.id) || { nozzle: [], bed: [], chamber: [], left: [] };
    const n = nozzles(s);
    const read = { nozzle: n.nozzle, nozzleTarget: n.nozzleTarget, left: n.left, leftTarget: n.leftTarget, bed: s.bed, bedTarget: s.bedTarget };
    const dual = on && n.dual;
    $('dv-t-left').hidden = !dual;
    $('dv-nozzle-name').textContent = dual ? 'Right nozzle' : 'Nozzle';
    $('dv-temps').classList.toggle('is-dual', dual);
    for (const part of dual ? ['left', 'nozzle', 'bed'] : ['nozzle', 'bed']) {
      const cur = Number(read[part]) || 0, tgt = Number(read[part + 'Target']) || 0;
      const max = part === 'bed' ? 110 : 300;
      $(part === 'left' ? 'd-left-nozzle' : `d-${part}`).textContent = on ? deg(read[part]) : 'Not connected';
      ring($(`dv-${part}-ring`), on ? cur / max : 0, `of ${max}°`, on ? read[part] : null);
      const [stateText, tone] = on ? heaterState(cur, tgt) : ['Offline', ''];
      const el = $(`dv-${part}-state`); el.textContent = stateText; el.className = tone;
      $(`dv-${part}-tgt`).textContent = on ? String(Math.round(tgt)) : '0';
      $(`dv-${part}-down`).disabled = !on || tgt <= 0;
      $(`dv-${part}-up`).disabled = !on || tgt >= max;
      sparkline($(`dv-${part}-spark`), on ? (h[part] || []) : [], tgt);
    }
    const hasChamber = on && Number.isFinite(Number(s.chamber)) && s.chamber !== undefined;
    $('d-chamber').textContent = hasChamber ? deg(s.chamber) : on ? 'Not reported' : 'Not connected';
    $('dv-chamber-state').textContent = hasChamber ? trend(h.chamber) : 'Reads only';
    // H2 printers have a chamber heater and report its target; older ones only read the chamber.
    const heater = on && !!s.chamberHeater;
    const ctgt = Number(s.chamberTarget);
    $('dv-chamber-pill').textContent = !heater ? 'No heater, reads only' : ctgt > 0 ? `Heater on, target ${Math.round(ctgt)} °C` : 'Heater off';
    sparkline($('dv-chamber-spark'), hasChamber ? h.chamber : [], 0);
    ring($('dv-chamber-ring'), hasChamber ? Number(s.chamber) / 65 : 0, 'of 65°', hasChamber ? s.chamber : null);
    // Print speed and the part fan.
    const lvl = Number(s.speedLevel) || 0;
    for (const b of $('dv-speed-seg').querySelectorAll('button')) {
      b.setAttribute('aria-pressed', String(Number(b.dataset.level) === lvl));
      b.disabled = !active;
    }
    $('dv-speed-note').textContent = !on ? 'Not connected' : !active ? 'Changes during a print' : SPEEDS[lvl] || 'As sliced';
    const fan = Number(s.fan);
    const fanKnown = on && Number.isFinite(fan) && s.fan !== undefined;
    if (document.activeElement !== $('dv-fan')) $('dv-fan').value = String(fanKnown ? Math.round(fan / 10) * 10 : 0);
    $('dv-fan').disabled = !on;
    $('dv-fan-text').textContent = fanKnown ? `${Math.round(fan)} %` : on ? 'Not reported' : 'Off';
    $('dv-fan-ic').classList.toggle('is-on', fanKnown && fan > 0);
    $('dv-fan-ic').style.setProperty('--fan-dur', `${fanKnown && fan > 0 ? Math.max(0.4, 3 - fan / 40).toFixed(2) : 2.4}s`);
    renderDispenser();
    renderRack();
  }

  // The Ink Dispenser card: each slot's Ink, colour and amount left, as the printer reports them.
  const disSearch = Kit.search({ label: 'Ink Dispenser slots', placeholder: 'Search slots by Ink or colour', onChange: () => renderDispenser() });
  $('dis-search').append(disSearch.el);
  function swatch(r) {
    const sw = Kit.el('span', { class: 'g-ink-swatch', 'aria-hidden': 'true' });
    if (!r.empty && r.colour) sw.style.setProperty('--sw', r.colour);
    return sw;
  }
  function renderDispenser() {
    const p = printers.find((x) => x.id === selected);
    const on = !!p && connected.has(p.id);
    const box = $('dis-slots');
    if (!on || !window.BsgSend) {
      $('dis-chip').textContent = ''; $('dis-air').textContent = 'Not connected'; $('dis-air').className = 'g-pill is-muted';
      $('dis-search').hidden = true; box.textContent = ''; box.hidden = true; delete box.dataset.drawn;
      $('dis-note').textContent = 'Connect the printer to see its Ink Dispenser.';
      $('dis-note').classList.remove('g-sr');
      return;
    }
    const s = p.status || {};
    const v = window.BsgSend.dispenser(s.trays);
    $('dis-chip').textContent = v.slots ? '' : v.chip;
    $('dis-chip').className = 'g-chip' + (v.slots ? '' : ' is-warn');
    $('dis-air').textContent = v.humidity === null ? 'Humidity not reported' : `Humidity ${Math.round(v.humidity)} %, ${v.humidity <= 20 ? 'dry' : v.humidity <= 40 ? 'fine' : 'damp'}`;
    $('dis-air').title = v.air;
    $('dis-air').className = 'g-pill' + (v.damp ? ' is-warn' : v.humidity === null ? ' is-muted' : '');
    $('dis-note').textContent = v.damp ? v.air : v.note;
    $('dis-note').classList.toggle('is-warn', v.damp);
    // The board shows only the tiles; the plain note stays for screen readers, a warning stays in view.
    $('dis-note').classList.toggle('g-sr', !v.damp && v.rows.length > 0);
    $('dis-search').hidden = v.rows.length < 1;
    const m = disSearch.matcher();
    const shown = v.rows.filter((r) => m.test(r.search));
    box.hidden = !v.rows.length;
    // Status arrives every second or so. Rebuild the tiles only when what they show changes,
    // so the grid does not flash, replay its entry motion or lose its scroll position.
    const drawn = JSON.stringify([p.id, s.activeTray ?? null, v.rows.length, shown.map((r) =>
      [r.index, r.empty, r.name, r.title, r.colour, r.colourText, r.remain, r.label])]);
    if (box.dataset.drawn === drawn) return;
    box.dataset.drawn = drawn;
    box.textContent = '';
    shown.forEach((r, i) => {
      const inUse = s.activeTray !== null && s.activeTray !== undefined && r.index === s.activeTray && !r.empty;
      const fill = r.remain === null ? null : Kit.el('i', { style: { width: `${r.remain}%` } });
      const note = r.empty ? 'Load a spool' : `${r.colourText || 'Colour unknown'}, ${r.remain === null ? 'amount unknown' : `${r.remain} % left`}`;
      const row = Kit.el('div', { class: 'g-ink-slot' + (r.empty ? ' is-empty' : '') + (inUse ? ' is-first' : ''), role: 'listitem', title: r.title, 'aria-label': `${r.index === 254 ? r.label : `Slot ${r.label}`}: ${r.title}${inUse ? ', in use' : ''}, ${note}` },
        Kit.el('div', { class: 'g-ink-slothead' },
          swatch(r),
          Kit.el('small', { text: r.index === 254 ? 'Outside' : `Slot ${r.label}` })),
        // The slot keeps its name; being in use is a badge beside the Ink, not a replacement for the slot.
        Kit.el('div', { class: 'g-ink-namerow' }, Kit.el('b', { text: r.name || r.title }),
          inUse ? Kit.el('em', { class: 'g-ink-inuse', text: 'In use' }) : null),
        Kit.el('span', { class: 'g-ink-note', text: note }),
        Kit.el('div', { class: 'g-ink-bar' + (r.remain === null ? ' is-unknown' : r.remain <= 15 ? ' is-low' : '') }, fill));
      row.style.setProperty('--i', String(i));
      box.append(row);
    });
    if (v.rows.length && !shown.length) box.append(Kit.el('p', { class: 'g-none', text: 'No slot matches this search.' }));
  }

  // The H2C hotend rack, drawn: the toolhead with its mounted hotend over the rack's six
  // positions. Pressing a full position mounts it; with a hotend mounted, an empty position
  // takes it back. Each press is one nozzle_exchange, the same command Bambu Studio sends.
  let rackBusy = false;
  function renderRack() {
    const p = printers.find((x) => x.id === selected);
    const card = $('card-rack');
    const nozzles = p && connected.has(p.id) && Array.isArray(p.status?.nozzles) ? p.status.nozzles : [];
    const rack = nozzles.filter((n) => n.rack).sort((a, b) => a.id - b.id);
    card.hidden = !rack.length;
    if (!rack.length) return;
    const M = window.BsgPrinterModels;
    if (!M) return;
    // The right toolhead takes hotends from the rack; the left one keeps its own (Bambu Studio's
    // MAIN and DEPUTY extruders).
    const mounted = nozzles.find((n) => !n.rack && n.id === 0) || null;
    const left = nozzles.find((n) => !n.rack && n.id === 1) || null;
    const has = (n) => M.holds(n);
    const printing = ['RUNNING', 'PAUSE', 'PREPARE', 'SLICING'].includes(p.status?.state);
    const active = Number.isInteger(p.status?.activeExtruder) ? p.status.activeExtruder : null;
    const sig = JSON.stringify([p.id, nozzles, printing, rackBusy, active]);
    const view = $('rack-view');
    if (view.dataset.drawn === sig) return;
    view.dataset.drawn = sig;
    $('rack-chip').textContent = `${rack.filter(has).length} of ${rack.length} in the rack`;
    const flag = (n) => (n && n.abnormal ? ' Needs a look on the printer screen.' : n && n.unknown ? ' The printer cannot read it yet.' : '');
    const toolhead = (n, side, note) => Kit.el('div', { class: 'g-rack-head' + (has(n) ? ' is-full' : '') + (n && (n.unknown || n.abnormal) ? ' is-odd' : '') + (active === (side === 'Right' ? 0 : 1) && printing ? ' is-active' : '') },
      Kit.el('span', { class: 'g-rack-head-ic', 'aria-hidden': 'true' }, Kit.icon('wrench', 22)),
      Kit.el('div', { class: 'g-rack-head-tx' }, Kit.el('small', { class: 'g-rack-side', text: `${side}, ${note}` }),
        Kit.el('b', { text: !has(n) ? 'No hotend' : n.unknown && !(n.diameter > 0) ? 'Unknown hotend' : [n.diameter > 0 ? `${n.diameter} mm` : 'Unknown size', n.flow].filter(Boolean).join(' ') }),
        Kit.el('small', { text: has(n) ? `${[n.material, n.wear !== null && n.wear !== undefined ? `${n.wear} % worn` : ''].filter(Boolean).join(', ') || 'Mounted'}.${flag(n)}` : 'Toolhead is empty' })));
    const head = Kit.el('div', { class: 'g-rack-heads' + (left ? ' is-two' : '') }, ...(left ? [toolhead(left, 'Left', 'fixed hotend')] : []), toolhead(mounted, 'Right', 'from the rack'));
    const slots = rack.map((n) => {
      const full = has(n);
      const can = !printing && !rackBusy && (full ? !has(mounted) : has(mounted));
      const action = full ? `Mount ${n.label}` : `Put back into ${n.label}`;
      const why = printing ? 'Wait for the print to finish.' : rackBusy ? 'The rack is moving.' : full && has(mounted) ? 'Put the mounted hotend back first.' : !full && !has(mounted) ? 'Nothing is mounted to put back.' : '';
      const sub = full ? (n.tool === 'cutter' ? 'Cutter' : n.unknown && !(n.diameter > 0) ? 'Unknown' : n.diameter > 0 ? `${n.diameter} mm` : 'Unknown size') : 'Empty';
      const flow = full && n.tool !== 'cutter' && n.flow ? n.flow : '';
      return Kit.el('button', { type: 'button', class: 'g-rack-slot' + (full ? ' is-full' : '') + (can ? ' is-ready' : '') + (n.abnormal || n.unknown ? ' is-odd' : ''), disabled: !can,
        title: can ? action : why, 'aria-label': `${n.label}: ${full ? M.describe(n) : 'empty'}. ${can ? action : why}`,
        onclick: () => exchange(p, full ? n.id : 0, full ? 0 : n.id, action) },
      Kit.el('span', { class: 'g-rack-hotend', 'aria-hidden': 'true' }),
      Kit.el('b', { text: n.label }), Kit.el('small', { text: sub }), ...(flow ? [Kit.el('small', { class: 'g-rack-flow', text: flow })] : []));
    });
    view.replaceChildren(head, Kit.el('div', { class: 'g-rack-row', role: 'group', 'aria-label': 'Rack positions' }, ...slots));
    $('rack-note').textContent = printing ? 'Hotends can be changed once the print has finished or been stopped.'
      : has(mounted) ? 'Press an empty position to put the mounted hotend back. Then press a full one to mount it.'
        : 'Press a full position to mount that hotend.';
  }
  async function exchange(p, from, to, action) {
    if (rackBusy) return;
    rackBusy = true; renderRack();
    ui.toast('The toolhead and hotend rack are moving. Keep your hands away from the chamber.', { tone: 'warn', ms: 6000 });
    let r;
    try { r = await api.command(p.id, 'nozzle-exchange', { from, to }); } catch { r = null; }
    if (r?.ok !== true) ui.toast(r?.error || `${action} could not be sent.`, { error: true });
    else { $('rack-note').textContent = `${action}: sent. The rack shows the result when the printer reports it.`; api.command(p.id, 'pushall').catch(() => {}); }
    // The printer reports the new rack in its next status; allow the move time before pressing again.
    setTimeout(() => { rackBusy = false; renderRack(); }, r?.ok ? 20000 : 0);
  }

  const listWarning = Kit.el('div', { class: 'g-card g-list-warning', role: 'alert', hidden: true },
    Kit.el('span', { text: 'Cannot read saved printers. Check secure storage and try again.' }),
    Kit.el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => refresh() }, Kit.icon('refresh', 18), 'Retry'));
  $('dv-top').after(listWarning);
  async function refresh(preferred) {
    let list;
    try { list = await api.list(); } catch { list = null; }
    listAvailable = window.BsgSend.savedPrinters(list) === 'ok';
    if (!listAvailable) {
      $('device-empty').hidden = true;
      listWarning.hidden = false;
      return false;
    }
    listWarning.hidden = true;
    for (const prior of printers) {
      if (window.BsgSend.savedPrinters(list, prior) !== 'ok') connected.delete(prior.id);
    }
    printers = list;
    if (preferred && printers.some((p) => p.id === preferred)) selected = preferred;
    if (!printers.some((p) => p.id === selected)) selected = printers[0]?.id || null;
    renderList(); renderDetail(); changed();
    return true;
  }

  // Device and Send share one form, one validation boundary and one saved list.
  const addForm = $('printer-form');
  const addButton = addForm.querySelector('[type=submit]');
  const modelPick = $('pf-model');
  const codeInput = $('pf-code');
  const codeField = window.BsgPasswordField(codeInput, {
    label: 'Access code', show: 'Show printer access code', hide: 'Hide printer access code',
  });
  const note = Kit.el('p', { id: 'pf-storage', class: 'g-cap',
    text: hosted ? 'The host encrypts and stores the access code. This browser clears the field when you submit or close the form.'
      : 'This computer protects the saved access code with its operating system key store. The field clears when you submit or close the form.' });
  codeField.row.after(note);
  codeInput.setAttribute('aria-describedby', note.id);
  // Native validation can stop a submit before the form handler runs.
  addForm.addEventListener('invalid', codeField.clear, true);

  // Never echo a server response into a credential form, even when the server returns validation details.
  const saveUnconfirmed = 'Could not confirm the save on the host. Check Device before entering the access code again.';
  const desktopUnconfirmed = 'Could not confirm the save on this computer. Check Device before entering the access code again.';
  const saveErrors = new Map([
    ['Secure device storage is unavailable. Restore it before saving this printer.', 'Secure device storage is unavailable. Restore it before saving this printer.'],
    ['This computer has no secure key store, so the access code cannot be saved.', 'Secure storage is unavailable. The access code could not be saved.'],
    ['Approve the exact printer IP in Approved devices on Device.', 'Approve this IP address in Approved devices, then enter the code again.'],
    ['The deployment operator must approve this printer address.', 'Ask the operator to approve this printer address before trying again.'],
    ['The printer list is full.', 'The host printer list is full. Remove an unused printer first.'],
    ['Remove the existing printer entry before replacing its network address or code.', 'This printer is already saved. Select it or remove it before replacing it.'],
    ['This serial is already saved. Choose the existing printer.', 'This printer is already saved. Select it or remove it before replacing it.'],
    ['Enter the printer IP address, like 192.168.1.40', 'Check the printer IP address and enter the access code again.'],
    ['Enter the serial number from the printer screen', 'Check the serial number and enter the access code again.'],
    ['Enter the access code from the printer screen', 'Check the access code on the printer and enter it again.'],
  ]);
  const addError = Kit.el('div', { class: 'g-pf-error', role: 'alert' });
  const addStatus = Kit.el('div', { class: 'g-cap', role: 'status', tabindex: '-1', hidden: true });
  addButton.parentElement.before(addStatus, addError);
  modelPick.append(Kit.el('option', { value: '', text: 'Detect automatically' }));
  for (const model of Models.names) modelPick.append(Kit.el('option', { value: model, text: model }));
  // Printers on this network announce themselves. Picking one fills in its name, model,
  // address and serial; the access code still comes from the printer screen.
  const found = Kit.el('div', { class: 'g-pf-found', role: 'list', 'aria-label': 'Printers found on your network' });
  const foundStatus = Kit.el('p', { class: 'g-cap', role: 'status' });
  const scanButton = Kit.el('button', { type: 'button', class: 'g-btn is-tonal', id: 'pf-scan', onclick: () => scan() },
    Kit.icon('search', 18), 'Find printers');
  const finder = Kit.el('div', { class: 'g-pf-finder', id: 'pf-finder' },
    Kit.el('div', { class: 'g-pf-finderhead' }, Kit.el('strong', { text: 'On your network' }), scanButton), foundStatus, found);
  if (typeof api.discover === 'function') addForm.prepend(finder);
  let scanning = null;
  function fill(p) {
    $('pf-name').value = p.name;
    $('pf-host').value = p.host;
    $('pf-serial').value = p.serial;
    modelPick.value = Models.names.includes(p.model) ? p.model : '';
    foundStatus.textContent = `${p.name} filled in. Enter the access code from its screen.`;
    codeInput.focus();
  }
  function scan() {
    if (scanning || typeof api.discover !== 'function') return scanning;
    scanButton.disabled = true;
    foundStatus.textContent = 'Looking for printers on your network…';
    scanning = (async () => {
      let r;
      try { r = await api.discover(); } catch { r = null; }
      const list = r?.printers || [];
      found.replaceChildren(...list.map((p) => Kit.el('div', { role: 'listitem' },
        Kit.el('button', { type: 'button', class: 'g-btn is-tonal g-pf-hit', disabled: p.saved, onclick: () => fill(p),
          'aria-label': `${p.name}, ${p.model || p.modelCode || 'Bambu Lab printer'}, ${p.host}${p.saved ? ', already saved' : ''}` },
        Kit.icon('printer', 18),
        Kit.el('span', { text: `${p.name} · ${p.model || p.modelCode || 'Bambu Lab'} · ${p.host}${p.saved ? ' · saved' : ''}` })))));
      foundStatus.textContent = !r ? 'Could not look for printers. Enter the details by hand.'
        : list.length ? `${list.length === 1 ? 'One printer' : list.length + ' printers'} found. Pick one to fill in its details.`
        : `No printers answered${r.errors?.length ? ' (' + r.errors.join(', ') + ')' : ''}. Check the printer is on the same network, or enter the details by hand.`;
      scanButton.disabled = false;
      scanning = null;
    })();
    return scanning;
  }
  let editor = null;
  // Move a single approval panel beside the live form. Keeping it outside the
  // form ensures Enter on an address can never submit printer credentials.
  const approvals = window.BsgApprovedDevices?.create(window, (busy) => {
    if (editor) {
      editor.saving = busy;
      addForm.inert = busy;
      editor.onSaving(busy);
    }
    $('d-add').disabled = $('d-add-empty').disabled = busy;
  });
  if (approvals) $('dv-top').after(approvals.panel);
  function useForm(onAdded, onSaving) {
    const owner = {
      form: addForm, onAdded, onSaving, saving: false,
      setSaving(saving) {
        owner.saving = saving;
        if (approvals) approvals.panel.inert = saving;
        addStatus.hidden = !saving;
        addStatus.textContent = saving ? 'Saving printer…' : '';
        addForm.setAttribute('aria-busy', String(saving));
        for (const control of addForm.elements) control.disabled = saving;
        onSaving(saving);
        if (saving) addStatus.focus({ preventScroll: true });
      },
      release() {
        if (editor !== owner) return;
        editor = null;
        addForm.reset();
        codeField.clear();
        modelPick.value = '';
        addError.replaceChildren();
        if (approvals) {
          approvals.collapse();
          $('dv-top').after(approvals.panel);
        }
        $('dv-hold').append(addForm);
      },
    };
    if (approvals) {
      approvals.collapse();
      owner.form = Kit.el('div', { class: 'g-target-pair' }, approvals.panel, addForm);
      if (approvals.busy()) {
        owner.saving = true;
        addForm.inert = true;
        queueMicrotask(() => { if (editor === owner && approvals.busy()) onSaving(true); });
      }
    }
    editor = owner;
    scan();
    return owner;
  }
  addForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const owner = editor;
    if (!owner || owner.saving) return codeField.clear();
    owner.setSaving(true);
    addError.replaceChildren();
    try {
      const result = await api.add({ name: $('pf-name').value, model: modelPick.value, host: $('pf-host').value,
        serial: $('pf-serial').value, accessCode: codeField.take() });
      if (result?.ok !== true) {
        if (editor !== owner) return;
        addError.textContent = saveErrors.get(result?.errors?.[0]) || (hosted ? saveUnconfirmed : desktopUnconfirmed);
        return;
      }
      if (editor !== owner || !addForm.isConnected) return;
      const id = result.printer?.id;
      if (!id || !(await refresh(id)) || window.BsgSend.savedPrinters(printers, result.printer) !== 'ok') throw new Error('Missing saved printer');
      if (editor === owner && addForm.isConnected) {
        owner.onAdded(byId(id), printers.slice());
        if (hosted) ui.toast('Printer saved. The host keeps the encrypted access code.');
      }
    } catch {
      if (editor === owner) addError.textContent = hosted ? saveUnconfirmed : desktopUnconfirmed;
    } finally {
      if (editor === owner) {
        owner.setSaving(false);
        if (addError.textContent) codeInput.focus();
      }
    }
  });

  // Connect one printer; Send print uses this too, so a printer connected there shows as connected here.
  const heldOff = new Set();
  const connecting = new Set();
  async function connect(id, binding = byId(id).binding, onConnected, { quiet = false } = {}) {
    if (!id) return false;
    if (!onConnected && connected.has(id) && byId(id).binding === binding) return true;
    if (id === selected) { $('d-connect').disabled = true; $('d-state-text').textContent = 'Connecting'; }
    let r;
    connecting.add(id);
    try { r = await api.connect(id, binding); }
    catch { /* Device storage and transport details stay with the host. */ }
    finally { $('d-connect').disabled = false; connecting.delete(id); }
    if (r?.ok !== true) {
      const p = byId(id);
      if (quiet) { renderDetail(); return false; }
      ui.problems.report('printer-connect', { key: id, printerId: id, name: p?.name, host: p?.host,
        error: r?.error || 'Cannot connect. Check the printer and try again.' });
      renderDetail();
      return false;
    }
    ui.problems.resolve('printer-connect', id); ui.problems.resolve('printer-lost', id);
    onConnected?.(r.connection);
    connected.add(id); renderList(); renderDetail(); changed();
    return true;
  }

  $('d-connect').addEventListener('click', async () => {
    const id = selected; if (!id) return;
    if (connected.has(id)) {
      leaving.add(id);
      heldOff.add(id);
      await api.disconnect(id);
      connected.delete(id); leaving.delete(id); lastState.delete(id);
      renderList(); renderDetail(); changed(); return;
    }
    heldOff.delete(id);
    await connect(id);
  });

  async function removeSaved(list) {
    if (!list.length || list.some((p) => leaving.has(p.id))) return false;
    const ids = list.map((p) => p.id);
    for (const id of ids) leaving.add(id);
    let confirmed = true;
    try {
      for (const id of ids) {
        const result = await api.remove(id);
        if (result?.ok !== true) { confirmed = false; break; }
        connected.delete(id);
        lastState.delete(id);
        clearProblems(id);
      }
    } catch { confirmed = false; }
    finally { for (const id of ids) leaving.delete(id); }
    // A partial bulk removal may have changed the list even if a later request failed.
    try { return await refresh() && confirmed && ids.every((id) => !printers.some((p) => p.id === id)); }
    catch { return false; }
  }

  async function removePrinter() {
    const p = printers.find((x) => x.id === selected); if (!p) return;
    const yes = hosted
      ? await Kit.confirmTwoKey({ title: 'Remove this saved printer?', body: [
        Kit.el('strong', { class: 'g-pf-removal', text: p.name, 'data-no-words': true }),
        'This removes the printer and its encrypted access code from the host for all browsers. The printer itself is unchanged.',
      ], confirmLabel: 'Remove printer' })
      : await Kit.confirmTwoKey({ title: `Remove ${p.name}?`, body: 'Its saved access code is deleted from this computer. The printer itself is not changed.', confirmLabel: 'Remove printer' });
    if (!yes) return;
    if (!(await removeSaved([p]))) {
      ui.toast(hosted ? 'The host did not confirm removal. Check Device before trying again.' : 'Could not confirm printer removal.', { error: true });
      return;
    }
    ui.toast(hosted ? 'The host removed the printer and its encrypted access code.' : `${p.name} removed.`);
  }

  const command = async (kind, opts) => { const r = await api.command(selected, kind, opts); if (!r.ok) ui.toast(r.error, { error: true }); };
  $('d-pause').addEventListener('click', () => command('pause'));
  $('d-resume').addEventListener('click', () => command('resume'));
  $('d-stop').addEventListener('click', async () => {
    const yes = await Kit.confirmTwoKey({ title: 'Stop this print?', body: 'A stopped print cannot be resumed.', confirmLabel: 'Stop print' });
    if (yes) command('stop');
  });
  $('d-light').addEventListener('change', (e) => command('light', { on: e.target.checked }));

  // Targets move 5 °C a press; the printer's next report shows what it took.
  for (const part of ['nozzle', 'bed', 'left']) {
    const step = (d) => {
      const p = byId(selected); const s = p.status || {};
      const max = part === 'bed' ? 110 : 300;
      const n = nozzles(s);
      // On a printer with two toolheads each nozzle has its own target: 0 right, 1 left.
      const extruder = n.dual && part !== 'bed' ? (part === 'left' ? 1 : 0) : null;
      const was = part === 'bed' ? s.bedTarget : part === 'left' ? n.leftTarget : n.nozzleTarget;
      const next = Math.max(0, Math.min(max, Math.round((Number(was) || 0) / 5) * 5 + d));
      if (extruder !== null) { const e = s.extruders.find((x) => x.id === extruder); if (e) e.target = next; }
      else s[part + 'Target'] = next;
      renderDetail();
      command('temp', extruder !== null ? { part: 'nozzle', extruder, target: next } : { part, target: next });
    };
    $(`dv-${part}-down`).addEventListener('click', () => step(-5));
    $(`dv-${part}-up`).addEventListener('click', () => step(5));
  }
  for (const b of $('dv-speed-seg').querySelectorAll('button')) b.addEventListener('click', () => {
    const p = byId(selected); if (p.status) p.status.speedLevel = Number(b.dataset.level);
    renderDetail(); command('speed', { level: Number(b.dataset.level) });
  });
  $('dv-fan').addEventListener('input', (e) => { $('dv-fan-text').textContent = `${e.target.value} %`; });
  $('dv-fan').addEventListener('change', (e) => {
    const p = byId(selected); if (p.status) p.status.fan = Number(e.target.value);
    command('fan', { percent: Number(e.target.value) }); renderDetail();
  });

  // Adding a printer and the Bambu account open in dialogs, so the page keeps the board's layout.
  async function openAdd() {
    ui.showWorkspace('device');
    if (editor) { $('pf-name').focus(); return; }
    if (approvals?.busy()) return;
    let active;
    const keepOpen = (event) => {
      if (active?.saving && event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); }
    };
    document.addEventListener('keydown', keepOpen, true);
    await Kit.dialog({ title: 'Add a printer on your network', body: (done, box) => {
      active = useForm(() => { done(true); if (!hosted) ui.toast('Printer added. Connect to see its status.'); },
        (saving) => { box.querySelector(':scope > .g-dialog-actions button').disabled = saving; });
      return active.form;
    }, actions: [{ label: 'Cancel', value: null }] });
    document.removeEventListener('keydown', keepOpen, true);
    active.release();
  }
  let accountDone = null;
  async function openAccount() {
    ui.showWorkspace('device');
    if (accountDone) return;
    const card = $('cloud-card');
    await Kit.dialog({ title: 'Bambu account', body: (done) => { accountDone = done; return card; }, actions: [{ label: 'Close', value: null }] });
    accountDone = null;
    $('dv-hold').append(card);
  }
  // The account button can open the terms page, which sits over this dialog: close the dialog first.
  $('btn-cloud').addEventListener('click', () => { if (accountDone) accountDone(null); });
  $('d-add').addEventListener('click', openAdd);
  $('d-add-empty').addEventListener('click', openAdd);
  $('d-more').addEventListener('click', () => {
    const r = $('d-more').getBoundingClientRect();
    const p = printers.find((x) => x.id === selected);
    const on = !!p && connected.has(p.id);
    Kit.menu(r.right - 300, r.bottom + 6, [
      { label: 'Send sliced plate', disabled: !on || !ui.gcodePath(), run: () => $('d-send-plate').click() },
      { label: 'Choose a .gcode or .3mf file to send', disabled: !on, run: () => $('d-send-file').click() },
      { label: 'Queue the sliced plate on the door monitor', disabled: $('d-queue-plate').hidden || $('d-queue-plate').disabled, run: () => $('d-queue-plate').click() },
      { sep: true },
      { label: on ? 'Disconnect from this printer' : 'Connect to this printer', disabled: !p, run: () => $('d-connect').click() },
      { label: 'Add a printer on your network', run: openAdd },
      { label: 'Bambu account', run: openAccount },
      { sep: true },
      { label: 'Remove this printer', danger: true, disabled: !p, run: removePrinter },
    ], { label: 'Printer actions' });
  });

  // Both send buttons open the Send print window with this printer chosen.
  const destination = () => ({ printerId: selected, requested: selected ? { ...byId(selected) } : null });
  const openSend = (path, from, target = destination()) => ui.sendPrint && ui.sendPrint.open({
    path, from, startupMode: ui.gcodeMode?.(path), ...target
  });
  $('d-send-plate').addEventListener('click', () => openSend(ui.gcodePath(), ui.gcodeFrom ? ui.gcodeFrom() : 'file'));
  $('d-send-file').addEventListener('click', async () => {
    const target = destination();
    const p = await api.pickFile();
    if (p) openSend(p, 'file', target);
  });

  ui.device = {
    openAdd,
    useForm,
    openAccount,
    remove: removePrinter,
    // Readings from before the window opened, for screenshots and checks: minutes ago and a value each.
    seedHistory({ progress = [], nozzle = [], bed = [], chamber = [], left = [] } = {}) {
      const p = printers.find((x) => x.id === selected);
      if (!p) return false;
      const now = Date.now(), at = (m) => now - m * 60000;
      let line = null;
      for (const [m, v] of progress) line = window.BsgLiveChart.track(line, { t: at(m), percent: v, job: p.status?.job });
      if (line) progressLines.set(p.id, line);
      const h = history.get(p.id) || { nozzle: [], bed: [], chamber: [], left: [] };
      for (const [k, list] of Object.entries({ nozzle, bed, chamber, left })) if (list.length) h[k] = list.map(([m, v]) => ({ t: at(m), v }));
      history.set(p.id, h);
      renderDetail();
      return true;
    },
    isConnected: (id) => connected.has(id),
    // Connected printers, the one open on Device first.
    connectedPrinters: () => printers.filter((p) => connected.has(p.id)).sort((a, b) => (b.id === selected) - (a.id === selected)),
    connect,
    select: (id) => { if (printers.some((p) => p.id === id)) { selected = id; renderList(); renderDetail(); } },
  };

  api.onStatus(({ id, status }) => {
    const p = printers.find((x) => x.id === id); if (!p) return;
    p.status = status;
    const before = lastState.get(id);
    lastState.set(id, status.state);
    if (status.state === 'OFFLINE') {
      // A printer that drops off by itself is a problem; one the person disconnected is not.
      if (connected.has(id) && !leaving.has(id)) ui.problems.report('printer-lost', { key: id, printerId: id, name: p.name });
      connected.delete(id);
    } else if (status.state === 'FAILED') {
      // Only a print that was seen running and then failed raises the alarm, not an old failure the printer still shows.
      if (ACTIVE.includes(before)) ui.problems.report('printer-fault', { key: id, printerId: id, name: p.name, job: status.job, percent: status.percent, fault: status.error });
    } else if (before === 'FAILED') {
      ui.problems.resolve('printer-fault', id);
    }
    if (id === selected) renderDetail();
    renderList(); changed();
  });
  api.onError(({ error }) => ui.toast(error, { error: true }));
  // A printer that stopped answering at its saved address is looked for by its serial.
  if (typeof api.onSearching === 'function') api.onSearching(({ id }) => {
    if (id === selected && !connected.has(id)) $('d-state-text').textContent = 'Looking on your network';
  });
  // Found again at a new address: saved there, and connected without anything to type.
  if (typeof api.onMoved === 'function') api.onMoved(async ({ id, name, to }) => {
    await refresh();
    ui.toast(`${name || 'The printer'} moved to ${to} on your network. Found by its serial, so nothing to type.`);
    if (!connected.has(id) && !heldOff.has(id) && !connecting.has(id) && !leaving.has(id)) connect(id, undefined, undefined, { quiet: true }).catch(() => {});
  });
  api.onUpload(({ id, sent, total }) => {
    if (id !== selected) return;
    uploading = sent < total;
    $('d-upload').textContent = uploading ? `Uploading ${Math.round((sent / total) * 100)}%` : 'Upload finished. The printer starts the print.';
  });
  ui.onShow('device', renderDetail);

  // Shared with Home and Preferences.
  ui.printers = () => ({ list: printers, connected: [...connected], available: listAvailable });
  ui.selectedPrinter = () => printers.find((x) => x.id === selected) || null;
  ui.selectPrinter = (id) => { selected = id; renderList(); renderDetail(); };
  ui.forgetPrinters = (list = printers.slice()) => removeSaved(list);
  ui.addCommand({ label: 'Add a printer on your network', context: true, run: openAdd });
  ui.addCommand({ label: 'Bambu account', run: openAccount });

  // Quick printer pick in the title bar: switches the printer Device shows, connects it, and
  // Prepare follows it. "Add a printer" opens the add form.
  const barPick = $('bar-printer-pick');
  if (barPick) {
    const ADD = '__add__';
    function renderBar() {
      const box = $('bar-printer');
      box.hidden = !listAvailable;
      const sig = JSON.stringify([selected, printers.map((p) => [p.id, p.name, connected.has(p.id), p.status?.state || ''])]);
      if (barPick.dataset.sig === sig) return;
      barPick.dataset.sig = sig;
      // Two jobs, two lines: the top line names the printer Prepare slices for, this one the printer prints go to.
      const opts = printers.map((p) => {
        const on = connected.has(p.id);
        const line = window.BsgSend.printerLine(p, on).label;
        return Kit.el('option', { value: p.id, text: on ? `Connected to ${line}` : line });
      });
      barPick.replaceChildren(...(opts.length ? opts : [Kit.el('option', { value: '', text: 'No printer connected yet' })]),
        Kit.el('option', { value: ADD, text: 'Add a printer…' }));
      barPick.value = selected || '';
      const on = !!selected && connected.has(selected);
      $('bar-printer-dot').classList.toggle('is-on', on);
      box.title = selected ? `${byId(selected)?.name || 'Printer'}, ${on ? 'connected' : 'not connected'}` : 'No printer yet';
    }
    barPick.addEventListener('change', async () => {
      const id = barPick.value;
      if (id === ADD) { barPick.value = selected || ''; ui.showWorkspace('device'); openAdd(); return; }
      if (!id || !printers.some((p) => p.id === id)) return;
      selected = id; renderList(); renderDetail(); changed();
      if (!connected.has(id)) { heldOff.delete(id); await connect(id); }
    });
    document.addEventListener('bsg:printers', renderBar);
    // The top line: the printer Prepare slices for, as Bambu Studio's printer preset names it.
    const renderFor = (e) => {
      const name = (e && e.detail && e.detail.printer) || ui.preparePanel?.state?.().printer || '';
      const model = window.BsgPrepare ? window.BsgPrepare.splitPreset(name).model : name;
      $('bar-printer-for').textContent = model ? `Slicing for ${model.replace(/^Bambu Lab\s+/i, '')}` : 'Slicing for the chosen printer';
    };
    document.addEventListener('bsg:sliceprinter', renderFor);
    document.addEventListener('bsg:presets', () => renderFor());
    if (window.Kit.dropdown) window.Kit.dropdown(barPick);
  }

  // Saved printers connect by themselves. One that cannot be reached is retried quietly every
  // 30 seconds; a printer the person disconnected stays off until they connect it again.
  const tried = new Map();
  function autoConnect() {
    if (!listAvailable) return;
    const now = Date.now();
    for (const p of printers) {
      if (connected.has(p.id) || leaving.has(p.id) || heldOff.has(p.id) || now - (tried.get(p.id) || 0) < 30000) continue;
      const quiet = tried.has(p.id);
      tried.set(p.id, now);
      connect(p.id, undefined, undefined, { quiet }).catch(() => {});
    }
  }
  refresh().then(autoConnect);
  if (typeof setInterval === 'function') setInterval(autoConnect, 30000);
  document.addEventListener('bsg:printers', () => { if (printers.some((p) => !tried.has(p.id))) autoConnect(); });
})();
