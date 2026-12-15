// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
// Extra volumes on an object, as Bambu Studio keeps them: a cut plug (part), a cut hole
// (negative part), a modifier with its own settings, and support blockers or enforcers.
// The positioned plate carries them to the engine in version 2. The slices at the end run only
// with the real engine:
//   BSG_SLICER_REAL=<bsg-slicer> BSG_SLICER_RESOURCES_REAL=<resources> npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { writePlate, partsOf, settingsOf } = require('../plate.cjs');

const box = (x0, y0, z0, x1, y1, z1) => ({
  positions: [x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1],
  indices: [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7],
});
const cube = box(0, 0, 0, 20, 20, 20);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-parts-'));

async function plate(parts, format = 'full') {
  const dir = tmp();
  const file = await writePlate([{ name: 'Cube', mesh: cube, x: 128, y: 128, inkSlot: 1, parts }],
    { dir, format, checked: () => { throw new Error('No source file expected'); } });
  return { dir, file };
}

test('a plate without extra parts stays version 1', async () => {
  const { dir, file } = await plate([]);
  try {
    assert.equal(fs.readFileSync(file).subarray(0, 8).toString(), 'BSGPLT01');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('extra parts follow their object, in version 2, with a modifier\'s settings', async () => {
  const { dir, file } = await plate([
    { type: 'modifier', mesh: box(-5, -5, 2, 5, 5, 18), settings: { sparse_infill_density: '80%', wall_loops: 4 } },
    { type: 'negative', mesh: box(-2, -2, -1, 2, 2, 21) },
  ]);
  try {
    const b = fs.readFileSync(file);
    assert.equal(b.subarray(0, 8).toString(), 'BSGPLT02');
    let o = 12;
    const [bytes, vertices, faces] = [0, 4, 8].map((n) => b.readUInt32LE(o + n));
    o += 16 + bytes + (vertices + faces) * 12;
    assert.equal(b.readUInt32LE(o), 2);
    o += 4;
    assert.equal(b.readUInt32LE(o), 2, 'modifier');
    const len = b.readUInt32LE(o + 4);
    assert.deepEqual(JSON.parse(b.toString('utf8', o + 8, o + 8 + len)), { sparse_infill_density: '80%', wall_loops: '4' });
    o += 8 + len;
    const [pv, pf] = [b.readUInt32LE(o), b.readUInt32LE(o + 4)];
    // The cube's middle is at the bed's 128, so the modifier's first corner is at 123.
    assert.deepEqual([0, 4, 8].map((n) => b.readFloatLE(o + 8 + n)), [123, 123, 2]);
    o += 8 + (pv + pf) * 12;
    assert.equal(b.readUInt32LE(o), 1, 'negative part');
    assert.equal(b.readUInt32LE(o + 4), 0, 'no settings');
    o += 8;
    o += 8 + (b.readUInt32LE(o) + b.readUInt32LE(o + 4)) * 12;
    assert.equal(o, b.length);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('extra parts are checked before they reach the engine', () => {
  assert.deepEqual(partsOf(null, 'A'), []);
  assert.throws(() => partsOf([{ type: 'glue', mesh: cube }], 'A'), /could not be read/);
  assert.throws(() => partsOf([{ type: 'part', mesh: { positions: [0, 0, 0], indices: [0, 0, 5] } }], 'A'), /could not be read/);
  assert.throws(() => partsOf(Array(33).fill({ type: 'part', mesh: cube }), 'A'), /up to 32/);
  assert.throws(() => settingsOf({ sparse_infill_density: '80%' }, 'negative'), /Only a modifier/);
  assert.throws(() => settingsOf({ layer_height: '0.1' }, 'modifier'), /cannot set layer_height/);
  assert.throws(() => settingsOf({ sparse_infill_density: '180%' }, 'modifier'), /cannot set/);
  assert.throws(() => settingsOf({ sparse_infill_pattern: 'zebra' }, 'modifier'), /cannot set/);
  assert.deepEqual(settingsOf({ sparse_infill_pattern: 'gyroid', top_shell_layers: 6 }, 'modifier'), { sparse_infill_pattern: 'gyroid', top_shell_layers: '6' });
  assert.equal(settingsOf({}, 'modifier'), null);
});

test('the walls-only STL keeps a cut plug and drops the other extra parts', async () => {
  const { dir, file } = await plate([
    { type: 'part', mesh: box(-2, -2, 19, 2, 2, 24) },
    { type: 'modifier', mesh: box(-5, -5, 2, 5, 5, 18), settings: { wall_loops: 3 } },
  ], 'stl');
  try {
    const b = fs.readFileSync(file);
    assert.equal(b.readUInt32LE(80), 24, 'cube and plug, 12 triangles each');
    let top = 0;
    for (let t = 0; t < 24; t++) for (let v = 0; v < 3; v++) top = Math.max(top, b.readFloatLE(84 + t * 50 + 12 + v * 12 + 8));
    assert.equal(top, 24, 'the plug rests on the cube');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

const slicer = process.env.BSG_SLICER_REAL;
const resources = process.env.BSG_SLICER_RESOURCES_REAL;
const skip = [slicer, resources].every((p) => p && fs.existsSync(p)) ? false : 'needs the real slicing engine (BSG_SLICER_REAL, BSG_SLICER_RESOURCES_REAL)';

async function slice(parts) {
  const { dir, file } = await plate(parts);
  try {
    const out = path.join(dir, 'a.gcode');
    const text = execFileSync(slicer, ['slice', file, '--out', out, '--resources', resources, '--vendor', 'BBL',
      '--printer', 'Bambu Lab A1 0.4 nozzle', '--filament', 'Bambu PLA Basic @BBL A1'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 });
    const result = JSON.parse(text.trim().split('\n').pop());
    const first = fs.readFileSync(out, 'utf8').split('; CHANGE_LAYER')[1] || '';
    return { ...result, outerWalls: (first.match(/FEATURE: Outer wall/g) || []).length };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('the engine slices a modifier, a cut hole and a cut plug as Bambu Studio does', { skip, timeout: 600000 }, async () => {
  const base = await slice([]);
  assert.equal(base.ok, true);
  const denser = await slice([{ type: 'modifier', mesh: box(-6, -6, 2, 6, 6, 18), settings: { sparse_infill_density: '90%' } }]);
  assert.equal(denser.ok, true);
  assert.ok(denser.filament_g > base.filament_g + 1, `a 90% modifier uses more Ink (${denser.filament_g} g against ${base.filament_g} g)`);
  const hole = await slice([{ type: 'negative', mesh: box(-3, -3, -1, 3, 3, 21) }]);
  assert.equal(hole.ok, true);
  assert.equal(hole.outerWalls, base.outerWalls + 1, 'the hole gets its own wall on the first layer');
  const plug = await slice([{ type: 'part', mesh: box(-3, -3, 19, 3, 3, 25) }]);
  assert.equal(plug.ok, true);
  assert.equal(plug.layers, base.layers + 25, 'the plug adds 5 mm of layers on top');
});

test('a saved Glass project keeps an object\'s parts, and refuses broken ones', async (t) => {
  const fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
  const { exportProject } = require('../project-export.cjs');
  const { projectToStl } = require('../project-meshes.cjs');
  const Parts = require('../ui/lib/parts.js');
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'glass-parts-test-'));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  const cube = { positions: new Float32Array([-5,-5,0, 5,-5,0, 5,5,0, -5,5,0, -5,-5,10, 5,-5,10, 5,5,10, -5,5,10]),
    indices: new Uint32Array([0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7]) };
  const plug = Parts.connectors({ z: 10, min: [-5, -5], max: [5, 5] }, { kind: 'plug', shape: 'round', size: 3, depth: 4, clearance: 0.2, count: 1 }).lower[0];
  const parts = Parts.save([
    { ...Parts.make('modifier', 'cylinder', { min: [-5, -5, 0], max: [5, 5, 10], size: [10, 10, 10] }, 1), settings: { sparse_infill_density: '70%' } },
    { id: 2, ...plug, shape: 'mesh', settings: {}, label: 'Plug' },
  ]);
  const layout = { title: 'Parts', bed: { width: 256, depth: 256 }, activePlate: 1, presets: { printer: '', process: '', inks: [] },
    plates: [{ name: '', settings: {}, objects: [{ name: 'Cube', x: 100, y: 100, rot: [0, 0, 0], scale: [1, 1, 1], shown: true, inkSlot: 1, mesh: cube, parts }] }] };
  const file = path.join(dir, 'parts.3mf');
  await fsp.writeFile(file, await exportProject(layout));
  const back = projectToStl(file, path.join(dir, 'out'))[0].objects[0].parts;
  assert.equal(back.length, 2);
  assert.deepEqual(back[0], parts[0]);
  assert.equal(back[1].shape, 'mesh');
  assert.equal(back[1].type, 'part');
  assert.equal(back[1].mesh.positions.length, parts[1].mesh.positions.length);
  await assert.rejects(exportProject({ ...layout, plates: [{ ...layout.plates[0], objects: [{ ...layout.plates[0].objects[0], parts: [{ type: 'magic', shape: 'box', size: [1, 1, 1], at: [0, 0, 0] }] }] }] }), /part/);
  await assert.rejects(exportProject({ ...layout, plates: [{ ...layout.plates[0], objects: [{ ...layout.plates[0].objects[0], parts: Array(33).fill(parts[0]) }] }] }), /parts/);
});

test('cut connectors: a plug on the bottom fits a looser hole in the top, dowels go in both', () => {
  const Parts = require('../ui/lib/parts.js');
  const face = { z: 20, min: [-20, -10], max: [20, 10] };
  const span = (mesh, k) => { let lo = Infinity, hi = -Infinity; for (let i = k; i < mesh.positions.length; i += 3) { lo = Math.min(lo, mesh.positions[i]); hi = Math.max(hi, mesh.positions[i]); } return [lo, hi]; };
  const plug = Parts.connectors(face, { kind: 'plug', shape: 'round', size: 5, depth: 6, clearance: 0.2, count: 2 });
  assert.equal(plug.lower.length, 2);
  assert.equal(plug.upper.length, 2);
  assert.equal(plug.dowel, null);
  assert.ok(plug.lower.every((x) => x.type === 'part') && plug.upper.every((x) => x.type === 'negative'));
  const pin = span(plug.lower[0].mesh, 0), hole = span(plug.upper[0].mesh, 0);
  assert.ok(hole[1] - hole[0] > pin[1] - pin[0] + 0.3, 'the hole leaves play around the plug');
  assert.ok(span(plug.lower[0].mesh, 2)[1] >= 26 - 1e-6, 'the plug stands up from the cut face');
  const dowel = Parts.connectors(face, { kind: 'dowel', shape: 'square', size: 4, depth: 5, clearance: 0.2, count: 4 });
  assert.equal(dowel.lower.length, 4);
  assert.ok(dowel.lower.every((x) => x.type === 'negative') && dowel.upper.every((x) => x.type === 'negative'));
  assert.ok(dowel.dowel && dowel.dowel.indices.length > 0);
  assert.match(Parts.connectors(face, { kind: 'plug', shape: 'round', size: 40, depth: 6, clearance: 0.2, count: 1 }).error, /too big/);
  assert.match(Parts.connectors(face, { kind: 'plug', shape: 'round', size: 5, depth: 6, clearance: 0.2, count: 3 }).error, /1, 2 or 4/);
});
