// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const FS = require('../ui/lib/firststart.js');
const P = require('../ui/lib/prepare.js');
const prefs = require('../ui/lib/prefs.js');
const { WANTED } = require('../profiles.cjs');

test('first start chooses the installed H2C 0.4 preset and respects selection order', () => {
  const names = [0.2, 0.4, 0.6, 0.8].map((n) => 'Bambu Lab H2C ' + n + ' nozzle');
  const printers = [...names, 'Bambu Lab A1 mini 0.4 nozzle'].map((name) => ({ name }));
  assert.equal(FS.bedFor(['other', 'h2c']), '330');
  assert.equal(prefs.validate('bed', '330').ok, true);
  assert.equal(FS.firstPreset(['other', 'h2c', 'a1mini'], printers), names[1]);
  assert.equal(FS.firstPreset(['a1mini', 'h2c'], printers), printers[4].name);
  assert.equal(FS.firstPreset(['h2c'], []), null);
  assert.deepEqual(P.printerOptions(printers.slice(0, 4)).map((p) => p.value), names);
});

test('Prepare keeps tool reach and wrapping detection separate from bed exclusions', () => {
  const profile = {
    printer_model: 'Bambu Lab H2C', printable_area: ['0x0', '330x0', '330x320', '0x320'], printable_height: '325',
    bed_exclude_area: [], wrapping_exclude_area: ['145x310', '251x310', '251x326', '145x326'],
    extruder_printable_area: ['0x0,325x0,325x320,0x320', '25x0,330x0,330x320,25x320'],
    extruder_printable_height: ['320', '325'],
  };
  for (const key of Object.keys(profile)) assert.ok(WANTED.printer.includes(key), key);
  const data = P.bedData(profile);
  assert.deepEqual([data.model, data.width, data.depth, data.maxHeight], ['H2C', '330', '320', '325']);
  assert.deepEqual(JSON.parse(data.exclusions), []);
  assert.deepEqual(JSON.parse(data.wrappingAreas), [{ x: 145, y: 310, width: 106, height: 16 }]);
  assert.deepEqual(JSON.parse(data.toolAreas), [
    { x: 0, y: 0, width: 325, height: 320, maxHeight: 320 },
    { x: 25, y: 0, width: 305, height: 320, maxHeight: 325 },
  ]);
  const square = P.bedData({ printable_area: ['0x0', '256x256'], bed_exclude_area: ['0x0', '12x0', '12x8', '0x8'] });
  assert.equal(square.width, square.depth);
  assert.deepEqual(JSON.parse(square.exclusions), [{ x: 0, y: 0, width: 12, height: 8 }]);
  assert.deepEqual(JSON.parse(square.toolAreas), []);
});
