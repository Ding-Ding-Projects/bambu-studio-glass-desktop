// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
// A two-nozzle project keeps one speed per nozzle variant. Each nozzle must print its own, for the
// project's settings and for an object's. Runs only with the real engine:
//   BSG_SLICER_REAL=<bsg-slicer> BSG_SLICER_RESOURCES_REAL=<resources> npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { writePlate } = require('../plate.cjs');

const slicer = process.env.BSG_SLICER_REAL;
const resources = process.env.BSG_SLICER_RESOURCES_REAL;
const ready = [slicer, resources].every((p) => p && fs.existsSync(p));
const skip = ready ? false : 'needs the real slicing engine (BSG_SLICER_REAL, BSG_SLICER_RESOURCES_REAL)';

// The five columns of a H2C project: left Standard, High Flow, E3D High Flow, right Standard, High Flow.
const SPEEDS = ['60', '80', '70', '45', '75'];

function cube(size) {
  const positions = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [(i & 1) * size, ((i >> 1) & 1) * size, ((i >> 2) & 1) * size]);
  const indices = [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5];
  return { positions, indices };
}

async function slice(extra, objectSettings) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-variant-'));
  try {
    const model = await writePlate([{ mesh: cube(20), x: 175, y: 160, name: 'Cube', ...(objectSettings ? { objectSettings } : {}) }],
      { dir, format: 'full', plateName: 'Cube' });
    const out = path.join(dir, 'a.gcode');
    const text = execFileSync(slicer, ['slice', model, '--out', out, '--resources', resources, '--vendor', 'BBL',
      '--printer', 'Bambu Lab H2C 0.4 nozzle', '--filament', 'Bambu PLA Basic @BBL H2C', ...extra], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 });
    const res = JSON.parse(text.trim().split('\n').pop());
    assert.equal(res.ok, true, res.error);
    return fs.readFileSync(out, 'utf8');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

const header = (gcode, key) => new RegExp(`^; ${key} = (.*)$`, 'm').exec(gcode)?.[1];

test('each nozzle prints the project\'s speed from its own variant column', { skip, timeout: 600000 }, async () => {
  const set = ['--set-json', `outer_wall_speed=${JSON.stringify(SPEEDS)}`];
  assert.equal(header(await slice(set), 'outer_wall_speed'), '60,45');
  assert.equal(header(await slice([...set, '--set-json', 'nozzle_volume_type=["High Flow","Standard"]']), 'outer_wall_speed'), '80,45');
});

test('each nozzle takes the project\'s printer setting from its own variant column', { skip, timeout: 600000 }, async () => {
  const set = ['--set-json', 'retraction_length=["0.5","0.6","0.7","0.9","1.1"]'];
  assert.equal(header(await slice(set), 'retraction_length'), '0.5,0.9');
});

test('an object\'s per-variant speed is read by variant on the right nozzle', { skip, timeout: 600000 }, async () => {
  // Ink 1 on the second extruder, whose Standard column is 7 mm/s (F420).
  const gcode = await slice(['--plate-settings', JSON.stringify({ inkGrouping: [2] })], { outer_wall_speed: '15,200,500,7,200' });
  assert.match(gcode, /^G1 F420\b/m);
});
