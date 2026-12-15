// The Ink rows and heat tiles in Prepare: where each Ink came from, its type tag, and what a
// print heats with the Ink that asks for it.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../ui/lib/prepare.js');

test('every Ink says where it came from', () => {
  assert.equal(P.inkOrigin('tray', 'A2'), 'From the Ink Dispenser, tray A2');
  assert.equal(P.inkOrigin('project'), 'From the project file');
  assert.equal(P.inkOrigin('preset'), "The printer preset's own Ink");
  assert.equal(P.inkOrigin('saved'), 'Kept from last time');
  assert.equal(P.inkOrigin('you'), 'Picked by you');
  assert.equal(P.inkOrigin(undefined, 'B1'), 'From the Ink Dispenser, tray B1');
});

test('the type tag comes from the preset, or from the name', () => {
  assert.equal(P.inkType({ filament_type: ['PETG'] }, 'x'), 'PETG');
  assert.equal(P.inkType({}, 'Bambu PC @BBL H2C'), 'PC');
  assert.equal(P.inkType({}, 'Mystery'), '');
  assert.equal(P.typeKind('PLA'), 'pla');
  assert.equal(P.typeKind('PETG'), 'petg');
  assert.equal(P.typeKind('PC'), 'pc');
  assert.equal(P.typeKind('ABS'), '');
});

test('the heat tiles name the Ink that asks for each temperature', () => {
  const heat = P.plateHeat({ slots: ['Bambu PLA Basic @BBL H2C', 'Bambu PC @BBL H2C'],
    sets: [{ filament_type: ['PLA'], textured_plate_temp: ['55'], chamber_temperatures: ['0'] },
      { filament_type: ['PC'], textured_plate_temp: ['100'], chamber_temperatures: ['50'] }],
    use: { 1: 1, 2: 1 }, bedKey: 'textured_plate_temp', temps: [], heater: true });
  const tiles = P.heatTiles(heat, [220, 270], true);
  const by = Object.fromEntries(tiles.map((t) => [t.key, t]));
  assert.equal(by.nozzle.value, '270 °C');
  assert.match(by.nozzle.why, /Ink 2 PC/);
  assert.equal(by.bed.value, '55 to 100 °C');
  assert.match(by.bed.why, /Ink 1 PLA Basic, which prints first/);
  assert.equal(by.chamber.value, '50 °C');
  assert.match(by.chamber.why, /Ink 2 PC/);
});

test('a plate of PLA, and a printer with no heater, say the chamber is not heated and why', () => {
  const heat = P.plateHeat({ slots: ['Bambu PLA Basic @BBL H2C'], sets: [{ textured_plate_temp: ['55'], chamber_temperatures: ['0'] }],
    use: { 1: 2 }, bedKey: 'textured_plate_temp', temps: [], heater: true });
  const chamber = P.heatTiles(heat, [220], true).find((t) => t.key === 'chamber');
  assert.equal(chamber.value, 'Not heated');
  assert.equal(chamber.why, 'No Ink on this plate asks for chamber heat');
  const none = P.heatTiles(heat, [220], false).find((t) => t.key === 'chamber');
  assert.equal(none.why, 'This printer has no chamber heater');
});

test('Prepare keeps where each Ink came from and puts Remove on the Ink itself', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'ui', 'preparepanel.js'), 'utf8');
  assert.match(src, /class: 'g-ibtn g-prep-slotremove'/);
  assert.match(src, /state\.origins = slots\.map\(\(\) => 'tray'\)/);
  assert.match(src, /origins: inks\.map\(\(\) => 'project'\)/);
  assert.match(src, /'slots', 'trays', 'origins', 'inkSets'/);
  assert.match(src, /id: 'ink-heat-tiles'/);
});

test('Edit Ink N gathers the Ink, its colour, its heat, removing it and adding the next Ink in one window', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'ui', 'preparepanel.js'), 'utf8');
  assert.match(src, /class: 'g-ibtn g-prep-slotedit'/);
  assert.match(src, /title: `Edit Ink \$\{n\}`/);
  for (const id of ['ie-pick', 'ie-hex', 'ie-nozzle', 'ie-bed', 'ie-into', 'ie-remove', 'ie-add', 'ie-save', 'ie-colour-full', 'ie-colour-back']) assert.ok(src.includes(`'${id}'`), id);
  // Removing from the window still asks with two keys, then moves the objects to the Ink picked there.
  assert.match(src, /confirmTwoKey\(\{ title: `Remove Ink \$\{n\}\?`[\s\S]*?removeSlot\(n, view\.into\)/);
  // The slot menu, the slot's button and the command bar all reach it; nothing they reached before went away.
  assert.match(src, /label: `Edit Ink \$\{n\}: colour, heat, remove`/);
  assert.match(src, /label: 'Edit the picked Ink'/);
  assert.match(src, /label: `Pick another Ink for Ink \$\{n\}`/);
  assert.match(src, /ondblclick: \(\) => \{ if \(ui\.colour\) ui\.colour\.open\(i\); \}/);
});

test('The title bar names the printer to slice for and the printer to send to on two lines, and Print says why it is off', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'ui', 'index.html'), 'utf8');
  const device = fs.readFileSync(path.join(__dirname, '..', 'ui', 'device.js'), 'utf8');
  const preview = fs.readFileSync(path.join(__dirname, '..', 'ui', 'previewpage.js'), 'utf8');
  assert.match(html, /id="bar-printer-for">Slicing for/);
  assert.match(html, /<span id="btn-slice-label">Slice this plate<\/span>/);
  assert.match(html, /id="pv-print-why"/);
  assert.match(device, /`Slicing for \$\{/);
  assert.match(device, /`Connected to \$\{line\}`/);
  assert.match(preview, /Slice this plate first\. Print plate turns on once it is sliced\./);
});
