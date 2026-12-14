// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../ui/lib/wordlock.js');
const C = require('../ui/lib/comfort.js');
const Prefs = require('../ui/lib/prefs.js');

const WORDS = { 'build plate': 'Griddle', printer: 'Big Box', 'print job': 'Bake', Ink: 'ink' };

test('a sealed words file opens only with its PIN, and the PIN is never kept', async () => {
  const { lock, key } = await L.seal(WORDS, '4821', 'pin', { name: 'mine.json', bytes: 120 });
  assert.ok(L.lockOk(lock));
  assert.ok(key);
  const text = JSON.stringify(lock);
  for (const w of ['Griddle', 'Big Box', 'Bake', '4821']) assert.ok(!text.includes(w), `${w} is not in the sealed lock`);
  assert.equal(await L.open(lock, '1111'), null);
  const o = await L.open(lock, '4821');
  assert.deepEqual(o.entries, WORDS);
  // A new file sealed with the open key opens with the same PIN; the box changes.
  const next = await L.reseal(lock, o.key, { slice: 'Chop' }, { name: 'two.json', bytes: 30 });
  assert.notEqual(next.data, lock.data);
  assert.equal(next.count, 1);
  assert.equal(next.salt, lock.salt);
  assert.deepEqual((await L.open(next, '4821')).entries, { slice: 'Chop' });
  // A box changed by hand does not open.
  const bent = { ...lock, data: lock.data.slice(0, -6) + (lock.data.endsWith('AAAAAA') ? 'BBBBBB' : 'AAAAAA') };
  await assert.rejects(() => L.open(bent, '4821'));
});

test('a password lock and the shape kept in settings', async () => {
  const { lock } = await L.seal(WORDS, 'tray and ladle', 'password', { relock: false });
  assert.equal(lock.kind, 'password');
  assert.equal(lock.relock, false);
  assert.ok((await L.open(lock, 'tray and ladle')).entries);
  assert.equal(L.lockOk({ ...lock, extra: 1 }), false);
  assert.equal(L.lockOk({ ...lock, kind: 'face' }), false);
  assert.equal(L.lockOk({ ...lock, count: 0 }), false);
  assert.equal(L.lockOk({ ...lock, data: '<script>' }), false);
  const { relock, ...noRelock } = lock;
  assert.equal(relock, false);
  assert.equal(L.lockOk(noRelock), false);
  assert.equal(Prefs.validate('wordsLock', lock).ok, true);
  assert.equal(Prefs.validate('wordsLock', null).ok, true);
  assert.equal(Prefs.validate('wordsLock', { ...lock, hash: 'x' }).ok, false);
});

test('only your own words are counted as only yours', () => {
  const rows = L.classify(WORDS, 'Start the print job on the printer. Load the Ink. A big box of parts.');
  const by = Object.fromEntries(rows.map((r) => [r.plain, r.onlyYours]));
  assert.equal(by['build plate'], true);
  assert.equal(by.printer, false, 'big and box are both app words');
  assert.equal(by['print job'], true);
  assert.equal(by.Ink, false, 'the same word with another case says nothing');
});

test('the leak check finds whole words and phrases only', () => {
  assert.deepEqual(L.findIn('Sign in to see your Griddle setups.', ['Griddle', 'Bake']), ['Griddle']);
  assert.deepEqual(L.findIn('griddles and baker', ['Griddle', 'Bake']), []);
  assert.deepEqual(L.findIn('a BIG\nBOX here', ['Big Box']), ['Big Box']);
  assert.deepEqual(L.findIn(null, ['Big Box']), []);
  assert.ok(L.SURFACES.length >= 6);
  assert.ok(L.SURFACES.every((s) => s.id && s.name && s.help));
});

test('what is in force: a lock hides the words until it is opened, and School mode wins', async () => {
  const { lock } = await L.seal(WORDS, '4821', 'pin');
  const prefs = { ...Prefs.defaults(), wordsLock: lock, wordsEntries: null };
  assert.equal(C.effective(prefs).values.wordsEntries, null);
  assert.equal(C.effective(prefs).because.wordsEntries, 'Words behind a lock');
  assert.deepEqual(C.effective(prefs, new Date(), WORDS).values.wordsEntries, WORDS);
  assert.equal(C.effective(prefs, new Date(), { '': 'bad' }).values.wordsEntries, null);
  const school = { ...prefs, school: { on: true, lock: null } };
  assert.equal(C.effective(school, new Date(), WORDS).values.wordsEntries, null);
  // With no lock the plain file is used as before.
  const plain = { ...Prefs.defaults(), wordsEntries: WORDS };
  assert.deepEqual(C.effective(plain).values.wordsEntries, WORDS);
});
