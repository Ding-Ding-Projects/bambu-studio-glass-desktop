import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const D = require('../src/draw-core.js');

const line = (pen, n = 20, extra = {}) => ({ id: 1, pen, color: '#ff5a5f', width: 6, opacity: 1, label: 'x', pts: Array.from({ length: n }, (_, i) => [10 + i * 10, 50, 0.5, i * 16]), ...extra });

test('every pen and shape has a name, a key and a tip, and keys do not repeat', () => {
  const keys = new Set();
  for (const p of D.PENS) {
    assert.ok(p.name && p.key && p.tip, p.id);
    assert.ok(!keys.has(p.key), p.key);
    keys.add(p.key);
  }
  assert.deepEqual(D.PENS.slice(0, 7).map((p) => p.key), ['1', '2', '3', '4', '5', '6', '7']);
  assert.equal(D.PEN.eraser.key, 'E');
});

test('shift lock keeps the ends and snaps to 15 degree steps', () => {
  const s = D.straighten([[0, 0], [5, 3], [100, 4]]);
  assert.equal(s.length, 2);
  assert.deepEqual(s[0], [0, 0]);
  assert.ok(Math.abs(s[1][1]) < 1e-9, 'a nearly flat stroke becomes flat');
  assert.ok(Math.abs(s[1][0] - Math.hypot(100, 4)) < 1e-9);
  const d = D.straighten([[0, 0], [70, 72]]);
  assert.ok(Math.abs(d[1][0] - d[1][1]) < 1e-9, 'close to 45 degrees becomes 45');
});

test('ballpoint is even, fountain thins when fast, brush tapers at both ends', () => {
  const even = D.widths(line('ballpoint'));
  assert.ok(even.every((w) => w === 6));
  const slow = D.widths(line('fountain', 10, { pts: Array.from({ length: 10 }, (_, i) => [i * 2, 0, 0.5, i * 40]) }));
  const fast = D.widths(line('fountain', 10, { pts: Array.from({ length: 10 }, (_, i) => [i * 60, 0, 0.5, i * 8]) }));
  assert.ok(fast[5] < slow[5], `fast ${fast[5]} is thinner than slow ${slow[5]}`);
  const brush = D.widths(line('brush', 21));
  assert.ok(brush[0] < brush[10] && brush[20] < brush[10]);
  const pressed = D.widths(line('pencil', 3, { pts: [[0, 0, 1, 0], [5, 0, 1, 16], [9, 0, 1, 32]] }));
  const light = D.widths(line('pencil', 3, { pts: [[0, 0, 0.1, 0], [5, 0, 0.1, 16], [9, 0, 0.1, 32]] }));
  assert.ok(pressed[1] > light[1], 'pressure makes the pencil wider');
});

test('each pen draws as its board says', () => {
  const hl = D.layers(line('highlighter'));
  assert.equal(hl.length, 1);
  assert.equal(hl[0].blend, 'multiply');
  assert.ok(hl[0].alpha <= 0.45);
  const neon = D.layers(line('neon'));
  assert.equal(neon.length, 3);
  assert.ok(neon[0].glow > 0);
  assert.ok(neon[2].white);
  assert.equal(D.layers(line('marker'))[0].cap, 'square');
  const p1 = D.layers(line('pencil'));
  const p2 = D.layers(line('pencil'));
  assert.equal(p1.length, 3);
  assert.deepEqual(p1, p2, 'the pencil grain is the same each time it is drawn');
  const dot = D.layers(line('ballpoint', 1));
  assert.equal(dot[0].parts[0].pts.length, 2, 'a single tap still draws a dot');
});

