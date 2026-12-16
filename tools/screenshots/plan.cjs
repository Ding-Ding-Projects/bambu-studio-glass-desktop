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
const commit = (sel, value) => `{ const i = document.querySelector(${JSON.stringify(sel)}); i.value = ${JSON.stringify(value)}; i.dispatchEvent(new Event('change', { bubbles: true })); }`;
// Clicks the 3D view where a point on the plate shows, through the plate's own pointer hooks.
const tap = (which, part) => `{ const v = window.bsgUi.plateViewer, b = window.bsgUi.plate.boxes()[${which}], m = v.viewProj;
  const p = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.max[2] * ${part}];
  const cx = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], cy = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], cw = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
  const r = v.canvas.getBoundingClientRect(), ray = v.rayAt(r.left + ((cx / cw + 1) / 2) * r.width, r.top + ((1 - cy / cw) / 2) * r.height);
  if (v.hooks.down(ray)) v.hooks.up(ray); else v.hooks.click(ray); }`;
// Drags across an object in the 3D view, from the left of its box to the right, at a height.
const stroke = (which, part) => `{ const v = window.bsgUi.plateViewer, b = window.bsgUi.plate.boxes()[${which}], m = v.viewProj, r = v.canvas.getBoundingClientRect();
  const at = (u) => { const p = [b.min[0] + (b.max[0] - b.min[0]) * u, (b.min[1] + b.max[1]) / 2, b.max[2] * ${part}];
    const cx = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], cy = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], cw = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    return v.rayAt(r.left + ((cx / cw + 1) / 2) * r.width, r.top + ((1 - cy / cw) / 2) * r.height); };
  if (v.hooks.down(at(0.2), {})) { for (let k = 1; k <= 24; k++) v.hooks.move(at(0.2 + 0.6 * k / 24)); v.hooks.up(at(0.8)); } }`;
const totpNow = `const __totp = async (b32) => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, v = 0; const out = [];
  for (const c of b32) { v = (v << 5) | A.indexOf(c); bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } }
  const k = await crypto.subtle.importKey('raw', new Uint8Array(out), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const m = new DataView(new ArrayBuffer(8)); m.setUint32(4, Math.floor(Date.now() / 30000));
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', k, m.buffer)); const o = h[19] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1000000).padStart(6, '0'); };`;
const escape = `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));`;
// Sample prints for Print history, spread over the last week from the moment the pictures are taken.
const samplePrints = () => {
  const now = Date.now(), h = 3600000, ink = (name, colour) => ({ name, colour });
  const rows = [
    ['Hinge bracket set.3mf', 1, 'X1 Carbon, workshop', [ink('PLA Basic', '#00AE42')], 38, 2, 1.7, 'finished'],
    ['Phone stand.3mf', 1, 'X1 Carbon, workshop', [ink('PLA Basic', '#0086D6')], 84, 21, 3.08, 'finished'],
    ['Shoe insole TPU.3mf', 1, 'P1S, garage', [ink('TPU 95A', '#161616')], 47, 26, 4.37, 'cancelled'],
    ['Hinge bracket set.3mf', 2, 'X1 Carbon, workshop', [ink('PLA Basic', '#00AE42')], 36, 50, 1.63, 'finished'],
    ['Cable clip x12.3mf', 1, 'P1S, garage', [ink('PLA Matte', '#7D6556')], 23, 75, 0.85, 'failed'],
    ['Gridfinity bin 2x3.3mf', 1, 'X1 Carbon, workshop', [ink('PETG HF', '#2BB3B3')], 141, 98, 5.2, 'finished'],
    ['Raspberry Pi case.3mf', 1, 'X1 Carbon, workshop', [ink('PLA Basic', '#161616'), ink('PLA Basic', '#FF6A13')], 54, 120, 2.03, 'finished'],
    ['Desk organiser.3mf', 1, 'P1S, garage', [ink('PLA Matte', '#F55A74')], 212, 140, 7.5, 'finished'],
  ];
  const entries = rows.map(([file, plate, printer, inks, grams, ago, hours, result], i) => ({
    id: `sample${i}`, printerId: printer.startsWith('X1') ? 'x1' : 'p1s', printer, file, job: file.replace(/\.3mf$/, ''), plate, inks, grams,
    estimate: Math.round(hours * 3600), sentAt: now - ago * h - 60000, startedAt: now - ago * h, endedAt: result === 'cancelled' || result === 'failed' ? now - ago * h + hours * h * 0.4 : now - ago * h + hours * h, result, from: 'app' }));
  entries.unshift({ id: 'sample-live', printerId: 'x1', printer: 'X1 Carbon, workshop', file: 'Twisted vase.3mf', job: 'Twisted vase', plate: 1, inks: [ink('PLA Silk', '#C0C0C0')], grams: 96, estimate: 13000, sentAt: now - 0.8 * h, startedAt: now - 0.78 * h, endedAt: null, result: 'printing', from: 'app' });
  return JSON.stringify({ version: 1, entries });
};
const rightClick = (sel) => `{ const n = document.querySelector(${JSON.stringify(sel)}); const r = n.getBoundingClientRect(); n.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 120, clientY: r.top + 40 })); }`;

