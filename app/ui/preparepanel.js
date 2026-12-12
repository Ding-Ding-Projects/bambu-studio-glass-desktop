// Prepare's objects list and its settings panel: the printer, plate type, Ink and
// process presets of the full slicing engine, what each setting is by default and
// which ones were changed, and the card that follows a slice. app.js keeps the
// model, the 3D view and the calls into the engine, and asks this file what to
// slice with. With only the small walls-only engine, the panel keeps its own fields.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  // The number of the plate shown now; plate.js keeps the plates.
  const plateNo = () => (ui.plate && ui.plate.number ? ui.plate.number() : 1);
  const api = window.bsg;
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const P = window.BsgPrepare;
  const View = window.BsgGcodeView;
  const el = Kit.el;
  const ws = $('ws-prepare');

  const state = {
    mode: 'walls-only', vendor: 'BBL',
    printers: [], processes: [], inks: [],
    printer: '', process: '', slots: [''], picked: 0, plate: 'Textured PEI Plate',
    printerSet: {}, processSet: {}, inkSets: [], values: {}, temps: [],
    objects: [], selected: null, slicing: false, lastResult: null, bed: null,
  };

  // ---------- Small helpers ----------
  // An empty list says so and is switched off, rather than showing a blank box.
  function fill(select, options, value, empty = 'Nothing to pick for this printer') {
    select.textContent = '';
    for (const o of options) select.append(el('option', { value: o.value, text: o.label }));
    if (!options.length) select.append(el('option', { value: '', text: empty }));
    select.disabled = !options.length;
    if (options.some((o) => o.value === value)) select.value = value;
    else select.value = options.length ? options[0].value : '';
  }
  function ensureOption(select, value, label) {
    if (![...select.options].some((o) => o.value === String(value))) select.append(el('option', { value: String(value), text: label }));
    select.value = String(value);
  }
  async function presetSettings(kind, name) {
    if (!name || !api.presets) return {};
    try {
      const r = await api.presets.settings({ vendor: state.vendor, kind, name });
      return r && r.ok ? r.settings : {};
    } catch { return {}; }
  }
  const isFull = () => state.mode === 'full';

  // ---------- Plate type ----------
  fill($('opt-plate'), P.PLATES.map((p) => ({ value: p.value, label: p.label })), state.plate);
  $('opt-plate').addEventListener('change', (e) => { state.plate = e.target.value; renderPlateLabel(); renderTemps(); });
  function renderPlateLabel() {
    const bed = state.bed || { x: Number($('opt-bed').value), y: Number($('opt-bed').value) };
    $('plate-type-label').textContent = P.plateLabel(state.plate, bed);
    const sel = state.selected;
    $('sel-plate').textContent = sel ? `Plate ${plateNo()}, ${P.plate(state.plate).label}` : `Plate ${plateNo()}`;
    $('sel-plate').title = $('sel-plate').textContent;
  }
  $('opt-bed').addEventListener('change', () => { if (!isFull()) state.bed = null; renderPlateLabel(); });

  // ---------- Engine mode ----------
  function setMode(mode, info = {}) {
    state.mode = mode;
    ws.classList.toggle('is-full', isFull());
    ws.classList.toggle('is-walls', !isFull());
    const chip = $('engine-chip');
    chip.lastElementChild.textContent = isFull() ? 'Full slicing engine' : 'Walls-only engine';
    chip.firstElementChild.classList.toggle('is-on', isFull());
    chip.title = isFull() ? `Slices with ${info.engine || 'the source app\'s slicing library'}` : 'Install the full slicing engine for infill, supports and the printer presets';
    $('opt-bed').disabled = isFull();
    $('opt-nozzle').disabled = isFull();
    $('ink-note').textContent = isFull() ? 'Pick a slot, then the Ink loaded in it.' : 'The walls-only engine prints with one Ink.';
  }

  // ---------- Printer, process and Ink presets ----------
  async function loadPrinters() {
    const r = await api.slicer.profiles({ vendor: state.vendor });
    if (!r || !r.ok) { setMode('walls-only'); return false; }
    state.printers = r.printers || [];
    fill($('opt-printer'), P.printerOptions(state.printers), state.printer);
    return true;
  }
  async function choosePrinter(name, { keep = {} } = {}) {
    const r = await api.slicer.profiles({ vendor: state.vendor, printer: name });
    if (!r || !r.ok) { Kit.toast(r && r.error ? r.error : 'The printer presets could not be read.', { error: true }); return; }
    state.printer = r.printer || name;
    state.processes = r.processes || [];
    state.inks = r.filaments || [];
    $('opt-printer').value = state.printer;
    fill($('opt-process'), P.processOptions(state.processes), keep.process || r.default_process, 'No process presets for this printer');
    const inkOpts = state.inks.map((f) => ({ value: f.name, label: f.name }));
    const wanted = (keep.inks && keep.inks.length ? keep.inks : [r.default_filament]).filter((n) => state.inks.some((f) => f.name === n));
    state.slots = wanted.length ? wanted : [inkOpts.length ? inkOpts[0].value : ''];
    state.picked = Math.min(state.picked, state.slots.length - 1);
    fill($('opt-ink'), inkOpts, state.slots[state.picked], 'No Ink presets for this printer');
    renderLayerChoices();
    state.printerSet = await presetSettings('printer', state.printer);
    applyPrinterSet();
    await chooseProcess($('opt-process').value, { save: false });
    await loadInkSets();
    save();
  }
  function applyPrinterSet() {
    const bed = P.bedSize(state.printerSet.printable_area);
    state.bed = bed;
    if (bed) {
      const big = Math.round(Math.max(bed.x, bed.y));
      const select = $('opt-bed');
      const before = select.value;
      ensureOption(select, big, `${Math.round(bed.x)} x ${Math.round(bed.y)} mm (printer preset)`);
      if (select.value !== before) select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const nozzle = P.first(state.printerSet.nozzle_diameter);
    if (nozzle) ensureOption($('opt-nozzle'), Number(nozzle), `${Number(nozzle)} mm`);
    const facts = [bed ? `${Math.round(bed.x)} x ${Math.round(bed.y)} mm bed` : '', nozzle ? `${Number(nozzle)} mm nozzle` : ''].filter(Boolean);
    $('printer-note').textContent = facts.length ? `${facts.join(', ')}, from the printer preset.` : 'Bed size and nozzle follow the printer preset.';
    const type = P.first(state.printerSet.curr_bed_type);
    if (type && P.PLATES.some((p) => p.value === type)) { state.plate = type; $('opt-plate').value = type; }
    renderPlateLabel();
  }
  async function chooseProcess(name, { save: keep = true } = {}) {
    state.process = name;
    state.processSet = await presetSettings('process', name);
    if (!state.processSet.layer_height) {
      const p = state.processes.find((x) => x.name === name);
      if (p) state.processSet.layer_height = String(p.layer_height);
    }
    state.values = {};
    for (const def of P.SETTINGS) {
      const v = P.normal(def, state.processSet[def.key]);
      if (v !== '') state.values[def.key] = v;
    }
    renderProcess();
    if (keep) save();
  }
  async function loadInkSets() {
    state.inkSets = await Promise.all(state.slots.map((name) => presetSettings('ink', name)));
    state.temps = state.slots.map(() => ({}));
    renderSlots();
    renderTemps();
  }
  function save() {
    if (!isFull()) return;
    api.slicer.select({ vendor: state.vendor, printer: state.printer, process: state.process, inks: state.slots.filter(Boolean) }).catch(() => {});
  }
  $('opt-printer').addEventListener('change', (e) => { if (e.target.value && e.target.value !== state.printer) choosePrinter(e.target.value); });
  $('opt-process').addEventListener('change', (e) => chooseProcess(e.target.value));
  $('opt-ink').addEventListener('change', async (e) => {
    state.slots[state.picked] = e.target.value;
    state.inkSets[state.picked] = await presetSettings('ink', e.target.value);
    state.temps[state.picked] = {};
    renderSlots();
    renderTemps();
    renderSelected();
    save();
  });

  // ---------- Ink slots ----------
  function renderSlots() {
    if (ui.plate && ui.plate.inksChanged) ui.plate.inksChanged();
    const box = $('ink-slots');
    box.textContent = '';
    const list = P.slots(state.slots);
    list.forEach((s, i) => {
      const b = el('button', { type: 'button', class: 'g-prep-slot', 'aria-pressed': String(i === state.picked), title: s.preset || s.name,
        onclick: () => { state.picked = i; if (isFull()) $('opt-ink').value = state.slots[i]; renderSlots(); renderTemps(); } },
      el('i', { style: { background: s.colour } }), el('span', { class: 'g-prep-slotno', text: String(s.slot) }), el('span', { class: 'g-prep-slotname', text: s.short }));
      box.append(b);
    });
    if (isFull() && list.length < 4) {
      box.append(el('button', { type: 'button', class: 'g-prep-slot is-add', 'aria-label': 'Add an Ink slot', title: 'Add an Ink slot',
        onclick: async () => {
          state.slots.push(state.slots[state.slots.length - 1]);
          state.picked = state.slots.length - 1;
          await loadInkSets();
          $('opt-ink').value = state.slots[state.picked];
          save();
        } }, Kit.icon('plus', 18)));
    }
    renderSelected();
  }
  $('btn-sync-ink').addEventListener('click', () => {
    Kit.toast('No connected printer has reported its Ink Dispenser yet. Connect one on the Device page, then sync.', {
      tone: 'warn', action: { label: 'Open Device', icon: 'printer', run: () => ui.showWorkspace('device') },
    });
  });

  // ---------- Process card ----------
  function renderLayerChoices() {
    const box = $('opt-layer');
    const now = Number((box.querySelector('[aria-pressed=true]') || {}).dataset?.v || 0.2);
    const list = isFull() ? P.layerChoices(state.processes) : [0.08, 0.12, 0.16, 0.2, 0.28];
    box.textContent = '';
    for (const v of list) box.append(el('button', { type: 'button', dataset: { v: String(v) }, 'aria-pressed': String(Math.abs(v - now) < 1e-6), text: v.toFixed(2) }));
  }
  function pressLayer(v) {
    for (const b of $('opt-layer').querySelectorAll('button')) b.setAttribute('aria-pressed', String(Math.abs(Number(b.dataset.v) - Number(v)) < 1e-6));
  }
  function prov(key, def, value, preset, source) {
    const node = $(`prov-${key}`);
    if (!node) return;
    if (!isFull()) { node.textContent = ''; node.hidden = true; return; }
    const p = P.provenance(def, value, preset, source);
    node.hidden = false;
    node.textContent = p.text;
    node.classList.toggle('is-changed', p.changed);
  }
  function renderProcess() {
    if (!isFull()) return;
    const v = state.values;
    const set = state.processSet;
    if (v.layer_height) pressLayer(v.layer_height);
    $('opt-first').value = v.initial_layer_print_height || $('opt-first').value;
    const infill = parseFloat(v.sparse_infill_density || '15') || 0;
    $('opt-infill').value = String(infill);
    $('infill-text').textContent = `${P.normal(P.setting('sparse_infill_density'), infill)}`;
    $('opt-walls').textContent = v.wall_loops || '2';
    $('opt-support').checked = v.enable_support === '1';
    for (const key of P.ON_CARD) prov(key, P.setting(key), v[key], set[key]);
    const changed = Object.keys(P.overrides(v, set)).length;
    $('all-settings-label').textContent = changed ? `All process settings, ${changed} changed` : 'All process settings';
  }
  function change(key, value) {
    const def = P.setting(key);
    const v = P.clampValue(def, value);
    if (v === null) return;
    state.values[key] = def && def.kind === 'switch' ? P.normal(def, value) : v;
    renderProcess();
  }
  $('opt-layer').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b && isFull()) { pressLayer(b.dataset.v); change('layer_height', b.dataset.v); }
  });
  $('opt-first').addEventListener('change', (e) => { if (isFull()) change('initial_layer_print_height', e.target.value); });
  $('opt-infill').addEventListener('input', (e) => { $('infill-text').textContent = `${e.target.value}%`; });
  $('opt-infill').addEventListener('change', (e) => change('sparse_infill_density', e.target.value));
  $('walls-less').addEventListener('click', () => change('wall_loops', Number(state.values.wall_loops || 2) - 1));
  $('walls-more').addEventListener('click', () => change('wall_loops', Number(state.values.wall_loops || 2) + 1));
  $('opt-support').addEventListener('change', (e) => change('enable_support', e.target.checked ? '1' : '0'));

  // ---------- Temperatures: they belong to the Ink in the picked slot ----------
  const NOZZLE = { key: 'nozzle_temperature', kind: 'int', unit: '°C', min: 0, max: 350 };
  const BED = { key: 'bed_temperature', kind: 'int', unit: '°C', min: 0, max: 130 };
  function inkPreset(i) {
    const set = state.inkSets[i] || {};
    return { nozzle: P.first(set.nozzle_temperature), bed: P.first(set[P.plate(state.plate).temp]) };
  }
  function renderTemps() {
    if (!isFull()) { prov('nozzle_temperature'); prov('bed_temperature'); return; }
    const i = state.picked;
    const pre = inkPreset(i);
    const t = state.temps[i] || {};
    if (pre.nozzle !== undefined || t.nozzle) $('opt-ntemp').value = t.nozzle || pre.nozzle;
    if (pre.bed !== undefined || t.bed) $('opt-btemp').value = t.bed || pre.bed;
    prov('nozzle_temperature', NOZZLE, $('opt-ntemp').value, pre.nozzle, 'the Ink preset');
    prov('bed_temperature', BED, $('opt-btemp').value, pre.bed, `the Ink preset for this plate`);
  }
  $('opt-ntemp').addEventListener('change', (e) => { if (!isFull()) return; (state.temps[state.picked] ||= {}).nozzle = P.clampValue(NOZZLE, e.target.value); renderTemps(); });
  $('opt-btemp').addEventListener('change', (e) => { if (!isFull()) return; (state.temps[state.picked] ||= {}).bed = P.clampValue(BED, e.target.value); renderTemps(); });
  // One value for each Ink slot, as the slicing library keeps them, when any slot was changed.
  function tempOverrides() {
    const out = {};
    const pick = (field, presetOf) => {
      const changed = state.temps.some((t, i) => t && t[field] && P.normal(NOZZLE, t[field]) !== P.normal(NOZZLE, presetOf(i)));
      if (!changed) return null;
      return state.slots.map((_, i) => P.normal(NOZZLE, (state.temps[i] && state.temps[i][field]) || presetOf(i) || 0)).join(',');
    };
    const nozzle = pick('nozzle', (i) => inkPreset(i).nozzle);
    if (nozzle) { out.nozzle_temperature = nozzle; out.nozzle_temperature_initial_layer = nozzle; }
    const bed = pick('bed', (i) => inkPreset(i).bed);
    if (bed) { const key = P.plate(state.plate).temp; out[key] = bed; out[`${key}_initial_layer`] = bed; }
    return out;
  }

  // ---------- All process settings ----------
  $('btn-all-settings').addEventListener('click', () => {
    const btn = $('btn-all-settings');
    const items = [];
    let group = '';
    for (const def of P.SETTINGS) {
      if (def.group !== group) { if (group) items.push({ sep: true }); group = def.group; }
      const p = P.provenance(def, state.values[def.key], state.processSet[def.key]);
      items.push({ label: `${def.label}: ${P.display(def, state.values[def.key])}${p.changed ? ' (changed)' : ''}`, key: def.group, value: def.key });
    }
    const list = Kit.choiceList({ label: 'All process settings', items, onPick: (it) => { Kit.closePop(); editSetting(it.value); } });
    const rect = btn.getBoundingClientRect();
    btn.setAttribute('aria-expanded', 'true');
    Kit.showPop(list.el, { rect, width: Math.max(rect.width, 340), owner: btn, onClose: () => btn.setAttribute('aria-expanded', 'false') });
    list.search.focus();
  });
  async function editSetting(key) {
    const def = P.setting(key);
    const preset = state.processSet[key];
    let control;
    if (def.kind === 'choice') {
      control = el('select', { class: 'g-field', 'aria-label': def.label, 'data-autofocus': '' }, ...def.choices.map((c) => el('option', { value: c.value, text: c.label })));
      control.value = state.values[key] || P.normal(def, preset) || def.choices[0].value;
    } else if (def.kind === 'switch') {
      control = el('input', { type: 'checkbox', role: 'switch', 'aria-label': def.label, 'data-autofocus': '' });
      control.checked = state.values[key] === '1';
    } else {
      control = el('input', { class: 'g-field', type: 'number', min: def.min, max: def.max, step: def.step, 'aria-label': def.label, 'data-autofocus': '' });
      control.value = parseFloat(state.values[key] || preset || '0');
    }
    const p = P.provenance(def, state.values[key], preset);
    const row = def.kind === 'switch'
      ? el('label', { class: 'g-row' }, el('span', { text: def.label }), el('span', { class: 'g-switch' }, control, el('span')))
      : el('label', { class: 'g-row' }, el('span', { text: def.unit ? `${def.label} (${def.unit})` : def.label }), control);
    const body = [row, el('p', { class: `g-prov${p.changed ? ' is-changed' : ''}`, text: P.normal(def, preset) === '' ? 'The process preset does not set this.' : `Preset value ${P.display(def, preset)}.` })];
    if (def.kind === 'choice') Kit.dropdown(control);
    const answer = await Kit.dialog({ title: def.label, body, actions: [
      { label: 'Use the preset value', value: 'reset', icon: 'undo', disabled: P.normal(def, preset) === '' },
      { label: 'Cancel', value: null },
      { label: 'Set', value: 'set', kind: 'filled', cta: true },
    ] });
    if (answer === 'reset') { state.values[key] = P.normal(def, preset); renderProcess(); }
    else if (answer === 'set') change(key, def.kind === 'switch' ? (control.checked ? '1' : '0') : control.value);
  }

  // ---------- Objects ----------
  const finder = Kit.search({ label: 'Search objects', placeholder: 'Search objects', onChange: renderObjects });
  $('obj-search').append(finder.el);
  function renderObjects() {
    const rows = P.objectRows(state.objects, finder.matcher().test);
    const box = $('obj-list');
    box.textContent = '';
    for (const o of rows) {
      const on = state.selected === o.id;
      box.append(el('div', { class: `g-prep-obj${on ? ' is-on' : ''}${o.shown ? '' : ' is-hidden'}`, role: 'listitem' },
        el('button', { type: 'button', class: 'g-prep-objpick', 'aria-pressed': String(on), onclick: () => (ui.plate ? ui.plate.select(o.id) : null) },
          Kit.icon('cube', 20), el('span', { class: 'g-prep-objtext' }, el('b', { text: o.name, title: o.name }), el('small', { text: o.sub }))),
        el('button', { type: 'button', class: 'g-ibtn', 'aria-label': `${o.shown ? 'Hide' : 'Show'} ${o.name}`, 'aria-pressed': String(o.shown), onclick: () => toggleShown(o.id) },
          Kit.icon(o.shown ? 'eye' : 'x', 20))));
    }
    $('obj-none').hidden = rows.length > 0 || state.objects.length === 0;
    $('obj-count').textContent = P.countLine(state.objects.length);
  }
  function toggleShown(id) {
    if (ui.plate) ui.plate.toggleShown(id);
  }
  function renderSelected() {
    const slot = P.slots(state.slots)[0];
    const chip = $('sel-ink');
    chip.firstElementChild.style.background = slot.colour;
    chip.lastElementChild.textContent = slot.preset ? `Slot 1, ${slot.name}` : 'Ink slot 1';
    renderPlateLabel();
  }
  $('btn-obj-menu').addEventListener('click', (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const o = state.objects.find((x) => x.id === state.selected);
    Kit.menu(r.left, r.bottom + 4, [
      { label: 'Change Ink', run: () => { $('card-ink').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); const b = $('ink-slots').querySelector('button'); if (b) b.focus(); } },
      { label: o && o.shown === false ? 'Show in the 3D view' : 'Hide in the 3D view', run: () => o && toggleShown(o.id) },
      { label: 'Look at it from the top', run: () => ui.prepareView && ui.prepareView.topView() },
      { sep: true },
      { label: 'Centre on plate', key: 'Ctrl+Shift+C', disabled: !o, run: () => ui.plate && ui.plate.centre() },
      { label: 'Duplicate', key: 'Ctrl+D', disabled: !o, run: () => ui.plate && ui.plate.duplicate() },
      { label: 'Delete', key: 'Delete', disabled: !o, run: () => ui.plate && ui.plate.remove() },
      ...(ui.plate ? ui.plate.others().map((p) => ({ label: `Move to plate ${p.number}`, disabled: !o, run: () => ui.plate.moveTo(p.id) })) : []),
      { label: 'Move to a new plate', disabled: !o || !ui.plate, run: () => ui.plate && ui.plate.moveTo('new') },
      { label: 'Split to parts', disabled: true },
      { label: 'Add modifier', disabled: true },
      { label: 'Export as STL', disabled: true },
    ], { label: 'Object actions' });
  });

  // ---------- Slice card ----------
  // A slice somewhere else shows its own three steps: sending, slicing there, downloading.
  const sliceSteps = () => (state.remote ? window.BsgDest.REMOTE_STEPS : P.STEPS);
  function renderSteps(active, done = false) {
    const box = $('slice-steps');
    box.textContent = '';
    box.classList.toggle('is-remote', Boolean(state.remote));
    sliceSteps().forEach((s, i) => {
      const state2 = done || i < active ? 'is-done' : i === active ? 'is-now' : '';
      box.append(el('li', { class: state2 }, el('span', { class: 'g-prep-tick' }, Kit.icon(state2 === 'is-done' ? 'check' : 'layers', 16)), el('span', { text: s.label })));
    });
  }
  function sliceStart(where) {
    state.slicing = true;
    state.remote = where && where.kind !== 'local' ? where : null;
    $('slice-card').hidden = false;
    $('slice-card').classList.remove('is-done', 'is-failed');
    $('slice-card').classList.toggle('is-remote', Boolean(state.remote));
    $('slice-title').textContent = state.remote ? `Slicing plate ${plateNo()} on ${state.remote.label}` : `Slicing plate ${plateNo()}`;
    $('slice-sub').textContent = sliceSteps()[0].label;
    $('slice-cancel-row').hidden = !state.remote;
    $('btn-slice-cancel').disabled = false;
    $('slice-bar').style.width = '4%';
    $('slice-result').hidden = true;
    $('slice-actions').hidden = true;
    renderSteps(0);
  }
  api.slicer.onProgress((m) => {
    if (!state.slicing) return;
    const i = state.remote ? window.BsgDest.remoteStepIndex(m.phase) : P.stepIndex(m.text, m.percent);
    $('slice-bar').style.width = `${Math.max(4, Math.min(100, m.percent || 0))}%`;
    $('slice-sub').textContent = m.text || sliceSteps()[i].label;
    renderSteps(i);
  });
  function sliceDone(data, info = {}) {
    state.slicing = false;
    const r = P.result(View.summary(data), data && data.layers ? data.layers.length : 0);
    state.lastResult = r;
    $('slice-card').classList.add('is-done');
    $('slice-title').textContent = `Plate ${plateNo()} is sliced`;
    $('slice-sub').textContent = info.mode === 'full' ? 'Sliced with the full slicing engine.' : 'Sliced with the walls-only engine: walls only, no infill or supports.';
    if (info.where && info.where.kind !== 'local') {
      $('slice-title').textContent = `Plate ${plateNo()} was sliced on ${info.where.label}`;
      $('slice-sub').textContent = `Sliced there with the full engine and fetched back${info.seconds ? ` in ${info.seconds} s` : ''}. The file's checksum matched.`;
    } else if (info.fellBackFrom) {
      state.remote = null;
      $('slice-sub').textContent = window.BsgDest.fellBackLine(info.fellBackFrom);
    }
    $('slice-cancel-row').hidden = true;
    $('slice-bar').style.width = '100%';
    renderSteps(sliceSteps().length, true);
    if (r) {
      $('res-time').textContent = r.time;
      $('res-grams').textContent = r.grams;
      $('res-metres').textContent = r.metres;
      $('res-layers').textContent = r.layers;
      $('slice-result').hidden = false;
    }
    $('slice-actions').hidden = false;
    $('btn-prep-print').disabled = false;
    $('btn-res-preview').focus();
    renderPlateLine();
  }
  function sliceFailed() {
    state.slicing = false;
    state.remote = null;
    $('slice-cancel-row').hidden = true;
    $('slice-card').hidden = true;
  }
  $('btn-res-preview').addEventListener('click', () => { $('slice-card').hidden = true; ui.showWorkspace('preview'); });
  $('btn-res-back').addEventListener('click', () => { $('slice-card').hidden = true; $('btn-slice').focus(); });
  const printPlate = () => { $('slice-card').hidden = true; $('btn-print-plate').click(); };
  $('btn-res-print').addEventListener('click', printPlate);
  $('btn-prep-print').addEventListener('click', printPlate);

  function renderPlateLine() {
    const n = state.objects.length;
    $('plate-line').textContent = n ? `Plate ${plateNo()}, ${P.countLine(n)}` : `Plate ${plateNo()}, nothing on it yet`;
    $('plate-sub').textContent = state.lastResult ? `Sliced: ${state.lastResult.time}, ${state.lastResult.grams}` : state.plateNote || (n ? 'Ready to slice' : 'Open a model to start');
  }

  // ---------- What app.js asks ----------
  ui.preparePanel = {
    mode: () => state.mode,
    // The options for one slice: the walls-only engine's own, plus the full engine's presets and changes.
    sliceOptions(base) {
      const opts = P.wallsOnlyOptions(base);
      if (!isFull()) return opts;
      opts.presets = { vendor: state.vendor, printer: state.printer, process: state.process, inks: state.slots.filter(Boolean) };
      opts.overrides = { ...P.overrides(state.values, state.processSet), curr_bed_type: state.plate, ...tempOverrides() };
      // The kept melody picks; stages without a pick keep their usual tune.
      if (ui.melodies) { const m = ui.melodies.serialized(); if (m) opts.overrides.phase_melodies = m; }
      return opts;
    },
    // The objects on the plate, from plate.js: [{ id, name, size, shown }], and the picked one.
    // changed: the plate is not what was last sliced, so that slice can no longer be printed.
    setObjects(list, selected, { changed = true, note = '' } = {}) {
      state.objects = list.map((o) => ({ ...o }));
      state.selected = selected;
      state.plateNote = note;
      if (changed) { state.lastResult = null; $('btn-prep-print').disabled = true; }
      renderObjects();
      renderSelected();
      renderPlateLine();
    },
    sliceStart, sliceDone, sliceFailed,
    // The Ink slots set up now, for colour painting: [{ slot, name, short, colour }].
    inks: () => P.slots(state.slots),
    state: () => ({ mode: state.mode, error: state.error || '', printer: state.printer, process: state.process, slots: [...state.slots], plate: state.plate, values: { ...state.values } }),
  };

  // ---------- Start ----------
  setMode('walls-only');
  renderSlots();
  renderObjects();
  renderPlateLine();
  ui.ready.then(async () => {
    renderPlateLabel();
    let s = null;
    try { s = await api.slicer.state(); } catch { s = null; }
    if (!s || !s.available) { setMode('walls-only'); return; }
    setMode('full', s);
    renderLayerChoices();
    if (!(await loadPrinters())) return;
    const sel = s.selection || {};
    const start = state.printers.some((p) => p.name === sel.printer) ? sel.printer : s.defaultPrinter;
    await choosePrinter(start, { keep: sel.printer === start ? sel : {} });
    document.dispatchEvent(new CustomEvent('bsg:presets'));
  }).catch((err) => {
    // Something in the presets went wrong: keep the walls-only fields working and say so.
    state.error = String(err && err.message || err);
    setMode('walls-only');
    Kit.toast('The printer presets could not be read, so Prepare uses the walls-only engine.', { error: true });
  });
})();
