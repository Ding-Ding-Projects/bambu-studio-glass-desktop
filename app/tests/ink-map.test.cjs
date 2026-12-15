// The Ink map page: its report of what to fix and what was checked, and how the page is wired in.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../ui/lib/prepare.js');

const UI = path.join(__dirname, '..', 'ui');
const read = (f) => fs.readFileSync(path.join(UI, f), 'utf8');

test('an Ink no tray holds names its objects and offers a loaded Ink instead', () => {
  const r = P.inkMapReport({
    inks: [{ slot: 1, name: 'PLA Basic', type: 'PLA', tray: 'A1' }, { slot: 2, name: 'PC', type: 'PC', tray: '' }],
    trays: [{ label: 'A1', type: 'PLA' }, { label: 'A2', empty: true }],
    objects: [{ name: 'Box', inks: [1] }, { name: 'Logo badge', inks: [2] }],
  });
  const fix = r.fixes.find((f) => f.slot === 2);
  assert.match(fix.text, /No tray holds PC, so Logo badge cannot print with Ink 2 yet/);
  assert.deepStrictEqual(fix.actions, ['use', 'sync', 'remove']);
  assert.strictEqual(fix.into, 1);
  assert.strictEqual(r.checks.find((c) => c.label === 'Every Ink is in a tray').ok, false);
});

test('a tray that was emptied or now holds another type is named', () => {
  const r = P.inkMapReport({
    inks: [{ slot: 1, name: 'PLA', type: 'PLA', tray: 'A1' }, { slot: 2, name: 'PETG', type: 'PETG', tray: 'A2' }],
    trays: [{ label: 'A1', empty: true }, { label: 'A2', type: 'PLA' }],
    objects: [{ name: 'Cup', inks: [1, 2] }],
  });
  assert.match(r.fixes[0].text, /synced from tray A1, which is empty now/);
  assert.match(r.fixes[1].text, /Ink 2 is PETG, but tray A2 now holds PLA/);
  assert.strictEqual(r.checks.find((c) => c.label === 'Types match the trays').ok, false);
});

test('an unused Ink is worth a look, and nothing read yet says so', () => {
  const r = P.inkMapReport({ inks: [{ slot: 1, name: 'A', type: 'PLA' }, { slot: 2, name: 'B', type: 'PLA' }], trays: null, objects: [{ name: 'Cup', inks: [1] }] });
  assert.deepStrictEqual(r.fixes.map((f) => [f.slot, f.tone]), [[2, 'info']]);
  assert.deepStrictEqual(r.checks.find((c) => c.label === 'Ink Dispenser read'), { label: 'Ink Dispenser read', detail: 'Sync to check the trays', ok: false });
  const none = P.inkMapReport({ inks: [{ slot: 1, name: 'A', type: 'PLA' }], trays: null, objects: [] });
  assert.deepStrictEqual(none.fixes, []);
  assert.strictEqual(none.checks[0].ok, null);
});

test('the Ink map page is a workspace of its own, opened from the Ink card', () => {
  const html = read('index.html');
  assert.match(html, /id="ws-inkmap"/);
  assert.match(html, /id="btn-ink-map"/);
  assert.ok(html.indexOf('src="lib/sendprint.js"') < html.indexOf('src="inkmap.js"'));
  assert.match(read('shell.js'), /'process', 'inkmap'/);
  assert.match(read('shell.js'), /label: 'Ink map', icon: 'branch'/);
  assert.match(read('workspacetabs.js'), /\['process', 'inkmap', 'melodies'/);
  const page = read('inkmap.js');
  for (const id of ['im-sync', 'im-slice', 'im-back', 'im-trays', 'im-map', 'im-fixes', 'im-checks']) assert.match(page, new RegExp(`'${id}'`));
  assert.match(read('preparepanel.js'), /inkMap: \(\) => \(/);
  assert.match(read('plate.js'), /objectInks\(\)/);
});
