// Only an engine response can establish preparation provenance. Never infer it from a filename.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgSliceJob = factory();
})(this, function () {
  'use strict';
  function provenance(result, options, remote) {
    const full = result.mode === 'full' || (remote && !result.fellBackFrom && result.mode !== 'walls-only');
    const mode = full ? (result.startup_mode ?? 'normal') : null;
    if ((mode ?? 'normal') !== (options.startupMode || 'normal') || (mode && !['normal', 'express', 'super-express'].includes(mode))) {
      throw Error('The slicing engine used different print preparation settings. Check the engine and slice again.');
    }
    return { path: result.gcode, from: full ? 'full' : 'walls-only', mode,
      printer: full && typeof result.printer === 'string' ? result.printer : null,
      protocol: full && Number.isInteger(result.plate_protocol) ? result.plate_protocol : null };
  }
  async function execute(api, input, valid) {
    if (!valid()) return { ok: false, cancelled: true };
    const result = await api.slice(input.path, input.opts);
    if (!valid()) return { ok: false, cancelled: true };
    if (!result?.ok) return { ok: false, error: result?.error || 'The slice did not finish.', result };
    const source = provenance(result, input.opts, input.where?.kind !== 'local' && !!input.where);
    const data = await api.readGcode(source.path);
    if (!valid()) return { ok: false, cancelled: true };
    if (!data?.ok) return { ok: false, error: data?.error || 'The sliced file could not be read.' };
    if (input.opts.estimate) return { ok: true, seconds: Number(data.estimated_seconds) || 0, grams: Number(data.grams) || 0 };
    return { ok: true, source, data, result, info: {
      mode: source.from, startupMode: source.mode || 'normal', where: result.fellBackFrom ? null : input.where,
      fellBackFrom: result.fellBackFrom || null, seconds: result.elapsedSeconds,
    } };
  }
  return { provenance, execute };
});
