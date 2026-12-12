// Prepare: the preset reader, the panel's arithmetic and wording, the page's parts, and
// the full slicing engine's presets and changed settings reaching the engine.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createProfileBook, WANTED } = require('../profiles.cjs');
const P = require('../ui/lib/prepare.js');
const View = require('../ui/lib/gcodeview.js');
const { parseGcode } = require('../gcode-reader.cjs');
const { makeGcode } = require('./make-gcode.cjs');

const RES = path.join(__dirname, 'fixtures', 'slicer-resources');
const html = fs.readFileSync(path.join(__dirname, '..', 'ui', 'index.html'), 'utf8');
const prepareHtml = html.slice(html.indexOf('<section id="ws-prepare"'), html.indexOf('<section id="ws-preview"'));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-prepare-'));

// ---------- Preset reader ----------
test('a process preset is read with everything it inherits', () => {
  const book = createProfileBook(RES);
  const r = book.settings({ kind: 'process', name: '0.20mm Standard @BBL X1C' });
  assert.equal(r.ok, true);
  assert.equal(r.settings.layer_height, '0.2');
  assert.equal(r.settings.sparse_infill_density, '15%');
  assert.equal(r.settings.wall_loops, '2');
  // From the preset itself, on top of what it inherits.
  assert.deepEqual(r.settings.outer_wall_speed, ['200', '350']);
  // Only the settings Prepare uses come back.
  for (const key of Object.keys(r.settings)) assert.ok(WANTED.process.includes(key), key);
  const fine = book.settings({ kind: 'process', name: '0.08mm Extra Fine @BBL X1C' });
  assert.equal(fine.settings.layer_height, '0.08');
});

test('Ink and printer presets give temperatures, bed and nozzle', () => {
  const book = createProfileBook(RES);
  const ink = book.settings({ kind: 'ink', name: 'Bambu PETG HF @BBL X1C' });
  assert.equal(ink.ok, true);
  assert.ok(Number(P.first(ink.settings.nozzle_temperature)) >= 230);
  assert.ok(P.first(ink.settings.textured_plate_temp));
  const printer = book.settings({ kind: 'printer', name: 'Bambu Lab A1 mini 0.4 nozzle' });
  assert.deepEqual(P.bedSize(printer.settings.printable_area), { x: 180, y: 180 });
  assert.equal(P.first(printer.settings.nozzle_diameter), '0.4');
});

