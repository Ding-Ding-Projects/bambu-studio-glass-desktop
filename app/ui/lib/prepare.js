// Prepare's own arithmetic and wording: the process settings it shows, which of them
// were changed from the chosen presets, the plate types, the Ink slots, the object list
// and the slice result. Shared by the page and the tests. It never touches a file.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgPrepare = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // The plate types the slicing library knows, with the Ink setting that holds each one's bed heat.
  const PLATES = [
    { value: 'Textured PEI Plate', label: 'Textured PEI plate', temp: 'textured_plate_temp' },
    { value: 'Cool Plate', label: 'Cool plate', temp: 'cool_plate_temp' },
    { value: 'Engineering Plate', label: 'Engineering plate', temp: 'eng_plate_temp' },
    { value: 'High Temp Plate', label: 'High temp plate', temp: 'hot_plate_temp' },
    { value: 'Supertack Plate', label: 'Cool plate SuperTack', temp: 'supertack_plate_temp' },
  ];
  const plate = (value) => PLATES.find((p) => p.value === value) || PLATES[0];

  // Every process setting Prepare can change. key is the slicing library's own name.
  const choice = (...pairs) => pairs.map(([value, label]) => ({ value, label }));
  // Preparation is a separate slice option. Never pass it to the engine as a process override.
  const STARTUP = {
    key: 'startupMode', label: 'Print preparation', group: 'Speed', kind: 'choice',
    choices: choice(['normal', 'Normal'], ['express', 'Express'], ['super-express', 'Super Express']),
    help: 'Normal, Express or Super Express. Save as a process preset to keep this choice.',
  };
  const startupModes = (protocol, offered) => STARTUP.choices.map((c) => c.value)
    .filter((v) => v === 'normal' || (protocol === 1 && Array.isArray(offered) && offered.includes(v)));
  const startupMode = (value, allowed) => allowed.includes(value) ? value : 'normal';
  function startupHelp(mode, allowed) {
    if (mode === 'super-express') return 'Keeps heating and waits, homing, Ink loading and required routines. Skips the separate prime line, optional levelling and flow calibration.';
    if (mode === 'express') return 'Uses the express start sequence and keeps the prime line. Skips optional levelling and flow calibration.';
    if (allowed.length === 1) return 'Use Normal. This engine or printer preset does not offer faster preparation.';
    return 'Uses the standard start sequence. Choose Normal when the printer needs calibration.';
  }

  const SETTINGS = [
    { key: 'layer_height', label: 'Layer height', group: 'Quality', kind: 'number', unit: 'mm', min: 0.04, max: 0.6, step: 0.02 },
    { key: 'initial_layer_print_height', label: 'First layer height', group: 'Quality', kind: 'number', unit: 'mm', min: 0.04, max: 1, step: 0.02 },
    { key: 'line_width', label: 'Line width', group: 'Quality', kind: 'number', unit: 'mm', min: 0.1, max: 2, step: 0.01 },
    { key: 'seam_position', label: 'Seam position', group: 'Quality', kind: 'choice',
      choices: choice(['nearest', 'Nearest'], ['aligned', 'Aligned'], ['back', 'Back'], ['random', 'Random']) },
    { key: 'ironing_type', label: 'Ironing', group: 'Quality', kind: 'choice',
      choices: choice(['no ironing', 'No ironing'], ['top', 'Top surfaces'], ['topmost', 'Topmost surface'], ['solid', 'All solid layers']) },
    { key: 'wall_loops', label: 'Wall loops', group: 'Strength', kind: 'int', min: 0, max: 20, step: 1 },
    { key: 'top_shell_layers', label: 'Top shell layers', group: 'Strength', kind: 'int', min: 0, max: 50, step: 1 },
    { key: 'bottom_shell_layers', label: 'Bottom shell layers', group: 'Strength', kind: 'int', min: 0, max: 50, step: 1 },
    { key: 'sparse_infill_density', label: 'Sparse infill density', group: 'Strength', kind: 'percent', unit: '%', min: 0, max: 100, step: 1 },
    { key: 'sparse_infill_pattern', label: 'Sparse infill pattern', group: 'Strength', kind: 'choice',
      choices: choice(['grid', 'Grid'], ['gyroid', 'Gyroid'], ['cubic', 'Cubic'], ['zig-zag', 'Rectilinear'], ['crosshatch', 'Cross hatch'],
        ['honeycomb', 'Honeycomb'], ['adaptivecubic', 'Adaptive cubic'], ['triangles', 'Triangles'], ['tri-hexagon', 'Tri-hexagon'],
        ['lightning', 'Lightning'], ['line', 'Line'], ['concentric', 'Concentric'], ['3dhoneycomb', '3D honeycomb']) },
    { key: 'outer_wall_speed', label: 'Outer wall speed', group: 'Speed', kind: 'number', unit: 'mm/s', min: 1, max: 1000, step: 5 },
    { key: 'inner_wall_speed', label: 'Inner wall speed', group: 'Speed', kind: 'number', unit: 'mm/s', min: 1, max: 1000, step: 5 },
    { key: 'sparse_infill_speed', label: 'Sparse infill speed', group: 'Speed', kind: 'number', unit: 'mm/s', min: 1, max: 1000, step: 5 },
    { key: 'initial_layer_speed', label: 'First layer speed', group: 'Speed', kind: 'number', unit: 'mm/s', min: 1, max: 500, step: 5 },
    { key: 'travel_speed', label: 'Travel speed', group: 'Speed', kind: 'number', unit: 'mm/s', min: 1, max: 1000, step: 10 },
    { key: 'enable_support', label: 'Supports', group: 'Support', kind: 'switch' },
    { key: 'support_type', label: 'Support type', group: 'Support', kind: 'choice',
      choices: choice(['normal(auto)', 'Normal (auto)'], ['tree(auto)', 'Tree (auto)'], ['normal(manual)', 'Normal (manual)'], ['tree(manual)', 'Tree (manual)']) },
    { key: 'support_threshold_angle', label: 'Support angle', group: 'Support', kind: 'int', unit: '°', min: 0, max: 90, step: 1 },
    { key: 'brim_type', label: 'Brim', group: 'Adhesion', kind: 'choice',
      choices: choice(['auto_brim', 'Auto'], ['outer_only', 'Outer brim only'], ['inner_only', 'Inner brim only'], ['outer_and_inner', 'Outer and inner'],
        ['brim_ears', 'Painted'], ['no_brim', 'No brim']) },
    { key: 'brim_width', label: 'Brim width', group: 'Adhesion', kind: 'number', unit: 'mm', min: 0, max: 50, step: 0.5 },
    { key: 'skirt_loops', label: 'Skirt loops', group: 'Adhesion', kind: 'int', min: 0, max: 20, step: 1 },
    { key: 'print_sequence', label: 'Print sequence', group: 'Others', kind: 'choice', choices: choice(['by layer', 'By layer'], ['by object', 'By object']) },
    { key: 'spiral_mode', label: 'Spiral vase', group: 'Others', kind: 'switch' },
    { key: 'enable_prime_tower', label: 'Prime tower', group: 'Others', kind: 'switch' },
  ];
  const setting = (key) => SETTINGS.find((s) => s.key === key) || null;

  // One line under each setting on the Process settings page, saying what it does.
  const HELP = {
    layer_height: 'Lower gives smoother walls and a longer print.',
    initial_layer_print_height: 'A thicker first layer grips the plate better.',
    line_width: 'Width of a line when no other width applies.',
    seam_position: 'Where each layer starts and ends on the outer wall.',
    ironing_type: 'Runs the hot nozzle over top surfaces again to smooth them.',
    wall_loops: 'How many lines make each wall. More is stronger and heavier.',
    top_shell_layers: 'Solid layers that close the top of the print.',
    bottom_shell_layers: 'Solid layers at the bottom of the print.',
    sparse_infill_density: 'How full the inside is. More is stronger, slower and uses more Ink.',
    sparse_infill_pattern: 'The shape the inside is printed in.',
    outer_wall_speed: 'Slower outer walls look cleaner.',
    inner_wall_speed: 'Speed of the walls you do not see.',
    sparse_infill_speed: 'Speed of the inside fill.',
    initial_layer_speed: 'A slow first layer sticks better.',
    travel_speed: 'How fast the nozzle moves when it is not printing.',
    enable_support: 'Prints supports under overhangs so they do not droop.',
    support_type: 'Normal supports are blocks; tree supports branch and come off more easily.',
    support_threshold_angle: 'Overhangs steeper than this get support.',
    brim_type: 'Extra lines around the base that help it stay on the plate.',
    brim_width: 'How far the brim reaches out from the part.',
    skirt_loops: 'Lines drawn around the parts first, to start the flow of Ink.',
    print_sequence: 'Print all parts layer by layer, or one whole part after another.',
    spiral_mode: 'Prints one continuous wall with no top, for vases.',
    enable_prime_tower: 'A small tower that cleans the nozzle when the Ink changes.',
  };

  // The settings the Process card shows itself; the rest sit behind All process settings.
  const ON_CARD = ['layer_height', 'initial_layer_print_height', 'sparse_infill_density', 'wall_loops', 'enable_support'];

  // Presets keep one value per nozzle kind; the first is the one for a standard nozzle.
  const first = (v) => (Array.isArray(v) ? v[0] : v);

  const trimNum = (n) => String(Number(Number(n).toFixed(4)));

  // One value in the form the slicing library writes it, so two forms of the same value compare equal.
  function normal(def, v) {
    v = first(v);
    if (v === undefined || v === null || v === '') return '';
    if (!def) return String(v);
    if (def.kind === 'switch') return v === true || v === '1' || v === 1 || v === 'true' ? '1' : '0';
    if (def.kind === 'percent') { const n = parseFloat(String(v)); return Number.isFinite(n) ? `${trimNum(n)}%` : ''; }
    if (def.kind === 'number' || def.kind === 'int') { const n = parseFloat(String(v)); return Number.isFinite(n) ? trimNum(n) : ''; }
    return String(v);
  }

  // How one value reads to a person: 15%, 2, On, Tree (auto), 0.2 mm.
  function display(def, v) {
    const n = normal(def, v);
    if (n === '') return 'Not set';
    if (!def) return n;
    if (def.kind === 'switch') return n === '1' ? 'On' : 'Off';
    if (def.kind === 'choice') { const c = def.choices.find((x) => x.value === n); return c ? c.label : n; }
    if (def.kind === 'percent') return n;
    return def.unit ? `${n} ${def.unit}`.replace(' °', '°') : n;
  }

  // Where a value comes from, in words, under each setting.
  function provenance(def, value, preset, source = 'the process preset') {
    const p = normal(def, preset);
    const v = normal(def, value);
    if (p === '') return { changed: false, text: 'Set here' };
    if (v === p || v === '') return { changed: false, text: `Default from ${source}` };
    return { changed: true, text: `Changed. Preset value ${display(def, preset)}` };
  }

  // Only the settings that differ from the preset go to the slicing engine.
  function overrides(values, preset) {
    const out = {};
    for (const [key, value] of Object.entries(values || {})) {
      const def = setting(key);
      if (!def) continue;
      const v = normal(def, value);
      if (v !== '' && v !== normal(def, preset && preset[key])) out[key] = v;
    }
    return out;
  }

  // A clamp for numbers typed into a field.
  function clampValue(def, v) {
    if (!def || (def.kind !== 'number' && def.kind !== 'int' && def.kind !== 'percent')) return v;
    let n = parseFloat(String(v));
    if (!Number.isFinite(n)) return null;
    n = Math.min(def.max, Math.max(def.min, n));
    if (def.kind === 'int') n = Math.round(n);
    return def.kind === 'percent' ? `${trimNum(n)}%` : trimNum(n);
  }

  // The bed of a printer preset, from its printable area corners ("256x256").
  function bedSize(area) {
    const pts = (Array.isArray(area) ? area : []).map((p) => String(p).split('x').map(Number)).filter((p) => p.length === 2 && p.every(Number.isFinite));
    if (!pts.length) return null;
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    return { x: Math.max(...xs) - Math.min(...xs), y: Math.max(...ys) - Math.min(...ys) };
  }

  // Machine profiles use four corner strings per rectangle and one comma-separated polygon per tool.
  function rectangles(points) {
    const out = [];
    if (!Array.isArray(points)) return out;
    for (let i = 0; i + 4 <= points.length; i += 4) {
      const corners = points.slice(i, i + 4).map((p) => String(p).split('x').map(Number));
      if (corners.some((p) => p.length !== 2 || !p.every(Number.isFinite))) continue;
      const x = Math.min(...corners.map((p) => p[0]));
      const y = Math.min(...corners.map((p) => p[1]));
      const width = Math.max(...corners.map((p) => p[0])) - x;
      const height = Math.max(...corners.map((p) => p[1])) - y;
      if (width && height) out.push({ x, y, width, height });
    }
    return out;
  }

  function bedData(settings) {
    const bed = bedSize(settings.printable_area);
    if (!bed || !bed.x || !bed.y) return null;
    const tools = Array.isArray(settings.extruder_printable_area) ? settings.extruder_printable_area : [];
    const toolAreas = tools.map((area, i) => {
      const rect = rectangles(String(area).split(','))[0];
      const z = Number(settings.extruder_printable_height?.[i]);
      if (rect && Number.isFinite(z) && z > 0) rect.maxHeight = z;
      return rect || null;
    });
    return {
      model: String(settings.printer_model || '').replace(/^Bambu Lab /, ''),
      width: String(bed.x), depth: String(bed.y), maxHeight: String(settings.printable_height || ''),
      exclusions: JSON.stringify(rectangles(settings.bed_exclude_area)),
      toolAreas: JSON.stringify(toolAreas),
      wrappingAreas: JSON.stringify(rectangles(settings.wrapping_exclude_area)),
    };
  }

  // The line over the plate: TEXTURED PEI PLATE, 256 X 256 MM (upper case comes from the style).
  function plateLabel(plateValue, bed) {
    const name = plate(plateValue).label;
    if (!bed) return name;
    return `${name}, ${trimNum(bed.x)} x ${trimNum(bed.y)} mm`;
  }

  // Printer presets grouped by model, the default one first in its model.
  // "Bambu Lab X1 Carbon 0.4 nozzle" reads as "X1 Carbon, 0.4 mm nozzle" in a narrow panel.
  function printerLabel(name) {
    const m = /^(?:Bambu Lab\s+)?(.*?)\s+(\d+(?:\.\d+)?)\s+nozzle$/i.exec(String(name || '').trim());
    return m ? `${m[1]}, ${m[2]} mm nozzle` : String(name || '');
  }
  function printerOptions(printers) {
    return (printers || []).map((p) => ({ value: p.name, label: printerLabel(p.name), model: p.model || '' }))
      .sort((a, b) => a.model.localeCompare(b.model) || a.label.localeCompare(b.label));
  }

  // A printer preset split into its model and nozzle, so each can be picked on its own.
  function splitPreset(name) {
    const m = /^(?:Bambu Lab\s+)?(.*?)\s+(\d+(?:\.\d+)?)\s+nozzle$/i.exec(String(name || '').trim());
    return m ? { model: m[1], nozzle: Number(m[2]) } : { model: String(name || ''), nozzle: 0 };
  }
  // Models in the order the preset list shows them, each with its nozzles, smallest first.
  function machineGroups(printers) {
    const groups = new Map();
    for (const o of printerOptions(printers)) {
      const { model, nozzle } = splitPreset(o.value);
      if (!groups.has(model)) groups.set(model, { model, nozzles: [] });
      groups.get(model).nozzles.push({ nozzle, preset: o.value });
    }
    for (const g of groups.values()) g.nozzles.sort((a, b) => a.nozzle - b.nozzle);
    return [...groups.values()];
  }
  // The preset for a model and nozzle. A nozzle the model lacks falls back to 0.4 mm, then the first.
  function presetFor(groups, model, nozzle) {
    const g = (groups || []).find((x) => x.model === model);
    if (!g || !g.nozzles.length) return '';
    const hit = g.nozzles.find((n) => n.nozzle === Number(nozzle)) || g.nozzles.find((n) => n.nozzle === 0.4) || g.nozzles[0];
    return hit.preset;
  }
  // The preset for a connected printer: its model from the serial or status, its reported
  // nozzle, or the current nozzle when the printer has not said yet.
  function presetForPrinter(groups, printer, current, Models) {
    if (!Models || !printer) return '';
    const model = Models.forPrinter(printer);
    if (model === 'Other model') return '';
    const g = (groups || []).find((x) => Models.known(x.model) === model);
    if (!g) return '';
    const reported = Number(printer.status && printer.status.nozzleDiameter);
    const nozzle = reported > 0 ? reported : splitPreset(current).nozzle;
    return presetFor(groups, g.model, nozzle);
  }

  // The Ink preset for one Ink Dispenser tray, tried in this order:
  //   1. the filament id the tray reports (Bambu's code, such as GFG99), as Bambu Studio matches;
  //   2. the brand line it reports ("PETG Basic" becomes "Bambu PETG Basic");
  //   3. a Generic preset of its type, then any preset of that type.
  // names: preset names, or { name, type } as the engine lists them; with a type, a preset of
  // another type is never picked from a loose name match. ids: { [name]: filament id }.
  // Presets made for another printer are skipped when one for this printer exists.
  function inkPresetFor(tray, names, printer, ids) {
    if (!tray || tray.empty) return '';
    const lower = (s) => String(s || '').trim().toLowerCase();
    const entries = (names || []).map((n) => (n && typeof n === 'object' ? { name: String(n.name || ''), type: lower(n.type) } : { name: String(n), type: '' }));
    const model = splitPreset(printer).model;
    const fits = entries.filter((e) => !model || !/@/.test(e.name) || lower(e.name).includes(lower(model)));
    const pool = fits.length ? fits : entries;
    const base = (e) => lower(e.name.split('@')[0]);
    const brand = lower(tray.name);
    const type = lower(tray.type);
    const sameType = (e) => !type || !e.type || e.type === type;
    const idx = String(tray.idx || '');
    const tests = [
      (e) => idx && ids && ids[e.name] === idx,
      (e) => brand && (base(e) === brand || base(e) === 'bambu ' + brand),
      (e) => brand && sameType(e) && base(e).includes(brand),
      (e) => type && base(e) === 'generic ' + type,
      (e) => type && e.type === type,
      (e) => type && sameType(e) && new RegExp(`(^|\\s)${type.replace(/[^a-z0-9]/g, '\\$&')}(\\s|$)`).test(base(e)),
    ];
    for (const test of tests) { const hit = pool.find(test); if (hit) return hit.name; }
    return '';
  }
  // Ink slots from what the printer reports: each loaded Dispenser tray in order, or the
  // outside spool when no Dispenser tray is loaded. null when nothing usable is reported.
  // Each slot keeps the tray it came from (its label, such as A3), because an empty tray is
  // skipped and Ink numbers then differ from tray numbers.
  function syncFromTrays(trays, names, printer, ids) {
    const all = (Array.isArray(trays) ? trays : []).filter((t) => !t.empty);
    const ams = all.filter((t) => t.index !== 254);
    const use = ams.length ? ams : all;
    const slots = use.map((t) => ({ preset: inkPresetFor(t, names, printer, ids), colour: t.colour || '', tray: t, label: trayLabel(t) }));
    return slots.length && slots.some((s) => s.preset) ? slots : null;
  }
  const trayLabel = (t) => (!t ? '' : t.index === 254 ? 'Ext' : String(t.label || '').slice(0, 6));
  // What a sync remembers, so the same report never undoes an Ink someone picked by hand later.
  function syncKey(printerId, printer, slots) {
    return `${printerId}|${printer}|${JSON.stringify((slots || []).map((s) => [s.preset, s.colour, s.label || '']))}`;
  }
  // The Ink presets a slice sends, one for each slot in order. A slot with no preset takes the first
  // slot's, so the slots after it keep their numbers (each object names its Ink by number).
  function sliceInks(slots) {
    const list = Array.isArray(slots) ? slots : [];
    const fallback = list.find(Boolean) || '';
    return fallback ? list.map((s) => s || fallback) : [];
  }
  // Removing Ink slot k (numbered from 1) as Bambu Studio deletes a filament. The Inks after it move
  // up one number. With into (another slot's number, as before the removal) it is Bambu Studio's
  // "Merge with": objects and colour painting on Ink k move to that Ink. Without it, objects on Ink k
  // print with the first Ink left and colour painting in Ink k is rubbed out, so those faces print
  // with their object's Ink. Each plate's Ink order drops Ink k, and its nozzle choice for Ink k goes.
  function inkRemoval(k, into = 0) {
    const n = Math.floor(Number(k));
    if (!(n >= 1)) return null;
    const shift = (v) => (v > n ? v - 1 : v);
    const to = Math.floor(Number(into));
    const target = to >= 1 && to !== n ? shift(to) : 0;
    return {
      slot: n, into: target,
      object: (v) => { const s = Math.max(1, Math.floor(Number(v) || 1)); return s === n ? (target || 1) : shift(s); },
      paint: (v) => (!v ? 0 : v === n ? target : shift(v)),
      order: (list) => (Array.isArray(list) ? list : []).filter((v) => Number(v) !== n).map((v) => shift(Number(v))),
      rows: (list) => (Array.isArray(list) ? list : []).map(([a, b, ...slots]) => [a, b, ...slots.filter((v) => Number(v) !== n).map((v) => shift(Number(v)))]),
      groups: (list) => (Array.isArray(list) ? list : []).filter((_, i) => i !== n - 1),
    };
  }
  // Bambu Studio's warning when a used Ink is removed: the first three object names and how many more.
  function inkUsersLine(names) {
    const list = [...new Set((names || []).filter(Boolean))];
    if (!list.length) return '';
    const shown = list.slice(0, 3).join(', ');
    return list.length > 3 ? `${shown}, and ${list.length - 3} more` : shown;
  }
  // How many objects print with each Ink slot: { [slot]: count }. An object with no slot prints with Ink 1.
  function inkUse(objects) {
    const use = {};
    for (const o of objects || []) { const n = Math.max(1, Math.floor(Number(o.inkSlot) || 1)); use[n] = (use[n] || 0) + 1; }
    return use;
  }
  // The heat this plate's slice asks for, worked out as the slicing library does: the chamber takes
  // the highest chamber temperature of the Inks the objects use, and the bed takes the first-layer
  // bed temperature of the Ink that prints first. sets: each slot's Ink preset settings; bedKey:
  // the plate type's setting, such as textured_plate_temp; temps: changed values per slot;
  // heater: false for a printer with no chamber heater, where no chamber heat is named.
  function plateHeat({ slots, sets, use, bedKey, temps, heater = true } = {}) {
    const names = Array.isArray(slots) ? slots : [];
    const used = Object.keys(use || {}).map(Number).filter((n) => n >= 1 && use[n] > 0).sort((a, b) => a - b);
    const rows = used.map((n) => {
      const set = (sets || [])[n - 1] || {};
      const t = (temps || [])[n - 1] || {};
      const bed = Number(t.bed || first(set[`${bedKey}_initial_layer`]) || first(set[bedKey]));
      const chamber = heater ? Number(first(set.chamber_temperatures)) : NaN;
      return { slot: n, name: shortInk(names[n - 1]), type: String(first(set.filament_type) || ''), objects: use[n], missing: n > names.length,
        bed: Number.isFinite(bed) && bed > 0 ? bed : null, chamber: Number.isFinite(chamber) ? chamber : null };
    });
    const beds = rows.map((r) => r.bed).filter((v) => v !== null);
    const chambers = rows.map((r) => r.chamber).filter((v) => v !== null);
    const types = [...new Set(rows.map((r) => r.type).filter(Boolean))];
    return { rows, bed: beds.length ? { min: Math.min(...beds), max: Math.max(...beds) } : null,
      chamber: chambers.length ? Math.max(...chambers) : null, types, missing: rows.filter((r) => r.missing).map((r) => r.slot) };
  }
  // Printers whose start G-code heats the chamber from the Inks' chamber temperatures.
  const chamberHeater = (printer) => /\b(?:H2[A-Z]*|X1E)\b/i.test(splitPreset(printer).model || String(printer || ''));
  // One plain sentence for the Ink card: which Inks this plate prints with and the heat that asks for.
  function heatLine(heat) {
    if (!heat || !heat.rows.length) return 'No object is on this plate yet.';
    const inks = heat.rows.map((r) => `Ink ${r.slot}${r.name ? ` ${r.name.replace(/^(?:Bambu|Generic)\s+/i, '')}` : ''}`).join(', ');
    const bed = !heat.bed ? '' : heat.bed.min === heat.bed.max ? `bed ${heat.bed.min} °C` : `bed ${heat.bed.min} to ${heat.bed.max} °C, from whichever Ink prints first`;
    const chamber = heat.chamber === null ? '' : heat.chamber >= 40 ? `chamber heated to ${heat.chamber} °C` : 'chamber not heated';
    return `Prints with ${inks}${bed || chamber ? `: ${[bed, chamber].filter(Boolean).join(', ')}` : ''}.`;
  }

  // Where each Ink came from, in plain words, so no Ink shows up without a reason. origin is one of
  // tray (synced from the Ink Dispenser), project (named by the opened project file), preset (the
  // printer preset's own Ink), saved (kept from the last time Prepare was used) or you (picked here).
  function inkOrigin(origin, tray) {
    switch (origin) {
      case 'tray': return tray ? `From the Ink Dispenser, tray ${tray}` : 'From the Ink Dispenser';
      case 'project': return 'From the project file';
      case 'preset': return 'The printer preset\'s own Ink';
      case 'saved': return 'Kept from last time';
      case 'you': return 'Picked by you';
      default: return tray ? `From the Ink Dispenser, tray ${tray}` : 'Picked by you';
    }
  }
  // The type tag for an Ink: PLA, PETG, PC, TPU and the rest, from the preset's filament_type or its name.
  function inkType(set, name) {
    const t = String(first((set || {}).filament_type) || '').trim();
    if (t) return t.toUpperCase();
    const m = String(name || '').match(/\b(PLA|PETG|PCTG|PC|ABS|ASA|TPU|PA|PET|PVA|HIPS|PPS|PPA)\b/i);
    return m ? m[1].toUpperCase() : '';
  }
  // A short class name for the type tag's colour.
  const typeKind = (type) => { const t = String(type || '').toUpperCase(); return t.startsWith('PLA') ? 'pla' : /^PETG|^PCTG|^PET\b/.test(t) ? 'petg' : t.startsWith('PC') ? 'pc' : t.startsWith('TPU') ? 'tpu' : ''; };
  // What this plate heats, one tile each, and the Ink that asks for it. heat: plateHeat's answer;
  // nozzles: each slot's nozzle temperature. A tile with no Ink asking says so plainly.
  function heatTiles(heat, nozzles = [], heater = true) {
    const rows = (heat && heat.rows) || [];
    const name = (r) => `Ink ${r.slot}${r.name ? ` ${r.name.replace(/^(?:Bambu|Generic)\s+/i, '')}` : ''}`;
    const tiles = [];
    const nz = rows.map((r) => ({ r, t: Number(nozzles[r.slot - 1]) })).filter((x) => Number.isFinite(x.t) && x.t > 0);
    if (nz.length) {
      const top = nz.reduce((a, b) => (b.t > a.t ? b : a));
      tiles.push({ key: 'nozzle', label: 'Nozzle', value: `${top.t} °C`, hot: true, why: nz.length > 1 ? `Up to ${top.t} °C, for ${name(top.r)}` : `For ${name(top.r)}` });
    }
    if (heat && heat.bed) {
      const lead = rows.find((r) => r.bed !== null);
      tiles.push({ key: 'bed', label: 'Bed', value: heat.bed.min === heat.bed.max ? `${heat.bed.min} °C` : `${heat.bed.min} to ${heat.bed.max} °C`, hot: true,
        why: lead ? `Asked for by ${name(lead)}, which prints first` : 'From the plate type' });
    }
    if (!heater) tiles.push({ key: 'chamber', label: 'Chamber', value: 'Not heated', hot: false, why: 'This printer has no chamber heater' });
    else if (heat && heat.chamber !== null && heat.chamber >= 40) {
      const by = rows.filter((r) => r.chamber === heat.chamber);
      tiles.push({ key: 'chamber', label: 'Chamber', value: `${heat.chamber} °C`, hot: true, why: `Asked for by ${by.map(name).join(' and ')}` });
    } else tiles.push({ key: 'chamber', label: 'Chamber', value: 'Not heated', hot: false, why: rows.length ? 'No Ink on this plate asks for chamber heat' : 'No object is on this plate yet' });
    return tiles;
  }

  // The Ink map's report: what needs fixing before this plate can print, and what was checked.
  // inks: [{ slot, name, type, tray }]; trays: the Ink Dispenser's report, [{ label, empty, type }],
  // or null when no printer has reported; objects: [{ name, inks: [slot, ...] }] on this plate.
  // Each fix names the Ink, says plainly what is wrong, and lists the buttons that put it right.
  function inkMapReport({ inks = [], trays = null, objects = [], nozzles = null } = {}) {
    const base = (t) => (String(t || '').toUpperCase().match(/^[A-Z]+/) || [''])[0];
    const users = (slot) => objects.filter((o) => (o.inks || []).includes(slot)).map((o) => o.name);
    const loaded = Array.isArray(trays) ? trays.filter((t) => !t.empty) : [];
    const fixes = [];
    let typeBad = false;
    let unloaded = 0;
    for (const k of inks) {
      const who = users(k.slot);
      const line = inkUsersLine(who);
      const helper = inks.find((o) => o.slot !== k.slot && o.tray && loaded.some((t) => t.label === o.tray));
      if (Array.isArray(trays) && k.tray) {
        const t = trays.find((x) => x.label === k.tray);
        if (!t || t.empty) {
          unloaded++;
          fixes.push({ slot: k.slot, tone: 'warn', text: `Ink ${k.slot} was synced from tray ${k.tray}, which is empty now.`, why: 'Synced from the Ink Dispenser', actions: ['sync', 'remove'] });
        } else if (base(t.type) && base(k.type) && base(t.type) !== base(k.type)) {
          typeBad = true;
          fixes.push({ slot: k.slot, tone: 'warn', text: `Ink ${k.slot} is ${k.type}, but tray ${k.tray} now holds ${t.type}.`, why: 'Synced from the Ink Dispenser', actions: ['sync'] });
        }
      } else if (Array.isArray(trays) && who.length && !loaded.some((t) => base(t.type) && base(t.type) === base(k.type))) {
        unloaded++;
        fixes.push({ slot: k.slot, tone: 'warn', text: `No tray holds ${k.type || 'this Ink'}, so ${line} cannot print with Ink ${k.slot} yet.`,
          why: 'Not in any tray', actions: [...(helper ? ['use'] : []), 'sync', ...(inks.length > 1 ? ['remove'] : [])], into: helper ? helper.slot : 0 });
      }
      if (!who.length && inks.length > 1 && objects.length) {
        fixes.push({ slot: k.slot, tone: 'info', text: `No object on this plate prints with Ink ${k.slot}, ${k.name}.`, why: 'Not used here', actions: ['remove'] });
      }
    }
    const spare = inks.filter((k) => !users(k.slot).length).map((k) => k.slot);
    const usedAll = !spare.length;
    const checks = [
      objects.length ? { label: 'Every object has an Ink', detail: objects.length === 1 ? 'One object' : `${objects.length} objects`, ok: true }
        : { label: 'Every object has an Ink', detail: 'No object is on this plate yet', ok: null },
      Array.isArray(trays) ? { label: 'Types match the trays', detail: typeBad ? 'A tray holds another type' : `${loaded.length} of ${trays.length} trays loaded`, ok: !typeBad }
        : { label: 'Ink Dispenser read', detail: 'Sync to check the trays', ok: false },
      Array.isArray(trays) ? { label: 'Every Ink is in a tray', detail: unloaded ? `${unloaded} not in a tray` : 'All loaded', ok: !unloaded } : null,
      { label: 'Every Ink is used', detail: usedAll ? 'No spare Inks' : spare.length === 1 ? `Ink ${spare[0]} is not used here` : `Inks ${spare.slice(0, -1).join(', ')} and ${spare[spare.length - 1]} are not used here`, ok: objects.length ? usedAll : null },
    ].filter(Boolean);
    // Nozzles, when the printer preset says its size: against the connected printer's hotends.
    if (nozzles && nozzles.sides && nozzles.sides.length) {
      const bad = nozzles.sides.filter((x) => x.ok === false);
      const known = nozzles.sides.some((x) => x.ok !== null);
      const sizes = [...new Set(nozzles.sides.map((x) => `${x.want} mm`))].join(' and ');
      checks.push({ label: 'Nozzles match the printer', ok: known ? !bad.length : null,
        detail: !known ? `Slicing for ${sizes}. Connect a printer to compare` : bad.length ? bad.map((x) => `${x.side === 'Nozzle' ? 'The nozzle' : x.side} wants ${x.want} mm, the printer has ${x.have || 'nothing'}`).join('. ') : `${sizes}, as the printer has on` });
      if (nozzles.disagree) fixes.push({ slot: 0, tone: 'warn', actions: ['nozzle'],
        text: `The project slices for ${nozzles.disagree.want} mm, but the printer has ${nozzles.disagree.have} mm on`,
        why: 'Follow the printer, or keep the size and swap the hotend before you print' });
    }
    return { fixes, checks };
  }

  // Sync side by side: each Ink the project asks for against what the Ink Dispenser has in the
  // same place. now: the project's Inks [{ slot, name, colour, type }]; loaded: syncFromTrays'
  // answer. Each row says plainly whether the two are the same, differ in colour or type, or one
  // side is missing, so nothing changes before the person has seen it.
  function syncCompare(now, loaded, types = []) {
    const a = Array.isArray(now) ? now : [];
    const b = Array.isArray(loaded) ? loaded : [];
    const base = (t) => (String(t || '').toUpperCase().match(/^[A-Z]+/) || [''])[0];
    const hex = (c) => String(c || '').replace(/^#/, '').slice(0, 6).toLowerCase();
    const rows = [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const p = a[i] || null;
      const l = b[i] || null;
      const lType = l ? String((l.tray && l.tray.type) || types[i] || '').toUpperCase() : '';
      let state;
      if (!l) state = 'gone';
      else if (!p) state = 'new';
      else if (base(p.type) && base(lType) && base(p.type) !== base(lType)) state = 'type';
      else if (hex(p.colour) && hex(l.colour) && hex(p.colour) !== hex(l.colour)) state = 'colour';
      else state = l.preset && p.name && l.preset !== p.name ? 'preset' : 'same';
      const said = { same: 'Same', colour: 'Colour differs', type: 'Type differs', preset: 'Other brand', new: 'New Ink', gone: 'Not loaded' }[state];
      const line = state === 'gone' ? `Ink ${p.slot} goes: nothing is loaded in its place`
        : state === 'new' ? `Becomes Ink ${i + 1}, from tray ${l.label}`
        : state === 'same' ? `Stays as it is, now fed from tray ${l.label}`
        : `Ink ${p.slot} changes to what tray ${l.label} holds`;
      rows.push({ slot: i + 1, state, said, line, project: p, loaded: l ? { label: l.label, colour: l.colour || '', type: lType, preset: l.preset || '' } : null });
    }
    const changes = rows.filter((r) => r.state !== 'same').length;
    return { rows, changes };
  }

  // Process presets, thinnest layers first, as the source app lists them.
  function processOptions(processes) {
    return (processes || []).map((p) => ({ value: p.name, label: p.name, layer: Number(p.layer_height) || 0 }))
      .sort((a, b) => a.layer - b.layer || a.label.localeCompare(b.label));
  }

  // The layer heights the segmented control offers: the chosen printer's process presets, or the house set.
  function layerChoices(processes) {
    const set = new Set((processes || []).map((p) => Number(p.layer_height)).filter((n) => n > 0 && n < 1));
    const list = [...set].sort((a, b) => a - b);
    return list.length ? list.slice(0, 8) : [0.08, 0.12, 0.16, 0.2, 0.28];
  }

  // The process preset for a layer height on this printer: the Standard one when there are several.
  function processForLayer(processes, layer) {
    const fits = (processes || []).filter((p) => Math.abs(Number(p.layer_height) - Number(layer)) < 1e-6);
    if (!fits.length) return null;
    return (fits.find((p) => /standard/i.test(p.name)) || fits[0]).name;
  }

  // Slot colours when no Ink Dispenser has said what is loaded, the same ones Preview uses for slots.
  const SLOT_COLOURS = ['#2e9e5b', '#d9d9de', '#3d7be0', '#e0a03d', '#c04a4a', '#8a5bd1', '#2bb3b3', '#d85c9e'];
  const shortInk = (name) => String(name || '').replace(/\s*@.*$/, '').trim();
  function slots(inks, colours = []) {
    const list = Array.isArray(inks) && inks.length ? inks : [''];
    return list.slice(0, 16).map((name, i) => ({
      slot: i + 1, preset: name, name: shortInk(name) || `Slot ${i + 1}`,
      short: shortInk(name).replace(/^(?:Bambu|Generic)\s+/i, '') || `Slot ${i + 1}`, colour: colours[i] || SLOT_COLOURS[i % SLOT_COLOURS.length],
    }));
  }

  // The Ink colours a slice writes, one for each slot in order, as Bambu Studio keeps filament_colour:
  // the colours the Ink card shows, so the printed file names the same colours as Prepare.
  function colourSetting(inks, colours = []) {
    const list = Array.isArray(inks) && inks.length ? inks : [];
    if (!list.length || list.length > 16) return null;
    const hex = slots(list, colours).map((s) => String(s.colour || '').slice(0, 7).toUpperCase());
    return hex.every((c) => /^#[0-9A-F]{6}$/.test(c)) ? hex.join(';') : null;
  }

  // The objects list: name, size line and whether it shows in the 3D view.
  function objectRows(objects, matcher) {
    const test = matcher || (() => true);
    return (objects || []).filter((o) => test(o.name)).map((o) => ({
      id: o.id, name: o.name, shown: o.shown !== false,
      sub: o.size ? `${trimNum(o.size[0].toFixed(1))} x ${trimNum(o.size[1].toFixed(1))} x ${trimNum(o.size[2].toFixed(1))} mm` : '',
    }));
  }
  const countLine = (n) => (n === 1 ? '1 object' : `${n} objects`);

  // The steps the slice card ticks off, from the engine's progress words.
  const STEPS = [
    { id: 'read', label: 'Reading the model', match: /load|read|mesh|model/i },
    { id: 'walls', label: 'Making walls and infill', match: /slic|perimeter|wall|infill|surface/i },
    { id: 'support', label: 'Placing supports', match: /support/i },
    { id: 'gcode', label: 'Writing G-code', match: /g-?code|export|writ/i },
  ];
  function stepIndex(text, percent) {
    for (let i = STEPS.length - 1; i >= 0; i -= 1) if (STEPS[i].match.test(String(text || ''))) return i;
    if (percent >= 90) return 3;
    if (percent >= 60) return 2;
    if (percent >= 15) return 1;
    return 0;
  }

  // The slice result card: time, Ink weight and length, layers, from the G-code Preview read.
  function result(summary, layers) {
    if (!summary) return null;
    return { time: summary.time, grams: summary.ink, metres: summary.length, layers: String(layers || 0) };
  }

  // The small walls-only engine's options, which stay as they were.
  function wallsOnlyOptions(v) {
    return {
      layerHeight: Number(v.layerHeight), firstLayer: v.firstLayer, speed: v.speed,
      nozzleTemp: v.nozzleTemp, bedTemp: v.bedTemp, nozzle: v.nozzle, bed: Number(v.bed),
    };
  }

  // The nozzles the printer preset slices for, one per side, next to the hotends a connected
  // printer reports. set: the printer preset's settings (nozzle_diameter and physical_extruder_map,
  // logical order); printer: a connected printer or null; inks: [{ slot, nozzle }] with nozzle
  // 0 for either side, 1 left, 2 right. Returns null without a nozzle size, else
  // { sides: [{ extruder, side, want, have, ok, rack, inks }], either, disagree }, left side first.
  // ok is null when the printer has not said; disagree is { want, have } when a mounted hotend
  // has another size and no rack hotend covers it, so the user can follow the printer or keep theirs.
  function nozzleSides({ set, printer, inks, Models } = {}) {
    const list = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : String(v).split(','));
    const sizes = list(set && set.nozzle_diameter).map(Number).filter((d) => d > 0 && d < 2);
    if (!sizes.length) return null;
    const map = list(set && set.physical_extruder_map).map(Number);
    const two = sizes.length > 1;
    const round = (d) => Math.round(d * 100) / 100;
    const sides = sizes.map((d, l) => {
      const extruder = two ? (map[l] === 0 || map[l] === 1 ? map[l] : l) : 0;
      return { extruder, side: two ? (extruder === 1 ? 'Left' : 'Right') : 'Nozzle', want: round(d), have: '', ok: null, rack: '', inks: [] };
    }).sort((a, b) => b.extruder - a.extruder);
    const either = [];
    for (const ink of inks || []) {
      const s = two && ink.nozzle === 1 ? sides.find((x) => x.extruder === 1) : two && ink.nozzle === 2 ? sides.find((x) => x.extruder === 0) : null;
      if (s) s.inks.push(ink.slot); else either.push(ink.slot);
    }
    if (!two) { sides[0].inks = either.splice(0); }
    let disagree = null;
    const status = printer && printer.status;
    const check = status && Models ? Models.hotendCheck(printer, sides.map((s) => ({ extruder: s.extruder, diameter: s.want, flow: null }))) : null;
    if (check) {
      const mountedList = Array.isArray(status.nozzles) ? status.nozzles : [];
      for (const s of sides) {
        const problem = check.problems.find((x) => x.extruder === s.extruder);
        const mounted = mountedList.find((n) => !n.rack && n.id === s.extruder) || (problem && problem.have) || null;
        s.have = mounted ? Models.describe(mounted) : Number(status.nozzleDiameter) > 0 ? `${round(Number(status.nozzleDiameter))} mm` : '';
        s.ok = !problem;
        if (!problem && check.rack && s.extruder === 0 && !(mounted && Number(mounted.diameter) === s.want)) s.rack = Models.describe(check.rack);
        const d = mounted && Number(mounted.diameter);
        if (problem && !disagree && d > 0 && (problem.why === 'size' || problem.why === 'rack') && round(d) !== s.want) disagree = { want: s.want, have: round(d) };
      }
    }
    return { sides, either, disagree };
  }

  // The Ink picker's list. tab: loaded (what the Ink Dispenser holds now), project (Inks already in
  // this project) or all (every Ink preset for this printer). inks: the printer's Ink presets as
  // names or { name, type }; slots and colours: the project's Inks; loaded: syncFromTrays' answer
  // or null. type: a base type such as PETG, or '' for any. match: a test(text) from the search box.
  // name of a colour (optional) lets the search find "blue". Loaded Inks come first in every tab.
  function pickerList({ inks = [], slots = [], colours = [], loaded = null, tab = 'loaded', type = '', match = null, colourName = null } = {}) {
    const base = (t) => (String(t || '').toUpperCase().match(/^[A-Z]+/) || [''])[0];
    const entries = (inks || []).map((n) => (n && typeof n === 'object' ? { name: String(n.name || ''), type: String(n.type || '') } : { name: String(n), type: '' }));
    const typeOf = (name) => { const e = entries.find((x) => x.name === name); return String((e && e.type) || inkType(null, name) || '').toUpperCase(); };
    const fromTrays = (loaded || []).filter((s) => s.preset).map((s) => ({ key: `tray:${s.label}`, preset: s.preset, name: shortInk(s.preset), colour: s.colour || '',
      type: String((s.tray && s.tray.type) || typeOf(s.preset)).toUpperCase(), tray: s.label || '', from: 'loaded', remain: s.tray && s.tray.remain >= 0 ? s.tray.remain : null }));
    const seen = new Set();
    const fromProject = (slots || []).map((name, i) => ({ name, i })).filter(({ name }) => name && !seen.has(name) && seen.add(name))
      .map(({ name, i }) => ({ key: `project:${i + 1}`, preset: name, name: shortInk(name), colour: (colours || [])[i] || SLOT_COLOURS[i % SLOT_COLOURS.length], type: typeOf(name), tray: '', from: 'project', slot: i + 1 }));
    const fromAll = entries.filter((e) => e.name).map((e) => ({ key: `all:${e.name}`, preset: e.name, name: shortInk(e.name), colour: '', type: typeOf(e.name), tray: '', from: 'all' }));
    const pools = { loaded: fromTrays, project: [...fromTrays, ...fromProject], all: [...fromTrays, ...fromAll] };
    const pool = pools[tab] || pools.loaded;
    const counts = { loaded: fromTrays.length, project: fromProject.length, all: fromAll.length };
    const freq = new Map();
    for (const it of pool) { const b = base(it.type); if (b) freq.set(b, (freq.get(b) || 0) + 1); }
    const types = [...freq.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 6).map(([t]) => t);
    const text = (it) => [it.preset, it.type, it.tray && `tray ${it.tray}`, colourName && it.colour ? colourName(it.colour) : ''].filter(Boolean).join(' ');
    const items = pool.filter((it) => (!type || base(it.type) === type) && (!match || match.test(text(it))));
    return { tab: pools[tab] ? tab : 'loaded', counts, types, items };
  }

  // What picking an Ink changes, before it is picked. now and next: { set, name, colour, tray };
  // set is the Ink preset's settings. bedKey: the plate type's bed setting. heater: whether the
  // printer has a chamber heater. side: 'Left', 'Right' or '' and size: the nozzle size, for which
  // nozzle prints it. objects: names of the objects on this Ink. Rows of { key, label, value, tone }.
  function pickPreview({ now = {}, next = {}, bedKey = 'hot_plate_temp', heater = false, side = '', size = 0, objects = [] } = {}) {
    const num = (v) => { const n = Number(first(v)); return Number.isFinite(n) && n > 0 ? n : null; };
    const nz = (x) => num((x.set || {}).nozzle_temperature);
    const bed = (x) => num((x.set || {})[bedKey]);
    const ch = (x) => (heater ? num((x.set || {}).chamber_temperatures) : null);
    const change = (a, b) => (a === null || b === null || a === b ? '' : b > a ? `, up from ${a}°` : `, down from ${a}°`);
    const rows = [];
    rows.push({ key: 'feeds', label: 'Feeds from', value: next.tray ? `Ink Dispenser ${next.tray}` : 'Not loaded in the Ink Dispenser', tone: next.tray ? 'ok' : 'warn' });
    if (size > 0 || side) rows.push({ key: 'nozzle', label: 'Prints with', value: `${side ? `${side} nozzle` : 'The nozzle'}${size > 0 ? `, ${size} mm` : ''}` });
    const n1 = nz(now); const n2 = nz(next);
    if (n2 !== null) rows.push({ key: 'ntemp', label: 'Nozzle heats to', value: `${n2}°${change(n1, n2)}` });
    const b1 = bed(now); const b2 = bed(next);
    if (b2 !== null) rows.push({ key: 'bed', label: 'Bed heats to', value: `${b2}°${change(b1, b2)}` });
    const c2 = ch(next);
    const t2 = inkType(next.set, next.name);
    rows.push({ key: 'chamber', label: 'Chamber', value: !heater ? 'This printer has no chamber heater' : c2 !== null && c2 >= 40 ? `Warms to ${c2}° for ${t2 || 'this Ink'}` : `Stays off: ${t2 || 'this Ink'} does not need it`, tone: c2 !== null && c2 >= 40 ? 'warn' : '' });
    const t1 = inkType(now.set, now.name);
    const tb = (t) => (t.match(/^[A-Z]+/) || [''])[0];
    if (t1 && t2 && tb(t1) !== tb(t2)) rows.push({ key: 'type', label: 'Type', value: `Changes from ${t1} to ${t2}`, tone: 'warn' });
    if (objects.length) rows.push({ key: 'objects', label: objects.length === 1 ? 'Object' : 'Objects', value: `${objects.slice(0, 3).join(', ')}${objects.length > 3 ? ` and ${objects.length - 3} more` : ''} ${objects.length === 1 ? 'changes' : 'change'} to this Ink` });
    else rows.push({ key: 'objects', label: 'Objects', value: 'No object prints with this Ink yet' });
    return rows;
  }

  return {
    STARTUP, startupModes, startupMode, startupHelp, PROCESS_ROWS: [...SETTINGS, STARTUP],
    PLATES, SETTINGS, HELP, ON_CARD, STEPS, SLOT_COLOURS, plate, setting, printerLabel, first, normal, display, provenance, overrides, clampValue, bedSize, bedData,
    plateLabel, printerOptions, splitPreset, machineGroups, presetFor, presetForPrinter, inkPresetFor, syncFromTrays, trayLabel, syncKey, sliceInks, colourSetting, inkRemoval, inkUsersLine, inkUse, plateHeat, heatLine, heatTiles, inkMapReport, syncCompare, nozzleSides, pickerList, pickPreview, inkOrigin, inkType, typeKind, chamberHeater, processOptions, layerChoices, processForLayer, shortInk, slots, objectRows, countLine, stepIndex,
    result, wallsOnlyOptions,
  };
});
