// SPDX-License-Identifier: AGPL-3.0-only
// Purge between Inks: the colour guess, the table helpers, where purged Ink goes, and the stand-in engine's answer.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const F = require('../ui/lib/flush.js');
const S = require('../slicer.cjs');

test('black to white costs more than white to black, and the same Ink costs nothing', () => {
  assert.ok(F.colourGuess('#000000', '#FFFFFF') > F.colourGuess('#FFFFFF', '#000000'));
  const t = F.guessTable(['#000000', '#FFFFFF']);
  assert.strictEqual(t.length, 4);
  assert.strictEqual(t[0], 0);
  assert.strictEqual(t[3], 0);
  assert.ok(t.every((v) => v <= F.MAX));
});

test('extremes name the dearest and cheapest change, counted from 1, and skip the diagonal', () => {
  const { hi, lo } = F.extremes([0, 100, 600, 0]);
  assert.deepStrictEqual([hi.from, hi.to, hi.value], [2, 1, 600]);
  assert.deepStrictEqual([lo.from, lo.to, lo.value], [1, 2, 100]);
  assert.strictEqual(F.size([0, 1, 2, 3, 4, 5, 6, 7, 8]), 3);
});

test('the setting joins every nozzle table and clamps to what the engine takes', () => {
  assert.strictEqual(F.setting([[0, 5000], [-3, 12.6]]), `0,${F.MAX_MANUAL},0,13`);
});

test('purge places follow the pick, then the preset, then the default, and only differences are sent', () => {
  assert.deepStrictEqual(F.into({}, {}), { flush_into_infill: false, flush_into_support: true, flush_into_objects: false });
  assert.strictEqual(F.into({}, { flush_into_infill: ['1'] }).flush_into_infill, true);
  assert.deepStrictEqual(F.intoOverrides({ flush_into_support: true, flush_into_infill: true }, {}), { flush_into_infill: '1' });
  assert.deepStrictEqual(F.intoOverrides({ flush_into_support: false }, { flush_into_support: '1' }), { flush_into_support: '0' });
});

test('the summary turns the engine report into counts, and the key changes with the colours', () => {
  assert.deepStrictEqual(F.summary({ changes: 4.2, flushed_g: 3.25, tower_g: 1, auto: false }), { changes: 4, flushed: 3.25, tower: 1, auto: false });
  assert.notStrictEqual(F.key('X1C', [1, 2], ['#000000', '#ffffff']), F.key('X1C', [1, 2], ['#000000', '#ff0000']));
  assert.strictEqual(F.key('X1C', [1], ['#abcdef']), F.key('X1C', [1], ['#ABCDEF']));
  assert.deepStrictEqual([F.tone(700), F.tone(400), F.tone(50)], ['hi', 'mid', 'lo']);
});

test('the flush command carries the printer, each Ink and the overrides', () => {
  const a = S.flushArgs('/r', { printer: 'Bambu Lab X1 Carbon 0.4 nozzle', inks: ['Bambu PLA Basic @BBL X1C', 'Bambu PETG HF @BBL X1C'] }, { filament_colour: '#000000;#FFFFFF' });
  assert.strictEqual(a[0], 'flush');
  assert.strictEqual(a.filter((x) => x === '--filament').length, 2);
  assert.ok(a.includes('--set'));
  assert.ok(!a.includes('--out'));
});

test('the stand-in engine answers flush with one table, and keeps a table set by hand', () => {
  const stand = path.join(__dirname, 'stand-in-slicer.cjs');
  const run = (extra) => JSON.parse(execFileSync(process.execPath, [stand, 'flush', '--printer', 'P', '--filament', 'a', '--filament', 'b',
    '--set', 'filament_colour=#000000;#FFFFFF', ...extra], { encoding: 'utf8' }).trim().split('\n').pop());
  const auto = run([]);
  assert.strictEqual(auto.flush.auto, true);
  assert.strictEqual(auto.flush.tables[0].length, 4);
  const hand = run(['--set', 'flush_volumes_matrix=0,300,200,0']);
  assert.strictEqual(hand.flush.auto, false);
  assert.deepStrictEqual(hand.flush.tables[0], [0, 300, 200, 0]);
});
