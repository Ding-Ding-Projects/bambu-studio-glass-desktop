// Comfort and focus: the words file reader, playful levels, the schedule rules, School mode and
// what is in force now, plus the window wiring.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../ui/lib/comfort.js');
const Prefs = require('../ui/lib/prefs.js');
const W = require('../ui/lib/wording.js');

const ui = (f) => fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8');
const file = (entries) => JSON.stringify({ schemaVersion: 1, entries });

test('a words file is checked in full and refused with a reason', () => {
  assert.deepStrictEqual(C.checkWords(file({ Ink: 'Paint', plate: 'tray' })), { Ink: 'Paint', plate: 'tray' });
  assert.deepStrictEqual(C.checkWords('﻿' + file({ a: 'b' })), { a: 'b' });
  const refused = (text, why) => assert.throws(() => C.checkWords(text), (e) => why.test(e.message), String(text).slice(0, 60));
  refused('{"schemaVersion": 1, "entries": {"a": "b",\n "a": "c"}}', /line 2 repeats a word/);
  refused('{"schemaVersion": 2, "entries": {"a": "b"}}', /schemaVersion is not 1/);
  refused('{"schemaVersion": 1, "entries": {"a": "b"}, "x": 1}', /fields other than/);
  refused(file({}), /lists no words/);
  refused(file({ ['k'.repeat(161)]: 'v' }), /161 characters long; the limit is 160/);
  refused(file({ a: 'v'.repeat(1001) }), /longer than 1000/);
  refused('{"schemaVersion": 1, "entries": {"__proto__": "x"}}', /cannot be used/);
  refused('{"schemaVersion": 1, "entries": {"a": 1}}', /is not text/);
  refused('[1,2]', /not a JSON object/);
  refused('{"schemaVersion": 1, "entries": {"a": "b"}', /not valid JSON/);
  refused('x'.repeat(262145), /larger than 256 KiB/);
  let deep = '1'; for (let i = 0; i < 9; i++) deep = `[${deep}]`;
  refused(`{"schemaVersion": 1, "entries": ${deep}}`, /nests deeper than 8/);
});

test('your words replace whole words and keep the case they were found in', () => {
  const w = C.makeWords({ Ink: 'Paint', plate: 'tray', 'Ink Dispenser': 'Paint feeder' });
  assert.strictEqual(C.useWords(w, 'Choose the Ink for Plate 1'), 'Choose the Paint for Tray 1');
  assert.strictEqual(C.useWords(w, 'THE INK'), 'THE PAINT');
  assert.strictEqual(C.useWords(w, 'Open the Ink Dispenser'), 'Open the Paint feeder', 'the longest word wins');
  assert.strictEqual(C.useWords(w, 'Inkwell and plates'), 'Inkwell and plates', 'parts of words stay');
  assert.strictEqual(C.useWords(null, 'Ink'), 'Ink');
  assert.strictEqual(C.makeWords({}), null);
});

test('playful levels change the voice and never the facts', () => {
  for (const [core, v] of Object.entries(C.VOICE)) {
    assert.strictEqual(v.en.length, 5, core); assert.strictEqual(v.yue.length, 5, core);
    assert.strictEqual(v.en[0], core, 'level 1 is the text in the code');
    for (const t of [...v.en, ...v.yue]) assert.ok(!/[\u2014\u2013]/.test(t), `no dashes: ${t}`);
    const digits = (s) => (s.match(/\d+/g) || []).join();
    for (const t of v.en) assert.strictEqual(digits(t), digits(core), `numbers stay: ${t}`);
  }
  assert.strictEqual(C.voiced('Camera picture saved.', 1), 'Camera picture saved.');
  assert.strictEqual(C.voiced(' Camera picture saved. ', 5), ' Camera picture saved, what a shot! ');
  assert.strictEqual(C.voiced('Camera picture saved.', 9), C.voiced('Camera picture saved.', 5), 'levels are clamped');
  assert.strictEqual(C.voiced('Camera picture saved.', 3, 'yue'), '相機相片存咗喇！');
  assert.strictEqual(C.voiced('Something not listed', 5), null);
  assert.notStrictEqual(C.faceFor('danger', 1), C.faceFor('ok', 1));
});

