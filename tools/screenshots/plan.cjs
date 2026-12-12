// Which screens to picture, and the clicks that reach each one. A step with a name saves a picture.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const click = (sel) => `document.querySelector(${JSON.stringify(sel)})?.click();`;
const go = (name, detail) => `window.bsgUi.showWorkspace(${JSON.stringify(name)}, ${JSON.stringify(detail || null)});`;
const pref = (key, value) => `await window.bsgUi.setPref(${JSON.stringify(key)}, ${JSON.stringify(value)});`;
const type = (sel, text) => `{ const i = document.querySelector(${JSON.stringify(sel)}); i.focus(); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); }`;
const fill = (sel, value, raw) => `{ const i = document.querySelector(${JSON.stringify(sel)}); i.value = ${raw ? value : JSON.stringify(value)}; i.dispatchEvent(new Event('input', { bubbles: true })); }`;
const choose = (sel, value) => `{ const s = document.querySelector(${JSON.stringify(sel)}); s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event('change', { bubbles: true })); }`;
const layer = (index, move) => `window.bsgUi.previewPage.pause(); window.bsgUi.previewPage.setLayer(${index}, ${move === undefined ? 'undefined' : move});`;
const escape = `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));`;
const rightClick = (sel) => `{ const n = document.querySelector(${JSON.stringify(sel)}); const r = n.getBoundingClientRect(); n.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 120, clientY: r.top + 40 })); }`;

