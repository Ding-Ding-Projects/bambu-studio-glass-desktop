// SPDX-License-Identifier: AGPL-3.0-only
// Prepare's nozzle card: what the project slices for against what the connected printer has on.
const test = require('node:test');
const assert = require('node:assert');
const P = require('../ui/lib/prepare.js');
const M = require('../ui/lib/printer-models.js');

const two = { nozzle_diameter: ['0.4', '0.4'], physical_extruder_map: ['1', '0'] };

test('a two-nozzle preset lists the left side first and sorts each Ink to its side', () => {
  const r = P.nozzleSides({ set: two, inks: [{ slot: 1, nozzle: 1 }, { slot: 2, nozzle: 2 }, { slot: 3, nozzle: 0 }], Models: M });
  assert.deepStrictEqual(r.sides.map((s) => s.side), ['Left', 'Right']);
  assert.deepStrictEqual(r.sides[0].inks, [1]);
  assert.deepStrictEqual(r.sides[1].inks, [2]);
  assert.deepStrictEqual(r.either, [3]);
  assert.strictEqual(r.sides[0].ok, null);
  assert.strictEqual(r.disagree, null);
});

test('matching hotends say so, with what the printer reports', () => {
  const printer = { status: { nozzles: [{ id: 0, diameter: 0.4, material: 'Hardened steel' }, { id: 1, diameter: 0.4, material: 'Hardened steel' }] } };
  const r = P.nozzleSides({ set: two, printer, inks: [], Models: M });
  assert.ok(r.sides.every((s) => s.ok === true));
  assert.strictEqual(r.sides[0].have, '0.4 mm, Hardened steel');
  assert.strictEqual(r.disagree, null);
});

test('another size on the printer is a disagreement with both sizes', () => {
  const printer = { status: { nozzles: [{ id: 0, diameter: 0.6, material: 'Stainless steel' }] } };
  const r = P.nozzleSides({ set: { nozzle_diameter: ['0.4'] }, printer, inks: [{ slot: 1, nozzle: 0 }], Models: M });
  assert.strictEqual(r.sides.length, 1);
  assert.strictEqual(r.sides[0].ok, false);
  assert.deepStrictEqual(r.sides[0].inks, [1]);
  assert.deepStrictEqual(r.disagree, { want: 0.4, have: 0.6 });
});

test('a rack hotend of the right size is fine, and named', () => {
  const printer = { status: { nozzles: [{ id: 0, diameter: 0.4, material: 'Hardened steel' }, { id: 16, rack: true, diameter: 0.6, material: 'Hardened steel' }] } };
  const r = P.nozzleSides({ set: { nozzle_diameter: ['0.6'] }, printer, inks: [], Models: M });
  assert.strictEqual(r.sides[0].ok, true);
  assert.match(r.sides[0].rack, /^0\.6 mm/);
  assert.strictEqual(r.disagree, null);
});

test('a printer that only reports one size still compares', () => {
  const r = P.nozzleSides({ set: { nozzle_diameter: '0.4' }, printer: { status: { nozzleDiameter: 0.2 } }, inks: [], Models: M });
  assert.strictEqual(r.sides[0].ok, false);
  assert.deepStrictEqual(r.disagree, { want: 0.4, have: 0.2 });
});

test('no nozzle size gives nothing to show', () => {
  assert.strictEqual(P.nozzleSides({ set: {}, Models: M }), null);
});

test('the Ink map checks the nozzles and offers the choice when they disagree', () => {
  const nozzles = P.nozzleSides({ set: { nozzle_diameter: ['0.4'] }, printer: { status: { nozzleDiameter: 0.6 } }, inks: [], Models: M });
  const r = P.inkMapReport({ inks: [], trays: null, objects: [], nozzles });
  const c = r.checks.find((x) => x.label === 'Nozzles match the printer');
  assert.strictEqual(c.ok, false);
  const f = r.fixes.find((x) => x.actions.includes('nozzle'));
  assert.match(f.text, /0\.4 mm.*0\.6 mm/);
  const none = P.inkMapReport({ nozzles: P.nozzleSides({ set: { nozzle_diameter: ['0.4'] }, Models: M }) });
  assert.strictEqual(none.checks.find((x) => x.label === 'Nozzles match the printer').ok, null);
});