test('schedule rules: windows past midnight, days, dates and switched-off rules', () => {
  const night = { id: 'r-1', setting: 'theme', value: 'dark', days: 'every', from: '21:00', to: '07:00', label: 'Night' };
  assert.ok(C.validRule(night));
  const at = (d, h, m = 0) => new Date(2026, 11, d, h, m);
  assert.strictEqual(C.ruleOn(night, at(12, 22)), true);
  assert.strictEqual(C.ruleOn(night, at(13, 6, 59)), true);
  assert.strictEqual(C.ruleOn(night, at(13, 7)), false, 'the end time is not included');
  assert.strictEqual(C.ruleOn(night, at(12, 12)), false);
  const weekdays = { ...night, days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00' };
  assert.strictEqual(C.ruleOn(weekdays, at(14, 10)), true, 'Monday');
  assert.strictEqual(C.ruleOn(weekdays, at(13, 10)), false, 'Sunday');
  assert.strictEqual(C.ruleOn({ ...night, enabled: false }, at(12, 22)), false);
  assert.strictEqual(C.ruleOn({ ...night, from: '00:00', to: '00:00', start: '2026-12-20' }, at(12, 22)), false);
  for (const bad of [{ ...night, from: '25:00' }, { ...night, setting: 'scale' }, { ...night, value: 'pink' }, { ...night, days: [] }, { ...night, days: [7] }, { ...night, label: 'x'.repeat(61) }, { ...night, id: 'Bad id' }]) {
    assert.strictEqual(C.validRule(bad), false, JSON.stringify(bad));
  }
  assert.strictEqual(C.describeRule(night), 'Theme: Dark, Every day, 21:00 to 07:00');
  assert.strictEqual(C.daysText([1, 2, 3, 4, 5]), 'Weekdays');
});

test('what a rule may set matches the Preferences rows', () => {
  for (const [key, s] of Object.entries(C.SCHEDULE)) {
    const row = Prefs.rowFor(key);
    assert.ok(row, key);
    for (const [v] of s.values) assert.ok(row.options.some((o) => o.value === v), `${key} ${v}`);
  }
});

test('what is in force: rules, then Low stimulation, then School mode; saved values never change', () => {
  const p = Prefs.defaults();
  const rules = [
    { id: 'r-1', setting: 'theme', value: 'dark', days: 'every', from: '00:00', to: '00:00', label: 'All day dark' },
    { id: 'r-2', setting: 'motion', value: 'full', days: 'every', from: '00:00', to: '00:00', label: '' },
    { id: 'r-3', setting: 'language', value: 'yue', days: 'every', from: '00:00', to: '00:00', label: 'Cantonese' },
  ];
  const saved = { ...p, rules, focusLow: true, school: { on: true, lock: null }, wordsEntries: { a: 'b' }, displayName: 'Mine' };
  const copy = JSON.stringify(saved);
  const e = C.effective(saved);
  assert.strictEqual(JSON.stringify(saved), copy, 'the saved settings are not touched');
  assert.strictEqual(e.values.theme, 'dark');
  assert.strictEqual(e.values.motion, 'reduced', 'Low stimulation wins over a rule');
  assert.strictEqual(e.values.sounds, false);
  assert.strictEqual(e.values.language, 'en', 'School mode wins over a rule');
  assert.strictEqual(e.values.wordsEntries, null);
  assert.strictEqual(e.values.displayName, '');
  assert.strictEqual(e.because.language, 'School mode');
  assert.deepStrictEqual(e.active, ['r-1', 'r-2', 'r-3']);
  assert.ok(e.hiddenRows.includes('language') && e.hiddenRows.includes('wordsFile'));
  assert.strictEqual(C.effective({ ...saved, schoolName: 'Class time' }).because.language, 'Class time');
  assert.deepStrictEqual(C.effective(p).hiddenRows, []);
  assert.notStrictEqual(C.lookKey(C.effective(p)), C.lookKey(e));
});

test('School mode records and locks are checked before they are saved', () => {
  const lock = { kind: 'pin', salt: 'AAAAAAAAAAAAAAAAAAAAAA==', hash: 'B'.repeat(43) + '=' };
  assert.ok(C.schoolOk({ on: true, lock }));
  assert.ok(C.schoolOk({ on: false, lock: null }));
  assert.ok(!C.schoolOk({ on: 'yes', lock: null }));
  assert.ok(!C.schoolOk({ on: true, lock: { ...lock, kind: 'face' } }));
  assert.ok(!C.schoolOk({ on: true, lock: { ...lock, plain: '1234' } }), 'no field can carry the secret');
  assert.strictEqual(C.lockProblem('pin', '123'), 'A PIN is 4 to 12 digits.');
  assert.strictEqual(C.lockProblem('pin', '1234'), '');
  assert.strictEqual(C.lockProblem('password', 'short'), 'A password is at least 6 characters.');
  assert.strictEqual(Prefs.validate('school', { on: true, lock }).ok, true);
  assert.strictEqual(Prefs.validate('wordsEntries', { a: 'b' }).ok, true);
  assert.strictEqual(Prefs.validate('wordsEntries', { a: 3 }).ok, false);
  assert.strictEqual(Prefs.validate('rules', [{ id: 'x' }]).ok, false);
  const d = Prefs.defaults();
  d.school.on = true;
  assert.strictEqual(Prefs.defaults().school.on, false, 'each defaults() is a fresh copy');
});

test('wording draws your words and playful text without changing what it looks up', () => {
  const words = W.load({ format: W.FORMAT, version: 1, strings: { 'Camera picture saved.': '相機相片已儲存。' } }).words;
  const out = W.show(words, 'Camera picture saved.', 'both', 'under', { display: 'Camera picture saved!' });
  assert.strictEqual(out.text, 'Camera picture saved!\n相機相片已儲存。');
  assert.strictEqual(W.show(words, 'Camera picture saved.', 'yue', 'under', { yue: '相機相片存咗喇！' }).text, '相機相片存咗喇！');
  assert.strictEqual(W.show(words, 'Camera picture saved.', 'en', 'under', { display: 'Shot saved.' }).text, 'Shot saved.');
});

test('the window wiring: rows, scripts, actions and the five focus modes', () => {
  const html = ui('index.html');
  assert.ok(html.indexOf('lib/comfort.js') < html.indexOf('lib/prefs.js'), 'the lib loads before the settings list');
  assert.ok(html.indexOf('"wording.js"') < html.indexOf('"comfort.js"') && html.indexOf('"comfort.js"') < html.indexOf('"preferences.js"'));
  const cat = Prefs.CATEGORIES.find((c) => c.id === 'comfort');
  assert.ok(cat);
  for (const k of C.FOCUS) assert.strictEqual(Prefs.rowFor(k).default, false, `${k} is off at first`);
  const js = ui('comfort.js');
  const actions = /actions: \{([^}]*)\}/.exec(js)[1];
  for (const r of cat.rows.filter((x) => x.type === 'action')) assert.ok(new RegExp(`\\b${r.action}\\b`).test(actions), r.action);
  for (const k of C.SCHOOL_HIDES) assert.ok(Prefs.rowFor(k), `School mode hides a real row: ${k}`);
  assert.match(ui('shell.js'), /look: \(\) => now\.values/);
  assert.match(ui('wording.js'), /C\.useWords\(ownWords/);
  assert.match(ui('voice.js'), /cueVolume\(ui\.look\(\)/);
  assert.match(js, /confirmTwoKey\(\{ title: 'Clear your words file\?'/, 'clearing uses the two-key control');
  assert.doesNotMatch(js, /localStorage|console\.log/);
});
