'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { addEntry, removeEntry, launcherText, squirrelAction } = require('../squirrel.cjs');

const bin = 'C:\\Users\\Ana Lú\\AppData\\Local\\BambuStudioGlass\\bin';

test('adds the folder once and keeps every other entry as written', () => {
  const before = '%USERPROFILE%\\tools;C:\\other';
  const after = addEntry(before, bin);
  assert.equal(after, before + ';' + bin);
  assert.equal(addEntry(after, bin), after, 'no duplicate after an update');
  assert.equal(addEntry(after, bin.toUpperCase() + '\\'), after, 'case and trailing slash do not duplicate');
});

test('creates PATH when there is none', () => {
  assert.equal(addEntry('', bin), bin);
});

test('handles a long PATH without cutting it', () => {
  const long = Array.from({ length: 200 }, (_, i) => `C:\\dir${i}`).join(';');
  const after = addEntry(long, bin);
  assert.ok(after.length > 1024);
  assert.equal(after.slice(0, long.length), long);
});

test('uninstall removes only our entry and restores the value exactly', () => {
  const before = 'C:\\a;%X%\\b;;C:\\c';
  assert.equal(removeEntry(addEntry(before, bin), bin), before);
  assert.equal(removeEntry(before, bin), before, 'nothing to remove leaves it untouched');
});

test('launcher passes every argument and the exit code through', () => {
  const t = launcherText('C:\\Program Files\\Bambu Studio Glass\\app.exe');
  assert.match(t, /"C:\\Program Files\\Bambu Studio Glass\\app.exe" %\*/);
  assert.match(t, /exit \/b %ERRORLEVEL%/);
});

test('the first run after setup opens the window; only setup events quit', () => {
  assert.equal(squirrelAction('--squirrel-firstrun'), null, 'setup launches the app with this flag, so it must start');
  assert.equal(squirrelAction(undefined), null);
  assert.equal(squirrelAction('model.stl'), null);
  assert.equal(squirrelAction('--squirrel-install'), 'install');
  assert.equal(squirrelAction('--squirrel-updated'), 'install');
  assert.equal(squirrelAction('--squirrel-uninstall'), 'uninstall');
  assert.equal(squirrelAction('--squirrel-obsolete'), 'quit');
});

test('the release checks that the packaged app opens its window before publishing', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8');
  assert.match(main, /process\.env\.BSG_START_CHECK\) watchStart\(/);
  const wf = fs.readFileSync(path.join(__dirname, '..', '..', '.github', 'workflows', 'release.yml'), 'utf8');
  assert.match(wf, /BSG_START_CHECK/);
  assert.match(wf, /--squirrel-firstrun/);
  assert.ok(wf.indexOf('Start check') < wf.indexOf('publish-release.ps1'), 'the start check runs before publishing');
});