// The Ink picker's list and its preview of what picking an Ink changes.
const loaded = [
  { preset: 'Bambu PLA Basic @BBL X1C', colour: '#00AE42', label: 'A1', tray: { type: 'PLA', remain: 72 } },
  { preset: 'Bambu PETG HF @BBL X1C', colour: '#2B2B2B', label: 'A3', tray: { type: 'PETG', remain: 90 } },
];
const inks = [{ name: 'Bambu PLA Basic @BBL X1C', type: 'PLA' }, { name: 'Bambu PETG HF @BBL X1C', type: 'PETG' }, { name: 'Generic PC @BBL X1C', type: 'PC' }];

test('the picker puts loaded Inks first in every tab and counts each tab', () => {
  const r = P.pickerList({ inks, slots: ['Bambu PLA Basic @BBL X1C', 'Generic PC @BBL X1C'], loaded, tab: 'project' });
  assert.deepStrictEqual(r.counts, { loaded: 2, project: 2, all: 3 });
  assert.deepStrictEqual(r.items.map((i) => i.key), ['tray:A1', 'tray:A3', 'project:1', 'project:2']);
  assert.strictEqual(r.items[0].tray, 'A1');
  assert.strictEqual(r.items[0].remain, 72);
});

test('the picker filters by type and by search, including colour names', () => {
  assert.deepStrictEqual(P.pickerList({ inks, loaded, tab: 'all', type: 'PC' }).items.map((i) => i.key), ['all:Generic PC @BBL X1C']);
  const match = { test: (t) => /green/i.test(t) };
  const r = P.pickerList({ inks, loaded, tab: 'all', match, colourName: (c) => (c === '#00AE42' ? 'green' : 'black') });
  assert.deepStrictEqual(r.items.map((i) => i.key), ['tray:A1']);
});

test('with nothing loaded, the loaded tab is empty and all still lists every preset', () => {
  assert.strictEqual(P.pickerList({ inks, loaded: null, tab: 'loaded' }).items.length, 0);
  assert.strictEqual(P.pickerList({ inks, loaded: null, tab: 'all' }).items.length, 3);
});

test('the preview says what picking an Ink changes', () => {
  const rows = P.pickPreview({ now: { set: { nozzle_temperature: ['220'], hot_plate_temp: ['55'], filament_type: ['PLA'] } },
    next: { set: { nozzle_temperature: ['250'], hot_plate_temp: ['70'], filament_type: ['PETG'], chamber_temperatures: ['0'] }, tray: 'A3' },
    heater: true, side: 'Right', size: 0.4, objects: ['Pen cup'] });
  const by = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  assert.strictEqual(by.feeds, 'Ink Dispenser A3');
  assert.strictEqual(by.nozzle, 'Right nozzle, 0.4 mm');
  assert.strictEqual(by.ntemp, '250°, up from 220°');
  assert.strictEqual(by.bed, '70°, up from 55°');
  assert.strictEqual(by.chamber, 'Stays off: PETG does not need it');
  assert.strictEqual(by.type, 'Changes from PLA to PETG');
  assert.strictEqual(by.objects, 'Pen cup changes to this Ink');
});

test('a preset that is not loaded and wants a warm chamber says so', () => {
  const rows = P.pickPreview({ next: { set: { chamber_temperatures: ['60'], filament_type: ['PC'] } }, heater: true });
  assert.strictEqual(rows.find((r) => r.key === 'feeds').tone, 'warn');
  assert.strictEqual(rows.find((r) => r.key === 'chamber').value, 'Warms to 60° for PC');
});
