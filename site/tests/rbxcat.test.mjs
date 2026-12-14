// Tests for the shared model catalogue rule (src/rbxcat-core.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const R = require('../src/rbxcat-core.js');

test('the sample ledger: four integrated, one pending, one unavailable, one storage-only', () => {
  const r = R.check(R.SAMPLE);
  assert.equal(r.total, 7);
  assert.equal(r.everything, 11);
  assert.equal(r.integrated, 4);
  assert.equal(r.unavailable, 1);
  assert.equal(r.pending, 2);
  assert.equal(r.passed, false);
  const barrel = r.rows.find((x) => x.name === 'Spare barrel');
  assert.equal(barrel.state, 'pending');
  assert.match(barrel.needs.join(), /storage copy/);
});

test('a nested model holds its parent back', () => {
  const l = { models: [{ name: 'A', destination: 'Workspace.A', interaction: 'x', evidence: 'e', hash: 'aaaaaaaa', nested: [{ name: 'B', destination: 'Workspace.A.B', interaction: '', evidence: '', hash: 'bbbbbbbb' }] }], manifest: ['aaaaaaaa', 'bbbbbbbb'] };
  const r = R.check(l);
  assert.equal(r.rows[0].state, 'pending');
  assert.match(r.rows[0].needs.join(), /Nested B/);
  l.models[0].nested[0].interaction = 'y'; l.models[0].nested[0].evidence = 'f';
  assert.equal(R.check(l).passed, true);
});

test('counting a storage-only copy is always refused', () => {
  assert.equal(R.countStorage().ok, false);
  const r = R.check(R.SAMPLE, { countStorage: true });
  assert.equal(r.rows.find((x) => x.name === 'Spare barrel').state, 'pending');
  assert.equal(R.isStorage('ReplicatedStorage.Models'), true);
  assert.equal(R.isStorage('Workspace.Village'), false);
});

test('CSV goes both ways, nested rows by parent name', () => {
  const csv = R.toCsv(R.SAMPLE);
  const back = R.parse(csv, R.SAMPLE.manifest.join('\n'));
  assert.equal(back.models.length, 7);
  assert.equal(back.models[0].nested.length, 2);
  assert.deepEqual(R.check(back).integrated, 4);
  assert.throws(() => R.parse('name,parent\nWheel,Nope'), /parent that is not/);
  assert.throws(() => R.parse('title\nx'), /name column/);
});

test('JSON ledgers read too', () => {
  const r = R.parse(JSON.stringify(R.SAMPLE));
  assert.equal(R.check(r).integrated, 4);
});
