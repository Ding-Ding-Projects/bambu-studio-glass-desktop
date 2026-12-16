// Sound and voice: display name, cues, quiet hours, the narrator queue and the clean-up reminder.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const V = require('../ui/lib/voice.js');
const Prefs = require('../ui/lib/prefs.js');

const ui = (f) => fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8');
const at = (h, m = 0) => new Date(2026, 11, 12, h, m);

test('the display name is one clean line and empty means the shipped name', () => {
  assert.deepStrictEqual(V.cleanName('  Swift   Studio '), { ok: true, value: 'Swift Studio' });
  assert.strictEqual(V.cleanName('a<b').ok, false);
  assert.strictEqual(V.cleanName('x'.repeat(41)).ok, false);
  assert.strictEqual(V.nameOf(''), 'Bambu Studio Glass');
  assert.strictEqual(V.nameOf('Swift Studio'), 'Swift Studio');
  assert.strictEqual(V.nameOf('bad{name}'), 'Bambu Studio Glass');
  assert.deepStrictEqual(Prefs.validate('displayName', ' Swift  Studio '), { ok: true, value: 'Swift Studio' });
  assert.strictEqual(Prefs.validate('displayName', 'x'.repeat(41)).ok, false);
  assert.strictEqual(Prefs.validate('displayName', 'a`b').ok, false);
  assert.strictEqual(Prefs.validate('displayName', 4).ok, false);
  assert.strictEqual(Prefs.defaults().displayName, '');
});

test('crash reports and the door monitor keep the shipped name', () => {
  const door = fs.readFileSync(path.join(__dirname, '..', 'door-monitor.cjs'), 'utf8');
  assert.match(door, /SOURCE = 'Bambu Studio Glass'/);
  assert.strictEqual(V.SHIPPED_NAME, 'Bambu Studio Glass');
});

test('quiet hours cross midnight and set how loud a cue plays', () => {
  assert.strictEqual(V.inQuiet(at(23), '22', '7'), true);
  assert.strictEqual(V.inQuiet(at(3), '22', '7'), true);
  assert.strictEqual(V.inQuiet(at(7), '22', '7'), false);
  assert.strictEqual(V.inQuiet(at(12), '9', '13'), true);
  assert.strictEqual(V.inQuiet(at(12), '5', '5'), false);
  const p = Prefs.defaults();
  assert.strictEqual(V.cueVolume(p, at(12)), 0.6);
  assert.strictEqual(V.cueVolume(p, at(23)), 0);
  assert.strictEqual(V.cueVolume({ ...p, quietSound: 'soft' }, at(23)), 0.3);
  assert.strictEqual(V.cueVolume({ ...p, sounds: false }, at(12)), 0);
  assert.strictEqual(V.cueVolume({ ...p, soundVolume: 0 }, at(12)), 0);
});

test('every cue has notes and a visible signal, and notices map to cues', () => {
  for (const c of V.CUES) {
    assert.ok(V.NOTES[c.sound], `${c.id} has notes`);
    assert.ok(c.signal.length > 10, `${c.id} has a signal`);
    assert.ok(V.cueLength(c.sound) > 0.1 && V.cueLength(c.sound) < 1);
  }
  assert.strictEqual(V.toneCue('danger'), 'problem');
  assert.strictEqual(V.toneCue('warn'), 'notice');
  assert.strictEqual(V.toneCue('ok'), 'saved');
});

test('the narrator queue keeps problems, drops repeats and holds four lines at most', () => {
  const last = new Map();
  let q = [];
  q = V.queueLine(q, { text: 'a', kind: 'notice' }, 1000, last);
  q = V.queueLine(q, { text: 'b', kind: 'notice' }, 1500, last);
  assert.deepStrictEqual(q.map((x) => x.text), ['b']);
  q = V.queueLine(q, { text: 'bad', kind: 'problem', urgent: true }, 1600, last);
  q = V.queueLine(q, { text: 'bad2', kind: 'problem', urgent: true }, 1700, last);
  q = V.queueLine(q, { text: 'c', kind: 'other' }, 9000, last);
  q = V.queueLine(q, { text: 'd', kind: 'more' }, 9100, last);
  assert.strictEqual(q.length, 4);
  assert.deepStrictEqual(q.map((x) => x.text), ['bad', 'bad2', 'c', 'd']);
});

