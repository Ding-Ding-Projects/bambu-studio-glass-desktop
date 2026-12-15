// SPDX-License-Identifier: AGPL-3.0-only
// Print history: entries start and end on the printer's own reports, a file sent from the app
// keeps its plate, Ink and weight, and the page filters, sorts and counts the list.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createPrintHistory, cleanRecord } = require('../print-history.cjs');
const H = require('../ui/lib/printhistory.js');

function book() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-ph-'));
  let t = Date.UTC(2026, 11, 12, 15, 0, 0);
  const file = path.join(dir, 'print-history.json');
  const h = createPrintHistory(file, { now: () => t });
  return { h, file, tick: (ms) => { t += ms; }, now: () => t };
}

test('a sent file becomes a print when the printer reports it, and finishes', () => {
  const { h, file, tick } = book();
  h.observe('x1', 'X1 Carbon', { state: 'IDLE' });
  const e = h.noteSend({ printerId: 'x1', printer: 'X1 Carbon', file: '/tmp/Hinge.3mf', remote: 'Hinge.gcode.3mf', plate: 2,
    record: { inks: [{ name: 'PLA Basic', colour: '#00ae42ff' }, { colour: '#fff' }], grams: 38.5, seconds: 6000 } });
  assert.equal(e.result, 'sent');
  assert.deepEqual(e.inks, [{ name: 'PLA Basic', colour: '#00AE42' }]);
  tick(60000);
  assert.equal(h.observe('x1', 'X1 Carbon', { state: 'RUNNING', job: 'Hinge' }), true);
  let [one] = h.list();
  assert.equal(one.result, 'printing');
  assert.equal(one.plate, 2);
  tick(6000000);
  h.observe('x1', 'X1 Carbon', { state: 'FINISH' });
  [one] = h.list();
  assert.equal(one.result, 'finished');
  assert.equal(one.endedAt - one.startedAt, 6000000);
  // Kept on disk for the next start.
  const again = createPrintHistory(file);
  assert.equal(again.list()[0].result, 'finished');
  assert.equal(again.list().length, 1);
});

test('a stopped print is cancelled, a failed one failed, and a print seen live from elsewhere is kept', () => {
  const { h, tick } = book();
  h.observe('p1', 'P1S', { state: 'IDLE' });
  tick(1000);
  h.observe('p1', 'P1S', { state: 'RUNNING', job: 'From the phone' });
  assert.equal(h.list()[0].from, 'printer');
  tick(1000);
  h.observe('p1', 'P1S', { state: 'FAILED', error: 50348044 });
  assert.equal(h.list()[0].result, 'cancelled');
  tick(1000);
  h.observe('p1', 'P1S', { state: 'PREPARE', job: 'Clip' });
  tick(1000);
  h.observe('p1', 'P1S', { state: 'FAILED', error: 1234 });
  assert.equal(h.list()[0].result, 'failed');
  // A print already running when the app starts is not one it saw begin.
  h.observe('x1', 'X1', { state: 'RUNNING', job: 'Old' });
  assert.equal(h.list().length, 2);
  assert.equal(h.remove(h.list()[0].id), true);
  assert.equal(h.list().length, 1);
});

test('the record from the window is trimmed to what the history keeps', () => {
  const r = cleanRecord({ inks: [{ name: 'x'.repeat(80), colour: 'red' }], grams: -1, seconds: 'soon', extra: 1 });
  assert.equal(r.inks[0].name.length, 40);
  assert.equal(r.inks[0].colour, '');
  assert.equal(r.grams, null);
  assert.equal(r.estimate, null);
});

const NOW = Date.UTC(2026, 11, 12, 15, 0, 0);
const E = (id, printer, result, hoursAgo, hours, inks, grams) => ({ id, printer, result, file: `${id}.3mf`, plate: 1, inks: inks.map((name) => ({ name })),
  grams, startedAt: NOW - hoursAgo * 3600000, endedAt: result === 'printing' ? null : NOW - hoursAgo * 3600000 + hours * 3600000 });
const LIST = [
  E('a', 'X1', 'finished', 2, 1, ['PLA'], 30), E('b', 'X1', 'failed', 30, 0.5, ['PETG'], 10),
  E('c', 'P1S', 'cancelled', 60, 2, ['PLA', 'TPU'], 20), E('d', 'P1S', 'printing', 0.5, 0, ['PLA'], 5),
];

