// A stand-in for bsg-slicer, the full slicing engine, for the tests and the picture
// runner on a machine where the real program is not built. It answers the same
// commands with the same JSON: version, profiles (from the preset files in a
// resources folder) and slice, which writes the sample G-code from make-gcode.cjs
// and reports progress the way the engine does. It never slices the model.
// BSG_STAND_IN_LOG names a file where each call's arguments are written, one JSON line each.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const all = (name) => args.flatMap((a, i) => (a === name ? [args[i + 1]] : []));
const say = (obj) => process.stdout.write(`${JSON.stringify(obj)}\n`);
if (process.env.BSG_STAND_IN_LOG) fs.appendFileSync(process.env.BSG_STAND_IN_LOG, `${JSON.stringify(args)}\n`);

function presets(resources, vendor) {
  const root = path.join(resources, 'profiles');
  const index = JSON.parse(fs.readFileSync(path.join(root, `${vendor}.json`), 'utf8'));
  const read = (sub) => JSON.parse(fs.readFileSync(path.join(root, vendor, sub), 'utf8'));
  const resolved = (list, name, seen = 0) => {
    const e = list.find((x) => x.name === name);
    if (!e || seen > 12) return {};
    const own = read(e.sub_path);
    return { ...(own.inherits ? resolved(list, own.inherits, seen + 1) : {}), ...own };
  };
  const real = (list) => list.map((e) => ({ name: e.name, own: read(e.sub_path) })).filter((e) => e.own.instantiation === 'true');
  return { index, resolved, real };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const cmd = args[0];
  if (cmd === 'version') { say({ ok: true, engine: 'stand-in', engine_version: '0.0.0', fork_commit: 'stand-in' }); return; }
  const resources = flag('--resources');
  const vendor = flag('--vendor') || 'BBL';
  if (cmd === 'profiles') {
    const { index, resolved, real } = presets(resources, vendor);
    const printers = real(index.machine_list).map(({ name }) => {
      const m = resolved(index.machine_list, name);
      return { name, model: m.printer_model || '', variant: m.printer_variant || '', nozzle: Number([].concat(m.nozzle_diameter)[0]) || 0.4,
        default_process: m.default_print_profile || '', default_filaments: [].concat(m.default_filament_profile || []) };
    });
    const out = { ok: true, vendor, printers };
    const printer = flag('--printer');
    if (printer) {
      const fits = (own) => [].concat(own.compatible_printers || []).includes(printer);
      const p = printers.find((x) => x.name === printer);
      if (!p) { say({ ok: false, error: `There is no printer preset called ${printer}.` }); return; }
      out.printer = printer;
      out.processes = real(index.process_list).filter((e) => fits(e.own)).map(({ name }) => ({ name, layer_height: Number(resolved(index.process_list, name).layer_height) }));
      out.filaments = real(index.filament_list).filter((e) => fits(e.own)).map(({ name }) => {
        const f = resolved(index.filament_list, name);
        return { name, type: [].concat(f.filament_type || [])[0] || '', vendor: [].concat(f.filament_vendor || [])[0] || '' };
      });
      out.default_process = p.default_process;
      out.default_filament = p.default_filaments[0] || '';
    }
    say(out);
    return;
  }
  if (cmd === 'flush') {
    // The colour formula alone stands in for the engine's purge tables.
    const sets = Object.fromEntries(all('--set').map((x) => [x.slice(0, x.indexOf('=')), x.slice(x.indexOf('=') + 1)]));
    const inks = all('--filament');
    const colours = (sets.filament_colour || '').split(/[;,]/).filter(Boolean);
    while (colours.length < inks.length) colours.push('#FFFFFF');
    const F = require('../ui/lib/flush.js');
    const hand = sets.flush_volumes_matrix ? sets.flush_volumes_matrix.split(',').map(Number) : null;
    const table = hand || F.guessTable(colours.slice(0, inks.length)).map((v, k) => (v ? v + 65 : 0));
    say({ ok: true, printer: flag('--printer'), filaments: inks, flush: { auto: !hand, tables: [table], multipliers: [Number(sets.flush_multiplier) || 1] } });
    return;
  }
  if (cmd === 'slice') {
    const outPath = flag('--out');
    const steps = [[8, 'Loading the model'], [35, 'Generating perimeters'], [62, 'Generating infill'], [78, 'Generating support material'], [94, 'Exporting G-code']];
    const pause = Number(process.env.BSG_STAND_IN_PAUSE || 250);
    for (const [percent, text] of steps) { process.stderr.write(`${JSON.stringify({ percent, text })}\n`); await sleep(pause); }
    require('./make-gcode.cjs').writeGcode(outPath, { layers: 60 });
    // BSG_STAND_IN_EXTRA adds fields to the answer, such as the checks a real slice reports.
    let extra = {};
    try { extra = JSON.parse(process.env.BSG_STAND_IN_EXTRA || '{}'); } catch { extra = {}; }
    const sets = Object.fromEntries(all('--set').map((x) => [x.slice(0, x.indexOf('=')), x.slice(x.indexOf('=') + 1)]));
    const colours = (sets.filament_colour || '').split(/[;,]/).filter(Boolean);
    const F = require('../ui/lib/flush.js');
    const flush = { auto: !sets.flush_volumes_matrix, tables: [sets.flush_volumes_matrix ? sets.flush_volumes_matrix.split(',').map(Number) : F.guessTable(colours)], changes: 0, flushed_g: 0, tower_g: 0 };
    say({ flush, ...extra, ok: true, gcode: outPath, mode: 'full', engine: 'stand-in', printer: flag('--printer'), process: flag('--process') || '',
      filaments: all('--filament'), settings: all('--set') });
    return;
  }
  say({ ok: false, error: `The stand-in does not know ${cmd}.` });
}

main().catch((err) => { say({ ok: false, error: err.message }); });
