// The settings file on disk: safe writes, the backup, and a damaged file.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createStore } = require('../store.cjs');
const { createRecents } = require('../shell-ipc.cjs');
const Prefs = require('../ui/lib/prefs.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-store-'));
const open = (file) => createStore(file, { sanitize: Prefs.sanitize, defaults: Prefs.defaults });

test('first start: defaults, no file written, nothing damaged', () => {
  const file = path.join(tmp(), 'prefs.json');
  const s = open(file);
  assert.deepStrictEqual(s.get(), Prefs.defaults());
  assert.ok(!fs.existsSync(file));
  assert.deepStrictEqual(s.state(), { damaged: false, hasBackup: false, file, kept: null });
});

test('a change is saved and read back by the next start', () => {
  const file = path.join(tmp(), 'nested', 'prefs.json');
  open(file).set('theme', 'dark');
  assert.strictEqual(open(file).get().theme, 'dark');
  assert.deepStrictEqual(fs.readdirSync(path.dirname(file)), ['prefs.json']);
});

test('the backup holds the settings from before the last change', () => {
  const file = path.join(tmp(), 'prefs.json');
  const s = open(file);
  s.set('theme', 'dark');
  s.set('accent', 'violet');
  assert.ok(s.state().hasBackup);
  const r = s.restoreBackup();
  assert.ok(r.ok);
  assert.strictEqual(r.values.theme, 'dark');
  assert.strictEqual(r.values.accent, Prefs.defaults().accent);
  assert.strictEqual(open(file).get().accent, Prefs.defaults().accent);
});

test('bookkeeping writes do not replace the backup', () => {
  const file = path.join(tmp(), 'prefs.json');
  const s = open(file);
  s.set('theme', 'dark');
  s.set('theme', 'light');
  s.set('lastWorkspace', 'device', { keepBackup: true });
  assert.strictEqual(s.restoreBackup().values.theme, 'dark');
});

test('reset: all at once keeps the named keys and is one step back in the backup', () => {
  const file = path.join(tmp(), 'prefs.json');
  const s = open(file);
  s.set('firstStartDone', true, { keepBackup: true });
  s.set('theme', 'dark');
  s.set('accent', 'teal');
  const after = s.reset(null, ['firstStartDone']);
  assert.strictEqual(after.theme, Prefs.defaults().theme);
  assert.strictEqual(after.firstStartDone, true);
  const back = s.restoreBackup().values;
  assert.strictEqual(back.theme, 'dark');
  assert.strictEqual(back.accent, 'teal');
});

test('reset: one key leaves the others alone', () => {
  const s = open(path.join(tmp(), 'prefs.json'));
  s.set('theme', 'dark');
  s.set('accent', 'teal');
  const after = s.reset(['theme', 'no-such-key']);
  assert.strictEqual(after.theme, Prefs.defaults().theme);
  assert.strictEqual(after.accent, 'teal');
});

test('a damaged file is set aside, reported, and defaults are used', () => {
  const dir = tmp();
  const file = path.join(dir, 'prefs.json');
  fs.writeFileSync(file, '{ "theme": "dark", ');
  const s = open(file);
  assert.deepStrictEqual(s.get(), Prefs.defaults());
  const st = s.state();
  assert.strictEqual(st.damaged, true);
  assert.strictEqual(st.kept, path.join(dir, 'prefs.damaged.json'));
  assert.ok(fs.existsSync(st.kept));
  assert.ok(!fs.existsSync(file));
  s.acknowledgeDamage();
  assert.strictEqual(s.state().damaged, false);
  assert.ok(fs.existsSync(file));
  assert.ok(fs.existsSync(st.kept), 'the damaged copy stays for the person to look at');
});

test('a file that holds a list instead of settings counts as damaged', () => {
  const file = path.join(tmp(), 'prefs.json');
  fs.writeFileSync(file, '[1, 2, 3]');
  assert.strictEqual(open(file).state().damaged, true);
});

test('a damaged file can be put right from the backup', () => {
  const file = path.join(tmp(), 'prefs.json');
  const first = open(file);
  first.set('theme', 'dark');
  first.set('accent', 'red');
  fs.writeFileSync(file, 'not json at all');
  const s = open(file);
  assert.strictEqual(s.state().damaged, true);
  const r = s.restoreBackup();
  assert.ok(r.ok);
  assert.strictEqual(r.values.theme, 'dark');
  assert.strictEqual(s.state().damaged, false);
});

test('restore says so when there is no backup to read', () => {
  const file = path.join(tmp(), 'prefs.json');
  const s = open(file);
  assert.deepStrictEqual(s.restoreBackup(), { ok: false, error: 'There is no backup that can be read.' });
  fs.writeFileSync(`${file}.bak`, 'garbage');
  assert.strictEqual(s.restoreBackup().ok, false);
});

test('recent files are kept on disk and survive a damaged list', () => {
  const file = path.join(tmp(), 'recents.json');
  const r = createRecents(file);
  assert.deepStrictEqual(r.list(), []);
  r.add('/m/a.stl', 12);
  r.add('/m/b.gcode', 12);
  assert.ok(r.has('/m/a.stl'));
  assert.deepStrictEqual(createRecents(file).list().map((e) => e.path), ['/m/b.gcode', '/m/a.stl']);
  fs.writeFileSync(file, '{{{');
  assert.deepStrictEqual(createRecents(file).list(), []);
});