test('the page filters, sorts, pages and counts the list', () => {
  assert.deepEqual(H.filter(LIST, { printers: ['X1'] }, NOW).map((e) => e.id), ['a', 'b']);
  assert.deepEqual(H.filter(LIST, { inks: ['TPU'] }, NOW).map((e) => e.id), ['c']);
  assert.deepEqual(H.filter(LIST, { results: ['printing'] }, NOW).map((e) => e.id), ['d']);
  assert.equal(H.conditions({ printers: ['X1'], date: 'week' }), 2);
  assert.equal(H.filterSummary({}), 'None active');
  assert.deepEqual(H.sort(LIST, 'newest', NOW).map((e) => e.id), ['d', 'a', 'b', 'c']);
  assert.deepEqual(H.sort(LIST, 'longest', NOW).map((e) => e.id)[0], 'c');
  const s = H.stats(LIST, NOW);
  assert.equal(s.count, 4);
  assert.equal(s.ended, 3);
  assert.equal(s.rate, 33);
  assert.equal(s.grams, 30);
  assert.equal(H.page(new Array(23).fill(0), 9).page, 3);
  assert.equal(H.page(new Array(23).fill(0), 3).rows.length, 3);
  assert.deepEqual(H.options(LIST).inks, ['PETG', 'PLA', 'TPU']);
  assert.equal(H.fmtDuration(3000), '50 m');
  assert.equal(H.fmtDuration(6120), '1 h 42 m');
  assert.equal(H.resultOf('sent').short, 'Sent');
});

test('Print history is a workspace, sends note their record, and the words stay Ink', () => {
  const ui = path.join(__dirname, '..', 'ui');
  const html = fs.readFileSync(path.join(ui, 'index.html'), 'utf8');
  assert.match(html, /id="ws-prints"/);
  assert.ok(html.indexOf('lib/printhistory.js') < html.indexOf('printhistory.js"', html.indexOf('lib/printhistory.js') + 5));
  assert.match(fs.readFileSync(path.join(ui, 'shell.js'), 'utf8'), /'prints'[,\]]/);
  assert.match(fs.readFileSync(path.join(ui, 'sendprint.js'), 'utf8'), /record: \{ inks:/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'printer', 'ipc.cjs'), 'utf8'), /history\.noteSend\(/);
  for (const f of ['printhistory.js', 'lib/printhistory.js']) {
    const src = fs.readFileSync(path.join(ui, f), 'utf8');
    assert.doesNotMatch(src, /\bAMS\b|[Ff]ilament/, f);
  }
});

test('many prints are removed at once, kept on disk, and Undo puts them back in time order', () => {
  const { h, file, tick } = book();
  h.observe('x1', 'X1 Carbon', { state: 'IDLE' });
  const ids = [];
  for (const n of ['A', 'B', 'C']) {
    ids.push(h.noteSend({ printerId: 'x1', printer: 'X1 Carbon', file: `/tmp/${n}.3mf`, start: false }).id);
    tick(60000);
  }
  const gone = h.removeMany([ids[0], ids[2], 'nope']);
  assert.deepEqual(gone.map((e) => e.file), ['C.3mf', 'A.3mf']);
  assert.deepEqual(h.list().map((e) => e.file), ['B.3mf']);
  assert.deepEqual(createPrintHistory(file).list().map((e) => e.file), ['B.3mf']);
  assert.deepEqual(h.removeMany(['nope']), []);
  assert.equal(h.restore(gone), 2);
  assert.deepEqual(h.list().map((e) => e.file), ['C.3mf', 'B.3mf', 'A.3mf']);
  // Already back: nothing doubles, and a broken entry is dropped.
  assert.equal(h.restore([...gone, { id: 5 }, null]), 0);
  assert.equal(h.list().length, 3);
});

test('the list saves as CSV and JSON, and a formula-looking cell stays text', () => {
  const t0 = Date.UTC(2026, 11, 15, 20, 0, 0);
  const rows = [
    { id: 'a', file: '=SUM(A1).3mf', printer: 'H2C', inks: [{ name: 'PLA, "Basic"', colour: '#FFFFFF' }, { name: 'PETG HF', colour: '' }], grams: 32, result: 'finished', startedAt: t0, endedAt: t0 + 8040000, from: 'app', plate: 1 },
    { id: 'b', job: 'Lamp', printer: 'H2D', inks: [], grams: null, result: 'failed', startedAt: t0 - 3600000, endedAt: t0 - 1800000, from: 'printer' },
  ];
  const csv = H.toCsv(rows, t0);
  const lines = csv.trimEnd().split('\r\n');
  assert.equal(lines[0], H.COLS.join(','));
  assert.equal(lines.length, 3);
  assert.match(lines[1], /^"'=SUM\(A1\)\.3mf, plate 1",1,H2C,"PLA, ""Basic"" #FFFFFF; PETG HF",32,Finished,,2026-12-15T20:00:00\.000Z,2026-12-15T22:14:00\.000Z,8040,This app$/);
  assert.match(lines[2], /,Failed,.*,1800,The printer$/);
  const j = JSON.parse(H.toJson(rows, t0));
  assert.equal(j.count, 2);
  assert.equal(j.version, 1);
  assert.equal(j.exported, '2026-12-15T20:00:00.000Z');
  assert.deepEqual(j.prints[0].inks, [{ name: 'PLA, "Basic"', colour: '#FFFFFF' }, { name: 'PETG HF', colour: '' }]);
  assert.equal(j.prints[1].grams, null);
  assert.equal(j.prints[1].sent, null);
  assert.match(H.fileName('csv', t0), /^print-history-2026-12-1[56]-\d{4}\.csv$/);
  assert.match(H.fileName('json', t0), /\.json$/);
  assert.equal(H.toCsv([], t0), `${H.COLS.join(',')}\r\n`);
});
