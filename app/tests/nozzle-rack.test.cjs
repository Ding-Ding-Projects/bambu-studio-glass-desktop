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

test('the H2 chamber is read from ctc.info.temp, packed or plain, with its heater target', () => {
  const packed = mergeStatus({}, { print: { device: { ctc: { info: { temp: 45 * 65536 + 38 } } } } });
  assert.equal(packed.chamber, 38);
  assert.equal(packed.chamberTarget, 45);
  assert.equal(packed.chamberHeater, true);
  const plain = mergeStatus({}, { print: { chamber_temper: 27 } });
  assert.equal(plain.chamber, 27);
  assert.equal(plain.chamberHeater, undefined);
});

test('newer printers get ams_mapping2 beside ams_mapping', () => {
  const { commandPayload } = require('../printer/bambu-lan.cjs');
  const p = commandPayload('print-3mf', 1, { name: 'a.gcode.3mf', useAms: true, amsMapping: [0, -1, 6, 254], ftp: true }).print;
  assert.deepEqual(p.ams_mapping, [0, -1, 6, 254]);
  assert.deepEqual(p.ams_mapping2, [{ ams_id: 0, slot_id: 0 }, { ams_id: 255, slot_id: 255 }, { ams_id: 1, slot_id: 2 }, { ams_id: 255, slot_id: 0 }]);
  assert.equal(commandPayload('print-3mf', 1, { name: 'a.3mf', useAms: true, amsMapping: [0] }).print.ams_mapping2, undefined);
});

test('nozzle_exchange is built only for rack to toolhead or toolhead to rack', () => {
  const { commandPayload } = require('../printer/bambu-lan.cjs');
  assert.deepEqual(commandPayload('nozzle-exchange', 7, { from: 17, to: 0 }).print, { sequence_id: '7', command: 'nozzle_exchange', from: 17, to: 0 });
  assert.deepEqual(commandPayload('nozzle-exchange', 8, { from: 0, to: 21 }).print, { sequence_id: '8', command: 'nozzle_exchange', from: 0, to: 21 });
  for (const bad of [{ from: 16, to: 17 }, { from: 0, to: 0 }, { from: 22, to: 0 }, { from: 1, to: 16 }, { from: '16', to: 'x' }]) {
    assert.throws(() => commandPayload('nozzle-exchange', 1, bad), /rack position/);
  }
  assert.equal(commandPayload('nozzle-exchange', 1, { from: 16, to: 0 }).print.temper_check, undefined);
});
