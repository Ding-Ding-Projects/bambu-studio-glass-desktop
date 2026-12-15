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
  const state = { exportId: null, gcodePath: null, gcodeFrom: null, provenance: null, busy: false };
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
    $('btn-slice').disabled = !on && !hasModel();
    $('btn-slice-label').textContent = on ? 'Queue after ' + label : ui.destinations ? BsgDest.sliceLabel(ui.destinations.current()) : 'Slice this plate';
    if (on) $('btn-slice').setAttribute('aria-label', $('btn-slice-label').textContent);
    else ui.sliceQueue?.updateButton();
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

  // The print summary a recent file's card shows: time, grams and the main Ink with its colour.
  function printSum(data) {
    if (!data) return null;
    const inks = (data.inks || []).filter((u) => u && u.grams > 0).sort((a, b) => b.grams - a.grams);
    const top = inks[0] || (data.inks || [])[0];
    const name = top ? String(top.name || '').replace(/\s*@.*$/, '').replace(/^(?:Bambu|Generic)\s+/i, '').trim() || String(top.type || '') : '';
    const colour = top && typeof top.colour === 'string' ? top.colour.slice(0, 7) : '';
    return { seconds: Number(data.estimated_seconds) || 0, grams: Number(data.grams) || 0, ink: name, colour, more: Math.max(0, inks.length - 1) };
  }
  const noteRecent = (p, data) => {
    const sum = p && printSum(data);
    if (!sum || !api.recents.note) return;
    api.recents.note(p, sum).then(() => document.dispatchEvent(new CustomEvent('bsg:recents'))).catch(() => {});
  };

  async function loadGcode(p, { switchTo = true, recent = false, from = 'file' } = {}) {
    const res = await api.readGcode(p);
    if (!res.ok) { ui.problems.report('file-unreadable', { key: 'gcode', name: baseName(p), error: res.error, fileKind: 'gcode' }); return null; }
    ui.problems.resolve('file-unreadable', 'gcode');
    ++selection;
    reviewId = null;
    state.gcodePath = p;
    state.exportId = res.exportId;
    state.gcodeFrom = from;
    state.provenance = null;
    preview.bed = Number($('opt-bed').value);
    ui.previewPage.show(res, { name: baseName(p) });
    if (res.truncated) toast('This file is very large, so the preview draws its first 1.5 million moves. The times and totals cover the whole file.', { tone: 'warn' });
    if (recent) api.recents.add(p).then(() => { document.dispatchEvent(new CustomEvent('bsg:recents')); noteRecent(p, res); }).catch(() => {});
    if (switchTo) ui.showWorkspace('preview');
    return res;
  }

  // ---------- Commands ----------
  async function pickModel() {
    const p = await api.pickModel({ projects: true });
    if (!p) return;
    if (/\.3mf$/i.test(p)) { await ui.openProject(p); return; }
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
  const tr = window.BsgTabText;
  let exporting = false, reviewId = null, exportControl = null;
  // A round trip through another tab must retire outstanding picker callbacks.
  let selection = 0;
  ui.previewSelection = () => {
    const generation = selection;
    return () => selection === generation;
  };
  document.addEventListener('bsg:project-switch', () => { ++selection; reviewId = null; });
  ui.gcodeExportId = () => state.exportId;
  ui.gcodePath = () => state.gcodePath;
  // Sliced files Bambu Studio would not send or export, with the reason (see lib/slicenotes.js).
  const sliceBlocks = new Map();
  ui.printBlock = (p = state.gcodePath) => (p && sliceBlocks.get(p)) || '';
  ui.previewCurrent = (owner, file, id) => {
    const selected = ui.previewSelection();
    const preview = state.provenance;
    return () => selected() && preview === state.provenance && !!file && !!id && ui.sessions.current() === owner.id &&
      ui.sessions.valid(owner) && file === state.gcodePath && id === state.exportId;
  };
  const exportTarget = () => !api.hosted && ui.sliceQueue?.exportTarget();
  function exportLabel() {
    const job = exportTarget();
    if (exporting) return tr('Saving G-code…', '儲存緊 G-code…');
    if (job?.kind === 'export-review') return tr('Cancel queued export', '取消匯出排隊');
    if (job) return tr('Queue G-code export', '將 G-code 匯出加入佇列');
    if (reviewId && state.exportId === reviewId) return tr('Save G-code as…', '另存 G-code…');
    return tr('Export G-code', '匯出 G-code');
  }
  function refreshExport() {
    if (!exportControl) return;
    const job = exportTarget();
    const label = exportLabel();
    const disabled = exporting || (!job && (!state.gcodePath || !!ui.printBlock()));
    for (const button of [exportControl, $('btn-export')]) {
      button.disabled = disabled;
      button.setAttribute('aria-label', label);
      button.setAttribute('aria-busy', String(exporting));
      if (button.lastChild.textContent !== label) button.lastChild.textContent = label;
    }
    exportControl.hidden = !job && (!reviewId || state.exportId !== reviewId);
  }
  function exportFailure(code) {
    const reason = {
      exists: tr('That file already exists. Choose a new filename to keep both copies.', '檔案已經存在。請揀新檔名保留兩份檔案。'),
      source: tr('Choose a different file. The original cannot be replaced.', '請揀另一個檔案，唔可以取代原檔。'),
      extension: tr('Choose a new .gcode filename.', '請揀新嘅 .gcode 檔名。'),
      changed: tr('The preview source changed. Reopen it or slice again.', '預覽來源有變。請重新開啟或再切片。'),
      read: tr('Cannot read the source. Reopen it or slice again.', '讀唔到來源。請重新開啟或再切片。'),
      expired: tr('The selection expired. Choose Save As again.', '選擇已過期。請重新另存檔案。'),
      busy: tr('Another export is in progress.', '另一個檔案匯出緊。')
    };
    toast(reason[code] || tr('Could not save G-code. Check free space and choose a writable location.', '儲存唔到 G-code。請檢查可用空間，再揀可寫入嘅位置。'), { error: true });
  }
  async function saveNative(id) {
    if (exporting || !id || id !== state.exportId) return exportFailure('changed');
    const owner = ui.sessions.owner();
    const file = state.gcodePath;
    const current = ui.previewCurrent(owner, file, id);
    exporting = true;
    refreshExport();
    try {
      let r = await api.exportGcode(file, id);
      if (r?.ok && !r.ticket) return exportFailure('expired');
      if (r?.ok && r.ticket) {
        const proceed = current();
        r = await api.finishGcodeExport(r.ticket, proceed);
        if (!proceed) return exportFailure('changed');
      }
      if (r?.canceled || r?.cancelled) return toast(tr('Export cancelled. No file saved.', '已取消匯出，冇儲存檔案。'), { tone: 'warn' });
      if (!r?.ok || !r.path) return exportFailure(r?.code);
      if (reviewId === id) reviewId = null;
      toast((current() ? tr('Saved', '已儲存') : tr('Saved the earlier preview', '已儲存之前嘅預覽')) + ' · ' + baseName(r.path));
    } catch { exportFailure('write'); }
    finally { exporting = false; refreshExport(); }
  }
  async function exportGcode() {
    if (exporting) return;
    if (api.hosted) {
      if (!state.exportId || !state.gcodePath || !ui.queuePreviewDownload) return exportFailure('changed');
      return ui.queuePreviewDownload();
    }
    const job = exportTarget();
    if (!job) return saveNative(state.exportId);
    ui.sliceQueue.queueExport(job, () => state.exportId, (id, valid) => {
      const current = ui.previewCurrent(job.owner, state.gcodePath, id);
      reviewId = id;
      refreshExport();
      toast(tr('G-code ready. Choose Save As to select a new file.', 'G-code 已準備好。請揀另存新檔。'), {
        ms: 10000, action: { label: tr('Save As…', '另存新檔…'), icon: 'download',
          run: () => reviewId === id && valid() && current() ? saveNative(id) : exportFailure('changed') }
      });
    });
    refreshExport();
  }
  // A deferred slice must use the layout, settings and destination selected at queue time.
  function sliceInput(where, estimate) {
    if (!hasModel()) throw Error('Open a model first.');
    const layout = ui.plate.layout();
    if (layout.invalid?.length) throw Error('Move these objects inside the printable area or choose a larger plate before slicing: ' + layout.invalid.join(', '));
    const full = ui.preparePanel.mode() === 'full';
    function request(opts) {
      if (where?.id && where.kind !== 'local') opts.destination = where.id;
      else opts.destination = 'local';
      if (full) {
        opts.plate = layout.items;
        opts.plateSettings = layout.plateSettings;
      } else if (layout.baked) opts.plate = layout.items;
      if (estimate) opts.estimate = estimate.choice == null ? 'yours' : 'preset';
      return structuredClone({ path: layout.path, opts, where: where ? { id: where.id, kind: where.kind, label: where.label } : null });
    }
    const opts = options();
    return estimate ? ui.preparePanel.estimateOptions(opts, estimate.choice).then(request) : request(opts);
  }
  function invalidate() {
    reviewId = null;
    if (state.gcodeFrom === 'file') { refreshExport(); return; }
    const hasOutput = !!state.gcodePath;
    state.exportId = state.gcodePath = state.gcodeFrom = state.provenance = null;
    ui.preparePanel.clearResult();
    ui.preparePanel.sliceFailed();
    if (hasOutput) ui.previewPage.restoreProject(null);
    refreshExport();
  }
  function applySlice({ source, data, result: res, info }, background) {
    background ||= !!document.querySelector('.g-scrim:not([hidden]), .g-alarm:not([hidden])');
    reviewId = null;
    // What the slicer found, and whether Bambu Studio would refuse to send this slice.
    const notes = window.BsgSliceNotes.notes(res);
    const block = window.BsgSliceNotes.blocks(res);
    if (block) sliceBlocks.set(source.path, block); else sliceBlocks.delete(source.path);
    state.provenance = source;
    state.gcodePath = source.path;
    state.exportId = data.exportId;
    state.gcodeFrom = source.from;
    preview.bed = Number($('opt-bed').value);
    ui.previewPage.show(data, { name: baseName(source.path) });
    ui.problems.resolve('slice-failed');
    if (res.open_chains > 0) ui.problems.report('open-contours', { count: res.open_chains });
    else ui.problems.resolve('open-contours');
    if (notes.length) ui.problems.report('slice-notes', { notes, block });
    else ui.problems.resolve('slice-notes');
    ui.preparePanel.sliceDone(data, { ...info, background, notes, block, flush: res.flush || null });
    noteRecent(ui.project && ui.project()?.path, data);
    if (data.truncated) toast('This file is very large, so the preview draws its first 1.5 million moves. The times and totals cover the whole file.', { tone: 'warn' });
    if (background || !state.gcodePath) return;
    Kit.celebrate();
    const owner = ui.sessions.owner();
    if (ui.prefs().previewAfterSlice) setTimeout(() => {
      if (!ui.sessions.valid(owner) || owner.id !== ui.sessions.current() || ui.current() !== 'prepare' || state.busy || state.gcodePath !== source.path || $('slice-card').hidden) return;
      $('slice-card').hidden = true;
      ui.showWorkspace('preview');
    }, 1400);
  }
  function sliceFailed(outcome, job) {
    const res = outcome.result;
    if (!res?.destination || res.destination.kind === 'local') {
      ui.problems.report('slice-failed', { error: outcome.error });
      return;
    }
    const queue = ui.sliceQueue.queue;
    if (job.background || queue.failed !== job) return;
    ui.destinations.showFailure(res).then((next) => {
      if (queue.failed !== job || ui.sessions.current() !== job.owner.id || !ui.sessions.valid(job.owner)) return;
      ui.preparePanel.sliceFailed();
      if (next === 'retry') queue.retry(job);
      else if (next === 'local') { queue.cancel(job); slice('local'); }
      else if (next === 'places') ui.destinations.openPicker();
    });
  }
  const slice = (override) => ui.sliceQueue.slice(override);
  ui.sliceEstimate = (choice) => ui.sliceQueue.estimate([choice]);
  ui.compareEstimates = (choice, onStep) => ui.sliceQueue.estimate([null, choice], onStep);
  $('btn-open-model').addEventListener('click', pickModel);
  $('btn-open-gcode').addEventListener('click', pickGcode);
  $('btn-export').addEventListener('click', exportGcode);
  $('btn-slice').addEventListener('click', () => slice());

  ui.addCommand({ label: 'Open a model', context: true, run: pickModel });
  ui.addCommand({ label: 'Open a G-code file', context: true, run: pickGcode });
  ui.addCommand({ label: 'Add a model to the plate', context: true, run: addModel });
  ui.addCommand({ label: 'Slice the plate', when: () => hasModel() && !state.busy, run: () => slice() });
  ui.addCommand({ label: api.hosted ? 'Export the G-code' : exportLabel,
    when: () => !exporting && (!!state.gcodePath || !!exportTarget()), run: exportGcode });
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
  const sourceFor = (path) => path && path === state.gcodePath && path === state.provenance?.path ? state.provenance : null;
  ui.gcodeMode = (path) => sourceFor(path)?.mode ?? null;
  ui.gcodePrinter = (path) => sourceFor(path)?.printer ?? null;
  ui.gcodeProtocol = (path) => sourceFor(path)?.protocol ?? null;
  ui.invalidateSlice = () => {
    if (ui.sessions) ui.sessions.changed();
    else invalidate();
  };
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
  ui.openProjectInPrepare = async (projectPath, { show = null, addPlate = false, name = '', expectedOwner } = {}) => {
    // A queued Discover import must never replace edits made while it was waiting or reading meshes.
    const unchanged = () => !expectedOwner || (ui.sessions.current() === expectedOwner.id &&
      ui.sessions.valid(expectedOwner) && window.BsgTabState.key(ui.project()?.path) === window.BsgTabState.key(projectPath));
    if (!unchanged()) return { ok: false, cancelled: true };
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
      if (!count && !r.layout) throw new Error('This project has no shapes that Prepare can open.');
      if (!unchanged()) return { ok: false, cancelled: true };
      // A saved layout or a Bambu Studio project names presets. Only the installed profiles supply settings and tool travel.
      const activate = r.layout ? await ui.preparePanel.stageLayout(r.layout)
        : r.presets ? await ui.preparePanel.stageProject(r.presets) : null;
      if (!unchanged()) return { ok: false, cancelled: true };
      ui.showWorkspace('prepare');
      ui.plate.importProject(plates, show ?? r.layout?.activePlate, addPlate, r.layout, activate);
      $('project-name').textContent = name || r.layout?.title || ui.plate.title();
      // Modifiers, negative parts and support blockers or enforcers come in as parts of their object.
      const all = plates.flatMap((pl) => pl.objects);
      const parts = r.layout ? 0 : all.reduce((n, m) => n + (m.parts ? m.parts.length : 0), 0);
      const left = all.reduce((n, m) => n + (m.partsLeftOut || 0), 0);
      toast(`Opened ${count} ${count === 1 ? 'object' : 'objects'} on ${plates.length} ${plates.length === 1 ? 'plate' : 'plates'} in Prepare${parts ? `, with ${parts} ${parts === 1 ? 'modifier or other part' : 'modifiers and other parts'}` : ''}.${left ? ` ${left} ${left === 1 ? 'part was' : 'parts were'} too detailed to bring in.` : ''}`);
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
      exportId: state.exportId, gcodePath: state.gcodePath, gcodeFrom: state.gcodeFrom, provenance: state.provenance,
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
    state.exportId = saved?.exportId || null;
    state.gcodeFrom = saved?.gcodeFrom || null;
    state.provenance = saved?.provenance || null;
    ui.previewPage.restoreProject(saved?.preview);
    $('project-name').textContent = saved?.title || 'No model open';
    setBusy(false);
  }
  ui.sessions = window.BsgProjectTabs({ ui, snapshot, restore, isBusy: () => state.busy });
  ui.jobs = window.BsgJobCenter(ui);
  ui.sliceQueue = window.BsgSliceQueue({ ui, api, input: sliceInput, apply: applySlice, failed: sliceFailed, invalidate });
  if (!api.hosted) {
    exportControl = Kit.el('button', { class: 'g-btn is-tonal', type: 'button', hidden: true,
      style: { whiteSpace: 'normal', height: 'auto', minHeight: '48px' }, onclick: exportGcode },
      Kit.icon('download', 18), Kit.el('span'));
    $('slice-fail').after(exportControl);
    for (const event of ['bsg:job-queue', 'bsg:project-switch']) document.addEventListener(event, refreshExport);
    ui.onShow('preview', refreshExport);
    ui.onPrefs(refreshExport);
    refreshExport();
  }
  prepareWs.addEventListener('input', (e) => {
    if (e.target.id.startsWith('opt-') && e.isTrusted) ui.sessions.changed();
  });
  prepareWs.addEventListener('click', (e) => {
    if (e.target.closest('#opt-layer button, .g-prep-slot.is-add')) ui.sessions.changed();
  });
  prepareWs.addEventListener('change', (e) => {
    if (modelFields.includes(e.target.id) && !e.target.disabled) ui.sessions.changed();
  });
  for (const type of ['bsg:machinegcode', 'bsg:calibration']) document.addEventListener(type, () => {
    if (state.provenance || ui.sliceQueue.owns(ui.sessions.current())) ui.sessions.changed();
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
