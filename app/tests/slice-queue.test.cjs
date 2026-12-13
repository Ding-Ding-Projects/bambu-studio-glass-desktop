// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Queue = require('../ui/lib/jobqueue.js');
const Slice = require('../ui/lib/slicejob.js');
const read = (file) => fs.readFileSync(path.join(__dirname, '../ui/', file), 'utf8');

test('the queue holds the engine until cancellation settles, reorders waiting jobs and cancels all', async () => {
  const queue = new Queue();
  const pending = Promise.withResolvers();
  const ran = [];
  const blocker = queue.submit({ run() { ran.push('first'); return pending.promise; } });
  const second = queue.submit({ run() { ran.push('second'); } });
  const third = queue.submit({ run() { ran.push('third'); } });
  assert.equal(queue.move(queue.waiting[1], -1), true);
  queue.cancel(queue.running);
  assert.deepEqual(ran, ['first']);
  pending.resolve({ ok: true });
  assert.equal((await blocker).cancelled, true);
  await Promise.all([second, third]);
  assert.deepEqual(ran, ['first', 'third', 'second']);
  await queue.submit({ run() { throw Error('unavailable'); } });
  const cancelled = queue.submit({ run: () => assert.fail('cancelled job was run') });
  queue.cancelAll();
  assert.equal((await cancelled).cancelled, true);
  assert.equal(queue.jobs.length, 0);
});

test('failure pauses followers, retry preserves order and resuming checks the original blocker', async () => {
  const queue = new Queue();
  let attempts = 0, ran = 0;
  const failed = queue.submit({ run: () => ({ ok: ++attempts === 2, error: 'offline' }) });
  const after = queue.submit({ run: () => ++ran });
  await failed;
  assert.equal(ran, 0);
  assert.equal(queue.failed.error, 'offline');
  const first = queue.failed;
  queue.retry(first);
  assert.equal(await after, 1);
  assert.equal(attempts, 2);
  await queue.submit({ run: () => ({ ok: false, error: 'another failure' }) });
  const next = queue.submit({ run: () => ++ran });
  assert.equal(queue.resume(first), false);
  assert.equal(queue.resume(queue.failed), true);
  assert.equal(await next, 2);
});

test('only a matching fresh full result has preparation provenance', () => {
  const result = { gcode: 'a', mode: 'full', startup_mode: 'express', printer: 'Model A', plate_protocol: 1 };
  assert.deepEqual(Slice.provenance(result, { startupMode: 'express' }), {
    path: 'a', from: 'full', mode: 'express', printer: 'Model A', protocol: 1,
  });
  assert.equal(Slice.provenance({ mode: 'full' }, {}).mode, 'normal');
  assert.equal(Slice.provenance({ mode: 'walls-only' }, {}).mode, null);
  assert.throws(() => Slice.provenance(result, { startupMode: 'normal' }), /preparation/);
  assert.throws(() => Slice.provenance({ mode: 'full' }, { startupMode: 'express' }), /preparation/);
});

test('changes during an asynchronous preview read discard the response', async () => {
  let valid = true;
  const outcome = await Slice.execute({
    slice: async () => ({ ok: true, gcode: 'file', mode: 'full' }),
    readGcode: async () => { valid = false; return { ok: true }; },
  }, { path: 'model', opts: {} }, () => valid);
  assert.equal(outcome.cancelled, true);
  assert.equal(outcome.source, undefined);
});

test('an inactive editor receives its own result on return only and an edited document gets no stale output', async () => {
  let current = 'a';
  const version = { a: 0, b: 0 }, applied = [], pending = [];
  const api = {
    slice: (model) => {
      const call = Promise.withResolvers();
      pending.push({ model, call });
      return call.promise;
    },
    readGcode: async (path) => ({ ok: true, path }),
  };
  const ui = {
    current: () => 'prepare',
    sessions: {
      owner: () => ({ id: current, revision: version[current], label: current }),
      busy: () => false, current: () => current, valid: (owner) => owner.revision === version[owner.id],
    },
    jobs: { create: (_label, event) => new Queue(event) },
    preparePanel: { sliceStart() {}, sliceFailed() {} },
  };
  const window = { BsgTabText: (en) => en };
  vm.runInNewContext(read('slicequeue.js'), {
    window, BsgSliceJob: Slice, document: { getElementById: () => ({}), body: { classList: { contains: () => false } } },
  });
  const controller = window.BsgSliceQueue({
    ui, api, input: () => ({ path: current, opts: {} }), invalidate() {},
    apply: (r, background) => applied.push({ id: current, file: r.source.path, background }),
    failed: () => assert.fail('unexpected failure'),
  });
  const first = controller.slice();
  current = 'b';
  controller.activate(current);
  const second = controller.slice();
  assert.equal(pending.length, 1);
  pending[0].call.resolve({ ok: true, mode: 'full', gcode: 'first.gcode' });
  await first;
  assert.deepEqual(applied, []);
  assert.equal(pending[1].model, 'b');
  version.b++;
  controller.edited('b');
  pending[1].call.resolve({ ok: true, mode: 'full', gcode: 'second.gcode' });
  assert.equal((await second).cancelled, true);
  current = 'a';
  controller.activate(current);
  controller.activate(current);
  assert.deepEqual(applied, [{ id: 'a', file: 'first.gcode', background: true }]);
});

test('the Stop this slice button cancels the queue job without redirecting sign-in cancellation', () => {
  const source = read('destinations.js');
  const signIn = source.slice(source.indexOf('if (outcome.closed !== undefined)'), source.indexOf("status.textContent = 'The sign-in was stopped.'"));
  assert.match(signIn, /await api\.cancel\(\)/);
  assert.doesNotMatch(signIn, /sliceQueue/);
  const stop = source.slice(source.indexOf("$('btn-slice-cancel').addEventListener"));
  assert.match(stop, /ui\.sliceQueue\.cancelActive\(\)/);
});

test('the queue is reachable and every new local script is bundled', () => {
  const html = read('index.html');
  for (const file of ['lib/jobqueue.js', 'lib/slicejob.js', 'jobqueue.js', 'slicequeue.js']) {
    assert.ok(html.includes('src="' + file + '"'));
    assert.ok(html.indexOf('src="' + file + '"') < html.indexOf('src="app.js"'));
  }
  const jobs = read('jobqueue.js');
  assert.match(jobs, /ui\.addCommand\(\{ label: name, run: open/);
  assert.match(jobs, /Closing or reloading this window clears the queue/);
  assert.match(jobs, /index === 0 \? t\('Starting'/);
  const app = read('app.js');
  assert.match(app, /layout\.invalid\?\.length/);
  assert.match(app, /opts\.plateSettings = layout\.plateSettings/);
  assert.doesNotMatch(app, /Wait for the slice that is running/);
});
