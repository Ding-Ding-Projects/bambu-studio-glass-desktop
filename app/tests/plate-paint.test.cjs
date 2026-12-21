// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
// Support, seam and colour painting on an object, as Bambu Studio's painting tools keep it:
// one value per triangle. The positioned plate carries it to the full engine in version 3,
// after the object's extra parts. The slices at the end run only with the real engine:
//   BSG_SLICER_REAL=<bsg-slicer> BSG_SLICER_RESOURCES_REAL=<resources> npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { writePlate, paintOf } = require('../plate.cjs');
const { PAINT_KINDS, sliceProtocolMatches, requiresFullSlice } = require('../plate-slice.cjs');
const { plateOptions } = require('../print-jobs.cjs');
const { jobSettings } = require('../destinations/job.cjs');

const box = (x0, y0, z0, x1, y1, z1) => ({
  positions: [x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1],
  indices: [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7],
});
const cube = box(0, 0, 0, 20, 20, 20);
const zeros = () => new Uint8Array(12);
// Triangles 2 and 3 are the top of the cube; 0 and 1 the bottom; 4 to 11 the sides.
const top = (v) => { const a = zeros(); a[2] = a[3] = v; return a; };

async function plate(object, format = 'full') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-paint-'));
  const file = await writePlate([{ name: 'Cube', mesh: cube, x: 128, y: 128, inkSlot: 1, ...object }],
    { dir, format, checked: () => { throw new Error('No source file expected'); } });
  return { dir, file };
}

