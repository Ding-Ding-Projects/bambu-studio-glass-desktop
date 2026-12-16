// Settings change history: what is kept, how it is capped, Go back to a point, and the file it is saved in.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const PH = require('../ui/lib/prefhistory.js');
const Prefs = require('../ui/lib/prefs.js');
const { createPrefHistory } = require('../shell-ipc.cjs');

const ui = (f) => fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8');

test('only visible settings with a value are kept; hidden values and buttons never are', () => {
  assert.strictEqual(PH.keeps(Prefs, 'theme'), true);
  assert.strictEqual(PH.keeps(Prefs, 'accent'), true);
  for (const key of Object.keys(Prefs.HIDDEN)) assert.strictEqual(PH.keeps(Prefs, key), false, key);
  const action = Prefs.allRows().find((r) => r.type === 'action');
  assert.strictEqual(PH.keeps(Prefs, action.key), false);
  assert.strictEqual(PH.keeps(Prefs, 'no.such.setting'), false);
});

test('add puts the newest first, skips no-change and odd values, and stops at the cap', () => {
  let l = PH.add([], { t: 1, key: 'theme', from: 'dark', to: 'light' });
  l = PH.add(l, { t: 2, key: 'accent', from: 'violet', to: 'charge' });
  assert.deepStrictEqual(l.map((e) => e.key), ['accent', 'theme']);
  assert.strictEqual(PH.add(l, { t: 3, key: 'theme', from: 'light', to: 'light' }), l);
  assert.strictEqual(PH.add(l, { t: 3, key: 'theme', from: {}, to: 'light' }), l);
  let big = [];
  for (let i = 0; i < 20; i += 1) big = PH.add(big, { t: i, key: 'scale', from: i, to: i + 1 }, 5);
  assert.strictEqual(big.length, 5);
  assert.strictEqual(big[0].t, 19);
});

test('sanitize keeps well-formed kept entries only, newest first', () => {
  const raw = [{ t: 1, key: 'theme', from: 'dark', to: 'light' }, { t: 5, key: 'accent', from: 'a', to: 'b', extra: 1 },
    { t: 'x', key: 'theme' }, { t: 2, key: 'firstStartDone', from: false, to: true }, null, { t: 3, key: 'glass', from: [], to: 1 }];
  assert.deepStrictEqual(PH.sanitize(raw, Prefs), [{ t: 5, key: 'accent', from: 'a', to: 'b' }, { t: 1, key: 'theme', from: 'dark', to: 'light' }]);
  assert.deepStrictEqual(PH.sanitize('nope', Prefs), []);
});

test('Go back to a point sets each setting changed since to its value before its oldest change', () => {
  const l = [
    { t: 4, key: 'theme', from: 'light', to: 'dark' },
    { t: 3, key: 'accent', from: 'violet', to: 'charge' },
    { t: 2, key: 'theme', from: 'system', to: 'light' },
    { t: 1, key: 'scale', from: 100, to: 115 },
  ];
  assert.deepStrictEqual(PH.backTo(l, 0), [{ key: 'theme', value: 'light' }]);
  assert.deepStrictEqual(PH.backTo(l, 2).sort((a, b) => a.key.localeCompare(b.key)), [{ key: 'accent', value: 'violet' }, { key: 'theme', value: 'system' }]);
  assert.strictEqual(PH.backTo(l, 3).length, 3);
});

test('values read as Preferences shows them, and times are 24-hour', () => {
  assert.strictEqual(PH.valueText(Prefs.rowFor('theme'), 'light'), 'Light');
  assert.strictEqual(PH.valueText({ type: 'switch' }, true), 'On');
  assert.strictEqual(PH.valueText({ type: 'switch' }, false), 'Off');
  assert.strictEqual(PH.valueText({ type: 'text' }, ''), 'Empty');
  assert.ok(PH.valueText({ type: 'path' }, 'x'.repeat(80)).includes('…'));
  const t = new Date(2026, 11, 16, 19, 4).getTime();
  assert.strictEqual(PH.timeText(t), '19:04');
  assert.strictEqual(PH.dayLabel(t, t + 60000), 'Today');
  assert.strictEqual(PH.dayLabel(t, t + 24 * 3600 * 1000), 'Yesterday');
  assert.ok(PH.sectionOf(Prefs, 'theme'));
  assert.match(PH.describe(Prefs, { key: 'theme', from: 'dark', to: 'light' }), /: Dark to Light$/);
});

test('the saved file notes changed kept settings only, survives a reload, and clears', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-ph-'));
  const file = path.join(dir, 'prefs-history.json');
  const h = createPrefHistory(file);
  h.note({ theme: 'dark', accent: 'violet', firstStartDone: false }, { theme: 'light', accent: 'violet', firstStartDone: true }, 10);
  assert.deepStrictEqual(h.list(), [{ t: 10, key: 'theme', from: 'dark', to: 'light' }]);
  h.note({ theme: 'light' }, { theme: 'light' }, 11);
  assert.strictEqual(createPrefHistory(file).list().length, 1);
  h.clear();
  assert.deepStrictEqual(createPrefHistory(file).list(), []);
  fs.writeFileSync(file, '{broken');
  assert.deepStrictEqual(createPrefHistory(file).list(), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the panel is wired in: scripts load in order, Preferences shows it, and the palette opens it', () => {
  const html = ui('index.html');
  assert.ok(html.indexOf('lib/prefhistory.js') > 0 && html.indexOf('"prefhistory.js"') < html.indexOf('"preferences.js"'));
  assert.match(ui('preferences.js'), /category = 'history'/);
  assert.match(ui('prefhistory.js'), /label: 'Settings change history'/);
  assert.match(ui('prefhistory.js'), /Go back to before/);
});
