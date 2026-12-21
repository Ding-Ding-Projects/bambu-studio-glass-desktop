// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
// The settings a Bambu Studio project keeps on one object (Metadata/model_settings.config), such as
// its own infill density or wall loops. Bambu Studio slices each object with them; Glass carries them
// from the project to the full engine in positioned plate version 4. The slice at the end runs only
// with the real engine:
//   BSG_SLICER_REAL=<bsg-slicer> BSG_SLICER_RESOURCES_REAL=<resources> npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { writePlate, objectSettingsOf } = require('../plate.cjs');
const { sliceProtocolMatches, requiresFullSlice } = require('../plate-slice.cjs');
const { plateOptions } = require('../print-jobs.cjs');
const { jobSettings } = require('../destinations/job.cjs');
const { projectToStl } = require('../project-meshes.cjs');
const { exportProject } = require('../project-export.cjs');
const { zip, projectEntries, SAMPLE } = require('./make-3mf.cjs');

const cube = {
  positions: [0, 0, 0, 20, 0, 0, 20, 20, 0, 0, 20, 0, 0, 0, 20, 20, 0, 20, 20, 20, 20, 0, 20, 20],
  indices: [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7],
};
const room = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-own-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const plate = (dir, objects, format = 'full') => writePlate(objects.map((o) => ({ mesh: cube, x: 128, y: 128, inkSlot: 1, ...o })),
  { dir, format, checked: () => { throw new Error('No source file expected'); } });

// Walk a version 4 plate and return each object's settings text.
function settingsIn(b) {
  assert.equal(b.subarray(0, 8).toString(), 'BSGPLT04');
  const count = b.readUInt32LE(8);
  let o = 12;
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const [name, vertices, faces] = [0, 4, 8].map((n) => b.readUInt32LE(o + n));
    o += 16 + name + (vertices + faces) * 12;
    assert.equal(b.readUInt32LE(o), 0, 'no extra parts');
    o += 4;
    assert.equal(b.readUInt32LE(o), 0, 'no painting');
    o += 4;
    const length = b.readUInt32LE(o);
    o += 4;
    out.push(length ? JSON.parse(b.subarray(o, o + length).toString()) : null);
    o += length;
  }
  assert.equal(o, b.length, 'nothing after the last object');
  return out;
}

test('a project keeps each object\'s own settings and leaves out its name and Ink slot', (t) => {
  const dir = room(t);
  const entries = projectEntries(SAMPLE).map(([name, body, opts]) => {
    if (name !== 'Metadata/model_settings.config') return [name, body, opts];
    // The first object gets its own infill, as MACETA and BASE do in a real project.
    return [name, body.replace('<metadata key="extruder" value="1"/>',
      '<metadata key="extruder" value="1"/>\n    <metadata key="sparse_infill_density" value="100%"/>\n    <metadata key="sparse_infill_pattern" value="zig-zag"/>\n    <metadata key="wall_loops" value="3"/>'), opts];
  });
  const file = path.join(dir, 'own.3mf');
  fs.writeFileSync(file, zip(entries));
  const plates = projectToStl(file, path.join(dir, 'out'));
  const [first] = plates[0].objects;
  const [second] = plates[1].objects;
  assert.deepEqual(first.objectSettings, { sparse_infill_density: '100%', sparse_infill_pattern: 'zig-zag', wall_loops: '3' });
  assert.equal(second.objectSettings, undefined, 'only the objects that have them');
  assert.equal(first.inkSlot, 1);
});

test('object settings go to the engine in version 4, after each object\'s painting', async (t) => {
  const dir = room(t);
  const file = await plate(dir, [
    { name: 'Base', objectSettings: { sparse_infill_density: '100%', sparse_infill_pattern: 'zig-zag' } },
    { name: 'Lid', x: 60 },
  ]);
  assert.deepEqual(settingsIn(fs.readFileSync(file)), [{ sparse_infill_density: '100%', sparse_infill_pattern: 'zig-zag' }, null]);
});

test('a plate with no object settings keeps the older version', async (t) => {
  const dir = room(t);
  const file = await plate(dir, [{ name: 'Cube' }]);
  assert.equal(fs.readFileSync(file).subarray(0, 8).toString(), 'BSGPLT01');
});

