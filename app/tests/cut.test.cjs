'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
// The Cut tool: an object cut flat at a height into two closed parts that hold the whole volume,
// a cut through a hole, cut parts written into the plate's STL file, and the page's wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const C = require('../ui/lib/cut.js');
const P = require('../ui/lib/plate.js');
const { writePlate, meshOf } = require('../plate.cjs');

const UI = path.join(__dirname, '../ui');
const near = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);

function box(w, d, h) {
  const v = [];
  for (const z of [0, h]) for (const y of [0, d]) for (const x of [0, w]) v.push(x, y, z);
  const f = [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5];
  return { positions: v, indices: f };
}
// A square tube 20 mm across with a 10 mm hole, 10 mm high.
function tube() {
  const pos = [], idx = [];
  const ring = (s, z) => [[s[0], s[0], z], [s[1], s[0], z], [s[1], s[1], z], [s[0], s[1], z]];
  const add = (p) => { pos.push(...p); return pos.length / 3 - 1; };
  const O0 = ring([0, 20], 0).map(add), O1 = ring([0, 20], 10).map(add), I0 = ring([5, 15], 0).map(add), I1 = ring([5, 15], 10).map(add);
  const quad = (a, b, c, d) => idx.push(a, b, c, a, c, d);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    quad(O0[i], O0[j], O1[j], O1[i]);
    quad(I0[j], I0[i], I1[i], I1[j]);
    quad(O1[i], O1[j], I1[j], I1[i]);
    quad(O0[j], O0[i], I0[i], I0[j]);
  }
  return { positions: pos, indices: idx };
}
// Edges used once each way: a closed surface has none left over.
function openEdges(m) {
  const e = new Map();
  for (let k = 0; k < m.indices.length; k += 3) for (let s = 0; s < 3; s++) {
    const key = `${m.indices[k + s]},${m.indices[k + (s + 1) % 3]}`;
    e.set(key, (e.get(key) || 0) + 1);
  }
  let bad = 0;
  for (const [k, v] of e) { const [a, b] = k.split(','); if (e.get(`${b},${a}`) !== v) bad++; }
  return bad;
}
const zRange = (m) => { let lo = Infinity, hi = -Infinity; for (let i = 2; i < m.positions.length; i += 3) { lo = Math.min(lo, m.positions[i]); hi = Math.max(hi, m.positions[i]); } return [lo, hi]; };

test('a box cut at 4 mm: two closed parts that hold the whole volume', () => {
  const b = box(20, 20, 10);
  near(C.volume(b.positions, b.indices), 4000);
  const r = C.cut(b.positions, b.indices, 4);
  assert.equal(r.open, 0);
  assert.equal(r.loops, 1);
  near(C.volume(r.lower.positions, r.lower.indices), 1600);
  near(C.volume(r.upper.positions, r.upper.indices), 2400);
  assert.equal(openEdges(r.lower), 0);
  assert.equal(openEdges(r.upper), 0);
  assert.deepEqual(zRange(r.lower), [0, 4]);
  assert.deepEqual(zRange(r.upper), [4, 10]);
});

test('a cut through a tube keeps the hole open in both cut faces', () => {
  const t = tube();
  near(C.volume(t.positions, t.indices), 3000);
  const r = C.cut(t.positions, t.indices, 3);
  assert.equal(r.loops, 2);
  near(C.volume(r.lower.positions, r.lower.indices), 900);
  near(C.volume(r.upper.positions, r.upper.indices), 2100);
  assert.equal(openEdges(r.lower), 0);
  assert.equal(openEdges(r.upper), 0);
});

test('a cut at the very bottom, the top or outside leaves one part missing', () => {
  const b = box(10, 10, 10);
  for (const h of [-1, 0, 10, 12]) {
    const r = C.cut(b.positions, b.indices, h);
    assert.ok(!r.lower || !r.upper, `a cut at ${h} mm made two parts`);
  }
});

