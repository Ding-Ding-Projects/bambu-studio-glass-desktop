// One picture of the app starting with a settings file it cannot read.
// Run with BSG_SHOTS_PLAN=plan-damaged.cjs.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

module.exports = {
  size: { width: 1440, height: 900 },
  seed: { 'prefs.json': '{ "theme": "dark", ' },
  steps: [
    { run: `document.querySelector('#terms-decline')?.click();`, wait: 600 },
    { name: 'damaged-settings', wait: 600 },
  ],
};
