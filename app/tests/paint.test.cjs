'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
// The painting tools (supports, seam and colour) and the Text tool: the brush reach, painting
// that follows a cut, text traced into closed letters with holes, and the page's wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Pt = require('../ui/lib/paint.js');
const Tx = require('../ui/lib/text.js');
const C = require('../ui/lib/cut.js');
const P = require('../ui/lib/plate.js');
const { writePlate } = require('../plate.cjs');

const UI = path.join(__dirname, '../ui');
const near = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);
function box(w, d, h) {
  const v = [];
  for (const z of [0, h]) for (const y of [0, d]) for (const x of [0, w]) v.push(x, y, z);
  const f = [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5];
  return { positions: v, indices: f };
}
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
const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];

test('the brush reaches the faces whose middle is near enough, turned and scaled first', () => {
  const b = box(10, 10, 10);
  const mids = Pt.centroids(b.positions, b.indices, I);
  assert.equal(mids.length, 36);
  // The two triangles of the top face have their middles a little off its centre.
  const top = Pt.reach(mids, [5, 5, 10], 3);
  assert.deepEqual(top, [2, 3]);
  assert.equal(Pt.reach(mids, [5, 5, 10], 100).length, 12);
  const twice = Pt.centroids(b.positions, b.indices, P.linear(P.cleanItem({ scale: [2, 2, 2] })));
  assert.deepEqual(Pt.reach(twice, [10, 10, 20], 6), [2, 3]);
});

test('painting, rubbing out, counting and the triangles drawn for each value', () => {
  const p = Pt.empty(12);
  assert.equal(Pt.apply(p.supports, [2, 3], 1), 2);
  assert.equal(Pt.apply(p.supports, [2, 3], 1), 0, 'painting the same again changes nothing');
  assert.equal(Pt.apply(p.supports, [4, 99, -1], 2), 1, 'triangles past the end are skipped');
  assert.deepEqual(Pt.counts(p.supports), { 1: 2, 2: 1 });
  assert.deepEqual(Array.from(Pt.indicesOf([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], p.supports, 2)), [12, 13, 14]);
  assert.ok(Pt.painted(p, 'supports'));
  assert.ok(!Pt.painted(p, 'seam'));
  const c = Pt.copy(p);
  Pt.apply(p.supports, [2, 3, 4], 0);
  assert.ok(!Pt.anyPainted(p));
  assert.ok(Pt.anyPainted(c), 'a copy for Undo keeps its own painting');
  assert.equal(Pt.copy(null), null);
});

test('only the values each kind of painting has are allowed', () => {
  assert.ok(Pt.allowed('supports', 1) && Pt.allowed('supports', 2) && Pt.allowed('supports', 0));
  assert.ok(!Pt.allowed('supports', 3));
  assert.ok(Pt.allowed('colour', 16) && !Pt.allowed('colour', 17) && !Pt.allowed('colour', 1.5));
  assert.ok(!Pt.allowed('nothing', 1));
  assert.equal(Pt.clampRadius(1000), Pt.MAX_RADIUS);
  assert.equal(Pt.clampRadius(-3), Pt.MIN_RADIUS);
  assert.deepEqual(Pt.rgb('#ff8000').map((v) => Math.round(v * 255)), [255, 128, 0]);
  assert.deepEqual(Pt.rgb('nope'), [0.6, 0.6, 0.6]);
});

test('painting follows the parts of a cut, and the new flat faces start unpainted', () => {
  const b = box(10, 10, 10);
  const p = Pt.empty(12);
  Pt.apply(p.colour, [0, 1], 2); // the bottom face
  Pt.apply(p.seam, [2, 3], 1); // the top face
  const r = C.cut(b.positions, b.indices, 4);
  const low = Pt.follow(p, r.lower.source), high = Pt.follow(p, r.upper.source);
  assert.equal(Pt.counts(low.colour)[2], 2);
  assert.equal(Pt.counts(high.seam)[1], 2);
  assert.ok(!Pt.painted(low, 'seam'));
  assert.ok(!Pt.painted(high, 'colour'));
  assert.equal(Pt.follow(null, r.lower.source), null);
  assert.equal(Pt.follow(Pt.empty(12), r.lower.source), null, 'no painting left gives none');
  assert.deepEqual(Pt.missingInks(low, 1), [2]);
  assert.deepEqual(Pt.missingInks(low, 4), []);
});

// A drawing of a ring 8 mm across with a 4 mm hole, at 0.1 mm a pixel.
function ring() {
  const w = 100, h = 100, a = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = Math.hypot(x - w / 2 + 0.5, y - h / 2 + 0.5);
    a[y * w + x] = d < 40 && d > 20 ? 255 : 0;
  }
  return { a, w, h };
}

