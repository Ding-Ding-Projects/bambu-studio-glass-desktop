// The notices kept on this computer: saved list, cap, counts, filter, day groups and the page wiring.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const N = require('../ui/lib/notices.js');
const ui = path.join(__dirname, '..', 'ui');

test('a new notice goes first, error counts as a problem, and the list stops at the cap', () => {
  let list = [];
  list = N.add(list, { text: 'Saved', tone: 'ok', at: 1000 }).list;
  list = N.add(list, { text: 'Stopped', tone: 'error', at: 2000, action: 'Open Device' }).list;
  assert.equal(list[0].text, 'Stopped');
  assert.equal(list[0].tone, 'danger');
  assert.equal(list[0].action, 'Open Device');
  assert.equal(list[0].read, false);
  for (let k = 0; k < N.MAX + 5; k++) list = N.add(list, { text: `n${k}`, tone: 'ok', at: 3000 + k }).list;
  assert.equal(list.length, N.MAX);
  assert.equal(list[0].text, `n${N.MAX + 4}`);
});

test('a saved list is read back, keeping only well-formed notices', () => {
  const raw = JSON.stringify([{ id: 'a', text: 'One', tone: 'warn', at: 5, read: true }, { text: 7, at: 1 }, null, { text: 'Two', tone: 'odd', at: 3 }]);
  const list = N.parse(raw);
  assert.equal(list.length, 2);
  assert.deepEqual(list.map((n) => [n.text, n.tone, n.read]), [['One', 'warn', true], ['Two', 'ok', false]]);
  assert.deepEqual(N.parse('not json'), []);
  assert.deepEqual(N.parse('{"a":1}'), []);
});

test('counts, the Problems filter and a search work together', () => {
  const now = Date.parse('2026-12-15T23:00:00Z');
  const list = [
    { id: '1', text: 'The H2C stopped answering', tone: 'danger', at: now - 60000, read: false },
    { id: '2', text: 'Saved HydroNest body.stl', tone: 'ok', at: now - 120000, read: true },
    { id: '3', text: 'The slice stopped', tone: 'danger', at: now - 86400000, read: true },
  ];
  const c = N.counts(list, now);
  assert.deepEqual([c.all, c.unread, c.danger, c.unreadDanger, c.today], [3, 1, 2, 1, 2]);
  assert.equal(N.filter(list, 'danger').length, 2);
  assert.equal(N.filter(list, 'danger', (t) => /H2C/.test(t)).length, 1);
  assert.equal(N.filter(list, 'all').length, 3);
});

test('notices group under Today, Yesterday and the date, in Eastern time', () => {
  const now = Date.parse('2026-12-15T23:00:00Z'); // 18:00 Eastern
  const list = [
    { text: 'a', at: Date.parse('2026-12-15T22:00:00Z') },
    { text: 'b', at: Date.parse('2026-12-15T04:00:00Z') }, // 23:00 Eastern on the 14th
    { text: 'c', at: Date.parse('2026-12-12T15:00:00Z') },
  ];
  const g = N.groups(list, now);
  assert.deepEqual(g.map((d) => d.name.split(',')[0]), ['Today', 'Yesterday', 'Saturday']);
  assert.equal(N.time(Date.parse('2026-12-15T22:02:00Z')), '17:02 Eastern');
});

test('the Notices page is wired into the window, the tab list, the bell and the toasts', () => {
  const html = fs.readFileSync(path.join(ui, 'index.html'), 'utf8');
  assert.match(html, /id="ws-notices"/);
  assert.match(html, /lib\/notices\.js/);
  assert.match(html, /src="notices\.js"/);
  const shell = fs.readFileSync(path.join(ui, 'shell.js'), 'utf8');
  assert.match(shell, /'notices'\]/);
  assert.match(shell, /All notices, \$\{c\.all\} kept/);
  assert.match(fs.readFileSync(path.join(ui, 'workspacetabs.js'), 'utf8'), /'notices'\]/);
  assert.match(fs.readFileSync(path.join(ui, 'kit.js'), 'utf8'), /fn\(\{ text, tone, at: Date\.now\(\), action \}\)/);
  const page = fs.readFileSync(path.join(ui, 'notices.js'), 'utf8');
  assert.match(page, /localStorage\.setItem\(KEY/);
  assert.match(page, /Mark all read/);
  assert.match(page, /Clear all/);
});

test('every page in the tab menu sits at the same place as its id in the tab list', () => {
  const sh = fs.readFileSync(path.join(ui, 'shell.js'), 'utf8');
  const w = fs.readFileSync(path.join(ui, 'workspacetabs.js'), 'utf8');
  const start = sh.indexOf('const pages = [');
  const pages = [...sh.slice(start, sh.indexOf('];', start)).matchAll(/showWorkspace\('([a-z]+)'/g)].map((m) => m[1]);
  const extra = JSON.parse(w.match(/const extra = (\[[^\]]+\])/)[1].replace(/'/g, '"'));
  assert.deepEqual(pages, extra);
});

test('many notices go in one step and come back in order with Undo; exports cannot run formulas', () => {
  const t = Date.UTC(2026, 11, 15, 23, 0);
  let list = [];
  for (let i = 0; i < 5; i++) list = N.add(list, { text: `Notice ${i}`, tone: i === 2 ? 'danger' : 'ok', at: t + i * 60000, action: i === 4 ? 'Open Device' : '' }).list;
  const ids = [list[0].id, list[2].id, 'missing'];
  const r = N.removeMany(list, ids);
  assert.deepEqual(r.list.map((n) => n.text), ['Notice 3', 'Notice 1', 'Notice 0']);
  assert.deepEqual(r.removed.map((n) => n.text), ['Notice 4', 'Notice 2']);
  const back = N.restore(r.list, r.removed);
  assert.equal(back.restored, 2);
  assert.deepEqual(back.list.map((n) => n.text), list.map((n) => n.text));
  assert.equal(N.restore(back.list, r.removed).restored, 0, 'nothing twice');

  const csv = N.toCsv([{ ...list[0], text: '=HYPERLINK("x"), then more' }, list[2]]);
  const lines = csv.split('\r\n');
  assert.equal(lines[0], 'Time (Eastern),Kind,Read,Notice,Button');
  assert.equal(lines[1], `2026-12-15 18:04,Done,no,"'=HYPERLINK(""x""), then more",Open Device`);
  assert.equal(lines[2], '2026-12-15 18:02,Problem,no,Notice 2,');
  const json = JSON.parse(N.toJson([list[0]], t));
  assert.equal(json.kind, 'bambu-studio-glass notices');
  assert.equal(json.count, 1);
  assert.deepEqual(json.notices[0], { at: new Date(t + 4 * 60000).toISOString(), kind: 'Done', read: false, text: 'Notice 4', button: 'Open Device' });
  assert.equal(N.fileName('json', t), 'notices-2026-12-15-1800.json');
});
