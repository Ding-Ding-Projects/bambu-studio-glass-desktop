// Tests for the bridge between the window and the C++ engine.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { findEngine, runEngine, sliceArgs, parseOutput } = require('../engine.cjs');

test('parseOutput reads the last line as JSON', () => {
  assert.deepEqual(parseOutput('note\n{"ok":true,"n":2}\n'), { ok: true, n: 2 });
  assert.throws(() => parseOutput(''), /printed nothing/);
});

test('sliceArgs keeps good numbers and replaces bad ones', () => {
  const a = sliceArgs('m.stl', 'o.gcode', { layerHeight: 0.12, speed: 'fast', bedTemp: 500 });
  const val = (flag) => a[a.indexOf(flag) + 1];
  assert.equal(a[0], 'slice');
  assert.equal(val('--layer-height'), '0.12');
  assert.equal(val('--speed'), '60');
  assert.equal(val('--bed-temp'), '55');
});

test('runEngine reports a missing engine', async () => {
  const r = await runEngine(null, ['version']);
  assert.equal(r.ok, false);
});

const engine = findEngine();
test('engine slices a box and reads the G-code back', { skip: !engine && 'engine not built' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-test-'));
  const stl = path.join(dir, 'box.stl');
  // A 10 mm cube as ASCII STL.
  const v = [[0,0,0],[10,0,0],[10,10,0],[0,10,0],[0,0,10],[10,0,10],[10,10,10],[0,10,10]];
  const f = [[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]];
  let s = 'solid box\n';
  for (const t of f) {
    s += ' facet normal 0 0 0\n  outer loop\n';
    for (const i of t) s += `   vertex ${v[i].join(' ')}\n`;
    s += '  endloop\n endfacet\n';
  }
  fs.writeFileSync(stl, s + 'endsolid box\n');

  const info = await runEngine(engine, ['info', stl]);
  assert.equal(info.ok, true, info.error);
  assert.equal(info.triangles, 12);

  const out = path.join(dir, 'box.gcode');
  const sliced = await runEngine(engine, sliceArgs(stl, out, { layerHeight: 0.2 }));
  assert.equal(sliced.ok, true, sliced.error);
  assert.equal(sliced.layers, 50);

  const read = await runEngine(engine, ['gcode', out]);
  assert.equal(read.ok, true, read.error);
  assert.equal(read.layers.length, 50);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('mesh points read back as the same floats the model holds', { skip: !engine && 'engine not built' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-test-'));
  // A wedge with faces just under two slicing planes: rounded to a few decimals they land on them.
  const low = Math.fround(1.499996), high = Math.fround(4.2999954);
  const v = [[0, 0, 0], [10, 0, 0], [0, 10, low], [0, 0, high]];
  const f = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]];
  const stl = Buffer.alloc(84 + f.length * 50);
  stl.writeUInt32LE(f.length, 80);
  f.forEach((face, i) => face.forEach((p, k) => v[p].forEach((c, axis) => stl.writeFloatLE(c, 84 + i * 50 + 12 + k * 12 + axis * 4))));
  const file = path.join(dir, 'wedge.stl');
  fs.writeFileSync(file, stl);

  const info = await runEngine(engine, ['info', file, '--mesh', '--bed', '256']);
  assert.equal(info.ok, true, info.error);
  const heights = new Set(info.positions.filter((_, i) => i % 3 === 2).map(Math.fround));
  assert.deepEqual([...heights].sort((a, b) => a - b), [0, low, high]);
  fs.rmSync(dir, { recursive: true, force: true });
});
