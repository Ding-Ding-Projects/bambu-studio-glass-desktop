// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const C = require('../ui/lib/calibration.js');
const { createCalibrationStore } = require('../calibration.cjs');

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-cal-')), 'calibration.json');

test('the five calibrations carry the board values and line maths', () => {
  assert.deepEqual(C.KINDS.map((k) => k.id), ['flow-dynamics', 'flow-rate', 'max-speed', 'temperature', 'retraction']);
  const k = C.kind('flow-dynamics');
  assert.equal(k.count, 11);
  assert.equal(C.fmt(k, C.lineValue(k, 10)), '0.050');
  assert.equal(C.value(k, 4, 2), 0.022);
  assert.equal(C.lineOf(k, 0.02), 4);
  assert.equal(C.lineOf(k, 0.9), -1);
  const t = C.kind('temperature');
  assert.equal(C.lineValue(t, 8), 200);
  assert.equal(C.full(t, 220), '220 °C');
  assert.equal(C.STEPS.length, 4);
});

test('first() reads preset lists and treats nil as no value', () => {
  assert.equal(C.first(['0.98', '0.95']), 0.98);
  assert.equal(C.first('nil'), undefined);
  assert.equal(C.first(undefined), undefined);
});

test('the store keeps history, applies a value per printer and Ink, and can drop older entries', () => {
  const s = createCalibrationStore(tmpFile());
  const base = { kind: 'flow-rate', printer: 'Bambu Lab X1 Carbon 0.4 nozzle', ink: 'Bambu PLA Basic @BBL X1C' };
  let r = s.save({ ...base, value: 0.97, now: '2026-12-12T01:00:00Z' });
  assert.equal(r.ok, true);
  r = s.save({ ...base, value: 0.98, now: '2026-12-12T02:00:00Z' });
  assert.equal(r.history.length, 2);
  assert.equal(r.applied[C.slot(base.printer, base.ink)].filament_flow_ratio, 0.98);
  r = s.save({ ...base, value: 0.99, keepOld: false, now: '2026-12-12T03:00:00Z' });
  assert.equal(r.history.length, 1);
  r = s.save({ ...base, kind: 'retraction', value: 0.8, useAll: false });
  assert.equal(r.applied[C.slot(base.printer, base.ink)].filament_retraction_length, undefined);
  assert.equal(r.history.at(-1).used, false);
  assert.equal(C.historyRows(r.history)[0].valueText, '0.8 mm');
});

test('the store refuses values out of range, unknown kinds and odd names', () => {
  const s = createCalibrationStore(tmpFile());
  assert.equal(s.save({ kind: 'nope', printer: 'p', ink: 'i', value: 1 }).ok, false);
  assert.equal(s.save({ kind: 'flow-rate', printer: 'p', ink: 'i', value: 4 }).ok, false);
  assert.equal(s.save({ kind: 'flow-rate', printer: '', ink: 'i', value: 1 }).ok, false);
  assert.equal(s.save({ kind: 'flow-rate', printer: 'p\u2028q', ink: 'i', value: 1 }).ok, false);
});

test('forget stops using a value but keeps its history, and the file survives a reload', () => {
  const file = tmpFile();
  const s = createCalibrationStore(file);
  s.save({ kind: 'max-speed', printer: 'P', ink: 'I', value: 21.5 });
  assert.equal(createCalibrationStore(file).list().applied[C.slot('P', 'I')].filament_max_volumetric_speed, 21.5);
  const r = s.forget({ kind: 'max-speed', printer: 'P', ink: 'I' });
  assert.deepEqual(r.applied, {});
  assert.equal(r.history.length, 1);
});

test('slice overrides send saved values per Ink slot and leave the rest as the preset has them', () => {
  const applied = { [C.slot('P', 'A')]: { filament_flow_ratio: 0.97, pressure_advance: 0.025, filament_retraction_length: 0.6, nozzle_temperature: 215 } };
  const sets = [{ filament_flow_ratio: ['0.98'] }, { filament_flow_ratio: ['0.95'], filament_retraction_length: ['nil'] }];
  const o = C.overrides('P', ['A', 'B'], sets, applied);
  assert.equal(o.filament_flow_ratio, '0.970,0.950');
  assert.equal(o.pressure_advance, '0.025,0.020');
  assert.equal(o.enable_pressure_advance, '1,0');
  assert.equal(o.filament_retraction_length, '0.6,nil');
  assert.equal(o.nozzle_temperature, undefined);
  assert.equal(C.nozzle('P', 'A', applied), 215);
  assert.deepEqual(C.overrides('P', ['B'], [sets[1]], applied), {});
});

test('the small chart puts the newest value last', () => {
  const h = [0.95, 0.97, 0.96].map((value, i) => ({ kind: 'flow-rate', printer: 'P', ink: 'I', value, when: `2026-12-1${i}T00:00:00Z` }));
  const sp = C.spark(h, 'flow-rate', 'P', 'I');
  assert.equal(sp.points.length, 3);
  assert.equal(sp.points[2].last, true);
  assert.match(sp.path, /^M10\.0 /);
});

test('the Calibration workspace is on the rail and Prepare slices with saved values', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'ui', 'index.html'), 'utf8');
  assert.match(html, /id="tab-calib"[^>]*aria-controls="ws-calib"/);
  assert.match(html, /id="tab-plus"/);
  assert.ok(html.indexOf('lib/calibration.js') < html.indexOf('preparepanel.js'));
  const prep = fs.readFileSync(path.join(__dirname, '..', 'ui', 'preparepanel.js'), 'utf8');
  assert.match(prep, /BsgCalibration\.overrides\(/);
  const ws = fs.readFileSync(path.join(__dirname, '..', 'ui', 'calibration.js'), 'utf8');
  assert.match(ws, /api\.calibration\.save\(/);
  assert.doesNotMatch(ws, /Live camera/);
});
