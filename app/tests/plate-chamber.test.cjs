// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
// Heat the chamber first: a plate setting that makes the start G-code set the chamber heater to
// the print's chamber temperature as its very first command, without waiting for it.
// The slice at the end runs only with the real engine:
//   BSG_SLICER_REAL=<bsg-slicer> BSG_SLICER_RESOURCES_REAL=<resources> npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { plateSliceArgs, requiresFullSlice, sliceProtocolMatches } = require('../plate-slice.cjs');
const { exportProject } = require('../project-export.cjs');
const { projectToStl } = require('../project-meshes.cjs');
const { writePlate } = require('../plate.cjs');

const settingsArg = (args) => JSON.parse(args[args.indexOf('--plate-settings') + 1] || '{}');

test('the setting goes to the engine only when it is on', () => {
  assert.deepEqual(settingsArg(plateSliceArgs({ plateSettings: { chamberFirst: true } })), { chamberFirst: true });
  assert.equal(plateSliceArgs({ plateSettings: { chamberFirst: false } }).includes('--plate-settings'), false,
    'off sends nothing, so an older engine still slices the plate');
  assert.throws(() => plateSliceArgs({ plateSettings: { chamberFirst: 'yes' } }), /chamber heating/);
  assert.equal(requiresFullSlice({ plateSettings: { chamberFirst: true } }), true);
  assert.equal(requiresFullSlice({ plateSettings: { chamberFirst: false } }), false);
});

test('a result counts only when the engine read the setting', () => {
  const opts = { plateSettings: { chamberFirst: true } };
  const result = { plate_protocol: 1, startup_mode: 'normal', plate_name: '', chamber_first_asked: true };
  assert.equal(sliceProtocolMatches(result, opts), true);
  assert.equal(sliceProtocolMatches({ ...result, chamber_first_asked: undefined }, opts), false);
});

test('a saved project keeps the setting for each plate', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-chamber-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const object = { name: 'Box', x: 100, y: 100, rot: [0, 0, 0], scale: [1, 1, 1], shown: true, inkSlot: 1,
    mesh: { positions: new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10]), indices: new Uint32Array([0, 2, 1, 0, 1, 3, 1, 2, 3, 2, 0, 3]) } };
  const file = path.join(dir, 'chamber.3mf');
  fs.writeFileSync(file, await exportProject({ title: 'Chamber', bed: { width: 256, depth: 256 }, activePlate: 1, selectedObject: 0,
    plates: [{ name: 'Warm', settings: { chamberFirst: true }, objects: [object] }, { name: 'Cold', settings: {}, objects: [object] }] }));
  const plates = projectToStl(file, path.join(dir, 'out'));
  assert.equal(plates[0].settings.chamberFirst, true);
  assert.equal(plates[1].settings.chamberFirst, false);
});

test('the plate dialog offers the setting', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'ui', 'plate-controls.js'), 'utf8');
  assert.match(source, /field\('Heat the chamber first', chamber\)/);
  assert.match(source, /chamberFirst: chamber\.value === 'true'/);
});

const engine = process.env.BSG_SLICER_REAL;
const resources = process.env.BSG_SLICER_RESOURCES_REAL;
test('the real engine starts the H2C chamber heater before anything else', { skip: !(engine && resources) && 'needs BSG_SLICER_REAL and BSG_SLICER_RESOURCES_REAL' }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-chamber-real-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cube = { positions: [0, 0, 0, 20, 0, 0, 20, 20, 0, 0, 20, 0, 0, 0, 20, 20, 0, 20, 20, 20, 20, 0, 20, 20],
    indices: [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7] };
  const plate = await writePlate([{ name: 'Cube', mesh: cube, x: 160, y: 160, inkSlot: 1 }],
    { dir, format: 'full', checked: () => { throw new Error('No source file expected'); } });
  const out = path.join(dir, 'chamber.gcode');
  const text = execFileSync(engine, ['slice', plate, '--out', out, '--resources', resources, '--vendor', 'BBL',
    '--printer', 'Bambu Lab H2C 0.4 nozzle', '--filament', 'Bambu ABS @BBL H2C',
    '--plate-settings', JSON.stringify({ chamberFirst: true })], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 });
  const result = JSON.parse(text.trim().split('\n').pop());
  assert.equal(result.chamber_first, true);
  // The commands themselves, after the copy of the settings at the top of the file.
  const all = fs.readFileSync(out, 'utf8');
  const lines = all.slice(all.indexOf('; EXECUTABLE_BLOCK_START')).split('\n').slice(1).map((l) => l.trim()).filter(Boolean);
  // The slicer's own preamble (time display, motion limits) comes before the start G-code.
  const start = lines.indexOf(';===== heat the chamber first =====');
  assert.equal(lines[start - 1], '; FEATURE: Custom', 'the start G-code opens with it');
  const heat = lines.findIndex((l) => /^M141 S[1-9]\d*\b/.test(l));
  assert.ok(heat > start && heat <= start + 2, 'the chamber heater is set by the first commands: ' + lines.slice(start, start + 4).join(' | '));
  assert.ok(heat < lines.findIndex((l) => /^M1006 S1\b/.test(l)), 'before the start melody');
  assert.ok(heat < lines.findIndex((l) => /^G28\b/.test(l)), 'before the first home');
  const wait = lines.findIndex((l) => /^M191 S[1-9]/.test(l));
  assert.ok(wait < 0 || heat < wait, 'before any wait for the chamber');
});