test('the preset reader refuses odd names, unknown kinds and files outside the vendor folder', () => {
  const book = createProfileBook(RES);
  assert.equal(book.settings({ kind: 'ink', name: 'Not a preset' }).ok, false);
  assert.match(book.settings({ kind: 'ink', name: 'Not a preset' }).error, /no Ink preset/);
  assert.equal(book.settings({ kind: 'gcode', name: 'x' }).ok, false);
  assert.equal(book.settings({ vendor: '../BBL', kind: 'ink', name: 'x' }).ok, false);
  assert.equal(book.settings({ kind: 'ink', name: 'a\nb' }).ok, false);
  assert.match(book.settings({ vendor: 'Nobody', kind: 'ink', name: 'x' }).error, /not installed/);
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'profiles', 'V'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'secret.json'), '{"layer_height":"9"}');
  fs.writeFileSync(path.join(dir, 'profiles', 'V.json'), JSON.stringify({ process_list: [{ name: 'Sneaky', sub_path: '../../secret.json' }] }));
  const r = createProfileBook(dir).settings({ vendor: 'V', kind: 'process', name: 'Sneaky' });
  assert.equal(r.ok, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a preset that inherits itself is stopped', () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'profiles', 'V', 'process'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'profiles', 'V', 'process', 'a.json'), JSON.stringify({ name: 'A', inherits: 'A' }));
  fs.writeFileSync(path.join(dir, 'profiles', 'V.json'), JSON.stringify({ process_list: [{ name: 'A', sub_path: 'process/a.json' }] }));
  const r = createProfileBook(dir).settings({ vendor: 'V', kind: 'process', name: 'A' });
  assert.equal(r.ok, false);
  assert.match(r.error, /too deeply/);
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------- Panel arithmetic and wording ----------
test('every setting Prepare shows is one the preset reader brings back', () => {
  for (const def of P.SETTINGS) {
    assert.ok(WANTED.process.includes(def.key), def.key);
    if (def.kind === 'choice') assert.ok(def.choices.length > 1, def.key);
  }
  for (const key of P.ON_CARD) assert.ok(P.setting(key), key);
  for (const p of P.PLATES) assert.ok(WANTED.ink.includes(p.temp), p.temp);
});

test('values compare in the slicing library\'s own form', () => {
  const pct = P.setting('sparse_infill_density');
  assert.equal(P.normal(pct, '15%'), '15%');
  assert.equal(P.normal(pct, 15), '15%');
  assert.equal(P.normal(P.setting('layer_height'), '0.20'), '0.2');
  assert.equal(P.normal(P.setting('outer_wall_speed'), ['200', '350']), '200');
  assert.equal(P.normal(P.setting('enable_support'), true), '1');
  assert.equal(P.normal(P.setting('enable_support'), '0'), '0');
  assert.equal(P.display(P.setting('enable_support'), '1'), 'On');
  assert.equal(P.display(P.setting('support_type'), 'tree(auto)'), 'Tree (auto)');
  assert.equal(P.display(P.setting('layer_height'), '0.2'), '0.2 mm');
  assert.equal(P.display(P.setting('support_threshold_angle'), '30'), '30°');
  assert.equal(P.display(P.setting('brim_type'), undefined), 'Not set');
});

test('provenance says whether a value is the preset\'s or was changed', () => {
  const def = P.setting('sparse_infill_density');
  assert.deepEqual(P.provenance(def, '15%', '15%'), { changed: false, text: 'Default from the process preset' });
  assert.deepEqual(P.provenance(def, '25', '15%'), { changed: true, text: 'Changed. Preset value 15%' });
  assert.equal(P.provenance(P.setting('wall_loops'), '3', '2').text, 'Changed. Preset value 2');
  assert.equal(P.provenance(def, '25%', undefined).text, 'Set here');
  assert.equal(P.provenance({ kind: 'int', unit: '°C' }, '220', ['220', '220'], 'the Ink preset').text, 'Default from the Ink preset');
});

test('only changed settings go to the engine, in its own form', () => {
  const preset = { layer_height: '0.2', sparse_infill_density: '15%', wall_loops: '2', enable_support: '0' };
  assert.deepEqual(P.overrides({ layer_height: '0.20', sparse_infill_density: '15', wall_loops: '2', enable_support: '0' }, preset), {});
  assert.deepEqual(P.overrides({ layer_height: '0.16', sparse_infill_density: '25', wall_loops: 3, enable_support: '1', made_up: 'x' }, preset),
    { layer_height: '0.16', sparse_infill_density: '25%', wall_loops: '3', enable_support: '1' });
});

test('typed numbers are kept inside each setting\'s range', () => {
  assert.equal(P.clampValue(P.setting('wall_loops'), '-3'), '0');
  assert.equal(P.clampValue(P.setting('wall_loops'), '2.6'), '3');
  assert.equal(P.clampValue(P.setting('sparse_infill_density'), '140'), '100%');
  assert.equal(P.clampValue(P.setting('layer_height'), 'abc'), null);
  assert.equal(P.clampValue(P.setting('seam_position'), 'back'), 'back');
});

test('plate, bed and layer wording', () => {
  assert.equal(P.plateLabel('Cool Plate', { x: 256, y: 256 }), 'Cool plate, 256 x 256 mm');
  assert.equal(P.plateLabel('Nonsense', null), 'Textured PEI plate');
  assert.deepEqual(P.bedSize(['0x0', '350x0', '350x320', '0x320']), { x: 350, y: 320 });
  assert.equal(P.bedSize([]), null);
  const procs = [{ name: '0.20mm Strength @X', layer_height: 0.2 }, { name: '0.20mm Standard @X', layer_height: 0.2 }, { name: '0.08mm Extra Fine @X', layer_height: 0.08 }];
  assert.deepEqual(P.layerChoices(procs), [0.08, 0.2]);
  assert.deepEqual(P.layerChoices([]), [0.08, 0.12, 0.16, 0.2, 0.28]);
  assert.equal(P.processForLayer(procs, 0.2), '0.20mm Standard @X');
  assert.equal(P.processForLayer(procs, 0.3), null);
  assert.deepEqual(P.processOptions(procs).map((o) => o.value), ['0.08mm Extra Fine @X', '0.20mm Standard @X', '0.20mm Strength @X']);
});

test('Ink slots, objects and the steps of a slice', () => {
  const s = P.slots(['Bambu PLA Basic @BBL X1C', 'Bambu PETG HF @BBL X1C']);
  assert.deepEqual(s.map((x) => [x.slot, x.name]), [[1, 'Bambu PLA Basic'], [2, 'Bambu PETG HF']]);
  assert.equal(P.slots([])[0].name, 'Slot 1');
  assert.equal(s[0].colour, View.inkColor(null, 0), 'slot colours match Preview');
  const rows = P.objectRows([{ id: 1, name: 'bracket.stl', size: [40, 22.5, 12] }, { id: 2, name: 'hinge.stl', shown: false }], (t) => t.includes('b'));
  assert.deepEqual(rows, [{ id: 1, name: 'bracket.stl', shown: true, sub: '40 x 22.5 x 12 mm' }]);
  assert.equal(P.countLine(1), '1 object');
  assert.equal(P.countLine(3), '3 objects');
  assert.equal(P.stepIndex('Generating perimeters', 35), 1);
  assert.equal(P.stepIndex('Generating support material', 78), 2);
  assert.equal(P.stepIndex('Exporting G-code', 94), 3);
  assert.equal(P.stepIndex('', 70), 2);
});

test('the result card reads the sliced file the way Preview does', () => {
  const data = parseGcode(makeGcode({ layers: 30 }).text);
  const r = P.result(View.summary(data), data.layers.length);
  assert.equal(r.layers, '30');
  assert.equal(r.time, View.summary(data).time);
  assert.match(r.grams, /g$/);
  assert.match(r.metres, /m$/);
  assert.equal(P.result(null), null);
  assert.deepEqual(P.wallsOnlyOptions({ layerHeight: '0.2', firstLayer: '0.2', speed: '60', nozzleTemp: '220', bedTemp: '55', nozzle: '0.4', bed: '256' }),
    { layerHeight: 0.2, firstLayer: '0.2', speed: '60', nozzleTemp: '220', bedTemp: '55', nozzle: '0.4', bed: 256 });
});

// ---------- The page ----------
test('no two parts of the window share an id', () => {
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const twice = ids.filter((id, i) => ids.indexOf(id) !== i);
  assert.deepEqual(twice, []);
});

test('Prepare has every part its design shows, and keeps the ones it had', () => {
  const want = [
    // Objects and the selected object.
    'prep-objects', 'obj-count', 'obj-search', 'obj-list', 'obj-none', 'card-object', 'object-empty', 'object-info', 'obj-name', 'obj-size', 'obj-volume', 'obj-tris',
    'sel-ink', 'sel-plate', 'btn-obj-menu',
    // The plate.
    'scene', 'btn-open-model', 'btn-reset-view', 'btn-top-view', 'drop-hint', 'plate-type-label', 'plate-line', 'plate-sub', 'btn-prep-print', 'btn-slice', 'btn-slice-label',
    'slice-card', 'slice-steps', 'slice-bar', 'slice-result', 'res-time', 'res-grams', 'res-metres', 'res-layers', 'btn-res-preview', 'btn-res-print', 'btn-res-back',
    // Print settings, old and new.
    'prep-settings', 'card-printer', 'engine-chip', 'opt-printer', 'opt-plate', 'opt-bed', 'opt-nozzle', 'card-ink', 'btn-sync-ink', 'ink-slots', 'opt-ink',
    'card-process', 'opt-process', 'opt-layer', 'opt-first', 'opt-infill', 'opt-walls', 'walls-less', 'walls-more', 'opt-support', 'opt-speed', 'opt-ntemp', 'opt-btemp',
    'btn-all-settings', 'walls-note',
  ];
  for (const id of want) assert.ok(prepareHtml.includes(`id="${id}"`), id);
  for (const key of [...P.ON_CARD, 'nozzle_temperature', 'bed_temperature']) assert.ok(prepareHtml.includes(`id="prov-${key}"`), key);
});

test('every Prepare button says what it does and every list has a name', () => {
  for (const m of prepareHtml.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
    const text = m[2].replace(/<[^>]+>/g, '').trim();
    assert.ok(text || /aria-label="[^"]+"/.test(m[1]), m[0].slice(0, 80));
  }
  for (const m of prepareHtml.matchAll(/<select\b[^>]*>/g)) {
    const at = prepareHtml.indexOf(m[0]);
    const inLabel = prepareHtml.lastIndexOf('<label', at) > prepareHtml.lastIndexOf('</label>', at);
    assert.ok(/aria-label=/.test(m[0]) || inLabel, m[0]);
  }
});

test('styles handed to the kit are objects, since a style written as text stops the page script', () => {
  const dir = path.join(__dirname, '..', 'ui');
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.js'))) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.doesNotMatch(text, /\bstyle:\s*[`'"]/, f);
  }
});

