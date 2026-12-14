// Reads the values inside the printer, process and Ink presets that ship with the
// full slicing engine, so Prepare can say what each setting is by default and
// show when it was changed. Presets inherit from others by name; this follows the
// chain the way the slicing library does, base first, each child on top.
// Only reads. The slicing engine itself still decides what it slices with.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const KINDS = { printer: 'machine_list', process: 'process_list', ink: 'filament_list' };
const MAX_DEPTH = 12;

// The settings Prepare reads, by preset kind. Anything else stays in the file.
const WANTED = {
  printer: ['printer_model', 'printable_area', 'printable_height', 'bed_exclude_area', 'extruder_printable_area',
    'extruder_printable_height', 'wrapping_exclude_area', 'nozzle_diameter', 'default_print_profile', 'default_filament_profile', 'curr_bed_type'],
  process: [
    'layer_height', 'initial_layer_print_height', 'line_width', 'seam_position', 'wall_loops', 'top_shell_layers', 'bottom_shell_layers',
    'sparse_infill_density', 'sparse_infill_pattern', 'outer_wall_speed', 'inner_wall_speed', 'sparse_infill_speed', 'initial_layer_speed',
    'travel_speed', 'enable_support', 'support_type', 'support_threshold_angle', 'brim_type', 'brim_width', 'skirt_loops', 'ironing_type',
    'print_sequence', 'spiral_mode', 'enable_prime_tower',
  ],
  ink: [
    'filament_type', 'filament_id', 'chamber_temperatures', 'filament_vendor', 'filament_density', 'filament_cost', 'filament_colour', 'nozzle_temperature', 'nozzle_temperature_initial_layer',
    'textured_plate_temp', 'textured_plate_temp_initial_layer', 'cool_plate_temp', 'cool_plate_temp_initial_layer', 'eng_plate_temp',
    'eng_plate_temp_initial_layer', 'hot_plate_temp', 'hot_plate_temp_initial_layer', 'supertack_plate_temp', 'supertack_plate_temp_initial_layer',
  ],
};

// The printer's own G-code fields, for the Machine G-code page. Asked for with set: 'gcode'.
const GCODE = ['machine_start_gcode', 'machine_end_gcode', 'before_layer_change_gcode', 'layer_change_gcode', 'change_filament_gcode',
  'machine_pause_gcode', 'time_lapse_gcode', 'template_custom_gcode'];

const plainName = (v) => typeof v === 'string' && v.length > 0 && v.length <= 200 && !/[\r\n\0]/.test(v);
const plainVendor = (v) => typeof v === 'string' && /^[A-Za-z0-9 _.-]{1,60}$/.test(v) && !v.includes('..');

// resourcesDir is the folder that holds profiles/, next to the slicing engine.
function createProfileBook(resourcesDir) {
  const root = path.resolve(resourcesDir, 'profiles');
  const indexes = new Map();
  const cache = new Map();

  function index(vendor) {
    if (indexes.has(vendor)) return indexes.get(vendor);
    const list = JSON.parse(fs.readFileSync(path.join(root, `${vendor}.json`), 'utf8'));
    const byKind = {};
    for (const [kind, key] of Object.entries(KINDS)) {
      const names = new Map();
      for (const e of Array.isArray(list[key]) ? list[key] : []) {
        if (e && plainName(e.name) && typeof e.sub_path === 'string') names.set(e.name, e.sub_path);
      }
      byKind[kind] = names;
    }
    indexes.set(vendor, byKind);
    return byKind;
  }

  function file(vendor, kind, name) {
    const sub = index(vendor)[kind].get(name);
    if (!sub) return null;
    const dir = path.join(root, vendor);
    const full = path.resolve(dir, sub);
    // A preset file always sits inside its vendor's folder.
    if (!full.startsWith(dir + path.sep)) return null;
    return full;
  }

  // Every setting of one preset, with everything it inherits.
  function resolve(vendor, kind, name, depth = 0) {
    const id = `${vendor}\n${kind}\n${name}`;
    if (cache.has(id)) return cache.get(id);
    if (depth > MAX_DEPTH) throw new Error(`The preset ${name} inherits too deeply.`);
    const f = file(vendor, kind, name);
    if (!f) throw new Error(`There is no ${kind === 'ink' ? 'Ink' : kind} preset called ${name}.`);
    const own = JSON.parse(fs.readFileSync(f, 'utf8'));
    const base = plainName(own.inherits) ? resolve(vendor, kind, own.inherits, depth + 1) : {};
    const all = { ...base, ...own };
    delete all.inherits;
    cache.set(id, all);
    return all;
  }

  function settings({ vendor = 'BBL', kind, name, set } = {}) {
    if (!KINDS[kind]) return { ok: false, error: 'Ask for a printer, process or Ink preset.' };
    if (!plainVendor(vendor) || !plainName(name)) return { ok: false, error: 'That preset name cannot be read.' };
    try {
      const all = resolve(vendor, kind, name);
      const out = {};
      const keys = set === 'gcode' && kind === 'printer' ? GCODE : WANTED[kind];
      for (const key of keys) if (all[key] !== undefined) out[key] = all[key];
      return { ok: true, vendor, kind, name, settings: out };
    } catch (err) {
      return { ok: false, error: err.code === 'ENOENT' ? 'The preset files for this printer maker are not installed.' : err.message };
    }
  }

  // The filament id (Bambu's own code for an Ink, such as GFG99) of each named Ink preset. The
  // Ink Dispenser reports the same code for each spool, so Sync can find the preset the way
  // Bambu Studio does. Names that cannot be read are left out.
  function inkIds({ vendor = 'BBL', names } = {}) {
    if (!plainVendor(vendor) || !Array.isArray(names)) return { ok: false, error: 'Ask for the Ink presets of one printer maker.' };
    const ids = {};
    for (const name of names.slice(0, 2000)) {
      if (!plainName(name)) continue;
      try {
        const v = resolve(vendor, 'ink', name).filament_id;
        const id = Array.isArray(v) ? v[0] : v;
        if (typeof id === 'string' && /^[A-Za-z0-9_-]{1,16}$/.test(id)) ids[name] = id;
      } catch { /* a preset whose file is missing has no id */ }
    }
    return { ok: true, vendor, ids };
  }

  return { settings, resolve, inkIds };
}

// The window asks through presets:settings; the book follows the slicing engine that was found.
function registerProfileIpc({ ipcMain, slicer }) {
  let book = null;
  ipcMain.handle('presets:settings', (_e, query) => {
    if (!slicer || !slicer.paths) return { ok: false, error: 'The full slicing engine is not installed.' };
    if (!book) book = createProfileBook(slicer.paths.resources);
    return book.settings(query && typeof query === 'object' ? query : {});
  });
  ipcMain.handle('presets:inkIds', (_e, query) => {
    if (!slicer || !slicer.paths) return { ok: false, error: 'The full slicing engine is not installed.' };
    if (!book) book = createProfileBook(slicer.paths.resources);
    return book.inkIds(query && typeof query === 'object' ? query : {});
  });
}

module.exports = { createProfileBook, registerProfileIpc, WANTED, GCODE };
