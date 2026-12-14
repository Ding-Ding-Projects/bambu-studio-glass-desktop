// The logic the window shares with the main process: filtering, settings and recent files.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const Match = require('../ui/lib/match.js');
const Prefs = require('../ui/lib/prefs.js');
const Recents = require('../ui/lib/recents.js');

test('plain filter: every word must appear, in any order, ignoring case', () => {
  const m = Match.makeMatcher('mini a1');
  assert.ok(m.test('180 x 180 mm (A1 mini)'));
  assert.ok(!m.test('256 x 256 mm (X1, P1, A1)'));
  assert.strictEqual(m.error, null);
  assert.ok(Match.makeMatcher('   ').empty);
  assert.ok(Match.makeMatcher('').test('anything'));
});

test('regex filter: a bad pattern matches nothing and says why', () => {
  const ok = Match.makeMatcher('^0\\.\\d+ mm$', { regex: true });
  assert.ok(ok.test('0.4 mm'));
  assert.ok(!ok.test('about 0.4 mm'));
  const bad = Match.makeMatcher('(', { regex: true });
  assert.ok(!bad.test('('));
  assert.ok(typeof bad.error === 'string' && bad.error.length > 0);
});

test('filter helpers: list, count line, token insert and escaping', () => {
  const items = [{ n: 'Home' }, { n: 'Prepare' }, { n: 'Preview' }];
  assert.deepStrictEqual(Match.filterList(items, Match.makeMatcher('pre'), (i) => i.n).map((i) => i.n), ['Prepare', 'Preview']);
  assert.strictEqual(Match.countText(2, 3), '2 of 3 shown');
  assert.deepStrictEqual(Match.insertToken('ab', 1, 1, '\\d+'), { text: 'a\\d+b', cursor: 4 });
  assert.deepStrictEqual(Match.insertToken('abc', 1, 2, '.'), { text: 'a.c', cursor: 2 });
  assert.ok(new RegExp(`^${Match.escapeRegex('a.b*(c)')}$`).test('a.b*(c)'));
  assert.ok(Match.BLOCKS.length >= 6 && Match.BLOCKS.every((b) => b.label && b.token));
});

test('settings: every row is complete and every key is unique', () => {
  const rows = Prefs.allRows();
  const keys = rows.map((r) => r.key);
  assert.strictEqual(new Set(keys).size, keys.length);
  assert.ok(Prefs.CATEGORIES.length >= 8);
  for (const r of rows) {
    assert.ok(r.label && r.help, `${r.key} has a label and a help line`);
    assert.ok(!/[\u2014\u2013]/.test(r.label + r.help), `${r.key} has no long dashes`);
    if (r.type === 'choice') {
      assert.ok(r.options.length >= 2, `${r.key} has choices`);
      if (r.default !== undefined) assert.ok(r.options.some((o) => o.value === r.default), `${r.key} default is one of its choices`);
    }
    if (r.type === 'number') assert.ok(r.min <= r.default && r.default <= r.max, `${r.key} default is in range`);
  }
});

test('settings: defaults pass their own checks', () => {
  const d = Prefs.defaults();
  for (const [key, value] of Object.entries(d)) {
    const r = Prefs.validate(key, value);
    assert.ok(r.ok, `${key}: ${r.error}`);
  }
  assert.deepStrictEqual(Prefs.sanitize(d), d);
});

test('settings: wrong values are refused with a plain reason', () => {
  assert.deepStrictEqual(Prefs.validate('theme', 'dark'), { ok: true, value: 'dark' });
  assert.ok(!Prefs.validate('theme', 'neon').ok);
  assert.ok(!Prefs.validate('compact', 'yes').ok);
  assert.deepStrictEqual(Prefs.validate('recentsKeep', ' 20 '), { ok: true, value: 20 });
  assert.ok(/needs a number/.test(Prefs.validate('recentsKeep', 'many').error));
  assert.ok(/goes from 0 to 50/.test(Prefs.validate('recentsKeep', 51).error));
  assert.ok(/no setting called/.test(Prefs.validate('nope', 1).error));
  assert.ok(!Prefs.validate('locked', 'x').ok);
  assert.ok(Prefs.validate('locked', ['card-printer']).ok);
});

test('settings: a saved file keeps known good values and drops the rest', () => {
  const d = Prefs.defaults();
  const out = Prefs.sanitize({ theme: 'light', accent: 'pink', recentsKeep: 7, stray: true, compact: 1 });
  assert.strictEqual(out.theme, 'light');
  assert.strictEqual(out.accent, d.accent);
  assert.strictEqual(out.recentsKeep, 7);
  assert.strictEqual(out.compact, d.compact);
  assert.ok(!('stray' in out));
  assert.deepStrictEqual(Prefs.sanitize(null), d);
  assert.deepStrictEqual(Prefs.sanitize([1, 2]), d);
});

test('settings: each row says where its value comes from', () => {
  const theme = Prefs.rowFor('theme');
  const bed = Prefs.rowFor('bed');
  assert.strictEqual(Prefs.provenance(theme, theme.default), 'Default from the installer');
  assert.strictEqual(Prefs.provenance(bed, bed.default), 'Default from the printer profile');
  assert.strictEqual(Prefs.provenance(theme, 'dark'), `Changed by you. Default was ${Prefs.show(theme, theme.default)}.`);
  assert.strictEqual(Prefs.provenance(bed, bed.default, ['bed']), 'Chosen by you during first start');
  assert.ok(/^Chosen by you during first start\. Default was /.test(Prefs.provenance(bed, '180', ['bed'])));
  assert.strictEqual(Prefs.show(Prefs.rowFor('compact'), true), 'On');
});

