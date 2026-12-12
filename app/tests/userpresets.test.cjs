// Process presets of your own: saved, replaced by name, picked per printer and removed.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createUserPresets } = require('../userpresets.cjs');

const fresh = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-up-')), 'user-presets.json');
const X1C = 'Bambu Lab X1 Carbon 0.4 nozzle';

test('Save as keeps the base, the changed values and picks it for that printer', () => {
  const file = fresh();
  const s = createUserPresets(file);
  const r = s.save({ name: '  Hinge  process ', printer: X1C, base: '0.20mm Standard @BBL X1C', values: { wall_loops: 3, sparse_infill_density: '25%' } });
  assert.equal(r.ok, true);
  assert.equal(r.preset.name, 'Hinge process');
  assert.deepEqual(r.preset.values, { wall_loops: '3', sparse_infill_density: '25%' });
  const again = createUserPresets(file).list();
  assert.equal(again.presets.length, 1);
  assert.equal(again.selected[X1C], 'Hinge process');
});

test('the same name on the same printer replaces it; another printer keeps its own', () => {
  const s = createUserPresets(fresh());
  s.save({ name: 'Fast', printer: X1C, base: 'a', values: {} });
  assert.equal(s.save({ name: 'Fast', printer: X1C, base: 'b', values: { wall_loops: '2' } }).replaced, true);
  s.save({ name: 'Fast', printer: 'Bambu Lab A1 0.4 nozzle', base: 'c', values: {} });
  const l = s.list();
  assert.equal(l.presets.length, 2);
  assert.equal(l.presets.find((p) => p.printer === X1C).base, 'b');
});

test('bad names and values are refused, and nothing is written', () => {
  const file = fresh();
  const s = createUserPresets(file);
  assert.equal(s.save({ name: '', printer: X1C, base: 'a', values: {} }).ok, false);
  assert.equal(s.save({ name: 'bell\u0007name', printer: X1C, base: 'a', values: {} }).ok, false);
  assert.equal(s.save({ name: 'x'.repeat(81), printer: X1C, base: 'a', values: {} }).ok, false);
  assert.equal(s.save({ name: 'ok', printer: X1C, base: 'a', values: { 'Bad Key': '1' } }).ok, false);
  assert.equal(fs.existsSync(file), false);
});

test('picking and removing', () => {
  const s = createUserPresets(fresh());
  s.save({ name: 'Fast', printer: X1C, base: 'a', values: {} });
  assert.equal(s.select({ printer: X1C, name: null }).ok, true);
  assert.equal(s.list().selected[X1C], undefined);
  assert.equal(s.select({ printer: X1C, name: 'Nope' }).ok, false);
  assert.equal(s.select({ printer: X1C, name: 'Fast' }).ok, true);
  assert.equal(s.remove({ printer: X1C, name: 'Fast' }).ok, true);
  assert.deepEqual(s.list(), { ok: true, presets: [], selected: {} });
  assert.equal(s.remove({ printer: X1C, name: 'Fast' }).ok, false);
});

test('a damaged file starts empty', () => {
  const file = fresh();
  fs.writeFileSync(file, '{ not json');
  assert.deepEqual(createUserPresets(file).list(), { ok: true, presets: [], selected: {} });
});
