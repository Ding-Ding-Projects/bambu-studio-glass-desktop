// Rules for the Calibration workspace: the five kinds of test, the value each line of a test print
// stands for, the Ink preset setting each one changes, history and the values Prepare slices with.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BsgCalibration = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // start: the value of the first line; step: the change from one line to the next; count: lines on
  // the print; fine: one press of Fine adjust; key: the Ink preset setting the value goes into.
  const KINDS = [
    { id: 'flow-dynamics', name: 'Flow dynamics', line: 'Sharp corners, even lines', icon: 'tune',
      about: 'Prints lines at two speeds; pick the one with clean corners.', time: 'About 12 min', grams: 'Uses about 6 g',
      short: 'K value', unit: 'Pressure advance', start: 0, step: 0.005, count: 11, decimals: 3, fine: 0.001, shape: 'lines', suffix: 'K',
      key: 'pressure_advance', min: 0, max: 2,
      look: 'Look at the corners of each line on the plate. Pick the one with no bulge and no gap.' },
    { id: 'flow-rate', name: 'Flow rate', line: 'Smooth, full top surfaces', icon: 'layers',
      about: 'Prints patches with different flow; pick the smoothest top.', time: 'About 9 min', grams: 'Uses about 8 g',
      short: 'Flow ratio', unit: 'Extrusion multiplier', start: 0.95, step: 0.01, count: 9, decimals: 3, fine: 0.001, shape: 'patch', suffix: '',
      key: 'filament_flow_ratio', min: 0.5, max: 1.5,
      look: 'Run a finger over each patch. Pick the smoothest one with no gaps between lines.' },
    { id: 'max-speed', name: 'Max volumetric speed', line: 'How fast it can melt', icon: 'play',
      about: 'Prints a tower that speeds up until the walls start to fail.', time: 'About 22 min', grams: 'Uses about 14 g',
      short: 'Speed limit', unit: 'mm³ per second', start: 10, step: 2, count: 9, decimals: 1, fine: 0.5, shape: 'tower', suffix: 'mm³/s',
      key: 'filament_max_volumetric_speed', min: 0.5, max: 200,
      look: 'Find the height where the walls start to break up. Pick the last clean step below it.' },
    { id: 'temperature', name: 'Temperature tower', line: 'Best nozzle temperature', icon: 'sun',
      about: 'Prints a tower with a different nozzle temperature per floor.', time: 'About 35 min', grams: 'Uses about 21 g',
      short: 'Nozzle', unit: 'Degrees Celsius', start: 240, step: -5, count: 9, decimals: 0, fine: 1, shape: 'floors', suffix: '°C',
      key: 'nozzle_temperature', min: 150, max: 350,
      look: 'Look at the bridges and overhangs of each floor. Pick the floor that looks cleanest.' },
    { id: 'retraction', name: 'Retraction', line: 'Stops strings between parts', icon: 'undo',
      about: 'Prints two towers with a different retraction at each height.', time: 'About 18 min', grams: 'Uses about 7 g',
      short: 'Retraction', unit: 'Millimetres pulled back', start: 0, step: 0.2, count: 9, decimals: 1, fine: 0.1, shape: 'strings', suffix: 'mm',
      key: 'filament_retraction_length', min: 0, max: 10,
      look: 'Look between the two towers. Pick the lowest height with no strings.' },
  ];
  const kind = (id) => KINDS.find((k) => k.id === id) || null;

  const STEPS = [
    ['Preset', 'Choose printer and Ink', 'The values start from the Ink preset. Change them only if you know you need to.'],
    ['Print', 'Print the test plate', ''],
    ['Result', 'Pick the cleanest line', ''],
    ['Save', 'Save the value', 'The value is kept for this printer and Ink, and Prepare slices with it from the next slice.'],
  ];

  function round(k, v) { const f = 10 ** k.decimals; return Math.round(v * f) / f; }
  function lineValue(k, i) { return round(k, k.start + i * k.step); }
  function value(k, pick, fine) { return round(k, lineValue(k, pick) + (fine || 0) * k.fine); }
  function fmt(k, v) { return Number(v).toFixed(k.decimals); }
  function full(k, v) {
    if (k.suffix === 'K') return `K ${fmt(k, v)}`;
    return k.suffix ? `${fmt(k, v)} ${k.suffix}` : fmt(k, v);
  }
  // The line of the test print closest to a value, or -1 when the value is off the print's range.
  function lineOf(k, v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return -1;
    const i = Math.round((n - k.start) / k.step);
    return i >= 0 && i < k.count ? i : -1;
  }
  // The middle line, where a new test starts.
  const middle = (k) => Math.floor((k.count - 1) / 2);

  // The first value of a preset setting, which the slicing library keeps as a list per Ink slot.
  function first(v) {
    const x = Array.isArray(v) ? v[0] : v;
    if (x === undefined || x === null || x === '' || x === 'nil') return undefined;
    const n = Number(x);
    return Number.isFinite(n) ? n : undefined;
  }

  // Where one saved value lives: a printer preset and an Ink preset together.
  const slot = (printer, ink) => `${printer}\n${ink}`;

  // History: newest first, filtered by a matcher on Ink, kind, printer and value.
  function historyRows(history, test) {
    const ok = test || (() => true);
    return (history || []).slice().sort((a, b) => String(b.when).localeCompare(String(a.when))).map((h) => {
      const k = kind(h.kind);
      return k ? { ...h, kindName: k.name, valueText: full(k, h.value) } : null;
    }).filter((h) => h && ok(`${h.ink} ${h.kindName} ${h.printer} ${h.valueText}`));
  }

  // The last six values of one kind for one Ink on one printer, oldest first, as points in a
  // 270 by 80 box, for the small chart over the history list.
  function spark(history, id, printer, ink) {
    const vals = (history || []).filter((h) => h.kind === id && h.printer === printer && h.ink === ink)
      .sort((a, b) => String(a.when).localeCompare(String(b.when))).slice(-6).map((h) => Number(h.value));
    if (!vals.length) return { points: [], path: '' };
    const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || Math.abs(hi) || 1;
    const points = vals.map((v, i) => ({ x: vals.length === 1 ? 135 : 10 + i * (250 / (vals.length - 1)), y: 70 - ((v - lo) / span) * 58 - (hi === lo ? 29 : 0), last: i === vals.length - 1 }));
    return { points, path: points.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ') };
  }

  // The settings a slice carries for saved calibrations: one value per Ink slot, the saved one where
  // a calibration applies and the Ink preset's own elsewhere. A setting is left out when no slot has
  // a saved value, or when a slot without one has no value of its own to send.
  // applied: { [slot(printer, ink)]: { [key]: value } }; inkSets: each slot's Ink preset settings.
  function overrides(printer, inks, inkSets, applied) {
    const out = {};
    const saved = (i) => (applied && applied[slot(printer, inks[i])]) || {};
    for (const k of KINDS) {
      if (k.key === 'nozzle_temperature') continue;   // Prepare shows it as the Ink's nozzle temperature instead
      if (!inks.some((_, i) => saved(i)[k.key] !== undefined)) continue;
      const vals = inks.map((_, i) => saved(i)[k.key] !== undefined ? saved(i)[k.key] : first((inkSets[i] || {})[k.key]));
      // A slot with no value of its own: retraction sends "nil", which means "use the printer's", as
      // the Ink presets do; pressure advance sends a number that the slot's switch keeps off.
      const blank = k.key === 'filament_retraction_length' ? 'nil' : k.key === 'pressure_advance' ? fmt(k, 0.02) : undefined;
      if (vals.some((v) => v === undefined) && blank === undefined) continue;
      out[k.key] = vals.map((v) => (v === undefined ? blank : fmt(k, v))).join(',');
      if (k.key === 'pressure_advance') out.enable_pressure_advance = inks.map((_, i) => saved(i)[k.key] !== undefined ? '1' : String(Number(first((inkSets[i] || {}).enable_pressure_advance) || 0) && vals[i] !== undefined ? 1 : 0)).join(',');
    }
    return out;
  }
  // A saved nozzle temperature for one Ink slot, or undefined.
  function nozzle(printer, ink, applied) {
    const v = applied && applied[slot(printer, ink)] && applied[slot(printer, ink)].nozzle_temperature;
    return v === undefined ? undefined : Number(v);
  }

  return { KINDS, STEPS, kind, round, lineValue, value, fmt, full, lineOf, middle, first, slot, historyRows, spark, overrides, nozzle };
});
