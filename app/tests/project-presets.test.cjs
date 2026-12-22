// Tests that a Bambu Studio project slices with what Bambu Studio itself would use when it opens
// the same file: the named presets, an older Ink name renamed for the printer, and only the
// settings the project lists as changed, sent before the changes made in Prepare.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { zip } = require('../zip.cjs');
const { projectPresets, mapInkNames, splitKeys, projectSettingArgs } = require('../project-presets.cjs');
const { projectToStl } = require('../project-meshes.cjs');
const { sliceArgs, inkRenames } = require('../slicer.cjs');
const { jobSettings, argsFileText } = require('../destinations/job.cjs');
const vm = require('node:vm');
const P = require('../ui/lib/prepare.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-project-presets-'));

// The settings part of a project saved by Bambu Studio for a P1S with an X1C Ink preset name,
// as an older Bambu Studio saves it: one changed process key, one changed Ink key per slot,
// one changed printer key, and many values that only repeat the system presets.
const SETTINGS = {
  printer_settings_id: 'Bambu Lab P1S 0.4 nozzle',
  print_settings_id: '0.20mm Standard @BBL X1C',
  filament_settings_id: ['Bambu PLA Matte @BBL X1C', 'Bambu PLA Matte @BBL X1C'],
  curr_bed_type: 'Textured PEI Plate',
  version: '01.10.02.73',
  different_settings_to_system: ['sparse_infill_density;wall_loops', 'nozzle_temperature', '', 'machine_start_gcode;inherits'],
  sparse_infill_density: '25%', wall_loops: '3', nozzle_temperature: ['225', '220'],
  machine_start_gcode: 'G28 ; home\nM104 S220',
  outer_wall_speed: '200', layer_height: '0.2', inherits: '',
  printable_area: ['0x0', '256x0', '256x256', '0x256'],
};

test('a project names its presets and only the settings it changed from them', () => {
  const p = projectPresets(SETTINGS);
  assert.equal(p.printer, 'Bambu Lab P1S 0.4 nozzle');
  assert.equal(p.process, '0.20mm Standard @BBL X1C');
  assert.deepEqual(p.inks, ['Bambu PLA Matte @BBL X1C', 'Bambu PLA Matte @BBL X1C']);
  assert.equal(p.plate, 'Textured PEI Plate');
  // Values that repeat a preset (outer_wall_speed, layer_height) are not changes: Bambu Studio
  // takes them from the system preset as it ships now, and so does Prepare.
  assert.deepEqual(p.changed, {
    sparse_infill_density: '25%', wall_loops: '3', nozzle_temperature: ['225', '220'], machine_start_gcode: 'G28 ; home\nM104 S220',
  });
  assert.deepEqual(projectPresets({ ...SETTINGS, different_settings_to_system: ['', '', '', ''] }).changed, {});
  assert.equal(projectPresets({ printable_area: SETTINGS.printable_area }), null);
  assert.equal(projectPresets(null), null);
  assert.deepEqual(splitKeys('a_b;"c_d"; Bad;e;'), ['a_b', 'c_d', 'e']);
});

test('an older Ink preset name is renamed for the printer as Bambu Studio renames it', () => {
  const dir = tmp();
  const folder = path.join(dir, 'profiles', 'BBL', 'filament');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'filament_name_map.json'), JSON.stringify({
    'Bambu Lab P1S 0.4 nozzle': { 'Bambu PLA Matte @BBL X1C': 'Bambu PLA Matte @BBL P1S 0.4 nozzle' },
  }));
  const map = inkRenames(dir, 'BBL', 'Bambu Lab P1S 0.4 nozzle');
  assert.deepEqual(map, { 'Bambu PLA Matte @BBL X1C': 'Bambu PLA Matte @BBL P1S 0.4 nozzle' });
  assert.deepEqual(inkRenames(dir, '../..', 'Bambu Lab P1S 0.4 nozzle'), map, 'a vendor name never leaves the profiles folder');
  assert.deepEqual(inkRenames(dir, 'BBL', 'Bambu Lab A1 0.4 nozzle'), {});
  assert.deepEqual(mapInkNames({ 'Bambu Lab P1S 0.4 nozzle': map }, 'Bambu Lab P1S 0.4 nozzle', ['Bambu PLA Matte @BBL X1C', 'Other']),
    ['Bambu PLA Matte @BBL P1S 0.4 nozzle', 'Other']);
});

