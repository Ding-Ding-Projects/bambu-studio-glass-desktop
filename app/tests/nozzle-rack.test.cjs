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
  assert.deepEqual(s.nozzles.map((n) => [n.label, n.diameter, n.rack]), [['Right', 0.6, false], ['R1', 0.4, true], ['R2', 0.8, true], ['R3', null, true],
    ['R4', null, true], ['R5', null, true], ['R6', null, true]]);
  assert.deepEqual(s.nozzles.filter((n) => n.rack).map((n) => Models.holds(n)), [true, true, false, false, false, false]);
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

// A report shaped like an H2C's, read the way Bambu Studio reads it (DevNozzleSystemParser::ParseV2_0).
const h2c = (over = {}) => ({ print: { device: {
  holder: { stat: 1, info: 0 },
  extruder: { state: 2 | (1 << 4), info: [{ id: 0, hnow: 0, info: 8 }, { id: 1, hnow: 1, info: 8 }] },
  nozzle: {
    exist: (1 << 0) | (1 << 1) | (1 << 16) | (1 << 17) | (1 << 19),
    info: [
      { id: 0, type: 'HS01-0.4', diameter: 0.4, stat: 0, wear: 12 },
      { id: 1, type: 'HH00-0.6', diameter: '0.6', stat: 0 },
      { id: 16, type: 'HH01-0.4', diameter: 0.4, stat: 0 },
      { id: 17, type: 'N/A', diameter: 0, stat: 4 },
      { id: 18, type: 'HS00-0.8', diameter: 0.8, stat: 0 },
      { id: 19, type: 'HS05-0.2', diameter: 0.2, stat: 2 },
    ],
    ...over,
  },
} } });