test('the scripts load in order: library, panel, then Prepare itself', () => {
  const at = (src) => html.indexOf(`<script src="${src}"></script>`);
  for (const src of ['lib/prepare.js', 'preparepanel.js', 'app.js']) assert.ok(at(src) > 0, src);
  assert.ok(at('lib/prepare.js') < at('preparepanel.js'));
  assert.ok(at('preparepanel.js') < at('app.js'));
  assert.ok(at('kit.js') < at('preparepanel.js'));
});

test('the window can ask for a preset\'s values, and only through the main process', () => {
  const preload = fs.readFileSync(path.join(__dirname, '..', 'preload.cjs'), 'utf8');
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8');
  assert.match(preload, /presets: \{\s*settings: \(query\) => ipcRenderer\.invoke\('presets:settings', query\)/);
  assert.match(main, /registerProfileIpc\(\{ ipcMain, slicer \}\)/);
});

test('sending a plate warns only for G-code from the walls-only engine', () => {
  // Device and Preview pass where the G-code came from; Send print asks first only for the walls-only engine.
  const device = fs.readFileSync(path.join(__dirname, '..', 'ui', 'device.js'), 'utf8');
  const preview = fs.readFileSync(path.join(__dirname, '..', 'ui', 'previewpage.js'), 'utf8');
  const send = fs.readFileSync(path.join(__dirname, '..', 'ui', 'sendprint.js'), 'utf8');
  assert.match(device, /openSend\(ui\.gcodePath\(\), ui\.gcodeFrom \? ui\.gcodeFrom\(\) : 'file'\)/);
  assert.match(device, /openSend\(p, 'file'\)/);
  assert.match(preview, /ui\.sendPrint\.open\(\{ path: ui\.gcodePath\(\), from: ui\.gcodeFrom/);
  assert.match(send, /if \(from === 'walls-only'\) \{\s*const yes = await Kit\.confirm/);
});

// ---------- The full engine's presets and changes reach it ----------
test('the chosen presets and changed settings reach the full slicing engine', { skip: process.platform === 'win32' && 'needs a shell script' }, async () => {
  const dir = tmp();
  const log = path.join(dir, 'calls.jsonl');
  const wrapper = path.join(dir, 'bsg-slicer');
  fs.writeFileSync(wrapper, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(path.join(__dirname, 'stand-in-slicer.cjs'))} "$@"\n`, { mode: 0o755 });
  const saved = { exe: process.env.BSG_SLICER, res: process.env.BSG_SLICER_RESOURCES, log: process.env.BSG_STAND_IN_LOG, pause: process.env.BSG_STAND_IN_PAUSE };
  Object.assign(process.env, { BSG_SLICER: wrapper, BSG_SLICER_RESOURCES: RES, BSG_STAND_IN_LOG: log, BSG_STAND_IN_PAUSE: '1' });
  try {
    delete require.cache[require.resolve('../slicer.cjs')];
    const { createSlicer } = require('../slicer.cjs');
    const slicer = createSlicer({ userDataDir: dir });
    const st = await slicer.state();
    assert.equal(st.mode, 'full');
    const list = await slicer.profiles({ vendor: 'BBL', printer: 'Bambu Lab X1 Carbon 0.4 nozzle' });
    assert.ok(list.processes.some((p) => p.name === '0.20mm Standard @BBL X1C'));
    assert.ok(list.filaments.some((f) => f.name === 'Bambu PETG HF @BBL X1C'));
    const model = path.join(__dirname, '..', '..', 'engine', 'slicer', 'fixtures', 'cube-20mm.stl');
    const seen = [];
    const res = await slicer.slice(model, path.join(dir, 'out.gcode'), {
      presets: { vendor: 'BBL', printer: 'Bambu Lab X1 Carbon 0.4 nozzle', process: '0.16mm Optimal @BBL X1C', inks: ['Bambu PLA Basic @BBL X1C', 'Bambu PETG HF @BBL X1C'] },
      overrides: { sparse_infill_density: '25%', wall_loops: '3', curr_bed_type: 'Cool Plate', nozzle_temperature: '225,250' },
    }, (m) => seen.push(m));
    assert.equal(res.ok, true);
    assert.equal(res.mode, 'full');
    assert.equal(res.process, '0.16mm Optimal @BBL X1C');
    assert.deepEqual(res.filaments, ['Bambu PLA Basic @BBL X1C', 'Bambu PETG HF @BBL X1C']);
    assert.deepEqual(res.settings.sort(), ['curr_bed_type=Cool Plate', 'nozzle_temperature=225,250', 'sparse_infill_density=25%', 'wall_loops=3']);
    assert.ok(seen.length >= 4 && seen.some((m) => /support/i.test(m.text)));
    assert.ok(fs.statSync(path.join(dir, 'out.gcode')).size > 1000);
    // The G-code it wrote is one Preview and the result card can read.
    const data = parseGcode(fs.readFileSync(path.join(dir, 'out.gcode'), 'utf8'));
    assert.ok(P.result(View.summary(data), data.layers.length).layers > 0);
  } finally {
    for (const [k, v] of [['BSG_SLICER', saved.exe], ['BSG_SLICER_RESOURCES', saved.res], ['BSG_STAND_IN_LOG', saved.log], ['BSG_STAND_IN_PAUSE', saved.pause]]) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
