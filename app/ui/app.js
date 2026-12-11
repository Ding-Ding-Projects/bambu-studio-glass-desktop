// Page logic: workspaces, settings, files, and the calls into the engine.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const api = window.bsg;
  const state = { modelPath: null, gcodePath: null, busy: false };

  // ---------- Notifications (never block the window) ----------
  function toast(text, { error = false, ms = 5000 } = {}) {
    const el = document.createElement('div');
    el.className = 'bs-snackbar';
    el.setAttribute('role', error ? 'alert' : 'status');
    el.textContent = text;
    const close = document.createElement('button');
    close.className = 'bs-btn bs-btn--text';
    close.textContent = 'Dismiss';
    close.addEventListener('click', () => el.remove());
    el.appendChild(close);
    $('toasts').appendChild(el);
    setTimeout(() => el.remove(), ms);
  }

  // ---------- Settings ----------
  const prefs = Object.assign({ theme: 'system', glass: true, motion: true, compact: false },
    JSON.parse(localStorage.getItem('bsg.prefs') || '{}'));
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  function applyPrefs() {
    const b = document.body;
    b.dataset.theme = prefs.theme === 'system' ? (media.matches ? 'dark' : 'light') : prefs.theme;
    if (prefs.glass) delete b.dataset.glass; else b.dataset.glass = 'off';
    if (prefs.motion) delete b.dataset.motion; else b.dataset.motion = 'off';
    b.dataset.density = prefs.compact ? 'compact' : 'comfortable';
    localStorage.setItem('bsg.prefs', JSON.stringify(prefs));
    viewer && viewer.draw();
    preview && preview.draw();
  }
  media.addEventListener('change', applyPrefs);
  $('set-theme').value = prefs.theme;
  $('set-glass').checked = prefs.glass;
  $('set-motion').checked = prefs.motion;
  $('set-compact').checked = prefs.compact;
  $('set-theme').addEventListener('change', (e) => { prefs.theme = e.target.value; applyPrefs(); });
  $('set-glass').addEventListener('change', (e) => { prefs.glass = e.target.checked; applyPrefs(); });
  $('set-motion').addEventListener('change', (e) => { prefs.motion = e.target.checked; applyPrefs(); });
  $('set-compact').addEventListener('change', (e) => { prefs.compact = e.target.checked; applyPrefs(); });
  $('btn-settings').addEventListener('click', () => { $('settings').hidden = false; $('set-theme').focus(); });
  $('settings').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) $('settings').hidden = true; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('settings').hidden = true; });

  // ---------- Window controls ----------
  $('win-min').addEventListener('click', () => api.minimize());
  $('win-max').addEventListener('click', () => api.toggleMaximize());
  $('win-close').addEventListener('click', () => api.close());
  $('titlebar').addEventListener('dblclick', (e) => { if (!e.target.closest('button')) api.toggleMaximize(); });

  // ---------- Workspaces ----------
  const tabs = { prepare: $('tab-prepare'), preview: $('tab-preview'), device: $('tab-device') };
  function showWorkspace(name) {
    for (const [key, tab] of Object.entries(tabs)) {
      const on = key === name;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      $(`ws-${key}`).hidden = !on;
    }
    if (name === 'preview') document.body.dataset.scheme = 'preview'; else delete document.body.dataset.scheme;
    (name === 'preview' ? preview : viewer)?.draw();
  }
  for (const key of Object.keys(tabs)) tabs[key].addEventListener('click', () => showWorkspace(key));
  document.querySelector('[role="tablist"]').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const keys = Object.keys(tabs);
    const cur = keys.findIndex((k) => tabs[k].getAttribute('aria-selected') === 'true');
    const next = keys[(cur + (e.key === 'ArrowRight' ? 1 : keys.length - 1)) % keys.length];
    showWorkspace(next); tabs[next].focus();
  });

  // ---------- Process options ----------
  let layerHeight = 0.2;
  $('opt-layer').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    for (const x of $('opt-layer').querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
    layerHeight = Number(b.dataset.v);
  });
  function options() {
    return {
      layerHeight, firstLayer: $('opt-first').value, speed: $('opt-speed').value,
      nozzleTemp: $('opt-ntemp').value, bedTemp: $('opt-btemp').value,
      nozzle: $('opt-nozzle').value, bed: Number($('opt-bed').value),
    };
  }
  $('opt-bed').addEventListener('change', async () => {
    const bed = Number($('opt-bed').value);
    viewer && viewer.setBed(bed);
    if (preview) { preview.bed = bed; preview.draw(); }
    if (state.modelPath) await loadModel(state.modelPath);
  });

  // ---------- Views ----------
  let viewer = null, preview = null;
  try { viewer = new window.PlateViewer($('scene')); } catch (err) { toast(err.message, { error: true, ms: 10000 }); }
  preview = new window.LayerPreview($('layers'));
  $('btn-reset-view').addEventListener('click', () => viewer && viewer.resetView());
  $('btn-top-view').addEventListener('click', () => viewer && viewer.topView());
  $('opt-travel').addEventListener('change', (e) => { preview.showTravel = e.target.checked; preview.draw(); });

  function setBusy(on, label) {
    state.busy = on;
    document.body.classList.toggle('bsg-busy', on);
    $('btn-slice').disabled = on || !state.modelPath;
    $('btn-slice').textContent = on && label ? label : 'Slice plate';
  }

  const fmt = (n, d = 1) => Number(n).toLocaleString(undefined, { maximumFractionDigits: d });
  const baseName = (p) => String(p).split(/[\\/]/).pop();

  async function loadModel(p) {
    setBusy(true, 'Reading model');
    try {
      const res = await api.modelInfo(p, { bed: Number($('opt-bed').value) });
      if (!res.ok) { toast(res.error, { error: true }); return; }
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
      if (res.size[0] > bed || res.size[1] > bed) toast('The model is bigger than the bed.', { error: true });
    } finally {
      setBusy(false);
    }
  }

  async function loadGcode(p, { switchTo = true } = {}) {
    const res = await api.readGcode(p);
    if (!res.ok) { toast(res.error, { error: true }); return; }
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
    if (res.truncated) toast('This file is very large, so the preview shows its first 1.5 million lines.');
    if (switchTo) showWorkspace('preview');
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
    if ($('ws-preview').hidden || e.target.matches('input, select')) return;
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
      const row = document.createElement('div');
      row.className = 'bs-key';
      const sw = document.createElement('i'); sw.style.background = window.featureColor(name);
      const label = document.createElement('b'); label.textContent = name; label.style.fontWeight = '500';
      const amount = document.createElement('span'); amount.textContent = `${fmt(len / 1000, 2)} m`;
      row.append(sw, label, amount);
      box.appendChild(row);
    }
  }

  // ---------- Commands ----------
  $('btn-open-model').addEventListener('click', async () => {
    const p = await api.pickModel(); if (p) await loadModel(p);
  });
  $('btn-open-gcode').addEventListener('click', async () => {
    const p = await api.pickGcode(); if (p) await loadGcode(p);
  });
  $('btn-export').addEventListener('click', async () => {
    if (!state.gcodePath) return;
    const r = await api.exportGcode(state.gcodePath);
    if (r.ok) toast(`Saved ${baseName(r.path)}.`);
  });
  $('btn-slice').addEventListener('click', async () => {
    if (!state.modelPath || state.busy) return;
    setBusy(true, 'Slicing');
    try {
      const res = await api.slice(state.modelPath, options());
      if (!res.ok) { toast(res.error, { error: true }); return; }
      if (res.open_chains > 0) toast(`The model has holes in its surface, so ${res.open_chains} contours did not close.`);
      await loadGcode(res.gcode);
    } finally {
      setBusy(false);
    }
  });

  // ---------- Drag and drop ----------
  const prepareWs = $('ws-prepare');
  for (const ws of [prepareWs, $('ws-preview')]) {
    ws.addEventListener('dragover', (e) => { e.preventDefault(); ws.classList.add('is-dragging'); });
    ws.addEventListener('dragleave', () => ws.classList.remove('is-dragging'));
    ws.addEventListener('drop', async (e) => {
      e.preventDefault();
      ws.classList.remove('is-dragging');
      const file = e.dataTransfer.files[0];
      if (!file) return;
      const r = await api.dropped(file);
      if (r.kind === 'model') { showWorkspace('prepare'); await loadModel(r.path); }
      else if (r.kind === 'gcode') await loadGcode(r.path);
      else toast('Drop an STL, OBJ or G-code file.', { error: true });
    });
  }

  window.bsgUi = { toast, gcodePath: () => state.gcodePath, showWorkspace };

  // ---------- Start ----------
  prepareWs.classList.add('is-empty');
  applyPrefs();
  api.engineVersion().then((v) => {
    $('engine-version').textContent = v.ok ? `Engine ${v.version}` : 'Engine not found';
    $('engine-path').textContent = v.path ? `Engine: ${v.path}` : 'The engine was not found.';
    if (!v.ok) toast(v.error, { error: true, ms: 12000 });
  });
})();
