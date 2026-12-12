// SPDX-License-Identifier: AGPL-3.0-only
// The Machine G-code page: the printer preset's G-code fields are read, an empty field offers
// starting points built from the presets, and only changed fields that fit go with a slice.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const G = require('../ui/lib/gcodefields.js');
const { createProfileBook, GCODE } = require('../profiles.cjs');

const RES = path.join(__dirname, 'fixtures', 'slicer-resources');
const X1 = 'Bambu Lab X1 Carbon 0.4 nozzle';

test('the printer preset gives its G-code fields through the inherits chain', () => {
  const r = createProfileBook(RES).settings({ kind: 'printer', name: X1, set: 'gcode' });
  assert.ok(r.ok, r.error);
  for (const key of Object.keys(r.settings)) assert.ok(GCODE.includes(key), key);
  assert.ok(r.settings.machine_start_gcode.length > 100);
  assert.match(r.settings.layer_change_gcode, /layer_num/);
  assert.equal(r.settings.machine_pause_gcode, 'M400 U1');
  // The usual printer settings do not carry G-code.
  const plain = createProfileBook(RES).settings({ kind: 'printer', name: X1 });
  assert.equal(plain.settings.machine_start_gcode, undefined);
});

test('every field the page lists is one the book reads', () => {
  for (const f of G.FIELDS) assert.ok(GCODE.includes(f.key), f.key);
  assert.equal(G.FIELDS.find((f) => f.key === 'change_filament_gcode').label, 'Change Ink G-code');
});

test('lines and empty fields count as the editor shows them', () => {
  assert.equal(G.lines(''), 0);
  assert.equal(G.lines('  \n \n'), 0);
  assert.equal(G.countLabel(''), 'Empty');
  assert.equal(G.countLabel('M400 U1'), '1 line');
  assert.equal(G.countLabel('G28\r\nG1 Z5\n\n'), '2 lines');
});

test('an empty layer field offers the default, another printer, the pause template and a comment', () => {
  const preset = { layer_change_gcode: '; layer\nM73 L{layer_num+1}', machine_pause_gcode: 'M400 U1' };
  const s = G.starts('layer_change_gcode', { preset, presetName: 'X1 Carbon', other: { printer: 'P1S', label: 'P1S', value: 'M991 S0' } });
  assert.deepEqual(s.map((x) => x.id), ['preset', 'other', 'pause', 'comment']);
  assert.equal(s[0].text, preset.layer_change_gcode);
  assert.match(s[0].about, /2 lines Reset to defaults writes/);
  assert.match(s[2].text, /^; layer\nM73 L\{layer_num\+1\}\n; pause at layer 42\n\{if layer_num == 41\}\nM400 U1\n\{endif\}\n$/);
  assert.match(s[3].text, /^; Layer change G-code left empty on purpose for X1 Carbon\n$/);
  // A field that is not per layer has no pause template; nothing to copy gives fewer cards.
  assert.deepEqual(G.starts('machine_end_gcode', {}).map((x) => x.id), ['comment']);
  assert.deepEqual(G.starts('nope', {}), []);
});

test('only changed fields that fit go with a slice', () => {
  const preset = { machine_start_gcode: 'G28', machine_end_gcode: 'M84', layer_change_gcode: 'L' };
  const edits = { machine_start_gcode: 'G28', machine_end_gcode: '', layer_change_gcode: 'x'.repeat(G.MAX_SENT + 1), time_lapse_gcode: 'T\r\nU' };
  const r = G.overrides(preset, edits);
  assert.deepEqual(r.set, { machine_end_gcode: '', time_lapse_gcode: 'T\nU' });
  assert.deepEqual(r.long, ['layer_change_gcode']);
  assert.equal(G.current('machine_end_gcode', preset, edits), '');
  assert.equal(G.current('machine_pause_gcode', { machine_pause_gcode: 'M400' }, edits), 'M400');
});

test('kept edits are tidied and the history keeps the newest', () => {
  const t = G.tidyStore({ printers: { X1: { machine_end_gcode: 'M84', bad_key: 'x', layer_change_gcode: 5 }, Empty: {} }, other: 1 });
  assert.deepEqual(t, { printers: { X1: { machine_end_gcode: 'M84' } } });
  assert.deepEqual(G.tidyStore(null), { printers: {} });
  let h = [];
  for (let i = 0; i < 70; i++) h = G.pushHistory(h, { at: i, text: `step ${i}` });
  assert.equal(h.length, 60);
  assert.equal(h[0].text, 'step 69');
});

test('the page is wired into the window and Prepare sends its edits', () => {
  const ui = (f) => fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8');
  assert.match(ui('index.html'), /<section id="ws-gcode"/);
  assert.match(ui('index.html'), /<script src="lib\/gcodefields\.js"><\/script>[\s\S]*<script src="machinegcode\.js"><\/script>/);
  assert.match(ui('shell.js'), /'gcode'[,\]]/);
  assert.match(ui('preparepanel.js'), /ui\.machineGcode \? ui\.machineGcode\.overrides\(state\.printer\)/);
  assert.match(ui('machinegcode.js'), /set: 'gcode'/);
});