test('the slice of a project carries the same presets and changes as Bambu Studio, before the changes made here', () => {
  const p = projectPresets(SETTINGS);
  const inks = mapInkNames({ [p.printer]: { 'Bambu PLA Matte @BBL X1C': 'Bambu PLA Matte @BBL P1S 0.4 nozzle' } }, p.printer, p.inks);
  const args = sliceArgs('/res', 'plate.bsgp', 'out.gcode', { printer: p.printer, process: p.process, inks },
    { projectSettings: p.changed, overrides: { curr_bed_type: 'Textured PEI Plate', wall_loops: '4' } });
  const at = (flag) => args.flatMap((a, i) => (a === flag ? [args[i + 1]] : []));
  assert.deepEqual(at('--printer'), ['Bambu Lab P1S 0.4 nozzle']);
  assert.deepEqual(at('--process'), ['0.20mm Standard @BBL X1C']);
  assert.deepEqual(at('--filament'), ['Bambu PLA Matte @BBL P1S 0.4 nozzle', 'Bambu PLA Matte @BBL P1S 0.4 nozzle']);
  assert.deepEqual(at('--set-json'), [
    'sparse_infill_density="25%"', 'wall_loops="3"', 'nozzle_temperature=["225","220"]', 'machine_start_gcode="G28 ; home\\nM104 S220"',
  ]);
  // A change made in Prepare comes after the project's, so it wins, as it does in Bambu Studio.
  assert.ok(args.lastIndexOf('--set-json') < args.indexOf('--set'));
  assert.deepEqual(at('--set'), ['curr_bed_type=Textured PEI Plate', 'wall_loops=4']);
  // Nothing that is not a setting name or text is sent.
  assert.deepEqual(projectSettingArgs({ 'bad key': '1', ok_key: 2, list: ['a', 3], good: ['a', 'b'] }), ['--set-json', 'good=["a","b"]']);
});

test('a slice sent to another machine keeps the project changes, one argument per line', () => {
  const settings = jobSettings({ printer: 'Bambu Lab P1S 0.4 nozzle' }, { projectSettings: { machine_start_gcode: 'G28\nM104 S220', wall_loops: '3' } });
  assert.deepEqual(settings.projectSettings, { machine_start_gcode: 'G28\nM104 S220', wall_loops: '3' });
  const text = argsFileText({ model: 'm.bsgp', out: 'o.gcode', resources: 'r', settings });
  const lines = text.trim().split('\n');
  assert.ok(lines.includes('machine_start_gcode="G28\\nM104 S220"'), 'G-code lines stay on one argument line');
  assert.equal(lines[lines.indexOf('machine_start_gcode="G28\\nM104 S220"') - 1], '--set-json');
});

