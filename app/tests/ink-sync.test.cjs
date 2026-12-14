// Ink Dispenser sync and which Ink each object prints with: the slicing and Ink report of
// 2026-12-14 (PC, ABS and PETG loaded; objects printed with the wrong Ink and heat).
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../ui/lib/prepare.js');
const { readTrays, mergeStatus } = require('../printer/bambu-lan.cjs');
const { createProfileBook } = require('../profiles.cjs');

const H2D = 'Bambu Lab H2D 0.4 nozzle';
const INKS = [
  { name: 'Bambu PC @BBL H2D 0.4 nozzle', type: 'PC' }, { name: 'Generic PCTG @BBL H2D', type: 'PCTG' },
  { name: 'Bambu ABS @BBL H2D', type: 'ABS' }, { name: 'Bambu PETG HF @BBL H2D 0.4 nozzle', type: 'PETG' },
  { name: 'Generic PETG @BBL H2D', type: 'PETG' }, { name: 'Bambu PETG-CF @BBL H2D 0.4 nozzle', type: 'PETG-CF' },
];
const TRAYS = [
  { index: 0, label: 'A1', type: 'PC', name: 'PC', colour: '#000000' },
  { index: 1, label: 'A2', type: '', empty: true },
  { index: 2, label: 'A3', type: 'ABS', name: 'ABS', colour: '#FF8000' },
  { index: 3, label: 'A4', type: 'PETG', name: '', idx: 'GFG99', colour: '#F5DEB3' },
];

test('sync keeps the tray each Ink came from, so Ink 2 says it is tray A3', () => {
  const slots = P.syncFromTrays(TRAYS, INKS, H2D, { 'Generic PETG @BBL H2D': 'GFG99', 'Bambu PETG HF @BBL H2D 0.4 nozzle': 'GFG02' });
  assert.deepEqual(slots.map((s) => [s.preset, s.label]), [
    ['Bambu PC @BBL H2D 0.4 nozzle', 'A1'], ['Bambu ABS @BBL H2D', 'A3'], ['Generic PETG @BBL H2D', 'A4']]);
  assert.equal(P.trayLabel({ index: 254, label: 'Outside spool' }), 'Ext');
});

test('the filament id the tray reports picks the preset first, as Bambu Studio does', () => {
  const ids = { 'Bambu PETG HF @BBL H2D 0.4 nozzle': 'GFG02', 'Generic PETG @BBL H2D': 'GFG99' };
  assert.equal(P.inkPresetFor({ type: 'PETG', name: 'PETG HF', idx: 'GFG99' }, INKS, H2D, ids), 'Generic PETG @BBL H2D');
  assert.equal(P.inkPresetFor({ type: 'PETG', name: 'PETG HF', idx: 'GFG02' }, INKS, H2D, ids), 'Bambu PETG HF @BBL H2D 0.4 nozzle');
  assert.equal(P.inkPresetFor({ type: 'PETG', name: 'PETG HF' }, INKS, H2D), 'Bambu PETG HF @BBL H2D 0.4 nozzle');
});

test('a loose name match never picks an Ink of another type', () => {
  // "pc" is inside "Generic PCTG"; with types known, a PC tray must not become PCTG.
  assert.equal(P.inkPresetFor({ type: 'PC', name: 'PC Matte' }, [{ name: 'Generic PCTG @BBL H2D', type: 'PCTG' }], H2D), '');
  assert.equal(P.inkPresetFor({ type: 'PETG', name: 'PETG' }, [{ name: 'Bambu PETG-CF @BBL H2D 0.4 nozzle', type: 'PETG-CF' }, { name: 'Generic PETG @BBL H2D', type: 'PETG' }], H2D), 'Generic PETG @BBL H2D');
  // Plain names, as before, still work.
  assert.equal(P.inkPresetFor({ type: 'ABS', name: 'ABS' }, ['Bambu ABS @BBL H2D'], H2D), 'Bambu ABS @BBL H2D');
});

