'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
// Prepare's plate: turning, scaling and resting on the plate, arranging several objects, the
// checks for objects off the plate or overlapping, picking with a ray, the STL file of the
// plate the main process writes for the engines, and the page's wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const P = require('../ui/lib/plate.js');
const { writePlate } = require('../plate.cjs');

const UI = path.join(__dirname, '../ui');
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);

// A box of w x d x h mm, its lowest corner at (ox, oy, oz), as the engine gives a mesh.
function box(w, d, h, [ox, oy, oz] = [100, 100, 0]) {
  const v = [];
  for (const z of [0, h]) for (const y of [0, d]) for (const x of [0, w]) v.push(ox + x, oy + y, oz + z);
  const f = [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5];
  return { positions: v, indices: f };
}
const item = (over = {}) => P.cleanItem({ x: 128, y: 128, ...over });

test('a model is moved into its own coordinates: middle of the footprint at 0, lowest point at 0', () => {
  const m = P.localize(box(20, 10, 30, [5, 7, 2]).positions);
  assert.deepEqual(m.size, [20, 10, 30]);
  const b = P.localBounds(item(), m.positions);
  assert.deepEqual(b.min, [-10, -5, 0]);
  assert.deepEqual(b.max, [10, 5, 30]);
  assert.equal(P.localize([]).positions.length, 0);
});

test('turning and scaling: Z turns the footprint, X tips it over and it rests on the plate again', () => {
  const m = P.localize(box(20, 10, 30).positions).positions;
  const z90 = P.placed(item({ rot: [0, 0, 90] }), m);
  near(z90.size[0], 10); near(z90.size[1], 20); near(z90.size[2], 30);
  const x90 = P.placed(item({ rot: [90, 0, 0] }), m);
  near(x90.size[1], 30); near(x90.size[2], 10);
  near(x90.min[2], 0);
  assert.ok(x90.lift > 0, 'lifted back onto the plate');
  const big = P.placed(item({ scale: [2, 1, 0.5] }), m);
  near(big.size[0], 40); near(big.size[1], 10); near(big.size[2], 15);
  // The normals' matrix undoes the scale and keeps the turn.
  const n = P.normalMatrix(item({ scale: [2, 2, 2] }));
  near(n[0], 0.5); near(n[4], 0.5); near(n[8], 0.5);
  // The WebGL matrix carries the place and the lift.
  const mat = P.matrix(item({ x: 50, y: 60 }), 3);
  assert.deepEqual([mat[12], mat[13], mat[14]], [50, 60, 3]);
});

test('bad places, angles and scales become safe ones', () => {
  const c = P.cleanItem({ x: 'a', y: 1e9, rot: [270, -190, 'x'], scale: [0, 500, -1] });
  assert.equal(c.x, 0);
  assert.equal(c.y, 4000);
  assert.deepEqual(c.rot, [-90, 170, 0]);
  assert.deepEqual(c.scale, [P.MIN_SCALE, P.MAX_SCALE, P.MIN_SCALE]);
  assert.ok(P.isPlain(P.cleanItem({})));
  assert.ok(!P.isPlain(P.cleanItem({ rot: [0, 0, 5] })));
  assert.equal(P.angle(360), 0);
  assert.equal(P.angle(180), 180);
});

test('Arrange all puts objects in rows with a gap, the group in the middle, none overlapping', () => {
  const entries = [{ id: 1, w: 80, d: 80 }, { id: 2, w: 60, d: 40 }, { id: 3, w: 100, d: 30 }, { id: 4, w: 30, d: 30 }];
  const { places, fits } = P.arrange(entries, 256);
  assert.ok(fits);
  const boxes = entries.map((e) => ({ id: e.id, min: [places[e.id].x - e.w / 2, places[e.id].y - e.d / 2, 0], max: [places[e.id].x + e.w / 2, places[e.id].y + e.d / 2, 10] }));
  const c = P.checks(boxes, 256);
  assert.deepEqual(c.outside, []);
  assert.deepEqual(c.overlaps, []);
  const minX = Math.min(...boxes.map((b) => b.min[0])), maxX = Math.max(...boxes.map((b) => b.max[0]));
  const minY = Math.min(...boxes.map((b) => b.min[1])), maxY = Math.max(...boxes.map((b) => b.max[1]));
  near((minY + maxY) / 2, 128, 1e-6);
  assert.ok(Math.abs((minX + maxX) / 2 - 128) < 60, 'the rows sit about the middle');
  assert.equal(P.arrange([{ id: 1, w: 300, d: 300 }], 256).fits, false);
});