test('painting goes to the engine in version 3, one byte per triangle after the extra parts', async () => {
  const seam = zeros(); seam[4] = 1; seam[5] = 2;
  const { dir, file } = await plate({ paint: { supports: zeros(), seam, colour: top(2) } });
  try {
    const b = fs.readFileSync(file);
    assert.equal(b.subarray(0, 8).toString(), 'BSGPLT03');
    let o = 12;
    const [bytes, vertices, faces] = [0, 4, 8].map((n) => b.readUInt32LE(o + n));
    o += 16 + bytes + (vertices + faces) * 12;
    assert.equal(b.readUInt32LE(o), 0, 'no extra parts');
    o += 4;
    assert.equal(b.readUInt32LE(o), 2 | 4, 'seam and colour; the unpainted supports layer is left out');
    o += 4;
    assert.deepEqual([...b.subarray(o, o + 12)], [...seam]);
    assert.deepEqual([...b.subarray(o + 12, o + 24)], [...top(2)]);
    assert.equal(o + 24, b.length);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('painting follows the extra parts of its object', async () => {
  const { dir, file } = await plate({ paint: { supports: top(1) }, parts: [{ type: 'blocker', mesh: box(-2, -2, 0, 2, 2, 4) }] });
  try {
    const b = fs.readFileSync(file);
    assert.equal(b.subarray(0, 8).toString(), 'BSGPLT03');
    let o = 12;
    const [bytes, vertices, faces] = [0, 4, 8].map((n) => b.readUInt32LE(o + n));
    o += 16 + bytes + (vertices + faces) * 12;
    assert.equal(b.readUInt32LE(o), 1, 'one extra part');
    o += 4 + 8;
    o += 8 + (b.readUInt32LE(o) + b.readUInt32LE(o + 4)) * 12;
    assert.equal(b.readUInt32LE(o), 1, 'supports only');
    assert.deepEqual([...b.subarray(o + 4)], [...top(1)]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('an unpainted plate keeps its older version', async () => {
  const { dir, file } = await plate({ paint: { supports: zeros(), seam: zeros(), colour: zeros() } });
  try {
    assert.equal(fs.readFileSync(file).subarray(0, 8).toString(), 'BSGPLT01');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('painting is checked against its object before it reaches the engine', () => {
  assert.deepEqual(PAINT_KINDS, ['supports', 'seam', 'colour']);
  assert.equal(paintOf(null, 12, 'A'), null);
  assert.equal(paintOf({ supports: zeros() }, 12, 'A'), null, 'nothing painted');
  assert.deepEqual(paintOf({ colour: Array.from(top(16)) }, 12, 'A'), { colour: top(16) });
  assert.throws(() => paintOf({ colour: zeros() }, 13, 'A'), /does not match its shape/);
  assert.throws(() => paintOf({ supports: top(3) }, 12, 'A'), /could not be read/);
  assert.throws(() => paintOf({ colour: top(17) }, 12, 'A'), /could not be read/);
  assert.throws(() => paintOf({ fuzzy: zeros() }, 12, 'A'), /could not be read/);
  assert.throws(() => paintOf([1, 2], 12, 'A'), /could not be read/);
});

test('a painted plate needs a full engine that reads painting, here and far away', () => {
  const items = [{ path: 'a.stl', paint: { seam: top(1) } }];
  assert.throws(() => plateOptions({}, items, { plateProtocol: 1 }), /Painted supports, seams or colours/);
  assert.throws(() => plateOptions({}, items, { plateProtocol: 0, platePaint: 1 }), /updated full slicing engine/);
  const opts = plateOptions({}, items, { plateProtocol: 1, platePaint: 1 });
  assert.equal(opts.painted, true);
  assert.equal(plateOptions({}, [{ path: 'a.stl' }], { plateProtocol: 1 }).painted, false);
  assert.equal(requiresFullSlice({ painted: true }), true);
  const done = { plate_protocol: 1, positioned_plate: true, startup_mode: 'normal', plate_name: '' };
  assert.equal(sliceProtocolMatches(done, { positionedPlate: true, painted: true }), false, 'an engine that did not confirm painting');
  assert.equal(sliceProtocolMatches({ ...done, plate_paint: 1 }, { positionedPlate: true, painted: true }), true);
  assert.equal(jobSettings({}, { positionedPlate: true, painted: true }).painted, true);
  assert.equal(jobSettings({}, { positionedPlate: true }).painted, undefined);
});

test('the window sends painting with the plate it slices', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'ui', 'plate.js'), 'utf8');
  assert.match(source, /Pt\.anyPainted\(o\.paint\) \? \{ paint: Pt\.copy\(o\.paint\) \}/);
  assert.match(source, /!!items\[0\]\.paint \|\| !!items\[0\]\.objectSettings\)\);/);
});

const slicer = process.env.BSG_SLICER_REAL;
const resources = process.env.BSG_SLICER_RESOURCES_REAL;
const skip = [slicer, resources].every((p) => p && fs.existsSync(p)) ? false : 'needs the real slicing engine (BSG_SLICER_REAL, BSG_SLICER_RESOURCES_REAL)';

async function slice(object, inks = 1) {
  const { dir, file } = await plate(object);
  try {
    const out = path.join(dir, 'a.gcode');
    const args = ['slice', file, '--out', out, '--resources', resources, '--vendor', 'BBL', '--printer', 'Bambu Lab A1 0.4 nozzle'];
    for (let i = 0; i < inks; i++) args.push('--filament', 'Bambu PLA Basic @BBL A1');
    const text = execFileSync(slicer, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 });
    return { ...JSON.parse(text.trim().split('\n').pop()), gcode: fs.readFileSync(out, 'utf8') };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('the engine prints a colour-painted top in the second Ink and confirms the painting', { skip, timeout: 600000 }, async () => {
  const plain = await slice({}, 2);
  assert.equal(plain.ok, true);
  const painted = await slice({ paint: { colour: top(2) } }, 2);
  assert.equal(painted.ok, true);
  assert.equal(painted.plate_paint, 1);
  assert.equal(painted.painted_objects, 1);
  const changes = (g) => (g.match(/^M620 S1/gm) || []).length;
  assert.equal(changes(plain.gcode), 0, 'the unpainted cube never uses Ink 2');
  assert.ok(changes(painted.gcode) > 0, 'the painted top switches to Ink 2');
});

test('the engine refuses painting with an Ink slot that is not set up', { skip, timeout: 600000 }, async () => {
  const result = await slice({ paint: { colour: top(3) } }, 2).catch((err) => JSON.parse(String(err.stdout).trim().split('\n').pop()));
  assert.equal(result.ok, false);
  assert.match(result.error, /colour painting on Cube uses an Ink slot/);
});