test('a slice keeps every Ink at its number, even with a slot that has no preset', () => {
  assert.deepEqual(P.sliceInks(['Bambu PC', '', 'Generic PETG']), ['Bambu PC', 'Bambu PC', 'Generic PETG']);
  assert.deepEqual(P.sliceInks(['', 'Generic PETG']), ['Generic PETG', 'Generic PETG']);
  assert.deepEqual(P.sliceInks(['']), []);
});

test('the heat a plate asks for comes from the Inks its objects use, not from every Ink', () => {
  const sets = [
    { filament_type: ['PC'], textured_plate_temp: ['100'], textured_plate_temp_initial_layer: ['100'], chamber_temperatures: ['40'] },
    { filament_type: ['ABS'], textured_plate_temp: ['90'], textured_plate_temp_initial_layer: ['90'], chamber_temperatures: ['65'] },
    { filament_type: ['PETG'], textured_plate_temp: ['70'], textured_plate_temp_initial_layer: ['70'], chamber_temperatures: ['0'] },
  ];
  const slots = ['Bambu PC @BBL H2D 0.4 nozzle', 'Bambu ABS @BBL H2D', 'Generic PETG @BBL H2D'];
  const petg = P.plateHeat({ slots, sets, use: P.inkUse([{ inkSlot: 3 }, { inkSlot: 3 }]), bedKey: 'textured_plate_temp' });
  assert.deepEqual(petg.bed, { min: 70, max: 70 });
  assert.equal(petg.chamber, 0);
  assert.equal(P.heatLine(petg), 'Prints with Ink 3 PETG: bed 70 °C, chamber not heated.');
  // An object left on Ink 1 is what heated the bed and chamber for PC.
  const left = P.plateHeat({ slots, sets, use: P.inkUse([{}]), bedKey: 'textured_plate_temp' });
  assert.equal(P.heatLine(left), 'Prints with Ink 1 PC: bed 100 °C, chamber heated to 40 °C.');
  const mixed = P.plateHeat({ slots, sets, use: { 1: 1, 3: 1 }, bedKey: 'textured_plate_temp', temps: [{}, {}, { bed: 75 }] });
  assert.deepEqual(mixed.bed, { min: 75, max: 100 });
  assert.equal(mixed.chamber, 40);
  assert.deepEqual(mixed.types, ['PC', 'PETG']);
  // A printer with no chamber heater names no chamber heat.
  assert.equal(P.plateHeat({ slots, sets, use: { 2: 1 }, bedKey: 'textured_plate_temp', heater: false }).chamber, null);
  assert.equal(P.chamberHeater(H2D), true);
  assert.equal(P.chamberHeater('Bambu Lab X1 Carbon 0.4 nozzle'), false);
  assert.deepEqual(P.plateHeat({ slots: slots.slice(0, 1), sets, use: { 4: 1 }, bedKey: 'textured_plate_temp' }).missing, [4]);
  assert.equal(P.heatLine(P.plateHeat({ slots, sets, use: {} })), 'No object is on this plate yet.');
});

test('the sync key changes only when the printer reports other Inks', () => {
  const a = P.syncFromTrays(TRAYS, INKS, H2D);
  const b = P.syncFromTrays(TRAYS.map((t) => ({ ...t, remain: 40 })), INKS, H2D);
  assert.equal(P.syncKey('p1', H2D, a), P.syncKey('p1', H2D, b), 'amount left does not sync again');
  const c = P.syncFromTrays([TRAYS[0], { ...TRAYS[1], empty: false, type: 'PETG', name: 'PETG HF' }, TRAYS[2], TRAYS[3]], INKS, H2D);
  assert.notEqual(P.syncKey('p1', H2D, a), P.syncKey('p1', H2D, c));
});

