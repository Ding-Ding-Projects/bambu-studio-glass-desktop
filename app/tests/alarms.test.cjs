// SPDX-License-Identifier: AGPL-3.0-only
// Alarm messages: the Hub's alarm file is read for display only, and the simulation never sends.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeHub, cleanAlarms } = require('../hub.cjs');
const Out = require('../ui/lib/statusout-core.js');

test('the alarm file keeps names, kinds and addresses, and only whether a secret is set', () => {
  const a = cleanAlarms({ destinations: [
    { name: 'Home Assistant', kind: 'ha', address: 'https://ha.example.invalid/api/webhook/x', secret: 'hunter2' },
    { name: 'Pager', kind: 'webhook', address: 'https://pager.example.invalid/in', secretPresent: true },
    { name: 'Odd', kind: 'email', address: 'someone' },
  ] });
  assert.strictEqual(a.destinations.length, 2);
  assert.strictEqual(a.destinations[0].secret, false, 'a secret value is never taken as present or kept');
  assert.strictEqual(a.destinations[1].secret, true);
  assert.ok(!JSON.stringify(a).includes('hunter2'));
});

test('the last dispatch keeps only known results and conditions', () => {
  const a = cleanAlarms({ destinations: [], last: { condition: 'unavailable', verified: true, at: '2026-12-14T20:00:00Z',
    results: [{ name: 'Home Assistant', result: 'delivered', attempts: 1 }, { name: 'Pager', result: 'failed', attempts: 99, note: 'timed out' }, { name: 'X', result: 'exploded' }] } });
  assert.deepStrictEqual(a.last.results.map((r) => r.result), ['delivered', 'failed']);
  assert.strictEqual(a.last.results[1].attempts, 10);
  assert.strictEqual(cleanAlarms({ last: { condition: 'made_up' } }).last, null);
});

test('the hub reads alarms.json from its folder, and nothing when it is missing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-alarms-'));
  const hub = makeHub({ folder: dir });
  assert.strictEqual(hub.alarms(), null);
  fs.writeFileSync(path.join(dir, 'alarms.json'), JSON.stringify({ destinations: [{ name: 'Bridge', kind: 'discord', address: 'hub-bridge' }] }));
  assert.strictEqual(hub.alarms().destinations[0].kind, 'discord');
});

test('a suspected condition holds every destination, and a refused one never stops the next', () => {
  const at = '2026-12-14T20:00:00Z';
  const held = Out.simulate({ dests: Out.SAMPLE, verified: false, condition: 'reset', at, key: 'k-1' });
  assert.ok(held.rows.every((r) => r.result === 'held' || r.result === 'refused'));
  const run = Out.simulate({ dests: Out.SAMPLE, verified: true, condition: 'reset', at, key: 'k-1' });
  assert.deepStrictEqual(run.rows.map((r) => r.dest.kind), ['ha', 'discord', 'webhook', 'webhook']);
  assert.strictEqual(run.rows[3].result, 'refused');
  assert.strictEqual(run.rows[0].result, 'ready');
  assert.match(run.summary, /Nothing was sent/);
});

test('the page is wired in and sends nothing', () => {
  const ui = (f) => fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8');
  assert.match(ui('shell.js'), /'hub', 'alarms'[,\]]/);
  assert.match(ui('workspacetabs.js'), /'hub', 'alarms'[,\]]/);
  assert.match(ui('index.html'), /id="ws-alarms"/);
  assert.match(ui('index.html'), /<script src="alarms.js"><\/script>/);
  const page = ui('alarms.js');
  assert.ok(!/fetch\(|XMLHttpRequest|WebSocket|sendBeacon/.test(page), 'the page opens no connection');
});
