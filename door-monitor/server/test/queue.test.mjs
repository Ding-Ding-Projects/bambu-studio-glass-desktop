import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parsePassive } from '../src/ftps.mjs';
import { MAX_RETRY_MS, PrintQueue, SETTLE_MS, nextAction, projectFileCommand, remoteName, retryDelay } from '../src/queue.mjs';

const free = (over = {}) => ({ connected: true, gcodeState: 'IDLE', freeSinceMs: 0, cooling: false, plateClear: true, now: SETTLE_MS + 1, ...over });
const q = (jobs, settings = {}) => ({ jobs, settings: { paused: false, waitForClear: true, ...settings } });

test('a waiting job is sent once the printer has been free long enough', () => {
  const job = { id: 'a', state: 'waiting' };
  assert.deepEqual(nextAction(q([job]), free()), { send: job });
  assert.deepEqual(nextAction(q([job]), free({ now: 5 })), { wait: 'settling' });
});

test('nothing is sent while the printer prints, is offline, cools down or the queue is paused', () => {
  const job = { id: 'a', state: 'waiting' };
  assert.equal(nextAction(q([job]), free({ gcodeState: 'RUNNING' })).wait, 'printer-busy');
  assert.equal(nextAction(q([job]), free({ connected: false })).wait, 'offline');
  assert.equal(nextAction(q([job]), free({ cooling: true })).wait, 'cooling');
  assert.equal(nextAction(q([job], { paused: true }), free()).wait, 'paused');
});

test('after a finished print the next job waits for the plate to be cleared, unless that is turned off', () => {
  const job = { id: 'a', state: 'waiting' };
  assert.equal(nextAction(q([job]), free({ gcodeState: 'FINISH', plateClear: false })).wait, 'plate');
  assert.deepEqual(nextAction(q([job], { waitForClear: false }), free({ gcodeState: 'FINISH', plateClear: false })), { send: job });
});

test('only one job is in flight, and a retry waits for its time', () => {
  const flying = { id: 'a', state: 'starting' };
  const next = { id: 'b', state: 'waiting' };
  assert.equal(nextAction(q([flying, next]), free()).wait, 'busy');
  const later = { id: 'c', state: 'retrying', nextTryAt: new Date(SETTLE_MS + 60000).toISOString() };
  assert.equal(nextAction(q([later]), free()).wait, 'retry-later');
  assert.deepEqual(nextAction(q([later]), free({ now: SETTLE_MS + 61000 })), { send: later });
});

test('retries wait longer each time, up to ten minutes', () => {
  assert.equal(retryDelay(1), 20000);
  assert.equal(retryDelay(2), 40000);
  assert.equal(retryDelay(30), MAX_RETRY_MS);
});

test('the start command ties itself to the upload and keeps the options from Bambu Studio', () => {
  const job = { name: 'pot', plate: 2, remote: 'queue_x_pot.3mf', md5: 'abc', params: { print: { use_ams: true, ams_mapping: [0, -1], url: 'ignored', command: 'ignored' } } };
  const { print } = projectFileCommand(job, 7);
  assert.equal(print.command, 'project_file');
  assert.equal(print.param, 'Metadata/plate_2.gcode');
  assert.equal(print.url, 'file:///sdcard/queue_x_pot.3mf');
  assert.equal(print.sequence_id, '7');
  assert.equal(print.use_ams, true);
  assert.deepEqual(print.ams_mapping, [0, -1]);
  assert.equal(print.bed_type, 'auto');
});

test('remote names are safe for the printer storage', () => {
  assert.equal(remoteName('abc', 'my pot (150%).gcode.3mf'), 'queue_abc_my_pot_150_.3mf');
  assert.match(remoteName('abc', '../../etc'), /^queue_abc_[A-Za-z0-9._-]+\.3mf$/);
});

test('passive replies give the data address, with the control host for 0.0.0.0', () => {
  assert.deepEqual(parsePassive('227 Entering Passive Mode (192,168,1,5,195,80)', 'x'), { host: '192.168.1.5', port: 50000 });
  assert.deepEqual(parsePassive('227 Entering Passive Mode (0,0,0,0,4,1)', '10.0.0.2'), { host: '10.0.0.2', port: 1025 });
});

test('the queue survives a restart and a job caught mid-send is retried', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'queue-'));
  try {
    const first = new PrintQueue(dir);
    await first.load();
    await first.add({ id: 'aaaaaaaaaaaa', name: 'one', state: 'sending', attempts: 1 });
    await first.add({ id: 'bbbbbbbbbbbb', name: 'two', state: 'waiting', attempts: 0 });
    const second = new PrintQueue(dir);
    await second.load();
    assert.equal(second.find('aaaaaaaaaaaa').state, 'retrying');
    assert.equal(await second.move('bbbbbbbbbbbb', -1), true);
    assert.deepEqual(second.jobs.map((j) => j.id), ['bbbbbbbbbbbb', 'aaaaaaaaaaaa']);
    assert.equal(second.publicJobs()[0].params, undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
