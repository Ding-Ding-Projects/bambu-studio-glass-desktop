// Prepare with only the small walls-only engine, and a real slice from it opened in Preview.
// Run with BSG_SHOTS_PLAN=plan-walls-only.cjs.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const click = (sel) => `document.querySelector(${JSON.stringify(sel)})?.click();`;

module.exports = {
  size: { width: 1440, height: 900 },
  seed: { 'prefs.json': JSON.stringify({ theme: 'dark', firstStartDone: true }) },
  steps: [
    { run: `window.bsgUi.showWorkspace('prepare');` + click('#btn-open-model'), pick: 'model', wait: 1800 },
    { name: 'prepare-walls-only' },
    { run: click('#btn-slice'), wait: 3500 },
    { name: 'preview-sliced' },
  ],
};
