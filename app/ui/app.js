// Prepare and Preview: process options, opening files, and the calls into the engine.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const api = window.bsg;
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const toast = ui.toast;
  const state = { modelPath: null, gcodePath: null, busy: false };

  // ---------- Process options ----------
  let layerHeight = 0.2;
  function setLayer(v) {
    let hit = false;
    for (const x of $('opt-layer').querySelectorAll('button')) {
      const on = Number(x.dataset.v) === Number(v);
      x.setAttribute('aria-pressed', String(on));
      hit = hit || on;
    }
    if (hit) layerHeight = Number(v);
  }
  $('opt-layer').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setLayer(b.dataset.v); });
  function options() {
    return {
      layerHeight, firstLayer: $('opt-first').value, speed: $('opt-speed').value,
      nozzleTemp: $('opt-ntemp').value, bedTemp: $('opt-btemp').value,
      nozzle: $('opt-nozzle').value, bed: Number($('opt-bed').value),
    };
  }
  function bedChanged() {
    const bed = Number($('opt-bed').value);
    viewer && viewer.setBed(bed);
    if (preview) { preview.bed = bed; preview.draw(); }
  }
  $('opt-bed').addEventListener('change', async () => {
    bedChanged();
    if (state.modelPath) await loadModel(state.modelPath);
  });

  // ---------- Views ----------
  let viewer = null, preview = null;
  const no3d = (why, lost = false) => {
    $('ws-prepare').classList.add('no-3d');
    $('scene').hidden = true;
    $('drop-hint').lastElementChild.textContent = 'The 3D view could not start on this computer. Slicing and the layer preview still work.';
    ui.problems.report('view-3d', { error: why, lost });
  };
  try { viewer = new window.PlateViewer($('scene')); } catch (err) { no3d(err.message); }
  $('scene').addEventListener('webglcontextlost', () => no3d('The 3D view stopped while the app was running', true));
  preview = new window.LayerPreview($('layers'));
  $('btn-reset-view').addEventListener('click', () => viewer && viewer.resetView());
  $('btn-top-view').addEventListener('click', () => viewer && viewer.topView());
  $('opt-travel').addEventListener('change', (e) => { preview.showTravel = e.target.checked; preview.draw(); });
  ui.onShow('prepare', () => viewer && viewer.draw());
  ui.onShow('preview', () => preview.draw());
  ui.onPrefs((p) => {
    if (viewer) { viewer.zoomSign = p.invertZoom ? -1 : 1; viewer.draw(); }
    preview.draw();
  });

  function setBusy(on, label) {
    state.busy = on;
    document.body.classList.toggle('g-busy', on);
    $('btn-slice').disabled = on || !state.modelPath;
    $('btn-slice-label').textContent = on && label ? label : 'Slice plate';
  }

  const fmt = (n, d = 1) => Number(n).toLocaleString(undefined, { maximumFractionDigits: d });
  const baseName = (p) => String(p).split(/[\\/]/).pop();
  const remember = (p) => api.recents.add(p).then(() => document.dispatchEvent(new CustomEvent('bsg:recents'))).catch(() => {});

  async function loadModel(p, { recent = false } = {}) {
    setBusy(true, 'Reading model');
    try {
      const res = await api.modelInfo(p, { bed: Number($('opt-bed').value) });
      if (!res.ok) { ui.problems.report('file-unreadable', { key: 'model', name: baseName(p), error: res.error, fileKind: 'model' }); return false; }
      ui.problems.resolve('file-unreadable', 'model');
      state.modelPath = p;
      $('project-name').textContent = baseName(p);
      $('object-empty').hidden = true;
      $('object-info').hidden = false;
      $('obj-name').textContent = baseName(p);
      $('obj-size').textContent = `${fmt(res.size[0])} x ${fmt(res.size[1])} x ${fmt(res.size[2])} mm`;
      $('obj-volume').textContent = `${fmt(res.volume_mm3 / 1000, 2)} cm³`;
      $('obj-tris').textContent = fmt(res.triangles, 0);
      $('ws-prepare').classList.remove('is-empty');
      viewer && viewer.setMesh(res.positions, res.indices);
      const bed = Number($('opt-bed').value);
      if (res.size[0] > bed || res.size[1] > bed) ui.problems.report('model-too-big', { name: baseName(p), x: res.size[0], y: res.size[1], bed });
      else ui.problems.resolve('model-too-big');
      if (recent) remember(p);
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function loadGcode(p, { switchTo = true, recent = false } = {}) {
    const res = await api.readGcode(p);
    if (!res.ok) { ui.problems.report('file-unreadable', { key: 'gcode', name: baseName(p), error: res.error, fileKind: 'gcode' }); return false; }
    ui.problems.resolve('file-unreadable', 'gcode');
    state.gcodePath = p;
    preview.bed = Number($('opt-bed').value);
    preview.set(res);
    const n = res.layers.length;
    const slider = $('layer-slider');
    slider.max = String(Math.max(1, n));
    slider.value = String(Math.max(1, n));
    $('btn-export').disabled = false;
    $('r-fil').textContent = `${fmt(res.filament_mm / 1000, 2)} m`;
    $('r-time').textContent = res.estimated_seconds >= 3600
      ? `${Math.floor(res.estimated_seconds / 3600)} h ${Math.round((res.estimated_seconds % 3600) / 60)} min`
      : `${Math.max(1, Math.round(res.estimated_seconds / 60))} min`;
    updateLayerReadout();
    renderLegend();
    if (res.truncated) toast('This file is very large, so the preview shows its first 1.5 million lines.', { tone: 'warn' });
    if (recent) remember(p);
    if (switchTo) ui.showWorkspace('preview');
    return true;
  }

  function updateLayerReadout() {
    const n = preview.data ? preview.data.layers.length : 0;
    const i = Number($('layer-slider').value) - 1;
    preview.layer = i;
    preview.draw();
    $('r-layer').textContent = `${n ? i + 1 : 0} / ${n}`;
    $('r-z').textContent = n ? `${fmt(preview.data.layers[i].z, 2)} mm` : '0 mm';
  }
  $('layer-slider').addEventListener('input', updateLayerReadout);
  document.addEventListener('keydown', (e) => {
    if ($('ws-preview').hidden || e.target.matches('input, select, textarea, button') || document.querySelector('.g-scrim:not([hidden]), .g-pop')) return;
    const s = $('layer-slider');
    if (e.key === 'ArrowUp') { s.value = String(Math.min(Number(s.max), Number(s.value) + 1)); updateLayerReadout(); }
    if (e.key === 'ArrowDown') { s.value = String(Math.max(1, Number(s.value) - 1)); updateLayerReadout(); }
  });

  function renderLegend() {
    const box = $('legend-keys');
    box.textContent = '';
    box.className = '';
    const totals = [...preview.totals().entries()].sort((a, b) => b[1] - a[1]);
    for (const [name, len] of totals) {
      const sw = Kit.el('i'); sw.style.background = window.featureColor(name);
      box.appendChild(Kit.el('div', { class: 'g-key' }, sw, Kit.el('b', { text: name }), Kit.el('span', { text: `${fmt(len / 1000, 2)} m` })));
    }
  }

  // ---------- Commands ----------
  async function pickModel() {
    const p = await api.pickModel();
    if (!p) return;
    ui.showWorkspace('prepare');
    await loadModel(p, { recent: true });
  }
  async function pickGcode() {
    const p = await api.pickGcode();
    if (p) await loadGcode(p, { recent: true });
  }
  async function exportGcode() {
    if (!state.gcodePath) return;
    const r = await api.exportGcode(state.gcodePath);
    if (r.ok) toast(`Saved ${baseName(r.path)}.`);
  }
  async function slice() {
    if (!state.modelPath || state.busy) return;
    setBusy(true, 'Slicing');
    try {
      const res = await api.slice(state.modelPath, options());
      if (!res.ok) { ui.problems.report('slice-failed', { error: res.error }); return; }
      ui.problems.resolve('slice-failed');
      if (res.open_chains > 0) ui.problems.report('open-contours', { count: res.open_chains });
      else ui.problems.resolve('open-contours');
      const shown = await loadGcode(res.gcode, { switchTo: ui.prefs().previewAfterSlice });
      if (shown) { Kit.celebrate(); if (!ui.prefs().previewAfterSlice) toast('Sliced. Open Preview to see the layers.'); }
    } finally {
      setBusy(false);
    }
  }
  $('btn-open-model').addEventListener('click', pickModel);
  $('btn-open-gcode').addEventListener('click', pickGcode);
  $('btn-export').addEventListener('click', exportGcode);
  $('btn-slice').addEventListener('click', slice);

  ui.addCommand({ label: 'Open a model', context: true, run: pickModel });
  ui.addCommand({ label: 'Open a G-code file', context: true, run: pickGcode });
  ui.addCommand({ label: 'Slice the plate', when: () => !!state.modelPath && !state.busy, run: slice });
  ui.addCommand({ label: 'Export the G-code', when: () => !!state.gcodePath, run: exportGcode });
  ui.addCommand({ label: 'Reset the 3D view', run: () => { ui.showWorkspace('prepare'); viewer && viewer.resetView(); } });
  ui.addCommand({ label: 'Look at the plate from the top', run: () => { ui.showWorkspace('prepare'); viewer && viewer.topView(); } });

  // ---------- Drag and drop ----------
  const prepareWs = $('ws-prepare');
  for (const ws of [prepareWs, $('ws-preview'), $('ws-home')]) {
    ws.addEventListener('dragover', (e) => { e.preventDefault(); ws.classList.add('is-dragging'); });
    ws.addEventListener('dragleave', () => ws.classList.remove('is-dragging'));
    ws.addEventListener('drop', async (e) => {
      e.preventDefault();
      ws.classList.remove('is-dragging');
      const file = e.dataTransfer.files[0];
      if (!file) return;
      const r = await api.dropped(file);
      if (r.kind === 'model') { ui.showWorkspace('prepare'); await loadModel(r.path, { recent: true }); }
      else if (r.kind === 'gcode') await loadGcode(r.path, { recent: true });
      else if (r.kind === 'project') await ui.openProject(r.path);
      else toast('Drop an STL, OBJ, G-code or 3MF project file.', { error: true });
    });
  }

  // ---------- Shared with the other scripts ----------
  ui.gcodePath = () => state.gcodePath;
  ui.pickModel = pickModel;
  ui.pickGcode = pickGcode;
  // First start sets the plate from the printer the person picked.
  ui.setBed = (v) => { $('opt-bed').value = String(v); bedChanged(); };
  // Opens a file the main process has already allowed (a recent file).
  ui.openFile = async (kind, p) => {
    if (kind === 'model') { ui.showWorkspace('prepare'); return loadModel(p, { recent: true }); }
    if (kind === 'project') return ui.openProject(p);
    return loadGcode(p, { recent: true });
  };

  // ---------- Start ----------
  prepareWs.classList.add('is-empty');
  ui.ready.then((p) => {
    // Printing defaults from Preferences set the starting values of this panel.
    $('opt-bed').value = p.bed;
    $('opt-nozzle').value = p.nozzle;
    setLayer(p.layerHeight);
    $('opt-first').value = String(p.firstLayer);
    $('opt-speed').value = String(p.speed);
    $('opt-ntemp').value = String(p.nozzleTemp);
    $('opt-btemp').value = String(p.bedTemp);
    $('opt-travel').checked = p.travelDefault;
    preview.showTravel = p.travelDefault;
    bedChanged();
  });
  api.engineVersion().then((v) => {
    $('engine-version').textContent = v.ok ? `Engine ${v.version}` : 'Engine not found';
    ui.engine = v;
    document.dispatchEvent(new CustomEvent('bsg:engine'));
    if (!v.ok) ui.problems.report('engine-missing', { error: v.error });
  });
})();
