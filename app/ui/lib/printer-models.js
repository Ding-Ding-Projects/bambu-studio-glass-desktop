// Bambu Lab model identifiers and serial prefixes are different namespaces.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgPrinterModels = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Both O1C and O1C2 list 31B in resources/printers. A serial cannot identify the revision.
  const MODELS = [['00M', 'X1 Carbon'], ['00W', 'X1'], ['03W', 'X1E'], ['01S', 'P1P'], ['01P', 'P1S'], ['030', 'A1 mini'], ['039', 'A1'], ['094', 'H2D'], ['31B', 'H2C']];
  const names = MODELS.map(([, name]) => name);

  function known(value) {
    const key = String(value || '').trim().replace(/^Bambu Lab /i, '').toUpperCase();
    if (key === 'O1C' || key === 'O1C2') return 'H2C';
    return names.find((name) => name.toUpperCase() === key) || '';
  }

  function modelOf(serial, model) {
    const s = String(serial || '').trim().toUpperCase();
    return known(model) || known(s) || MODELS.find(([prefix]) => s.startsWith(prefix))?.[1] || 'Other model';
  }

  function forPrinter(p) {
    return modelOf(p.serial, p.status?.model || p.model || p.model_id || p.printer_type);
  }

  function label(p) {
    const model = forPrinter(p);
    const name = p.name || p.serial;
    return model === 'Other model' || name === model ? name : name + ', ' + model;
  }

  function profile(name) {
    const m = /^Bambu Lab (.+) (\d+(?:\.\d+)?) nozzle$/.exec(String(name || ''));
    const model = m && known(m[1]);
    return model && Number(m[2]) > 0 ? { model, nozzle: Number(m[2]) } : null;
  }

  // A saved manual choice helps review a disconnected device. Before transfer
  // the serial or authenticated status must confirm the model and nozzle.
  // A rack hotend (H2C) with this diameter, or null.
  // Hotends, matched the way Bambu Studio matches them before a print (SelectMachine,
  // CheckErrorExtruderNozzleWithSlicing): by size and, where both sides say, by flow type.
  const hotendList = (printer) => (printer && printer.status && Array.isArray(printer.status.nozzles) ? printer.status.nozzles : []);
  // A position that holds a hotend (or the cutter): the printer says it is there and reports something about it.
  function holds(n) {
    return !!n && n.exists !== false && (n.tool === 'cutter' || n.diameter > 0 || !!n.material || !!n.unknown || !!(n.type && n.type !== 'undefine'));
  }
  // "0.4 mm, Hardened steel, High Flow", "Unknown hotend", "Cutter" or "Empty".
  function describe(n) {
    if (!holds(n)) return 'Empty';
    if (n.tool === 'cutter') return 'Cutter';
    if (n.unknown && !(n.diameter > 0)) return 'Unknown hotend';
    return [n.diameter > 0 ? `${n.diameter} mm` : 'Unknown size', n.material, n.flow].filter(Boolean).join(', ');
  }
  const sameSize = (a, b) => a > 0 && b > 0 && Math.abs(a - b) < 0.001;
  const sameFlow = (want, have) => !want || !have || want === have;
  function fits(n, need) {
    return holds(n) && n.tool !== 'cutter' && !n.abnormal && sameSize(n.diameter, need.diameter) && sameFlow(need.flow, n.flow);
  }
  // A rack hotend with the needed size (and flow, when known), or null.
  function rackNozzle(printer, diameter, flow) {
    return hotendList(printer).find((n) => n.rack && fits(n, { diameter: Number(diameter), flow })) || null;
  }
  // What a plate needs against what the printer carries. need: [{ extruder, diameter, flow }] with
  // extruder 0 the right (main) one and 1 the left. Returns null when either side says too little,
  // else { ok, rack, problems: [{ extruder, need, have, why }] }. The right extruder of a printer
  // with a hotend rack matches when the mounted hotend or any rack hotend fits; every other
  // extruder must carry a fitting hotend itself.
  // How hard each hotend material is (Bambu Studio's resources/info/nozzle_info.json, nozzle_hrc).
  const HOTEND_HRC = { 'Hardened steel': 55, 'Stainless steel': 20, 'Tungsten carbide': 85, Brass: 2, E3D: 55 };
  // The hotend that would print, when its material is too soft for the hardest Ink on it: a warning,
  // as in Bambu Studio (SelectMachine, is_nozzle_hrc_matched), never a stop.
  function softFor(n, w) {
    const have = n && HOTEND_HRC[n.material];
    return w.hrc > 0 && have > 0 && have < w.hrc ? { extruder: w.extruder, need: w, have: n } : null;
  }
  function hotendCheck(printer, need) {
    const list = hotendList(printer);
    const wants = (need || []).filter((h) => h && h.diameter > 0);
    if (!wants.length) return null;
    if (!list.length) {
      const d = Number(printer && printer.status && printer.status.nozzleDiameter);
      if (!(d > 0)) return null;
      const main = wants.find((h) => h.extruder === 0) || wants[0];
      return sameSize(d, main.diameter) ? { ok: true, rack: null, problems: [], soft: [] }
        : { ok: false, rack: null, problems: [{ extruder: main.extruder, need: main, have: { diameter: d, exists: true }, why: 'size' }], soft: [] };
    }
    const hasRack = list.some((n) => n.rack);
    const problems = [];
    const soft = [];
    const noteSoft = (n, w) => { const x = softFor(n, w); if (x) soft.push(x); };
    let rack = null;
    for (const w of wants) {
      const mounted = list.find((n) => !n.rack && n.id === w.extruder) || null;
      if (w.extruder === 0 && hasRack) {
        if (fits(mounted, w)) { noteSoft(mounted, w); continue; }
        const r = list.find((n) => n.rack && fits(n, w));
        if (r) { rack = r; noteSoft(r, w); continue; }
        problems.push({ extruder: 0, need: w, have: mounted, why: 'rack' });
        continue;
      }
      if (!holds(mounted)) { problems.push({ extruder: w.extruder, need: w, have: mounted, why: 'none' }); continue; }
      if (mounted.unknown || !(mounted.diameter > 0)) { problems.push({ extruder: w.extruder, need: w, have: mounted, why: 'unknown' }); continue; }
      if (!sameSize(mounted.diameter, w.diameter)) { problems.push({ extruder: w.extruder, need: w, have: mounted, why: 'size' }); continue; }
      if (!sameFlow(w.flow, mounted.flow)) { problems.push({ extruder: w.extruder, need: w, have: mounted, why: 'flow' }); continue; }
      noteSoft(mounted, w);
    }
    return { ok: !problems.length, rack, problems, soft };
  }
  const sideOf = (extruder) => (extruder === 1 ? 'left' : 'right');
  const wanted = (h) => `${h.diameter} mm${h.flow ? ' ' + h.flow : ''}`;

  function compatible(printer, target, connected) {
    if (!printer || !target) return false;
    // A printer whose rack holds the sliced nozzle swaps to it, so the mounted one need not match.
    const rack = rackNozzle(printer, target.nozzle, target.flow);
    if (rack) {
      const serial = modelOf(printer.serial);
      const reported = known(printer.status && printer.status.model);
      return (serial === 'Other model' || serial === target.model) && (!reported || reported === target.model);
    }
    const serial = modelOf(printer.serial);
    const reported = known(printer.status?.model);
    const saved = known(printer.model);
    if (serial !== 'Other model' && serial !== target.model) return false;
    if (reported && reported !== target.model) return false;
    if (!reported && saved && saved !== target.model) return false;
    if (connected && serial === 'Other model' && !reported) return false;
    const nozzle = Number(printer.status?.nozzleDiameter);
    return connected || nozzle > 0 ? nozzle === target.nozzle : true;
  }
  // Printers that read print files from the SD card path (file:///sdcard/...). Newer models
  // (H2C, H2D, H2S, P2S, X2D and later) take ftp:/// paths and start G-code only as a project.
  const SDCARD = new Set(['X1 Carbon', 'X1', 'X1E', 'P1P', 'P1S', 'A1', 'A1 mini']);
  function usesSdcard(serial, reportedModel) {
    const model = modelOf(serial, reportedModel);
    return model === 'Other model' || SDCARD.has(model);
  }

  return { MODELS, names, known, modelOf, forPrinter, label, profile, compatible, rackNozzle, usesSdcard, holds, describe, hotendCheck, sideOf, wanted };
});
