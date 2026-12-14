// Tests for the G-code reader behind Preview, the wording and colour library the page
// uses, and the wiring between the page, the preferences and the reader.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { GcodeParser, parseGcode, readGcodeFile, parseDuration, MAX_MOVES, TRAVEL } = require('../gcode-reader.cjs');
const view = require('../ui/lib/gcodeview.js');
const prefs = require('../ui/lib/prefs.js');
const { makeGcode } = require('./make-gcode.cjs');
const { findEngine, runEngine } = require('../engine.cjs');

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what || 'value'}: ${a} is within ${tol} of ${b}`);
const sum = (list, pick) => list.reduce((a, v) => a + pick(v), 0);
const printing = (L) => [...L.kind].filter((k) => k !== TRAVEL).length;
const lengthOf = (L, only) => {
  let len = 0;
  for (let i = 0; i < L.moves; i++) {
    if (only !== undefined && (L.kind[i] === TRAVEL) !== (only === 'travel')) continue;
    len += Math.hypot(L.xy[i * 4 + 2] - L.xy[i * 4], L.xy[i * 4 + 3] - L.xy[i * 4 + 1]);
  }
  return len;
};

const sample = makeGcode({ layers: 30 });
const data = parseGcode(sample.text);

// ---------- the reader ----------

test('the sample file reads as its layers, totals and settings', () => {
  assert.equal(data.ok, true);
  assert.equal(data.layers.length, 30);
  assert.equal(data.truncated, false);
  assert.equal(sum(data.layers, (L) => L.moves), data.moves);
  near(data.filament_mm, sample.used[0] + sample.used[1], 0.5, 'Ink length');
  assert.equal(data.timeSource, 'file');
  assert.equal(data.estimated_seconds, 1187);
  assert.equal(data.inks.length, 2);
  assert.deepEqual(data.inks.map((u) => u.slot), [1, 2]);
  assert.equal(data.inks[0].colour.toLowerCase(), '#2e9e5b');
  near(sum(data.inks, (u) => u.grams), data.grams, 0.011, 'grams by slot');
  assert.equal(data.gramsAssumed, false);
  assert.ok(data.cost > 0);
  assert.ok(data.inkChanges > 0);
  assert.equal(data.meta.layerHeight, 0.2);
  assert.equal(data.meta.nozzle, 0.4);
  assert.match(data.meta.slicer, /^BambuStudio /);
  for (const L of data.layers) {
    assert.ok(L.xy instanceof Float32Array && L.kind instanceof Uint8Array && L.speed instanceof Float32Array);
    assert.equal(L.xy.length, L.moves * 4);
    for (const k of ['kind', 'speed', 'width', 'flow', 'fan', 'temp', 'tool']) assert.equal(L[k].length, L.moves, k);
    near(L.height, 0.2, 1e-6, 'layer height');
  }
  for (let i = 1; i < data.layers.length; i++) assert.ok(data.layers[i].z > data.layers[i - 1].z, 'layers go up');
});

test('layer and line type times add up to the total the slicer wrote', () => {
  near(sum(data.layers, (L) => L.time), data.estimated_seconds, 0.5, 'layer times');
  near(sum(data.features, (f) => f.seconds), data.estimated_seconds, 0.5, 'line type times');
  assert.equal(data.features[TRAVEL].name, 'Travel');
  const names = data.features.map((f) => f.name);
  for (const name of ['Inner wall', 'Outer wall', 'Sparse infill', 'Top surface', 'Bottom surface', 'Bridge', 'Support', 'Prime tower']) assert.ok(names.includes(name), name);
  assert.ok(!names.includes('Extrusion'), 'unnamed moves are listed as Custom when the file names its line types');
  assert.ok(names.includes('Custom'));
});

test('what a printer draws before the first marked layer joins that layer', () => {
  const first = data.layers[0];
  const custom = data.features.findIndex((f) => f.name === 'Custom');
  assert.equal(first.kind[0], custom, 'the purge line is the first move of the first layer');
  near(first.z, 0.2, 1e-6, 'the first layer keeps its own height');
  assert.equal(data.bounds[1], 1, 'the purge line counts toward the drawn area');
});

test('fan, nozzle temperature and Ink slot are kept for every move', () => {
  const first = data.layers[0], late = data.layers[24];
  assert.equal(first.fan[first.moves - 1], 0);
  assert.equal(first.temp[first.moves - 1], 220);
  assert.equal(late.fan[late.moves - 1], 100);
  assert.equal(late.temp[late.moves - 1], 215);
  assert.deepEqual([...new Set(late.tool)].sort(), [0, 1]);
  assert.deepEqual([...new Set(first.tool)], [0]);
});

test('a file with no layer marks starts a layer at each new printing height', () => {
  const g = [
    'G90', 'M83', 'G1 Z0.3 F600', 'G1 X0 Y0 F6000',
    'G1 X10 Y0 E0.5 F1200', 'G1 X10 Y10 E0.5',
    'G1 Z0.9 F600', 'G1 X5 Y10 F6000',                 // a hop: nothing printed up here
    'G1 Z0.6 F600', 'G1 X0 Y10 E0.5 F1200', 'G1 X0 Y0 E0.5',
  ].join('\n');
  const r = parseGcode(g);
  assert.equal(r.ok, true);
  assert.deepEqual(r.layers.map((L) => Math.round(L.z * 10) / 10), [0.3, 0.6]);
  assert.deepEqual(r.layers.map(printing), [2, 2]);
  near(r.layers[1].height, 0.3, 1e-6, 'height from the step between layers');
  assert.equal(r.timeSource, 'moves');
  assert.equal(r.gramsAssumed, true);
  near(r.filament_mm, 2, 1e-6, 'Ink length');
  // 35 mm at 20 mm/s, plus a short travel at 100 mm/s.
  assert.ok(r.estimated_seconds > 1.75 && r.estimated_seconds < 3, `time from the moves: ${r.estimated_seconds}`);
  assert.equal(r.features[1].name, 'Extrusion');
});

test('arcs are drawn as short straight pieces of the right length', () => {
  const head = ['G90', 'M83', 'G1 Z0.2 F600', 'G1 X10 Y0 F6000'];
  // Half a circle of radius 10 around the origin, counter clockwise then clockwise.
  for (const [cmd, tail] of [['G3', 'I-10 J0'], ['G2', 'I-10 J0'], ['G3', 'R10'], ['G2', 'R10']]) {
    const r = parseGcode(head.concat(`${cmd} X-10 Y0 ${tail} E1 F1200`).join('\n'));
    assert.equal(r.ok, true, cmd);
    const L = r.layers[0];
    assert.ok(printing(L) >= 12, `${cmd} ${tail}: ${printing(L)} pieces`);
    near(lengthOf(L, 'print'), Math.PI * 10, 0.05, `${cmd} ${tail} length`);
    near(r.filament_mm, 1, 1e-4, 'Ink is shared over the pieces');
    const ys = []; for (let i = 0; i < L.moves; i++) ys.push(L.xy[i * 4 + 3]);
    const top = Math.max(...ys), bottom = Math.min(...ys);
    if (cmd === 'G3') near(top, 10, 0.05, 'counter clockwise goes over the top'); else near(bottom, -10, 0.05, 'clockwise goes under');
  }
  // A full circle: the end is the start.
  const full = parseGcode(head.concat('G2 X10 Y0 I-10 J0 E2 F1200').join('\n'));
  near(lengthOf(full.layers[0], 'print'), 2 * Math.PI * 10, 0.1, 'full circle');
});

test('absolute and relative Ink distances read the same', () => {
  const rel = parseGcode(['G90', 'M83', 'G1 Z0.2', 'G1 X0 Y0', 'G1 X10 E1 F1200', 'G1 E-0.8', 'G1 X20 F6000', 'G1 E0.8', 'G1 X30 E1 F1200'].join('\n'));
  const abs = parseGcode(['G90', 'M82', 'G92 E0', 'G1 Z0.2', 'G1 X0 Y0', 'G1 X10 E1 F1200', 'G1 E0.2', 'G1 X20 F6000', 'G1 E1', 'G92 E0', 'G1 X30 E1 F1200'].join('\n'));
  for (const r of [rel, abs]) {
    assert.equal(r.ok, true);
    assert.deepEqual([...r.layers[0].kind].map((k) => (k === TRAVEL ? 't' : 'p')).join(''), 'ptp');
  }
  near(rel.filament_mm, abs.filament_mm, 1e-6, 'Ink length');
  // Relative positions work too.
  const moved = parseGcode(['G91', 'M83', 'G1 Z0.2', 'G1 X10 E1 F1200', 'G1 Y10 E1'].join('\n'));
  assert.deepEqual([...moved.layers[0].xy].slice(-2), [10, 10]);
});

test('H2C preparation before the first layer stays out of the layer count', () => {
  const lines = [
    '; total layer number: 2', 'G90', 'M83',
    'G1 X0 Y0 Z5.8 F6000', 'G1 X1 E1 F600',
    '; CHANGE_LAYER', '; Z_HEIGHT: 0.2', 'G1 Z0.2', 'G1 X11 E1',
    '; CHANGE_LAYER', '; Z_HEIGHT: 0.4', 'G1 Z0.4', 'G1 X21 E1'
  ];
  const expected = parseGcode(lines.join('\n'));
  assert.deepEqual(expected.layers.map(layer => layer.z), [0.2, 0.4]);
  assert.equal(expected.filament_mm, 3, 'include the material used during preparation');
  for (const key of ['layer_change_gcode', 'CHANGE_LAYER_GCODE']) {
    const header = '; ' + key + ' = ; layer num/total_layer_count: {layer_num+1}/[total_layer_count]\\nM73 L{layer_num+1}';
    const actual = parseGcode([header, ...lines].join('\r\n'));
    assert.deepEqual(actual.layers.map(layer => layer.z), [0.2, 0.4]);
    assert.deepEqual(actual.layers, expected.layers);
    assert.equal(actual.filament_mm, expected.filament_mm);
    assert.equal(actual.estimated_seconds, expected.estimated_seconds);
  }
});

test('a layer configuration field does not disable height-based layer detection', () => {
  const result = parseGcode(['; layer_change_gcode = ', 'G90', 'M83', 'G1 X0 Y0 Z0.2 F600',
    'G1 X10 E1', 'G1 Z0.4', 'G1 X0 E1'].join('\n'));
  assert.deepEqual(result.layers.map(layer => layer.z), [0.2, 0.4]);
});

test('line width comes from the file, or from the flow when the file gives none', () => {
  const area = Math.PI * (1.75 / 2) ** 2;
  const e = 10 * 0.45 * 0.2 / area;
  const base = ['G90', 'M83', '; LAYER_CHANGE', '; LAYER_HEIGHT: 0.2', 'G1 Z0.2', 'G1 X0 Y0 F6000'];
  const noted = parseGcode(base.concat('; LINE_WIDTH: 0.62', `G1 X10 E${e.toFixed(5)} F1800`).join('\n'));
  near(noted.layers[0].width[noted.layers[0].moves - 1], 0.62, 1e-6, 'width from the comment');
  const worked = parseGcode(base.concat(`G1 X10 E${e.toFixed(5)} F1800`).join('\n'));
  // Slicers take a line to be a flat strip with round ends, so the same plastic is a little wider than a plain box.
  near(worked.layers[0].width[worked.layers[0].moves - 1], 0.45 + 0.2 * (1 - Math.PI / 4), 0.005, 'width from the flow');
  near(worked.layers[0].flow[worked.layers[0].moves - 1], 0.45 * 0.2 * 30, 0.01, 'flow in cubic mm a second');
  near(worked.layers[0].speed[worked.layers[0].moves - 1], 30, 1e-6, 'speed in mm a second');
});

test('other slicers: Cura and PrusaSlicer headers and names are understood', () => {
  const cura = parseGcode([';FLAVOR:Marlin', ';TIME:120', ';Filament used: 0.5m', ';Generated with Cura_SteamEngine 5.6.0', 'G90', 'M82', 'G92 E0',
    ';LAYER:0', ';TYPE:WALL-OUTER', 'G1 Z0.2 F600', 'G0 X0 Y0 F6000', 'G1 X10 E1 F1200', ';TYPE:FILL', 'G1 X10 Y10 E2',
    ';LAYER:1', ';TYPE:WALL-INNER', 'G1 Z0.4', 'G1 X0 Y10 E3'].join('\n'));
  assert.equal(cura.ok, true);
  assert.equal(cura.layers.length, 2);
  assert.equal(cura.estimated_seconds, 120);
  assert.equal(cura.timeSource, 'file');
  near(cura.filament_mm, 500, 1e-6, 'the stated length wins');
  assert.deepEqual(cura.features.slice(1).map((f) => f.name), ['Outer wall', 'Sparse infill', 'Inner wall']);
  assert.match(cura.meta.slicer, /Cura/);

  const prusa = parseGcode(['; generated by PrusaSlicer 2.7.1', 'G90', 'M83', ';LAYER_CHANGE', ';Z:0.2', ';HEIGHT:0.2', 'G1 Z0.2', 'G1 X0 Y0 F6000',
    ';TYPE:External perimeter', ';WIDTH:0.45', 'G1 X10 E0.4 F1500', '; filament used [mm] = 0.40', '; filament used [g] = 0.01',
    '; estimated printing time (normal mode) = 1h 2m 3s', '; filament_type = PETG', '; nozzle_diameter = 0.6'].join('\n'));
  assert.equal(prusa.estimated_seconds, 3723);
  assert.equal(prusa.features[1].name, 'External perimeter');
  assert.equal(prusa.inks[0].type, 'PETG');
  assert.equal(prusa.meta.nozzle, 0.6);
  assert.equal(prusa.gramsAssumed, false);
});

test('durations in the header read in every form the slicers write', () => {
  assert.equal(parseDuration('19m 47s'), 1187);
  assert.equal(parseDuration('1d 2h 3m 4s'), 93784);
  assert.equal(parseDuration('2h'), 7200);
  assert.equal(parseDuration('654'), 654);
  assert.equal(parseDuration('soon'), 0);
});

test('a very large file keeps its totals and draws up to the limit', () => {
  assert.equal(MAX_MOVES, 1500000);
  const parser = new GcodeParser({ maxMoves: 500 });
  for (const line of sample.text.split('\n')) parser.line(line);
  const cut = parser.finish();
  assert.equal(cut.ok, true);
  assert.equal(cut.truncated, true);
  assert.equal(cut.moves, 500);
  assert.equal(sum(cut.layers, (L) => L.moves), 500);
  near(cut.filament_mm, data.filament_mm, 1e-6, 'Ink length covers the whole file');
  assert.equal(cut.estimated_seconds, data.estimated_seconds);
  assert.equal(cut.layers.length, data.layers.length);
});

test('a file with nothing to print says so, and a missing file is an error, not a crash', async () => {
  for (const text of ['', '; just a note', 'G28\nG1 X10 Y10 F3000\nM104 S200', 'hello world']) {
    const r = parseGcode(text);
    assert.equal(r.ok, false);
    assert.equal(r.error, 'No printing moves were found in this file.');
  }
  const gone = await readGcodeFile(path.join(os.tmpdir(), 'bsg-no-such-file.gcode'));
  assert.equal(gone.ok, false);
  assert.match(gone.error, /could not be read/);
});

test('reading from disk gives the same result as reading the text, with either line ending', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-gcode-'));
  try {
    for (const [name, text] of [['unix.gcode', sample.text], ['windows.gcode', sample.text.replace(/\n/g, '\r\n')]]) {
      const file = path.join(dir, name);
      fs.writeFileSync(file, text);
      const r = await readGcodeFile(file);
      assert.equal(r.ok, true, name);
      assert.equal(r.moves, data.moves);
      assert.equal(r.layers.length, data.layers.length);
      assert.equal(r.estimated_seconds, data.estimated_seconds);
      near(r.filament_mm, data.filament_mm, 1e-9, 'Ink length');
      assert.deepEqual(r.features.map((f) => f.name), data.features.map((f) => f.name));
      assert.deepEqual([...r.layers[12].xy], [...data.layers[12].xy]);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const engine = findEngine();
test('the reader agrees with the engine on a file the engine sliced', { skip: !engine && 'engine not built' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-gcode-'));
  try {
    const stl = path.join(dir, 'box.stl'), out = path.join(dir, 'box.gcode');
    const v = [[0, 0, 0], [20, 0, 0], [20, 20, 0], [0, 20, 0], [0, 0, 6], [20, 0, 6], [20, 20, 6], [0, 20, 6]];
    const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
    let s = 'solid box\n';
    for (const t of f) {
      s += ' facet normal 0 0 0\n  outer loop\n';
      for (const i of t) s += `   vertex ${v[i].join(' ')}\n`;
      s += '  endloop\n endfacet\n';
    }
    fs.writeFileSync(stl, s + 'endsolid box\n');
    const sliced = await runEngine(engine, ['slice', stl, '--out', out]);
    assert.equal(sliced.ok, true, JSON.stringify(sliced).slice(0, 300));
    const theirs = await runEngine(engine, ['gcode', out]);
    const ours = await readGcodeFile(out);
    assert.equal(theirs.ok, true);
    assert.equal(ours.ok, true, ours.error);
    assert.equal(ours.layers.length, theirs.layers.length, 'the same number of layers');
    near(ours.filament_mm, theirs.filament_mm, Math.max(0.5, theirs.filament_mm * 0.01), 'Ink length');
    for (let i = 0; i < ours.layers.length; i++) near(ours.layers[i].z, theirs.layers[i].z, 1e-3, `height of layer ${i + 1}`);
    for (let i = 0; i < 4; i++) near(ours.bounds[i], theirs.bounds[i], 0.01, 'drawn area');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- the page's library ----------

test('every colouring gives a scale that covers the file, and the scale-free ones give none', () => {
  assert.equal(view.range(data, 'feature'), null);
  assert.equal(view.range(data, 'tool'), null);
  assert.equal(view.range(null, 'speed'), null);
  for (const s of view.SCHEMES.filter((x) => x.unit)) {
    const r = view.range(data, s.id);
    assert.ok(r && r.hi >= r.lo && r.lo >= 0, s.id);
    const ends = view.scaleEnds(s.id, r);
    assert.ok(ends[0].endsWith(` ${s.unit}`) && ends[1].endsWith(` ${s.unit}`), `${s.id} ends: ${ends}`);
  }
  assert.deepEqual(view.range(data, 'fan'), { lo: 0, hi: 100 });
  assert.deepEqual(view.range(data, 'temp'), { lo: 215, hi: 220 });
  assert.deepEqual(view.scaleEnds('temp', { lo: 215, hi: 220 }), ['215 °C', '220 °C']);
  assert.deepEqual(view.scaleEnds('feature', null), ['', '']);
  assert.equal(view.scheme('nonsense').id, 'feature');
});

test('the view fits the printed parts and leaves the purge line at the plate edge out', () => {
  const b = view.printBounds(data);
  assert.ok(b[1] > 50, `the purge line at the front edge is not fitted: ${b}`);
  for (let i = 0; i < 2; i++) assert.ok(b[i] >= data.bounds[i] && b[i + 2] <= data.bounds[i + 2]);
  const only = parseGcode(['G90', 'M83', '; FEATURE: Custom', 'G1 Z0.2', 'G1 X0 Y0', 'G1 X50 E2 F1200'].join('\n'));
  assert.deepEqual(view.printBounds(only), only.bounds, 'a file that is only a custom line still fits');
  assert.equal(view.printBounds(null), null);
});

test('values fall into colour steps from the low end to the high end', () => {
  const r = { lo: 10, hi: 110 };
  assert.equal(view.bucket(10, r), 0);
  assert.equal(view.bucket(110, r), view.BUCKETS - 1);
  assert.equal(view.bucket(-5, r), 0);
  assert.equal(view.bucket(999, r), view.BUCKETS - 1);
  assert.equal(view.bucket(60, r), Math.round(0.5 * (view.BUCKETS - 1)));
  assert.equal(view.bucket(5, { lo: 5, hi: 5 }), Math.floor(view.BUCKETS / 2), 'one value sits in the middle');
  assert.equal(view.RAMP.length, view.BUCKETS);
  assert.notEqual(view.RAMP[0], view.RAMP[view.BUCKETS - 1]);
  assert.match(view.rampCss(), /^linear-gradient\(90deg, #/);
});

test('a layer is drawn in groups of one colour that together hold every move once', () => {
  const L = data.layers[24];
  for (const s of view.SCHEMES) {
    const groups = view.batches(data, L, s.id, view.range(data, s.id));
    assert.ok(groups.length >= 1, s.id);
    const seen = new Uint8Array(L.moves);
    for (const g of groups) {
      assert.ok(g.idx instanceof Uint32Array && g.idx.length > 0);
      assert.equal(typeof g.color, 'string');
      for (let i = 0; i < g.idx.length; i++) {
        seen[g.idx[i]] += 1;
        if (i) assert.ok(g.idx[i] > g.idx[i - 1], 'print order is kept inside a group');
        assert.equal(L.kind[g.idx[i]] === TRAVEL, g.kind === TRAVEL, 'travel never shares a group with printing');
      }
    }
    assert.ok(seen.every((n) => n === 1), `${s.id}: every move is in exactly one group`);
  }
  const byType = view.batches(data, L, 'feature', null).filter((g) => g.kind !== TRAVEL);
  for (const g of byType) assert.equal(g.color, view.featureColor(data.features[g.kind].name));
  const byInk = view.batches(data, L, 'tool', null).filter((g) => g.kind !== TRAVEL);
  assert.deepEqual([...new Set(byInk.map((g) => g.color.toLowerCase()))].sort(), ['#2e9e5b', '#d9d9de']);
});

test('line type colours follow the slicer and unknown names still get a steady colour', () => {
  assert.equal(view.featureColor('Outer wall'), '#ff7d38');
  assert.equal(view.featureColor('External perimeter'), view.featureColor('Outer wall'));
  assert.equal(view.featureColor('Travel'), view.TRAVEL_COLOR);
  assert.match(view.featureColor('Ironing'), /^hsl\(/);
  assert.equal(view.featureColor('Ironing'), view.featureColor('Ironing'));
  assert.equal(view.inkColor(data, 0).toLowerCase(), '#2e9e5b');
  assert.match(view.inkColor({ inks: [] }, 3), /^#/);
  assert.equal(view.inkLabel({ slot: 2, name: 'Bambu PLA Basic @BBL X1C', type: 'PLA' }), 'Slot 2: Bambu PLA Basic');
  assert.equal(view.inkLabel({ slot: 1, name: '', type: 'PETG' }), 'Slot 1: PETG');
  assert.equal(view.inkLabel({ slot: 4 }), 'Slot 4');
});

test('times, weights and lengths are worded for people', () => {
  assert.equal(view.duration(0), '0 s');
  assert.equal(view.duration(45), '45 s');
  assert.equal(view.duration(1187), '20 min');
  assert.equal(view.duration(8040), '2 h 14 min');
  assert.equal(view.duration(3660), '1 h 01 min');
  assert.equal(view.duration(97200), '1 d 3 h');
  assert.equal(view.clock(4.21), '4.2 s');
  assert.equal(view.clock(33.4), '33 s');
  assert.equal(view.clock(72), '1 min 12 s');
  assert.equal(view.clock(120), '2 min');
  assert.equal(view.clock(3900), '1 h 05 min');
  assert.equal(view.grams(5.13), '5.1 g');
  assert.equal(view.grams(5.13, true), 'About 5.1 g');
  assert.equal(view.grams(142.6), '143 g');
  assert.equal(view.grams(1250), '1.25 kg');
  assert.equal(view.grams(0), '0 g');
  assert.equal(view.metres(1694), '1.69 m');
  assert.equal(view.plateLine('Hinge bracket.gcode', data.meta), 'Hinge bracket, 0.20 mm layers, 0.4 mm nozzle');
  assert.equal(view.plateLine('plate_1.gcode', null), 'plate_1');
});

test('the totals panel reads from the file and says where the time came from', () => {
  const s = view.summary(data);
  assert.equal(s.time, '20 min');
  assert.match(s.timeNote, /slicer wrote/);
  assert.equal(s.ink, view.grams(data.grams, false));
  assert.equal(s.inkNote, '');
  assert.equal(s.length, view.metres(data.filament_mm));
  assert.match(s.cost, /^\d+\.\d\d$/);
  assert.equal(s.changes, String(data.inkChanges));
  assert.equal(s.inks.length, 2);
  near(sum(s.inks, (u) => u.share), 1, 1e-9, 'shares');
  assert.equal(view.summary(null), null);

  const bare = view.summary(parseGcode(['G90', 'M83', 'G1 Z0.2', 'G1 X0 Y0', 'G1 X50 E2 F1200'].join('\n')));
  assert.match(bare.timeNote, /without acceleration/);
  assert.match(bare.ink, /^About /);
  assert.match(bare.inkNote, /PLA/);
  assert.equal(bare.cost, 'Not in the file');
  assert.equal(bare.changes, '0');
});

test('the line type list leaves travel out and puts the longest printing first', () => {
  const rows = view.legendRows(data);
  assert.ok(rows.length >= 8);
  assert.ok(rows.every((r) => r.id !== TRAVEL && r.length_mm > 0 && r.color && r.time));
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1].seconds >= rows[i].seconds);
  near(sum(rows, (r) => r.share), 1, 1e-9, 'shares');
  const travel = view.travelRow(data);
  assert.ok(travel.seconds > 0 && travel.length_mm > 0);
  assert.deepEqual(view.legendRows(null), []);
  assert.equal(view.travelRow(null).time, '0 s');
});

test('the time per layer chart never draws more bars than fit', () => {
  const c = view.chart(data, 24);
  assert.equal(c.group, 2);
  assert.equal(c.bars.length, 15);
  assert.equal(c.note, 'Each bar is the average of 2 layers');
  assert.equal(c.bars[0].from, 1);
  assert.equal(c.bars[14].to, 30);
  assert.equal(c.bars[0].label, `Layers 1 to 2, ${view.clock(c.bars[0].avg)} on average`);
  near(c.average, data.estimated_seconds / 30, 0.05, 'average layer time');
  assert.ok(c.peak >= c.average);
  const each = view.chart(data, 40);
  assert.equal(each.bars.length, 30);
  assert.equal(each.note, 'One bar for each layer');
  assert.equal(each.bars[4].label, `Layer 5, ${view.clock(data.layers[4].time)}`);
  assert.deepEqual(view.chart(null).bars, []);
});

test('the readings follow the layer and the move the sliders stand on', () => {
  const L = data.layers[9];
  const whole = view.layerInfo(data, 9);
  assert.equal(whole.height, '2.00 mm');
  assert.equal(whole.time, view.clock(L.time));
  assert.equal(whole.moves, `${L.moves.toLocaleString('en-US')} of ${L.moves.toLocaleString('en-US')}`);
  const part = view.layerInfo(data, 9, 5);
  assert.equal(part.moves, `5 of ${L.moves.toLocaleString('en-US')}`);
  assert.equal(part.speed, `${Math.round(L.speed[4])} mm/s`);
  assert.equal(view.layerInfo(data, 9, 0).speed, 'None');
  assert.equal(view.layerInfo(data, 99).moves, '0 of 0');
});

test('playing the build walks every layer in order and ends on the whole print', () => {
  assert.deepEqual(view.playFrame(data, 0), { layer: 0, move: 1, done: false });
  assert.deepEqual(view.playFrame(data, 1), { layer: 29, move: data.layers[29].moves, done: true });
  assert.deepEqual(view.playFrame(data, 7), { layer: 29, move: data.layers[29].moves, done: true });
  assert.deepEqual(view.playFrame(null, 0.5), { layer: 0, move: 0, done: true });
  let last = -1;
  for (let i = 0; i <= 600; i++) {
    const f = view.playFrame(data, i / 600);
    assert.ok(f.layer >= last && f.move >= 1 && f.move <= data.layers[f.layer].moves);
    last = f.layer;
  }
  assert.equal(last, 29);
  assert.equal(view.playSeconds(10), 4);
  assert.equal(view.playSeconds(100), 6);
  assert.equal(view.playSeconds(5000), 14);
});

// ---------- the wiring ----------

const ui = path.join(__dirname, '..', 'ui');
const html = fs.readFileSync(path.join(ui, 'index.html'), 'utf8');
const start = html.indexOf('<section id="ws-preview"');
const section = html.slice(start, html.indexOf('<section id="ws-', start + 10));

test('the Colour by list, the saved preference and the library name the same colourings', () => {
  const select = /<select id="opt-colour"[^>]*>([\s\S]*?)<\/select>/.exec(section);
  assert.ok(select, 'the Colour by list is on the Preview screen');
  const onPage = [...select[1].matchAll(/<option value="([^"]+)"[^>]*>([^<]+)<\/option>/g)].map((m) => [m[1], m[2].trim()]);
  const inLib = view.SCHEMES.map((s) => [s.id, s.label]);
  assert.deepEqual(onPage, inLib);
  const row = prefs.CATEGORIES.flatMap((c) => c.rows).find((r) => r.key === 'previewColour');
  assert.ok(row && row.type === 'choice' && row.default === 'feature');
  assert.deepEqual(row.options.map((o) => [o.value, o.label]), inLib);
});

test('Preview has every part its design shows', () => {
  const ids = ['legend', 'opt-colour', 'pv-scale', 'pv-ramp', 'pv-lo', 'pv-hi', 'pv-inkkey', 'pv-legend-count', 'pv-legend-search', 'legend-keys',
    'opt-only', 'opt-show-nozzle', 'opt-travel', 'preview-stage', 'layers', 'r-layer', 'r-layer-of', 'r-z', 'r-ltime', 'r-speed',
    'btn-play', 'pv-done', 'btn-layer-up', 'layer-slider', 'btn-layer-down', 'r-moves', 'btn-move-back', 'move-slider', 'btn-move-next',
    'btn-fit-view', 'pv-totals', 'r-time', 'pv-plate', 'r-grams', 'r-fil', 'r-cost', 'r-changes', 'pv-bars', 'pv-avg', 'pv-chart-note',
    'pv-inks', 'btn-open-gcode', 'btn-export', 'btn-print-plate'];
  for (const id of ids) assert.ok(section.includes(`id="${id}"`), `#${id} is on the Preview screen`);
  for (const id of ['btn-layer-up', 'btn-layer-down', 'btn-move-back', 'btn-move-next', 'btn-fit-view', 'layer-slider', 'move-slider']) {
    const tag = new RegExp(`<[a-z]+\\b[^>]*\\bid="${id}"[^>]*>`).exec(section)[0];
    assert.match(tag, /aria-label="[^"]+"/, `#${id} has a spoken name`);
  }
});