test('a report with only what changed keeps the rest of each tray', () => {
  const full = { ams: { ams: [{ id: '0', humidity_raw: '20', tray: [
    { id: '0', tray_type: 'PC', tray_color: '000000FF', tray_sub_brands: 'PC', tray_info_idx: 'GFC00', remain: 80 },
    { id: '1' },
    { id: '2', tray_type: 'ABS', tray_color: 'FF8000FF', tray_sub_brands: 'ABS', remain: 50 },
    { id: '3', tray_type: 'PETG', tray_color: 'F5DEB3FF', tray_sub_brands: 'PETG HF', tray_info_idx: 'GFG02', remain: 90 },
  ] }], tray_exist_bits: 'd' } };
  let s = mergeStatus({}, { print: full });
  assert.deepEqual(s.trays.map((t) => [t.label, t.type, t.empty, t.idx]), [['A1', 'PC', false, 'GFC00'], ['A2', '', true, ''], ['A3', 'ABS', false, ''], ['A4', 'PETG', false, 'GFG02']]);
  // Only A4's amount changed: before, that turned A4 empty and dropped the other trays.
  s = mergeStatus(s, { print: { ams: { ams: [{ id: '0', tray: [{ id: '3', remain: 85 }] }] } } });
  assert.deepEqual(s.trays.map((t) => [t.label, t.type, t.remain]), [['A1', 'PC', 80], ['A2', '', null], ['A3', 'ABS', 50], ['A4', 'PETG', 85]]);
  assert.equal(s.trays[0].humidity, 20);
  // A tray entry with only its id is empty; tray_exist_bits empties a tray left out of the report.
  s = mergeStatus(s, { print: { ams: { ams: [{ id: '0', tray: [{ id: '0' }] }], tray_exist_bits: '8' } } });
  assert.deepEqual(s.trays.map((t) => [t.label, t.empty]), [['A1', true], ['A2', true], ['A3', true], ['A4', false]]);
  // A unit the printer no longer has goes away.
  s = mergeStatus(s, { print: { ams: { ams: [], ams_exist_bits: '0' } } });
  assert.equal(s.trays.length, 0);
  assert.equal(readTrays({ mc_percent: 3 }, s.trays), null);
});

test('the profile book gives each Ink preset its filament id', () => {
  const book = createProfileBook(path.join(__dirname, 'fixtures', 'slicer-resources'));
  const r = book.inkIds({ vendor: 'BBL', names: ['Bambu PETG HF @BBL X1C', 'Bambu ABS @BBL X1C', 'No such Ink', 'bad\nname'] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.ids, { 'Bambu PETG HF @BBL X1C': 'GFG02', 'Bambu ABS @BBL X1C': 'GFB00' });
  assert.equal(book.inkIds({ vendor: '../x', names: [] }).ok, false);
});

test('Prepare sends every Ink at its number and lets objects move to the picked Ink', () => {
  const ui = fs.readFileSync(path.join(__dirname, '..', 'ui', 'preparepanel.js'), 'utf8');
  assert.doesNotMatch(ui, /slots\.filter\(Boolean\)/);
  assert.match(ui, /P\.sliceInks\(state\.slots\)/);
  assert.match(ui, /assignInk\(pick, 'selected'\)/);
  assert.match(ui, /bsg\.inkSync\./, 'the last sync is kept between runs');
  assert.doesNotMatch(ui, /`Slot 1, \$\{slot\.name\}`/, 'the object chip no longer always says slot 1');
  const plate = fs.readFileSync(path.join(__dirname, '..', 'ui', 'plate.js'), 'utf8');
  assert.match(plate, /inkSlot: o\.inkSlot \|\| 1 \}\)\), state\.selected/);
});

// Each slice names the colours the Ink card shows, so a slice never falls back to the presets'
// shared default green in Preview, Send print or on the printer.
test('the slice carries the Ink card colours, one for each slot', () => {
  const inks = ['Bambu PC @BBL H2C 0.6 nozzle', 'Bambu PETG Translucent @BBL H2C', 'Bambu ABS @BBL H2C 0.6 nozzle'];
  assert.strictEqual(P.colourSetting(inks, ['#101010', '#e8d8b0ff', '#E07020']), '#101010;#E8D8B0;#E07020');
  // A slot with no synced or chosen colour takes the colour the card shows for it.
  const shown = P.slots(inks, ['#101010']).map((s) => s.colour.toUpperCase());
  assert.strictEqual(P.colourSetting(inks, ['#101010']), shown.join(';'));
  assert.ok(!/#00AE42/i.test(P.colourSetting(inks, [])));
  assert.strictEqual(P.colourSetting([], []), null);
  assert.strictEqual(P.colourSetting(inks, ['red']), null);
});