test('object settings are checked before they reach the engine', () => {
  assert.equal(objectSettingsOf(null, 'Cube'), null);
  assert.equal(objectSettingsOf({}, 'Cube'), null);
  assert.deepEqual(objectSettingsOf({ wall_loops: 3 }, 'Cube'), { wall_loops: '3' }, 'a number is sent as text');
  for (const bad of [[], 'x', { 'Bad Key': '1' }, { extruder: '2' }, { wall_loops: 'a\nb' }, { wall_loops: {} },
    Object.fromEntries(Array.from({ length: 129 }, (_, i) => ['k' + i, '1']))]) {
    assert.throws(() => objectSettingsOf(bad, 'Cube'), /settings of Cube could not be read/);
  }
});

test('the slice asks for an engine that applies object settings, here and on another place', () => {
  const items = [{ name: 'Base', objectSettings: { wall_loops: '3' } }];
  const engine = { plateProtocol: 1, platePaint: 1, plateObjectSettings: 1 };
  const opts = plateOptions({}, items, engine);
  assert.equal(opts.objectSettings, true);
  assert.equal(requiresFullSlice(opts), true);
  assert.throws(() => plateOptions({}, items, { ...engine, plateObjectSettings: 0 }), /Update Glass/);
  const ok = { plate_protocol: 1, positioned_plate: true, plate_object_settings: 1, startup_mode: 'normal', plate_name: '' };
  assert.equal(sliceProtocolMatches(ok, opts), true);
  assert.equal(sliceProtocolMatches({ ...ok, plate_object_settings: undefined }, opts), false);
  assert.equal(jobSettings({}, { objectSettings: true }).objectSettings, true);
  assert.equal(plateOptions({}, [{ name: 'Cube' }], engine).objectSettings, false);
});

test('a saved project copy keeps each object\'s own settings', async (t) => {
  const dir = room(t);
  const object = { name: 'Base', x: 100, y: 100, rot: [0, 0, 0], scale: [1, 1, 1], shown: true, inkSlot: 1,
    mesh: { positions: new Float32Array(cube.positions), indices: new Uint32Array(cube.indices) },
    objectSettings: { sparse_infill_density: '100%', wall_loops: '3' } };
  const file = path.join(dir, 'copy.3mf');
  fs.writeFileSync(file, await exportProject({ title: 'Copy', bed: { width: 256, depth: 256 }, activePlate: 1, selectedObject: 0,
    plates: [{ name: '', settings: {}, objects: [object] }] }));
  const back = projectToStl(file, path.join(dir, 'out'))[0].objects[0];
  assert.deepEqual(back.objectSettings, { sparse_infill_density: '100%', wall_loops: '3' });
});

test('the window keeps object settings from the project and sends them with the plate', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'ui', 'plate.js'), 'utf8');
  assert.match(source, /o\.objectSettings = \{ \.\.\.model\.objectSettings \}/);
  assert.match(source, /objectSettings: \{ \.\.\.o\.objectSettings \}/);
});

const engine = process.env.BSG_SLICER_REAL;
const resources = process.env.BSG_SLICER_RESOURCES_REAL;
test('the real engine slices an object with its own infill differently, and reports what it applied', { skip: !(engine && resources) && 'needs BSG_SLICER_REAL and BSG_SLICER_RESOURCES_REAL' }, async (t) => {
  const dir = room(t);
  const run = async (objectSettings, name) => {
    const file = await plate(dir, [{ name: 'Cube', ...(objectSettings ? { objectSettings } : {}) }]);
    const out = path.join(dir, name + '.gcode');
    const text = execFileSync(engine, ['slice', file, '--out', out, '--resources', resources, '--vendor', 'BBL',
      '--printer', 'Bambu Lab A1 0.4 nozzle', '--filament', 'Bambu PLA Basic @BBL A1'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 });
    return { result: JSON.parse(text.trim().split('\n').pop()), gcode: fs.readFileSync(out, 'utf8') };
  };
  const plain = await run(null, 'plain');
  const solid = await run({ sparse_infill_density: '100%', sparse_infill_pattern: 'zig-zag', not_a_setting: '1' }, 'solid');
  assert.equal(solid.result.object_settings_applied, 2);
  assert.deepEqual(solid.result.object_settings_skipped, ['not_a_setting']);
  const used = (g) => Number(/; total filament length \[mm\] : ([\d.]+)/.exec(g)[1]);
  assert.ok(used(solid.gcode) > used(plain.gcode) * 1.5, 'a solid cube needs far more Ink than a 15% one');
});
