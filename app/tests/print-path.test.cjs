'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert/strict');
const { commandPayload, safeRemoteName } = require('../printer/bambu-lan.cjs');

test('newer printers get ftp:/// paths and whole-number calibration fields', () => {
  const p = commandPayload('print-3mf', 1, { name: 'MACETA.gcode.3mf', plate: 1, levelling: false, flowCali: true, ftp: true }).print;
  assert.equal(p.url, 'ftp:///MACETA.gcode.3mf');
  assert.equal(p.file, 'MACETA.gcode.3mf');
  assert.equal(p.auto_bed_leveling, 0);
  assert.equal(p.extrude_cali_flag, 1);
  assert.equal(p.param, 'Metadata/plate_1.gcode');
});

test('SD card printers keep the file:///sdcard path', () => {
  const p = commandPayload('print-3mf', 1, { name: 'Hinge.3mf', plate: 2 }).print;
  assert.equal(p.url, 'file:///sdcard/Hinge.3mf');
  assert.equal(p.auto_bed_leveling, undefined);
});

test('remote names drop model extensions and extra dots', () => {
  assert.equal(safeRemoteName('/tmp/x.gcode', 'MACETA.stl'), 'MACETA.gcode');
  assert.equal(safeRemoteName('/tmp/x.gcode', 'Maceta con sistema de autorriego por capilaridad.3mf'), 'Maceta_con_sistema_de_autorriego_por_capilaridad.gcode');
  assert.equal(safeRemoteName('/tmp/x.3mf', 'v1.2 final'), 'v1_2_final.3mf');
  assert.equal(safeRemoteName('/tmp/...gcode'), 'print.gcode');
});
