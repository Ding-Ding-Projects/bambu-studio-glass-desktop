'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createProjectHistory, changes } = require('../project-history.cjs');
const { readProject } = require('../project.cjs');
const { makeProject, SAMPLE } = require('./make-3mf.cjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-history-'));

test('the first open keeps version 1, the same bytes keep nothing new, and a changed file becomes version 2', async () => {
  const dir = tmp();
  const file = makeProject(path.join(dir, 'Hinge.3mf'), SAMPLE);
  const h = createProjectHistory(path.join(dir, 'history'));
  const before = fs.readFileSync(file);

  let v = await h.record(file, readProject(file));
  assert.equal(v.length, 1);
  assert.equal(v[0].n, 1);
  assert.equal(v[0].current, true);
  assert.equal(v[0].kept, true);
  assert.deepEqual(v[0].changes, ['First version kept on this computer']);

  v = await h.record(file, readProject(file));
  assert.equal(v.length, 1, 'opening the same file again keeps nothing new');

  makeProject(file, { ...SAMPLE, process: '0.16mm Optimal @BBL X1C', plates: [...SAMPLE.plates, { ...SAMPLE.plates[2], name: 'Spare pins' }] });
  const changed = fs.readFileSync(file);
  v = await h.record(file, readProject(file));
  assert.deepEqual(v.map((x) => x.n), [2, 1], 'newest first');
  assert.equal(v[0].current, true);
  assert.equal(v[1].current, false);
  assert.ok(v[0].changes.includes('Plates: 4 to 5'));
  assert.ok(v[0].changes.includes('Process: 0.20mm Standard @BBL X1C to 0.16mm Optimal @BBL X1C'));

  // The kept copy of version 1 is the old bytes, and the project file is the new ones, untouched.
  assert.deepEqual(fs.readFileSync(h.copyOf(file, 1)), before);
  assert.deepEqual(fs.readFileSync(file), changed);
  assert.equal(h.copyOf(file, 99), null);
  assert.deepEqual(h.list(file).map((x) => x.n), [2, 1]);
});

test('each project file has its own versions', async () => {
  const dir = tmp();
  const a = makeProject(path.join(dir, 'A.3mf'), SAMPLE);
  const b = makeProject(path.join(dir, 'B.3mf'), { ...SAMPLE, title: 'Other' });
  const h = createProjectHistory(path.join(dir, 'history'));
  await h.record(a, readProject(a));
  await h.record(b, readProject(b));
  assert.equal(h.list(a).length, 1);
  assert.equal(h.list(b).length, 1);
  assert.equal(h.list(path.join(dir, 'C.3mf')).length, 0);
});

test('changes name what is different, and say so when only the estimates or nothing visible changed', () => {
  const s = { title: 'T', plates: 2, objects: 3, process: 'P', printer: 'X', inks: ['PLA'], files: 1, seconds: 10, grams: 5 };
  assert.deepEqual(changes(s, { ...s, inks: ['PLA', 'PETG'] }), ['Ink: PLA to PLA, PETG']);
  assert.deepEqual(changes(s, { ...s, seconds: 20 }), ['Sliced again, so the estimates changed']);
  assert.deepEqual(changes(s, { ...s }), ['Saved again; the plates, profile and Ink are the same']);
  assert.deepEqual(changes(s, { ...s, title: '' }), ['Title: T to none']);
});

test('the window offers the Versions tab and the main process keeps versions when a project is read', () => {
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  assert.match(read('ui/project.js'), /\['versions', 'Versions', 'history'\]/);
  assert.match(read('project.cjs'), /history\.record\(file, project\)/);
  assert.match(read('main.cjs'), /registerProjectHistoryIpc\(/);
  assert.match(read('preload.cjs'), /saveVersion: \(p, n\) => ipcRenderer\.invoke\('projectHistory:save', p, n\)/);
});