module.exports = {
  size: { width: 1440, height: 900 },
  // Prepare shows the full slicing engine's presets, served here by the stand-in in app/tests.
  fullEngine: true,
  // The Door monitor card connects to a real door monitor started by main.cjs.
  doorMonitor: true,
  // The stand-in's small preset set holds X1 Carbon processes and Inks, so start on that printer.
  seed: { 'slicer-presets.json': JSON.stringify({ vendor: 'BBL', printer: 'Bambu Lab X1 Carbon 0.4 nozzle' }) },
  steps: [
    { run: pref('theme', 'dark'), wait: 500 },
    // First start, walked from a new profile. The terms box is ticked here only because this is
    // a throwaway profile of the app under test; in real use only the person ticks it.
    { name: 'first-start', wait: 600 },
    { name: 'first-start-region', run: click('#fs-next') },
    { name: 'first-start-terms', run: click('#fs-next') },
    { run: click('#fs-accept') + click('#fs-next'), wait: 700 },
    { name: 'first-start-printers', run: click('.g-fs-model[data-id=x1c]') + click('.g-fs-model[data-id=a1mini]') },
    { run: click('#fs-next'), wait: 700 },
    { name: 'first-start-network', run: click('.g-fs-choice[data-v=lan]') },
    { name: 'first-start-ready', run: click('#fs-next') },
    { run: click('#fs-next'), wait: 7000 },
    { name: 'home-empty', run: go('home') },
    { name: 'preview-empty', run: go('preview') },
    { name: 'problems-empty', run: click('#btn-problems') },
    { name: 'plugin-terms', run: go('home') + `window.bsgUi.cloud.showTerms();`, after: click('#terms-decline') },
    { name: 'project-empty', run: go('project') },
    { run: click('#btn-open-project'), pick: 'project', wait: 1500 },
    { name: 'project' },
    { name: 'project-parts', run: `document.querySelector('#card-project-parts').scrollIntoView({ block: 'start' });`, wait: 500, after: `document.querySelector('.g-project').scrollTo({ top: 0 });` },
    { run: go('prepare') + click('#btn-open-model'), pick: 'model', wait: 1800 },
    { name: 'prepare' },
    { name: 'dropdown', run: click('#card-printer .g-combo-btn'), wait: 600, after: escape },
    { name: 'context-menu', run: rightClick('#card-process'), wait: 600, after: escape },
    // Two settings changed from the process preset, so the panel marks them.
    { name: 'prepare-changed', run: fill('#opt-infill', '25') + `document.querySelector('#opt-infill').dispatchEvent(new Event('change', { bubbles: true }));` + click('#walls-more') + `document.querySelector('#card-process').scrollIntoView({ block: 'start' });`, wait: 900 },
    { name: 'prepare-all-settings', run: click('#btn-all-settings'), wait: 700, after: escape },
    { name: 'prepare-ink', run: click('#ink-slots .is-add') + `document.querySelector('#prep-settings').scrollTop = 0;`, wait: 1200 },
    // The slice card, half way and then with the result.
    { run: pref('previewAfterSlice', false), wait: 300 },
    { name: 'prepare-slicing', run: click('#btn-slice'), wait: 700 },
    { name: 'prepare-sliced', wait: 2200 },
    { run: click('#btn-res-back') + pref('previewAfterSlice', true), wait: 400 },
    // A sliced file with line types, two Ink slots and fan and temperature changes.
    { run: click('#btn-open-gcode'), pick: 'gcode', wait: 1800 },
    { name: 'preview' },
    { name: 'preview-speed', run: choose('#opt-colour', 'speed'), wait: 700 },
    { name: 'preview-colour-by', run: click('#legend .g-combo-btn'), wait: 600, after: escape },
    { name: 'preview-ink', run: choose('#opt-colour', 'tool') + layer(50), wait: 700 },
    { name: 'preview-moves', run: choose('#opt-colour', 'feature') + click('#opt-travel') + layer(22, 150), wait: 700, after: click('#opt-travel') },
    { name: 'preview-search', run: layer(59) + type('#pv-legend-search input', 'wall'), wait: 700, after: type('#pv-legend-search input', '') },
    { name: 'preview-narrow', size: { width: 1040, height: 700 }, wait: 700 },
    { name: 'prepare-narrow', run: go('prepare'), wait: 900 },
    { run: go('preview'), wait: 300 },
    { size: { width: 1440, height: 900 }, wait: 400 },
    { name: 'home', run: go('home') },
    { name: 'device-empty', run: go('device') },
    { run: fill('#pf-name', 'Workshop X1C') + fill('#pf-host', '127.0.0.1') + fill('#pf-serial', 'PRINTER.serial', true) + fill('#pf-code', 'PRINTER.accessCode', true) + click('#printer-form button[type=submit]'), wait: 1500 },
    { run: click('#d-connect'), wait: 2500 },
    { name: 'device' },
    { name: 'device-account', run: `document.querySelector('#cloud-card').scrollIntoView({ block: 'end' });` },
    // The Door chime card and the Door monitor card before the monitor is connected.
    { name: 'device-door', run: `document.querySelector('#card-door-chime').scrollIntoView({ block: 'end' });`, wait: 900 },
    { name: 'device-door-chime', run: click('#card-door-chime .g-combo-btn'), wait: 700, after: escape },
    { run: click('#dc-on') + fill('#dm-url-in', '127.0.0.1:18790') + fill('#dm-pw-in', 'MONITOR.password', true) + click('#dm-connect'), wait: 2500 },
    { name: 'device-door-monitor', run: `document.querySelector('#card-door-monitor').scrollIntoView({ block: 'end' });`, wait: 900 },
    // The sliced plate from Preview goes to the door monitor's queue.
    { name: 'device-queued', run: click('#d-queue-plate') + `document.querySelector('#d-queue-plate').scrollIntoView({ block: 'start' });`, wait: 2200 },
    { name: 'preferences', run: go('preferences', { category: 'appearance' }) },
    { name: 'preferences-search', run: type('#ws-preferences input[type=search]', 'plug'), wait: 700, after: type('#ws-preferences input[type=search]', '') },
    { name: 'two-key', run: go('preferences', { category: 'general' }) + `[...document.querySelectorAll('#ws-preferences .g-prow button')].find((b) => b.textContent === 'Reset').click();`, wait: 1000, after: escape },
    { name: 'command-palette', run: click('#btn-palette'), wait: 1000, after: escape },
    { run: pref('theme', 'light'), wait: 300 },
    { name: 'home-light', run: go('home') },
    { name: 'prepare-light', run: go('prepare') },
    { name: 'preview-light', run: go('preview') },
    { name: 'project-light', run: go('project') },
    { run: pref('accent', 'violet'), wait: 300 },
    { name: 'preferences-light-violet', run: go('preferences', { category: 'appearance' }) },
    // The stand-in printer now reports that its print failed, which raises the full-screen alarm.
    { run: pref('theme', 'dark') + pref('accent', 'green') + go('device'), wait: 500 },
    { printer: { gcode_state: 'FAILED', print_error: 50364419 }, run: `await window.bsg.printers.command(window.bsgUi.printers().list[0].id, 'pushall');`, wait: 1800 },
    { name: 'problem-printer-fault', after: `[...document.querySelectorAll('.g-alarm button')].find((b) => b.textContent.trim() === 'Not now').click();` },
  ],
};
