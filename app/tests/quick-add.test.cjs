'use strict';
// Quick add: a notice that names a setting carries that setting's own control and Save.
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8');
const Prefs = require('../ui/lib/prefs.js');

test('the notice control writes through the same check as Preferences and offers all settings', () => {
  const shell = read('shell.js');
  const fn = shell.slice(shell.indexOf('function settingToast('), shell.indexOf('const ui = window.bsgUi = {'));
  assert.match(fn, /Prefs\.rowFor\(key\)/);
  assert.match(fn, /await api\.prefs\.set\(key, value\)/);
  assert.match(fn, /showWorkspace\('preferences', \{ category: row\.category \}\)/);
  assert.match(fn, /\['switch', 'choice', 'text'\]\.includes\(row\.type\)/);
  assert.match(shell, /settingToast,\r?\n/);
});

test('the clean-up reminder, One thing at a time and the theme switch carry their settings', () => {
  assert.match(read('voice.js'), /ui\.settingToast\('The clean-up reminder is off\.', 'messReminder'\)/);
  assert.match(read('comfort.js'), /ui\.settingToast\('One thing at a time is off\. The side panels are back\.', 'focusOne'\)/);
  assert.match(read('shell.js'), /settingToast\(`The theme is .*`, 'theme'\)/);
  for (const key of ['messReminder', 'focusOne', 'theme']) assert.ok(['switch', 'choice'].includes(Prefs.rowFor(key).type), key);
});

test('a notice can carry an extra line', () => {
  const kit = read('kit.js');
  assert.match(kit, /function toast\(text, \{ tone = 'ok', error = false, ms = 5000, action, extra \} = \{\}\)/);
  assert.match(kit, /if \(extra\) \{ t\.classList\.add\('has-extra'\); t\.append\(el\('div', \{ class: 'g-toast-extra' \}, extra\)\); \}/);
});