test('the clean-up reminder waits three hours, skips quiet hours and can wait an hour', () => {
  const p = Prefs.defaults();
  assert.strictEqual(p.messReminder, true);
  const noon = at(12).getTime();
  const first = V.messDue(p, 0, noon);
  assert.strictEqual(first.due, false);
  assert.strictEqual(first.why, 'first');
  assert.strictEqual(V.messDue(p, noon - 2 * V.HOUR, noon).due, false);
  assert.strictEqual(V.messDue(p, noon - 3 * V.HOUR, noon).due, true);
  assert.strictEqual(V.messDue({ ...p, messEvery: '6' }, noon - 4 * V.HOUR, noon).due, false);
  const late = at(23).getTime();
  assert.strictEqual(V.messDue(p, late - 5 * V.HOUR, late).why, 'quiet');
  assert.strictEqual(V.messDue({ ...p, messReminder: false }, 1, noon).why, 'off');
  const later = V.remindLater(p, noon);
  assert.strictEqual(V.messDue(p, later, noon + 59 * 60000).due, false);
  assert.strictEqual(V.messDue(p, later, noon + 60 * 60000).due, true);
  assert.strictEqual(Prefs.validate('messEvery', '2').ok, false);
  assert.strictEqual(Prefs.validate('messLast', -1).ok, false);
});

test('Preferences shows Sound and voice and Reminders, and every action has a handler', () => {
  const ids = Prefs.CATEGORIES.map((c) => c.id);
  assert.ok(ids.includes('sound') && ids.includes('reminders'));
  // Comfort and focus keeps its handlers in comfort.js, which Preferences calls.
  const page = ui('preferences.js') + ui('comfort.js');
  for (const r of Prefs.allRows().filter((x) => x.type === 'action')) assert.match(page, new RegExp(`\\b${r.action}\\(`), `${r.action} has a handler`);
  assert.match(page, /row\.type === 'text'/);
  const html = ui('index.html');
  const order = (f) => html.indexOf(`src="${f}"`);
  assert.ok(order('lib/voice.js') > 0 && order('lib/voice.js') < order('voice.js'));
  assert.ok(order('voice.js') < order('preferences.js'));
  const v = ui('voice.js');
  for (const fn of ['cueCheck', 'sayTest', 'showMess']) assert.match(v, new RegExp(`function ${fn}\\(`));
  assert.match(v, /document\.title = name/);
  assert.match(v, /Kit\.onToast/);
  assert.match(ui('app.css'), /\.g-mess \{/);
});

test('today\'s reminders: each card shown is noted, then answered once, and only today and yesterday are kept', () => {
  const now = at(16, 10).getTime();
  let log = V.logShown([], at(10, 5).getTime());
  log = V.logAnswer(log, 'closed', at(10, 6).getTime());
  log = V.logShown(log, at(13, 8).getTime());
  log = V.logAnswer(log, 'done', at(13, 9).getTime());
  log = V.logShown(log, now, true);
  log = V.logAnswer(log, 'later', now + 60000);
  assert.deepStrictEqual(log.map((e) => e.a), ['closed', 'done', 'later']);
  assert.strictEqual(log[2].back, now + 60000 + V.HOUR);
  assert.strictEqual(log[2].test, true);
  // A second answer on the same card changes nothing.
  assert.deepStrictEqual(V.logAnswer(log, 'off', now + 120000), log);
  assert.ok(Prefs.HIDDEN.messLog.check(log));
  assert.strictEqual(Prefs.HIDDEN.messLog.check([{ t: 1, a: 'eaten' }]), false);
  const old = [{ t: at(9).getTime() - 3 * 24 * V.HOUR, a: 'done' }, ...log];
  assert.strictEqual(V.logShown(old, now + 3 * V.HOUR).length, 4);
  const today = V.messToday([{ t: now - 24 * V.HOUR, a: 'done' }, ...log], now + 3 * V.HOUR);
  assert.deepStrictEqual(today.map((e) => e.a), ['later', 'done', 'closed']);
  assert.deepStrictEqual(V.messSummary(today), { shown: 3, done: 1, later: 1, off: 0, closed: 1, open: 0 });
  let many = [];
  for (let i = 0; i < 60; i++) many = V.logShown(many, now - 60 * 60000 + i * 60000);
  assert.strictEqual(many.length, V.MESS_LOG_MAX);
});

test('the next reminder reads as a 24-hour time and a plain wait', () => {
  const now = at(18, 28).getTime();
  assert.strictEqual(V.clock(at(19, 10).getTime()), '19:10');
  assert.strictEqual(V.untilText(at(19, 10).getTime(), now), 'in 42 minutes');
  assert.strictEqual(V.untilText(at(20, 33).getTime(), now), 'in 2 hours 5 minutes');
  assert.strictEqual(V.untilText(at(19, 28).getTime(), now), 'in 1 hour');
  assert.strictEqual(V.untilText(now - 1, now), 'now');
  assert.match(ui('voice.js'), /closeMess\('closed'\)/);
  assert.match(ui('preferences.js'), /row\.live === 'messToday'/);
  assert.strictEqual(Prefs.rowFor('messToday').type, 'info');
});
