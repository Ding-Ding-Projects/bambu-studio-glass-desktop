'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeStatus } = require('../printer/bambu-lan.cjs');
const Models = require('../ui/lib/printer-models.js');
global.BsgPrinterModels = Models;
const S = require('../ui/lib/sendprint.js');

const report = { print: { nozzle_diameter: '0.6', device: { nozzle: { info: [
  { id: 0, diameter: 0.6, type: 'HS01' }, { id: 16, diameter: 0.4, type: 'HS01' }, { id: 17, diameter: 0.8, type: 'HH01' }, { id: 18, type: '' },
] } } } };

test('the H2C rack is read from device.nozzle.info', () => {
  const s = mergeStatus({}, report);
  assert.equal(s.nozzleDiameter, 0.6);
  assert.deepEqual(s.nozzles.map((n) => [n.label, n.diameter, n.rack]), [['Right', 0.6, false], ['R1', 0.4, true], ['R2', 0.8, true], ['R3', null, true]]);
  assert.deepEqual(mergeStatus(s, { gcode_state: 'IDLE' }).nozzles, s.nozzles);
});

test('a rack nozzle with the sliced diameter makes the printer a match', () => {
  const printer = { name: 'Right', serial: '31B8AP5A0601488', status: mergeStatus({}, report) };
  const target = { model: 'H2C', nozzle: 0.4 };
  assert.equal(Models.compatible(printer, target, true), true);
  assert.equal(Models.compatible(printer, { model: 'H2C', nozzle: 0.2 }, true), false);
  assert.equal(Models.compatible({ ...printer, serial: '00M000000000000' }, target, true), false);
});

test('Send says the rack nozzle is picked for a project and warns for G-code', () => {
  const printer = { name: 'Right', serial: '31B8AP5A0601488', status: { ...mergeStatus({}, report), state: 'IDLE' } };
  const base = { printer, connected: true, nozzleFile: 0.4, fast: true, slicedFor: 'Bambu Lab H2C 0.4 nozzle' };
  const project = S.banner({ ...base, kind: '3mf' });
  assert.equal(project.stop, false);
  assert.match(project.text, /picks the 0.4 mm one from its rack \(R1\)/);
  const gcode = S.banner({ ...base, kind: 'gcode' });
  assert.equal(gcode.stop, false);
  assert.equal(gcode.tone, 'warn');
  assert.match(gcode.text, /mount R1/);
});
