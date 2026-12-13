// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const path = require('node:path');
const { createPrinterMelodyStore } = require('../app/melodies.cjs');
const { createPrintJobs } = require('../app/print-jobs.cjs');
const { fail } = require('./auth.cjs');
const { createWorkspace } = require('./workspace.cjs');
const { createPreferences } = require('./preferences.cjs');
const { createDevices } = require('./devices.cjs');
const { createFileTools } = require('./file-tools.cjs');

function createServices(options) {
  const { dataDir } = options;
  const printerMelodies = createPrinterMelodyStore(path.join(dataDir, 'printer-melodies.json'));
  const printJobs = createPrintJobs();
  const devices = createDevices({ ...options, printJobs });
  let discover = options.discover;
  const actions = new Map(Object.entries({
    ...createWorkspace({ ...options, printerMelodies, printJobs }),
    ...createPreferences({ ...options, printerMelodies }),
    ...devices.actions,
    ...createFileTools(options),
    'cloud:state': () => ({ available: false, termsAccepted: false, termsDeclined: true, autoPlugin: false, region: 'US',
      plugin: { state: 'unavailable', error: 'Bambu Lab account sign-in is available in the desktop edition.' },
      account: { signedIn: false },
    }),
    'discover:list': async (query) => {
      if (!discover) {
        try { discover = require('../app/discover.cjs').createDiscover({ dataDir }); }
        catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
      }
      return discover ? discover.list({ region: query?.region === 'cn' ? 'cn' : 'global', refresh: query?.refresh === true }) : { staff: [], labs: [], state: 'offline', updatedAt: null };
    },
  }));
  let active = 0;
  return {
    async invoke(name, args, context) {
      const run = actions.get(name);
      if (!run) throw fail(501, 'This action is unavailable in the hosted edition.');
      if (active >= 16) throw fail(429, 'Wait for an active operation to finish.');
      active += 1;
      try {
        if (name === 'printer:connect') return await run(args[0], args[1], context?.authorize);
        if (name === 'printer:send') return await run(args[0], args[1], args[2], context?.authorize);
        if (name === 'gcode:read' || name === 'gcode:export') return await run(args[0], args[1], context);
        return await run(...args);
      }
      finally { active -= 1; }
    },
    close: devices.close,
  };
}

module.exports = { createServices };