test('hotends are read as Bambu Studio reads them: hex ids, the exist bits, type strings and empty rack positions', () => {
  const s = mergeStatus({ nozzleDiameter: 0.6 }, h2c());
  const by = Object.fromEntries(s.nozzles.map((n) => [n.label, n]));
  assert.deepEqual(Object.keys(by), ['Right', 'Left', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6']);
  assert.deepEqual([by.Right.material, by.Right.flow, by.Right.diameter, by.Right.wear], ['Hardened steel', 'Standard', 0.4, 12]);
  assert.deepEqual([by.Left.material, by.Left.flow, by.Left.diameter], ['Stainless steel', 'High Flow', 0.6]);
  assert.equal(by.R1.flow, 'High Flow');
  assert.equal(by.R2.unknown, true);
  assert.equal(Models.describe(by.R2), 'Unknown hotend');
  // R3 reports a hotend, but its exist bit is clear: the position is empty.
  assert.equal(by.R3.exists, false);
  assert.equal(Models.holds(by.R3), false);
  assert.equal(by.R4.abnormal, true);
  assert.equal(by.R4.material, 'Tungsten carbide');
  assert.deepEqual([by.R5.exists, by.R6.exists], [false, false]);
  // The right hotend's size is the printer's nozzle size, even after an earlier report said otherwise.
  assert.equal(s.nozzleDiameter, 0.4);
  assert.deepEqual(s.extruders, [{ id: 0, side: 'Right', hotend: 0, hasHotend: true }, { id: 1, side: 'Left', hotend: 1, hasHotend: true }]);
  assert.equal(s.activeExtruder, 1);
  assert.equal(Models.describe(by.Right), '0.4 mm, Hardened steel, Standard');
  const { parseHotendType } = require('../printer/bambu-lan.cjs');
  assert.equal(parseHotendType('CA01').tool, 'cutter');
  assert.deepEqual(parseHotendType('hardened_steel'), { tool: 'nozzle', material: 'Hardened steel', flow: null, diameter: null, known: true });
  assert.equal(parseHotendType('HU00-0.4').flow, 'TPU High Flow');
});

test('a hotend swap changes the printer nozzle size at once', () => {
  const before = mergeStatus({}, h2c());
  assert.equal(before.nozzleDiameter, 0.4);
  const swapped = h2c();
  swapped.print.device.nozzle.info[0] = { id: 0, type: 'HS01-0.8', diameter: 0.8, stat: 0 };
  assert.equal(mergeStatus(before, swapped).nozzleDiameter, 0.8);
});

test('a sliced file says which hotends it needs, by physical extruder', () => {
  const { parseGcode, hotendsUsed } = require('../gcode-reader.cjs');
  const head = (map, used) => [
    '; HEADER_BLOCK_START', '; HEADER_BLOCK_END', '; CONFIG_BLOCK_START',
    '; nozzle_diameter = 0.4,0.6', '; nozzle_volume_type = Standard,High Flow', '; physical_extruder_map = 1,0',
    `; filament_map = ${map}`, '; CONFIG_BLOCK_END', 'G90', 'M83', '; CHANGE_LAYER', '; Z_HEIGHT: 0.2', 'G1 Z0.2',
    ...used.split(',').flatMap((mm, t) => (Number(mm) > 0 ? [`T${t}`, 'G1 X0 Y0', `G1 X10 Y0 E${Number(mm) / 100}`] : [])),
  ].join('\n');
  // Ink 1 on logical extruder 2, which is the right (physical 0) one.
  assert.deepEqual(parseGcode(head('2', '100')).meta.hotends, [{ extruder: 0, diameter: 0.6, flow: 'High Flow' }]);
  assert.equal(parseGcode(head('2', '100')).meta.nozzle, 0.6);
  // Two Inks, one on each extruder.
  assert.deepEqual(parseGcode(head('1,2', '100,50')).meta.hotends,
    [{ extruder: 0, diameter: 0.6, flow: 'High Flow' }, { extruder: 1, diameter: 0.4, flow: 'Standard' }]);
  // An Ink the plate never uses does not ask for its extruder.
  assert.deepEqual(parseGcode(head('1,2', '0,50')).meta.hotends, [{ extruder: 0, diameter: 0.6, flow: 'High Flow' }]);
  // A single-extruder printer.
  assert.deepEqual(hotendsUsed({ nozzles: [0.4], volumeTypes: ['Standard'], physicalMap: [0] }, []), [{ extruder: 0, diameter: 0.4, flow: 'Standard' }]);
  assert.deepEqual(hotendsUsed({}, []), []);
});

test('hotends are matched as Bambu Studio matches them before a print', () => {
  const printer = { name: 'Studio H2C', serial: '31B8AP5A0601488', status: { ...mergeStatus({}, h2c()), state: 'IDLE' } };
  // The mounted right hotend fits.
  assert.deepEqual(Models.hotendCheck(printer, [{ extruder: 0, diameter: 0.4, flow: 'Standard' }]), { ok: true, rack: null, problems: [], soft: [] });
  // The right one may come from the rack: R1 is a 0.4 High Flow.
  const r1 = Models.hotendCheck(printer, [{ extruder: 0, diameter: 0.4, flow: 'High Flow' }]);
  assert.equal(r1.ok, true); assert.equal(r1.rack.label, 'R1');
  // R3 holds nothing (its exist bit is clear) and R4 needs a look, so neither counts.
  assert.equal(Models.hotendCheck(printer, [{ extruder: 0, diameter: 0.8, flow: 'Standard' }]).problems[0].why, 'rack');
  assert.equal(Models.hotendCheck(printer, [{ extruder: 0, diameter: 0.2, flow: 'Standard' }]).problems[0].why, 'rack');
  // The left hotend is fixed: size and flow must both match it.
  assert.equal(Models.hotendCheck(printer, [{ extruder: 1, diameter: 0.6, flow: 'High Flow' }]).ok, true);
  assert.equal(Models.hotendCheck(printer, [{ extruder: 1, diameter: 0.6, flow: 'Standard' }]).problems[0].why, 'flow');
  assert.equal(Models.hotendCheck(printer, [{ extruder: 1, diameter: 0.4, flow: null }]).problems[0].why, 'size');
  // A flow the file does not name is not checked.
  assert.equal(Models.hotendCheck(printer, [{ extruder: 1, diameter: 0.6, flow: null }]).ok, true);

  const base = { printer, connected: true, kind: '3mf' };
  const left = S.banner({ ...base, hotends: [{ extruder: 0, diameter: 0.4, flow: 'Standard' }, { extruder: 1, diameter: 0.4, flow: 'Standard' }] });
  assert.equal(left.stop, true);
  assert.match(left.text, /The left hotend does not match\. This plate was sliced for 0\.4 mm Standard, and Studio H2C has 0\.6 mm, Stainless steel, High Flow/);
  const none = S.banner({ ...base, hotends: [{ extruder: 0, diameter: 0.8, flow: 'Standard' }] });
  assert.equal(none.stop, true); assert.match(none.text, /mounted or in the rack, is a 0\.8 mm Standard one/);
  const pick = S.banner({ ...base, hotends: [{ extruder: 0, diameter: 0.4, flow: 'High Flow' }] });
  assert.equal(pick.stop, false); assert.match(pick.text, /picks the 0\.4 mm High Flow one from its rack \(R1\)/);
  const fine = S.banner({ ...base, hotends: [{ extruder: 0, diameter: 0.4, flow: 'Standard' }, { extruder: 1, diameter: 0.6, flow: 'High Flow' }] });
  assert.equal(fine.stop, false); assert.equal(fine.tone, 'ok');
  // A left hotend the printer cannot read is a warning, not a stop.
  const odd = h2c(); odd.print.device.nozzle.info[1] = { id: 1, type: 'N/A', diameter: 0, stat: 4 };
  const unread = S.banner({ ...base, printer: { ...printer, status: { ...mergeStatus({}, odd), state: 'IDLE' } }, hotends: [{ extruder: 1, diameter: 0.6, flow: 'High Flow' }] });
  assert.equal(unread.stop, false); assert.equal(unread.tone, 'warn'); assert.match(unread.text, /cannot read the hotend on its left extruder/);
});

test('an Ink harder than its hotend is a warning, as in Bambu Studio', () => {
  const { parseGcode } = require('../gcode-reader.cjs');
  const head = (map) => [
    '; HEADER_BLOCK_START', '; HEADER_BLOCK_END', '; CONFIG_BLOCK_START',
    '; nozzle_diameter = 0.6,0.4', '; nozzle_volume_type = High Flow,Standard', '; physical_extruder_map = 1,0',
    `; filament_map = ${map}`, '; filament_type = PLA;PLA-CF', '; required_nozzle_HRC = 3,40', '; CONFIG_BLOCK_END',
    'G90', 'M83', '; CHANGE_LAYER', '; Z_HEIGHT: 0.2', 'G1 Z0.2', 'T0', 'G1 X0 Y0', 'G1 X10 Y0 E1', 'T1', 'G1 X0 Y0', 'G1 X10 Y0 E1',
  ].join('\n');
  // PLA-CF on logical extruder 1, the left one (physical 1), a stainless steel hotend.
  const onLeft = parseGcode(head('2,1')).meta.hotends;
  assert.deepEqual(onLeft, [{ extruder: 0, diameter: 0.4, flow: 'Standard', hrc: 3, ink: 'PLA' }, { extruder: 1, diameter: 0.6, flow: 'High Flow', hrc: 40, ink: 'PLA-CF' }]);
  const printer = { name: 'Studio H2C', serial: '31B8AP5A0601488', status: { ...mergeStatus({}, h2c()), state: 'IDLE' } };
  const warn = S.banner({ printer, connected: true, kind: '3mf', hotends: onLeft });
  assert.equal(warn.stop, false); assert.equal(warn.tone, 'warn');
  assert.match(warn.text, /PLA-CF is harder than the left hotend \(Stainless steel\)/);
  // On the right, a hardened steel hotend: no warning.
  const onRight = parseGcode(head('1,2')).meta.hotends;
  assert.equal(onRight.find((h) => h.extruder === 0).ink, 'PLA-CF');
  assert.deepEqual(Models.hotendCheck(printer, [{ extruder: 0, diameter: 0.4, flow: 'Standard', hrc: 40 }]).soft, []);
  const fine = S.banner({ printer, connected: true, kind: '3mf', hotends: [{ extruder: 0, diameter: 0.4, flow: 'Standard', hrc: 40, ink: 'PLA-CF' }] });
  assert.equal(fine.tone, 'ok');
});

test('a print project says which hotend each sliced plate needs', () => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const { makeProject, SAMPLE } = require('./make-3mf.cjs');
  const { readProject } = require('../project.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hotend-'));
  try {
    const file = makeProject(path.join(dir, 'Set.3mf'), { ...SAMPLE, printer: 'Bambu Lab X1 Carbon 0.6 nozzle' });
    const r = readProject(file);
    const sliced = r.plates.filter((p) => p.sliced);
    assert.ok(sliced.length);
    for (const p of sliced) assert.deepEqual(p.hotends, [{ extruder: 0, diameter: 0.6, flow: 'Standard' }]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
