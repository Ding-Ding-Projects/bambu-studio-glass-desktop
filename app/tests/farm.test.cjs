'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
// Multi-device: the rules behind the farm page and its wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const F = require('../ui/lib/farm.js');

const list = [
  { id: 'a', name: 'Workshop', host: '10.0.0.2', serial: '00M09A350100123', status: { state: 'RUNNING', percent: 42, remainingMin: 73, job: 'Twisted vase', nozzle: 219.6, bed: 54.8 } },
  { id: 'b', name: 'Garage', host: '10.0.0.3', serial: '03900A1GARAGE01', status: { state: 'OFFLINE' } },
  { id: 'c', name: 'Bench', host: '10.0.0.4', serial: '01P00B2BENCH001', status: { state: 'PAUSE', percent: 10, remainingMin: 130, job: 'Clip' } },
  { id: 'd', name: 'Shelf', host: '10.0.0.5', serial: '030ABCDEFGH1234', status: { state: 'IDLE', nozzle: 25, bed: 24 } },
  { id: 'e', name: 'Corner', host: '10.0.0.6', serial: 'ZZZ00000000', status: { state: 'FAILED', percent: 55, job: 'Gear' } },
];
const rows = F.rows(list, ['a', 'c', 'd', 'e']);

test('models come from the serial number', () => {
  assert.equal(F.modelOf('00M09A350100123'), 'X1 Carbon');
  assert.equal(F.modelOf('01p00b2bench001'), 'P1S');
  assert.equal(F.modelOf('030ABC'), 'A1 mini');
  assert.equal(F.modelOf('039ABC'), 'A1');
  assert.equal(F.modelOf('ZZZ'), 'Other model');
});

test('each printer gets a state, a job line and what it can do', () => {
  const [a, b, c, d, e] = rows;
  assert.equal(a.state, 'Printing'); assert.equal(a.pct, 42); assert.equal(a.leftText, '1 h 13 min left'); assert.equal(a.temps, 'Nozzle 220 °C, bed 55 °C');
  assert.ok(a.canPause && !a.canSend);
  assert.equal(b.state, 'Not connected'); assert.equal(b.job, 'Not reachable'); assert.equal(b.temps, ''); assert.ok(b.canSend && !b.connected);
  assert.equal(c.state, 'Paused'); assert.ok(c.canResume && !c.canPause);
  assert.equal(d.state, 'Idle'); assert.equal(d.job, 'Plate clear'); assert.equal(d.pct, null);
  assert.equal(e.state, 'Needs attention'); assert.equal(e.tone, 'danger');
  assert.equal(F.rows([list[0]], [])[0].state, 'Not connected');
});

test('the summary counts the states', () => {
  assert.equal(F.summary(rows), '5 printers: 1 printing, 1 paused, 1 needs attention, 1 ready, 1 not connected.');
  assert.equal(F.summary([]), 'No printers yet. Add them on Device.');
  assert.equal(F.summary([rows[3]]), '1 printer: 0 printing, 1 ready.');
});

test('filters by state, model and search', () => {
  assert.deepEqual(F.filter(rows, { state: 'Paused' }).map((r) => r.id), ['c']);
  assert.deepEqual(F.filter(rows, { model: 'A1' }).map((r) => r.id), ['b']);
  assert.deepEqual(F.filter(rows, { test: (s) => /vase/i.test(s) }).map((r) => r.id), ['a']);
  assert.deepEqual(F.modelsIn(rows), ['All models', 'A1', 'A1 mini', 'Other model', 'P1S', 'X1 Carbon']);
});

test('bulk actions only touch printers they apply to', () => {
  const b = F.bulk(rows);
  assert.deepEqual(b.pause.map((r) => r.id), ['a']);
  assert.deepEqual(b.resume.map((r) => r.id), ['c']);
  assert.deepEqual(b.send.map((r) => r.id), ['b', 'd', 'e']);
  assert.deepEqual(b.busy.map((r) => r.id), ['a', 'c']);
});

test('the Multi-device page is a workspace on the rail and its buttons have icons', () => {
  const html = fs.readFileSync(path.join(__dirname, '../ui/index.html'), 'utf8');
  const shell = fs.readFileSync(path.join(__dirname, '../ui/shell.js'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '../ui/farm.js'), 'utf8');
  assert.match(html, /id="tab-farm"[^>]*aria-controls="ws-farm"[\s\S]*?<span>Multi-device<\/span>/);
  assert.match(shell, /const RAIL = \['home', 'prepare', 'preview', 'device', 'farm', 'project', 'calib'\]/);
  assert.ok(html.indexOf('src="lib/farm.js"') < html.indexOf('src="farm.js"'));
  const ws = html.slice(html.indexOf('id="ws-farm"'), html.indexOf('id="ws-project"'));
  for (const b of ws.match(/<button[\s\S]*?<\/button>/g)) assert.match(b, /data-icon=/, b);
  assert.match(ws, /id="farm-send"[^>]*data-g="cta"/);
  assert.match(js, /ui\.problems\.report\('send-failed'/);
  assert.match(js, /Kit\.confirm\(\{ title: `Pause/);
});

test('Preview the moments plays on a tile only and sends nothing to a printer', () => {
  const html = fs.readFileSync(path.join(__dirname, '../ui/index.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '../ui/farm.js'), 'utf8');
  const card = html.slice(html.indexOf('id="farm-moments"'), html.indexOf('</aside>', html.indexOf('id="farm-moments"')));
  for (const id of ['farm-m-finish', 'farm-m-jam', 'farm-m-reset']) assert.match(card, new RegExp(`id="${id}"`));
  assert.doesNotMatch(card, /data-g="cta"/, 'the jam button is a danger action and never shines');
  const preview = js.slice(js.indexOf('// ---------- Preview the moments'), js.indexOf("document.addEventListener('bsg:printers'"));
  assert.doesNotMatch(preview, /printers\.command|bsg\.printers|device\.connect/);
  assert.match(js, /preview\.kind === 'finish'\s*\? \{ \.\.\.r, state: 'Finished'/);
});
