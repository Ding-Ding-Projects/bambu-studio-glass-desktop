// Preview: what the plate is coloured by, the line type list, the layer and move sliders,
// playing the build, and the time and Ink totals.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const View = window.BsgGcodeView;
  const Match = window.BsgMatch;
  const el = Kit.el;
  const ws = $('ws-preview');
  const view = new window.LayerPreview($('layers'));
  const state = { data: null, name: '', playing: false, raf: 0, doneTimer: 0 };
  const layers = () => (state.data ? state.data.layers : []);

  // ---------- Colour by ----------
  function applyScheme(id) {
    const s = View.scheme(id);
    view.scheme = s.id;
    if ($('opt-colour').value !== s.id) $('opt-colour').value = s.id;
    const scale = $('pv-scale');
    scale.hidden = !s.unit;
    if (s.unit) {
      const r = state.data ? view.range(s.id) : null;
      const [lo, hi] = View.scaleEnds(s.id, r);
      $('pv-ramp').style.background = View.rampCss();
      $('pv-lo').textContent = lo || 'No reading yet';
      $('pv-hi').textContent = hi;
    }
    // Coloured by Ink: a key of the slots the file uses, in their own colours.
    const key = $('pv-inkkey');
    key.textContent = '';
    const inks = s.id === 'tool' && state.data ? state.data.inks : [];
    key.hidden = !inks.length;
    for (const ink of inks) {
      const dot = el('i');
      dot.style.background = View.inkColor(state.data, ink.slot - 1);
      key.appendChild(el('span', { class: 'g-pv-inkchip', title: View.inkLabel(ink) }, dot, el('span', { text: View.inkLabel(ink) })));
    }
    view.draw();
  }
  $('opt-colour').addEventListener('change', (e) => {
    const id = e.target.value;
    applyScheme(id);
    if (ui.prefs().previewColour !== id) ui.setPref('previewColour', id);
  });

  // ---------- Line types ----------
  const legendSearch = Kit.search({ label: 'Search line types', placeholder: 'Search line types', onChange: renderLegend });
  $('pv-legend-search').appendChild(legendSearch.el);

  function renderLegend() {
    const box = $('legend-keys');
    box.textContent = '';
    if (!state.data) {
      box.className = 'g-pv-keys g-cap';
      box.textContent = 'Slice a plate or open a G-code file.';
      $('pv-legend-count').textContent = '';
      return;
    }
    box.className = 'g-pv-keys';
    const rows = View.legendRows(state.data);
    const m = legendSearch.matcher();
    const shown = rows.filter((r) => m.test(r.name));
    $('pv-legend-count').textContent = Match.countText(shown.length, rows.length);
    shown.forEach((row, n) => {
      const dot = el('i');
      dot.style.background = row.color;
      dot.style.boxShadow = `0 0 12px ${row.color}`;
      const input = el('input', { type: 'checkbox', role: 'switch', 'aria-label': `Show ${row.name}` });
      input.checked = !view.hidden.has(row.id);
      input.addEventListener('change', () => {
        if (input.checked) view.hidden.delete(row.id); else view.hidden.add(row.id);
        line.classList.toggle('is-off', !input.checked);
        view.draw();
      });
      const line = el('label', { class: `g-pv-key g-swap${input.checked ? '' : ' is-off'}`, title: `${row.name}: ${row.time}, ${View.metres(row.length_mm)} of line` },
        dot, el('b', { text: row.name }), el('span', { class: 'g-cap g-num', text: row.time }), el('span', { class: 'g-switch' }, input, el('span')));
      line.style.animationDelay = `${Math.min(n, 10) * 0.04}s`;
      box.appendChild(line);
    });
    if (!shown.length) box.appendChild(el('p', { class: 'g-cap', text: 'No line type matches this search.' }));
  }

  // ---------- Layers and moves ----------
  function setLayer(index, move) {
    const all = layers();
    const n = all.length;
    const i = Math.max(0, Math.min(n - 1, index));
    const L = all[i];
    view.layer = i;
    view.move = move === undefined || !L ? Infinity : Math.max(0, Math.min(L.moves, move));
    const shown = L ? Math.min(L.moves, view.move) : 0;
    const slider = $('layer-slider');
    slider.value = String(n ? i + 1 : 1);
    slider.setAttribute('aria-valuetext', n ? `Layer ${i + 1} of ${n}` : 'No layers');
    slider.style.setProperty('--fill', n > 1 ? `${(i / (n - 1)) * 100}%` : '100%');
    const ms = $('move-slider');
    ms.max = String(L ? L.moves : 1);
    ms.value = String(shown);
    ms.setAttribute('aria-valuetext', L ? `Move ${shown} of ${L.moves}` : 'No moves');
    const info = View.layerInfo(state.data, i, shown);
    $('r-layer').textContent = String(n ? i + 1 : 0);
    $('r-layer-of').textContent = `of ${n} ${n === 1 ? 'layer' : 'layers'}`;
    $('r-z').textContent = info.height;
    $('r-ltime').textContent = info.time;
    $('r-speed').textContent = info.speed;
    $('r-moves').textContent = info.moves;
    $('btn-layer-up').disabled = !n || i >= n - 1;
    $('btn-layer-down').disabled = !n || i <= 0;
    $('btn-move-back').disabled = shown <= 0;
    $('btn-move-next').disabled = !L || shown >= L.moves;
    markChart(i);
    view.draw();
  }
  const stepLayer = (d) => { pause(); setLayer(view.layer + d); };
  const stepMove = (d) => {
    const L = layers()[view.layer];
    if (!L) return;
    pause();
    setLayer(view.layer, Math.min(L.moves, view.move) + d);
  };
  $('layer-slider').addEventListener('input', (e) => { pause(); setLayer(Number(e.target.value) - 1); });
  $('move-slider').addEventListener('input', (e) => { pause(); setLayer(view.layer, Number(e.target.value)); });
  $('btn-layer-up').addEventListener('click', () => stepLayer(1));
  $('btn-layer-down').addEventListener('click', () => stepLayer(-1));
  $('btn-move-back').addEventListener('click', () => stepMove(-1));
  $('btn-move-next').addEventListener('click', () => stepMove(1));
  $('btn-fit-view').addEventListener('click', () => view.resetView());
  // The 3D stack on the plate, or the plate from above.
  function setViewMode(mode) {
    view.setMode(mode);
    const three = view.mode === '3d';
    const b = $('btn-view-mode');
    b.setAttribute('aria-pressed', String(three));
    b.setAttribute('aria-label', three ? '3D view' : 'View from above');
    b.title = three ? '3D view: drag to turn, Shift and drag to move. Press to look from above.' : 'View from above. Press for the 3D view.';
    b.textContent = ''; b.append(Kit.icon(three ? 'cube' : 'grid', 20));
    $('layers').setAttribute('aria-label', three ? 'Layer preview in 3D. Scroll to zoom, drag to turn, Shift and drag to move, double-click to fit.' : 'Layer preview from above. Scroll to zoom, drag to move, double-click to fit.');
  }
  $('btn-view-mode').addEventListener('click', () => setViewMode(view.mode === '3d' ? 'top' : '3d'));

  // ---------- Playing the build ----------
  function playLook(on) {
    state.playing = on;
    $('btn-play-label').textContent = on ? 'Pause' : 'Play the build';
    $('btn-play-icon').replaceChildren(Kit.icon(on ? 'pause' : 'play', 18));
    $('btn-play').setAttribute('aria-pressed', String(on));
  }
  function pause() {
    if (!state.playing) return;
    cancelAnimationFrame(state.raf);
    playLook(false);
  }
  function hideDone() { clearTimeout(state.doneTimer); $('pv-done').hidden = true; }
  function play() {
    const all = layers();
    const n = all.length;
    if (!n) return;
    if (state.playing) { pause(); return; }
    hideDone();
    const L = all[view.layer];
    const atEnd = view.layer >= n - 1 && Math.min(L.moves, view.move) >= L.moves;
    const from = atEnd ? 0 : (view.layer + (L.moves ? Math.min(L.moves, view.move) / L.moves : 0)) / n;
    const total = View.playSeconds(n) * 1000;
    const t0 = performance.now() - from * total;
    playLook(true);
    const step = (now) => {
      if (!state.playing) return;
      const f = View.playFrame(state.data, (now - t0) / total);
      setLayer(f.layer, f.move);
      if (!f.done) { state.raf = requestAnimationFrame(step); return; }
      playLook(false);
      $('pv-done-text').textContent = `All ${n} ${n === 1 ? 'layer' : 'layers'} built, ${View.duration(state.data.estimated_seconds)}`;
      $('pv-done').hidden = false;
      state.doneTimer = setTimeout(hideDone, 5000);
    };
    state.raf = requestAnimationFrame(step);
  }
  $('btn-play').addEventListener('click', play);

  // ---------- Time per layer ----------
  let chartBars = [];
  function renderChart() {
    const box = $('pv-bars');
    for (const b of box.querySelectorAll('.g-pv-bar')) b.remove();
    const c = View.chart(state.data);
    chartBars = c.bars.map((bar, n) => {
      const node = el('button', { type: 'button', class: 'g-pv-bar', 'aria-label': bar.label, title: bar.label, onclick: () => { pause(); setLayer(bar.from - 1); } });
      node.style.height = `${c.peak > 0 ? Math.max(3, (bar.avg / c.peak) * 100) : 3}%`;
      node.style.animationDelay = `${0.2 + n * 0.025}s`;
      box.appendChild(node);
      return { ...bar, node };
    });
    $('pv-avg').style.bottom = `${c.peak > 0 ? (c.average / c.peak) * 100 : 0}%`;
    $('pv-chart-unit').textContent = c.bars.length ? `Longest ${View.clock(c.peak)}` : '';
    $('pv-chart-note').textContent = c.note;
    $('pv-chart-avg').textContent = c.bars.length ? `Average ${View.clock(c.average)}` : '';
    $('pv-chart-last').textContent = String(layers().length || '');
  }
  function markChart(i) {
    for (const b of chartBars) b.node.classList.toggle('is-on', i + 1 >= b.from && i + 1 <= b.to);
  }

  // ---------- Totals ----------
  function renderTotals() {
    const s = View.summary(state.data);
    ws.classList.toggle('is-empty', !s);
    $('btn-export').disabled = !s;
    const block = s && ui.printBlock ? ui.printBlock() : '';
    $('btn-print-plate').disabled = !s || !!block;
    $('btn-print-plate').title = block || '';
    // Print says why it is off, in words on the page, not only in a tooltip.
    const why = !s ? 'Slice this plate first. Print plate turns on once it is sliced.' : block || '';
    $('pv-print-why').hidden = !why;
    $('pv-print-why-text').textContent = why;
    $('btn-export').disabled ||= !!block;
    if (!s) {
      $('r-time').textContent = 'Nothing sliced yet';
      $('pv-plate').textContent = 'Slice a plate or open a G-code file.';
      return;
    }
    $('r-time').textContent = s.time;
    $('pv-plate').textContent = View.plateLine(state.name, state.data.meta);
    for (const [id, text] of [['r-grams', s.ink], ['r-fil', s.length], ['r-cost', s.cost], ['r-changes', s.changes]]) {
      $(id).textContent = text;
      // Words such as "Not in the file" take a smaller size, so a tile keeps its shape.
      $(id).classList.toggle('is-long', text.length > 8);
    }
    $('pv-time-note').textContent = [s.timeNote, s.inkNote].filter(Boolean).join('. ') + '.';
    $('pv-travel-note').textContent = `Moves without Ink, ${View.travelRow(state.data).time.replace(/ /g, '\u00a0')}`;
    const box = $('pv-inks');
    box.textContent = '';
    s.inks.forEach((ink, n) => {
      const fill = el('span', { class: 'g-grow' });
      fill.style.width = `${Math.max(2, ink.share * 100)}%`;
      fill.style.background = ink.colour;
      fill.style.animationDelay = `${0.3 + n * 0.12}s`;
      box.appendChild(el('div', { class: 'g-pv-ink' },
        el('div', {}, el('span', { text: ink.label, title: ink.label }), el('b', { text: ink.grams })),
        el('span', { class: 'g-pv-inkbar' }, fill)));
    });
  }

  // ---------- A new file ----------
  function show(data, { name = '' } = {}) {
    pause();
    hideDone();
    state.data = data;
    state.name = name;
    view.hidden.clear();
    view.set(data);
    $('layer-slider').max = String(Math.max(1, layers().length));
    renderTotals();
    renderLegend();
    renderChart();
    applyScheme(view.scheme);
    setLayer(layers().length - 1);
  }

  // Print plate opens Send print for the plate on show.
  $('btn-print-plate').addEventListener('click', () => {
    if (ui.sendPrint && ui.gcodePath()) { ui.sendPrint.open({ path: ui.gcodePath(), from: ui.gcodeFrom ? ui.gcodeFrom() : 'file', startupMode: ui.gcodeMode?.(ui.gcodePath()) }); return; }
    ui.showWorkspace('device');
    Kit.toast('Connect a printer here, then send the sliced plate.');
  });

  $('opt-only').addEventListener('change', (e) => { view.onlyCurrent = e.target.checked; view.draw(); });
  $('opt-show-nozzle').addEventListener('change', (e) => { view.showNozzle = e.target.checked; view.draw(); });
  $('opt-travel').addEventListener('change', (e) => { view.showTravel = e.target.checked; view.draw(); });

  document.addEventListener('keydown', (e) => {
    if (ws.hidden || ui.current() !== 'preview' || !state.data || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.matches('input, select, textarea, button, [contenteditable]') || document.querySelector('.g-scrim:not([hidden]), .g-pop')) return;
    const keys = {
      ArrowUp: () => stepLayer(1), ArrowDown: () => stepLayer(-1), ArrowRight: () => stepMove(1), ArrowLeft: () => stepMove(-1),
      ' ': play, '+': () => view.zoomBy(1.3), '=': () => view.zoomBy(1.3), '-': () => view.zoomBy(1 / 1.3), 0: () => view.resetView(),
      v: () => setViewMode(view.mode === '3d' ? 'top' : '3d'),
    };
    const run = keys[e.key];
    if (run) { e.preventDefault(); run(); }
  });

  ui.onShow('preview', () => view.draw());
  ui.onPrefs((p) => {
    view.zoomSign = p.invertZoom ? -1 : 1;
    if (p.previewColour && p.previewColour !== view.scheme) applyScheme(p.previewColour); else view.draw();
  });
  ui.ready.then((p) => {
    view.zoomSign = p.invertZoom ? -1 : 1;
    $('opt-travel').checked = p.travelDefault;
    view.showTravel = p.travelDefault;
    applyScheme(p.previewColour || 'feature');
  });

  ui.addCommand({ label: 'Play the build in Preview', key: 'Space', when: () => !!state.data, run: () => { ui.showWorkspace('preview'); if (!state.playing) play(); } });
  ui.addCommand({ label: 'Preview: the 3D view', key: 'V', when: () => view.mode !== '3d', run: () => { ui.showWorkspace('preview'); setViewMode('3d'); } });
  ui.addCommand({ label: 'Preview: the view from above', key: 'V', when: () => view.mode === '3d', run: () => { ui.showWorkspace('preview'); setViewMode('top'); } });
  ui.addCommand({ label: 'Fit the plate in the Preview view', when: () => !!state.data, run: () => { ui.showWorkspace('preview'); view.resetView(); } });
  ui.addCommand({ label: 'Go to the first layer in Preview', when: () => !!state.data, run: () => { ui.showWorkspace('preview'); pause(); setLayer(0); } });
  ui.addCommand({ label: 'Go to the last layer in Preview', when: () => !!state.data, run: () => { ui.showWorkspace('preview'); pause(); setLayer(layers().length - 1); } });

  // What Send print shows about the plate on show: time, Ink and the nozzle it was sliced for.
  const summary = () => (state.data ? { seconds: state.data.estimated_seconds, grams: state.data.grams, inks: state.data.inks || [], nozzle: (state.data.meta && state.data.meta.nozzle) || 0, hotends: (state.data.meta && state.data.meta.hotends) || [] } : null);
  function snapshotProject() {
    pause();
    const fields = ['mode', 'showTravel', 'onlyCurrent', 'showNozzle', 'zoom', 'centre', 'yaw', 'elev', 'pan', 'hidden', 'bed'];
    return { data: state.data, name: state.name, layer: view.layer, move: view.move,
      camera: structuredClone(Object.fromEntries(fields.map((key) => [key, view[key]]))) };
  }
  function restoreProject(saved) {
    show(saved?.data || null, { name: saved?.name || '' });
    setViewMode(saved?.camera.mode || '3d');
    Object.assign(view, saved?.camera || { onlyCurrent: false, showTravel: !!ui.prefs().travelDefault, showNozzle: true, bed: Number($('opt-bed').value) });
    $('opt-only').checked = view.onlyCurrent;
    $('opt-travel').checked = view.showTravel;
    $('opt-show-nozzle').checked = view.showNozzle;
    renderLegend();
    setLayer(saved?.layer || 0, saved?.move);
  }
  ui.previewPage = { view, show, snapshotProject, restoreProject, setLayer, play, pause, setViewMode, summary, state: () => ({ layer: view.layer, move: view.move, scheme: view.scheme, playing: state.playing, layers: layers().length }) };
})();