test('shapes: line, arrow with a head, box and ring', () => {
  const two = (pen) => ({ id: 3, pen, color: '#000', width: 4, opacity: 1, pts: [[0, 0], [100, 50]] });
  assert.equal(D.shapePath(two('line')).pts.length, 2);
  const arrow = D.shapePath(two('arrow'));
  assert.equal(arrow.head.length, 3);
  assert.deepEqual(arrow.head[1], [100, 50]);
  const box = D.shapePath(two('box'));
  assert.ok(box.closed);
  assert.deepEqual(box.pts, [[0, 0], [100, 0], [100, 50], [0, 50]]);
  const ring = D.shapePath(two('ring'));
  assert.ok(ring.closed && ring.pts.length === 64);
  assert.ok(ring.pts.every(([x, y]) => Math.abs(((x - 50) / 50) ** 2 + ((y - 25) / 25) ** 2 - 1) < 1e-9));
  assert.equal(D.layers(two('arrow'))[0].parts.length, 2);
});

test('the eraser takes only the touched part and splits a stroke in two', () => {
  let id = 10;
  const s = line('ballpoint', 21); // x from 10 to 210 on y 50
  const after = D.erase([s], 110, 50, 15, () => ++id);
  assert.equal(after.length, 2);
  assert.ok(after[0].pts.every((p) => p[0] < 95));
  assert.ok(after[1].pts.every((p) => p[0] > 125));
  assert.equal(after[0].id, 1);
  assert.equal(after[1].id, 11);
  const named = D.erase([Object.assign({}, s, { label: 'Ballpoint 1' })], 110, 50, 15, () => ++id);
  assert.deepEqual(named.map((t) => t.label), ['Ballpoint 1', 'Ballpoint 1, piece 2'], 'the cut-off part gets its own name');
  const again = D.erase(named, 50, 50, 10, () => ++id);
  assert.deepEqual(again.map((t) => t.label), ['Ballpoint 1', 'Ballpoint 1, piece 3', 'Ballpoint 1, piece 2'], 'names stay different after a second cut');
  const untouched = [line('ballpoint')];
  assert.equal(D.erase(untouched, 500, 500, 10, () => 0), untouched, 'nothing touched gives back the same list');
  const shape = { id: 5, pen: 'box', color: '#000', width: 3, opacity: 1, pts: [[0, 0], [100, 100]] };
  assert.equal(D.erase([shape], 50, 2, 5, () => 0).length, 0, 'a touched shape goes whole');
  assert.equal(D.erase([shape], 50, 50, 5, () => 0).length, 1, 'inside a box is not its outline');
  const end = D.erase([line('ballpoint', 3)], 10, 50, 2, () => 99);
  assert.equal(end.length, 1);
  assert.equal(end[0].pts.length, 2);
});

test('highlighters are drawn first, so they stay under', () => {
  const a = line('ballpoint', 3, { id: 1 });
  const b = line('highlighter', 3, { id: 2 });
  assert.deepEqual(D.order([a, b]).map((s) => s.id), [2, 1]);
});

test('SVG export holds the picture, every stroke with its label, and the glow', () => {
  const svg = D.toSvg([line('neon', 4, { label: 'Glow "here" <now>' }), line('highlighter', 4, { id: 2, label: 'Band' })], 320, 200, { href: 'data:image/png;base64,AAAA' });
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="320" height="200" viewBox="0 0 320 200">/);
  assert.match(svg, /<image href="data:image\/png;base64,AAAA"/);
  assert.match(svg, /<filter id="glow1"/);
  assert.match(svg, /data-label="Glow &quot;here&quot; &lt;now>"/);
  assert.ok(svg.indexOf('data-label="Band"') < svg.indexOf('data-label="Glow'), 'highlighter first');
  assert.match(svg, /mix-blend-mode:multiply/);
  const blank = D.toSvg([], 100, 80, null, '#fafafa');
  assert.match(blank, /<rect width="100" height="80" fill="#fafafa"\/>/);
});

test('new strokes are named by pen and count', () => {
  assert.equal(D.labelFor([], 'marker'), 'Marker 1');
  assert.equal(D.labelFor([{ pen: 'marker' }, { pen: 'pencil' }], 'marker'), 'Marker 2');
});
