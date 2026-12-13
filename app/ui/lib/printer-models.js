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
  function rackNozzle(printer, diameter) {
    const list = printer && printer.status && Array.isArray(printer.status.nozzles) ? printer.status.nozzles : [];
    return list.find((n) => n.rack && n.diameter > 0 && Math.abs(n.diameter - Number(diameter)) < 0.001) || null;
  }

  function compatible(printer, target, connected) {
    if (!printer || !target) return false;
    // A printer whose rack holds the sliced nozzle swaps to it, so the mounted one need not match.
    const rack = rackNozzle(printer, target.nozzle);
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

  return { MODELS, names, known, modelOf, forPrinter, label, profile, compatible, rackNozzle, usesSdcard };
});
