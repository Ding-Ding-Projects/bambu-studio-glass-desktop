// Which screens to picture, and the clicks that reach each one. A step with a name saves a picture.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const click = (sel) => `document.querySelector(${JSON.stringify(sel)})?.click();`;
const go = (name, detail) => `window.bsgUi.showWorkspace(${JSON.stringify(name)}, ${JSON.stringify(detail || null)});`;
const pref = (key, value) => `await window.bsgUi.setPref(${JSON.stringify(key)}, ${JSON.stringify(value)});`;
const type = (sel, text) => `{ const i = document.querySelector(${JSON.stringify(sel)}); i.focus(); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); }`;
const fill = (sel, value, raw) => `{ const i = document.querySelector(${JSON.stringify(sel)}); i.value = ${raw ? value : JSON.stringify(value)}; i.dispatchEvent(new Event('input', { bubbles: true })); }`;
const escape = `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));`;
const rightClick = (sel) => `{ const n = document.querySelector(${JSON.stringify(sel)}); const r = n.getBoundingClientRect(); n.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 120, clientY: r.top + 40 })); }`;

module.exports = {
  size: { width: 1440, height: 900 },
  steps: [
    { run: pref('theme', 'dark'), wait: 500 },
    { name: 'first-start-terms', after: click('#terms-decline') },
    { name: 'home-empty', run: go('home') },
    { run: go('prepare') + click('#btn-open-model'), pick: 'model', wait: 1800 },
    { name: 'prepare' },
    { name: 'dropdown', run: click('#card-printer .g-combo-btn'), wait: 600, after: escape },
    { name: 'context-menu', run: rightClick('#card-process'), wait: 600, after: escape },
    { run: click('#btn-slice'), wait: 3500 },
    { name: 'preview' },
    { name: 'home', run: go('home') },
    { name: 'device-empty', run: go('device') },
    { run: fill('#pf-name', 'Workshop X1C') + fill('#pf-host', '127.0.0.1') + fill('#pf-serial', 'PRINTER.serial', true) + fill('#pf-code', 'PRINTER.accessCode', true) + click('#printer-form button[type=submit]'), wait: 1500 },
    { run: click('#d-connect'), wait: 2500 },
    { name: 'device' },
    { name: 'device-account', run: `document.querySelector('#cloud-card').scrollIntoView({ block: 'end' });` },
    { name: 'preferences', run: go('preferences', { category: 'appearance' }) },
    { name: 'preferences-search', run: type('#ws-preferences input[type=search]', 'plug'), wait: 700, after: type('#ws-preferences input[type=search]', '') },
    { name: 'two-key', run: go('preferences', { category: 'general' }) + `[...document.querySelectorAll('#ws-preferences .g-prow button')].find((b) => b.textContent === 'Reset').click();`, wait: 1000, after: escape },
    { name: 'command-palette', run: click('#btn-palette'), wait: 1000, after: escape },
    { run: pref('theme', 'light'), wait: 300 },
    { name: 'home-light', run: go('home') },
    { name: 'prepare-light', run: go('prepare') },
    { name: 'preview-light', run: go('preview') },
    { run: pref('accent', 'violet'), wait: 300 },
    { name: 'preferences-light-violet', run: go('preferences', { category: 'appearance' }) },
  ],
};