test('recent files: newest first, one entry per file, pins survive', () => {
  let list = [];
  list = Recents.add(list, '/a/one.stl', 1000, 12);
  list = Recents.add(list, '/a/two.gcode', 2000, 12);
  list = Recents.pin(list, '/a/one.stl', true);
  list = Recents.add(list, '/a/one.stl', 3000, 12);
  assert.deepStrictEqual(list.map((e) => e.path), ['/a/one.stl', '/a/two.gcode']);
  assert.deepStrictEqual(list[0], { path: '/a/one.stl', kind: 'model', at: 3000, pinned: true });
  assert.strictEqual(list[1].kind, 'gcode');
  assert.deepStrictEqual(Recents.add(list, '/a/notes.txt', 4000, 12), list);
  assert.deepStrictEqual(Recents.clear(list).map((e) => e.path), ['/a/one.stl']);
  assert.deepStrictEqual(Recents.remove(list, '/a/one.stl').map((e) => e.path), ['/a/two.gcode']);
});

test('recent files: a print summary is kept, cleaned, carried over a reopen and shown as three chips', () => {
  let list = Recents.add([], '/p/vase.3mf', 1000, 12);
  list = Recents.note(list, '/p/vase.3mf', { seconds: 5040, grams: 38.4, ink: 'PLA Basic', colour: '#2E9E5BFF', more: 1, stray: 'x' });
  assert.deepStrictEqual(list[0].sum, { seconds: 5040, grams: 38.4, ink: 'PLA Basic', colour: '', more: 1 });
  list = Recents.note(list, '/p/vase.3mf', { seconds: 5040, grams: 38.4, ink: 'PLA\u0007 Basic', colour: '#2E9E5B', more: 1 });
  assert.strictEqual(list[0].sum.ink, 'PLA Basic');
  assert.strictEqual(list[0].sum.colour, '#2e9e5b');
  list = Recents.add(list, '/p/vase.3mf', 2000, 12);
  assert.strictEqual(list[0].sum.grams, 38.4, 'reopening keeps the summary');
  assert.deepStrictEqual(Recents.sumChips(list[0].sum), [
    { kind: 'time', text: '1 h 24 min' }, { kind: 'grams', text: '38 g' }, { kind: 'ink', text: 'PLA Basic +1', colour: '#2e9e5b' }]);
  assert.deepStrictEqual(Recents.sumChips({ seconds: 20, grams: 2.34, ink: '', colour: '', more: 0 }).map((c) => c.text), ['1 min', '2.3 g']);
  assert.strictEqual(Recents.note(list, '/p/vase.3mf', { seconds: -1, grams: 'x' })[0].sum, undefined, 'a summary with nothing usable is removed');
  assert.strictEqual(Recents.note(list, '/p/other.3mf', { seconds: 60 })[0].sum.grams, 38.4, 'a path not in the list changes nothing');
  assert.deepStrictEqual(Recents.sumChips(null), []);
});

test('recent files: the keep count drops the oldest unpinned entries only', () => {
  let list = [];
  for (let i = 0; i < 5; i++) list = Recents.add(list, `/m/${i}.stl`, i, 50);
  list = Recents.pin(list, '/m/0.stl', true);
  const kept = Recents.trim(list, 2);
  assert.deepStrictEqual(kept.map((e) => e.path), ['/m/4.stl', '/m/3.stl', '/m/0.stl']);
  assert.deepStrictEqual(Recents.trim(list, 0).map((e) => e.path), ['/m/0.stl']);
});

test('recent files: a damaged list is cleaned, and the filters and dates read well', () => {
  const dirty = [null, { path: 5 }, { path: '/x/a.stl', at: 'soon', pinned: 'yes' }, { path: '/x/a.stl' }, { path: '/x/b.exe' }, { path: 'C:\\x\\c.GCODE', at: 9, pinned: true }];
  assert.deepStrictEqual(Recents.sanitize(dirty), [
    { path: '/x/a.stl', kind: 'model', at: 0, pinned: false },
    { path: 'C:\\x\\c.GCODE', kind: 'gcode', at: 9, pinned: true },
  ]);
  assert.deepStrictEqual(Recents.sanitize('nope'), []);
  const DAY = 24 * 60 * 60 * 1000;
  const now = new Date(2026, 5, 15, 12).getTime();
  const list = [{ path: '/a.stl', at: now - DAY, pinned: true }, { path: '/b.stl', at: now - 9 * DAY, pinned: false }];
  assert.strictEqual(Recents.filter(list, 'all', now).length, 2);
  assert.deepStrictEqual(Recents.filter(list, 'pinned', now).map((e) => e.path), ['/a.stl']);
  assert.deepStrictEqual(Recents.filter(list, 'week', now).map((e) => e.path), ['/a.stl']);
  assert.strictEqual(Recents.whenText(now, now), 'Today');
  assert.strictEqual(Recents.whenText(now - DAY, now), 'Yesterday');
  assert.strictEqual(Recents.whenText(now - 3 * DAY, now), '3 days ago');
  assert.strictEqual(Recents.whenText(0, now), 'Earlier');
  assert.strictEqual(Recents.baseName('C:\\x\\c.gcode'), 'c.gcode');
  assert.strictEqual(Recents.folderOf('/x/y/a.stl'), '/x/y');
});