test('turn and scale are baked into the points before a cut', () => {
  const b = box(10, 20, 30);
  const m = P.linear(P.cleanItem({ rot: [90, 0, 0], scale: [2, 1, 1] }));
  const baked = C.bake(b.positions, m);
  const lb = P.localBounds({ rot: [0, 0, 0], scale: [1, 1, 1] }, baked);
  near(lb.max[0] - lb.min[0], 20);
  near(lb.max[2] - lb.min[2], 20);
  near(C.volume(baked, b.indices), 12000);
});

test('the flat face is made into triangles round a hole', () => {
  const pts = { a: [0, 0], b: [10, 0], c: [10, 10], d: [0, 10], e: [3, 3], f: [3, 7], g: [7, 7], h: [7, 3] };
  const v = (id) => ({ id, p: pts[id] });
  const tris = C.triangulate(['a', 'b', 'c', 'd'].map(v), [['e', 'f', 'g', 'h'].map(v)]);
  let area = 0;
  for (const [a, b, c] of tris.map((t) => t.map((id) => pts[id]))) {
    const turn = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    assert.ok(turn > 0, 'each triangle goes round anticlockwise');
    area += turn / 2;
  }
  near(area, 84);
  near(C.signedArea(['a', 'b', 'c', 'd'].map((id) => pts[id])), 100);
});

test('cut parts go into the plate file with their own points, checked first', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-cut-'));
  const checked = (p) => { if (p !== '/models/a.stl') throw new Error('That file was not opened here.'); return p; };
  let reads = 0;
  const readMesh = async () => { reads++; return { ok: true, ...box(10, 10, 10) }; };
  const r = C.cut(box(10, 10, 10).positions, box(10, 10, 10).indices, 5);
  const mesh = { positions: Array.from(r.lower.positions), indices: Array.from(r.lower.indices) };
  const out = await writePlate([
    { path: '/models/a.stl', x: 100, y: 100, mesh },
    { path: '/models/a.stl', x: 140, y: 100, mesh: { positions: r.upper.positions, indices: r.upper.indices } },
  ], { checked, readMesh, dir });
  assert.equal(reads, 0, 'a cut part is not read from its file again');
  assert.equal(fs.readFileSync(out).readUInt32LE(80), (r.lower.indices.length + r.upper.indices.length) / 3);
  assert.throws(() => meshOf({ positions: [0, 0, 0, 1, 1], indices: [0, 0, 0] }, 'a.stl'), /could not be read/);
  assert.throws(() => meshOf({ positions: [0, 0, 0, 1, 1, 1, 2, 2, 2], indices: [0, 1, 3] }, 'a.stl'), /could not be read/);
  assert.throws(() => meshOf({ positions: [0, 0, NaN, 1, 1, 1, 2, 2, 2], indices: [0, 1, 2] }, 'a.stl'), /could not be read/);
  assert.throws(() => meshOf({ positions: 'no', indices: [0, 1, 2] }, 'a.stl'), /could not be read/);
  await assert.rejects(writePlate([{ path: '/etc/passwd', mesh }], { checked, readMesh, dir }), /not opened/);
});

test('the Cut tool is on the plate', () => {
  const plate = fs.readFileSync(path.join(UI, 'plate.js'), 'utf8');
  const html = fs.readFileSync(path.join(UI, 'index.html'), 'utf8');
  const kit = fs.readFileSync(path.join(UI, 'kit.js'), 'utf8');
  assert.match(html, /<script src="lib\/cut\.js"><\/script>/);
  assert.ok(html.indexOf('lib/cut.js') < html.indexOf('plate.js"></script>\n') || html.indexOf('lib/cut.js') < html.lastIndexOf('src="plate.js"'));
  assert.match(kit, /\n\s+cut: '/);
  for (const id of ['tool-cut', 'ct-h', 'ct-range', 'ct-keep-top', 'ct-keep-bottom', 'ct-flip', 'ct-go', 'ct-note']) assert.ok(plate.includes(`'${id}'`), id);
  assert.match(plate, /id: 'ct-go', dataset: \{ g: 'cta' \}/);
  assert.match(plate, /label: 'Cut', key: 'C'/);
  assert.match(plate, /o\.made \? \{ mesh:/);
  assert.match(plate, /Cut the picked object/);
});
