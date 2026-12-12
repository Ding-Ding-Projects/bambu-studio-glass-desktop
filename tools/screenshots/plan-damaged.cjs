// The app starting with a settings file it cannot read, and the Problems screen with real problems on it.
// Run with BSG_SHOTS_PLAN=plan-damaged.cjs.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const click = (sel) => `document.querySelector(${JSON.stringify(sel)})?.click();`;
const press = (scope, label) => `[...document.querySelectorAll(${JSON.stringify(scope + ' button')})].find((b) => b.textContent.trim() === ${JSON.stringify(label)}).click();`;
const fill = (sel, value, raw) => `{ const i = document.querySelector(${JSON.stringify(sel)}); i.value = ${raw ? value : JSON.stringify(value)}; i.dispatchEvent(new Event('input', { bubbles: true })); }`;

module.exports = {
  size: { width: 1440, height: 900 },
  // A settings file cut off half way, next to a good backup of the settings from before.
  seed: { 'prefs.json': '{ "theme": "dark", ', 'prefs.json.bak': JSON.stringify({ theme: 'dark', firstStartDone: true }) },
  steps: [
    { name: 'damaged-settings', wait: 1500 },
    { run: press('.g-alarm', 'Not now'), wait: 600 },
    // Two more real problems: a file that is not a model, and a printer that refuses a wrong access code.
    { run: `window.bsgUi.showWorkspace('prepare');` + click('#btn-open-model'), pick: 'broken', wait: 1500 },
    { run: `window.bsgUi.showWorkspace('device');` + fill('#pf-name', 'Workshop X1C') + fill('#pf-host', '127.0.0.1') + fill('#pf-serial', 'PRINTER.serial', true) + fill('#pf-code', '00000000') + click('#printer-form button[type=submit]'), wait: 1500 },
    { run: click('#d-connect'), wait: 4000 },
    { run: `for (const t of document.querySelectorAll('.g-toast')) t.remove();` + click('#btn-problems') + click('#ws-problems .g-prob'), wait: 1200 },
    { name: 'problems' },
    { run: press('#ws-problems .g-prob.is-blocking', 'Discard and reset'), wait: 900 },
    { name: 'problem-reset', run: `document.querySelector('.g-2k-key').dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));`, wait: 1600 },
  ],
};
