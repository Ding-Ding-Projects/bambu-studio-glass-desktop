// Keyboard shortcuts: the sheet's list agrees with the keys the app handles, and commands show their keys.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../ui/lib/shortcuts.js');

const ui = (f) => fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8');
const group = (id) => S.GROUPS.find((g) => g.id === id);
const keysOf = (id) => group(id).rows.flatMap((r) => r.keys);

test('every group has rows, and every row says what it does and has at least one key', () => {
  assert.deepStrictEqual(S.GROUPS.map((g) => g.label), ['Everywhere', 'Prepare', 'Preview', 'Lists']);
  for (const g of S.GROUPS) {
    assert.ok(g.rows.length > 0, g.label);
    for (const r of g.rows) {
      assert.ok(r.does && r.keys.length > 0, `${g.label}: ${r.does}`);
      for (const k of r.keys) assert.ok(typeof k === 'string' && k.trim(), `${g.label}: ${r.does}`);
    }
  }
});

test('the Prepare list has every tool key that the plate page handles', () => {
  const tools = [...ui('plate.js').matchAll(/\{ id: '[a-z]+', icon: '[a-z]+', label: '([^']+)', key: '([A-Z])'/g)];
  assert.ok(tools.length >= 9, 'the tool list was found');
  const keys = keysOf('prepare');
  for (const [, label, key] of tools) assert.ok(keys.includes(key), `${label} (${key})`);
  for (const k of ['A', 'F2', 'Page Up', 'Page Down', 'Ctrl+D', 'Ctrl+Shift+C', 'Delete', 'Ctrl+Z', 'Ctrl+Y', 'Esc']) assert.ok(keys.includes(k), k);
});

test('Preview, Everywhere and Lists match the keys their pages handle', () => {
  const preview = ui('previewpage.js');
  for (const k of ['ArrowUp', 'ArrowDown', "' '", "'+'", "'-'", '0:', 'v:']) assert.ok(preview.includes(k), `previewpage.js handles ${k}`);
  for (const k of ['↑', '↓', 'Space', '+', '-', '0', 'V']) assert.ok(keysOf('preview').includes(k), k);
  for (const k of ['Ctrl+Shift+F', 'Ctrl+/', 'Ctrl+,', 'Ctrl+N', 'Ctrl+W', 'Ctrl+T', 'Ctrl+S', 'Ctrl+Alt+E']) assert.ok(keysOf('everywhere').includes(k), k);
  assert.deepStrictEqual(keysOf('lists'), ['Shift+F10', 'Delete', 'Ctrl+C']);
  assert.match(ui('notices.js'), /aria-keyshortcuts/);
});

test('the search finds a row by what it does, by its group or by its key, and drops empty groups', () => {
  const words = (q) => (s) => String(s).toLowerCase().includes(q.toLowerCase());
  assert.deepStrictEqual(S.filter(words('rename')).map((g) => g.id), ['prepare']);
  assert.deepStrictEqual(S.filter(words('rename'))[0].rows.map((r) => r.does), ['Rename the plate']);
  assert.ok(S.filter(words('f2'))[0].rows.some((r) => r.keys.includes('F2')));
  assert.strictEqual(S.filter(words('lists'))[0].rows.length, 3, 'a group name matches all of its rows');
  assert.deepStrictEqual(S.filter(words('nothing like this')), []);
  assert.strictEqual(S.filter(null).length, 4, 'no search shows every group');
});

test('commands carry their keys, the plate menu shows F2 and A for the plate in view, and Ctrl+/ opens the sheet', () => {
  const plate = ui('plate.js');
  for (const [label, key] of [['Undo the last change on the plate', 'Ctrl+Z'], ['Redo on the plate', 'Ctrl+Y'], ['Arrange all objects on the plate', 'A'],
    ['Duplicate the picked object', 'Ctrl+D'], ['Centre the picked object on the plate', 'Ctrl+Shift+C'], ['Delete the picked object', 'Delete'],
    ['Rename the plate shown now', 'F2'], ['Show the next plate', 'Page Down'], ['Show the previous plate', 'Page Up'], ['Move the picked object', 'M']]) {
    assert.ok(plate.includes(`label: '${label}', key: '${key}'`), `${label} shows ${key}`);
  }
  assert.match(plate, /here = id === state\.plate/);
  assert.match(plate, /key: here \? 'F2' : undefined/);
  assert.match(plate, /here && key === 'arrange' \? \{ \.\.\.cmd, key: 'A' \}/);
  const shell = ui('shell.js');
  assert.match(shell, /addCommand\(\{ label: 'Keyboard shortcuts', key: 'Ctrl\+\/', run: openShortcuts \}\)/);
  assert.match(shell, /e\.key === '\/' \|\| e\.code === 'Slash'\)\) \{ e\.preventDefault\(\); openShortcuts\(\); \}/);
  assert.match(ui('index.html'), /<script src="lib\/shortcuts\.js"><\/script>/);
});