test('the reader runs in the main process and its helpers load before the screen', () => {
  const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  const at = (name) => scripts.indexOf(name);
  assert.ok(at('lib/gcodeview.js') >= 0 && at('lib/gcodeview.js') < at('preview.js'), 'the library loads before the drawing');
  assert.ok(at('preview.js') < at('previewpage.js') && at('previewpage.js') < at('app.js'), 'the drawing, then the page, then the app');
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8');
  assert.match(main, /ipcMain\.handle\('gcode:read',[^\n]*readGcodeFile\(checked\(p\)[,)]/, 'opening a file checks its path, then reads it here');
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('*.cjs'), 'the reader ships with the app');
  const page = fs.readFileSync(path.join(ui, 'previewpage.js'), 'utf8');
  for (const key of ['previewColour', 'travelDefault', 'invertZoom']) assert.ok(page.includes(`'${key}'`) || page.includes(`.${key}`), `Preview follows the ${key} preference`);
});

test('Preview opens on the 3D layer stack and can switch to the view from above', () => {
  const ui = path.join(__dirname, '..', 'ui');
  const html = fs.readFileSync(path.join(ui, 'index.html'), 'utf8');
  assert.match(html, /id="btn-view-mode"[^>]*aria-pressed="true"/);
  const pv = fs.readFileSync(path.join(ui, 'preview.js'), 'utf8');
  assert.match(pv, /this\.mode = '3d'/);
  assert.match(pv, /draw3d\(\)/);
  const page = fs.readFileSync(path.join(ui, 'previewpage.js'), 'utf8');
  assert.match(page, /setViewMode\(view\.mode === '3d' \? 'top' : '3d'\)/);
});

