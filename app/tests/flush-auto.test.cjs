// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
// Bambu Studio works out how much each Ink change purges from the two colours (dark to light
// costs more), one table per nozzle, unless the project or the person set the table by hand.
// The engine does the same and reports the table it used. Runs only with the real engine:
//   BSG_SLICER_REAL=<bsg-slicer> BSG_SLICER_RESOURCES_REAL=<resources> npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const slicer = process.env.BSG_SLICER_REAL;
const resources = process.env.BSG_SLICER_RESOURCES_REAL;
const ready = [slicer, resources].every((p) => p && fs.existsSync(p));
const skip = ready ? false : 'needs the real slicing engine (BSG_SLICER_REAL, BSG_SLICER_RESOURCES_REAL)';
const cube = path.join(__dirname, '..', '..', 'engine', 'slicer', 'fixtures', 'cube-20mm.stl');

function slice(printer, ink, count, extra) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-flush-'));
  try {
    const args = ['slice', cube, '--out', path.join(dir, 'a.gcode'), '--resources', resources, '--vendor', 'BBL', '--printer', printer];
    for (let i = 0; i < count; i += 1) args.push('--filament', ink);
    const out = execFileSync(slicer, args.concat(extra), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 });
    return JSON.parse(out.trim().split('\n').pop());
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('purge amounts follow the Ink colours, dark to light costing more', { skip, timeout: 300000 }, () => {
  const r = slice('Bambu Lab X1 Carbon 0.4 nozzle', 'Bambu PLA Basic @BBL X1C', 2, ['--set', 'filament_colour=#000000;#FFFFFF']);
  assert.equal(r.ok, true);
  assert.equal(r.flush.auto, true);
  const [t] = r.flush.tables;
  assert.equal(t.length, 4);
  assert.equal(t[0], 0);
  assert.equal(t[3], 0);
  assert.ok(t[1] > t[2], `black to white (${t[1]}) purges more than white to black (${t[2]})`);
});

test('a purge table set by hand is kept as it is', { skip, timeout: 300000 }, () => {
  const r = slice('Bambu Lab X1 Carbon 0.4 nozzle', 'Bambu PLA Basic @BBL X1C', 2,
    ['--set', 'filament_colour=#000000;#FFFFFF', '--set', 'flush_volumes_matrix=0,300,300,0']);
  assert.equal(r.flush.auto, false);
  assert.deepEqual(r.flush.tables, [[0, 300, 300, 0]]);
});

test('a two-nozzle printer gets one purge table for each nozzle', { skip, timeout: 300000 }, () => {
  const r = slice('Bambu Lab H2D 0.4 nozzle', 'Bambu PLA Basic @BBL H2D', 3, ['--set', 'filament_colour=#000000;#FFFFFF;#FF0000']);
  assert.equal(r.ok, true);
  assert.equal(r.flush.tables.length, 2);
  for (const t of r.flush.tables) {
    assert.equal(t.length, 9);
    assert.deepEqual([t[0], t[4], t[8]], [0, 0, 0]);
    assert.ok(t[1] > t[3]);
  }
});
