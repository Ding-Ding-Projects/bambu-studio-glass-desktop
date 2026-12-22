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
// The start sequence is each side's own: Bambu Studio's comes from the G-code the sliced project
// carries (total time less model time). A project without that G-code gets nothing taken out.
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
const { openZip } = require(path.join(app, 'cloud', 'unzip.cjs'));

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

// "1d 2h 3m 4s", as the G-code header writes a time.
const seconds = (text) => [...text.matchAll(/(\d+)([dhms])/g)].reduce((a, [, n, u]) => a + Number(n) * { d: 86400, h: 3600, m: 60, s: 1 }[u], 0);

// The start sequence Bambu Studio counted on one plate, from the header of the G-code it kept in
// the sliced project; null when the project has none.
function startSequences(file) {
  const zip = openZip(file);
  return {
    of(index) {
      const name = `Metadata/plate_${index}.gcode`;
      if (!zip.has(name)) return null;
      const times = /^; model printing time: ([^;\r\n]+); total estimated time: ([^\r\n]+)/m.exec(zip.readHead(name).toString('latin1'));
      return times ? seconds(times[2]) - seconds(times[1]) : null;
    },
    close: () => zip.close(),
  };
}

// The print time figures of one plate: each side's own start sequence, and the model time without it.
// With no start sequence to read on Bambu Studio's side, nothing is taken out.
function timeFigures({ seconds: ours, prepareSeconds, theirSeconds, theirStartSeconds }) {
  const start = Math.round(prepareSeconds);
  const offset = theirStartSeconds == null ? 0 : start - theirStartSeconds;
  return {
    startSeconds: start, theirStartSeconds, modelSeconds: Math.round(ours - prepareSeconds),
    modelDiff: theirStartSeconds == null ? null : +pct(ours - prepareSeconds, theirSeconds - theirStartSeconds).toFixed(2),
    timeDiff: +pct(ours, theirSeconds).toFixed(2),
    timeDiffWithoutStart: +pct(ours - offset, theirSeconds).toFixed(2),
  };
}

async function compare({ file, slicer, resources, engine, inkTolerance = 1, timeTolerance = 3 }) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-slice-match-'));
  let starts;
  try {
    starts = startSequences(file);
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
      rows.push({
        plate: plate.index, name: plate.name || plate.objects[0].name, layers: res.layers,
        grams: +res.filament_g.toFixed(2), theirGrams: reference.grams,
        metres: +metres.toFixed(2), theirMetres: +theirMetres.toFixed(2),
        seconds: Math.round(res.estimated_seconds), theirSeconds: reference.seconds,
        // The time of the start sequence is the printer profile's own; the rest is the model.
        ...timeFigures({ seconds: res.estimated_seconds, prepareSeconds: res.prepare_seconds, theirSeconds: reference.seconds,
          theirStartSeconds: starts.of(plate.index) }),
        // Bambu Studio stores the weight to two decimals, so the comparison rounds the same way.
        inkDiff: +pct(+res.filament_g.toFixed(2), reference.grams).toFixed(2),
      });
    }
    const ok = rows.length > 0 && rows.every((r) => Math.abs(r.inkDiff) <= inkTolerance && Math.abs(r.timeDiffWithoutStart) <= timeTolerance);
    return { ok, printer: presets.printer, process: presets.process, inks, savedBy: presets.version, rows };
  } finally {
    starts?.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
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
          `time ${x.seconds} s (theirs ${x.theirSeconds} s, ${x.timeDiff}%), ` + (x.theirStartSeconds == null
            ? 'start sequence unknown (the project holds no G-code), so none is taken out'
            : `start ${x.startSeconds} s (theirs ${x.theirStartSeconds} s), model ${x.modelDiff}%, ${x.timeDiffWithoutStart}% without the start sequence`));
      }
      console.log(r.ok ? 'Match.' : 'No match.');
    }
    process.exit(r.ok ? 0 : 1);
  }).catch((e) => { console.error(e.message); process.exit(2); });
}

module.exports = { compare, startSequences, timeFigures };
