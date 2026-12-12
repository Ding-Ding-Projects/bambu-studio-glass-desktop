// Prepare: process options, opening files, and the calls into the engine. Preview's own page is previewpage.js.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const api = window.bsg;
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const toast = ui.toast;
  // gcodeFrom: which engine made the G-code on show ('full', 'walls-only'), or 'file' for a file that was opened.
  // The objects on the plate, with their places, turns and scales, are kept by plate.js.
  const state = { gcodePath: null, gcodeFrom: null, busy: false };
  const hasModel = () => !!(ui.plate && ui.plate.count());
  // Anything on any plate: a new model then joins the plate shown now instead of starting over.
  const anyModel = () => !!(ui.plate && (ui.plate.total ? ui.plate.total() : ui.plate.count()));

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
  // The walls-only engine's options; the panel adds the full engine's presets and changed settings.
  function options() {
    const pressed = $('opt-layer').querySelector('[aria-pressed=true]');
    return ui.preparePanel.sliceOptions({
      layerHeight: pressed ? Number(pressed.dataset.v) : layerHeight, firstLayer: $('opt-first').value, speed: $('opt-speed').value,
      nozzleTemp: $('opt-ntemp').value, bedTemp: $('opt-btemp').value,
      nozzle: $('opt-nozzle').value, bed: Number($('opt-bed').value),
    });
  }
  function bedChanged() {
    const input = $('opt-bed'), bed = Number(input.value);
    const data = input.disabled || Number(input.dataset.width) === bed ? input.dataset : {};
    const areas = (key) => {
      try { return JSON.parse(data[key] || '[]'); } catch { return []; }
    };
    const geometry = window.BsgPlate.bedGeometry({ width: data.width || bed, depth: data.depth,
      model: data.model, maxHeight: data.maxHeight, exclusions: areas('exclusions'),
      toolAreas: areas('toolAreas'), wrappingAreas: areas('wrappingAreas') });
    if (ui.plate) ui.plate.setBed(geometry);
    else viewer?.setBed(geometry);
    if (preview) { preview.bed = bed; preview.draw(); }
  }
  $('opt-bed').addEventListener('change', bedChanged);

  // ---------- Views ----------
  let viewer = null;
  const preview = ui.previewPage.view;
  const no3d = (why, lost = false) => {
    $('ws-prepare').classList.add('no-3d');
    $('scene').hidden = true;
    $('drop-hint').lastElementChild.textContent = 'The 3D view could not start on this computer. Slicing and the layer preview still work.';
    ui.problems.report('view-3d', { error: why, lost });
  };
  try { viewer = new window.PlateViewer($('scene')); } catch (err) { no3d(err.message); }
  $('scene').addEventListener('webglcontextlost', () => no3d('The 3D view stopped while the app was running', true));
  ui.plateViewer = viewer;
  $('btn-reset-view').addEventListener('click', () => viewer && viewer.resetView());
  $('btn-top-view').addEventListener('click', () => viewer && viewer.topView());
  ui.onShow('prepare', () => viewer && viewer.draw());
  ui.onPrefs((p) => {
    if (viewer) { viewer.zoomSign = p.invertZoom ? -1 : 1; viewer.draw(); }
  });

  function setBusy(on, label) {
    state.busy = on;
    document.body.classList.toggle('g-busy', on);
    $('btn-slice').disabled = on || !hasModel();
    $('btn-slice-label').textContent = on && label ? label : ui.destinations ? BsgDest.sliceLabel(ui.destinations.current()) : 'Slice plate';
  }

  const baseName = (p) => String(p).split(/[\\/]/).pop();
  const remember = (p) => api.recents.add(p).then(() => document.dispatchEvent(new CustomEvent('bsg:recents'))).catch(() => {});

  // add: put the model on the plate beside what is there; otherwise it takes the plate's place.
  async function loadModel(p, { recent = false, add = false } = {}) {
    if (add && ui.plate.full()) { toast(`A plate holds up to ${ui.plate.max} objects here.`, { error: true }); return false; }
    setBusy(true, 'Reading model');
    try {
      const res = await api.modelInfo(p, { bed: Number($('opt-bed').value) });
      if (!res.ok) { ui.problems.report('file-unreadable', { key: 'model', name: baseName(p), error: res.error, fileKind: 'model' }); return false; }
      ui.problems.resolve('file-unreadable', 'model');
      $('ws-prepare').classList.remove('is-empty');
      ui.plate.load({ path: p, name: baseName(p), positions: res.positions, indices: res.indices, size: res.size, volume: res.volume_mm3, triangles: res.triangles }, { add });
      $('project-name').textContent = ui.plate.title();
      if (recent) remember(p);
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function loadGcode(p, { switchTo = true, recent = false, from = 'file' } = {}) {
    const res = await api.readGcode(p);
    if (!res.ok) { ui.problems.report('file-unreadable', { key: 'gcode', name: baseName(p), error: res.error, fileKind: 'gcode' }); return null; }
    ui.problems.resolve('file-unreadable', 'gcode');
    state.gcodePath = p;
    state.gcodeFrom = from;
    preview.bed = Number($('opt-bed').value);
    ui.previewPage.show(res, { name: baseName(p) });
    if (res.truncated) toast('This file is very large, so the preview draws its first 1.5 million moves. The times and totals cover the whole file.', { tone: 'warn' });
    if (recent) remember(p);
    if (switchTo) ui.showWorkspace('preview');
    return res;
  }

  // ---------- Commands ----------
  async function pickModel() {
    const p = await api.pickModel();
    if (!p) return;
    ui.showWorkspace('prepare');
    await ui.openFile('model', p);
  }
  async function addModel() {
    const p = await api.pickModel();
    if (!p) return;
    ui.showWorkspace('prepare');
    await ui.sessions.runExclusive(() => loadModel(p, { recent: true, add: anyModel() }));
  }
  async function pickGcode() {
    const p = await api.pickGcode();
    if (p) await ui.openFile('gcode', p);
  }
  async function exportGcode() {
    if (!state.gcodePath) return;
    const r = await api.exportGcode(state.gcodePath);
    if (r.ok) toast(`Saved ${baseName(r.path)}.`);
  }
  // override: 'local' slices this one plate on this computer; otherwise the chosen place is used.
  async function slice(override) {
    if (!hasModel() || ui.sessions.busy()) return;
    const where = ui.destinations ? ui.destinations.target(typeof override === 'string' ? override : undefined) : null;
    const remote = Boolean(where && where.kind !== 'local');
    setBusy(true, remote ? 'Slicing there' : 'Slicing');
    ui.preparePanel.sliceStart(where);
    let data = null;
    let next = null;
    try {
      const opts = options();
      if (override === 'local') opts.destination = 'local';
      // Several objects, or one that was moved, turned or scaled, go to the engine as one STL file
      // of the plate that the main process writes; plate.js says which.
      const layout = ui.plate.layout();
      if (layout.baked) opts.plate = layout.items;
      const res = await api.slice(layout.path, opts);
      if (!res.ok) {
        if (res.destination && res.destination.kind && res.destination.kind !== 'local') {
          // A place somewhere else failed: the slice card says where and at which step, and offers the way on.
          next = await ui.destinations.showFailure(res);
          return;
        }
        ui.problems.report('slice-failed', { error: res.error });
        return;
      }
      ui.problems.resolve('slice-failed');
      if (res.open_chains > 0) ui.problems.report('open-contours', { count: res.open_chains });
      else ui.problems.resolve('open-contours');
      const mode = res.mode === 'full' || remote ? 'full' : 'walls-only';
      data = await loadGcode(res.gcode, { switchTo: false, from: mode });
      if (data) {
        ui.preparePanel.sliceDone(data, { mode, where: res.fellBackFrom ? null : where, fellBackFrom: res.fellBackFrom || null, seconds: res.elapsedSeconds });
        Kit.celebrate();
        // With Show Preview after slicing on, the result card stays a moment, then Preview opens.
        const owner = ui.sessions.current();
        if (ui.prefs().previewAfterSlice) setTimeout(() => {
          if (ui.sessions.current() !== owner || state.busy || state.gcodePath !== res.gcode || $('slice-card').hidden) return;
          $('slice-card').hidden = true;
          ui.showWorkspace('preview');
        }, 1400);
      }
    } finally {
      if (!data) ui.preparePanel.sliceFailed();
      setBusy(false);
    }
    if (next === 'retry') slice(override);
    else if (next === 'local') slice('local');
    else if (next === 'places') ui.destinations.openPicker();
  }
  // One estimate slice for Compare to preset: on this computer, into a file of its own, read for its
  // print time and Ink weight only. choice null: your values; otherwise that process preset.
  // Nothing on Prepare or Preview changes.
  const estimate = async (choice) => {
    if (!hasModel()) return { ok: false, error: 'Open a model first.' };
    if (state.busy) return { ok: false, error: 'Wait for the slice that is running.' };
    const base = options();
    const opts = await ui.preparePanel.estimateOptions(base, choice);
    opts.estimate = choice == null ? 'yours' : 'preset';
    const layout = ui.plate.layout();
    if (layout.baked) opts.plate = layout.items;
    const res = await api.slice(layout.path, opts);
    if (!res || !res.ok) return { ok: false, error: (res && res.error) || 'The slice did not finish.' };
    const g = await api.readGcode(res.gcode);
    if (!g || !g.ok) return { ok: false, error: (g && g.error) || 'The sliced file could not be read.' };
    return { ok: true, seconds: Number(g.estimated_seconds) || 0, grams: Number(g.grams) || 0 };
  };
  ui.sliceEstimate = (choice) => ui.sessions.runExclusive(() => estimate(choice));
  $('btn-open-model').addEventListener('click', pickModel);
  $('btn-open-gcode').addEventListener('click', pickGcode);
  $('btn-export').addEventListener('click', exportGcode);
  $('btn-slice').addEventListener('click', () => slice());

  ui.addCommand({ label: 'Open a model', context: true, run: pickModel });
  ui.addCommand({ label: 'Open a G-code file', context: true, run: pickGcode });
  ui.addCommand({ label: 'Add a model to the plate', context: true, run: addModel });
  ui.addCommand({ label: 'Slice the plate', when: () => hasModel() && !state.busy, run: () => slice() });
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
      // A model dropped on Prepare joins the plate; dropped anywhere else it opens on its own.
      if (r.kind === 'model' && ws === prepareWs && anyModel()) {
        ui.showWorkspace('prepare');
        await ui.sessions.runExclusive(() => loadModel(r.path, { recent: true, add: true }));
      } else if (r.kind === 'model' || r.kind === 'gcode') await ui.openFile(r.kind, r.path);
      else if (r.kind === 'project') await ui.openProject(r.path);
      else toast('Drop an STL, OBJ, G-code or 3MF project file.', { error: true });
    });
  }

  // ---------- Shared with the other scripts ----------
  ui.slicePlate = () => slice();
  ui.canSlice = () => hasModel() && !state.busy;
  // The plate changed: the Slice button follows whether anything is on it.
  ui.slicePlateReady = () => { if (!state.busy) setBusy(false); };
  ui.gcodePath = () => state.gcodePath;
  ui.gcodeFrom = () => state.gcodeFrom;
  // The 3D view for the objects list: look from the top.
  ui.prepareView = {
    topView: () => viewer && viewer.topView(),
  };
  ui.pickModel = pickModel;
  ui.addModel = addModel;
  ui.pickGcode = pickGcode;
  // First start sets the plate from the printer the person picked.
  ui.setBed = (v) => { $('opt-bed').value = String(v); bedChanged(); };
  // Opens a file the main process has already allowed (a recent file).
  ui.openFile = async (kind, p) => {
    if (kind === 'model') return ui.sessions.open(kind, p, () => loadModel(p, { recent: true }));
    if (kind === 'project') return ui.openProject(p);
    return ui.sessions.open('gcode', p, () => loadGcode(p, { switchTo: false, recent: true }));
  };

  // Stage all instances first so a read failure cannot replace part of the open project.
  ui.openProjectInPrepare = async (projectPath, { show = null, addPlate = false, name = '' } = {}) => {
    setBusy(true, 'Reading the project');
    try {
      const bed = ui.plate.bed();
      const r = await api.project.toPrepare(projectPath, bed);
      if (!r?.ok) throw new Error(r?.error || 'The project could not be opened in Prepare.');
      const plates = r.plates;
      if (plates.length > 36 || plates.some((pl) => pl.objects.length > ui.plate.max)) throw new Error('This project exceeds the plate or object limit.');
      let count = 0;
      for (const pl of plates) for (const model of pl.objects) {
        const mesh = await api.modelInfo(model.path, { bed: bed.width });
        if (!mesh?.ok) throw new Error(mesh?.error || 'Could not read ' + model.name);
        Object.assign(model, { positions: mesh.positions, indices: mesh.indices, volume: mesh.volume_mm3, triangles: mesh.triangles });
        count++;
      }
      if (!count) throw new Error('This project has no shapes that Prepare can open.');
      ui.showWorkspace('prepare');
      ui.plate.importProject(plates, show, addPlate);
      $('project-name').textContent = name || ui.plate.title();
      toast(`Opened ${count} ${count === 1 ? 'object' : 'objects'} on ${plates.length} ${plates.length === 1 ? 'plate' : 'plates'} in Prepare.`);
      return true;
    } catch (error) {
      toast(error.message || 'The project could not be opened in Prepare.', { error: true });
      return false;
    } finally { setBusy(false); }
  };

  const importProject = ui.openProjectInPrepare;
  ui.openProjectInPrepare = (...args) => ui.sessions.runExclusive(() => importProject(...args));

  // Model buffers and parsed G-code stay in memory. A layout never serializes a file handle.
  const modelFields = ['opt-first', 'opt-speed', 'opt-ntemp', 'opt-btemp', 'opt-nozzle', 'opt-bed', 'opt-plate'];
  function snapshot() {
    return {
      title: $('project-name').textContent,
      plate: ui.plate.snapshotProject(),
      project: ui.projectPage.snapshotProject(),
      preview: ui.previewPage.snapshotProject(),
      gcodePath: state.gcodePath, gcodeFrom: state.gcodeFrom,
      settings: {
        fields: Object.fromEntries(modelFields.map((id) => [id, $(id).value])),
        layer: Number($('opt-layer').querySelector('[aria-pressed=true]')?.dataset.v || layerHeight),
        bed: { ...$('opt-bed').dataset }, panel: ui.preparePanel.snapshotProject(),
      },
    };
  }
  function restore(saved, initial) {
    const settings = saved?.settings || initial;
    if (settings) {
      for (const [id, value] of Object.entries(settings.fields)) $(id).value = value;
      for (const key of Object.keys($('opt-bed').dataset)) delete $('opt-bed').dataset[key];
      Object.assign($('opt-bed').dataset, settings.bed);
      ui.preparePanel.restoreProject(settings.panel);
      setLayer(settings.layer);
    }
    ui.plate.restoreProject(saved?.plate || null);
    if (!saved) bedChanged();
    ui.projectPage.restoreProject(saved?.project);
    state.gcodePath = saved?.gcodePath || null;
    state.gcodeFrom = saved?.gcodeFrom || null;
    ui.previewPage.restoreProject(saved?.preview);
    $('project-name').textContent = saved?.title || 'No model open';
    setBusy(false);
  }
  ui.sessions = window.BsgProjectTabs({ ui, snapshot, restore, isBusy: () => state.busy });
  prepareWs.addEventListener('input', (e) => {
    if (e.target.id.startsWith('opt-') && e.isTrusted) ui.sessions.changed();
  });
  prepareWs.addEventListener('click', (e) => {
    if (e.target.closest('#opt-layer button, .g-prep-slot.is-add')) ui.sessions.changed();
  });
  prepareWs.addEventListener('change', (e) => {
    if (['opt-plate', 'opt-nozzle', 'opt-bed'].includes(e.target.id) && !e.target.disabled) ui.sessions.changed();
  });
  document.addEventListener('DOMContentLoaded', async () => {
    await ui.ready;
    await ui.preparePanel.ready;
    ui.sessions.defaults();
  }, { once: true });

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
    bedChanged();
  });
  api.engineVersion().then((v) => {
    $('engine-version').textContent = v.ok ? `Engine ${v.version}` : 'Engine not found';
    ui.engine = v;
    document.dispatchEvent(new CustomEvent('bsg:engine'));
    if (!v.ok) ui.problems.report('engine-missing', { error: v.error });
  });
})();
