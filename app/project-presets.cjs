'use strict';
// The presets and changed settings a Bambu Studio project was sliced with, read from its
// Metadata/project_settings.config, so Prepare slices it the way Bambu Studio does when it
// opens the same file: the named system presets as they ship now, plus only the settings the
// project changed from them (Bambu Studio's PresetBundle::load_config_file_config keeps the
// keys listed in different_settings_to_system and takes every other value from the system preset).
// SPDX-License-Identifier: AGPL-3.0-only

const MAX_KEYS = 200;
const MAX_VALUE = 20000;
// Kept by Bambu Studio for every preset whatever was changed, or owned by typed plate options here.
const IGNORED = new Set(['inherits', 'print_settings_id', 'filament_settings_id', 'printer_settings_id',
  'compatible_printers', 'compatible_printers_condition', 'compatible_prints', 'compatible_prints_condition',
  'first_layer_print_sequence', 'other_layers_print_sequence', 'other_layers_print_sequence_nums', 'express_print_mode',
  'version', 'name', 'from', 'setting_id', 'filament_ids', 'different_settings_to_system']);

// Bambu Studio writes each group of changed keys as one string, keys split by ';' and
// written C style (a key with a ';' or a space is quoted). Setting names never need quotes.
function splitKeys(text) {
  const out = [];
  for (const part of String(text || '').split(';')) {
    const key = part.trim().replace(/^"(.*)"$/, '$1');
    if (/^[a-z][a-z0-9_]{0,80}$/.test(key)) out.push(key);
  }
  return out;
}

const text = (v) => (Array.isArray(v) ? String(v[0] ?? '') : v === undefined || v === null ? '' : String(v));
const names = (v) => (Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : [v]).map((x) => String(x).trim());

// raw: the parsed project_settings.config. Returns null when it names no printer.
function projectPresets(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const printer = text(raw.printer_settings_id).trim();
  if (!printer) return null;
  const inks = names(raw.filament_settings_id).filter(Boolean).slice(0, 32);
  const groups = Array.isArray(raw.different_settings_to_system) ? raw.different_settings_to_system : [];
  const changed = {};
  const skipped = [];
  for (const key of groups.flatMap(splitKeys)) {
    if (IGNORED.has(key) || key in changed) continue;
    if (!(key in raw)) continue;
    const value = raw[key];
    const ok = typeof value === 'string' ? value.length <= MAX_VALUE
      : Array.isArray(value) && value.length <= 64 && value.every((x) => typeof x === 'string') && JSON.stringify(value).length <= MAX_VALUE;
    if (!ok || Object.keys(changed).length >= MAX_KEYS) { skipped.push(key); continue; }
    changed[key] = value;
  }
  // Bambu Studio keeps the nozzles' flow types with the project, though it never lists them as
  // changed. They decide which column of a per-variant setting a nozzle prints with.
  const flow = raw.nozzle_volume_type;
  if (Array.isArray(flow) && flow.length <= 8 && flow.every((x) => typeof x === 'string' && x.length <= 40)
    && flow.some((x) => x !== 'Standard')) changed.nozzle_volume_type = flow;
  return {
    printer, process: text(raw.print_settings_id).trim(), inks,
    plate: text(raw.curr_bed_type).trim(), version: text(raw.version).trim(),
    changed, skipped,
  };
}

// Bambu Studio renames Ink presets saved with an older printer name to the one that fits the
// printer (resources/profiles/BBL/filament/filament_name_map.json): the same lookup here.
function mapInkNames(map, printer, inks) {
  const forPrinter = map && typeof map === 'object' && map[printer] && typeof map[printer] === 'object' ? map[printer] : {};
  return (inks || []).map((name) => (typeof forPrinter[name] === 'string' ? forPrinter[name] : name));
}

// The settings a Bambu Studio project changed from its presets, as slicing engine arguments, each as
// JSON text so lists of Ink values keep their commas and G-code keeps its lines. They go before
// the changes made here, so a change made in Prepare wins, as it does in Bambu Studio.
const MAX_PROJECT_SETTINGS = 200;
function projectSettingArgs(settings) {
  const args = [];
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return args;
  for (const [key, value] of Object.entries(settings)) {
    if (args.length >= MAX_PROJECT_SETTINGS * 2) break;
    if (!/^[a-z][a-z0-9_]{0,80}$/.test(key)) continue;
    const ok = typeof value === 'string' || (Array.isArray(value) && value.length <= 64 && value.every((x) => typeof x === 'string'));
    if (!ok) continue;
    const json = JSON.stringify(value);
    if (json.length > 20000 || json.includes('\\u0000')) continue;
    args.push('--set-json', `${key}=${json}`);
  }
  return args;
}

module.exports = { projectPresets, mapInkNames, splitKeys, projectSettingArgs };
