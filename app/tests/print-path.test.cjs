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

test('Send uses the engine print file only when it holds this exact G-code', () => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const crypto = require('node:crypto');
  const { zip } = require('../zip.cjs');
  const { slicedPackageFor } = require('../printer/bambu-lan.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-pkg-'));
  const gcode = path.join(dir, 'plate.gcode');
  fs.writeFileSync(gcode, 'G28\nG1 X10\n');
  const md5 = (b) => crypto.createHash('md5').update(b).digest('hex').toUpperCase();
  const write = (body) => fs.writeFileSync(path.join(dir, 'plate.gcode.3mf'), zip([
    ['Metadata/slice_info.config', '<config/>'], ['Metadata/plate_1.gcode', body], ['Metadata/plate_1.gcode.md5', md5(body)]]));
  assert.equal(slicedPackageFor(gcode), null);
  write('G28\nG1 X10\n');
  assert.equal(slicedPackageFor(gcode), path.join(dir, 'plate.gcode.3mf'));
  write('G28\nG1 X99\n');
  assert.equal(slicedPackageFor(gcode), null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('slicing asks the engine for the print file beside the G-code', () => {
  const { sliceArgs } = require('../slicer.cjs');
  const args = sliceArgs('/r', '/m.stl', '/out/plate.gcode', { printer: 'Bambu Lab H2C 0.4 nozzle' });
  assert.deepEqual(args.slice(args.indexOf('--export-3mf'), args.indexOf('--export-3mf') + 2), ['--export-3mf', '/out/plate.gcode.3mf']);
});