// Bambu Studio writes one usage figure for each Ink the plate uses, leaving out the rest, so with
// everything on Ink 2 its one figure is Ink 2's and Ink 1 does not show as used.
test('Bambu Studio usage figures belong to the Inks the plate prints with', () => {
  const header = (mm, g) => ['; HEADER_BLOCK_START', `; total filament length [mm] : ${mm}`, `; total filament weight [g] : ${g}`, '; HEADER_BLOCK_END',
    '; filament_colour = #101010;#E8D8B0;#E07020;#808080', '; filament_type = PC;PETG;ABS;PETG',
    '; filament_settings_id = "Bambu PC";"Bambu PETG Translucent";"Bambu ABS";"Bambu PETG HF"'];
  const moves = (tools) => ['G90', 'M83', 'G1 Z0.2', ...tools.flatMap((t) => [`T${t}`, 'G1 X0 Y0', 'G1 X10 E2 F1200'])];
  const one = parseGcode([...header('7904.11', '23.76'), ...moves([1])].join('\n'));
  assert.deepStrictEqual(one.inks.map((i) => [i.slot, i.grams, i.type, i.colour, i.name]),
    [[2, 23.76, 'PETG', '#E8D8B0', 'Bambu PETG Translucent']]);
  assert.strictEqual(one.grams, 23.76);
  const two = parseGcode([...header('10155.44,9238.55', '30.53,28.44'), ...moves([1, 3])].join('\n'));
  assert.deepStrictEqual(two.inks.map((i) => [i.slot, i.mm, i.grams]), [[2, 10155.44, 30.53], [4, 9238.55, 28.44]]);
  // A file with no tool changes keeps the figure on the first Ink, as before.
  const plain = parseGcode([...header('500', '1.5'), 'G90', 'M83', 'G1 Z0.2', 'G1 X0 Y0', 'G1 X10 E2 F1200'].join('\n'));
  assert.deepStrictEqual(plain.inks.map((i) => [i.slot, i.grams]), [[1, 1.5]]);
});