test('the checks name objects past the edge and pairs that overlap', () => {
  const boxes = [
    { id: 1, min: [-5, 10, 0], max: [20, 30, 5] },
    { id: 2, min: [100, 100, 0], max: [140, 140, 5] },
    { id: 3, min: [130, 130, 0], max: [150, 150, 5] },
    { id: 4, min: [200, 200, 0], max: [256, 256, 5] },
  ];
  const c = P.checks(boxes, 256);
  assert.deepEqual(c.outside, [1]);
  assert.deepEqual(c.overlaps, [[2, 3]]);
});

test('picking: a ray from above finds the nearest object, and meets the plate where it points', () => {
  const r = { origin: [50, 50, 500], dir: [0, 0, -1] };
  const boxes = [{ id: 7, min: [40, 40, 0], max: [60, 60, 20] }, { id: 8, min: [45, 45, 0], max: [55, 55, 80] }];
  assert.equal(P.pick(r, boxes), 8, 'the taller one is hit first');
  assert.equal(P.pick({ origin: [0, 0, 500], dir: [0, 0, -1] }, boxes), null);
  assert.deepEqual(P.hitPlane(r, 0), [50, 50]);
  assert.equal(P.hitPlane({ origin: [0, 0, 10], dir: [1, 0, 0] }), null);
  // A ray through the middle of a view comes out of the camera along its line of sight.
  const id = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const inv = P.invert(id);
  const ray = P.ray(inv, 0, 0);
  near(ray.dir[2], 1);
});

test('angles read back from a turn give the same turn, also pointing straight up or down', () => {
  const turn = (rot) => P.linear({ rot, scale: [1, 1, 1] });
  for (const rot of [[10, 20, 30], [-170, 80, 45], [90, 0, 0], [0, 90, 30], [0, -90, -60], [45, 45, 45]]) {
    const a = P.turnBetween([0, 0, 1], [0, 0, 1]);
    assert.deepEqual(a, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
    const back = turn(P.anglesOf(turn(rot)));
    turn(rot).forEach((v, k) => near(back[k], v, 1e-9));
  }
  // Opposite directions take half a turn.
  const flip = P.turnBetween([0, 0, 1], [0, 0, -1]);
  near(flip[8], -1);
});

test('Lay on face puts the clicked face down, and Auto orient the biggest flat side', () => {
  const m = P.localize(box(40, 20, 4).positions);
  const mesh = { positions: m.positions, indices: box(40, 20, 4).indices };
  // A flat slab stood on its long edge: its biggest side faces +Y, so Auto orient lays it down.
  const standing = item({ rot: [90, 0, 0] });
  near(P.placed(standing, mesh.positions).size[2], 20);
  const rot = P.orient(standing, mesh.positions, mesh.indices);
  assert.ok(rot, 'turns the slab');
  near(P.placed(item({ rot }), mesh.positions).size[2], 4, 1e-6);
  // Already lying on its biggest side: nothing to do.
  assert.equal(P.orient(item(), mesh.positions, mesh.indices), null);
  // Laying a side face (facing +X) down makes the slab 40 mm tall.
  const side = P.layDown(item(), [1, 0, 0]);
  near(P.placed(item({ rot: side }), mesh.positions).size[2], 40, 1e-6);
  const sides = P.flatSides(item(), mesh.positions, mesh.indices);
  assert.equal(sides.length, 6);
  near(sides[0].area, 800, 1e-6);
});

test('a ray finds the face it meets first, and Measure gives the distance and each axis', () => {
  const m = P.localize(box(20, 20, 10).positions);
  const it = item();
  const hit = P.hitFace({ origin: [128, 128, 50], dir: [0, 0, -1] }, it, 0, m.positions, box(20, 20, 10).indices);
  near(hit.t, 40); near(hit.point[2], 10); assert.deepEqual(hit.normal.map((v) => Math.round(v)), [0, 0, 1]);
  assert.equal(P.hitFace({ origin: [0, 0, 50], dir: [0, 0, -1] }, it, 0, m.positions, box(20, 20, 10).indices), null);
  const side = P.hitFace({ origin: [0, 128, 5], dir: [1, 0, 0] }, it, 0, m.positions, box(20, 20, 10).indices);
  near(side.point[0], 118); assert.deepEqual(side.normal.map((v) => Math.round(v)), [-1, 0, 0]);
  assert.deepEqual(P.measure([0, 0, 0], [3, -4, 12]), { dx: 3, dy: 4, dz: 12, length: 13 });
});

test('the STL file of the plate holds every object, turned, scaled and placed', () => {
  const a = box(20, 10, 30), b = box(10, 10, 10);
  const objects = [
    { positions: P.localize(a.positions).positions, indices: a.indices, item: { x: 60, y: 60, rot: [0, 0, 90], scale: [1, 1, 1] } },
    { positions: P.localize(b.positions).positions, indices: b.indices, item: { x: 150, y: 120, rot: [0, 0, 0], scale: [2, 2, 2] } },
  ];
  const bytes = P.toStl(objects);
  const dv = new DataView(bytes.buffer);
  assert.equal(dv.getUint32(80, true), 24);
  assert.equal(bytes.length, 84 + 24 * 50);
  const xs = [], zs = [];
  for (let t = 0; t < 24; t++) for (let v = 0; v < 3; v++) {
    const o = 84 + t * 50 + 12 + v * 12;
    xs.push(dv.getFloat32(o, true)); zs.push(dv.getFloat32(o + 8, true));
  }
  near(Math.min(...zs), 0, 1e-4);
  near(Math.max(...zs), 30, 1e-4);
  near(Math.min(...xs), 55, 1e-4); // the first box turned: 10 mm wide about x = 60
  near(Math.max(...xs), 160, 1e-4); // the second box doubled: 20 mm wide about x = 150
});

test('the main process writes the plate only from files the person opened, and says what failed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-plate-'));
  const opened = new Set([path.resolve('/models/a.stl'), path.resolve('/models/b.stl')]);
  const checked = (p) => { const f = path.resolve(String(p)); if (!opened.has(f)) throw new Error('That file was not opened in this window.'); return f; };
  let reads = 0;
  const readMesh = async () => { reads += 1; return { ok: true, ...box(10, 10, 10) }; };
  const out = await writePlate([
    { path: '/models/a.stl', x: 100, y: 100 },
    { path: '/models/a.stl', x: 150, y: 100 },
    { path: '/models/b.stl', x: 120, y: 160, scale: [2, 2, 2] },
  ], { checked, readMesh, dir });
  assert.equal(path.basename(out), 'a.stl');
  assert.equal(path.dirname(out), path.join(dir, 'plate'));
  assert.equal(reads, 2, 'a model on the plate twice is read once');
  assert.equal(fs.readFileSync(out).readUInt32LE(80), 36);
  await assert.rejects(writePlate([{ path: '/etc/passwd' }], { checked, readMesh, dir }), /not opened/);
  await assert.rejects(writePlate([], { checked, readMesh, dir }), /nothing on the plate/);
  await assert.rejects(writePlate([{ path: '/models/a.stl' }], { checked, readMesh: async () => ({ ok: false, error: 'bad mesh' }), dir }), /a\.stl could not be read for the plate: bad mesh/);
});

