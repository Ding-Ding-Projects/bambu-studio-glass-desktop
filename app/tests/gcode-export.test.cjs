// Native exports use a fake file chooser and real temporary files.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { createGcodeExport } = require('../gcode-export.cjs');
const Queue = require('../ui/lib/jobqueue.js');
const Slice = require('../ui/lib/slicejob.js');
const model = ';LAYER:0\nG90\nG1 X0 Y0 Z0.2 F3000\nG1 X10 Y10 E1 F600\n';

async function fixture(t, link) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'glass-export-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const src = path.join(dir, 'plate.gcode');
  const dest = path.join(dir, 'new.gcode');
  await fs.writeFile(src, model);
  const state = { dir, src, dest, dialogs: 0, time: 1, choose: async () => ({ filePath: dest }) };
  const service = createGcodeExport({
    choose: async () => { state.dialogs++; return state.choose(); }, now: () => state.time, link
  });
  const preview = await service.readGcodeFile(src);
  assert.equal(preview.ok, true, preview.error);
  state.request = () => service.request(src, preview.exportId, 1);
  state.finish = (ticket, proceed = true) => service.finish(ticket, 1, proceed);
  state.service = service;
  return state;
}

test('Save As uses one native choice per export and verifies the exact preview bytes', async t => {
  const f = await fixture(t);
  const selected = await f.request();
  assert.equal(selected.ok, true);
  assert.deepEqual(await fs.readdir(f.dir), ['plate.gcode']);
  assert.equal((await f.service.finish(selected.ticket, 2, true)).code, 'expired');
  assert.deepEqual(await f.finish(selected.ticket), { ok: true, path: f.dest });
  assert.equal(await fs.readFile(f.dest, 'utf8'), model);
  assert.equal((await f.finish(selected.ticket)).code, 'expired');
  assert.equal(f.dialogs, 1);
  assert.deepEqual((await fs.readdir(f.dir)).sort(), ['new.gcode', 'plate.gcode']);
});

test('an altered source cannot open a chooser or publish an earlier preview', async t => {
  for (const phase of ['before', 'during', 'after']) {
    const f = await fixture(t);
    const change = () => fs.writeFile(f.src, model.replace('X10', 'X20'));
    if (phase === 'before') await change();
    if (phase === 'during') f.choose = async () => { await change(); return { filePath: f.dest }; };
    let answer = await f.request();
    if (phase === 'after') { await change(); answer = await f.finish(answer.ticket); }
    assert.equal(answer.code, 'changed', phase);
    assert.equal(f.dialogs, phase === 'before' ? 0 : 1);
    assert.deepEqual(await fs.readdir(f.dir), ['plate.gcode']);
  }
});

test('chooser cancellation, stale project refusal and expired selections create nothing', async t => {
  const f = await fixture(t);
  f.choose = async () => ({ canceled: true });
  assert.equal((await f.request()).canceled, true);
  f.choose = async () => ({ filePath: f.dest });
  assert.equal((await f.finish((await f.request()).ticket, false)).canceled, true);
  const selection = await f.request();
  f.time += 31000;
  assert.equal((await f.finish(selection.ticket)).code, 'expired');
  assert.deepEqual(await fs.readdir(f.dir), ['plate.gcode']);
});

test('the input, aliases, other extensions and existing destinations are protected', async t => {
  const f = await fixture(t);
  f.choose = async () => ({ filePath: f.src });
  assert.equal((await f.request()).code, 'source');
  f.choose = async () => ({ filePath: f.dest + '.exe' });
  assert.equal((await f.request()).code, 'extension');
  await fs.link(f.src, f.dest);
  f.choose = async () => ({ filePath: f.dest });
  const reopened = await f.service.readGcodeFile(f.src);
  assert.equal((await f.service.request(f.src, reopened.exportId, 1)).code, 'source');
  await fs.unlink(f.dest);
  const after = await f.service.readGcodeFile(f.src);
  const selected = await f.service.request(f.src, after.exportId, 1);
  await fs.writeFile(f.dest, 'other writer');
  assert.equal((await f.finish(selected.ticket)).code, 'exists');
  assert.equal((await f.service.request(f.src, after.exportId, 1)).code, 'exists');
  assert.equal(await fs.readFile(f.dest, 'utf8'), 'other writer');
  assert.equal(await fs.readFile(f.src, 'utf8'), model);
});

