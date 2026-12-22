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
    mode: 'walls-only', vendor: 'BBL', plateProtocol: 0, startupModes: ['normal'],
    printers: [], processes: [], inks: [],
    printer: '', process: '', choice: '', slots: [''], colours: [], trays: [], origins: [], inkIds: {}, picked: 0, plate: 'Textured PEI Plate',
    printerSet: {}, processSet: {}, baseSet: null, mine: { presets: [], selected: {} }, inkSets: [], values: {}, temps: [],
    objects: [], selected: null, slicing: false, lastResult: null, bed: null,
    // A Bambu Studio project's own changed settings, sent with each slice until a preset changes.
    project: null,
  };

  // Keep the editor attached to the owner until asynchronous preset reads have settled.
  let writes = 0;
  async function editing(action) {
    writes++;
    ui.sessions?.changed();
    try { return await action(); } finally { writes--; }
  }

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

  // ---------- Process presets of your own (Save as on the Process settings page) ----------
  // In the lists they are "mine:<name>"; the engine still gets their base preset and the changed values.
  const MINE = 'mine:';
  const minePresets = () => state.mine.presets.filter((u) => u.printer === state.printer);
  const findMine = (choice) => String(choice || '').startsWith(MINE) ? minePresets().find((u) => u.name === choice.slice(MINE.length)) : null;
  function processChoices() {
    return [...P.processOptions(state.processes), ...minePresets().map((u) => ({ value: MINE + u.name, label: `${u.name} (yours)` }))];
  }
  async function loadMine() {
    try { const r = api.presets && api.presets.mine ? await api.presets.mine() : null; if (r && r.ok) state.mine = { presets: r.presets, selected: r.selected || {} }; } catch { /* none of your own then */ }
  }
  // The settings a list entry stands for: a printer preset, or your own on top of its base.
  async function choiceSettings(choice) {
    const u = findMine(choice);
    return { ...(await presetSettings('process', u ? u.base : choice)), ...u?.values,
      startupMode: P.startupMode(u?.startupMode, state.startupModes) };
  }
  const listeners = [];   // told after every change to the process or the Ink heat

  // The selected process owns its preparation mode. Changes stay in memory until Save as.
  const startupSelect = el('select', { id: 'opt-startup-mode', 'aria-label': P.STARTUP.label, 'aria-describedby': 'startup-help' });
  const startupHelp = el('p', { id: 'startup-help', class: 'g-cap', 'aria-live': 'polite' });
  const startupCaution = el('p', { class: 'g-cap', text: 'Use Normal with Lubricate mode or custom start G-code.' });
  const startupRow = el('div', { class: 'g-preparation' },
    el('label', { for: startupSelect.id, text: P.STARTUP.label }), startupSelect, startupHelp, startupCaution);
  $('opt-process').closest('label').after(startupRow);
  Kit.dropdown(startupSelect);
  startupSelect.addEventListener('change', () => change(P.STARTUP.key, startupSelect.value));
  function checkStartupSupport() {
    const edits = ui.machineGcode?.overrides(state.printer) || {};
    state.customStart = Object.hasOwn(edits, 'machine_start_gcode');
    state.startupModes = P.startupModes(state.plateProtocol, state.customStart ? [] : state.offeredModes);
  }
  document.addEventListener('bsg:machinegcode', () => {
    const before = currentStartup();
    checkStartupSupport();
    if (currentStartup() !== before) {
      state.values.startupMode = 'normal';
      invalidateStartup();
      Kit.toast('Custom start G-code needs Normal preparation. Slice again before sending.', { tone: 'warn' });
    }
    renderProcess();
  });
  function currentStartup() {
    return isFull() ? P.startupMode(state.values.startupMode, state.startupModes) : 'normal';
  }
  function renderStartup() {
    const mode = currentStartup();
    const modes = isFull() ? state.startupModes : ['normal'];
    if (startupSelect.dataset.modes !== modes.join(',')) {
      startupSelect.dataset.modes = modes.join(',');
      startupSelect.replaceChildren(...P.STARTUP.choices.map(({ label, value }) =>
        el('option', { value, text: label, disabled: !modes.includes(value) })));
    }
    startupSelect.value = mode;
    startupCaution.hidden = mode === 'normal';
    startupSelect.disabled = state.slicing || modes.length === 1;
    startupHelp.textContent = state.customStart ? 'Custom start G-code needs Normal preparation. Slice again before sending.' : P.startupHelp(mode, modes);
  }
  function invalidateStartup() {
    state.lastResult = null;
    $('btn-prep-print').disabled = true;
    $('btn-res-print').disabled = true;
    if (!state.slicing) $('slice-card').hidden = true;
    ui.invalidateSlice?.();
    renderPlateLine();
  }

  // ---------- Plate type ----------
  fill($('opt-plate'), P.PLATES.map((p) => ({ value: p.value, label: p.label })), state.plate);
  $('opt-plate').addEventListener('change', (e) => { state.plate = e.target.value; renderPlateLabel(); renderTemps(); });
  function renderPlateLabel() {
    const size = Number($('opt-bed').value);
    const bed = state.bed || { x: size, y: [330, 350].includes(size) ? 320 : size };
    $('plate-type-label').textContent = P.plateLabel(state.plate, bed);
    const sel = state.selected;
    $('sel-plate').textContent = sel ? `Plate ${plateNo()}, ${P.plate(state.plate).label}` : `Plate ${plateNo()}`;
    $('sel-plate').title = $('sel-plate').textContent;
  }
  $('opt-bed').addEventListener('change', () => { if (!isFull()) state.bed = null; renderPlateLabel(); });

  // ---------- Engine mode ----------
  function setMode(mode, info = {}) {
    state.mode = mode;
    state.plateProtocol = info.plateProtocol || 0;
    renderStartup();
    ws.classList.toggle('is-full', isFull());
    ws.classList.toggle('is-walls', !isFull());
    const chip = $('engine-chip');
    chip.lastElementChild.textContent = isFull() ? 'Full slicing engine' : 'Walls-only engine';
    chip.firstElementChild.classList.toggle('is-on', isFull());
    chip.title = isFull() ? `Slices with ${info.engine || 'the source app\'s slicing library'}` : 'Install the full slicing engine for infill, supports and the printer presets';
    $('opt-bed').disabled = isFull();
    $('opt-nozzle').disabled = isFull();
    $('ink-note').textContent = isFull() ? 'Pick a slot to see or change its Ink. An object prints with the Ink on its chip; the buttons above move objects onto the picked slot.' : 'The walls-only engine prints with one Ink.';
  }

  // ---------- Printer, process and Ink presets ----------
  async function loadPrinters() {
    const r = await api.slicer.profiles({ vendor: state.vendor });
    if (!r || !r.ok) { setMode('walls-only'); return false; }
    state.printers = r.printers || [];
    fill($('opt-printer'), P.printerOptions(state.printers), state.printer);
    showPrinter();
    return true;
  }
  // The printer and nozzle pickers both drive the one preset list underneath.
  const groups = () => P.machineGroups(state.printers);
  function showPrinter() {
    if (state.printer) $('opt-printer').value = state.printer;
    const all = groups();
    const { model, nozzle } = P.splitPreset(state.printer);
    fill($('opt-machine'), all.map((g) => ({ value: g.model, label: g.model })), model, 'No printer presets');
    const g = all.find((x) => x.model === $('opt-machine').value);
    fill($('opt-machine-nozzle'), (g ? g.nozzles : []).map((n) => ({ value: String(n.nozzle), label: `${n.nozzle} mm nozzle` })),
      String(nozzle), 'No nozzles');
  }
  function pickMachine() {
    const name = P.presetFor(groups(), $('opt-machine').value, Number($('opt-machine-nozzle').value) || P.splitPreset(state.printer).nozzle);
    if (name && name !== state.printer) editing(() => choosePrinter(name));
    else showPrinter();
  }
  $('opt-machine').addEventListener('change', pickMachine);
  $('opt-machine-nozzle').addEventListener('change', pickMachine);

  // Prepare follows the connected printer: its model, and its nozzle once the printer reports it.
  // A different connected printer or nozzle switches again; a manual pick stays until then.
  let followKey = '';
  let following = false;
  async function followConnected() {
    if (!isFull() || !state.printers.length || state.slicing || writes > 0 || following) return;
    const live = ui.device?.connectedPrinters?.() || [];
    const p = live[0];
    const note = $('printer-follow');
    if (!p) { followKey = ''; note.hidden = true; return; }
    const name = P.presetForPrinter(groups(), p, state.printer, window.BsgPrinterModels);
    const key = `${p.id}|${name}`;
    if (!name || key === followKey) return;
    followKey = key;
    note.hidden = false;
    note.textContent = `Following ${p.name || p.serial}, the connected printer.`;
    if (name === state.printer) return;
    following = true;
    try { await editing(() => choosePrinter(name)); }
    catch { followKey = ''; }
    finally { following = false; }
  }
  document.addEventListener('bsg:printers', () => { followConnected().catch(() => {}); });
  // The nozzle sizes this project slices for, side by side with the hotends the connected printer
  // reports, and when they disagree, two plain choices: follow the printer, or keep the size.
  const nozzleKept = new Set();
  function renderNozzles() {
    const box = $('nozzle-check');
    if (!box) return;
    const p = (ui.device?.connectedPrinters?.() || [])[0] || null;
    const plate = ui.plate;
    const two = !!plate?.canGroup?.();
    const inks = state.slots.map((_, i) => ({ slot: i + 1, nozzle: two ? plate.inkNozzle(i + 1) : 0 }));
    const r = isFull() ? P.nozzleSides({ set: state.printerSet, printer: p, inks, Models: window.BsgPrinterModels }) : null;
    box.replaceChildren();
    box.hidden = !r;
    if (!r) return;
    const colourOf = (slot) => P.slots(state.slots, state.colours)[slot - 1]?.colour || '#888';
    const badge = (slot) => el('span', { class: 'g-ink is-sm' + (darkInk(colourOf(slot)) ? ' is-dark' : ''), style: { '--c': colourOf(slot) }, title: `Ink ${slot}`, text: String(slot) });
    const known = r.sides.some((s) => s.ok !== null);
    const bad = r.sides.some((s) => s.ok === false);
    const chip = !p ? el('span', { class: 'g-chip', text: 'No printer connected' })
      : !known ? el('span', { class: 'g-chip', text: 'Printer has not said yet' })
        : bad ? el('span', { class: 'g-chip is-warn' }, Kit.icon('warn', 14), 'Does not match the printer')
          : el('span', { class: 'g-chip is-ok' }, Kit.icon('check', 14), 'Matches the printer');
    box.append(el('div', { class: 'g-nz-head' }, el('span', { class: 'g-cap', text: r.sides.length > 1 ? 'Nozzles' : 'Nozzle' }), chip));
    const tiles = r.sides.map((s) => el('div', { class: 'g-nz-side' + (s.ok === true ? ' is-ok' : s.ok === false ? ' is-bad' : ''), 'data-side': s.side.toLowerCase() },
      ...(r.sides.length > 1 ? [el('b', { class: 'g-nz-name', text: `${s.side} nozzle` })] : []),
      el('span', { class: 'g-nz-line' }, el('small', { text: 'Project' }), el('strong', { text: `${s.want} mm` })),
      el('span', { class: 'g-nz-line' }, el('small', { text: 'Printer' }), el('strong', { text: s.have || (p ? 'Not reported' : 'Connect a printer to compare') })),
      ...(s.rack ? [el('span', { class: 'g-nz-rack' }, Kit.icon('refresh', 14), `Swaps to the rack's ${s.rack}`)] : []),
      ...(r.sides.length > 1 ? [el('span', { class: 'g-nz-inks' }, ...(s.inks.length ? s.inks.map(badge) : [el('small', { text: 'No Ink set to this side' })]))] : [])));
    box.append(el('div', { class: 'g-nz-sides' }, ...tiles));
    if (r.either.length) box.append(el('p', { class: 'g-nz-either' }, el('small', { text: 'Either side, the slicer picks:' }), ...r.either.map(badge)));
    if (!r.disagree) return;
    const { model } = P.splitPreset(state.printer);
    const follow = P.presetFor(groups(), model, r.disagree.have);
    const followOk = follow && P.splitPreset(follow).nozzle === r.disagree.have;
    const key = `${p.id || p.serial}|${state.printer}`;
    const use = el('button', { type: 'button', class: followOk ? 'g-btn is-filled' : 'g-btn is-tonal', id: 'nz-follow', ...(followOk ? { 'data-g': 'cta' } : {}), disabled: !followOk,
      title: followOk ? `Switch the project to the ${follow} preset` : `No ${model} preset for a ${r.disagree.have} mm nozzle`,
      onclick: () => { nozzleKept.delete(key); editing(() => choosePrinter(follow)); } }, Kit.icon(followOk ? 'check' : 'info', 18),
      followOk ? `Use the printer's ${r.disagree.have} mm` : `No ${r.disagree.have} mm preset to switch to`);
    if (nozzleKept.has(key)) {
      box.append(el('div', { class: 'g-nz-kept' }, Kit.icon('info', 16),
        el('span', { text: `Keeping ${r.disagree.want} mm. Swap the hotend to ${r.disagree.want} mm before you print.` }), ...(followOk ? [use] : [])));
      use.className = 'g-btn is-text is-small';
      delete use.dataset.g;
      return;
    }
    box.append(el('div', { class: 'g-nz-disagree', role: 'alert' },
      el('span', { class: 'g-nz-warn' }, Kit.icon('warn', 20)),
      el('div', { class: 'g-nz-says' },
        el('b', { text: 'The project and the printer disagree' }),
        el('span', { text: `This project slices for a ${r.disagree.want} mm nozzle. ${p.name || 'The printer'} has ${r.disagree.have} mm on now.` })),
      el('div', { class: 'g-nz-choices' }, use,
        el('button', { type: 'button', class: 'g-btn is-tonal', id: 'nz-keep', title: 'Slice for this size anyway. Print warns again before it sends.',
          onclick: () => { nozzleKept.add(key); renderNozzles(); } }, Kit.icon('wrench', 18), `Keep ${r.disagree.want} mm, swap the hotend later`))));
  }
  document.addEventListener('bsg:printers', () => renderNozzles());
  // Bambu's own code for each Ink preset of this printer, which the Ink Dispenser reports per spool.
  async function inkIdsFor(inks) {
    if (!api.presets?.inkIds || !inks.length) return {};
    try { const r = await api.presets.inkIds({ vendor: state.vendor, names: inks.map((f) => f.name) }); return r && r.ok ? r.ids || {} : {}; } catch { return {}; }
  }
  // The trays the kept Inks were synced from, when the same printer and Inks come back.
  function keptTrays(printer, slots) {
    try {
      const k = JSON.parse(localStorage.getItem('bsg.inkTrays') || 'null');
      if (k && k.printer === printer && JSON.stringify(k.inks) === JSON.stringify(slots) && Array.isArray(k.trays))
        return k.trays.slice(0, slots.length).map((t) => (typeof t === 'string' ? t.slice(0, 6) : ''));
    } catch { /* nothing kept */ }
    return [];
  }
  async function choosePrinter(name, { keep = {}, persist = true } = {}) {
    const r = await api.slicer.profiles({ vendor: state.vendor, printer: name });
    if (!r || !r.ok) { Kit.toast(r && r.error ? r.error : 'The printer presets could not be read.', { error: true }); return; }
    const previousMode = currentStartup();
    state.printer = r.printer || name;
    document.dispatchEvent(new CustomEvent('bsg:sliceprinter', { detail: { printer: state.printer } }));
    state.offeredModes = r.startup_modes;
    checkStartupSupport();
    if (currentStartup() !== previousMode) invalidateStartup();
    state.processes = r.processes || [];
    state.inks = r.filaments || [];
    state.inkIds = await inkIdsFor(state.inks);
    showPrinter();
    const own = state.mine.selected[state.printer];
    const ownOk = own && minePresets().some((u) => u.name === own);
    fill($('opt-process'), processChoices(), ownOk ? MINE + own : keep.process || r.default_process, 'No process presets for this printer');
    const inkOpts = state.inks.map((f) => ({ value: f.name, label: f.name }));
    const wanted = (keep.inks && keep.inks.length ? keep.inks : [r.default_filament]).filter((n) => state.inks.some((f) => f.name === n));
    state.slots = wanted.length ? wanted : [inkOpts.length ? inkOpts[0].value : ''];
    state.trays = keptTrays(state.printer, state.slots);
    state.origins = state.slots.map((_, i) => (state.trays[i] ? 'tray' : wanted.length && keep.inks && keep.inks.length ? 'saved' : 'preset'));
    state.picked = Math.min(state.picked, state.slots.length - 1);
    fill($('opt-ink'), inkOpts, state.slots[state.picked], 'No Ink presets for this printer');
    renderLayerChoices();
    state.printerSet = await presetSettings('printer', state.printer);
    applyPrinterSet();
    renderNozzles();
    await chooseProcess($('opt-process').value, { save: false });
    await loadInkSets();
    if (persist) save();
  }
  function applyPrinterSet() {
    const bed = P.bedSize(state.printerSet.printable_area);
    state.bed = bed;
    if (bed) {
      const big = Math.round(Math.max(bed.x, bed.y));
      const select = $('opt-bed');
      Object.assign(select.dataset, P.bedData(state.printerSet));
      ensureOption(select, big, `${Math.round(bed.x)} x ${Math.round(bed.y)} mm (printer preset)`);
      select.dispatchEvent(new Event('change', { bubbles: true }));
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
    state.project = null;
    const u = findMine(name);
    state.choice = name;
    state.process = u ? u.base : name;
    const owner = state.slots;
    const base = await presetSettings('process', state.process);
    if (owner !== state.slots || state.choice !== name) return;
    state.baseSet = base;
    if (!state.baseSet.layer_height) {
      const p = state.processes.find((x) => x.name === state.process);
      if (p) state.baseSet.layer_height = String(p.layer_height);
    }
    const previousMode = currentStartup();
    const startupMode = P.startupMode(u?.startupMode, state.startupModes);
    if (u?.startupMode && startupMode !== u.startupMode) {
      Kit.toast('This preset needs a different engine or printer. Preparation has returned to Normal.', { tone: 'warn' });
    }
    state.processSet = { ...state.baseSet, ...u?.values, startupMode };
    if (api.presets && api.presets.selectMine && state.printer && (u || state.mine.selected[state.printer])) {
      if (u) state.mine.selected[state.printer] = u.name; else delete state.mine.selected[state.printer];
      api.presets.selectMine({ printer: state.printer, name: u ? u.name : null }).catch(() => {});
    }
    state.values = { startupMode };
    if (previousMode !== startupMode) invalidateStartup();
    for (const def of P.SETTINGS) {
      const v = P.normal(def, state.processSet[def.key]);
      if (v !== '') state.values[def.key] = v;
    }
    renderProcess();
    if (keep) save();
  }
  async function loadInkSets() {
    state.project = null;
    state.inkSets = await Promise.all(state.slots.map((name) => presetSettings('ink', name)));
    state.temps = state.slots.map(() => ({}));
    renderSlots();
    renderTemps();
  }
  // Resolve names before mutating the editor. An imported project never changes the
  // user's default printer, loads user G-code or activates a quick startup mode.
  async function stageLayout(layout) {
    const { printer, process, inks = [] } = layout.presets || {};
    if (!isFull() || !printer) {
      const bed = ui.plate.bed();
      if (bed.width !== layout.bed.width || bed.depth !== layout.bed.depth)
        throw new Error('Choose a printer with the saved plate dimensions before opening this layout.');
      return () => {
        state.values.startupMode = 'normal';
        renderStartup();
      };
    }
    const unavailable = () => new Error('A saved preset is unavailable or incompatible. Check the printer, process and Ink profiles.');
    if (!state.printers.some(p => p.name === printer)) throw unavailable();
    const profiles = await api.slicer.profiles({ vendor: state.vendor, printer });
    if (!profiles?.ok || profiles.printer !== printer ||
        !profiles.processes?.some(p => p.name === process) || !inks.length ||
        inks.some(name => !profiles.filaments?.some(f => f.name === name))) throw unavailable();
    const [printerSet, baseSet, inkSets] = await Promise.all([
      presetSettings('printer', printer), presetSettings('process', process),
      Promise.all(inks.map(name => presetSettings('ink', name))),
    ]);
    const bed = P.bedSize(printerSet.printable_area);
    if (!bed || bed.x !== layout.bed.width || bed.y !== layout.bed.depth ||
        !baseSet.layer_height || inkSets.some(settings => !Object.keys(settings).length)) throw unavailable();
    const values = { startupMode: 'normal' };
    for (const def of P.SETTINGS) {
      const value = P.normal(def, baseSet[def.key]);
      if (value !== '') values[def.key] = value;
    }
    return () => {
      Object.assign(state, { printer, process, choice: process, slots: [...inks], origins: inks.map(() => 'project'), picked: 0, colours: [],
        printerSet, baseSet, processSet: { ...baseSet, startupMode: 'normal' }, values, inkSets, temps: inks.map(() => ({})),
        processes: profiles.processes, inks: profiles.filaments, offeredModes: profiles.startup_modes, lastResult: null });
      showPrinter();
      fill($('opt-process'), processChoices(), process);
      fill($('opt-ink'), state.inks.map(({ name }) => ({ value: name, label: name })), inks[0]);
      checkStartupSupport();
      applyPrinterSet();
      renderLayerChoices();
      renderSlots();
      renderTemps();
      renderProcess();
    };
  }
  // A Bambu Studio project opens on the presets it names, with the settings it changed from them,
  // the way Bambu Studio opens the same file: system presets as they ship now, an older Ink name
  // renamed for the printer as Bambu Studio renames it, and only the listed changes on top.
  // A preset that is not here keeps the one chosen in Prepare and says so.
  async function stageProject(presets) {
    if (!isFull() || !presets || !presets.printer) return null;
    if (!state.printers.some((p) => p.name === presets.printer)) {
      return () => { state.project = null; Kit.toast(`This project was made for ${presets.printer}, which has no preset here, so Prepare keeps ${state.printer}.`, { tone: 'warn' }); };
    }
    const profiles = await api.slicer.profiles({ vendor: state.vendor, printer: presets.printer });
    if (!profiles?.ok || profiles.printer !== presets.printer) return null;
    const notes = [];
    const renames = profiles.ink_renames && typeof profiles.ink_renames === 'object' ? profiles.ink_renames : {};
    const has = (name) => profiles.filaments?.some((f) => f.name === name);
    let process = presets.process;
    if (!profiles.processes?.some((p) => p.name === process)) {
      notes.push(`its process ${process || 'preset'} is not here, so ${profiles.default_process} is used`);
      process = profiles.default_process;
    }
    let inks = (presets.inks.length ? presets.inks : [profiles.default_filament]).map((name) => (typeof renames[name] === 'string' ? renames[name] : name));
    const missing = inks.filter((name) => !has(name));
    if (missing.length) {
      notes.push(`${missing.length === 1 ? 'one Ink preset is' : `${missing.length} Ink presets are`} not here, so ${profiles.default_filament} is used`);
      inks = inks.map((name) => (has(name) ? name : profiles.default_filament));
    }
    if (!process || !inks.length || inks.some((name) => !has(name))) return null;
    const [printerSet, baseSet, inkSets] = await Promise.all([
      presetSettings('printer', presets.printer), presetSettings('process', process),
      Promise.all(inks.map((name) => presetSettings('ink', name))),
    ]);
    if (!baseSet.layer_height) {
      const p = profiles.processes.find((x) => x.name === process);
      if (p) baseSet.layer_height = String(p.layer_height);
    }
    // Changed process settings this panel shows go to its values, so they read as changed here.
    const changed = { ...(presets.changed || {}) };
    const values = { startupMode: 'normal' };
    for (const def of P.SETTINGS) {
      const own = typeof changed[def.key] === 'string' ? P.normal(def, changed[def.key]) : '';
      const value = own !== '' ? own : P.normal(def, baseSet[def.key]);
      if (own !== '') delete changed[def.key];
      if (value !== '') values[def.key] = value;
    }
    const plate = P.PLATES.some((p) => p.value === presets.plate) ? presets.plate : null;
    return () => {
      Object.assign(state, { printer: presets.printer, process, choice: process, slots: [...inks], origins: inks.map(() => 'project'), picked: 0, colours: [],
        printerSet, baseSet, processSet: { ...baseSet, startupMode: 'normal' }, values, inkSets, temps: inks.map(() => ({})),
        processes: profiles.processes, inks: profiles.filaments, offeredModes: profiles.startup_modes, lastResult: null,
        project: Object.keys(changed).length ? { settings: changed } : null });
      showPrinter();
      fill($('opt-process'), processChoices(), process);
      fill($('opt-ink'), state.inks.map(({ name }) => ({ value: name, label: name })), inks[0]);
      checkStartupSupport();
      applyPrinterSet();
      if (plate) { state.plate = plate; $('opt-plate').value = plate; renderPlateLabel(); }
      renderLayerChoices();
      renderSlots();
      renderTemps();
      renderProcess();
      if (notes.length) Kit.toast(`Opened with this project's presets, but ${notes.join(', and ')}.`, { tone: 'warn' });
    };
  }
  function save() {
    if (!isFull()) return;
    api.slicer.select({ vendor: state.vendor, printer: state.printer, process: state.process, inks: P.sliceInks(state.slots) }).catch(() => {});
    try { localStorage.setItem('bsg.inkTrays', JSON.stringify({ printer: state.printer, inks: state.slots, trays: state.trays })); } catch { /* storage full or off */ }
  }
  $('opt-printer').addEventListener('change', (e) => { if (e.target.value && e.target.value !== state.printer) editing(() => choosePrinter(e.target.value)); });
  $('opt-process').addEventListener('change', (e) => editing(() => chooseProcess(e.target.value)));
  $('opt-ink').addEventListener('change', (e) => editing(async () => {
    state.slots[state.picked] = e.target.value;
    // An Ink picked by hand no longer stands for the tray it was synced from.
    state.trays[state.picked] = '';
    (state.origins ||= [])[state.picked] = 'you';
    state.inkSets[state.picked] = await presetSettings('ink', e.target.value);
    state.temps[state.picked] = {};
    renderSlots();
    renderTemps();
    renderSelected();
    save();
  }));

  // ---------- Ink slots ----------
  // A dark Ink colour takes a white number on its badge.
  function darkInk(hex) {
    const m = /^#?([0-9a-f]{6})/i.exec(String(hex || ''));
    if (!m) return false;
    const n = parseInt(m[1], 16);
    return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) < 140;
  }
  function renderSlots() {
    if (ui.plate && ui.plate.inksChanged) ui.plate.inksChanged();
    const box = $('ink-slots');
    box.textContent = '';
    const list = P.slots(state.slots, state.colours);
    list.forEach((s, i) => {
      // One badge per Ink, the same everywhere: its number on its colour, its type, and where it came from.
      const type = P.inkType(state.inkSets[i], s.preset);
      const origin = P.inkOrigin((state.origins || [])[i], state.trays[i]);
      const b = el('button', { type: 'button', class: 'g-prep-slot', 'aria-pressed': String(i === state.picked), title: `${s.preset || s.name}. ${origin}. Double-click to pick its colour. Right-click to remove or merge it.`,
        onclick: () => { state.picked = i; if (isFull()) $('opt-ink').value = state.slots[i]; renderSlots(); renderTemps(); },
        ondblclick: () => { if (ui.colour) ui.colour.open(i); },
        oncontextmenu: (e) => { e.preventDefault(); slotMenu(i, e.clientX, e.clientY); },
        onkeydown: (e) => { if (e.key === 'Delete' && isFull()) { e.preventDefault(); removeSlot(i + 1); } } },
      el('span', { class: 'g-ink is-sm' + (darkInk(s.colour) ? ' is-dark' : ''), style: { '--c': s.colour }, 'aria-hidden': 'true', text: String(s.slot) }),
      el('span', { class: 'g-prep-slotbody' },
        el('span', { class: 'g-prep-slotname' }, el('b', { class: 'g-prep-slotno', text: `Ink ${s.slot}` }), ` ${s.short}`),
        el('small', { class: 'g-prep-slotfrom', text: origin })),
      ...(type ? [el('span', { class: 'g-itype is-' + (P.typeKind(type) || 'other'), text: type })] : []),
      ...(state.trays[i] ? [el('small', { class: 'g-prep-slottray', title: `Synced from tray ${state.trays[i]} of the Ink Dispenser`, text: state.trays[i] })] : []),
      el('span', { class: 'g-prep-slotuse', 'data-slot': String(s.slot), 'aria-hidden': 'true' }));
      // Bambu Studio's per-row filament menu: Edit, Delete and Merge with, behind a button on each slot.
      const more = el('button', { type: 'button', class: 'g-ibtn g-prep-slotmore', 'aria-haspopup': 'menu', 'aria-label': `Ink ${s.slot} actions`, title: 'Edit colour, remove this Ink or merge it into another',
        hidden: !isFull(), onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); slotMenu(i, r.right - 300, r.bottom + 4); } }, Kit.icon('more', 18));
      // Remove sits on the Ink itself, so nobody has to find it in a menu. The last Ink stays.
      const remove = el('button', { type: 'button', class: 'g-ibtn g-prep-slotremove', 'aria-label': `Remove Ink ${s.slot}`,
        title: list.length < 2 ? 'A project always keeps one Ink' : `Remove Ink ${s.slot}. It says first where its objects go.`,
        hidden: !isFull(), disabled: list.length < 2, onclick: () => removeSlot(i + 1) }, Kit.icon('trash', 18));
      const edit = el('button', { type: 'button', class: 'g-ibtn g-prep-slotedit', 'aria-label': `Edit Ink ${s.slot}`, title: `Edit Ink ${s.slot}: its colour, heat, and what removing it does`,
        hidden: !isFull(), onclick: () => editInk(i) }, Kit.icon('edit', 18));
      box.append(el('div', { class: 'g-prep-slotwrap' }, b, el('span', { class: 'g-prep-slotacts' }, edit, remove, more)));
    });
    // On a two-nozzle printer, each Ink goes to the left or right nozzle, or the slicer chooses.
    const plate = ui.plate;
    if (isFull() && plate?.canGroup?.()) {
      const rows = list.map((s, i) => {
        const now = plate.inkNozzle(i + 1);
        const seg = el('div', { class: 'g-seg g-prep-nozzle', role: 'group', 'aria-label': `Nozzle for Ink ${s.slot}` },
          ...[[0, 'Auto'], [1, 'Left'], [2, 'Right']].map(([v, label]) => el('button', { type: 'button', 'aria-pressed': String(now === v),
            onclick: () => { if (plate.setInkNozzle(i + 1, v, list.length)) { ui.sessions?.changed(); renderSlots(); } } }, label)));
        return el('div', { class: 'g-prep-nozzlerow' }, el('span', { class: 'g-prep-nozzleink' }, el('i', { style: { background: s.colour } }), `Ink ${s.slot}`), seg);
      });
      $('ink-nozzles')?.remove();
      box.after(el('div', { id: 'ink-nozzles', class: 'g-prep-nozzles', role: 'group', 'aria-label': 'Nozzle for each Ink' },
        el('span', { class: 'g-cap', text: 'Nozzle for each Ink on this plate' }), ...rows));
    } else $('ink-nozzles')?.remove();
    if (isFull() && list.length < 4) {
      box.append(el('button', { type: 'button', class: 'g-prep-slot is-add', 'aria-label': 'Add an Ink slot', title: 'Add an Ink slot',
        onclick: () => addInk() }, Kit.icon('plus', 18), el('span', { class: 'g-prep-slotname', text: 'Add Ink' })));
    }
    const pickBtn = $('btn-pick-ink');
    if (pickBtn) pickBtn.lastChild.textContent = `Pick Ink ${state.picked + 1}`;
    renderFlushButton();
    renderSelected();
    renderInkUse();
    renderNozzles();
    ui.inkMap?.render();
  }
  // A new Ink starts as a copy of the last one; the picker can then match it to a loaded tray.
  async function addInk() {
    if (!isFull() || state.slots.length >= 4) return false;
    await editing(async () => {
      state.slots.push(state.slots[state.slots.length - 1]);
      state.trays[state.slots.length - 1] = '';
      (state.origins ||= [])[state.slots.length - 1] = 'you';
      state.picked = state.slots.length - 1;
      await loadInkSets();
      $('opt-ink').value = state.slots[state.picked];
      save();
    });
    return true;
  }
  // ---------- Removing and merging Inks, as Bambu Studio deletes a filament ----------
  // The menu on each slot: Edit colour, Remove Ink N, and Merge with each other Ink.
  // The Ink picker: loaded Inks first, then this project's Inks, then every Ink preset, with a
  // search and a type filter. Each Ink shows its colour, type and tray, and before it is used the
  // side panel says what picking it changes: where it feeds from, which nozzle prints it, what the
  // nozzle, bed and chamber heat to, and which objects change.
  const pickSets = new Map();
  async function pickSet(name) {
    if (!pickSets.has(name)) pickSets.set(name, presetSettings('ink', name).catch(() => ({})));
    return pickSets.get(name);
  }
  async function pickInk(i = state.picked) {
    if (!isFull() || !(i >= 0 && i < state.slots.length)) return;
    const n = i + 1;
    const live = (ui.device?.connectedPrinters?.() || []).find((p) => Array.isArray(p?.status?.trays) && p.status.trays.length) || null;
    const loaded = live ? P.syncFromTrays(live.status.trays, state.inks, state.printer, state.inkIds) : null;
    const colourName = window.BsgSend?.colourName || null;
    const nowList = P.slots(state.slots, state.colours);
    const now = nowList[i];
    const first = P.pickerList({ inks: state.inks, slots: state.slots, colours: state.colours, loaded, tab: 'loaded' });
    const view = { tab: first.counts.loaded ? 'loaded' : 'project', type: '', match: null, picked: null };
    const two = !!ui.plate?.canGroup?.();
    const nz = two ? ui.plate.inkNozzle(n) : 0;
    const side = two ? (nz === 1 ? 'Left' : nz === 2 ? 'Right' : 'Either') : '';
    const size = Number(P.first(state.printerSet.nozzle_diameter)) || 0;
    const objects = state.objects.filter((o) => (o.inkSlot || 1) === n).map((o) => o.name);
    const listBox = el('div', { class: 'g-pk-list', role: 'listbox', 'aria-label': `Inks to pick for Ink ${n}` });
    const tabsBox = el('div', { class: 'g-seg g-pk-tabs', role: 'group', 'aria-label': 'Which Inks' });
    const typesBox = el('div', { class: 'g-pk-types', role: 'group', 'aria-label': 'Type' });
    const prevBox = el('div', { class: 'g-pk-prev', 'aria-live': 'polite' });
    const finder = Kit.search({ label: 'Search Inks', placeholder: 'Search Inks by colour, type, brand or tray', onChange: (m) => { view.match = m.empty ? null : m; draw(); } });
    let finish = null;
    const swatch = (c) => el('span', { class: 'g-pk-sw' + (c ? '' : ' is-none'), style: c ? { '--c': c } : {}, 'aria-hidden': 'true' });
    async function preview(it) {
      prevBox.replaceChildren(el('p', { class: 'g-cap', text: `Reading what ${it.name} asks for` }));
      const set = await pickSet(it.preset);
      if (view.picked !== it) return;
      const rows = P.pickPreview({ now: { set: state.inkSets[i], name: state.slots[i] }, next: { set, name: it.preset, tray: it.tray },
        bedKey: P.plate(state.plate).temp, heater: P.chamberHeater(state.printer), side, size, objects });
      const same = it.preset === state.slots[i] && (it.tray || '') === (state.trays[i] || '');
      prevBox.replaceChildren(
        el('div', { class: 'g-pk-prevhead' }, swatch(it.colour || now.colour), el('span', {}, el('small', { class: 'g-lbl', text: 'If you pick' }), el('b', { text: it.name }))),
        el('div', { class: 'g-pk-rows' }, ...rows.map((r, k) => el('div', { class: 'g-pk-row' + (r.tone ? ` is-${r.tone}` : ''), style: { '--i': String(k) }, dataset: { key: r.key } },
          el('small', { text: r.label }), el('span', { text: r.value })))),
        el('button', { type: 'button', class: 'g-btn is-filled g-pk-use', id: 'pk-use', dataset: same ? {} : { g: 'cta' }, disabled: same,
          onclick: () => finish && finish(it) }, Kit.icon('check', 18), same ? `Ink ${n} is ${it.name} already` : `Use ${it.name} for Ink ${n}`));
    }
    function choose(it) { view.picked = it; for (const b of listBox.querySelectorAll('.g-pk-item')) b.setAttribute('aria-selected', String(b.dataset.key === it.key)); preview(it); }
    function draw() {
      const r = P.pickerList({ inks: state.inks, slots: state.slots, colours: state.colours, loaded, tab: view.tab, type: view.type, match: view.match, colourName });
      tabsBox.replaceChildren(...[['loaded', 'Loaded now'], ['project', 'In this project'], ['all', 'All Inks']].map(([k, label]) =>
        el('button', { type: 'button', 'aria-pressed': String(r.tab === k), disabled: k === 'loaded' && !r.counts.loaded, title: k === 'loaded' && !r.counts.loaded ? 'Connect a printer with an Ink Dispenser to see what is loaded' : '',
          onclick: () => { view.tab = k; view.type = ''; draw(); } }, `${label}: ${r.counts[k]}`)));
      typesBox.replaceChildren(...['', ...r.types].map((t) => el('button', { type: 'button', class: 'g-chip g-pk-type' + (t ? ` is-${P.typeKind(t) || 'other'}` : ''), 'aria-pressed': String(view.type === t),
        onclick: () => { view.type = t; draw(); } }, t || 'Any type')));
      const tile = (it, k) => el('button', { type: 'button', class: 'g-pk-item', role: 'option', 'aria-selected': 'false', style: { '--i': String(Math.min(k, 12)) }, dataset: { key: it.key },
        onclick: () => choose(it), ondblclick: () => finish && finish(it) },
        swatch(it.colour),
        el('span', { class: 'g-pk-k' }, el('b', { text: it.name }),
          el('small', { text: it.from === 'loaded' ? `Tray ${it.tray}${it.remain !== null ? `, ${it.remain}% left` : ''}${colourName && it.colour ? `, ${colourName(it.colour)}` : ''}`
            : it.from === 'project' ? `Ink ${it.slot} in this project` : 'Ink preset' })),
        ...(it.type ? [el('span', { class: `g-itype is-${P.typeKind(it.type) || 'other'}`, text: it.type })] : []));
      const groups = [['loaded', 'In the Ink Dispenser right now'], ['project', 'Already in this project'], ['all', 'Every Ink preset for this printer']];
      const parts = [];
      let k = 0;
      for (const [from, title] of groups) {
        const items = r.items.filter((it) => it.from === from);
        if (!items.length) continue;
        parts.push(el('span', { class: 'g-lbl g-pk-group', text: title }), el('div', { class: 'g-pk-grid' }, ...items.slice(0, 120).map((it) => tile(it, k++))));
        if (items.length > 120) parts.push(el('p', { class: 'g-cap', text: `${items.length - 120} more. Search to narrow them down.` }));
      }
      listBox.replaceChildren(...(parts.length ? parts : [el('p', { class: 'g-cap g-pk-none', text: 'No Ink matches. Try another word, type or tab.' })]));
      const keep = view.picked && r.items.find((it) => it.key === view.picked.key);
      const mine = r.items.find((it) => it.preset === state.slots[i] && (it.tray || '') === (state.trays[i] || '')) || r.items[0];
      if (keep) choose(keep); else if (mine) choose(mine); else { view.picked = null; prevBox.replaceChildren(el('p', { class: 'g-cap', text: 'Pick an Ink on the left to see what it changes.' })); }
    }
    draw();
    const picked = await Kit.dialog({ title: `Pick Ink ${n}`, wide: true, dismissValue: null, body: (done) => {
      finish = done;
      return [
        el('p', { class: 'g-cap g-pk-lede' }, el('span', { class: 'g-ink is-sm' + (darkInk(now.colour) ? ' is-dark' : ''), style: { '--c': now.colour }, text: String(n) }),
          ` Now ${now.short}. ${P.inkOrigin((state.origins || [])[i], state.trays[i])}. Loaded Inks come first, and the panel says what picking one changes.`),
        finder.el, el('div', { class: 'g-pk-filters' }, tabsBox, typesBox),
        el('div', { class: 'g-pk-split' }, listBox, prevBox)];
    }, actions: [{ label: 'Cancel', value: null }] });
    if (!picked) return;
    await editing(async () => {
      state.slots[i] = picked.preset;
      state.trays[i] = picked.tray || '';
      (state.origins ||= [])[i] = picked.tray ? 'tray' : 'you';
      if (picked.colour) state.colours[i] = picked.colour;
      state.inkSets[i] = await pickSet(picked.preset);
      state.temps[i] = {};
      state.picked = i;
      $('opt-ink').value = picked.preset;
      renderSlots();
      renderTemps();
      renderSelected();
      document.dispatchEvent(new CustomEvent('bsg:inkcolours'));
      save();
    });
    Kit.toast(`Ink ${n} is now ${picked.name}${picked.tray ? `, from tray ${picked.tray}` : ''}.`, { tone: 'ok', ms: 3500 });
  }
  $('btn-pick-ink')?.addEventListener('click', () => pickInk(state.picked));
  // ---------- Purge between Inks ----------
  // How much Ink each change pushes out, one table for each nozzle. The engine works it out from
  // the two colours as Bambu Studio does; a table set by hand stays while the Inks and colours do.
  const F = window.BsgFlush;
  state.flush = { hand: null, into: {}, last: null };
  const flushKey = () => F.key(state.printer, state.slots, P.slots(state.slots, state.colours).map((k) => k.colour));
  const handFlush = () => (state.flush.hand && state.flush.hand.key === flushKey() ? state.flush.hand : null);
  function flushOverrides() {
    const out = F.intoOverrides(state.flush.into, state.processSet);
    const hand = handFlush();
    if (hand) {
      out.flush_volumes_matrix = F.setting(hand.tables);
      if (hand.multiplier !== 1) out.flush_multiplier = hand.tables.map(() => String(hand.multiplier)).join(',');
    }
    return out;
  }
  async function workedOutFlush() {
    const colours = P.slots(state.slots, state.colours).map((k) => k.colour);
    try {
      const r = api.slicer.flush ? await api.slicer.flush({ presets: { vendor: state.vendor, printer: state.printer, inks: P.sliceInks(state.slots) }, overrides: colourOverride() }) : null;
      if (r && r.ok && Array.isArray(r.flush?.tables) && r.flush.tables.length) return { tables: r.flush.tables, from: 'engine' };
    } catch { /* the guess below */ }
    return { tables: [F.guessTable(colours)], from: 'guess' };
  }
  function renderFlushButton() {
    const b = $('btn-flush');
    if (!b) return;
    b.hidden = state.slots.length < 2;
    b.lastChild.textContent = handFlush() ? 'Purge between Inks: set by hand' : 'Purge between Inks';
  }
  async function openFlush() {
    if (!isFull() || state.slots.length < 2) return;
    const n = state.slots.length;
    const kinds = P.slots(state.slots, state.colours);
    const colourName = window.BsgSend?.colourName || ((c) => c);
    const auto = await workedOutFlush();
    const hand = handFlush();
    const view = {
      tables: (hand ? hand.tables : auto.tables).map((t) => t.slice()), multiplier: hand ? hand.multiplier : 1,
      handSet: !!hand, nozzle: 0, into: F.into(state.flush.into, state.processSet),
    };
    const two = view.tables.length > 1;
    const sideName = (k) => (two ? (k === 0 ? 'Left nozzle' : 'Right nozzle') : 'The nozzle');
    const badge = (slot) => el('span', { class: 'g-ink is-sm' + (darkInk(kinds[slot - 1].colour) ? ' is-dark' : ''), style: { '--c': kinds[slot - 1].colour || '#888' }, title: `Ink ${slot}`, text: String(slot) });
    const statsBox = el('div', { class: 'g-fl-stats' });
    const gridBox = el('div', { class: 'g-fl-grid', role: 'grid', 'aria-label': 'Purge from each Ink to each other Ink, in cubic millimetres' });
    const tipBox = el('div', { class: 'g-fl-tip' });
    const tabsBox = el('div', { class: 'g-seg g-fl-tabs', role: 'group', 'aria-label': 'Which nozzle' });
    const modeChip = el('span', { class: 'g-fl-mode' });
    const resetBtn = el('button', { type: 'button', class: 'g-btn is-tonal is-small', id: 'fl-reset', onclick: () => {
      view.tables = auto.tables.map((t) => t.slice()); view.multiplier = 1; view.handSet = false; multIn.value = '1'; draw();
    } }, Kit.icon('refresh', 16), 'Work out from colours again');
    const multIn = el('input', { type: 'number', class: 'g-field', id: 'fl-mult', min: '0.1', max: '3', step: '0.1', value: String(view.multiplier), 'aria-label': 'Purge multiplier' });
    multIn.addEventListener('change', () => {
      const v = Math.min(3, Math.max(0.1, Number(multIn.value) || 1));
      multIn.value = String(v);
      view.multiplier = v; view.handSet = true; draw();
    });
    function stat(label, value, sub, k) {
      return el('div', { class: 'g-fl-stat', style: { '--i': String(k) } }, el('small', { class: 'g-lbl', text: label }), el('b', { text: value }), sub ? el('span', { class: 'g-cap', text: sub }) : null);
    }
    function draw() {
      const table = view.tables[view.nozzle];
      const last = state.flush.last;
      const { hi, lo } = F.extremes(table);
      const name = (slot) => `${colourName(kinds[slot - 1].colour) || `Ink ${slot}`}`;
      const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
      statsBox.replaceChildren(
        stat('Ink changes', last ? String(last.changes) : '-', last ? 'In the last slice' : 'Slice to count them', 0),
        stat('Purged', last ? `${last.flushed.toFixed(1)} g` : '-', last ? 'Pushed out at changes' : 'Slice to weigh it', 1),
        stat('Prime tower', last ? `${last.tower.toFixed(1)} g` : '-', last ? 'Wiped on the tower' : 'Slice to weigh it', 2),
        stat('Dearest change', hi ? `${Math.round(hi.value * view.multiplier)} mm³` : '-', hi ? `Ink ${hi.from} to Ink ${hi.to}, ${name(hi.from)} to ${name(hi.to)}` : '', 3));
      modeChip.className = 'g-fl-mode' + (view.handSet ? ' is-hand' : '');
      modeChip.replaceChildren(Kit.icon(view.handSet ? 'edit' : 'palette', 16), view.handSet ? 'Set by hand' : auto.from === 'engine' ? 'Worked out from the colours, as Bambu Studio does' : 'Guessed from the colours only: the slicing engine is not here');
      resetBtn.disabled = !view.handSet;
      tabsBox.hidden = !two;
      tabsBox.replaceChildren(...view.tables.map((_, k) => el('button', { type: 'button', 'aria-pressed': String(view.nozzle === k), onclick: () => { view.nozzle = k; draw(); } }, sideName(k))));
      gridBox.style.setProperty('--n', String(n));
      const cells = [el('span', { class: 'g-fl-corner' }, el('span', { text: 'From ↓' }), el('span', { text: 'To →' }))];
      for (let j = 1; j <= n; j += 1) cells.push(el('span', { class: 'g-fl-head', role: 'columnheader' }, badge(j)));
      for (let i = 1; i <= n; i += 1) {
        cells.push(el('span', { class: 'g-fl-head', role: 'rowheader' }, badge(i)));
        for (let j = 1; j <= n; j += 1) {
          if (i === j) { cells.push(el('span', { class: 'g-fl-cell is-same', role: 'gridcell', text: 'Same Ink' })); continue; }
          const idx = (i - 1) * n + (j - 1);
          const v = Math.round(Number(table[idx]) || 0);
          const changed = view.handSet && Math.round(Number(auto.tables[view.nozzle]?.[idx]) || 0) !== v;
          const input = el('input', { type: 'number', min: '0', max: String(F.MAX_MANUAL), step: '1', value: String(v), 'aria-label': `Purge from Ink ${i} to Ink ${j}, in cubic millimetres` });
          input.addEventListener('change', () => {
            const nv = Math.min(F.MAX_MANUAL, Math.max(0, Math.round(Number(input.value) || 0)));
            for (const t of two && view.sameBoth ? view.tables : [table]) t[idx] = nv;
            view.handSet = true; draw();
          });
          cells.push(el('label', { class: `g-fl-cell is-${F.tone(v)}${changed ? ' is-changed' : ''}`, role: 'gridcell', style: { '--a': kinds[i - 1].colour || '#888', '--b': kinds[j - 1].colour || '#888', '--i': String(idx) },
            title: `Ink ${i} to Ink ${j}: ${name(i)} to ${name(j)}` }, input, el('small', { text: 'mm³' })));
        }
      }
      gridBox.replaceChildren(...cells);
      tipBox.replaceChildren(el('b', {}, Kit.icon('info', 16), 'Dark to light costs the most'),
        el('p', { text: hi && lo ? `${cap(name(hi.from))} to ${name(hi.to)} needs the most purge here, ${name(lo.from)} to ${name(lo.to)} the least. Printing dark Inks after light ones on each layer keeps the total down.` : 'Add a second Ink to see what each change costs.' }));
    }
    const intoBox = el('div', { class: 'g-fl-into' }, ...F.INTO.map((d) => {
      const cb = el('input', { type: 'checkbox', role: 'switch', 'aria-label': `Purge ${d.label.toLowerCase()}`, checked: view.into[d.key], dataset: { key: d.key } });
      cb.addEventListener('change', () => { view.into[d.key] = cb.checked; });
      return el('label', { class: 'g-fl-intorow' }, el('span', {}, el('b', { text: d.label }), el('small', { text: d.about })), el('span', { class: 'g-switch' }, cb, el('span')));
    }));
    const saved = await Kit.dialog({ title: 'Purge between Inks', wide: true, dismissValue: null, body: (done) => {
      draw();
      return [
        el('p', { class: 'g-fl-lede' }, `How much Ink is pushed out when one Ink follows another, for ${n} Inks. The slice uses these amounts, and the totals show after it.`),
        el('div', { class: 'g-fl-top' }, modeChip, tabsBox),
        statsBox,
        el('div', { class: 'g-fl-split' },
          el('section', { class: 'g-fl-card' }, el('h3', {}, Kit.icon('grid', 18), 'From this Ink to that Ink'), gridBox,
            el('div', { class: 'g-fl-row' }, el('label', { class: 'g-fl-mult' }, el('span', { text: 'Multiplier for every amount' }), multIn), resetBtn),
            el('div', { class: 'g-fl-card is-tip' }, tipBox)),
          el('section', { class: 'g-fl-card' }, el('h3', {}, Kit.icon('target', 18), 'Where purged Ink goes'), intoBox,
            el('p', { class: 'g-cap', text: 'What does not fit there goes to the prime tower.' }))),
        el('div', { class: 'g-dialog-actions' },
          el('button', { type: 'button', class: 'g-btn is-text', onclick: () => done(null) }, Kit.icon('x', 18), 'Cancel'),
          el('button', { type: 'button', class: 'g-btn is-filled', id: 'fl-save', dataset: { g: 'cta' }, onclick: () => done(true) }, Kit.icon('check', 18), 'Use these purge amounts')),
      ];
    } });
    if (!saved) return;
    state.flush.hand = view.handSet ? { key: flushKey(), tables: view.tables, multiplier: view.multiplier } : null;
    state.flush.into = { ...view.into };
    renderFlushButton();
    ui.invalidateSlice?.();
    Kit.toast(view.handSet ? 'Purge amounts set by hand. The next slice uses them.' : 'Purge amounts are worked out from the Ink colours.');
  }
  $('btn-flush')?.addEventListener('click', () => openFlush());
  // ---------- Edit Ink N: everything about one Ink in one window ----------
  // Bambu Studio spreads an Ink over the slot combo, a colour picker, the filament settings and a
  // delete prompt. Here it is one window: which preset it is and where it came from, its colour,
  // the heat it asks for, what removing it does before it happens, and adding the next Ink.
  const EDIT_SWATCHES = ['#FFFFFF', '#000000', '#7D7D7D', '#C12E1F', '#F4A925', '#FFE133', '#00AE42', '#0A2CA5', '#8E44AD', '#F55A74'];
  async function editInk(i = state.picked) {
    if (!isFull() || !(i >= 0 && i < state.slots.length)) return;
    const n = i + 1;
    const colourName = window.BsgSend?.colourName || ((c) => c);
    const list = P.slots(state.slots, state.colours);
    const s = list[i];
    const set = state.inkSets[i] || {};
    const presetColour = (P.slots(state.slots, [])[i] || {}).colour || '#888888';
    const type = P.inkType(set, s.preset) || 'Ink';
    const brand = String(P.first(set.filament_vendor) || '').trim();
    const system = Object.keys(set).length > 0;
    const pre = inkPreset(i);
    const t = state.temps[i] || {};
    const heater = P.chamberHeater(state.printer);
    const chamber = Number(P.first(set.chamber_temperatures)) || 0;
    const bedPlate = String(P.plate(state.plate).label || 'chosen plate').replace(/^./, (c) => c.toLowerCase()).replace(/\bpei\b/i, 'PEI').replace(/supertack/i, 'SuperTack');
    const users = ui.plate?.inkUsers ? ui.plate.inkUsers(n) : [];
    const others = list.filter((k) => k.slot !== n);
    const view = { colour: (state.colours[i] || s.colour || presetColour).toUpperCase(), nozzle: t.nozzle || pre.nozzle || '', bed: t.bed || pre.bed || '', into: others[0] ? others[0].slot : 0 };
    const big = el('span', { class: 'g-ink is-xl g-ie-badge', 'aria-hidden': 'true', text: String(n) });
    const colourLine = el('span', { class: 'g-ie-colourname' });
    const hexIn = el('input', { type: 'text', class: 'g-field g-ie-hex', id: 'ie-hex', maxlength: '7', spellcheck: 'false', value: view.colour, 'aria-label': `Colour of Ink ${n}, as a hex code` });
    const swBox = el('div', { class: 'g-ie-swatches', role: 'radiogroup', 'aria-label': `Colour of Ink ${n}` });
    const backBtn = el('button', { type: 'button', class: 'g-btn is-text is-small', id: 'ie-colour-back', onclick: () => { view.colour = presetColour.toUpperCase(); drawColour(); } }, Kit.icon('undo', 16), 'Back to the preset colour');
    function drawColour() {
      big.style.setProperty('--c', view.colour);
      big.classList.toggle('is-dark', darkInk(view.colour));
      colourLine.textContent = `${colourName(view.colour) || view.colour}`.replace(/^./, (c) => c.toUpperCase());
      if (document.activeElement !== hexIn) hexIn.value = view.colour;
      backBtn.disabled = view.colour === presetColour.toUpperCase();
      swBox.replaceChildren(...EDIT_SWATCHES.map((c) => el('button', { type: 'button', class: 'g-ie-sw' + (c === view.colour ? ' is-on' : ''), role: 'radio', 'aria-checked': String(c === view.colour),
        style: { '--c': c }, title: colourName(c) || c, 'aria-label': `Colour ${colourName(c) || c}`, onclick: () => { view.colour = c; drawColour(); } })));
    }
    hexIn.addEventListener('input', () => { const v = hexIn.value.trim(); if (/^#?[0-9a-f]{6}$/i.test(v)) { view.colour = ('#' + v.replace('#', '')).toUpperCase(); drawColour(); } });
    const num = (id, value, label, def) => el('input', { type: 'number', class: 'g-field g-ie-temp', id, min: String(def.min), max: String(def.max), step: '1', value: String(value || ''), 'aria-label': label });
    const nozIn = num('ie-nozzle', view.nozzle, `Nozzle temperature for Ink ${n}`, NOZZLE);
    const bedIn = num('ie-bed', view.bed, `Bed temperature for Ink ${n}`, BED);
    const row = (label, sub, ...ctrl) => el('div', { class: 'g-ie-row' }, el('span', {}, el('b', { text: label }), sub ? el('small', { text: sub }) : null), el('span', { class: 'g-ie-ctrl' }, ...ctrl));
    const deg = () => el('span', { class: 'g-ie-unit', text: '°C' });
    const stackRow = (r) => { r.classList.add('is-stack'); return r; };
    const card = (title, icon, k, ...kids) => el('section', { class: 'g-ie-card', style: { '--i': String(k) } }, el('h3', {}, Kit.icon(icon, 18), title), ...kids);
    const intoSel = el('select', { class: 'g-field g-ie-into', id: 'ie-into', 'aria-label': `Ink that takes over Ink ${n}'s objects` },
      ...others.map((k) => el('option', { value: String(k.slot), text: `Ink ${k.slot} · ${k.short}` })));
    const removeLabel = el('span');
    const removeBtn = el('button', { type: 'button', class: 'g-btn is-filled is-danger is-small', id: 'ie-remove', disabled: !others.length }, Kit.icon('trash', 16), removeLabel);
    const after = n < list.length ? `Ink ${n + 1} becomes Ink ${n}${n + 1 < list.length ? ', and the Inks after it move up one number too' : ''}. Their badges show the new numbers.` : 'No Ink comes after it, so no number changes.';
    const usedLine = users.length ? `${P.inkUsersLine(users)} ${users.length === 1 ? 'prints' : 'print'} with it now.` : 'No object prints with it now.';
    function drawRemove() {
      const k = list[view.into - 1];
      removeLabel.textContent = k ? `Remove and move to Ink ${k.slot}` : 'Remove Ink';
    }
    intoSel.addEventListener('change', () => { view.into = Number(intoSel.value); drawRemove(); });
    // The house dropdown, like every other list in the app, not the system's own.
    const intoBox = el('div', { class: 'g-ie-intobox' }, intoSel);
    if (others.length) Kit.dropdown(intoSel);
    drawColour();
    drawRemove();
    const result = await Kit.dialog({ title: `Edit Ink ${n}`, wide: true, dismissValue: null, body: (done) => {
      removeBtn.onclick = () => done('remove');
      return [
        el('p', { class: 'g-ie-lede', text: `Everything about Ink ${n} in one place: which Ink it is, its colour and its heat. Removing it says first where its objects go.` }),
        el('div', { class: 'g-ie-split' },
          el('div', { class: 'g-ie-col' },
            card(`Ink ${n}`, 'layers', 0, el('div', { class: 'g-ie-who' }, big, el('div', { class: 'g-ie-whotext' },
              el('b', { class: 'g-ie-preset', text: s.preset || s.name }),
              el('span', { class: 'g-ie-chips' },
                el('span', { class: 'g-itype is-' + (P.typeKind(type) || 'other'), text: type }),
                brand ? el('span', { class: 'g-ie-chip', text: brand }) : null,
                el('span', { class: 'g-ie-chip' + (system ? ' is-lock' : ''), title: system ? 'A Bambu Studio preset. It stays as it is: the colour and heat set here belong to this project.' : 'No preset of that name is here, so its settings come from the project file' }, Kit.icon(system ? 'lock' : 'file', 14), system ? 'Preset from Bambu Studio' : 'Named by the project file')),
              el('small', { class: 'g-cap', text: P.inkOrigin((state.origins || [])[i], state.trays[i]) }),
              el('button', { type: 'button', class: 'g-btn is-tonal is-small g-ie-pick', id: 'ie-pick', onclick: () => done('pick') }, Kit.icon('search', 16), 'Pick another Ink')))),
            card('Colour', 'palette', 1, swBox,
              el('div', { class: 'g-ie-actrow' }, el('label', { class: 'g-ie-hexwrap' }, el('span', { class: 'g-lbl', text: 'Hex' }), hexIn), colourLine),
              el('div', { class: 'g-ie-actrow' }, backBtn,
                el('button', { type: 'button', class: 'g-btn is-text is-small', id: 'ie-colour-full', onclick: () => done('colour') }, Kit.icon('palette', 16), 'Full colour picker'))),
            card('Add another Ink', 'plus', 2,
              el('div', { class: 'g-ie-actrow is-add' },
                el('p', { class: 'g-cap', text: list.length < 4 ? 'Starts as a copy of the last Ink, then the picker shows the loaded trays first.' : 'This plate already has four Inks, the most the Ink card holds.' }),
                el('button', { type: 'button', class: 'g-btn is-tonal is-small', id: 'ie-add', disabled: list.length >= 4, onclick: () => done('add') }, Kit.icon('plus', 16), `Add Ink ${list.length + 1}`)))),
          el('div', { class: 'g-ie-col' },
            card('Heat', 'sun', 3,
              row('Nozzle', pre.ownNozzle ? 'From your calibration' : `The preset says ${pre.nozzle || '-'} °C`, nozIn, deg()),
              row('Bed', `On the ${bedPlate}, the preset says ${pre.bed || '-'} °C`, bedIn, deg()),
              row('Chamber', !heater ? 'This printer has no chamber heater' : chamber >= 40 ? `${type} wants a warm chamber, so the printer heats it` : 'Not heated for this Ink',
                el('b', { class: 'g-ie-fixed', text: heater && chamber ? `${chamber} °C` : 'Off' }))),
            card(`If you remove Ink ${n}`, 'trash', 4,
              stackRow(row('Its objects and paint', `${usedLine} Objects and paint in Ink ${n} move to the Ink picked here.`, others.length ? intoBox : el('b', { class: 'g-ie-fixed', text: 'The last Ink stays' }))),
              row('Inks after it', after),
              el('div', { class: 'g-ie-actrow' }, removeBtn)))),
        el('div', { class: 'g-dialog-actions' },
          el('button', { type: 'button', class: 'g-btn is-text', onclick: () => done(null) }, Kit.icon('x', 18), 'Cancel'),
          el('button', { type: 'button', class: 'g-btn is-filled', id: 'ie-save', dataset: { g: 'cta' }, onclick: () => done('save') }, Kit.icon('check', 18), `Save Ink ${n}`)),
      ];
    } });
    if (!result) return;
    if (i >= state.slots.length || state.slots[i] !== s.preset) return;
    if (result === 'save') {
      const nz = P.clampValue(NOZZLE, nozIn.value);
      const bd = P.clampValue(BED, bedIn.value);
      const temps = (state.temps[i] ||= {});
      if (nz && String(nz) !== String(pre.nozzle)) temps.nozzle = nz; else delete temps.nozzle;
      if (bd && String(bd) !== String(pre.bed)) temps.bed = bd; else delete temps.bed;
      const colour = view.colour === presetColour.toUpperCase() ? '' : view.colour;
      ui.preparePanel.setColour(i, colour);
      state.picked = i;
      renderSlots();
      renderTemps();
      save();
      ui.invalidateSlice?.();
      Kit.toast(`Ink ${n} saved: ${colourLine.textContent}, nozzle ${nz || pre.nozzle} °C, bed ${bd || pre.bed} °C.`, { tone: 'ok' });
    } else if (result === 'pick') pickInk(i);
    else if (result === 'colour') ui.colour?.open(i);
    else if (result === 'remove') {
      const k = list[view.into - 1];
      const ok = await Kit.confirmTwoKey({ title: `Remove Ink ${n}?`, confirmLabel: `Remove Ink ${n}`,
        body: [`Ink ${n}, ${s.name}, leaves this project.`, users.length ? `${P.inkUsersLine(users)} then ${users.length === 1 ? 'prints' : 'print'} with Ink ${k.slot}, ${k.short}.` : 'No object prints with it.', after] });
      if (ok) await removeSlot(n, view.into);
    } else if (result === 'add') {
      const added = await addInk();
      if (added) pickInk(state.slots.length - 1);
    }
  }
  ui.addCommand({ label: 'Edit the picked Ink', when: () => isFull(), run: () => { ui.showWorkspace('prepare'); editInk(state.picked); } });
  function slotMenu(i, x, y) {
    if (!isFull()) return;
    const list = P.slots(state.slots, state.colours);
    const n = i + 1;
    const one = list.length < 2;
    Kit.menu(Math.max(8, x), y, [
      { label: `Edit Ink ${n}: colour, heat, remove`, icon: 'edit', run: () => editInk(i) },
      { label: `Pick another Ink for Ink ${n}`, icon: 'search', run: () => pickInk(i) },
      { label: 'Edit colour', icon: 'palette', run: () => ui.colour && ui.colour.open(i) },
      { label: one ? 'Remove Ink (the last Ink stays)' : `Remove Ink ${n}`, icon: 'trash', disabled: one, run: () => removeSlot(n) },
      ...list.filter((s) => s.slot !== n).map((s) => ({ label: `Merge with Ink ${s.slot} · ${s.short}`, icon: 'arrow', run: () => removeSlot(n, s.slot) })),
    ], { label: `Ink ${n}` });
  }
  // Removes Ink n. Remove asks with two keys and a slide, and names the objects that use it, as
  // Bambu Studio warns before deleting a used filament. Merge with goes straight ahead, as there.
  async function removeSlot(n, into = 0) {
    if (!isFull() || n < 1 || n > state.slots.length) return false;
    if (state.slots.length < 2) { Kit.toast('A project always keeps one Ink, so the last Ink cannot be removed.', { tone: 'warn' }); return false; }
    const list = P.slots(state.slots, state.colours);
    const ink = list[n - 1];
    const target = into ? list[into - 1] : null;
    if (into && !target) return false;
    const users = ui.plate?.inkUsers ? ui.plate.inkUsers(n) : [];
    if (!into) {
      const used = P.inkUsersLine(users);
      const ok = await Kit.confirmTwoKey({ title: `Remove Ink ${n}?`, confirmLabel: `Remove Ink ${n}`,
        body: [`Ink ${n}, ${ink.name}, leaves this project. The Inks after it move up one number.`,
          used ? `${users.length === 1 ? 'It is' : 'They are'} used by ${used}. Those objects then print with the first Ink left, and colour painting in Ink ${n} is rubbed out.`
            : 'No object prints with it or is painted with it.',
          `To give its objects another Ink instead, use Merge with on the Ink's menu.`] });
      if (!ok) return false;
      if (state.slots.length < 2 || state.slots.length < n) return false;
    }
    const wrap = $('ink-slots').querySelectorAll('.g-prep-slotwrap')[n - 1];
    if (wrap && document.body.classList.contains('bsg-anim') && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      wrap.classList.add('is-leaving');
      if (into) wrap.classList.add('is-merging');
      await new Promise((done) => setTimeout(done, 420));
    }
    await editing(async () => {
      const idx = n - 1;
      for (const key of ['slots', 'trays', 'origins', 'inkSets', 'temps', 'colours']) if (Array.isArray(state[key]) && state[key].length > idx) state[key].splice(idx, 1);
      const moved = ui.plate?.removeInk ? ui.plate.removeInk(n, into) : 0;
      const after = into ? (into > n ? into - 1 : into) : 0;
      state.picked = after ? after - 1 : Math.max(0, Math.min(idx - 1, state.slots.length - 1));
      renderSlots();
      renderTemps();
      $('opt-ink').value = state.slots[state.picked];
      document.dispatchEvent(new CustomEvent('bsg:inkcolours'));
      save();
      ui.sessions?.changed();
      const objs = moved === 1 ? 'One object' : `${moved} objects`;
      Kit.toast(into ? `Ink ${n} merged into Ink ${after}, ${target.name}.${moved ? ` ${objs} moved to it.` : ''}`
        : `Ink ${n} removed.${moved ? ` ${objs} now print with Ink 1.` : ''}${n <= state.slots.length ? ' The Inks after it moved up one number.' : ''}`, { tone: 'ok', ms: 5000 });
    });
    return true;
  }
  ui.addCommand({ label: 'Remove the picked Ink', when: () => isFull() && state.slots.length > 1, run: () => { ui.showWorkspace('prepare'); removeSlot(state.picked + 1); } });
  ui.addCommand({ label: 'Merge the picked Ink with another Ink', when: () => isFull() && state.slots.length > 1, run: () => {
    ui.showWorkspace('prepare');
    const r = $('ink-slots').querySelectorAll('.g-prep-slotmore')[state.picked]?.getBoundingClientRect();
    slotMenu(state.picked, r ? r.right - 300 : 200, r ? r.bottom + 4 : 200);
  } });
  // Which Inks the objects on this plate print with: a count on each slot, the heat the slice
  // will ask for, and buttons that put the selected object, or every object, on the picked Ink.
  // Picking a slot above only shows and edits that Ink; it does not move any object onto it.
  function renderInkUse() {
    const box = $('ink-use');
    if (!box) return;
    const use = P.inkUse(state.objects);
    for (const dot of $('ink-slots').querySelectorAll('.g-prep-slotuse')) {
      const n = use[Number(dot.dataset.slot)] || 0;
      dot.textContent = n ? String(n) : '';
      dot.title = n ? `${n === 1 ? 'One object prints' : `${n} objects print`} with this Ink` : '';
      dot.closest('.g-prep-slot').classList.toggle('is-used', n > 0);
    }
    box.textContent = '';
    if (!isFull()) return;
    const heat = P.plateHeat({ slots: state.slots, sets: state.inkSets, use, bedKey: P.plate(state.plate).temp, temps: state.temps, heater: P.chamberHeater(state.printer) });
    const pick = state.picked + 1;
    const list = P.slots(state.slots, state.colours);
    const ink = list[state.picked] || list[0];
    const unused = state.objects.length > 0 && !use[pick];
    const mixed = heat.types.length > 1;
    // What this print heats: each temperature names the Ink that asks for it.
    const nozzles = state.slots.map((_, k) => { const t = state.temps[k] || {}; return Number(t.nozzle || inkPreset(k).nozzle); });
    const tiles = P.heatTiles(heat, nozzles, P.chamberHeater(state.printer));
    box.append(el('div', { class: 'g-heat g-prep-heattiles', id: 'ink-heat-tiles', role: 'group', 'aria-label': 'What this print heats' },
      ...tiles.map((t) => el('div', { class: 'g-heat-t' + (t.hot ? ' is-hot' : ' is-off'), 'data-heat': t.key },
        el('small', { class: 'g-lbl', text: t.label }), el('b', { text: t.value }), el('small', { text: t.why })))));
    box.append(el('p', { class: 'g-prep-heat' + (unused || mixed || heat.missing.length ? ' is-warn' : ''), id: 'ink-heat', 'aria-live': 'polite' },
      Kit.icon(unused || mixed ? 'warn' : 'info', 16),
      el('span', { text: heat.missing.length ? `Ink ${heat.missing.join(' and ')} is not set up, so those objects print with Ink 1. ${P.heatLine(heat)}`
        : unused ? `No object prints with Ink ${pick} yet. ${P.heatLine(heat)}`
        : mixed ? `${P.heatLine(heat)} The plate mixes ${heat.types.join(' and ')}, so check that the Inks suit one bed and chamber.` : P.heatLine(heat) })));
    const sel = state.objects.find((o) => o.id === state.selected);
    const selInk = sel ? sel.inkSlot || 1 : 0;
    const onSel = el('button', { type: 'button', class: 'g-btn is-tonal g-prep-useink', id: 'btn-ink-selected', disabled: !sel || selInk === pick,
      title: sel ? `${sel.name} prints with Ink ${selInk} now` : 'Select an object first',
      dataset: sel && selInk !== pick ? { g: 'cta' } : {},
      onclick: () => { if (ui.plate?.assignInk(pick, 'selected')) Kit.toast(`${sel.name} now prints with Ink ${pick}, ${ink.name}.`, { tone: 'ok', ms: 3500 }); } },
    Kit.icon('brush', 18), el('span', { text: sel ? (selInk === pick ? `${sel.name} is on Ink ${pick}` : `Print ${sel.name} with Ink ${pick}`) : `Selected object to Ink ${pick}` }));
    const allOn = state.objects.length > 0 && state.objects.every((o) => (o.inkSlot || 1) === pick);
    const onAll = el('button', { type: 'button', class: 'g-btn is-text g-prep-useink', id: 'btn-ink-all', disabled: !state.objects.length || allOn,
      onclick: () => { const n = ui.plate?.assignInk(pick, 'all') || 0; if (n) Kit.toast(`${n === 1 ? 'One object' : `${n} objects`} moved to Ink ${pick}, ${ink.name}.`, { tone: 'ok', ms: 3500 }); } },
    Kit.icon('layers', 18), el('span', { text: allOn ? `Every object is on Ink ${pick}` : `Every object to Ink ${pick}` }));
    box.append(el('div', { class: 'g-prep-userow' }, onSel, onAll));
  }
  // Sync reads the connected printer's Ink Dispenser. With none connected, it connects the
  // saved printers first and waits a few seconds for a report.
  async function reportingPrinter() {
    const hasTrays = (p) => Array.isArray(p?.status?.trays) && p.status.trays.length > 0;
    let live = ui.device?.connectedPrinters?.() || [];
    if (!live.length && ui.device?.connect) {
      const saved = ui.printers?.().list || [];
      await Promise.all(saved.map((p) => ui.device.connect(p.id).catch(() => false)));
      live = ui.device.connectedPrinters();
    }
    for (let i = 0; i < 16 && live.length && !live.some(hasTrays); i++) {
      await new Promise((r) => setTimeout(r, 500));
      live = ui.device.connectedPrinters();
    }
    return { printer: live.find(hasTrays) || null, connected: live.length > 0 };
  }
  let syncing = false;
  function applySync(slots) {
    return editing(async () => {
      state.slots = slots.map((s) => s.preset || state.slots[0]);
      state.colours = slots.map((s) => s.colour || undefined);
      state.trays = slots.map((s) => s.label || '');
      state.origins = slots.map(() => 'tray');
      state.picked = 0;
      await loadInkSets();
      $('opt-ink').value = state.slots[0];
      renderSlots();
      renderTemps();
      document.dispatchEvent(new CustomEvent('bsg:inkcolours'));
      save();
    });
  }
  // What the Inks were before a sync, so Undo on its message puts every one of them back.
  function snapshotInks() {
    return structuredClone({ slots: state.slots, colours: state.colours, trays: state.trays, origins: state.origins, inkSets: state.inkSets, temps: state.temps, picked: state.picked });
  }
  function restoreInks(snap) {
    return editing(async () => {
      Object.assign(state, structuredClone(snap));
      $('opt-ink').value = state.slots[state.picked] || state.slots[0];
      renderSlots();
      renderTemps();
      document.dispatchEvent(new CustomEvent('bsg:inkcolours'));
      save();
      Kit.toast('The Inks are back as they were before the sync.', { tone: 'ok', ms: 3500 });
    });
  }
  // Sync side by side: what the project asks for and what the Ink Dispenser has, row by row, then
  // two plain choices. Answers 'use', 'keep' or null. With nothing different it answers 'use' at once.
  async function compareSync(printer, slots) {
    const now = P.slots(state.slots, state.colours).map((s, i) => ({ slot: s.slot, name: s.preset || s.name, short: s.short, colour: s.colour, type: P.inkType(state.inkSets[i], s.preset) }));
    const cmp = P.syncCompare(now, slots);
    if (!cmp.changes) return 'use';
    const swatch = (c) => el('span', { class: 'g-sync-sw' + (c ? '' : ' is-none'), style: c ? { background: c } : {} });
    const tone = { same: 'is-ok', new: 'is-info', colour: 'is-warn', preset: 'is-info', type: 'is-danger', gone: 'is-danger' };
    const rows = cmp.rows.map((r, i) => el('div', { class: 'g-sync-row', style: { '--i': String(i) }, dataset: { state: r.state } },
      el('span', { class: 'g-sync-side' }, r.project
        ? [el('span', { class: 'g-ink is-sm' + (darkInk(r.project.colour) ? ' is-dark' : ''), style: { '--c': r.project.colour || '#888' }, text: String(r.project.slot) }),
          el('span', { class: 'g-sync-k' }, el('b', { text: `Ink ${r.project.slot} ${r.project.short}` }), el('small', { text: r.project.type || 'Type unknown' }))]
        : [el('span', { class: 'g-ink is-sm is-empty', text: String(r.slot) }), el('span', { class: 'g-sync-k' }, el('b', { text: `Ink ${r.slot}` }), el('small', { text: 'Not in the project' }))]),
      el('span', { class: 'g-sync-arrow', 'aria-hidden': 'true' }, Kit.icon('arrow', 18)),
      el('span', { class: 'g-sync-side' }, r.loaded
        ? [swatch(r.loaded.colour), el('span', { class: 'g-sync-k' }, el('b', { text: `Tray ${r.loaded.label}` }), el('small', { text: [r.loaded.type, r.loaded.preset ? P.shortInk(r.loaded.preset) : ''].filter(Boolean).join(', ') || 'Ink' }))]
        : [swatch(''), el('span', { class: 'g-sync-k' }, el('b', { text: 'Nothing loaded' }), el('small', { text: 'No tray for this Ink' }))]),
      el('span', { class: `g-chip ${tone[r.state]}`, text: r.said }),
      el('small', { class: 'g-sync-line', text: r.line })));
    const change = cmp.changes === 1 ? 'One Ink changes' : `${cmp.changes} Inks change`;
    return Kit.dialog({ title: 'Match the project to the Ink Dispenser?', wide: true, dismissValue: null, body: (done) => [
      el('p', { class: 'g-cap g-sync-lede', text: `Read from ${printer.name || 'the printer'} just now. Nothing changes until you choose.` }),
      el('div', { class: 'g-sync-head', 'aria-hidden': 'true' }, el('span', { text: 'This project asks for' }), el('span'), el('span', { text: 'The printer has' })),
      el('div', { class: 'g-sync-rows', role: 'list', 'aria-label': 'Project and printer, side by side' }, ...rows),
      el('div', { class: 'g-sync-choices' },
        el('button', { type: 'button', class: 'g-sync-choice is-main', id: 'sync-use', onclick: () => done('use') },
          el('span', { class: 'g-sync-ch' }, Kit.icon('printer', 22), el('b', { text: 'Use what is loaded' })),
          el('small', { text: `${change} to match the trays. Undo on the next message puts it all back.` })),
        el('button', { type: 'button', class: 'g-sync-choice', id: 'sync-keep', onclick: () => done('keep') },
          el('span', { class: 'g-sync-ch' }, Kit.icon('folder', 22), el('b', { text: 'Keep the project\'s Inks' })),
          el('small', { text: 'Nothing changes here. Load the Inks the project asks for before you print.' }))),
    ], actions: [{ label: 'Cancel', value: null }] });
  }
  // Sync by itself: whenever a connected printer reports its Ink Dispenser, and again when that
  // report or the printer preset changes. Quiet unless the Inks actually change.
  let autoKey = '';
  async function autoSync() {
    if (!isFull() || !state.inks.length || syncing || writes > 0 || state.slicing) return;
    const p = (ui.device?.connectedPrinters?.() || []).find((x) => Array.isArray(x.status?.trays) && x.status.trays.length);
    if (!p) return;
    const slots = P.syncFromTrays(p.status.trays, state.inks, state.printer, state.inkIds);
    if (!slots) return;
    // The last report synced is kept between runs, so a restart or a preset change does not put
    // back Inks someone changed by hand since. Only a new report from the printer syncs again.
    const key = P.syncKey(p.id, state.printer, slots);
    if (key === autoKey) return;
    autoKey = key;
    let kept = '';
    try { kept = localStorage.getItem('bsg.inkSync.' + p.id) || ''; } catch { kept = ''; }
    if (kept === key) return;
    try { localStorage.setItem('bsg.inkSync.' + p.id, key); } catch { /* storage full or off */ }
    const same = slots.length === state.slots.length &&
      slots.every((s, i) => (s.preset || state.slots[0]) === state.slots[i] && (s.colour || undefined) === state.colours[i]);
    if (same) return;
    syncing = true;
    try {
      await applySync(slots);
      Kit.toast(`Inks synced from the Ink Dispenser on ${p.name || 'the printer'}.`, { ms: 3500 });
    } finally { syncing = false; }
  }
  document.addEventListener('bsg:printers', () => { autoSync().catch(() => {}); });
  document.addEventListener('bsg:presets', () => { autoSync().catch(() => {}); });
  $('btn-sync-ink').addEventListener('click', async () => {
    if (syncing) return;
    const button = $('btn-sync-ink');
    syncing = true; button.disabled = true; button.setAttribute('aria-busy', 'true');
    try {
      const { printer, connected } = await reportingPrinter();
      if (!printer) {
        Kit.toast(connected ? 'The connected printer has not reported its Ink Dispenser yet. Try again in a moment.'
          : 'No printer could be connected. Check that it is on and on this network, then sync again.', {
          tone: 'warn', action: { label: 'Open Device', icon: 'printer', run: () => ui.showWorkspace('device') },
        });
        return;
      }
      const slots = P.syncFromTrays(printer.status.trays, state.inks, state.printer, state.inkIds);
      if (!slots) { Kit.toast(`${printer.name || 'The printer'} has no loaded Ink this printer preset knows.`, { tone: 'warn' }); return; }
      // The project and the printer side by side first: nothing changes until a choice is made.
      const before = snapshotInks();
      const choice = await compareSync(printer, slots);
      if (choice !== 'use') return;
      await applySync(slots);
      try { localStorage.setItem('bsg.inkSync.' + printer.id, P.syncKey(printer.id, state.printer, slots)); } catch { /* storage full or off */ }
      const unknown = slots.filter((s) => !s.preset).length;
      Kit.toast(`Synced ${slots.length === 1 ? 'one Ink' : `${slots.length} Inks`} from ${printer.name || 'the printer'}.${unknown ? ` ${unknown} had no matching preset and kept the first Ink.` : ''}`,
        { ms: 8000, action: { label: 'Undo', icon: 'undo', run: () => restoreInks(before) } });
    } finally {
      syncing = false; button.disabled = false; button.removeAttribute('aria-busy');
    }
  });

  // ---------- Process card ----------
  function renderLayerChoices() {
    const box = $('opt-layer');
    const now = Number((box.querySelector('[aria-pressed=true]') || {}).dataset?.v || 0.2);
    const list = isFull() ? P.layerChoices(state.processes) : [0.08, 0.12, 0.16, 0.2, 0.28];
    box.textContent = '';
    for (const v of list) box.append(el('button', { type: 'button', dataset: { v: String(v) }, 'aria-pressed': String(Math.abs(v - now) < 1e-6), text: v.toFixed(2) }));
    layerText();
  }
  // The layer height also shows as a value at the right of its row, as on the board.
  function layerText() {
    const on = $('opt-layer').querySelector('[aria-pressed=true]');
    $('layer-text').textContent = on ? `${Number(on.dataset.v).toFixed(2)} mm` : '';
  }
  function pressLayer(v) {
    for (const b of $('opt-layer').querySelectorAll('button')) b.setAttribute('aria-pressed', String(Math.abs(Number(b.dataset.v) - Number(v)) < 1e-6));
    layerText();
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
    renderStartup();
    const changed = Object.keys(P.overrides(v, set)).length + Number(currentStartup() !== set.startupMode);
    const fromProject = state.project?.settings ? Object.keys(state.project.settings).filter((k) => k !== 'nozzle_volume_type').length : 0;
    const parts = [changed ? `${changed} changed` : '', fromProject ? `${fromProject} more from the project` : ''].filter(Boolean);
    $('all-settings-label').textContent = parts.length ? `All process settings, ${parts.join(', ')}` : 'All process settings';
    for (const fn of listeners) fn();
  }
  function change(key, value) {
    if (key === P.STARTUP.key) {
      if (!isFull() || state.slicing || !state.startupModes.includes(value)) { renderStartup(); return; }
      if (currentStartup() === value) return;
      state.values.startupMode = value;
      invalidateStartup();
      renderProcess();
      return;
    }
    const def = P.setting(key);
    const v = P.clampValue(def, value);
    if (v === null) return;
    ui.sessions?.changed();
    state.values[key] = def && def.kind === 'switch' ? P.normal(def, value) : v;
    renderProcess();
  }
  $('opt-layer').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b && isFull()) { pressLayer(b.dataset.v); change('layer_height', b.dataset.v); }
    else if (b) requestAnimationFrame(layerText);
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
  // A nozzle temperature saved in Calibration for this printer and Ink comes before the Ink preset's.
  function inkPreset(i) {
    const set = state.inkSets[i] || {};
    const own = window.BsgCalibration ? window.BsgCalibration.nozzle(state.printer, state.slots[i], state.calibration) : undefined;
    return { nozzle: own !== undefined ? own : P.first(set.nozzle_temperature), bed: P.first(set[P.plate(state.plate).temp]), ownNozzle: own !== undefined };
  }
  // Values saved in Calibration with "Use it for every print with this Ink", by printer and Ink preset.
  state.calibration = {};
  async function loadCalibration() {
    if (!api.calibration) return;
    try { const r = await api.calibration.list(); state.calibration = r && r.ok ? r.applied || {} : {}; } catch { state.calibration = {}; }
    if (isFull()) renderTemps();
  }
  loadCalibration();
  document.addEventListener('bsg:calibration', loadCalibration);
  function renderTemps() {
    if (!isFull()) { prov('nozzle_temperature'); prov('bed_temperature'); return; }
    const i = state.picked;
    const pre = inkPreset(i);
    const t = state.temps[i] || {};
    if (pre.nozzle !== undefined || t.nozzle) $('opt-ntemp').value = t.nozzle || pre.nozzle;
    if (pre.bed !== undefined || t.bed) $('opt-btemp').value = t.bed || pre.bed;
    prov('nozzle_temperature', NOZZLE, $('opt-ntemp').value, pre.nozzle, pre.ownNozzle ? 'your calibration' : 'the Ink preset');
    prov('bed_temperature', BED, $('opt-btemp').value, pre.bed, `the Ink preset for this plate`);
    renderInkUse();
    for (const fn of listeners) fn();
  }
  $('opt-ntemp').addEventListener('change', (e) => { if (!isFull()) return; (state.temps[state.picked] ||= {}).nozzle = P.clampValue(NOZZLE, e.target.value); renderTemps(); });
  $('opt-btemp').addEventListener('change', (e) => { if (!isFull()) return; (state.temps[state.picked] ||= {}).bed = P.clampValue(BED, e.target.value); renderTemps(); });
  // One value for each Ink slot, as the slicing library keeps them, when any slot was changed.
  // What every slice of this plate carries whatever the process: plate type, Ink heat and melody picks.
  function extraOverrides() {
    const cal = window.BsgCalibration ? window.BsgCalibration.overrides(state.printer, state.slots, state.inkSets, state.calibration) : {};
    // Machine G-code fields changed on the Machine G-code page for this printer.
    const gcode = ui.machineGcode ? ui.machineGcode.overrides(state.printer) : {};
    const out = { ...gcode, curr_bed_type: state.plate, ...cal, ...tempOverrides(), ...colourOverride(), ...flushOverrides() };
    // The kept melody picks; stages without a pick keep their usual tune.
    if (ui.melodies) { const m = ui.melodies.serialized(); if (m) out.phase_melodies = m; }
    return out;
  }
  // The Ink colours shown on the Ink card go into the slice, as Bambu Studio writes each Ink's colour,
  // so Preview, Send print and the printer's own screen show the same colours as Prepare.
  function colourOverride() {
    const value = P.colourSetting(state.slots, state.colours);
    return value ? { filament_colour: value } : {};
  }
  function tempOverrides() {
    const out = {};
    const pick = (field, presetOf, own) => {
      const changed = own || state.temps.some((t, i) => t && t[field] && P.normal(NOZZLE, t[field]) !== P.normal(NOZZLE, presetOf(i)));
      if (!changed) return null;
      return state.slots.map((_, i) => P.normal(NOZZLE, (state.temps[i] && state.temps[i][field]) || presetOf(i) || 0)).join(',');
    };
    // A calibrated nozzle temperature differs from the Ink preset's, so it always goes with the slice.
    const nozzle = pick('nozzle', (i) => inkPreset(i).nozzle, state.slots.some((_, i) => inkPreset(i).ownNozzle));
    if (nozzle) { out.nozzle_temperature = nozzle; out.nozzle_temperature_initial_layer = nozzle; }
    const bed = pick('bed', (i) => inkPreset(i).bed);
    if (bed) { const key = P.plate(state.plate).temp; out[key] = bed; out[`${key}_initial_layer`] = bed; }
    return out;
  }

  // ---------- All process settings: they open on the Process settings page ----------
  $('btn-all-settings').addEventListener('click', () => (ui.processDock ? ui.processDock.open() : ui.showWorkspace('process')));
  function resetSetting(key) {
    ui.sessions?.changed();
    if (key === P.STARTUP.key) return change(key, P.startupMode(state.processSet.startupMode, state.startupModes));
    state.values[key] = P.normal(P.setting(key), state.processSet[key]);
    renderProcess();
  }
  // What processpage.js reads and changes; it never keeps its own copy of the values.
  ui.prepareSettings = {
    info: () => ({ full: isFull(), startupModes: state.startupModes.slice(), slicing: state.slicing, process: state.choice || state.process, processLabel: findMine(state.choice) ? `${findMine(state.choice).name} (yours)` : state.process, base: state.process, mine: !!findMine(state.choice), values: state.values, preset: state.processSet,
      printer: state.printer, printerSet: state.printerSet, plate: state.plate, bed: state.bed, slots: state.slots.slice(), picked: state.picked }),
    processOptions: () => [...$('opt-process').options].map((o) => ({ value: o.value, label: o.textContent })),
    change, reset: resetSetting,
    chooseProcess: (name) => { $('opt-process').value = name; return editing(() => chooseProcess(name)); },
    presetSettings: (name) => choiceSettings(name),
    // Save as: your values become a preset of your own for this printer, picked at once.
    saveAs: (name) => editing(async () => {
      if (!api.presets || !api.presets.saveMine) return { ok: false, error: 'Presets of your own cannot be saved here.' };
      const base = state.process;
      const values = P.overrides(state.values, state.baseSet || state.processSet);
      const r = await api.presets.saveMine({ name, printer: state.printer, base, values, startupMode: currentStartup() });
      if (!r || !r.ok) return r || { ok: false, error: 'The preset was not saved.' };
      await loadMine();
      fill($('opt-process'), processChoices(), MINE + r.preset.name);
      await chooseProcess(MINE + r.preset.name);
      return r;
    }),
    suggestName() {
      const first = state.objects[0] ? String(state.objects[0].name).replace(/\.[^.]+$/, '') : 'My';
      const printer = state.printer.replace(/^Bambu Lab /, '').replace(/ \d+(\.\d+)? nozzle$/, '');
      return `${first} process @${printer || 'printer'}`.slice(0, 80);
    },
    inkTemps: () => ({ nozzle: $('opt-ntemp').value, bed: $('opt-btemp').value, preset: inkPreset(state.picked), changed: { ...(state.temps[state.picked] || {}) } }),
    setInkTemp: (field, v) => { const box = field === 'nozzle' ? $('opt-ntemp') : $('opt-btemp'); box.value = v; box.dispatchEvent(new Event('change', { bubbles: true })); },
    onChange: (fn) => listeners.push(fn),
  };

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
  // The selected object's Ink chip belongs to the plate, which knows each object's Ink.
  function renderSelected() {
    if (ui.plate?.renderSelected) ui.plate.renderSelected();
    else {
      const slot = P.slots(state.slots, state.colours)[0];
      const chip = $('sel-ink');
      chip.firstElementChild.style.background = slot.colour;
      chip.lastElementChild.textContent = slot.preset ? `Ink 1, ${slot.name}` : 'Ink 1';
    }
    renderPlateLabel();
  }
  $('btn-obj-menu').addEventListener('click', (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const o = state.objects.find((x) => x.id === state.selected);
    Kit.menu(r.left, r.bottom + 4, [
      { label: 'Change Ink', disabled: !o, run: () => { const c = $('sel-ink').getBoundingClientRect(); if (ui.plate?.inkMenu) ui.plate.inkMenu(c.left, c.bottom); } },
      { label: o && o.shown === false ? 'Show in the 3D view' : 'Hide in the 3D view', run: () => o && toggleShown(o.id) },
      { label: 'Look at it from the top', run: () => ui.prepareView && ui.prepareView.topView() },
      { sep: true },
      { label: 'Centre on plate', key: 'Ctrl+Shift+C', disabled: !o, run: () => ui.plate && ui.plate.centre() },
      { label: 'Duplicate', key: 'Ctrl+D', disabled: !o, run: () => ui.plate && ui.plate.duplicate() },
      { label: 'Delete', key: 'Delete', disabled: !o, run: () => ui.plate && ui.plate.remove() },
      ...(ui.plate ? ui.plate.others().map((p) => ({ label: `Move to plate ${p.number}`, disabled: !o, run: () => ui.plate.moveTo(p.id) })) : []),
      { label: 'Move to a new plate', disabled: !o || !ui.plate, run: () => ui.plate && ui.plate.moveTo('new') },
      { label: 'Split to parts', disabled: !o || !ui.plate?.split, run: () => ui.plate.split() },
      { label: 'Add modifier', disabled: !o || !ui.plate?.parts, run: () => ui.plate.parts('modifier') },
      { label: 'Parts and modifiers', disabled: !o || !ui.plate?.parts, run: () => ui.plate.parts() },
      { label: 'Export as STL', disabled: !o || !ui.plate?.exportStl, run: () => ui.plate.exportStl() },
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
    renderStartup();
    state.remote = where && where.kind !== 'local' ? where : null;
    $('slice-card').hidden = false;
    $('slice-card').classList.remove('is-done', 'is-failed');
    $('slice-notes').hidden = true;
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
    if (info.flush) state.flush.last = F.summary(info.flush);
    renderStartup();
    if ((info.startupMode || 'normal') !== currentStartup()) {
      invalidateStartup();
      Kit.toast('Print preparation changed. Slice again before sending.', { tone: 'warn' });
      return;
    }
    // Random melody stages roll a new tune for the next slice.
    if (ui.melodies && ui.melodies.afterSlice) ui.melodies.afterSlice().catch(() => {});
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
    renderNotes(info.notes || [], info.block || '');
    $('slice-actions').hidden = false;
    // Bambu Studio keeps Print off for a slice it would not send (lib/slicenotes.js blocks()).
    for (const id of ['btn-prep-print', 'btn-res-print']) {
      $(id).disabled = !!info.block;
      $(id).title = info.block || '';
    }
    if (!info.background) $('btn-res-preview').focus();
    renderPlateLine();
  }
  function renderNotes(notes, block) {
    const box = $('slice-notes');
    const list = $('slice-notes-list');
    list.textContent = '';
    box.hidden = !notes.length;
    box.classList.toggle('is-blocked', !!block);
    if (!notes.length) return;
    $('slice-notes-head').textContent = block ? 'Print plate stays off until these are fixed' : window.BsgSliceNotes.headline(notes);
    notes.slice(0, 8).forEach((n, i) => {
      const li = document.createElement('li');
      li.className = `is-${n.level}`;
      li.textContent = n.text;
      li.style.animationDelay = `${0.35 + i * 0.08}s`;
      list.appendChild(li);
    });
    if (notes.length > 8) {
      const li = document.createElement('li');
      li.textContent = `${notes.length - 8} more in Problems.`;
      list.appendChild(li);
    }
  }
  function sliceFailed() {
    $('slice-notes').hidden = true;
    state.slicing = false;
    renderStartup();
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
  let savedPrinter = false;
  ui.preparePanel = {
    // Remove Ink n, or merge it into Ink into, as Bambu Studio deletes or merges a filament.
    removeInk: (n, into) => removeSlot(n, into),
    stageLayout, stageProject,
    async firstPrinter(owned) {
      if (!isFull() || savedPrinter) return;
      const name = window.BsgFirstStart.firstPreset(owned, state.printers);
      if (name && name !== state.printer) {
        try { await choosePrinter(name); }
        catch { Kit.toast('The printer presets could not be read.', { error: true }); }
      } else if (name) save();
    },
    pending: () => writes > 0,
    // Preset definitions and saved user presets are shared. A tab owns its selections and edits.
    snapshotProject() {
      const fields = ['processes', 'inks', 'inkIds', 'printer', 'process', 'choice', 'slots', 'colours', 'trays', 'picked', 'plate',
        'printerSet', 'processSet', 'baseSet', 'inkSets', 'values', 'temps', 'lastResult', 'bed', 'project',
        'startupModes', 'offeredModes', 'customStart'];
      const data = structuredClone(Object.fromEntries(fields.map((key) => [key, state[key]])));
      return { data, note: $('printer-note').textContent };
    },
    restoreProject(saved) {
      state.slicing = false;
      state.remote = null;
      Object.assign(state, { project: null }, structuredClone(saved.data));
      $('printer-note').textContent = saved.note;
      $('opt-plate').value = state.plate;
      if (isFull()) {
        showPrinter();
        fill($('opt-process'), processChoices(), state.choice);
        fill($('opt-ink'), state.inks.map(({ name }) => ({ value: name, label: name })), state.slots[state.picked]);
        renderLayerChoices();
        renderProcess();
      }
      renderSlots();
      renderTemps();
      renderPlateLabel();
      $('slice-card').hidden = true;
      $('btn-prep-print').disabled = !state.lastResult;
    },
    mode: () => state.mode,
    startupMode: currentStartup,
    // The options for one slice: the walls-only engine's own, plus the full engine's presets and changes.
    sliceOptions(base) {
      const opts = P.wallsOnlyOptions(base);
      if (!isFull()) return opts;
      opts.startupMode = currentStartup();
      opts.presets = { vendor: state.vendor, printer: state.printer, process: state.process, inks: P.sliceInks(state.slots) };
      opts.overrides = { ...P.overrides(state.values, state.baseSet || state.processSet), ...extraOverrides() };
      if (state.project?.settings) opts.projectSettings = { ...state.project.settings };
      return opts;
    },
    // The same slice with another process preset in place of your values, for Compare to preset:
    // a printer preset as it is, or one of your own (its base and its kept values).
    async estimateOptions(base, choice) {
      const opts = this.sliceOptions(base);
      if (!isFull() || choice == null) return opts;
      const u = findMine(choice);
      opts.startupMode = P.startupMode(u?.startupMode, state.startupModes);
      opts.presets = { ...opts.presets, process: u ? u.base : choice };
      opts.overrides = { ...(u ? u.values : {}), ...extraOverrides() };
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
      renderInkUse();
      ui.inkMap?.render();
    },
    sliceStart, sliceDone, sliceFailed,
    clearResult() { state.lastResult = null; $('btn-prep-print').disabled = true; $('btn-res-print').disabled = true; renderPlateLine(); },
    // The Ink slots set up now, for colour painting: [{ slot, name, short, colour }].
    inks: () => P.slots(state.slots, state.colours),
    // The tray each Ink slot was synced from (A1, A3 ...), or '' for an Ink picked by hand.
    trays: () => state.slots.map((_, i) => state.trays[i] || ''),
    // Everything the Ink map page draws: each Ink with its type, where it came from and its tray,
    // and the printer preset it slices for. The page reads this; it keeps no copy of its own.
    inkMap: () => ({
      full: isFull(), printer: state.printer,
      inks: P.slots(state.slots, state.colours).map((s, i) => ({ ...s, dark: darkInk(s.colour), type: P.inkType(state.inkSets[i], s.preset),
        origin: P.inkOrigin((state.origins || [])[i], state.trays[i]), tray: state.trays[i] || '' })),
      picked: state.picked,
      nozzles: isFull() ? P.nozzleSides({ set: state.printerSet, printer: (ui.device?.connectedPrinters?.() || [])[0] || null,
        inks: state.slots.map((_, i) => ({ slot: i + 1, nozzle: ui.plate?.canGroup?.() ? ui.plate.inkNozzle(i + 1) : 0 })), Models: window.BsgPrinterModels }) : null,
    }),
    removeInk: (n, into = 0) => removeSlot(n, into),
    // The Ink's menu (Edit, Pick another, Edit colour, Remove, Merge with) opened from another page.
    inkMenu: (i, x, y) => slotMenu(i, x, y),
    openPicker: (i) => pickInk(i),
    openFlush: () => openFlush(),
    editInk: (i) => editInk(i),
    pickInk(i) { if (i >= 0 && i < state.slots.length) { state.picked = i; if (isFull()) $('opt-ink').value = state.slots[i]; renderSlots(); renderTemps(); } },
    syncInks: () => $('btn-sync-ink').click(),
    // A colour chosen in the colour picker for one Ink slot; '' goes back to the default colour.
    setColour(i, hex) {
      if (!(i >= 0 && i < state.slots.length)) return false;
      ui.sessions?.changed();
      state.colours[i] = hex || undefined;
      renderSlots();
      document.dispatchEvent(new CustomEvent('bsg:inkcolours'));
      return true;
    },
    // The profiles this project uses, for Publish to a forge: the presets by name and the process
    // values changed from the preset, as Bambu Studio keeps a user preset.
    profiles: () => ({
      printer: state.printer, process: state.process,
      changes: isFull() ? P.overrides(state.values, state.baseSet || state.processSet) : {},
      inks: P.slots(state.slots, state.colours).filter((s) => s.preset).map((s) => ({ name: s.preset, colour: s.colour || '' })),
    }),
    state: () => ({ mode: state.mode, startupMode: currentStartup(), startupModes: state.startupModes.slice(), error: state.error || '', vendor: state.vendor, printers: state.printers.map((x) => x.name), printer: state.printer, process: state.process, slots: [...state.slots], plate: state.plate, values: { ...state.values } }),
  };

  // ---------- Start ----------
  setMode('walls-only');
  renderSlots();
  renderObjects();
  renderPlateLine();
  ui.preparePanel.ready = ui.ready.then(async (prefs) => {
    renderPlateLabel();
    let s = null;
    try { s = await api.slicer.state(); } catch { s = null; }
    if (!s || !s.available) { setMode('walls-only'); return; }
    setMode('full', s);
    renderLayerChoices();
    await loadMine();
    if (!(await loadPrinters())) return;
    const sel = s.selection || {};
    savedPrinter = state.printers.some((p) => p.name === sel.printer);
    const start = savedPrinter ? sel.printer : window.BsgFirstStart.firstPreset(prefs?.ownedPrinters, state.printers) || s.defaultPrinter;
    // A provisional choice must not become the saved printer if first start is abandoned.
    await choosePrinter(start, { keep: savedPrinter ? sel : {}, persist: savedPrinter || !!prefs?.firstStartDone });
    document.dispatchEvent(new CustomEvent('bsg:presets'));
    await followConnected();
    await autoSync();
  }).catch((err) => {
    // Something in the presets went wrong: keep the walls-only fields working and say so.
    state.error = String(err && err.message || err);
    setMode('walls-only');
    Kit.toast('The printer presets could not be read, so Prepare uses the walls-only engine.', { error: true });
  });
})();