test('the page: the scripts load in order, the slice goes through the plate, and the tools are wired', () => {
  const html = fs.readFileSync(path.join(UI, 'index.html'), 'utf8');
  const at = (f) => html.indexOf(`src="${f}"`);
  assert.ok(at('lib/plate.js') > 0 && at('lib/plate.js') < at('viewer.js'));
  assert.ok(at('plate.js') > at('app.js') && at('plate.js') > at('preparepanel.js'));
  const app = fs.readFileSync(path.join(UI, 'app.js'), 'utf8');
  assert.match(app, /const layout = ui\.plate\.layout\(\);/);
  assert.match(app, /if \(layout\.baked\) opts\.plate = layout\.items;/);
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8');
  assert.match(main, /const \{ plate, estimate, \.\.\.input \} =/);
  assert.match(main, /plateOptions\(input, plate, await slicer\.state\(\)\)/);
  assert.match(app, /opts\.plateSettings = layout\.plateSettings/);
  assert.match(main, /model = await writePlate\(plate,/);
  const page = fs.readFileSync(path.join(UI, 'plate.js'), 'utf8');
  for (const id of ['tool-move', 'tool-rotate', 'tool-scale', 'tool-face', 'tool-measure', 'lf-auto', 'ms-clear', 'btn-add-model', 'btn-arrange', 'btn-undo', 'btn-redo', 'tool-panel', 'sc-lock']) assert.ok(page.includes(`id: '${id}'`), id);
  const kit = fs.readFileSync(path.join(UI, 'kit.js'), 'utf8');
  for (const name of ['move', 'rotate', 'scale', 'grid', 'layflat', 'ruler']) assert.match(kit, new RegExp(`\\n    ${name}: '`), `${name} icon`);
  // More than one plate: each object keeps its plate, Undo covers the plates, and a new model joins
  // the plate shown now while anything is on any plate.
  assert.ok(page.includes("id: 'btn-add-plate'"));
  assert.match(page, /get objects\(\) \{ return this\.all\.filter\(\(o\) => o\.plate === this\.plate\); \}/);
  assert.match(page, /plates: \[\.\.\.state\.plates\], plate: state\.plate/);
  assert.match(page, /const MAX_PLATES = 36;/);
  assert.match(app, /add: anyModel\(\)/);
  const panel = fs.readFileSync(path.join(UI, 'preparepanel.js'), 'utf8');
  assert.doesNotMatch(panel, /Plate 1|plate 1/);
  assert.match(panel, /label: 'Move to a new plate'/);
  assert.match(panel, /label: 'Duplicate', key: 'Ctrl\+D', disabled: !o, run:/);
  assert.match(panel, /label: 'Delete', key: 'Delete', disabled: !o, run:/);
});

// The walls-only engine built from engine/ on this machine, when there is one, slices the plate file.
const engine = process.env.BSG_ENGINE && fs.existsSync(process.env.BSG_ENGINE) ? process.env.BSG_ENGINE : null;
test('the walls-only engine reads the plate file', { skip: engine ? false : 'set BSG_ENGINE to a built bsg-engine to run this' }, async () => {
  const { runEngine } = require('../engine.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-plate-engine-'));
  const a = box(20, 20, 10), b = box(30, 15, 6);
  const file = path.join(dir, 'plate.stl');
  fs.writeFileSync(file, P.toStl([
    { positions: P.localize(a.positions).positions, indices: a.indices, item: { x: 90, y: 128 } },
    { positions: P.localize(b.positions).positions, indices: b.indices, item: { x: 160, y: 128, rot: [0, 0, 45] } },
  ]));
  const info = await runEngine(engine, ['info', file, '--bed', '256']);
  assert.ok(info.ok, info.error);
  assert.equal(info.triangles, 24);
  assert.ok(info.size[0] > 85 && info.size[0] < 100, `both objects across: ${info.size[0]}`);
  near(info.size[2], 10, 1e-3);
});