test('non-link storage supports new files and refuses a late collision', async t => {
  const noLinks = async () => { throw Object.assign(Error(), { code: 'ENOTSUP' }); };
  const f = await fixture(t, noLinks);
  assert.equal((await f.finish((await f.request()).ticket)).ok, true);
  assert.equal(await fs.readFile(f.dest, 'utf8'), model);
  await fs.unlink(f.dest);
  const selected = await f.request();
  await fs.writeFile(f.dest, 'preserve');
  assert.equal((await f.finish(selected.ticket)).code, 'exists');
  assert.equal(await fs.readFile(f.dest, 'utf8'), 'preserve');
});

test('a failed publication leaves neither partial output nor staging files', async t => {
  const f = await fixture(t, async () => { throw Object.assign(Error(), { code: 'ENOSPC' }); });
  assert.equal((await f.finish((await f.request()).ticket)).code, 'write');
  assert.deepEqual(await fs.readdir(f.dir), ['plate.gcode']);
});

test('the queue offers review for the correct preview only and never opens Save As itself', async () => {
  const code = await fs.readFile(path.join(__dirname, '../ui/slicequeue.js'), 'utf8');
  for (const scenario of ['success', 'cancel', 'edit', 'switch', 'skip', 'reordered']) {
    let current = 'first', revision = 0, preview = 'earlier', review, switches, selection = 0;
    const window = { BsgTabText: en => en };
    vm.runInNewContext(code, { window, BsgSliceJob: Slice, document: {
      body: { classList: { contains: () => false } }, getElementById: () => ({}),
      addEventListener: (event, fn) => { if (event === 'bsg:project-switch') switches = fn; }
    } });
    let resolve;
    const api = {
      slice: () => new Promise(done => { resolve = done; }),
      readGcode: async file => ({ ok: true, exportId: file }),
      exportGcode: () => assert.fail('unexpected Save As')
    };
    const ui = {
      current: () => 'preview', jobs: { create: (_, notify) => new Queue(notify) },
      // As in app.js: a project switch retires every earlier preview selection.
      previewSelection: () => { const generation = selection; return () => selection === generation; },
      preparePanel: { sliceStart() {}, sliceFailed() {} },
      sessions: { current: () => current, busy: () => false, valid: owner => owner.revision === revision,
        owner: () => ({ id: current, revision, label: 'First' }) }
    };
    const q = window.BsgSliceQueue({ ui, api, input: () => ({ path: 'model', opts: {} }),
      apply: result => { preview = result.data.exportId; }, failed() {}, invalidate() {} });
    let release;
    if (scenario === 'reordered') q.queue.submit({ kind: 'estimate', owner: { id: 'other' }, run: () => new Promise(r => { release = r; }) });
    q.slice();
    const schedule = () => q.queueExport(q.exportTarget(), () => preview, (id, valid) => { review = { id, valid }; });
    assert.equal(schedule(), true);
    if (scenario === 'reordered') { q.queue.move(q.queue.waiting[1], -1); release(); await new Promise(r => setImmediate(r)); }
    if (scenario === 'cancel') schedule();
    if (scenario === 'switch') { current = 'other'; selection++; switches(); current = 'first'; }
    if (scenario === 'edit') { revision++; q.edited(current); }
    resolve(scenario === 'skip' ? { ok: false } : { ok: true, gcode: 'new.gcode', mode: 'full' });
    await new Promise(r => setImmediate(r));
    if (scenario === 'skip') { q.queue.resume(); await new Promise(r => setImmediate(r)); }
    if (scenario === 'success') {
      assert.equal(review.id, 'new.gcode');
      assert.equal(review.valid(), true);
      revision++;
      assert.equal(review.valid(), false);
    } else assert.equal(review, undefined, scenario);
  }
});
