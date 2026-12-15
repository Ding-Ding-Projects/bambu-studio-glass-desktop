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
