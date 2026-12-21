#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
// Slices each plate of a Bambu Studio project the way the desktop app does it (the project's own
// presets with Bambu Studio's Ink renaming, the settings it changed, a positioned plate and the
// plate type Prepare always sends) and holds the result against the numbers Bambu Studio stored in
// the same project when it sliced it (Metadata/slice_info.config): Ink length and weight, and time.
//
//   node tools/slice-match/compare.cjs <project.3mf> --slicer <bsg-slicer> --resources <dir> --engine <bsg-engine>
//        [--json] [--ink-tolerance 1] [--time-tolerance 3]
//
// Prints one row per plate. Exits 1 when the Ink use of a plate differs by more than the Ink
// tolerance (percent), or the print time by more than the time tolerance (percent) after the
// printer's start sequence is taken out, because a newer printer profile can change that part.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const app = path.join(__dirname, '..', '..', 'app');
const { projectToStl } = require(path.join(app, 'project-meshes.cjs'));
const { readProject } = require(path.join(app, 'project.cjs'));
const { sliceArgs, runSlicer, inkRenames } = require(path.join(app, 'slicer.cjs'));
const { mapInkNames } = require(path.join(app, 'project-presets.cjs'));
const { writePlate } = require(path.join(app, 'plate.cjs'));
const { runEngine } = require(path.join(app, 'engine.cjs'));

function options(argv) {
  const out = { file: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') out.json = true;
    else if (a.startsWith('--')) out[a.slice(2)] = argv[++i];
    else out.file = a;
  }
  return out;
}

const pct = (ours, theirs) => (theirs ? ((ours - theirs) / theirs) * 100 : 0);

async function compare({ file, slicer, resources, engine, inkTolerance = 1, timeTolerance = 3 }) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-slice-match-'));
  try {
    const project = readProject(file);
    const plates = projectToStl(file, path.join(work, 'objects'));
    const presets = plates.presets;
    if (!presets) throw new Error('This project names no Bambu Studio presets.');
    const inks = mapInkNames({ [presets.printer]: inkRenames(resources, 'BBL', presets.printer) }, presets.printer, presets.inks);
    const rows = [];
    for (const plate of plates) {
      const reference = project.plates.find((p) => p.index === plate.index);
      if (!plate.objects.length || !reference || reference.seconds == null) continue;
      // As Prepare sends them: each object's extra parts and the settings the project keeps on it.
      const items = plate.objects.map((o) => ({ path: o.path, name: o.name, inkSlot: o.inkSlot || 1, x: o.x ?? 128, y: o.y ?? 128,
        ...(o.parts ? { parts: o.parts.map((p) => ({ type: p.type, mesh: p.mesh, settings: p.settings })) } : {}),
        ...(o.objectSettings ? { objectSettings: o.objectSettings } : {}) }));
      const model = await writePlate(items, {
        checked: (p) => p, dir: path.join(work, `plate-${plate.index}`), format: 'full', plateName: plate.name,
        readMesh: (f) => runEngine(engine, ['info', f, '--mesh', '--bed', '256']),
      });
      const out = path.join(work, `plate-${plate.index}.gcode`);
      const settings = { ...plate.settings, name: plate.name };
      for (const key of Object.keys(settings)) if (settings[key] === '' || settings[key] == null || (Array.isArray(settings[key]) && !settings[key].length)) delete settings[key];
      delete settings.locked;
      const args = sliceArgs(resources, model, out, { vendor: 'BBL', printer: presets.printer, process: presets.process, inks }, {
        projectSettings: presets.changed, overrides: { curr_bed_type: presets.plate || 'Textured PEI Plate' },
        positionedPlate: true, plateSettings: settings, startupMode: 'normal', dataDir: path.join(work, 'data'),
      });
      const res = await runSlicer(slicer, args, { timeoutMs: 30 * 60 * 1000 });
      if (!res.ok) throw new Error(`Plate ${plate.index} did not slice: ${res.error}`);
      const metres = res.filament_mm / 1000;
      const theirMetres = reference.inks.reduce((a, i) => a + (i.metres || 0), 0);
      // The time of the start sequence is the printer profile's own; the rest is the model.
      const model_seconds = res.estimated_seconds - res.prepare_seconds;
      rows.push({
        plate: plate.index, name: plate.name || plate.objects[0].name, layers: res.layers,
        grams: +res.filament_g.toFixed(2), theirGrams: reference.grams,
        metres: +metres.toFixed(2), theirMetres: +theirMetres.toFixed(2),
        seconds: Math.round(res.estimated_seconds), theirSeconds: reference.seconds,
        startSeconds: Math.round(res.prepare_seconds), modelSeconds: Math.round(model_seconds),
        // Bambu Studio stores the weight to two decimals, so the comparison rounds the same way.
        inkDiff: +pct(+res.filament_g.toFixed(2), reference.grams).toFixed(2),
        timeDiff: +pct(res.estimated_seconds, reference.seconds).toFixed(2),
      });
    }
    // The start sequence differs by the same few seconds on every plate when the printer profile
    // changed between the Bambu Studio that sliced the project and the one here; take that out.
    const offset = rows.length ? rows.map((r) => r.seconds - r.theirSeconds).sort((a, b) => a - b)[Math.floor(rows.length / 2)] : 0;
    for (const r of rows) r.timeDiffWithoutStart = +pct(r.seconds - offset, r.theirSeconds).toFixed(2);
    const ok = rows.length > 0 && rows.every((r) => Math.abs(r.inkDiff) <= inkTolerance && Math.abs(r.timeDiffWithoutStart) <= timeTolerance);
    return { ok, printer: presets.printer, process: presets.process, inks, savedBy: presets.version, startOffsetSeconds: offset, rows };
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}

if (require.main === module) {
  const o = options(process.argv.slice(2));
  if (!o.file || !o.slicer || !o.resources || !o.engine) {
    console.error('Usage: compare.cjs <project.3mf> --slicer <bsg-slicer> --resources <dir> --engine <bsg-engine>');
    process.exit(2);
  }
  compare({ file: o.file, slicer: o.slicer, resources: o.resources, engine: o.engine,
    inkTolerance: Number(o['ink-tolerance'] || 1), timeTolerance: Number(o['time-tolerance'] || 3) }).then((r) => {
    if (o.json) console.log(JSON.stringify(r, null, 1));
    else {
      console.log(`${r.printer} | ${r.process} | ${r.inks.join(', ')} | project saved by ${r.savedBy}`);
      for (const x of r.rows) {
        console.log(`Plate ${x.plate} ${x.name}: ${x.layers} layers, Ink ${x.grams} g / ${x.metres} m (theirs ${x.theirGrams} g / ${x.theirMetres} m, ${x.inkDiff}%), ` +
          `time ${x.seconds} s (theirs ${x.theirSeconds} s, ${x.timeDiff}%, ${x.timeDiffWithoutStart}% without the start sequence)`);
      }
      console.log(`Start sequence differs by ${r.startOffsetSeconds} s on every plate. ${r.ok ? 'Match.' : 'No match.'}`);
    }
    process.exit(r.ok ? 0 : 1);
  }).catch((e) => { console.error(e.message); process.exit(2); });
}

module.exports = { compare };
