// SPDX-License-Identifier: AGPL-3.0-only
// Only the engine can attest to a faster start. Imported files carry no such
// privilege, even when a caller supplies a mode or reuses an old output name.
'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const Models = require('./ui/lib/printer-models.js');
const { requiresFullSlice } = require('./plate-slice.cjs');

function plateOptions(opts, items, engine) {
  const positionedPlate = !!(engine?.plateProtocol === 1 && items?.length);
  if (!positionedPlate && (requiresFullSlice(opts) || items?.some((item) => item?.inkSlot > 1))) {
    throw new Error('This plate needs an updated full slicing engine. Update Glass before slicing.');
  }
  // Support, seam and colour painting go to the engine inside the positioned plate. An engine
  // that cannot read them would print the plate as if nothing were painted, so it is refused.
  const painted = !!items?.some((item) => item?.paint);
  if (painted && (!positionedPlate || engine?.platePaint !== 1)) {
    throw new Error('Painted supports, seams or colours need an updated full slicing engine. Update Glass, or clear the painting, before slicing.');
  }
  // A Bambu Studio project's own settings on an object (its infill, walls, layer height) change
  // what is printed, so an engine that cannot apply them is refused rather than slicing without them.
  const objectSettings = !!items?.some((item) => item?.objectSettings && Object.keys(item.objectSettings).length);
  if (objectSettings && (!positionedPlate || engine?.plateObjectSettings !== 1)) {
    throw new Error('This project sets its own values on some objects, such as their infill. Update Glass so the full slicing engine can slice them as Bambu Studio does.');
  }
  return { ...opts, positionedPlate, painted, objectSettings, plateSettings: positionedPlate ? opts.plateSettings : undefined };
}

async function digest(file) {
  const hash = crypto.createHash('sha256');
  for await (const bytes of fs.createReadStream(file)) hash.update(bytes);
  return hash.digest('hex');
}

function createPrintJobs() {
  const jobs = new Map();
  return {
    async record(file, result) {
      if (!result.ok || !['express', 'super-express'].includes(result.startup_mode)) return;
      const profile = Models.profile(result.printer);
      if (!profile || result.plate_protocol !== 1) {
        throw new Error('The engine did not confirm a compatible printer and preparation mode.');
      }
      jobs.set(path.resolve(file), { mode: result.startup_mode, ...profile, sha256: await digest(file) });
    },
    mode(file) {
      return jobs.get(path.resolve(file))?.mode || 'normal';
    },
    async check(file, printer, requested) {
      const job = jobs.get(path.resolve(file));
      if (!job) {
        if (requested && requested !== 'normal') throw new Error('Select a preparation mode in Prepare and slice again.');
        return 'normal';
      }
      if (job.mode !== requested) throw new Error('Review the preparation mode before sending this job.');
      if (!Models.compatible(printer, job, true)) {
        throw new Error('Connect a printer matching the sliced model and nozzle before using quick preparation.');
      }
      if (!['IDLE', 'FINISH'].includes(printer.status?.state) || !Number.isFinite(printer.status.stateReportedAt) ||
          Math.abs(Date.now() - printer.status.stateReportedAt) > 60_000)
        throw new Error('Wait for the printer to report that it is idle.');
      if (await digest(file) !== job.sha256) throw new Error('The sliced file changed. Slice the plate again.');
      return job.mode;
    },
  };
}

module.exports = { plateOptions, createPrintJobs };
