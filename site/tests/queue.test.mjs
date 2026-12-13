// The job queue on the Tools page: one job runs at a time, a queued job says what it waits for,
// and any job can be cancelled without stopping the next one.
// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const Q = require(join(here, '..', 'src', 'queue-core.js'));
const tick = () => new Promise((r) => setTimeout(r, 5));
// A job that runs until it is let go or cancelled.
function gated(log, name) {
  let open;
  const gate = new Promise((r) => { open = r; });
  const run = async (job) => {
    log.push(`start ${name}`);
    job.progress(0.5);
    await gate;
    if (job.cancelled()) { log.push(`stopped ${name}`); return 'stopped'; }
    log.push(`end ${name}`);
    return `${name} done`;
  };
  return { run, open: () => open() };
}

test('one job runs at a time, in the order added, and a queued job names what it waits for', async () => {
  const log = [];
  const q = Q.createQueue();
  const a = gated(log, 'a'); const b = gated(log, 'b'); const c = gated(log, 'c');
  const ja = q.add('Slice part A', a.run); const jb = q.add('Compare B', b.run); const jc = q.add('Export C', c.run);
  await tick();
  assert.deepEqual(log, ['start a']);
  assert.equal(q.running().label, 'Slice part A');
  assert.equal(q.running().progress, 0.5);
  assert.deepEqual(q.waitingFor(jb.id), { label: 'Slice part A', ahead: 0 });
  assert.deepEqual(q.waitingFor(jc.id), { label: 'Slice part A', ahead: 1 });
  assert.equal(Q.waitText(q.waitingFor(jc.id)), 'Waiting for Slice part A, then 1 more.');
  assert.equal(q.waitingFor(ja.id), null);
  a.open(); await tick();
  assert.deepEqual(log, ['start a', 'end a', 'start b']);
  b.open(); c.open();
  await q.idle();
  assert.deepEqual(log, ['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
  assert.deepEqual(q.list().map((j) => [j.state, j.note]), [['done', 'a done'], ['done', 'b done'], ['done', 'c done']]);
});

test('cancelling a waiting job means it never starts; cancelling the running one lets the next go', async () => {
  const log = [];
  const q = Q.createQueue();
  const a = gated(log, 'a'); const b = gated(log, 'b'); const c = gated(log, 'c');
  const ja = q.add('A', a.run); const jb = q.add('B', b.run); q.add('C', c.run);
  await tick();
  assert.equal(q.cancel(jb.id), true);
  assert.equal(q.cancel(jb.id), false);
  assert.equal(q.cancel(ja.id), true);
  a.open(); c.open();
  await q.idle();
  assert.deepEqual(log, ['start a', 'stopped a', 'start c', 'end c']);
  assert.deepEqual(q.list().map((j) => j.state), ['cancelled', 'cancelled', 'done']);
  assert.equal(q.list()[1].note, 'Cancelled before it started.');
});

test('a failing job never stops the next one, and changes are reported', async () => {
  const seen = [];
  const q = Q.createQueue({ onChange: (rows) => seen.push(rows.map((r) => r.state).join(',')) });
  q.add('Broken', async () => { throw new Error('The file could not be read.'); });
  q.add('Fine', async (job) => { job.progress(2); return 'ok'; });
  await q.idle();
  assert.deepEqual(q.list().map((j) => [j.state, j.note]), [['failed', 'The file could not be read.'], ['done', 'ok']]);
  assert.ok(seen.includes('failed,running'));
  assert.equal(seen.at(-1), 'failed,done');
  assert.throws(() => q.add('Nothing'));
  assert.equal(q.cancelAll(), 0);
});

test('old finished jobs are let go, waiting ones never', async () => {
  const q = Q.createQueue({ limit: 3 });
  for (let i = 0; i < 6; i++) q.add(`J${i}`, async () => i);
  await q.idle();
  assert.deepEqual(q.list().map((j) => j.label), ['J3', 'J4', 'J5']);
});

test('the Downloads checker queues files, and nothing in the queue reaches the network or keeps anything', () => {
  const core = readFileSync(join(here, '..', 'src', 'queue-core.js'), 'utf8');
  for (const bad of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon(', 'localStorage', 'sessionStorage', 'indexedDB']) assert.equal(core.includes(bad), false, bad);
  const tools = readFileSync(join(here, '..', 'src', 'tools.js'), 'utf8');
  assert.match(tools, /QS\.createQueue\(/);
  const p = join(here, '..', 'dist', 'tools.html');
  if (!existsSync(p)) return;
  const html = readFileSync(p, 'utf8');
  assert.match(html, /data-dp="file"[^>]*multiple/);
  assert.match(html, /data-dp="queue"/);
  assert.match(html, /queue-core\.js/);
});