module.exports = {
  size: { width: 1440, height: 900 },
  // Prepare shows the full slicing engine's presets, served here by the stand-in in app/tests.
  fullEngine: true,
  // The Door monitor card connects to a real door monitor started by main.cjs.
  doorMonitor: true,
  // The stand-in's small preset set holds X1 Carbon processes and Inks, so start on that printer.
  seed: {
    'slicer-presets.json': JSON.stringify({ vendor: 'BBL', printer: 'Bambu Lab X1 Carbon 0.4 nozzle' }),
    'print-history.json': samplePrints(),
    // Slice places with sample names. No secrets are seeded, so GitHub Actions and the slice
    // service show as not set up; the host name of the Docker host ends in .invalid, so a slice
    // sent there fails for real without reaching any machine.
    'destinations.json': JSON.stringify({
      selected: 'local', waitMinutes: 20, fallBack: 'ask',
      list: [
        { id: 'd-github', kind: 'github-actions', label: 'GitHub Actions', settings: { repo: 'bsg-slicing' }, secrets: {} },
        { id: 'd-aws', kind: 'aws', label: 'Print farm on AWS', settings: { profile: 'print-farm', region: 'us-east-1', bucket: 'print-farm-slices', instance: 'i-0123456789abcdef0' }, secrets: {} },
        { id: 'd-service', kind: 'docker-service', label: 'Slice service', settings: { url: 'http://192.168.1.20:8791' }, secrets: {} },
        { id: 'd-win11', kind: 'windows-vm', label: 'Windows 11 virtual machine', settings: { host: 'win11-slicer', user: 'slicer' }, secrets: {} },
        { id: 'd-nas', kind: 'docker-ssh', label: 'Studio NAS', settings: { host: 'studio-nas.invalid', user: 'slicer' }, secrets: {} },
      ],
    }),
  },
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
    { name: 'project-parts', run: click('.g-project-tabs [data-tab="parts"]'), wait: 700 },
    { name: 'project-files', run: click('.g-project-tabs [data-tab="files"]'), wait: 700 },
    // Versions: the file is saved again with one more plate and a finer process, then looked at again.
    { project: (S) => ({ process: '0.16mm Optimal @BBL X1C', plates: [...S.plates, { ...S.plates[2], name: 'Spare pins' }] }), run: click('.g-project-tabs [data-tab="versions"]'), wait: 400 },
    { name: 'project-versions', run: click('#btn-project-lookagain'), wait: 1500, after: click('.g-project-tabs [data-tab="plates"]') + "document.querySelectorAll('.g-toast').forEach((t) => t.remove());" },
    { run: go('prepare') + click('#btn-open-model'), pick: 'model', wait: 1800 },
    { name: 'prepare' },
    { name: 'dropdown', run: "[...document.querySelectorAll('#card-printer .g-combo-btn')].find((b) => b.offsetParent)?.click();", wait: 600, after: escape },
    { name: 'context-menu', run: rightClick('#card-process'), wait: 600, after: escape },
    // Two settings changed from the process preset, so the panel marks them.
    { name: 'prepare-changed', run: fill('#opt-infill', '25') + `document.querySelector('#opt-infill').dispatchEvent(new Event('change', { bubbles: true }));` + click('#walls-more') + `document.querySelector('#card-process').scrollIntoView({ block: 'start' });`, wait: 900 },
    // The info button beside Wall loops: Explain with the playground moved to 5 loops, then Guided steps.
    { name: 'info-icon', run: click('#card-process .g-pi-btn[data-info=wall_loops]') + fill('.g-pi .g-pi-play input[type=range]', '5'), wait: 1000 },
    { name: 'info-icon-steps', run: click('.g-pi .g-pi-tabs button[data-v=steps]'), wait: 900, after: escape },
    // All process settings opens the Process settings page: Quality first, then Strength with the two changes, then the Ink heat.
    { name: 'prepare-all-settings', run: click('#btn-all-settings'), wait: 1600 },
    { name: 'prepare-all-settings-edit', run: click('#pd-list .g-pd-row[data-key=sparse_infill_density]'), wait: 1300 },
    { name: 'prepare-all-settings-search', run: type('#prep-all input[type=search]', 'brim'), wait: 1300, after: type('#prep-all input[type=search]', '') },
    { name: 'process-settings', run: click('#pd-full'), wait: 1400 },
    { name: 'process-settings-strength', run: click('#ps-sections .g-ps-sec:nth-child(2)'), wait: 1400 },
    { name: 'process-settings-ink', run: click('#ps-tab-ink'), wait: 1200, after: click('#ps-tab-process') + escape },
    { name: 'prepare-ink', run: click('#ink-slots .is-add') + `document.querySelector('#prep-settings').scrollTop = 0;`, wait: 1200 },
    // Ink use: synced from the Ink Dispenser (each slot names its tray), an object selected and the
    // PETG slot picked while the object is still on Ink 1, then the object moved onto that Ink.
    { run: click('#btn-sync-ink'), wait: 4500 },
    { name: 'prepare-ink-use', run: click('#obj-list .g-prep-objpick') + click('#ink-slots .g-prep-slotwrap:nth-child(3) .g-prep-slot') + `document.querySelector('#card-ink').scrollIntoView({ block: 'start' });`, wait: 1400 },
    // The Ink map: trays, Inks and objects wired together, with what to fix.
    { name: 'ink-map', run: `window.bsgUi.showWorkspace('inkmap');`, wait: 1800 },
    { name: 'ink-map-fix', run: `document.querySelector('#im-fixes').scrollIntoView({ block: 'center' });`, wait: 900, after: `window.bsgUi.showWorkspace('prepare');` },
    { name: 'prepare-ink-moved', run: click('#btn-ink-selected'), wait: 1200, after: `window.bsgUi.plate.assignInk(1, 'all');` },
    // Remove Ink, as Bambu Studio deletes a filament: the menu on a slot, then the two keys that guard it.
    { name: 'prepare-ink-menu', run: click('#ink-slots .g-prep-slotwrap:nth-child(3) .g-prep-slotmore'), wait: 900, after: escape },
    { name: 'prepare-ink-remove', run: `window.bsgUi.preparePanel.removeInk(3);`, wait: 1200, after: escape },
    // Print melodies: the card, the window for one stage, a pick with its preview playing, a seasonal theme.
    { name: 'prepare-melodies', run: `document.querySelector('#card-melodies').scrollIntoView({ block: 'center' });`, wait: 500 },
    { name: 'melodies', run: click('#btn-melodies') + choose('#mel-stage', 'bed_heating'), wait: 2800 },
    { name: 'melodies-picked', run: `[...document.querySelectorAll('#mel-list .g-mel-use')].find((b) => !b.disabled)?.click(); document.querySelectorAll('#mel-list .g-mel-play')[1]?.click();`, wait: 900 },
    { name: 'melodies-random', run: click('.g-mel-stage button[aria-label^="Random tune for Homing"]'), wait: 900, after: click('.g-mel-stage button[aria-label^="Random tune for Homing"]') },
    { name: 'melodies-theme', run: click('#mel-list .g-mel-play.is-x') + choose('#mel-theme', 'winter') + click('#mel-theme-apply'), wait: 900 },
    { run: click('#mel-reset') + `[...document.querySelectorAll('#mel-list .g-mel-use')].find((b) => !b.disabled)?.click();` + click('#mel-save'), wait: 700, after: escape },
    { run: `document.querySelector('#prep-settings').scrollTop = 0;`, wait: 300 },
    // The slice card, half way and then with the result.
    { run: pref('previewAfterSlice', false), wait: 300 },
    { name: 'prepare-slicing', run: click('#btn-slice'), wait: 700 },
    { name: 'prepare-sliced', wait: 2200 },
    { run: click('#btn-res-back'), wait: 400 },
    // What the slicer found, on the slice card: a path off the plate keeps Print plate off, as in Bambu Studio.
    { name: 'prepare-slice-notes', standIn: {
      toolpath_outside: true, gcode_check: 4, conflict: { object1: 'Twisted vase', object2: 'Twisted vase 2', height: 12.4, layer: 61 },
      slice_warnings: [{ msg: 'smooth_timelapse_without_prime_tower', level: 1, error_code: '10014002', params: [] }],
      step_warnings: [{ text: 'When the infill pattern is 3D Honeycomb, Honeycomb, or Gyroid, the printer produces significant vibration and noise when printing at high acceleration. It is recommended to reduce the infill acceleration.', critical: false }],
    }, run: click('#btn-slice'), wait: 2600 },
    { standIn: null, run: click('#btn-res-back') + click('#btn-slice'), wait: 2600 },
    { run: click('#btn-res-back'), wait: 400 },
    // Where to slice: the picker, Slice places, a place that fails, and the drumroll.
    { name: 'prepare-where', run: click('#btn-slice-where'), wait: 900, after: escape },
    { name: 'prepare-places', run: `window.bsgUi.destinations.openPlaces('d-nas');`, wait: 1000, after: escape },
    { run: `await window.bsg.destinations.select('d-nas'); await window.bsgUi.destinations.refresh();`, wait: 400 },
    { name: 'prepare-place-failed', run: click('#btn-slice'), wait: 3000 },
    { run: click('#slice-fail .g-btn[data-g=cta]'), wait: 2500 },
    { run: click('#btn-res-back') + `await window.bsg.destinations.select('local'); await window.bsgUi.destinations.refresh();`, wait: 400 },
    // GitHub's answer for an account with Actions turned off is sample data handed to the slice card.
    { name: 'prepare-drumroll', run: `window.bsgUi.destinations.showFailure({ ok: false, code: 'actions-disabled', error: 'GitHub Actions is turned off for octo-maker.', destination: { id: 'd-github', kind: 'github-actions', label: 'GitHub Actions' }, step: 'send', stepLabel: 'Sending the model', canRetry: true, canFallBack: true, drumroll: true, disabled: { kind: 'user', name: 'octo-maker' } });`, wait: 3600 },
    { run: `[...document.querySelectorAll('#slice-fail button')].pop()?.click();` + `document.querySelector('#slice-card').hidden = true;` + pref('previewAfterSlice', true), wait: 400 },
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
    { name: 'home-update-coming', github: 'coming', run: go('home') + `await window.bsg.updates.check();`, wait: 1500 },
    { name: 'home-update-ready', github: 'ready', run: `await window.bsg.updates.check();`, wait: 1800, after: `await window.bsg.updates.later();` },
    { name: 'device-empty', run: go('device') },
    { name: 'device-add', run: `window.bsgUi.device.openAdd();` + fill('#pf-name', 'Workshop X1C') + fill('#pf-host', '127.0.0.1'), wait: 1100 },
    { run: fill('#pf-name', 'Workshop X1C') + fill('#pf-host', '127.0.0.1') + fill('#pf-serial', 'PRINTER.serial', true) + fill('#pf-code', 'PRINTER.accessCode', true) + click('#printer-form button[type=submit]'), wait: 1500 },
    // Saving the printer connects it by itself; press Connect only if that has not happened, since
    // pressing it on a connected printer disconnects it.
    { run: `for (let i = 0; i < 40 && !window.bsgUi.printers().connected.length; i++) await new Promise((r) => setTimeout(r, 250));`
      + `if (!window.bsgUi.printers().connected.length) document.querySelector('#d-connect').click();`, wait: 2500 },
    { name: 'device' },
    { name: 'device-narrow', size: { width: 1040, height: 700 }, wait: 700 },
    { size: { width: 1440, height: 900 }, wait: 400 },
    // Ten minutes of temperatures and forty of progress, so the live lines have a shape.
    { name: 'device-live', run: `window.bsgUi.device.seedHistory({ progress: [[40, 0], [36, 4], [32, 8], [28, 12], [24, 17], [20, 21], [16, 26], [12, 30], [8, 34], [4, 38], [0.05, 42]], nozzle: [[10, 182], [9, 196], [8, 207], [7, 214], [6, 218], [5, 220], [4, 219], [3, 221], [2, 220], [1, 219.4]], bed: [[10, 31], [9, 38], [8, 45], [7, 50], [6, 53], [5, 55], [4, 55], [3, 54.6], [2, 55], [1, 54.9]], left: [[10, 170], [9, 188], [8, 201], [7, 210], [6, 216], [5, 219], [4, 220], [3, 219], [2, 220], [1, 219.2]], chamber: [[10, 27], [9, 27.5], [8, 28.2], [7, 28.8], [6, 29.3], [5, 29.8], [4, 30.2], [3, 30.5], [2, 30.8], [1, 30.9]] });`, wait: 1400 },
    { name: 'device-more', run: click('#d-more'), wait: 600, after: escape },
    { name: 'device-account', run: `window.bsgUi.device.openAccount();`, wait: 1100, after: escape },
    // The Door chime card and the Door monitor card before the monitor is connected.
    { name: 'device-door', run: `document.querySelector('#card-door-chime').scrollIntoView({ block: 'end' });`, wait: 900 },
    { name: 'device-door-chime', run: click('#card-door-chime .g-combo-btn'), wait: 700, after: escape },
    { run: click('#dc-on') + fill('#dm-url-in', '127.0.0.1:18790') + fill('#dm-pw-in', 'MONITOR.password', true) + click('#dm-connect'), wait: 2500 },
    { name: 'device-door-monitor', run: `document.querySelector('#card-door-monitor').scrollIntoView({ block: 'end' });`, wait: 900 },
    // The sliced plate from Preview goes to the door monitor's queue.
    { name: 'device-queued', run: click('#d-queue-plate') + `document.querySelector('#d-queue-plate').scrollIntoView({ block: 'start' });`, wait: 2200 },
    // Send print: the stand-in printer is now idle, with an Ink Dispenser, and a print project goes to it.
    { printer: { gcode_state: 'IDLE', mc_percent: 0, mc_remaining_time: 0, layer_num: 0, subtask_name: '', nozzle_diameter: '0.4',
      ams: { ams: [{ id: '0', humidity_raw: '18', tray: [
        { id: '0', tray_type: 'PLA', tray_color: '00AE42FF', tray_sub_brands: 'PLA Basic', remain: 72 },
        { id: '1', tray_type: 'PLA', tray_color: 'F4F4F4FF', tray_sub_brands: 'PLA Basic', remain: 40 },
        { id: '2', tray_type: 'PETG', tray_color: '2B2B2BFF', tray_sub_brands: 'PETG HF', remain: 90 },
        { id: '3' }] }] },
      vt_tray: { id: '254', tray_type: 'TPU', tray_color: 'D02828FF', tray_sub_brands: 'TPU 95A', remain: -1 } },
      run: `await window.bsg.printers.command(window.bsgUi.printers().list[0].id, 'pushall');`, wait: 1500 },
    { name: 'device-ink', run: `document.querySelector('#card-dispenser').scrollIntoView({ block: 'center' });`, wait: 1200 },
    { name: 'device-ink-search', run: type('#dis-search input[type=search]', 'PETG'), wait: 700, after: type('#dis-search input[type=search]', '') },
    // Back in Prepare with the printer connected: Sync names each Ink's tray, and the PETG slot
    // is picked while the object still prints with Ink 1, so the card says so.
    { name: 'prepare-ink-sync', run: go('prepare') + click('#btn-sync-ink'), wait: 4500, after: click('#sync-use') },
    { name: 'prepare-ink-trays', run: `document.querySelector('#card-ink').scrollIntoView({ block: 'start' });`, wait: 1200,
      after: click('#obj-list .g-prep-objpick') + click('#ink-slots .g-prep-slotwrap:nth-child(3) .g-prep-slot') },
    { name: 'prepare-ink-trays-pick', run: `document.querySelector('#card-ink').scrollIntoView({ block: 'start' });`, wait: 1200 },
    // The Ink picker: loaded Inks first with what picking one changes, then every PETG preset.
    { name: 'prepare-ink-picker', run: click('#btn-pick-ink'), wait: 2200 },
    { name: 'prepare-ink-picker-all', run: click('.g-pk-tabs button:nth-child(3)') + type('.g-dialog input[type=search]', 'PETG'), wait: 1800, after: escape },
    { name: 'prepare-flush', run: click('#btn-flush'), wait: 2200 },
    { name: 'prepare-flush-hand', run: commit('.g-fl-cell:not(.is-same) input', '480') + commit('#fl-mult', '1.2'), wait: 1500, after: escape },
    { name: 'prepare-ink-edit', run: click('.g-prep-slotedit'), wait: 2000 },
    { name: 'prepare-ink-edit-colour', run: click('.g-ie-sw:nth-child(4)') + commit('#ie-nozzle', '230'), wait: 1200, after: escape },
    // The Ink map with the Ink Dispenser read: each tray wired to its Ink, and on to the objects.
    { name: 'ink-map-trays', run: go('inkmap'), wait: 1800, after: go('device') },
    { name: 'device-camera', run: `document.querySelector('#card-camera').scrollIntoView({ block: 'center' });` + click('#cam-toggle'), wait: 3500 },
    { run: click('#cam-toggle'), wait: 500 },
    { name: 'send-print', run: `document.querySelector('#d-send-file').scrollIntoView({ block: 'center' });` + click('#d-send-file'), pick: 'project', wait: 2000 },
    { name: 'send-print-slot', run: click('.g-sp-map .g-combo-btn'), wait: 700, after: escape },
    { name: 'send-print-sent', run: click('#sp-send'), wait: 3500, after: escape },
    // An H2C's two toolheads and its hotend rack, as the printer reports them: hex position ids,
    // an exist bitmask (R3 reports a hotend but is empty), type strings and a hotend it cannot read.
    { printer: { gcode_state: 'IDLE', mc_percent: 0, mc_remaining_time: 0, layer_num: 0, subtask_name: '', nozzle_diameter: '0.4',
      device: { holder: { stat: 1, info: 0 }, extruder: { state: 2, info: [{ id: 0, hnow: 0, info: 8 }, { id: 1, hnow: 1, info: 8 }] },
        nozzle: { exist: 0b1011 << 16 | 0b11, info: [
          { id: 0, type: 'HS01-0.4', diameter: 0.4, stat: 0, wear: 12 }, { id: 1, type: 'HH00-0.6', diameter: 0.6, stat: 0 },
          { id: 16, type: 'HH01-0.4', diameter: 0.4, stat: 0 }, { id: 17, type: 'N/A', diameter: 0, stat: 4 },
          { id: 18, type: 'HS00-0.8', diameter: 0.8, stat: 0 }, { id: 19, type: 'HS01-0.2', diameter: 0.2, stat: 0 }] } } },
      run: `await window.bsg.printers.command(window.bsgUi.printers().list[0].id, 'pushall');`, wait: 1500 },
    { name: 'device-rack', run: `document.querySelector('#card-rack').scrollIntoView({ block: 'center' });`, wait: 1200 },
    // A carbon fibre Ink on a stainless steel hotend: Send warns, as Bambu Studio does, and still sends.
    { printer: { gcode_state: 'IDLE', mc_percent: 0, mc_remaining_time: 0, layer_num: 0, subtask_name: '', nozzle_diameter: '0.4',
      device: { holder: { stat: 1, info: 0 }, extruder: { state: 2, info: [{ id: 0, hnow: 0, info: 8 }, { id: 1, hnow: 1, info: 8 }] },
        nozzle: { exist: 0b11, info: [{ id: 0, type: 'HS00-0.4', diameter: 0.4, stat: 0, wear: 3 }, { id: 1, type: 'HH00-0.6', diameter: 0.6, stat: 0 }] } } },
      project: (S) => ({ process: '0.16mm Optimal @BBL X1C', plates: [...S.plates, { ...S.plates[2], name: 'Spare pins' }],
        inks: S.inks.map((k, i) => (i === 0 ? { ...k, type: 'PLA-CF', name: 'Bambu PLA-CF @BBL X1C', hrc: 40 } : k)) }),
      run: `await window.bsg.printers.command(window.bsgUi.printers().list[0].id, 'pushall');`, wait: 1500 },
    { name: 'send-print-hard', run: `document.querySelector('#d-send-file').scrollIntoView({ block: 'center' });` + click('#d-send-file'), pick: 'project', wait: 2000, after: escape },
    { project: (S) => ({ process: '0.16mm Optimal @BBL X1C', plates: [...S.plates, { ...S.plates[2], name: 'Spare pins' }] }), wait: 200 },
    // Nozzles in Prepare against the connected printer: matching first, then the printer is shown with a
    // 0.6 mm hotend on (put back after the Ink map shot), so the card says they disagree and offers two choices.
    { name: 'prepare-nozzle', run: go('prepare') + `document.querySelector('#card-printer').scrollIntoView({ block: 'start' });`, wait: 1500 },
    { name: 'prepare-nozzle-disagree', run: `{ const d = window.bsgUi.device; window.__keepConnected = d.connectedPrinters;
        d.connectedPrinters = () => window.__keepConnected().map((p) => ({ ...p, status: { ...p.status, nozzleDiameter: 0.6,
          nozzles: [{ id: 0, rack: false, exists: true, tool: 'nozzle', diameter: 0.6, flow: 'High Flow', material: 'Hardened steel', type: 'HH01-0.6' }] } }));
        document.dispatchEvent(new Event('bsg:printers')); }
      document.querySelector('#card-printer').scrollIntoView({ block: 'start' });`, wait: 1500 },
    { name: 'prepare-nozzle-kept', run: click('#nz-keep'), wait: 900 },
    { name: 'ink-map-nozzle', run: go('inkmap') + `document.querySelector('#im-fixes').scrollIntoView({ block: 'start' });`, wait: 1800,
      after: go('prepare') + `window.bsgUi.device.connectedPrinters = window.__keepConnected; document.dispatchEvent(new Event('bsg:printers'));` },
    { printer: { gcode_state: 'IDLE', mc_percent: 0, mc_remaining_time: 0, layer_num: 0, subtask_name: '', device: { nozzle: { info: [] } } },
      run: `await window.bsg.printers.command(window.bsgUi.printers().list[0].id, 'pushall');`, wait: 1200 },
    { name: 'preferences', run: go('preferences', { category: 'appearance' }) },
    { name: 'preferences-search', run: type('#ws-preferences input[type=search]', 'plug'), wait: 700, after: type('#ws-preferences input[type=search]', '') },
    // Sound and voice: a renamed window (the title bar follows), the sound rows, Reminders and the reminder card.
    { name: 'preferences-renamed', run: pref('displayName', 'Swift Print Studio') + go('preferences', { category: 'general' }), wait: 900 },
    { name: 'preferences-sound', run: pref('displayName', '') + go('preferences', { category: 'sound' }), wait: 900 },
    { name: 'preferences-reminders', run: go('preferences', { category: 'reminders' }), wait: 900 },
    { name: 'clean-up-reminder', run: go('prepare') + `window.bsgUi.voice.showMess(true);`, wait: 1400, after: `window.bsgUi.voice.closeMess();` },
    // Language modes: Cantonese, then bilingual with Cantonese under the English, then the wording check.
    { name: 'preferences-language', run: go('preferences', { category: 'region' }), wait: 900 },
    { name: 'cantonese-prepare', run: pref('language', 'yue') + go('prepare'), wait: 1400 },
    { name: 'cantonese-preferences', run: go('preferences', { category: 'sound' }), wait: 1200 },
    { name: 'bilingual-prepare', run: pref('language', 'both') + go('prepare'), wait: 1400 },
    { name: 'bilingual-beside-home', run: pref('languageLayout', 'beside') + go('home'), wait: 1400 },
    { name: 'wording-check', run: pref('languageLayout', 'under') + go('preferences', { category: 'region' }) + `window.bsgUi.wording.wordingCheck();`, wait: 1400, after: escape + pref('language', 'en') },
    { name: 'two-key', run: go('preferences', { category: 'general' }) + `[...document.querySelectorAll('#ws-preferences .g-prow button')].find((b) => b.textContent === 'Reset').click();`, wait: 1000 },
    // The two keys in motion: one key turned, both turned and the slide part way, then the slide at the end
    // (the picture is taken before the go-ahead fires, and Escape closes it).
    { name: 'two-key-turning', run: `document.querySelectorAll('.g-2k-key')[0].click();`, wait: 700 },
    { name: 'two-key-sliding', run: `document.querySelectorAll('.g-2k-key')[1].click(); { const r = document.querySelector('.g-2k-range'); r.value = '72'; r.dispatchEvent(new Event('input', { bubbles: true })); }`, wait: 900 },
    { name: 'two-key-open', run: `{ const r = document.querySelector('.g-2k-range'); r.value = '100'; r.dispatchEvent(new Event('input', { bubbles: true })); }`, wait: 300,
      // The full slide resets every setting, so the dark theme the plan opens with is put back.
      after: escape + `await window.bsgUi.setPref("theme", "dark");` },
    // Comfort and focus: the group, a words file dragged over the window, then in use, its list,
    // School mode being turned on and then on, the schedule rules, and the focus modes on Prepare.
    { name: 'preferences-comfort', run: go('preferences', { category: 'comfort' }), wait: 900 },
    { name: 'words-drop', run: `{ const t = new DataTransfer(); t.items.add(new File(['{}'], 'my-words.json', { type: 'application/json' })); window.dispatchEvent(new DragEvent('dragover', { dataTransfer: t, bubbles: true, cancelable: true })); }`, wait: 900,
      after: `window.dispatchEvent(new DragEvent('dragleave', { bubbles: true }));` },
    { name: 'words-in-use', run: go('prepare') + `await window.bsgUi.comfort.useWordsText(JSON.stringify({ schemaVersion: 1, entries: { Slice: 'Cook', Plate: 'Tray', Objects: 'Things' } }), 'my-words.json', 90);`, wait: 1400 },
    { name: 'words-list', run: go('preferences', { category: 'comfort' }) + `window.bsgUi.comfort.actions.wordsList();`, wait: 900, after: escape },
    { name: 'school-turn-on', run: `window.bsgUi.comfort.actions.school();`, wait: 600, after: escape },
    { name: 'school-on', run: pref('wordsEntries', null) + pref('school', { on: true, lock: null }) + pref('schoolName', 'Room 12') + go('preferences', { category: 'comfort' }), wait: 1200,
      after: pref('school', { on: false, lock: null }) + pref('schoolName', '') },
    { name: 'schedule', run: pref('rules', [
      { id: 'evenings', setting: 'theme', value: 'light', days: 'every', from: '00:00', to: '00:00', label: 'Light all day', enabled: true },
      { id: 'work', setting: 'accent', value: 'teal', days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00', label: 'Work hours', enabled: true },
      { id: 'night', setting: 'motion', value: 'reduced', days: 'every', from: '22:00', to: '07:00', label: 'Calm nights', enabled: true },
    ]) + go('preferences', { category: 'comfort' }) + `window.bsgUi.comfort.actions.scheduleEdit();`, wait: 1600, after: escape },
    { name: 'preferences-in-force', run: go('preferences', { category: 'appearance' }), wait: 1000, after: pref('rules', []) },
    { name: 'preferences-files', run: `const i = await window.bsg.appInfo(); await window.bsgUi.setPref('projectFolder', i.userData);` + go('preferences', { category: 'files' }), wait: 1000 },
    { name: 'path-drop-over', run: `const f = document.querySelector('#ws-preferences [data-key=gcodeFolder] .g-pathfield'); f.classList.add('is-over'); f.querySelector('.g-pathstat').textContent = 'Drop one folder at a time. 2 were dropped, so nothing changed.'; f.querySelector('.g-pathstat').dataset.tone = 'danger';`, wait: 900,
      after: pref('projectFolder', '') + `document.querySelectorAll('.g-pathfield.is-over').forEach((f) => f.classList.remove('is-over'));` },
    { name: 'focus-prepare', run: pref('focusTime', true) + pref('focusOne', true) + pref('focusDim', true) + go('prepare'), wait: 1600,
      after: pref('focusTime', false) + pref('focusOne', false) + pref('focusDim', false) },
    { name: 'help', run: go('help', { part: 'help' }), wait: 1600 },
    { name: 'help-article', run: `document.querySelectorAll('#ws-help .g-help-item')[3]?.click();`, wait: 1200 },
    { name: 'help-search', run: type('#ws-help .g-help-side input', 'printer'), wait: 1200, after: type('#ws-help .g-help-side input', '') },
    { name: 'whats-new', run: go('help', { part: 'new' }), wait: 1600 },
    { name: 'whats-new-filter', run: click('#ws-help .g-help-kind[data-kind="Fix"]'), wait: 900, after: click('#ws-help .g-help-kind[data-kind="Fix"]') },
    { name: 'help-notes', run: go('help', { part: 'notes' }) + `window.bsgUi.help.views().notes.showNote(${JSON.stringify({"id": "shot", "title": "Sample release notes", "kind": "Release notes", "by": "a publisher", "date": "2026-12-12T14:00:00Z", "body": "## What changed\n\nHelp now opens with no internet :tada:\n\n- Safe text <b>only</b>\n- A [web link](https://github.com) and a [bad link](javascript:alert(1))\n\n```\nnpm test\n```\n\n![a picture](https://example.com/a.png)"})});`, wait: 1200 },
    { name: 'help-notes-empty', run: `window.bsgUi.help.views().notes.showNote({ id: 'empty', title: 'v0.0.0', kind: 'Release notes', by: 'a publisher', date: '2026-12-12T14:00:00Z', body: '' });`, wait: 900 },
    { name: 'home-provenance', run: go('home'), wait: 1200 },
    // The Base64 toolkit: text encoded, a strict decoding error, a file streamed beside itself, and the round trip check.
    { name: 'base64', run: go('tools'), wait: 1400 },
    { name: 'base64-decode-error', run: `window.bsgUi.base64.set({ st: { mode: 'decode', variant: 'standard', strict: true }, text: 'SGluZ2UgYnJhY2tldCBzZXQ!' });`, wait: 1200 },
    { name: 'base64-file', pick: 'gcode', run: `window.bsgUi.base64.set({ st: { mode: 'encode' } }); await window.bsgUi.base64.runFile(await window.bsg.tools.b64Pick());`, wait: 1200 },
    { name: 'base64-roundtrip', run: `window.bsgUi.base64.set({ st: { mode: 'encode', variant: 'url' }, text: 'Hinge bracket set, plate 1, PLA Basic' }); await window.bsgUi.base64.roundTrip();`, wait: 1600, after: `document.querySelector('.g-b64-rt').hidden = true;` },
    { name: 'types', run: go('types'), wait: 1400 },
    { name: 'types-table', run: `window.bsgUi.types.set({ view: 'table', sel: '$.plates' });`, wait: 1000 },
    { name: 'types-lock', run: `window.bsgUi.types.set({ view: 'tree', lock: true, sel: '$.layerHeight' }); window.bsgUi.types.set({ change: ['$.layerHeight', '0.16', 'layerHeight to string'] });`, wait: 1200 },
    { name: 'types-python', run: `window.bsgUi.types.undo(); window.bsgUi.types.set({ lock: false, lang: 'python', just: false, fromNode: true, sel: '$.plates' });`, wait: 1200 },
    // Project notes, seeded with a few notes for the open project; the newest one opens.
    // Notes belong to a project, so the project's own tab comes first (a G-code tab may be in front).
    { run: `await window.bsgUi.sessions.items().find((d) => /^Hinge bracket set/.test(d.label))?.run();`, wait: 900 },
    { name: 'notes', run: go('notes') + `const api = window.bsg.notes; const p = window.bsgUi.project().path;
      const para = (t) => ({ t: 'p', runs: [{ text: t }] });
      for (const t of ['Shipping checklist', 'Assembly steps', 'Calibration log', 'Customer brief']) await api.create(p, { blocks: [{ t: 'h1', runs: [{ text: t }] }, para('Kept with this project.')] });
      const r = await api.create(p, { blocks: [
        { t: 'h1', runs: [{ text: 'Print notes for the hinge bracket set' }] },
        para('Plate 1 holds the eight hinge pins in PLA Basic. Plate 2 holds the brackets in PETG HF, printed at 0.20 mm with three wall loops.'),
        { t: 'p', runs: [{ text: 'Use a ' }, { text: 'glue stick on the textured PEI plate', b: true }, { text: ' for PETG HF, then wash it off with warm water.' }] },
        { t: 'ul', items: [[{ text: 'Dry PETG HF at 65 \u00b0C for 6 hours before plate 2.' }], [{ text: 'Brim of 5 mm on plate 2 only.' }], [{ text: 'Check the first layer scan before leaving the printer.' }]] },
        { t: 'table', head: true, rows: [['Plate', 'Ink', 'Layer', 'Time'], ['Plate 1', 'PLA Basic', '0.16 mm', '36 min'], ['Plate 2', 'PETG HF', '0.20 mm', '2 h 58 min']] }] });
      await api.save(p, r.note.id, { blocks: [{ t: 'h1', runs: [{ text: 'Print notes for the hinge bracket set' }] }, para('First draft.')] });
      await api.save(p, r.note.id, r.note.doc);
      await api.label(p, 2, 'Brackets, PETG HF, brim');
      await window.bsgUi.notes.refresh(true); window.bsgUi.notes.plate(2);
      const b = window.bsgUi.notes.editor.querySelector('strong'); const range = document.createRange(); range.selectNodeContents(b); window.bsgUi.notes.editor.focus(); const s = window.getSelection(); s.removeAllRanges(); s.addRange(range);`, wait: 1500 },
    { name: 'notes-paste', run: `const n = window.bsgUi.notes; const e = n.editor; const r = document.createRange(); r.selectNodeContents(e); r.collapse(false); const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
      n.pasteHtml('<h2>From the ink maker</h2><script>alert(1)<\\/script><p style="color:red">Keep PETG HF <em>sealed</em> with a <a href="javascript:alert(1)">desiccant</a>. <img src="https://example.com/x.png"> See <a href="https://example.com/petg">the drying guide</a>.</p>', '');
      await window.bsgUi.notes.setSettings({ toolbar: 'minimal' });`, wait: 1500 },
    { name: 'notes-history', run: `await window.bsgUi.notes.setSettings({ toolbar: 'full' }); window.bsgUi.notes.history();`, wait: 1200, after: escape },
    { name: 'convert', pick: 'project', run: go('convert') + `await window.bsgUi.convert.pick();`, wait: 1400 },
    { name: 'convert-queue', run: `const c = window.bsgUi.convert; await c.start(); c.set({ target: 'obj' }); await new Promise((r) => setTimeout(r, 300)); await c.start(); c.set({ target: 'ply' }); await new Promise((r) => setTimeout(r, 300)); await c.start();`, wait: 6000 },
    { name: 'convert-lossy', run: `window.bsgUi.convert.set({ target: 'amf', show: 'done' });`, wait: 1200 },
    { name: 'colour', run: go('colour') + `localStorage.setItem('bsg.colour.recent', JSON.stringify(['#FF6A13', '#0086D6', '#F55A74', '#FEC600', '#5E43B7', '#2BB3B3', '#C12E1F', '#61C680', '#7D6556', '#A3D8E1'])); window.bsgUi.colour.open(0); window.bsgUi.colour.set('#00AE42');`, wait: 1400 },
    { name: 'colour-oklch', run: `const c = window.bsgUi.colour; c.space('oklch'); c.type('oklch(72% 0.3 30)'); c.findInk('matte');`, wait: 1200 },
    { name: 'colour-applied', run: `const c = window.bsgUi.colour; c.space('srgb'); c.findInk(''); c.type('#56B7E6'); c.apply();`, wait: 1400 },
    { run: `window.bsgUi.preparePanel.setColour(0, '');`, wait: 200 },
    { name: 'gcode', run: go('gcode') + `document.querySelectorAll('.g-toast').forEach((t) => t.remove()); const g = window.bsgUi.machineGcode; await g.refresh(); g.pick('layer_change_gcode'); g.clear();`, wait: 1600 },
    { name: 'gcode-pause', run: `window.bsgUi.machineGcode.apply('pause');`, wait: 1400 },
    { run: `localStorage.removeItem('bsg.machineGcode'); localStorage.removeItem('bsg.machineGcode.history');`, wait: 200 },
    { name: 'prints', run: go('prints') + `document.querySelectorAll('.g-toast').forEach((t) => t.remove()); const p = window.bsgUi.printHistory; p.toggle('stats', false); p.filter({ printers: ['X1 Carbon, workshop'] }); p.toggle('filters', false); await p.refresh();`, wait: 1500 },
    { name: 'notices', run: go('notices') + `document.querySelectorAll('.g-toast').forEach((t) => t.remove()); const N = window.bsgUi.notices; const t = Date.now(); N.seed([
      { id: 'a', text: 'The H2C stopped answering. Check it is on and on this network.', tone: 'danger', at: t - 60000, read: false },
      { id: 'b', text: 'Saved HydroNest body.stl.', tone: 'ok', at: t - 240000, read: false },
      { id: 'c', text: 'Bed heating has no tune yet.', tone: 'warn', at: t - 1260000, read: false },
      { id: 'd', text: 'Sliced Plate 1 in 2 min 14 s.', tone: 'ok', at: t - 86400000, read: true },
      { id: 'e', text: 'The slice stopped: an object hangs over the edge of the plate.', tone: 'danger', at: t - 86400000 - 720000, read: true }]);
      N.remember('a', { label: 'Open Device', icon: 'arrow', run: () => window.bsgUi.showWorkspace('device') });
      N.remember('c', { label: 'Set melodies', icon: 'arrow', run: () => window.bsgUi.showWorkspace('melodies') });
      N.remember('e', { label: 'Open Problems', icon: 'arrow', run: () => window.bsgUi.problems.open(null) }); N.show('all');`, wait: 1800 },
    { name: 'prints-open', run: `const p = window.bsgUi.printHistory; p.toggle('filters', true);`, wait: 1500 },
    { name: 'prints-stats', run: `const p = window.bsgUi.printHistory; p.clearFilters(); p.toggle('filters', false); p.toggle('stats', true);`, wait: 1500 },
    { name: 'prints-select', run: go('prints') + `document.querySelectorAll('.g-toast').forEach((t) => t.remove()); const p = window.bsgUi.printHistory; await p.refresh(); p.toggle('stats', false); p.select(true); const rows = [...document.querySelectorAll('#ws-prints .g-ph-rows .g-ph-row')]; [0, 1, 3].forEach((i) => rows[i] && rows[i].click());`, wait: 1500 },
    { name: 'prints-export', run: `document.querySelector('#ph-export').click();`, wait: 900, after: `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));` },
    { name: 'prints-remove', run: `document.querySelector('#ph-sel-remove').click();`, wait: 1200, after: `[...document.querySelectorAll('.g-dialog button')].find((b) => /^Cancel$/.test(b.textContent.trim()))?.click(); window.bsgUi.printHistory.select(false);` },
    // Notices: tick three and act on them together, the Export list menu, and Remove asking first.
    { name: 'notices-select', run: go('notices') + `document.querySelectorAll('.g-toast').forEach((t) => t.remove()); const N = window.bsgUi.notices; const t = Date.now(); N.seed([
      { id: 'a', text: 'The H2C stopped answering. Check it is on and on this network.', tone: 'danger', at: t - 60000, read: false },
      { id: 'b', text: 'Saved HydroNest body.stl.', tone: 'ok', at: t - 240000, read: false },
      { id: 'c', text: 'Bed heating has no tune yet.', tone: 'warn', at: t - 1260000, read: false },
      { id: 'd', text: 'Sliced Plate 1 in 2 min 14 s.', tone: 'ok', at: t - 86400000, read: true },
      { id: 'e', text: 'The slice stopped: an object hangs over the edge of the plate.', tone: 'danger', at: t - 86400000 - 720000, read: true }]);
      N.show('all'); N.select(true); N.pick(['a', 'b', 'd']);`, wait: 1600 },
    { name: 'notices-export', run: `document.querySelector('#nt-export').click();`, wait: 900, after: `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));` },
    { name: 'notices-remove', run: `document.querySelector('#nt-sel-remove').click();`, wait: 1200, after: `[...document.querySelectorAll('.g-dialog button')].find((b) => /^Cancel$/.test(b.textContent.trim()))?.click(); window.bsgUi.notices.select(false);` },
    // Right-click a notice and a print for that row's own menu.
    { name: 'notices-rowmenu', run: go('notices') + `const r = document.querySelector('#ws-notices .g-nt-row[data-id="a"]'); const b = r.getBoundingClientRect(); r.focus(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 180, clientY: b.top + 30 }));`, wait: 1000, after: `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));` },
    { name: 'prints-rowmenu', run: go('prints') + `document.querySelectorAll('.g-toast').forEach((t) => t.remove()); const p = window.bsgUi.printHistory; await p.refresh(); p.toggle('stats', false); const r = document.querySelector('#ws-prints .g-ph-rows .g-ph-row'); const b = r.getBoundingClientRect(); r.focus(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 220, clientY: b.top + 30 }));`, wait: 1200, after: `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));` },
    { run: `const p = window.bsgUi.printHistory; p.clearFilters(); p.toggle('filters', false); p.toggle('stats', false); localStorage.removeItem('bsg.printHistory.view');`, wait: 200 },
    // Open in your editor with the stand-in editor chosen and the project folder to open.
    { name: 'editor', run: go('editor') + `await window.bsgUi.editorHandOff.load();`, wait: 1400 },
    // Where your data lives: a new profile folder checked and ready, a typed path refused, then a move
    // to that folder with every step verified, undone afterwards so the run keeps its own folder.
    { name: 'data-folder', run: go('storage') + `const i = await window.bsg.storage.info(); await window.bsgUi.storagePage.check('profile', i.profile.dir + '-moved');`, wait: 1500 },
    { name: 'data-folder-refused', run: `const i = await window.bsg.storage.info(); await window.bsgUi.storagePage.check('save', i.profile.dir + '/Projects|old');`, wait: 900 },
    { name: 'data-folder-move', run: `await window.bsgUi.storagePage.check('save', ''); const i = await window.bsg.storage.info(); window.bsgUi.storagePage.openMove(i.profile.dir + '-moved', 'move');`, wait: 3500 },
    { run: `await window.bsg.storage.undo(); document.querySelectorAll('.g-st-scrim').forEach((n) => n.remove());`, wait: 300 },
    // Locks: the wizard on the Printer card with Password plus code, the pairing dialog with its QR
    // code revealed, the code typed back, the locked dialog, and the card's own unlock prompt. The
    // lock is opened and removed afterwards so later pictures are not locked.
    { name: 'locks', run: go('locks', { target: 'card-printer' }) + fill('#ws-locks input[aria-label="New password for this lock"]', 'glass-sample-pw'), wait: 1500 },
    { name: 'locks-pair', run: `window.__pair = await window.bsgUi.locks.pairDialog(); window.__pair.reveal();`, wait: 1600 },
    { name: 'locks-pair-wrong', run: `window.__pair.code.value = '000 000'; await window.__pair.arm();`, wait: 700 },
    { name: 'locks-paired', run: totpNow + `window.__pair.code.value = await __totp(window.__pair.secret()); window.__secret = window.__pair.secret(); await window.__pair.arm();`, wait: 1400 },
    { run: `document.querySelector('.g-lk-armed .g-btn').click();`, wait: 400 },
    { name: 'locks-locked', run: click('#lk-lock'), wait: 1600 },
    { name: 'locks-card', run: escape + go('prepare'), wait: 1200 },
    { run: totpNow + `await window.bsg.locks.open('card-printer', { password: 'glass-sample-pw', code: await __totp(window.__secret) }); await window.bsg.locks.remove('card-printer'); await window.bsgUi.locks.refresh(); document.querySelectorAll('.g-toast').forEach((t) => t.remove());`, wait: 300 },
    // The unlock ladder: a PIN lock on the printer card, five wrong tries, then the games.
    { run: `await window.bsg.locks.make('card-printer', 'Card: Printer', { kinds: ['pin'], pin: '2468' }); for (let i = 0; i < 5; i += 1) await window.bsg.locks.open('card-printer', { pin: '0000' }); await window.bsgUi.locks.refresh(); document.querySelectorAll('.g-toast').forEach((t) => t.remove());`, wait: 300 },
    { name: 'ladder-cover', run: go('prepare'), wait: 1200 },
    { name: 'ladder-dish', run: `await window.bsgUi.ladder.open((await window.bsg.locks.list()).locks.find((l) => l.id === 'card-printer'));`, wait: 1500 },
    { name: 'ladder-sums', run: `const D = ['Har gow', 'Siu mai', 'Char siu bao', 'Egg tart']; const st = window.bsgUi.ladder.state(); [...document.querySelectorAll('.g-ld-opt')].find((b) => b.textContent !== D[st.ch.dish]).click(); await new Promise((r) => setTimeout(r, 900));
      for (let i = 0; i < 3; i += 1) { const s = window.bsgUi.ladder.state(); const [a, b] = s.ch.sums[s.step].text.split(' + ').map(Number); [...document.querySelectorAll('.g-ld-sumopt')].find((x) => Number(x.textContent) === a + b).click(); await new Promise((r) => setTimeout(r, 400)); }`, wait: 900 },
    { name: 'ladder-moles', run: `window.bsgUi.ladder.go(2); let n = 0; const end = Date.now() + 7000; while (Date.now() < end && n < 2) { if (window.bsgUi.ladder.hitMole()) n += 1; await new Promise((r) => setTimeout(r, 150)); }`, wait: 600 },
    { name: 'ladder-clock', run: `window.bsgUi.ladder.go(3);`, wait: 1200 },
    { name: 'ladder-won', run: `await window.bsgUi.ladder.go(1); for (let i = 0; i < 10; i += 1) { const s = window.bsgUi.ladder.state(); if (!s.ch || s.won) break; const [a, b] = s.ch.sums[s.step].text.split(' + ').map(Number); [...document.querySelectorAll('.g-ld-sumopt')].find((x) => Number(x.textContent) === a + b).click(); await new Promise((r) => setTimeout(r, 350)); }`, wait: 1600 },
    { run: `window.bsgUi.ladder.close(); await window.bsg.locks.open('card-printer', { pin: '2468' }); await window.bsg.locks.remove('card-printer'); await window.bsgUi.locks.refresh(); document.querySelectorAll('.g-toast').forEach((t) => t.remove());`, wait: 300 },
    // Support Tickets: two tickets for a locked tab, one resolved and one closed for the list.
    { run: `await window.bsg.locks.make('ws-device', 'Tab: Device', { kinds: ['pin'], pin: '1357' }); await window.bsgUi.locks.refresh(); for (const o of [{ route: 'help', subject: 'Test ticket' }, { route: 'setting', subject: 'Accent colour lock, password lost' }, { lock: 'ws-device', name: 'Tab: Device', route: 'prompt' }]) await window.bsg.tickets.open(o); const l = (await window.bsg.tickets.list()).tickets; await window.bsg.tickets.setStatus([l[l.length - 1].n], 'closed'); await window.bsg.tickets.setStatus([l[l.length - 2].n], 'resolved'); document.querySelectorAll('.g-toast').forEach((t) => t.remove());`, wait: 300 },
    { name: 'tickets-cover', run: go('device'), wait: 1200 },
    { name: 'tickets', run: click('#ws-device .g-lk-ticket'), wait: 1600 },
    { name: 'tickets-plain', run: `localStorage.setItem('bsg.ticketTone', 'plain'); await window.bsgUi.tickets.refresh(); document.querySelector('#ws-tickets .g-tk-seg button').click(); await window.bsgUi.tickets.stampNow(); document.querySelectorAll('.g-toast').forEach((t) => t.remove());`, wait: 1400 },
    { run: `localStorage.removeItem('bsg.ticketTone'); await window.bsg.locks.open('ws-device', { pin: '1357' }); await window.bsg.locks.remove('ws-device'); await window.bsgUi.locks.refresh(); document.querySelectorAll('.g-toast').forEach((t) => t.remove());`, wait: 300 },
    // Drawing on pictures: the plate view captured and marked up with a ring, an arrow, a
    // highlighter band, a fountain-pen note line and a neon squiggle; then the sliders toolbar on a
    // blank board with pencil, brush, marker and a box. Everything is reset afterwards.
    { run: go('draw') + `window.bsgUi.draw.reset(); window.bsgUi.draw.capturePlate();`, wait: 900 },
    { name: 'draw', run: `{ const d = window.bsgUi.draw, p = d.state().picture || { w: 1328, h: 812 }, W = p.w, H = p.h;
        const wave = (x0, y0, x1, amp, n) => Array.from({ length: n }, (_, i) => [x0 + (x1 - x0) * i / (n - 1), y0 + Math.sin(i / (n - 1) * Math.PI * 3) * amp, 0, i * 16]);
        d.setColour('#ff5a5f'); d.state().width = 5;
        d.add('ring', [[W * .38, H * .3], [W * .62, H * .62]], { label: 'Circle around the stringing' });
        d.add('arrow', [[W * .82, H * .14], [W * .64, H * .34]], { label: 'Arrow to the stringing' });
        d.setColour('#ffb020'); d.state().width = 7;
        d.add('marker', [[W * .2, H * .86], [W * .8, H * .86]], { label: 'Band under the first layer', opacity: .7 });
        d.setColour('#4fb3ff'); d.state().width = 4;
        d.add('fountain', wave(W * .08, H * .14, W * .3, H * .03, 28), { label: 'Note: slow the outer wall' });
        d.setColour('#7bd88f'); d.state().width = 4;
        d.add('neon', wave(W * .66, H * .74, W * .92, H * .04, 30));
        d.setPen('neon'); d.hover(0); document.querySelectorAll('.g-toast').forEach((t) => t.remove()); }`, wait: 1600 },
    { name: 'draw-sliders', run: `{ const d = window.bsgUi.draw; d.blankBoard();
        const wave = (x0, y0, x1, amp, n) => Array.from({ length: n }, (_, i) => [x0 + (x1 - x0) * i / (n - 1), y0 + Math.cos(i / (n - 1) * Math.PI * 2) * amp, 0, i * 16]);
        d.setColour('#16181f'); d.state().width = 3; d.add('pencil', wave(120, 200, 560, 40, 40));
        d.setColour('#b18cff'); d.state().width = 9; d.add('brush', wave(140, 380, 620, 60, 40));
        d.setColour('#ff5a5f'); d.state().width = 6; d.add('marker', [[720, 220], [1160, 220]]);
        d.setColour('#4fb3ff'); d.state().width = 4; d.add('box', [[760, 340], [1180, 640]], { label: 'Area to reprint' });
        d.setColour('#ffe14d'); d.state().width = 8; d.add('highlighter', [[740, 690], [1200, 690]], { label: 'Note for the next print' });
        d.hover(-1); d.setTb('sliders'); d.setPen('fountain'); document.querySelectorAll('.g-toast').forEach((t) => t.remove()); }`, wait: 1400 },
    { run: `window.bsgUi.draw.reset(); document.querySelectorAll('.g-toast').forEach((t) => t.remove());`, wait: 200 },
    // Dim sum surprise: the dishes from the release notes, a few simulated starts with one
    // condition on, a real card from the public catalogue, then the switch that springs back on.
    { name: 'vdisks', run: go('vdisks') + `await window.bsgUi.vdisks.load(); window.bsgUi.vdisks.pick([...window.bsgUi.vdisks.state().disks].find((d) => d.type === 'differencing').path);`, wait: 1600 },
    { name: 'vdisks-merge-script', run: `window.bsgUi.vdisks.drawScript('merge');`, wait: 900 },
    { name: 'vdisks-pack', pick: 'packFolder', run: `await window.bsgUi.vdisks.pickPack(); for (let i = 0; i < 60 && !window.bsgUi.vdisks.state().result; i++) await new Promise((r) => setTimeout(r, 250));`, wait: 1600 },
    { name: 'vdisks-convert', run: `{ document.querySelectorAll('.g-toast').forEach((t) => t.remove()); const v = window.bsgUi.vdisks; v.pick(v.state().disks.find((d) => /Resin/.test(d.name)).path); await v.convert(); }`, wait: 1400 },
    { name: 'vdisks-hosted', run: `document.querySelectorAll('.g-toast').forEach((t) => t.remove()); await window.bsgUi.vdisks.setHosted(true);`, wait: 1400 },
    { name: 'vdisks-hosted-confirm', run: `window.__rq = window.bsgUi.vdisks.startHosted();`, wait: 1200 },
    { name: 'vdisks-hosted-done', run: `[...document.querySelectorAll('.g-dialog')].pop().querySelector('.g-btn.is-filled').click(); await window.__rq; document.querySelectorAll('.g-toast').forEach((t) => t.remove()); document.querySelector('.g-vd-right').scrollTop = document.querySelector('.g-vd-hosted').offsetTop - 20;`, wait: 1600 },
    { name: 'vdisks-hosted-log', run: `const r = document.querySelector('.g-vd-right'); r.scrollTop = document.querySelector('.g-vd-parts').offsetTop - 140;`, wait: 900 },
    { name: 'extensions', run: go('extensions') + `document.querySelectorAll('.g-toast').forEach((t) => t.remove()); await window.bsgUi.extensions.load(); window.bsgUi.extensions.pick('spool-sync');`, wait: 1600 },
    { name: 'extensions-run', run: `document.querySelectorAll('.g-toast').forEach((t) => t.remove()); window.bsgUi.extensions.pick('plate-label'); await window.bsgUi.extensions.run();`, wait: 1400 },
    { name: 'extensions-refused', pick: 'extBad', run: `window.bsgUi.extensions.install();`, wait: 1400 },
    { name: 'extensions-allow', run: `document.querySelectorAll('.g-scrim, .g-alarm, .g-toast').forEach((n) => n.remove()); const x = window.bsgUi.extensions; x.pick('spool-sync'); await x.allow(); document.querySelectorAll('.g-toast').forEach((t) => t.remove()); await x.run();`, wait: 1600 },
    // Test machines: a new throwaway Windows 11 machine whose ISO waits in Downloads, the steps that
    // are the owner's last; then those done and the machine made through the stand-in VirtualBox, ready
    // with its clean snapshot; Ubuntu fetched and checked by itself; VMware; and the one-run domain controller.
    { name: 'testvm', run: go('testvm') + `document.querySelectorAll('.g-toast, .g-scrim').forEach((n) => n.remove()); const t = window.bsgUi.testvm; await t.load(); t.newForm(); t.setForm({ name: 'Win11 24H2 smoke', group: 'release' }); await t.loadMedia('win11');`, wait: 1600 },
    { name: 'testvm-yours', run: `document.querySelector('#ws-testvm .g-tv-centre').scrollTop = 1e5;`, wait: 900 },
    { name: 'testvm-yours-done', run: `document.querySelector('#ws-testvm .g-tv-centre').scrollTop = 0; const t = window.bsgUi.testvm; const md = t.state().media.win11; await window.bsg.testvm.mediaExpect('win11', md.sha256); await t.loadMedia('win11'); t.setForm({ licence: true });`, wait: 1600 },
    { name: 'testvm-making', run: `window.__tvm = window.bsgUi.testvm.create();`, wait: 2600 },
    { name: 'testvm-ready', run: `await window.__tvm; document.querySelectorAll('.g-toast').forEach((t) => t.remove());`, wait: 2200 },
    { name: 'testvm-linux', run: `const t = window.bsgUi.testvm; t.newForm(); t.setForm({ guest: 'ubuntu', name: 'Ubuntu test', diskGb: 32 }); await t.loadMedia('ubuntu');`, wait: 1600 },
    { name: 'testvm-vmware', run: `const t = window.bsgUi.testvm; t.setForm({ provider: 'vmware', guest: 'win11', name: 'Win11 on VMware', diskGb: 64, licence: true }); await t.loadMedia('win11');`, wait: 1600 },
    { name: 'testvm-dc', run: `const t = window.bsgUi.testvm; const api = window.bsg.testvm; const old = t.state().machines.find((m) => m.name === 'lab-dc01'); if (old) { await api.action(old.id, 'shutdown'); await api.action(old.id, 'delete'); } await t.load(); t.setForm({ provider: 'virtualbox' }); const md = (await api.media('srv2025')).media; if (md.state === 'check') await api.mediaExpect('srv2025', md.sha256); t.setDc({ licence: true }); await t.dcRun(); document.querySelectorAll('.g-toast').forEach((x) => x.remove()); const dc = t.state().machines.find((m) => m.name === 'lab-dc01'); if (dc) t.pick(dc.id);`, wait: 2200 },
    { name: 'testvm-other', run: `const t = window.bsgUi.testvm; t.pick(t.state().machines.find((m) => !m.mine).id);`, wait: 1000 },
    // Installer studio: the sample build as the payload, the setup flow and the toolchains, then a
    // build with stand-in tools, and the workflow written for GitHub Actions.
    { name: 'installer-empty', run: go('installer') + `document.querySelectorAll('.g-toast, .g-scrim').forEach((n) => n.remove()); await window.bsgUi.installer.load();`, wait: 1400 },
    { name: 'installer', run: `const s = window.bsgUi.installer; await s.pickPayload('app'); s.open('resources'); s.setPage('folder'); document.querySelectorAll('.g-toast').forEach((t) => t.remove());`, wait: 1600 },
    { name: 'installer-shortcuts', run: `window.bsgUi.installer.setPage('shortcuts');`, wait: 1200 },
    { name: 'installer-building', run: `window.__inst = window.bsgUi.installer.build();`, wait: 2000 },
    { name: 'installer-built', run: `await window.__inst;`, wait: 2600 },
    { name: 'installer-github', run: `[...document.querySelectorAll('.g-is-takefoot .g-btn')].pop().click(); await window.bsg.installer.set({ buildOn: 'github' }); await window.bsgUi.installer.load(); window.bsgUi.installer.setPage('licence');`, wait: 1400 },
    { run: `await window.bsg.installer.set({ buildOn: 'pc' });`, wait: 200 },
    // Local models: the store with fit verdicts on a sample PC (stand-in Ollama and nvidia-smi), two
    // models queued, a pull half done, the pulls finished, the offline view, and removing a model.
    { name: 'llm', run: go('llm') + `document.querySelectorAll('.g-toast, .g-scrim').forEach((n) => n.remove()); const l = window.bsgUi.llm; await l.load(); await l.add('llava:7b'); await l.add('qwen2.5:7b');`, wait: 1800 },
    { name: 'llm-pulling', run: `await window.bsgUi.llm.pull();`, wait: 3300 },
    { name: 'llm-pulled', run: `await new Promise((r) => { const t = setInterval(() => { const s = window.bsgUi.llm.state(); if (!s.running && !s.queue.some((q) => q.state === 'waiting')) { clearInterval(t); r(); } }, 200); }); document.querySelectorAll('.g-toast').forEach((t) => t.remove());`, wait: 2600 },
    { name: 'llm-offline', run: `await window.bsg.llm.offline(true); await window.bsgUi.llm.load();`, wait: 1400 },
    { name: 'llm-remove', run: `await window.bsg.llm.offline(false); await window.bsgUi.llm.load(); window.bsgUi.llm.remove('gemma2:2b');`, wait: 1600 },
    { run: `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); document.querySelectorAll('.g-dialog').forEach((d) => d.closest('.g-scrim') ? d.closest('.g-scrim').remove() : d.remove());`, wait: 400 },
    { name: 'webapp', run: go('webapp') + `document.querySelectorAll('.g-toast').forEach((n) => n.remove()); await new Promise((r) => { const t = setInterval(async () => { const s = await window.bsg.webapp.state(); if (s.ok && s.projects.some((p) => p.live === 2)) { clearInterval(t); r(); } }, 400); }); const w = window.bsgUi.webapp; await w.load(); w.select('e3'); w.tab('style');`, wait: 1600 },
    { name: 'webapp-content', run: `const w = window.bsgUi.webapp; w.select('e6'); w.tab('content'); const i = document.querySelectorAll('#ws-webapp .g-wa-ibody input')[1]; i.value = 'javascript:alert(1)'; i.dispatchEvent(new Event('input', { bubbles: true }));`, wait: 1000 },
    { name: 'webapp-phone', run: `const w = window.bsgUi.webapp; w.undo(); w.bp('phone'); w.select('e3'); w.tab('style'); document.querySelectorAll('.g-toast').forEach((n) => n.remove());`, wait: 1400 },
    { name: 'webapp-deploying', run: `const w = window.bsgUi.webapp; w.bp('desktop'); w.select('e5'); w.tab('data'); w.ship(true);`, wait: 3600 },
    { name: 'webapp-deployed', run: `await new Promise((r) => { const t = setInterval(() => { const d = window.bsgUi.webapp.state().dep; if (d && (d.result || d.error)) { clearInterval(t); r(); } }, 200); });`, wait: 1800 },
    { name: 'webapp-rollback', run: `const w = window.bsgUi.webapp; w.closeDeploy(); document.querySelectorAll('.g-toast').forEach((n) => n.remove()); w.rollback();`, wait: 1600 },
    { run: `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); document.querySelectorAll('.g-dialog').forEach((d) => d.closest('.g-scrim') ? d.closest('.g-scrim').remove() : d.remove());`, wait: 400 },
    { name: 'mc', run: go('mc') + `document.querySelectorAll('.g-toast').forEach((n) => n.remove()); const m = window.bsgUi.mc; await m.load(); m.pick('workshop-survival'); await m.start(); await new Promise((r) => { const t = setInterval(() => { const s = m.state().v.servers.find((x) => x.id === 'workshop-survival'); if (s && s.online.length === 3) { clearInterval(t); r(); } }, 200); }); await m.send('say clip printed, coming down'); m.form({ name: 'Lab weekend', difficulty: 'peaceful' }); document.querySelectorAll('.g-toast').forEach((n) => n.remove());`, wait: 1800 },
    { name: 'mc-create-check', run: `const m = window.bsgUi.mc; m.form({ channel: 'Preview' }); m.pick('kids-world'); document.querySelectorAll('.g-toast').forEach((n) => n.remove());`, wait: 1200 },
    { name: 'mc-eula', run: `const m = window.bsgUi.mc; m.form({ channel: 'Release' }); m.pick('old-modpack');`, wait: 1000 },
    { name: 'mcvisitor', run: go('mcvisitor') + `const m = window.bsgUi.mc; m.pick('workshop-survival'); await m.refresh(); document.querySelectorAll('.g-toast').forEach((n) => n.remove());`, wait: 1400 },
    { name: 'mcvisitor-approved', run: `const m = window.bsgUi.mc; await m.play(); document.querySelectorAll('.g-toast').forEach((n) => n.remove());`, wait: 1600 },
    { name: 'mcvisitor-reused', run: `const m = window.bsgUi.mc; await m.replay(); document.querySelectorAll('.g-toast').forEach((n) => n.remove());`, wait: 1200 },
    { name: 'mcworld', run: go('mcworld') + `const m = window.bsgUi.mc; m.pick('kids-world'); m.world({ seed: '-4172093318', chunks: 100 }); document.querySelectorAll('.g-toast').forEach((n) => n.remove());`, wait: 1400 },
    { name: 'mcworld-amplified', run: `const m = window.bsgUi.mc; m.world({ levelType: 'minecraft:amplified', shape: 'circle', chunks: 240, gamemode: 'creative' });`, wait: 1200 },
    { name: 'api', run: go('api') + `const a = window.bsgUi.apiRunner; await a.refresh(); a.pick('Workshop', 'Printer status'); a.tab('params'); await a.send(); document.querySelectorAll('.g-toast').forEach((n) => n.remove());`, wait: 1600 },
    { name: 'api-scripts', run: `const a = window.bsgUi.apiRunner; a.tab('scripts');`, wait: 900 },
    { name: 'api-run', run: `const a = window.bsgUi.apiRunner; a.tab('params'); a.iterations(3); await a.run(); document.querySelectorAll('.g-toast').forEach((n) => n.remove());`, wait: 1600 },
    { name: 'api-ssh', run: `const a = window.bsgUi.apiRunner; a.pick('Workshop', 'Pause print'); a.tab('body'); a.place('ssh', 'pi@bench.local'); await a.send(); document.querySelectorAll('.g-toast').forEach((n) => n.remove());`, wait: 1400 },
    { name: 'api-door', run: `const a = window.bsgUi.apiRunner; a.place('pc'); const c = a.state().v.collections.find((x) => x.readOnly); a.pick(c.name, ''); document.querySelectorAll('.g-toast').forEach((n) => n.remove());`, wait: 1200 },
    { name: 'forge', run: go('forge') + `const f = window.bsgUi.forge; const b = window.bsg.forge; const have = (await b.list()).v.accounts;
        if (!have.length) for (const d of [{ kind: 'github', token: 'tok-gh' }, { kind: 'gitlab', token: 'tok-gl' }, { kind: 'forgejo', host: 'codeberg.org', token: 'tok-fj' }]) { const r = await b.add(d); if (!r.ok) throw new Error(r.error); }
        await f.load(); await f.readFiles(); f.setName('bsg-printer-profiles'); document.querySelectorAll('.g-toast').forEach((n) => n.remove());`, wait: 1800 },
    { name: 'forge-fork', run: `const f = window.bsgUi.forge; const gl = f.state().v.accounts.find((a) => a.kind === 'gitlab'); f.pick(gl.id); f.pickRoute('fork'); f.setVis('public'); f.setUpstream('print-commons/glass-profiles'); f.setName('hinge-profiles');`, wait: 1400 },
    { name: 'forge-published', run: `const f = window.bsgUi.forge; f.pickRoute('copy'); f.setVis('private'); f.setUpstream(''); f.setName('bsg-printer-profiles-' + Date.now().toString(36)); await new Promise((r) => setTimeout(r, 700)); await f.publish(); document.querySelectorAll('.g-toast').forEach((n) => n.remove());`, wait: 2400 },
    { name: 'forge-add', run: `window.bsgUi.forge.addAccount({ kind: 'forgejo', host: 'git.workshop.lan', error: '' });`, wait: 1200 },
    { run: `document.querySelectorAll('.g-scrim').forEach((n) => { if (n.querySelector('[aria-label="Add a forge account"]')) n.querySelector('.g-dialog-actions button').click(); });`, wait: 400 },
    // Words behind a lock: a words file with no lock and its leak scan, the seal dialog, the lock open
    // with a clean scan, then locked. The words and the lock are cleared again at the end.
    { name: 'wordlock-plain', run: pref('wordsLock', null) + `await window.bsgUi.comfort.useWordsText(JSON.stringify({ schemaVersion: 1, entries: { 'build plate': 'Griddle', 'Textured PEI': 'Rough Pan', printer: 'Big Box', 'print job': 'Bake', Slice: 'Chop' } }), 'my-kitchen-words.json', 120);` + go('wordlock') + `await window.bsgUi.wordLock.scan(); document.querySelectorAll('.g-toast').forEach((n) => n.remove());`, wait: 1600 },
    { name: 'wordlock-seal', run: `window.bsgUi.wordLock.setLock(); await new Promise((r) => setTimeout(r, 500));` + fill('#wl-new', '4821') + fill('#wl-repeat', '4821'), wait: 900 },
    { run: `document.querySelectorAll('.g-scrim').forEach((n) => { const b = n.querySelector('.g-wl-dialog [data-g=cta]'); if (b) b.click(); }); await new Promise((r) => setTimeout(r, 2500)); if (!window.bsgUi.wordLock.isOpen()) throw new Error('the lock did not seal');`, wait: 400 },
    { name: 'wordlock-open', run: `await window.bsgUi.wordLock.scan(); document.querySelectorAll('.g-toast').forEach((n) => n.remove());`, wait: 1800 },
    { name: 'wordlock-scan', run: `document.querySelector('.g-wl-right').scrollTop = 9999;`, wait: 900 },
    { name: 'wordlock-locked', run: `document.querySelector('.g-wl-right').scrollTop = 0; window.bsgUi.wordLock.lockNow(); document.querySelectorAll('.g-toast').forEach((n) => n.remove());`, wait: 1400 },
    { run: `window.bsgUi.setOpenWords(null);` + pref('wordsLock', null) + pref('wordsEntries', null) + pref('wordsFileName', '') + pref('wordsBytes', 0), wait: 300 },
    // Status in Discord: a save that stops pauses the file queue, which asks its question; the
    // reply is a sample written into the inbox, read back and then used here.
    { run: `{ let tries = 0; window.bsgUi.jobs.editor.submit({ label: 'Save Twisted vase.3mf', run: async () => (tries++ ? { ok: true } : { ok: false, error: 'the disk was full' }) }); } await new Promise((r) => setTimeout(r, 400)); document.querySelectorAll('.g-toast').forEach((n) => n.remove());` + go('hub') + `await window.bsgUi.hub.load(); window.bsgUi.hub.pick('queue-file-operations');`, wait: 1500 },
    { name: 'hub-question', run: `await window.bsgUi.hub.publish(true); document.querySelectorAll('.g-toast').forEach((n) => n.remove()); document.querySelector('.g-hb-replyin').value = 'Try again please'; document.querySelector('.g-hb-replyin').dispatchEvent(new Event('input'));`, wait: 1400 },
    { name: 'hub-answer', run: `await window.bsgUi.hub.reply('Try again please'); document.querySelectorAll('.g-toast').forEach((n) => n.remove());`, wait: 1600 },
    { name: 'hub-denied', run: `window.bsgUi.hub.simulateShared(true);`, wait: 1100 },
    { name: 'hub-used', run: `window.bsgUi.hub.simulateShared(false); await window.bsgUi.hub.useAnswer(0); await new Promise((r) => setTimeout(r, 600)); await window.bsgUi.hub.load(); window.bsgUi.hub.pick('queue-file-operations');`, wait: 1400 },
    // Alarm messages: the Hub's destinations and last dispatch, then a verified and a suspected simulation.
    { name: 'alarms', run: go('alarms') + `await window.bsgUi.alarms.load(); document.querySelectorAll('.g-toast').forEach((n) => n.remove());`, wait: 1300 },
    { name: 'alarms-verified', run: `window.bsgUi.alarms.set({ condition: 'intrusion_attempt', verified: true }); window.bsgUi.alarms.simulate();`, wait: 2200 },
    { name: 'alarms-held', run: `window.bsgUi.alarms.set({ condition: 'vocabulary_leak', verified: false }); window.bsgUi.alarms.simulate();`, wait: 1800 },
    { name: 'alarms-last', run: `document.querySelector('.g-al-side').scrollTop = 99999; document.querySelector('.g-al-main').scrollTop = 99999;`, wait: 900 },
    // Tidbyt status frames: the dormant design, previewed. Playback is paused for each picture.
    { name: 'tidbyt', run: go('tidbyt') + `await window.bsgUi.tidbyt.load(); window.bsgUi.tidbyt.set({ ev: 'push', idle: false, batch: false, pct: 62, format: 'webp' }); window.bsgUi.tidbyt.pause(true);`, wait: 1400 },
    { name: 'tidbyt-idle', run: `window.bsgUi.tidbyt.set({ idle: true, format: 'gif' }); window.bsgUi.tidbyt.pause(true);`, wait: 900 },
    { name: 'tidbyt-panic', run: `window.bsgUi.tidbyt.set({ ev: 'panic', idle: false, batch: true, pct: 100, format: 'webp' }); window.bsgUi.tidbyt.pause(true);`, wait: 900 },
    { name: 'tidbyt-offline', run: `window.bsgUi.tidbyt.set({ reach: false }); window.bsgUi.tidbyt.trySend(); window.bsgUi.tidbyt.pause(true); document.querySelector('.g-tb-side').scrollTop = 99999;`, wait: 1000 },
    // Signing only where it is required: a key made in the window, a real CRX3 check, a folder scan.
    { name: 'signing', run: go('signing') + `await window.bsgUi.signing.load(); await window.bsgUi.signing.scan(false); await window.bsgUi.signing.verify(false); document.querySelectorAll('.g-toast').forEach((n) => n.remove());`, wait: 2600 },
    { name: 'signing-verified', run: `document.querySelector('.g-sg-main').scrollTop = 99999;`, wait: 1600 },
    { name: 'signing-tamper', run: `await window.bsgUi.signing.verify(true); document.querySelector('.g-sg-main').scrollTop = 99999;`, wait: 2200 },
    { name: 'signing-leak', run: `window.bsgUi.signing.set({ leak: true, kind: 'signed' }); document.querySelector('.g-sg-side').scrollTop = 99999;`, wait: 1400 },
    // Choosing a build machine: the sample inventory, a runner going down, a pull_request, a pasted list.
    { name: 'runners', run: go('runners') + `window.bsgUi.runners.set({ source: 'sample', trigger: 'push', job: 'build-installer', off: [], sent: '' }); window.bsgUi.runners.dispatch();`, wait: 1600 },
    { name: 'runners-fallback', run: `window.bsgUi.runners.set({ off: ['workshop-win-01'], sent: '' }); window.bsgUi.runners.dispatch();`, wait: 1400 },
    { name: 'runners-pull-request', run: `window.bsgUi.runners.set({ off: [], trigger: 'pull_request', job: 'package', sent: '' });`, wait: 1400 },
    { name: 'runners-pasted', run: `window.bsgUi.runners.set({ source: 'mine', trigger: 'workflow_dispatch', job: 'publish-release' }); window.bsgUi.runners.paste(JSON.stringify({ total_count: 2, runners: [{ name: 'garage-win-01', os: 'Windows', status: 'online', busy: false, labels: [{ name: 'self-hosted' }, { name: 'windows' }, { name: 'x64' }] }, { name: 'garage-linux-01', os: 'Linux', status: 'offline', busy: false, labels: [{ name: 'self-hosted' }, { name: 'linux' }, { name: 'arm64' }] }] }));`, wait: 1400 },
    { name: 'sealed', run: go('sealed') + `window.bsgUi.sealed.set({ view: 'owner', down: false, leak: false }); window.bsgUi.sealed.seal(false).then(() => window.bsgUi.sealed.open(false)).then(() => window.bsgUi.sealed.scan());`, wait: 2200 },
    { name: 'sealed-wrong-key', run: `window.bsgUi.sealed.open(true);`, wait: 1400 },
    { name: 'sealed-down', run: `window.bsgUi.sealed.set({ down: true }); setTimeout(() => { const m = document.querySelector('#ws-sealed .g-eb-main'); if (m) m.scrollTop = m.scrollHeight; }, 300);`, wait: 1600 },
    { name: 'sealed-visitor', run: `window.bsgUi.sealed.set({ view: 'visitor', down: false, leak: true }); window.bsgUi.sealed.scan();`, wait: 1400 },
    { name: 'mirror', run: go('mirror') + `window.bsgUi.mirror.set({ target: 'README.md', hl: true, text: window.BSG_MIRROR.SAMPLE, source: 'sample', words: window.BSG_MIRROR.SAMPLE_WORDS.join(', '), edit: false, leak: false, scope: 'mirror' });`, wait: 1600 },
    { name: 'mirror-scanned', run: `window.bsgUi.mirror.scan(false);`, wait: 1400 },
    { name: 'mirror-missed', run: `window.bsgUi.mirror.set({ leak: true }); window.bsgUi.mirror.scan(false);`, wait: 1400 },
    { name: 'mirror-repository', run: `window.bsgUi.mirror.set({ leak: false, target: 'AGENTS.md', scope: 'all' }); window.bsgUi.mirror.scan(false);`, wait: 1800 },
    { name: 'records', run: go('records') + `window.bsgUi.records.load();`, wait: 6000 },
    { name: 'records-coverage', run: `{ const r = window.bsgUi.records; r.set({ cat: 3, sel: 'feat-discussion-records' }); r.check(); }`, wait: 1600 },
    { name: 'records-build', run: `{ const r = window.bsgUi.records; r.set({ cat: 0 }); r.simulate(); }`, wait: 1800 },
    { name: 'records-progress', run: `{ const r = window.bsgUi.records; r.simulate(); const p = r.state().data.recs.find((x) => x.c === 2); r.set({ cat: 2, sort: 'most', sel: p ? p.k : '' }); document.querySelectorAll('.g-toast').forEach((t) => t.remove()); }`, wait: 1600 },
    { name: 'board', run: go('board') + `window.bsgUi.board.load();`, wait: 5000 },
    { name: 'board-started', run: `(async () => { const b = window.bsgUi.board; const todo = b.state().data.cards.filter((c) => !c.done); await b.start(todo[1].key); await b.start(todo[0].key); })();`, wait: 1600 },
    { name: 'board-label', run: `{ const b = window.bsgUi.board; const d = b.state().data; const l = d.labels.find((x) => d.cards.some((c) => c.s === x.s && !c.done)); b.set({ label: String(l.s) }); document.querySelectorAll('.g-toast').forEach((t) => t.remove()); }`, wait: 1400 },
    { name: 'board-limitation', run: `(async () => { const b = window.bsgUi.board; const st = b.state(); for (const k of Object.keys(st.started)) await b.back(k); b.set({ label: '' }); const sw = document.querySelector('#ws-board .g-pb-sim input[role=switch]'); sw.checked = true; sw.dispatchEvent(new Event('change')); setTimeout(() => document.querySelectorAll('.g-toast').forEach((t) => t.remove()), 300); })();`, wait: 1600 },
    { run: go('dimsum') + `window.bsgUi.dimsum.refresh();`, wait: 6000 },
    { name: 'dimsum-page', run: `{ const d = window.bsgUi.dimsum;
        [[62, []], [4, ['task']], [88, []], [9, ['school']], [41, []], [7, []], [95, []], [3, ['problem']], [27, []], [52, []]].forEach(([r, on]) => { d.setSim(on); d.simulate(r); });
        d.setSim(['task']); d.closeCard(); document.querySelectorAll('.g-toast').forEach((t) => t.remove()); }`, wait: 1200 },
    { name: 'dimsum', run: `(async () => { const d = window.bsgUi.dimsum; d.setSim([]);
        document.querySelectorAll('.g-toast').forEach((t) => t.remove());
        await d.show(true); })()`, wait: 3200 },
    { run: `window.bsgUi.dimsum.closeCard();` + go('preferences', { category: 'reminders' }), wait: 900 },
    { name: 'dimsum-prefs', run: `{ const i = document.querySelector('.g-ds-pspring input'); i.scrollIntoView({ block: 'center' }); i.click(); }`, wait: 450 },
    // Release notes now kept: a release's code name with its dish photo and build time, and the dish
    // names in What is new.
    { name: 'help-notes-dish', run: go('help', { part: 'notes' }) + `(async () => { const r = (await window.bsg.dimsum.releases()).find((f) => f.dish && f.build); if (r) await window.bsgUi.help.views().notes.select(r.id); })();`, wait: 4500 },
    { name: 'whats-new-dish', run: go('help', { part: 'new' }), wait: 2000 },
    // The appearance editor on Prepare's Slice plate button: Style, Type and Animation with live
    // changes, then the list of restyled parts in Preferences. Every look is put back afterwards.
    { name: 'restyle', run: go('prepare') + `(() => { const R = window.bsgUi.restyle; R.open(document.getElementById('btn-slice'));
        R.change('fill', 'pink'); R.change('radius', 22); R.change('size', 110); R.change('shadow', 'glow'); })();`, wait: 1600 },
    { name: 'restyle-type', run: `(() => { const R = window.bsgUi.restyle; R.set({ tab: 'type' }); R.change('weight', '800'); R.change('letterSpacing', 1); })();`, wait: 900 },
    { name: 'restyle-motion', run: `(() => { const R = window.bsgUi.restyle; R.set({ tab: 'motion', state: 'hover' }); R.change('easing', 'spring'); R.change('duration', 600); })();`, wait: 900 },
    { name: 'restyle-list', run: `window.bsgUi.restyle.close(); window.bsgUi.restyle.manage();`, wait: 900 },
    { run: `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); window.bsgUi.setPref('restyles', []);`, wait: 600 },
    // The bambu-studio-glass command: the Command line page, then a start that named a saved
    // printer and a file that is not there, as a second start would hand them over.
    { name: 'command-line', run: go('home') + `window.bsgUi.commandLine.open();`, wait: 1400 },
    { name: 'command-line-handoff', run: `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); const p = window.bsgUi.printers().list[0];
      await window.bsgUi.commandLine.run({ items: [], plate: null, printer: p ? p.name : 'P1S', problems: ['Old bracket.3mf was not found.'] });`, wait: 1200 },
    // Authenticator: five sample entries with well-known example secrets (never a real account),
    // the code page with the next code peeked, a refused secret, and the clock warning. The entries
    // are removed afterwards.
    { run: `for (const e of [
        { name: 'Printer cloud account', account: 'you@example.com', group: 'Printing', secret: 'JBSWY3DPEHPK3PXP' },
        { name: 'Workshop NAS', account: 'admin', group: 'Printing', secret: 'GEZDGNBVGY3TQOJQ', algorithm: 'SHA-256' },
        { name: 'Code host', account: 'you', group: 'Work', secret: 'MFRGGZDFMZTWQ2LK', algorithm: 'SHA-512', digits: 8 },
        { name: 'Team chat', account: 'you@example.com', group: 'Work', secret: 'NBSWY3DPO5XXE3DE', period: 60 },
        { name: 'Home router', account: 'admin', group: 'Home', secret: 'KRUGS4ZANFZSAYJA', algorithm: 'SHA-256' }]) await window.bsg.authenticator.add(e);`, wait: 200 },
    { name: 'authenticator', run: go('authenticator') + `const p = document.querySelector('#ws-authenticator input[aria-label="Peek at the next code"]'); p.checked = true; p.dispatchEvent(new Event('change'));`, wait: 1600 },
    { name: 'authenticator-refused', run: `document.querySelectorAll('#ws-authenticator .g-au-way')[1].click();` + fill('#ws-authenticator input[aria-label="Name"]', 'Old forum') + fill('#ws-authenticator input[aria-label="Secret"]', 'not-a-secret') + `document.querySelector('#ws-authenticator .g-au-add .g-btn.is-filled').click();`, wait: 900 },
    { name: 'authenticator-clock', run: `document.querySelectorAll('#ws-authenticator .g-au-pick')[2].click(); window.bsgUi.authenticator.skew(41);`, wait: 1200 },
    { run: `for (const e of window.bsgUi.authenticator.state().entries) await window.bsg.authenticator.remove(e.id); await window.bsgUi.authenticator.refresh(); document.querySelectorAll('.g-toast').forEach((t) => t.remove());`, wait: 300 },
    // Change logo: the Spool preset on Accent glass with the safe area, before it is applied.
    { name: 'logo', run: go('logo') + `document.querySelector('#ws-logo button[aria-label="Use the Spool logo"]').click(); document.querySelectorAll('#ws-logo .g-lg-swatch')[1].click();`, wait: 1200 },
    // A refused animated picture: the drop area shakes and says nothing was applied.
    { name: 'logo-refused', run: `await window.bsgUi.logoPage.read(new File([new Uint8Array([71,73,70,56,57,97,1,0,1,0,0,0,0,44,0,0,0,0,1,0,1,0,0,2,2,76,1,0,44,0,0,0,0,1,0,1,0,0,2,2,76,1,0,59])], 'workshop-banner.gif'));`, wait: 900 },
    // Applied: the title bar logo changes, with the notice.
    { name: 'logo-applied', run: `document.getElementById('logo-apply').click();`, wait: 700 },
    { run: `document.querySelectorAll('.g-toast').forEach((t) => t.remove());` + pref('logo', { preset: 'glass', fit: 'fill', zoom: 100, fx: 0, fy: 0, bg: 'clear' }), wait: 300 },
    // Quick add: the clean-up reminder notice carries its own switch and Save.
    { run: pref('messReminder', false), wait: 300 },
    { name: 'quick-add', run: go('home') + `document.querySelectorAll('.g-toast').forEach((t) => t.remove()); window.bsgUi.settingToast('The clean-up reminder is off.', 'messReminder');`, wait: 1200 },
    { run: `document.querySelectorAll('.g-toast').forEach((t) => t.remove());` + pref('messReminder', true), wait: 300 },
    { name: 'command-palette', run: click('#btn-palette'), wait: 1000, after: escape },
    // Keys shown where you look: the plate menu's F2 and A, and the Keyboard shortcuts sheet (Ctrl+/).
    { name: 'plate-menu-keys', run: go('prepare') + click('#btn-plate-menu'), wait: 900, after: escape },
    { name: 'keyboard-shortcuts', run: `document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', code: 'Slash', ctrlKey: true, bubbles: true }));`, wait: 1200, after: escape },
    // Today's clean-up reminders: two cards from earlier today, then one shown now and put off.
    { run: `const n = Date.now(), d = new Date(n); d.setHours(0, 0, 0, 0); const s = d.getTime(), at = (f) => Math.round(s + (n - s) * f);
      await window.bsgUi.setPref('messLog', [{ t: at(0.3), a: 'closed' }, { t: at(0.6), a: 'done' }]); window.bsgUi.voice.showMess(true);`, wait: 900 },
    { name: 'reminder-card', after: click('.g-mess [data-m=later]') },
    { name: 'reminders-today', run: go('preferences', { category: 'reminders' }) + `await new Promise((f) => setTimeout(f, 500)); document.querySelector('[data-key=messToday]').scrollIntoView({ block: 'center' });`, wait: 1200 },
    // Settings change history: every change with was and now, the row menu, and Go back to a point.
    { name: 'settings-history', run: pref('accent', 'teal') + pref('scale', '110') + pref('accent', 'violet') + go('preferences', { category: 'history' }), wait: 1200 },
    { name: 'settings-history-menu', run: `const r = document.querySelector('.g-ch-row:nth-child(3)'); const b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 220, clientY: b.bottom - 4 }));`, wait: 900, after: escape },
    { name: 'settings-history-goback', run: `const r = document.querySelector('.g-ch-row:nth-child(3)'); const b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 220, clientY: b.bottom - 4 })); await new Promise((f) => setTimeout(f, 300)); [...document.querySelectorAll('.g-opt')].find((o) => /Go back to before/.test(o.textContent)).click();`, wait: 1000, after: escape },
    // Home's version line: its own menu, then the build commit hidden with the setting's notice, then shown again.
    { name: 'home-commit-menu', run: go('home') + `await new Promise((f) => setTimeout(f, 600)); const r = document.querySelector('#ws-home .g-prov-time'); const b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 40, clientY: b.bottom - 4 }));`, wait: 900 },
    { name: 'home-commit-hidden', run: `[...document.querySelectorAll('.g-opt')].find((o) => /Hide the build commit/.test(o.textContent)).click();`, wait: 1400 },
    { run: pref('homeCommit', true) + "document.querySelectorAll('#toasts .g-toast').forEach((t) => t.remove());", wait: 600 },
    { run: pref('theme', 'light'), wait: 300 },
    { name: 'home-light', run: go('home') },
    { name: 'prepare-light', run: go('prepare') },
    { name: 'preview-light', run: go('preview') },
    { name: 'project-light', run: go('project') },
    { name: 'device-light', run: go('device') },
    { run: pref('accent', 'violet'), wait: 300 },
    { name: 'preferences-light-violet', run: go('preferences', { category: 'appearance' }) },
    // The stand-in printer prints again after Send print, then reports that its print failed, which raises the full-screen alarm.
    { run: pref('theme', 'dark') + pref('accent', 'green') + go('device'), wait: 500 },
    { printer: {}, run: `await window.bsg.printers.command(window.bsgUi.printers().list[0].id, 'pushall');`, wait: 1500 },
    // Multi-device: two more printers that are not on this network, beside the stand-in printer.
    { run: `window.bsgUi.device.openAdd();` + fill('#pf-name', 'Garage A1') + fill('#pf-host', '127.0.0.2') + fill('#pf-serial', '03900A1GARAGE01') + fill('#pf-code', '87654321') + click('#printer-form button[type=submit]'), wait: 1200 },
    { run: `window.bsgUi.device.openAdd();` + fill('#pf-name', 'Bench P1S') + fill('#pf-host', '127.0.0.3') + fill('#pf-serial', '01P00B2BENCH001') + fill('#pf-code', '87654321') + click('#printer-form button[type=submit]'), wait: 1200 },
    // Both added printers fail to connect a moment after they are added. Their notices are cleared
    // once they have come, so the farm screens show the farm.
    { name: 'farm', run: `await new Promise((r) => setTimeout(r, 3000)); document.querySelectorAll('.g-toast').forEach((t) => t.remove());` + go('farm'), wait: 1600 },
    { name: 'farm-selected', run: `document.querySelectorAll('#farm-grid .g-farm-check').forEach((b) => b.click());`, wait: 900 },
    { name: 'farm-list', run: click('#farm-list'), wait: 900, after: click('#farm-tiles') + click('#farm-all') },
    // Preview the moments: the finish burst and the jam alarm on the first printer's tile. Nothing goes to a printer.
    { name: 'farm-moment-finish', run: click('#farm-m-finish'), wait: 700 },
    { name: 'farm-moment-jam', run: click('#farm-m-jam'), wait: 900, after: click('#farm-m-reset') },
    { name: 'calibration', run: `document.querySelectorAll('.g-toast').forEach((t) => t.remove());` + go('calib'), wait: 1800 },
    { name: 'calibration-print', run: click('#cal-next'), wait: 1800 },
    { name: 'calibration-result', run: click('#cal-next'), wait: 1600 },
    { name: 'calibration-save', run: click('#cal-next'), wait: 1200 },
    { name: 'calibration-saved', run: click('#cal-next'), wait: 1800, after: click('#cal-done') },
    // The Melody creator: the C major scale it starts with, its preview playing, and a tune typed in quick notation.
    { name: 'melody-creator', run: go('melody') + `document.querySelector('#mc-rows tr[data-i="2"]')?.click();`, wait: 1200 },
    // Stage melodies: Homing on Random, Set a melody open for Bed heating, then Preview next slice rolling the dice.
    { name: 'melody-creator-stages', run: click('.g-mc-st[data-stage="homing"] .g-mc-strnd') + `setTimeout(() => document.querySelector('.g-mc-st[data-stage="bed_heating"] .g-mc-stset')?.click(), 900);`, wait: 1700, after: escape },
    { name: 'melody-creator-random', run: click('#mc-st-roll'), wait: 700, after: click('.g-mc-st[data-stage="homing"] .g-mc-strnd') },
    // Fill silent: the Spring theme gives every silent stage a tune; stages with a melody keep theirs.
    { name: 'melody-creator-fill', run: `{ const s = document.querySelector('#mc-fill-theme'); s.value = 'spring'; s.dispatchEvent(new Event('change', { bubbles: true })); }` + `setTimeout(() => document.querySelector('#mc-st-fillsilent')?.click(), 500);`, wait: 1300 },
    { name: 'melody-creator-playing', run: click('#mc-voice-1') + click('#mc-preview'), wait: 350, after: click('#mc-preview') },
    { run: fill('#mc-quick', 'g4/8 g4/8 a4/16 g4/16 c5/16 b4/30 r/10 g4/8 g4/8 a4/16 g4/16 d5/16 c5/30') + click('#mc-quick-go'), wait: 700 },
    { run: `[...document.querySelectorAll('.g-dialog button')].find((b) => b.textContent.includes('Replace steps'))?.click();`, wait: 700 },
    { name: 'melody-creator-quick', run: `document.querySelector('#mc-rows tr[data-i="5"]')?.click();` + click('#mc-voice-2'), wait: 900 },
    // Add to start G-code: the tune kept for the Prepare printer, named under the buttons.
    { name: 'melody-creator-start-gcode', run: click('#mc-add-start') + `setTimeout(() => document.getElementById('mc-kept')?.scrollIntoView({ block: 'end' }), 300);`, wait: 5800 },
    { name: 'melody-creator-narrow', size: { width: 1040, height: 700 }, wait: 800, after: click('#mc-takeout-start') },
    { size: { width: 1440, height: 900 }, wait: 400 },
    // Several objects on the plate and the first 3D tools: a second model added beside the first,
    // Move, Rotate and Scale with typed values, an object pushed past the edge, then Arrange all.
    { run: `await window.bsgUi.sessions.items().find((d) => /Twisted vase/.test(d.label))?.run();`, wait: 900 },
    { name: 'prepare-plate', run: go('prepare') + click('#btn-add-model'), pick: 'model2', wait: 1800 },
    { name: 'prepare-move', run: click('#tool-move'), wait: 900 },
    { name: 'prepare-rotate', run: click('#tool-rotate') + commit('#rt-z', '30'), wait: 900 },
    { name: 'prepare-scale', run: click('#tool-scale') + commit('#sc-x', '150'), wait: 900 },
    { name: 'prepare-off-plate', run: click('#tool-move') + commit('#mv-x', '245'), wait: 1200 },
    { name: 'prepare-arranged', run: click('#btn-arrange'), wait: 1000 },
    { run: click('#tool-rotate') + commit('#rt-x', '90'), wait: 600 },
    { name: 'prepare-lay-flat', run: click('#tool-face') + click('#lf-auto'), wait: 1000 },
    { name: 'prepare-measure', run: click('#tool-measure') + tap(0, 0.5) + tap(1, 0.5), wait: 1000 },
    // More than one plate: the picked object goes to a new plate, which is then shown; Undo brings it back.
    { name: 'prepare-plates', run: click('#tp-close') + 'window.bsgUi.plate.moveTo(\'new\');' + click('.g-plates [data-plate]:nth-of-type(2)'), wait: 1200 },
    { run: click('#btn-undo') + "document.querySelectorAll('.g-toast').forEach((t) => t.remove());", wait: 500 },
    // Cut: the first object with the cut height at 40%, then cut into two closed parts.
    { name: 'prepare-cut', run: 'window.bsgUi.plate.select(window.bsgUi.plate.boxes()[0].id);' + click('#tool-cut') + "{ const r = document.querySelector('#ct-range'); r.value = String(Number(r.max) * 0.4); r.dispatchEvent(new Event('input', { bubbles: true })); }", wait: 1000 },
    { name: 'prepare-cut-done', run: click('#ct-go'), wait: 1200 },
    { run: click('#btn-undo') + "document.querySelectorAll('.g-toast').forEach((t) => t.remove());", wait: 500 },
    // A slanted cut: the plane leans 30 degrees about X, then the two parts; Undo and level it again.
    { name: 'prepare-cut-slant', run: commit('#ct-tx', '30'), wait: 900 },
    { name: 'prepare-cut-slant-done', run: click('#ct-go'), wait: 1200 },
    { run: click('#btn-undo') + click('#ct-level') + "document.querySelectorAll('.g-toast').forEach((t) => t.remove());", wait: 500 },
    // Cut connectors: two round plugs on the bottom part, looser holes in the top; then Undo and none again.
    { name: 'prepare-cut-plugs', run: click('#ct-conn-plug') + click('#ct-ccount-2'), wait: 900 },
    { name: 'prepare-cut-plugs-done', run: click('#ct-go'), wait: 1200 },
    { run: click('#btn-undo') + click('#ct-conn-none') + "document.querySelectorAll('.g-toast').forEach((t) => t.remove());", wait: 500 },
    // Parts and modifiers: a cylinder modifier at 80% Gyroid infill, and a support blocker, see-through.
    { name: 'prepare-parts', run: click('#tool-parts') + click('#pa-shape-cylinder') + click('#pa-add-modifier') + commit('#pa-set-sparse_infill_density', '80') + "document.querySelectorAll('.g-toast').forEach((t) => t.remove());", wait: 1000 },
    { name: 'prepare-parts-blocker', run: click('#pa-shape-box') + click('#pa-add-blocker') + commit('#pa-sz', '4') + "document.querySelectorAll('.g-toast').forEach((t) => t.remove());", wait: 1000 },
    { name: 'prepare-parts-view', run: click('#tp-close'), wait: 900 },
    { run: "for (let n = 0; n < 8 && window.bsgUi.plate.partsOf().length; n++) document.querySelector('#btn-undo').click();" + "document.querySelectorAll('.g-toast').forEach((t) => t.remove());", wait: 500 },
    // Object actions with Split to parts and Export as STL.
    { name: 'prepare-object-actions', run: click('#btn-obj-menu') + "setTimeout(() => document.querySelectorAll('[role=menu]').forEach((m) => { m.scrollTop = m.scrollHeight; }), 300);", wait: 900 },
    { run: escape, wait: 300 },
    // Painting: supports wanted along the middle and none lower down, then a band in Ink 2.
    { name: 'prepare-paint', run: click('#tool-paint') + commit('#pt-r', '7') + stroke(1, 0.6) + click('#pt-values [data-value="2"]') + stroke(1, 0.3), wait: 1000 },
    { name: 'prepare-paint-colour', run: click('#pt-kind-colour') + click('#pt-values [data-value="2"]') + stroke(1, 0.85), wait: 1000 },
    // Text: raised letters added beside the others.
    { name: 'prepare-text', run: click('#tool-text') + type('#tx-text', 'Glass') + click('#tx-go'), wait: 2500 },
    { run: click('#btn-undo') + click('#btn-undo') + click('#btn-undo') + click('#btn-undo') + click('#tp-close') + "document.querySelectorAll('.g-toast').forEach((t) => t.remove());", wait: 600 },
    { name: 'prepare-plate-narrow', size: { width: 1040, height: 700 }, run: click('#tool-scale'), wait: 900 },
    { size: { width: 1440, height: 900 }, run: click('#tp-close'), wait: 400 },
    { run: go('device'), wait: 500 },
    { printer: { gcode_state: 'FAILED', print_error: 50364419 }, run: `await window.bsg.printers.command(window.bsgUi.printers().list[0].id, 'pushall');`, wait: 1800 },
    { name: 'problem-printer-fault', after: `[...document.querySelectorAll('.g-alarm button')].find((b) => b.textContent.trim() === 'Not now').click();` },
    // Problems with the printer fault kept from the alarm, beside the board it follows.
    { name: 'problems', run: go('problems'), wait: 1400 },
  ],
};