test('opening a Bambu Studio project in Prepare brings its presets, a Glass layout keeps its own', () => {
  const dir = tmp(), file = path.join(dir, 'Bambu.3mf');
  fs.writeFileSync(file, zip([
    ['3D/3dmodel.model', '<model><resources><object id="1"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="2" y="0" z="0"/><vertex x="0" y="4" z="1"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object></resources><build><item objectid="1"/></build></model>'],
    ['Metadata/project_settings.config', JSON.stringify(SETTINGS)],
  ]));
  const plates = projectToStl(file, path.join(dir, 'out'));
  assert.equal(plates.presets.printer, 'Bambu Lab P1S 0.4 nozzle');
  assert.deepEqual(Object.keys(plates.presets.changed), ['sparse_infill_density', 'wall_loops', 'nozzle_temperature', 'machine_start_gcode']);
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  assert.match(read('project-meshes.cjs'), /presets: plates\.layout \? undefined : plates\.presets/);
  assert.match(read('ui/app.js'), /r\.presets \? await ui\.preparePanel\.stageProject\(r\.presets\)/);
  // Prepare sends the project changes with each slice until a preset is changed by hand.
  const panel = read('ui/preparepanel.js');
  assert.match(panel, /if \(state\.project\?\.settings\) opts\.projectSettings = \{ \.\.\.state\.project\.settings \};/);
  assert.match(panel, /async function chooseProcess\(name, \{ save: keep = true \} = \{\}\) \{\n    state\.project = null;/);
  assert.match(panel, /async function loadInkSets\(\) \{\n    state\.project = null;/);
});

// stageProject from the Prepare panel, run on its own with stand-ins for the page.
function stage(profilesAnswer) {
  const state = { printers: [{ name: 'Bambu Lab P1S 0.4 nozzle' }, { name: 'Bambu Lab A1 0.4 nozzle' }], values: { startupMode: 'normal' }, printer: 'Bambu Lab A1 0.4 nozzle', vendor: 'BBL', project: null };
  const source = fs.readFileSync(path.join(__dirname, '../ui/preparepanel.js'), 'utf8');
  const start = source.indexOf('  async function stageProject(');
  const end = source.indexOf('  function save()', start);
  assert.ok(start > 0 && end > start);
  const noop = () => {};
  const toasts = [];
  const plate = {};
  const fn = vm.runInNewContext('(' + source.slice(start, end).trim() + ')', {
    state, P, $: (id) => (id === 'opt-plate' ? plate : {}), isFull: () => true, fill: noop, processChoices: noop,
    renderLayerChoices: noop, renderSlots: noop, renderProcess: noop, renderTemps: noop, renderPlateLabel: noop,
    applyPrinterSet: noop, checkStartupSupport: noop, showPrinter: noop, Kit: { toast: (t) => toasts.push(t) },
    api: { slicer: { profiles: async () => profilesAnswer } },
    presetSettings: async (kind) => ({ printer: { printable_area: ['0x0', '256x0', '256x256', '0x256'] }, process: { layer_height: '0.2', sparse_infill_density: '15%', wall_loops: '2' }, ink: { filament_type: ['PLA'] } })[kind],
  });
  return { fn, state, toasts };
}

test('Prepare opens a Bambu Studio project on its presets, its renamed Ink and its changes', async () => {
  const answer = { ok: true, printer: 'Bambu Lab P1S 0.4 nozzle', default_process: '0.20mm Standard @BBL X1C', default_filament: 'Bambu PLA Basic @BBL X1C',
    processes: [{ name: '0.20mm Standard @BBL X1C', layer_height: 0.2 }], filaments: [{ name: 'Bambu PLA Matte @BBL P1S 0.4 nozzle' }, { name: 'Bambu PLA Basic @BBL X1C' }],
    ink_renames: { 'Bambu PLA Matte @BBL X1C': 'Bambu PLA Matte @BBL P1S 0.4 nozzle' } };
  const { fn, state, toasts } = stage(answer);
  const apply = await fn(projectPresets(SETTINGS));
  assert.equal(state.printer, 'Bambu Lab A1 0.4 nozzle', 'nothing changes before the project is checked');
  apply();
  assert.equal(state.printer, 'Bambu Lab P1S 0.4 nozzle');
  assert.equal(state.process, '0.20mm Standard @BBL X1C');
  assert.deepEqual([...state.slots], ['Bambu PLA Matte @BBL P1S 0.4 nozzle', 'Bambu PLA Matte @BBL P1S 0.4 nozzle']);
  assert.equal(state.plate, 'Textured PEI Plate');
  // Process settings the panel shows read as changed there; the rest go with each slice.
  assert.equal(state.values.sparse_infill_density, '25%');
  assert.equal(state.values.wall_loops, '3');
  assert.deepEqual(Object.keys(state.project.settings), ['nozzle_temperature', 'machine_start_gcode']);
  assert.equal(toasts.length, 0);

  const missing = stage({ ...answer, processes: [{ name: 'Other', layer_height: 0.2 }], default_process: 'Other' });
  (await missing.fn(projectPresets(SETTINGS)))();
  assert.equal(missing.state.process, 'Other');
  assert.match(missing.toasts[0], /its process 0\.20mm Standard @BBL X1C is not here, so Other is used/);

  const elsewhere = stage(answer);
  (await elsewhere.fn({ ...projectPresets(SETTINGS), printer: 'Unknown printer' }))();
  assert.equal(elsewhere.state.printer, 'Bambu Lab A1 0.4 nozzle');
  assert.match(elsewhere.toasts[0], /made for Unknown printer, which has no preset here/);
});

test('the project\'s nozzle flow types go with its changes, so each nozzle takes its own column', () => {
  const flow = ['High Flow', 'Standard'];
  assert.deepEqual(projectPresets({ ...SETTINGS, nozzle_volume_type: flow }).changed.nozzle_volume_type, flow);
  assert.equal('nozzle_volume_type' in projectPresets({ ...SETTINGS, nozzle_volume_type: ['Standard', 'Standard'] }).changed, false);
});
