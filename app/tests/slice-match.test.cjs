// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
// A Bambu Studio project must slice here the way Bambu Studio slices it: on the printer, process and
// Ink presets the project names (with Bambu Studio's Ink renaming) and the settings the project
// changed, not on whatever Prepare had picked before. This runs only with the real slicing engine:
//   BSG_SLICER_REAL=<bsg-slicer> BSG_SLICER_RESOURCES_REAL=<resources> BSG_ENGINE=<bsg-engine> npm test
// The reference slice loads the presets the way Bambu Studio loads a project (the named system
// presets plus only the changed keys) and slices the model directly; the app's own path opens the
// project, writes a positioned plate and slices that. tools/slice-match/compare.cjs then holds the
// app's slice against the numbers written into the project, as Bambu Studio writes them.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { zip } = require('../zip.cjs');
const { projectEntries } = require('./make-3mf.cjs');
const { projectToStl } = require('../project-meshes.cjs');
const { sliceArgs, runSlicer, inkRenames } = require('../slicer.cjs');
const { mapInkNames } = require('../project-presets.cjs');
const { compare } = require('../../tools/slice-match/compare.cjs');

const slicer = process.env.BSG_SLICER_REAL;
const resources = process.env.BSG_SLICER_RESOURCES_REAL;
const engine = process.env.BSG_ENGINE;
const ready = [slicer, resources, engine].every((p) => p && fs.existsSync(p));
const skip = ready ? false : 'needs the real slicing engine (BSG_SLICER_REAL, BSG_SLICER_RESOURCES_REAL, BSG_ENGINE)';

const PRINTER = 'Bambu Lab P1S 0.4 nozzle';
const PROCESS = '0.20mm Standard @BBL X1C';
const INK = 'Bambu PLA Matte @BBL X1C';
const SETTINGS = {
  printer_settings_id: PRINTER, print_settings_id: PROCESS, filament_settings_id: [INK],
  curr_bed_type: 'Textured PEI Plate', sparse_infill_density: '35%', wall_loops: '3',
  different_settings_to_system: ['sparse_infill_density;wall_loops', '', ''],
  version: '01.10.02.73',
};

function project(dir, reference) {
  const p = {
    title: 'Slice match', designer: '', license: '', printer: PRINTER, process: PROCESS, layerHeight: '0.2',
    inks: [{ type: 'PLA', colour: '#F4F4F4', name: INK }], objects: ['Block'],
    plates: [{ name: 'Block', objects: [0], seconds: reference.seconds, grams: reference.grams, ink: 0, parts: [[0.5, 0.5, 0.1, 0.1]] }], files: [],
  };
  const entries = projectEntries(p).map(([name, body, o]) => {
    if (name === 'Metadata/project_settings.config') return [name, JSON.stringify(SETTINGS, null, 4)];
    if (name === 'Metadata/slice_info.config') return [name, body.replace(/used_m="[^"]*"/, `used_m="${reference.metres}"`)];
    return o ? [name, body, o] : [name, body];
  });
  const file = path.join(dir, 'match.3mf');
  fs.writeFileSync(file, zip(entries));
  return file;
}

test('a Bambu Studio project slices on its own presets and matches the reference slice', { skip, timeout: 600000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-slice-match-'));
  try {
    // The model, as a plain mesh, sliced the way Bambu Studio loads the project.
    const first = project(dir, { seconds: 1, grams: 1, metres: 1 });
    const stl = projectToStl(first, path.join(dir, 'mesh'))[0].objects[0].path;
    const inks = mapInkNames({ [PRINTER]: inkRenames(resources, 'BBL', PRINTER) }, PRINTER, [INK]);
    assert.notEqual(inks[0], INK, 'Bambu Studio renames the X1C Ink for the P1S');
    const slice = async (presets, overrides, out) => {
      const res = await runSlicer(slicer, sliceArgs(resources, stl, path.join(dir, out), { vendor: 'BBL', ...presets }, {
        overrides, startupMode: 'normal', dataDir: path.join(dir, 'data'),
      }));
      assert.ok(res.ok, res.error);
      return res;
    };
    const reference = await slice({ printer: PRINTER, process: PROCESS, inks },
      { curr_bed_type: 'Textured PEI Plate', sparse_infill_density: '35%', wall_loops: '3' }, 'reference.gcode');
    // The presets Prepare picks on its own are not the project's, and slice differently.
    const own = await slice({ printer: 'Bambu Lab A1 0.4 nozzle', process: '0.20mm Standard @BBL A1', inks: ['Bambu PLA Basic @BBL A1'] }, {}, 'own.gcode');
    assert.notEqual(own.filament_mm.toFixed(1), reference.filament_mm.toFixed(1));

    const file = project(dir, {
      seconds: Math.round(reference.estimated_seconds), grams: reference.filament_g.toFixed(2), metres: (reference.filament_mm / 1000).toFixed(2),
    });
    const r = await compare({ file, slicer, resources, engine, inkTolerance: 0.5, timeTolerance: 1 });
    assert.equal(r.printer, PRINTER);
    assert.equal(r.process, PROCESS);
    assert.deepEqual(r.inks, inks);
    assert.equal(r.rows.length, 1);
    assert.equal(r.rows[0].layers, reference.layers);
    assert.ok(r.ok, JSON.stringify(r.rows));
    assert.ok(Math.abs(r.rows[0].timeDiff) <= 1, `time ${r.rows[0].seconds} against ${r.rows[0].theirSeconds}`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
