// Language modes: the Cantonese wording file, how a text shows in each mode, and the window wiring.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const W = require('../ui/lib/wording.js');
const Prefs = require('../ui/lib/prefs.js');

const file = path.join(__dirname, '..', 'ui', 'i18n', 'yue-HK.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const words = W.load(data).words;
const ui = (f) => fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8');

test('the wording file loads, and every entry is real Cantonese or a kept name', () => {
  assert.strictEqual(W.load(data).ok, true);
  assert.ok(words.map.size >= 300, `${words.map.size} entries`);
  const kept = /^(Ink|Ink Dispenser|Bambu|G-code|App|GitHub|3D|PEI|\(|\d)/;
  for (const [en, yue] of words.map) {
    assert.ok(/[㐀-鿿]/.test(yue) || kept.test(yue), `${en} has Cantonese: ${yue}`);
    assert.ok(!/AMS|filament/i.test(yue), `${en} keeps the Ink words`);
  }
  assert.strictEqual(words.map.get('Ink'), 'Ink');
  assert.strictEqual(words.map.get('Ink Dispenser'), 'Ink Dispenser');
  assert.strictEqual(W.load({ format: 'x' }).ok, false);
  assert.strictEqual(W.load({ format: W.FORMAT, version: 1, strings: [] }).ok, false);
  assert.strictEqual(W.load({ format: W.FORMAT, version: 1, strings: {}, patterns: [{ re: '(', yue: 'x' }] }).ok, true);
});

test('each mode shows English, Cantonese, or both, and missing wording falls back to English', () => {
  assert.deepStrictEqual(W.show(words, 'Slice plate', 'en', 'under'), { text: 'Slice plate', hint: '' });
  assert.deepStrictEqual(W.show(words, 'Slice plate', 'yue', 'under'), { text: '切片', hint: '' });
  assert.deepStrictEqual(W.show(words, 'Slice plate', 'both', 'under'), { text: 'Slice plate\n切片', hint: '' });
  assert.deepStrictEqual(W.show(words, 'Slice plate', 'both', 'beside'), { text: 'Slice plate · 切片', hint: '' });
  assert.deepStrictEqual(W.show(words, 'Slice plate', 'both', 'hover'), { text: 'Slice plate', hint: '切片' });
  assert.deepStrictEqual(W.show(words, 'Nothing like this', 'yue', 'under'), { text: 'Nothing like this', hint: '' });
  assert.strictEqual(W.show(words, '  Prepare ', 'yue').text, '  準備 ');
  assert.strictEqual(W.yueOf(words, 'Plate 12'), '第 12 塊板');
  assert.strictEqual(W.yueOf(words, 'Layer 3 of 40'), '第 3 層，共 40 層');
  assert.strictEqual(W.yueOf(words, '42'), null);
  const c = W.coverage(words, ['Prepare', 'Nothing like this']);
  assert.deepStrictEqual([c.done, c.total, c.missing], [1, 2, ['Nothing like this']]);
});

test('every Preferences category and the rail have Cantonese', () => {
  for (const c of Prefs.CATEGORIES) assert.ok(W.yueOf(words, c.label), `${c.label}`);
  for (const t of ['Home', 'Prepare', 'Preview', 'Device', 'Multi-device', 'Project', 'Calibration', 'New tab']) assert.ok(W.yueOf(words, t), t);
  for (const k of ['displayName', 'sounds', 'narrate', 'messReminder', 'theme', 'motion']) assert.ok(W.yueOf(words, Prefs.rowFor(k).label), k);
});

test('the language rows save, and the window loads the wording through the main process', () => {
  assert.strictEqual(Prefs.defaults().language, 'en');
  assert.strictEqual(Prefs.validate('language', 'yue').ok, true);
  assert.strictEqual(Prefs.validate('language', 'fr').ok, false);
  assert.strictEqual(Prefs.validate('languageLayout', 'hover').ok, true);
  const html = ui('index.html');
  const order = (f) => html.indexOf(`src="${f}"`);
  assert.ok(order('lib/wording.js') > 0 && order('lib/wording.js') < order('wording.js'));
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'preload.cjs'), 'utf8'), /wording: \(\) => ipcRenderer\.invoke\('wording:get'\)/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'shell-ipc.cjs'), 'utf8'), /'i18n', 'yue-HK\.json'/);
  const w = ui('wording.js');
  assert.match(w, /MutationObserver/);
  assert.match(w, /function wordingCheck\(/);
  assert.match(ui('preferences.js'), /wordingCheck\(\) \{ ui\.wording\.wordingCheck\(\); \}/);
});
