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

  return { MODELS, names, known, modelOf, forPrinter, label };
});
