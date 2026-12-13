'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../ui/lib/prepare.js');
const Models = require('../ui/lib/printer-models.js');

const printers = ['Bambu Lab A1 0.4 nozzle', 'Bambu Lab A1 0.6 nozzle', 'Bambu Lab H2C 0.4 nozzle', 'Bambu Lab H2C 0.2 nozzle',
  'Bambu Lab H2C 0.8 nozzle', 'Bambu Lab X1 Carbon 0.4 nozzle'].map((name) => ({ name }));

test('printer and nozzle are picked separately and map back to one preset', () => {
  const groups = P.machineGroups(printers);
  assert.deepEqual(groups.find((g) => g.model === 'H2C').nozzles.map((n) => n.nozzle), [0.2, 0.4, 0.8]);
  assert.equal(P.presetFor(groups, 'H2C', 0.8), 'Bambu Lab H2C 0.8 nozzle');
  assert.equal(P.presetFor(groups, 'X1 Carbon', 0.8), 'Bambu Lab X1 Carbon 0.4 nozzle');
  assert.deepEqual(P.splitPreset('Bambu Lab A1 0.6 nozzle'), { model: 'A1', nozzle: 0.6 });
});

test('the connected printer picks its model and reported nozzle', () => {
  const groups = P.machineGroups(printers);
  const h2c = { id: 'a', serial: '31B8AP5A0601488', status: { nozzleDiameter: 0.4 } };
  assert.equal(P.presetForPrinter(groups, h2c, 'Bambu Lab A1 0.4 nozzle', Models), 'Bambu Lab H2C 0.4 nozzle');
  const silent = { id: 'a', serial: '31B8AP5A0601488', status: {} };
  assert.equal(P.presetForPrinter(groups, silent, 'Bambu Lab A1 0.6 nozzle', Models), 'Bambu Lab H2C 0.4 nozzle');
  assert.equal(P.presetForPrinter(groups, { serial: 'ZZZ' }, 'Bambu Lab A1 0.4 nozzle', Models), '');
});

test('Sync picks Ink presets for this printer from the trays', () => {
  const inks = ['Bambu PETG Basic @BBL H2C 0.4 nozzle', 'Bambu PETG Basic @BBL A1', 'Bambu PLA Basic @BBL H2C', 'Generic PC @BBL H2C', 'Generic ABS @BBL H2C', 'Generic PETG @BBL H2C'];
  const trays = [
    { index: 0, label: 'A1', type: 'PC', name: '', colour: '#000000' },
    { index: 1, label: 'A2', type: '', empty: true },
    { index: 2, label: 'A3', type: 'ABS', name: 'ABS', colour: '#FF8000' },
    { index: 3, label: 'A4', type: 'PETG', name: 'PETG Basic', colour: '#F5DEB3' },
    { index: 254, label: 'Outside', type: 'PLA', name: 'PLA Basic', colour: '#FFFFFF' },
  ];
  const slots = P.syncFromTrays(trays, inks, 'Bambu Lab H2C 0.4 nozzle');
  assert.deepEqual(slots.map((s) => s.preset), ['Generic PC @BBL H2C', 'Generic ABS @BBL H2C', 'Bambu PETG Basic @BBL H2C 0.4 nozzle']);
  assert.deepEqual(slots.map((s) => s.colour), ['#000000', '#FF8000', '#F5DEB3']);
  assert.deepEqual(P.syncFromTrays([trays[4]], inks, 'Bambu Lab H2C 0.4 nozzle').map((s) => s.preset), ['Bambu PLA Basic @BBL H2C']);
  assert.equal(P.syncFromTrays([], inks, 'Bambu Lab H2C 0.4 nozzle'), null);
});