test('text is traced into closed letters, with the holes left open', () => {
  const { a, w, h } = ring();
  const loops = Tx.trace(a, w, h);
  assert.equal(loops.length, 2);
  const m = Tx.solid(a, w, h, 0.1, 2);
  assert.equal(openEdges(m), 0);
  near(C.volume(m.positions, m.indices), Math.PI * (16 - 4) * 2, 0.6);
  const zs = Array.from(m.positions).filter((_, i) => i % 3 === 2);
  assert.deepEqual([Math.min(...zs), Math.max(...zs)], [0, 2]);
  assert.equal(Tx.solid(new Uint8Array(100), 10, 10, 0.1, 2), null, 'an empty drawing gives no solid');
});

test('two letters side by side, one with two holes, as in "B" next to "I"', () => {
  const w = 60, h = 40, a = new Uint8Array(w * h);
  const fill = (x0, y0, x1, y1, v) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) a[y * w + x] = v; };
  fill(5, 5, 25, 35, 255); fill(10, 10, 20, 15, 0); fill(10, 22, 20, 30, 0); fill(35, 5, 55, 35, 255);
  const m = Tx.solid(a, w, h, 0.5, 3);
  assert.equal(openEdges(m), 0);
  near(C.volume(m.positions, m.indices), ((600 - 50 - 80) + 600) * 0.25 * 3, 1);
  assert.equal(Tx.trace(a, w, h).length, 4);
});

test('text settings are checked: length, font, size and depth', () => {
  const t = Tx.clean({ text: 'a'.repeat(100) + '\n', font: 'Comic', size: 9999, depth: -1, bold: 1 });
  assert.equal(t.text.length, Tx.MAX_CHARS);
  assert.equal(t.font, 'Inter');
  assert.equal(t.size, Tx.LIMITS.size[1]);
  assert.equal(t.depth, Tx.LIMITS.depth[0]);
  assert.equal(t.bold, true);
  assert.equal(Tx.clean({ text: 'x\ty' }).text, 'x y');
  assert.equal(Tx.clean(null).size, 10);
});

test('a plate of text alone is written with no model file', async () => {
  const os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-text-'));
  const { a, w, h } = ring();
  const m = Tx.solid(a, w, h, 0.1, 2);
  const checked = () => { throw new Error('That file was not opened here.'); };
  const out = await writePlate([{ path: null, x: 128, y: 128, mesh: { positions: m.positions, indices: m.indices } }], { checked, readMesh: async () => ({ ok: false }), dir });
  assert.equal(path.basename(out), 'Text plate.stl');
  assert.equal(fs.readFileSync(out).readUInt32LE(80), m.indices.length / 3);
  await assert.rejects(writePlate([{ path: null, x: 1, y: 1 }], { checked, readMesh: async () => ({ ok: false }), dir }), /not opened/);
});

test('Paint and Text are on the plate', () => {
  const plate = fs.readFileSync(path.join(UI, 'plate.js'), 'utf8');
  const html = fs.readFileSync(path.join(UI, 'index.html'), 'utf8');
  const kit = fs.readFileSync(path.join(UI, 'kit.js'), 'utf8');
  const viewer = fs.readFileSync(path.join(UI, 'viewer.js'), 'utf8');
  const panel = fs.readFileSync(path.join(UI, 'preparepanel.js'), 'utf8');
  const order = ['lib/cut.js', 'lib/paint.js', 'lib/text.js', 'src="plate.js"'].map((s) => html.indexOf(s));
  assert.ok(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1])), 'cut.js, paint.js and text.js load before plate.js');
  for (const icon of ['brush', 'eraser', 'text']) assert.match(kit, new RegExp(`\\n\\s+${icon}: '`));
  for (const id of ['tool-paint', 'tool-text', 'pt-kind', 'pt-values', 'pt-r', 'pt-range', 'pt-clear', 'pt-note', 'tx-text', 'tx-font', 'tx-size', 'tx-depth', 'tx-bold', 'tx-italic', 'tx-go']) assert.ok(plate.includes(`'${id}'`), id);
  assert.match(plate, /id: 'tx-go', dataset: \{ g: 'cta' \}/);
  assert.match(plate, /label: 'Paint', key: 'P'/);
  assert.match(plate, /label: 'Text', key: 'T'/);
  assert.match(plate, /paint: Pt\.copy\(o\.paint\)/);
  assert.match(plate, /Pt\.follow\(o\.paint, part\.source\)/);
  assert.match(plate, /The slicing engines do not use it yet/);
  assert.match(viewer, /POLYGON_OFFSET_FILL/);
  assert.match(panel, /inks: \(\) => P\.slots\(state\.slots, state\.colours\)/);
});
