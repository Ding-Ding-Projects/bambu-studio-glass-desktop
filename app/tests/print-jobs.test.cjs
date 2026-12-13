// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createPrintJobs, plateOptions } = require('../print-jobs.cjs');
const P = require('../ui/lib/plate.js');

test('single positioned parts and their settings require a capable slicer', () => {
  const parts = [{ x: 83, y: 101, inkSlot: 1 }];
  const plateSettings = { name: 'Left', printSequence: 'by layer' };
  const input = { plateSettings };
  assert.equal(plateOptions(input, parts, { plateProtocol: 1 }).positionedPlate, true);
  assert.deepEqual(plateOptions(input, parts, { plateProtocol: 1 }).plateSettings, plateSettings);
  assert.throws(() => plateOptions(input, parts, {}), /updated/);
  assert.throws(() => plateOptions({ startupMode: 'express' }, parts, {}), /updated/);
  assert.throws(() => plateOptions({}, [{ inkSlot: 2 }], {}), /updated/);
  assert.equal(plateOptions({}, parts, {}).positionedPlate, false);
  for (const width of [330, 350]) assert.equal(P.bedGeometry(width).depth, 320);
  assert.equal(P.bedGeometry({ width: 330, depth: 310 }).depth, 310);
});

test('a faster start is bound to the exact produced job and the reported printer', async (t) => {
  const jobs = createPrintJobs();
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'glass-job-'));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const file = path.join(folder, 'slice.gcode');
  await fs.writeFile(file, '; fixture\n');
  const result = { ok: true, startup_mode: 'express', plate_protocol: 1, printer: 'Bambu Lab H2C 0.4 nozzle' };
  const p = { serial: '31B000000000', status: { nozzleDiameter: 0.4, state: 'IDLE', stateReportedAt: Date.now() } };
  await assert.rejects(jobs.check(file, p, 'express'), /slice again/);
  assert.equal(await jobs.check(file, p), 'normal');
  await assert.rejects(jobs.record(file, { ...result, plate_protocol: 0 }), /engine/);
  await jobs.record(file, result);
  assert.equal(jobs.mode(file), 'express');
  assert.equal(await jobs.check(file, p, 'express'), 'express');
  await assert.rejects(jobs.check(file, { ...p, model: 'H2C', serial: '039000000000' }, 'express'), /matching/);
  await assert.rejects(jobs.check(file, { ...p, model: 'H2C', serial: 'UNKNOWN' }, 'express'), /matching/);
  assert.equal(await jobs.check(file, { ...p, serial: 'UNKNOWN', status: { ...p.status, model: 'O1C2' } }, 'express'), 'express');
  await assert.rejects(jobs.check(file, { ...p, status: { ...p.status, stateReportedAt: Date.now() - 61_000 } }, 'express'), /idle/);
  await assert.rejects(jobs.check(file, p, 'normal'), /Review/);
  await assert.rejects(jobs.check(file, { ...p, serial: '039000000000' }, 'express'), /matching/);
  await assert.rejects(jobs.check(file, { ...p, status: { nozzleDiameter: 0.6 } }, 'express'), /nozzle/);
  await assert.rejects(jobs.check(file, { ...p, status: { nozzleDiameter: 0.4, state: 'RUNNING' } }, 'express'), /idle/);
  await fs.appendFile(file, '; changed\n');
  await assert.rejects(jobs.check(file, p, 'express'), /changed/);
});