test('rectangular grids keep model coordinates local across all 36 plates', () => {
  const bed = P.bedGeometry(330);
  assert.deepEqual([bed.width, bed.depth, bed.maxHeight], [330, 320, 325]);
  assert.deepEqual(P.plateOrigin(0, 1, bed), [0, 0]);
  assert.deepEqual(P.plateOrigin(3, 4, bed), [396, -384]);
  assert.deepEqual(P.plateOrigin(35, 36, bed), [1980, -1920]);
  assert.equal(P.arrange([{ id: 1, w: 330, d: 321 }], bed).fits, false);
  assert.deepEqual(P.freeSpot(330, 320, bed), [165, 160]);
  assert.deepEqual(P.checks([{ id: 1, min: [0, 0, 0], max: [330, 320, 326] }], bed).outside, [1]);
});

test('excluded strips are obstacles for adding, arranging and checking parts', () => {
  const bed = { width: 100, depth: 60, exclusions: [{ x: 43, y: 0, width: 14, height: 60 }] };
  assert.equal(P.freeSpot(44, 40, bed), null);
  assert.deepEqual(P.freeSpot(43, 60, bed), [21.5, 30]);
  const list = [1, 2].map((id) => ({ id, w: 41, d: 60 }));
  const { places, fits } = P.arrange(list, bed);
  assert.ok(fits);
  const boxes = list.map(({ id }) => ({ id, min: [places[id].x - 20.5, 0], max: [places[id].x + 20.5, 60] }));
  assert.deepEqual(P.checks(boxes, bed), { outside: [], overlaps: [] });
  assert.deepEqual(P.checks([{ id: 5, min: [40, 5], max: [45, 30] }], bed).outside, [5]);
});

test('each nozzle has independent travel limits during placement and arrangement', () => {
  const bed = P.bedGeometry({ width: 330, depth: 320, maxHeight: 325,
    toolAreas: [{ x: 0, y: 0, width: 325, height: 320, maxHeight: 320 }, { x: 25, y: 0, width: 305, height: 320, maxHeight: 325 }] });
  assert.deepEqual(P.freeSpot(305, 320, P.toolBed(bed, 2)), [177.5, 160]);
  assert.equal(P.freeSpot(306, 320, P.toolBed(bed, 2)), null);
  const { places, fits } = P.arrange([{ id: 1, w: 325, d: 320, nozzle: 1 }], bed);
  assert.ok(fits);
  assert.equal(places[1].x, 162.5);
  assert.equal(P.toolBed(bed, 1).maxHeight, 320);
  assert.equal(bed.maxHeight, 325);
  assert.equal(bed.exclusions.length, 0);
});
