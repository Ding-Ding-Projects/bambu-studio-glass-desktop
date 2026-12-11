'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { addEntry, removeEntry, launcherText } = require('../squirrel.cjs');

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
