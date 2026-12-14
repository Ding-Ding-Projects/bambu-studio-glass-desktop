// Problems: the catalogue, the list that tracks them, and how the window reports them.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const Problems = require('../ui/lib/problems.js');

const ui = (f) => fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8');
const SAMPLE = {
  hasBackup: true, error: 'engine exited with code 3', count: 4, name: 'bracket.stl', x: 300.25, y: 120, bed: 256,
  host: '192.168.1.20', job: 'bracket', percent: 41.6, fault: 50364419, file: 'plate.gcode', fileKind: 'gcode',
};

test('every kind answers what happened, what was kept and how to recover', () => {
  const codes = new Set();
  for (const kind of Object.keys(Problems.KINDS)) {
    for (const detail of [SAMPLE, {}]) {
      const p = Problems.make(kind, detail);
      for (const field of ['title', 'summary', 'happened', 'kept', 'recover', 'where', 'code']) {
        assert.ok(typeof p[field] === 'string' && p[field].length > 3, `${kind}.${field}`);
        assert.ok(!/undefined|NaN|null|\[object/.test(p[field]), `${kind}.${field} reads cleanly: ${p[field]}`);
        assert.ok(!/[–—]/.test(p[field]), `${kind}.${field} has no long dash`);
      }
      for (const field of ['happened', 'kept', 'recover']) assert.ok(/[.!?]$/.test(p[field]) && !/\.\.$/.test(p[field]), `${kind}.${field} ends with one full stop: ${p[field]}`);
      assert.ok(Problems.SEVERITIES.some((s) => s.id === p.severity), `${kind} has a known severity`);
      assert.match(p.code, /^BSG-[A-Z]{3,4}-\d{2}$/);
      for (const a of p.actions) assert.ok(a.id && a.label, `${kind} actions are complete`);
    }
    codes.add(Problems.KINDS[kind].code);
  }
  assert.strictEqual(codes.size, Object.keys(Problems.KINDS).length, 'every kind has its own code');
  assert.throws(() => Problems.make('nope'), /Unknown problem kind/);
});

test('the interface wording rules hold in problem text', () => {
  const text = Object.keys(Problems.KINDS).map((k) => Problems.searchText(Problems.make(k, SAMPLE))).join(' ');
  assert.ok(!/\bAMS\b|filament|Electron|plugin\b/i.test(text));
});

test('damaged settings: the backup decides which ways back are offered', () => {
  const withBackup = Problems.make('settings-damaged', { hasBackup: true });
  assert.deepStrictEqual(withBackup.actions.map((a) => a.id), ['restore-settings', 'reset-settings']);
  assert.match(withBackup.kept, /backup of the last good settings is on disk/);
  const without = Problems.make('settings-damaged', { hasBackup: false });
  assert.deepStrictEqual(without.actions.map((a) => a.id), ['reset-settings']);
  assert.match(without.kept, /no backup to restore/);
  assert.ok(without.actions[0].danger && withBackup.alarm && withBackup.severity === 'blocking');
  assert.match(without.kept, /set aside, not deleted/);
});

test('fault codes read the way the printer shows them', () => {
  assert.strictEqual(Problems.faultCode(50364419), '0300-8003');
  assert.strictEqual(Problems.faultCode(0), '');
  assert.strictEqual(Problems.faultCode(undefined), '');
  assert.match(Problems.make('printer-fault', { name: 'X1', fault: 50364419 }).happened, /fault code 0300-8003/);
  assert.doesNotMatch(Problems.make('printer-fault', { name: 'X1' }).happened, /fault code/);
});

test('the list: same problem twice counts up, keys tell printers apart, most serious first', () => {
  let t = 1000;
  const list = Problems.createList({ now: () => t });
  list.report('open-contours', { count: 2 });
  t = 2000; list.report('printer-connect', { key: 'a', name: 'A', error: 'timeout' });
  t = 3000; list.report('printer-connect', { key: 'b', name: 'B', error: 'refused' });
  t = 4000; const again = list.report('printer-connect', { key: 'a', name: 'A', error: 'timeout again' });
  t = 5000; list.report('settings-damaged', { hasBackup: false });
  assert.strictEqual(again.times, 2);
  assert.strictEqual(again.firstAt, 2000);
  assert.strictEqual(again.at, 4000);
  assert.deepStrictEqual(list.counts(), { all: 4, blocking: 1, needs: 2, info: 1 });
  assert.deepStrictEqual(list.list().map((p) => p.id), ['settings-damaged', 'printer-connect:a', 'printer-connect:b', 'open-contours']);
  assert.deepStrictEqual(list.shown('needs').map((p) => p.id), ['printer-connect:a', 'printer-connect:b']);
  assert.deepStrictEqual(list.shown('all', (text) => /refused/.test(text)).map((p) => p.id), ['printer-connect:b']);
  assert.strictEqual(list.resolve('printer-connect:b', 'Cleared'), true);
  assert.strictEqual(list.resolve('printer-connect:b'), false, 'a problem resolves once');
  assert.strictEqual(list.resolveKind('printer-connect'), 1);
  assert.deepStrictEqual(list.counts(), { all: 2, blocking: 1, needs: 0, info: 1 });
  assert.strictEqual(list.get('open-contours').title, 'The model has holes in its surface');
});

test('the event log: newest first, says what was reported and how it ended, and stays capped', () => {
  let t = 0;
  const list = Problems.createList({ logLimit: 5, now: () => ++t });
  let changes = 0;
  list.onChange(() => { changes += 1; });
  list.report('slice-failed', { error: 'bad model' });
  list.resolve('slice-failed', 'Cleared');
  list.note('Saved plate.gcode.', 'ok');
  const log = list.log();
  assert.deepStrictEqual(log.map((n) => n.text), ['Saved plate.gcode.', 'Cleared: Slicing did not finish. Code BSG-SLC-01.', 'Reported: Slicing did not finish. Code BSG-SLC-01.']);
  assert.strictEqual(log[2].tone, 'warn');
  assert.strictEqual(changes, 3);
  for (let i = 0; i < 20; i++) list.note(`line ${i}`);
  assert.strictEqual(list.log().length, 5);
  assert.strictEqual(list.log()[0].text, 'line 19');
});

test('the window: problems load before the screens that report them, and errors go through the list', () => {
  const html = ui('index.html');
  const order = (f) => html.indexOf(`src="${f}"`);
  assert.ok(order('lib/problems.js') > 0 && order('lib/problems.js') < order('kit.js'));
  assert.ok(order('problems.js') > order('shell.js') && order('problems.js') < order('app.js'));
  assert.ok(order('sendprint.js') > order('problems.js'), 'Send print reports through the list');
  assert.ok(html.includes('id="ws-problems"') && html.includes('id="btn-problems"'));
  const used = new Set();
  for (const f of ['app.js', 'plate.js', 'device.js', 'sendprint.js', 'cloud.js', 'problems.js']) {
    for (const m of ui(f).matchAll(/\breport\('([a-z0-9-]+)'/g)) used.add(m[1]);
  }
  assert.deepStrictEqual([...used].sort(), Object.keys(Problems.KINDS).sort(), 'every kind in the catalogue is reported by real code, and nothing else is');
});

test('the window: every action in the catalogue can be run, and the reset takes two keys', () => {
  const screen = ui('problems.js');
  const ids = new Set();
  for (const kind of Object.keys(Problems.KINDS)) for (const d of [SAMPLE, {}]) for (const a of Problems.make(kind, d).actions) ids.add(a.id);
  for (const id of ids) assert.ok(screen.includes(`'${id}':`), `${id} has a runner`);
  const reset = screen.slice(screen.indexOf("'reset-settings':"), screen.indexOf('async function act('));
  assert.ok(reset.indexOf('confirmTwoKey') > 0 && reset.indexOf('confirmTwoKey') < reset.indexOf('api.prefs.reset'), 'two keys come before the reset');
  assert.doesNotMatch(reset, /word:/, 'two keys never ask for a typed word');
  assert.match(reset, /if \(!yes\) return false;/);
});

test('rectangular plate reports use both dimensions and distinguish restricted areas from edge crossings', () => {
  const detail = { ...SAMPLE, bed: 330, depth: 320 };
  for (const kind of ['off-plate', 'model-too-big']) assert.match(Problems.make(kind, detail).summary, /330 x 320 mm/);
  const limited = Problems.make('off-plate', { ...detail, limited: true });
  assert.match(limited.happened, /height limit.*excluded zone.*nozzle/);
  assert.doesNotMatch(limited.title, /edge/);
});

test('a printer connection error code is said in plain words, and the code stays in what happened', () => {
  const p = Problems.make('printer-connect', { name: 'Garage A1', host: '127.0.0.2', error: 'connect ECONNREFUSED 127.0.0.2:8883' });
  assert.strictEqual(p.summary, 'The printer refused the connection.');
  assert.match(p.happened, /ECONNREFUSED/);
  assert.strictEqual(Problems.make('printer-connect', { error: 'connect ETIMEDOUT 10.0.0.9:8883' }).summary, 'The printer did not answer in time.');
  assert.strictEqual(Problems.make('printer-connect', { error: 'Connection refused: Not authorized' }).summary, 'The printer did not accept the access code.');
  assert.strictEqual(Problems.make('printer-connect', { error: 'Not authorized' }).summary, 'The printer did not accept the access code.');
  assert.strictEqual(Problems.make('printer-connect', { error: 'The printer is busy' }).summary, 'The printer is busy.');
});
