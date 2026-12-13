// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const fs = require('node:fs');
const read = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');

function setup() {
  const view = { notices: [], id: 'first', revision: 1, models: 1, busy: false, code: 'opaque/file.gcode', mode: 'en',
    requests: [], downloads: [], saves: 0, result: { ok: true, path: 'layout.3mf' } };
  function el(tag, props = {}, ...children) {
    return {
      tag, ...props, textContent: props.text || '', children, isConnected: true,
      append(...nodes) { this.children.push(...nodes); },
      before() {}, replaceChildren(...nodes) { this.children = nodes; }, addEventListener() {},
      setAttribute(k, v) { this[k] = v; },
      scrollIntoView() {}, remove() { this.isConnected = false; },
      click() { view.downloads.push(this.href); }
    };
  }
  const row = el('div'), card = el('div');
  card.querySelector = () => row;
  const events = new Map();
  view.emit = event => { for (const fn of events.get(event) || []) fn(); };
  const document = {
    getElementById: id => id === 'cloud-card' ? card : ['btn-slice', 'btn-slice-label', 'file-tabs'].includes(id) ? el('button') : null,
    dispatchEvent: e => view.emit(e.type),
    addEventListener(event, callback) {
      if (!events.has(event)) events.set(event, new Set());
      events.get(event).add(callback);
    },
    removeEventListener(event, callback) { events.get(event)?.delete(callback); },
    createElement: tag => el(tag), body: { classList: { contains: () => false } }
  };
  const window = {
    Kit: { el, icon: name => el('svg', { name }), dialog: options => { view.dialog = options; } },
    bsgUi: {
      wording: { mode: () => view.mode },
      addCommand: command => { view.command = command; },
      sessions: {
        owner: () => ({ id: view.id, revision: view.revision, label: 'Active project' }),
        current: () => view.id, valid: owner => owner.revision === view.revision, busy: () => view.busy
      },
      plate: { total: () => view.models, saveProjectCopy: async () => { view.saves++; return view.result; } },
      gcodePath: () => view.code, gcodeFrom: () => 'file'
    }
  };
  const context = vm.createContext({
    window, document, URL, MutationObserver: class { observe() {} },
    setInterval: fn => { view.sync = fn; }, clearInterval() {},
    fetch: async (url, options) => {
      view.requests.push(url);
      if (url === '/api/session') return { json: async () => ({ authenticated: true }) };
      assert.equal(url, '/api/actions');
      const input = JSON.parse(options.body);
      assert.equal(input.action, 'gcode:export');
      assert.deepEqual(input.args, [view.expectedRef || 'opaque/file.gcode']);
      if (view.hold) await view.hold;
      if (view.exportError) return { ok: false, json: async () => ({ error: 'Unavailable' }) };
      return { ok: true, json: async () => ({ result: { ok: true, path: view.responseRef ?? input.args[0], name: 'file.gcode' } }) };
    }
  });
  vm.runInContext(read('browser.js'), context);
  const JobQueue = require('../../app/ui/lib/jobqueue.js');
  window.BsgTabText = en => en;
  context.BsgSliceJob = require('../../app/ui/lib/slicejob.js');
  vm.runInContext(read('../app/ui/slicequeue.js'), context);
  const ui = window.bsgUi;
  ui.current = () => 'device';
  ui.preparePanel = { sliceStart() {}, sliceFailed() {} };
  ui.toast = view.toast = (text, options) => {
    const node = el('div', { text, options });
    view.notices.push(node);
    return node;
  };
  ui.onPrefs = () => {};
  context.CustomEvent = class { constructor(type) { this.type = type; } };
  context.BsgJobQueue = JobQueue;
  context.Kit = window.Kit;
  vm.runInContext(read('../app/ui/jobqueue.js'), context);
  ui.jobs = window.BsgJobCenter(ui);
  view.ui = ui;
  window.bsg.slice = () => new Promise(resolve => { view.finish = resolve; });
  window.bsg.readGcode = async () => ({ ok: true });
  ui.sliceQueue = window.BsgSliceQueue({
    ui, api: window.bsg, input: () => ({ path: 'shape', opts: {} }), failed() {}, invalidate() { view.code = null; },
    apply: result => { view.code = result.source.path; }
  });
  view.queue = ui.sliceQueue.queue;
  view.slice = () => ui.sliceQueue.slice();
  view.edit = () => { view.revision++; ui.sliceQueue.edited(view.id); };
  vm.runInContext(read('ui/desktop-handoff.js'), context);
  view.toggle = row.children[0];
  view.expand = () => {
    view.toggle.onclick();
    const panel = card.children.at(-1);
    view.layout = panel.children[2].children[0];
    view.gcode = panel.children[3].children[0];
    view.status = panel.children[4];
    view.attention = panel.children[5];
    view.history = panel.children[6].children[0];
    view.codeHint = panel.children[3].children[1];
    view.retry = panel.children[3].children[2];
    return panel;
  };
  return view;
}

test('Device and the palette offer a localized, user-initiated handoff with one fixed release link', () => {
  const view = setup();
  assert.equal(view.toggle.tag, 'button');
  assert.equal(view.toggle.type, 'button');
  assert.equal(view.toggle['aria-expanded'], 'false');
  assert.equal(view.command.label(), 'Continue on desktop');
  const panel = view.expand();
  const link = panel.children.find(n => n.tag === 'a');
  assert.equal(link.href, 'https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/releases');
  assert.equal(link.rel, 'noopener noreferrer');
  assert.equal(view.toggle['aria-expanded'], 'true');
  view.toggle.onclick();
  assert.equal(view.toggle['aria-expanded'], 'false');
  view.mode = 'yue';
  assert.equal(view.command.label(), '轉用桌面版繼續');
  view.mode = 'both';
  view.command.run();
  assert.equal(view.dialog.title, 'Continue on desktop / 轉用桌面版繼續');
  assert.equal(view.dialog.body.class, 'dh-panel');
  assert.deepEqual(view.requests, []);
  assert.equal(view.saves, 0);
});

test('empty and busy workspaces do not dispatch downloads', async () => {
  const view = setup();
  view.models = 0;
  view.code = null;
  view.expand();
  assert.equal(view.layout.disabled, true);
  assert.equal(view.gcode.disabled, true);
  view.models = 1;
  view.code = 'opaque/file.gcode';
  view.busy = true;
  await view.layout.onclick();
  await view.gcode.onclick();
  assert.equal(view.saves, 0);
  assert.deepEqual(view.requests, []);
  view.busy = false;
  view.sync();
  assert.equal(view.layout.disabled, false);
  assert.equal(view.gcode.disabled, false);
});

test('3MF save uses the editor, reports cancellation and distinguishes an earlier revision', async () => {
  const view = setup();
  view.expand();
  view.result = { cancelled: true };
  await view.layout.onclick();
  assert.match(view.status.textContent, /cancelled/);
  view.result = { ok: true, path: 'layout.3mf' };
  const saving = view.layout.onclick();
  assert.equal(view.layout.disabled, true);
  view.revision++;
  await saving;
  assert.match(view.status.textContent, /earlier version/);
  assert.equal(view.saves, 2);
});

test('G-code uses the session route and suppresses the file link after a project switch', async () => {
  const view = setup();
  view.expand();
  const saving = view.gcode.onclick();
  view.id = 'second';
  await saving;
  assert.match(view.status.textContent, /changed/);
  assert.deepEqual(view.downloads, []);
  await view.gcode.onclick();
  assert.deepEqual(view.requests, ['/api/session', '/api/actions', '/api/actions']);
  assert.deepEqual(view.downloads, ['/api/files/opaque%2Ffile.gcode']);
  assert.match(view.status.textContent, /Download requested/);
});

const settle = () => new Promise(resolve => setImmediate(resolve));
const sliced = gcode => ({ ok: true, gcode, mode: 'walls-only' });

test('a response naming a different output cannot trigger either G-code download', async () => {
  const view = setup();
  view.responseRef = 'opaque/other.gcode';
  view.expand();
  await view.gcode.onclick();
  assert.deepEqual(view.downloads, []);
  view.slice();
  await view.gcode.onclick();
  view.expectedRef = 'opaque/new.gcode';
  view.finish(sliced(view.expectedRef));
  await settle();
  assert.deepEqual(view.downloads, []);
  assert.equal(view.queue.failed?.kind, 'desktop-gcode');
});

test('a named download follows the selected slice and 3MF remains available', async () => {
  const view = setup();
  view.slice();
  view.expand();
  assert.equal(view.gcode.children[1].textContent, 'Queue G-code download');
  assert.equal(view.layout.disabled, false);
  await view.layout.onclick();
  assert.equal(view.saves, 1);
  await view.gcode.onclick();
  assert.equal(view.queue.jobs.length, 2);
  assert.match(view.codeHint.textContent, /#1 .*After Slice.*Active project/);
  assert.match(view.queue.waiting[0].label, /Download G-code.*Active project/);
  view.expectedRef = 'opaque/new.gcode';
  view.finish(sliced(view.expectedRef));
  await settle();
  assert.deepEqual(view.downloads, ['/api/files/opaque%2Fnew.gcode']);
  assert.equal(view.queue.jobs.length, 0);
});

test('cancellation, edits, skipping a failed slice and switching away then back never export prior output', async () => {
  for (const action of ['cancel-download', 'cancel-slice', 'edit', 'skip', 'switch']) {
    const view = setup();
    view.slice();
    view.expand();
    await view.gcode.onclick();
    if (action === 'cancel-download') await view.gcode.onclick();
    if (action === 'cancel-slice') view.queue.cancel(view.queue.running);
    if (action === 'edit') view.edit();
    if (action === 'switch') {
      view.id = 'second'; view.emit('bsg:project-switch');
      view.id = 'first'; view.emit('bsg:project-switch');
    }
    view.finish(action === 'skip' ? { ok: false } : sliced('opaque/new.gcode'));
    await settle();
    if (action === 'skip') { view.queue.resume(); await settle(); }
    assert.deepEqual(view.requests, [], action);
    assert.equal(view.queue.jobs.length, 0, action);
  }
});

test('an earlier download cannot follow a different job when the queue is reordered', async () => {
  const view = setup();
  let release;
  view.queue.submit({ kind: 'estimate', owner: { id: 'second' }, label: 'Other',
    run: () => new Promise(resolve => { release = resolve; }) });
  view.slice();
  view.expand();
  await view.gcode.onclick();
  assert.equal(view.queue.move(view.queue.waiting[1], -1), true);
  release({ ok: true });
  await settle();
  view.finish(sliced('opaque/later.gcode'));
  await settle();
  assert.deepEqual(view.requests, []);
});

test('only a successful retry of the same slice can unblock a download, with an independent download retry', async () => {
  const view = setup();
  view.slice();
  view.expand();
  await view.gcode.onclick();
  view.finish({ ok: false });
  await settle();
  assert.equal(view.retry.hidden, false);
  assert.deepEqual(view.requests, []);
  view.retry.onclick();
  view.exportError = true;
  view.expectedRef = 'opaque/retried.gcode';
  view.finish(sliced(view.expectedRef));
  await settle();
  assert.equal(view.queue.failed.kind, 'desktop-gcode');
  assert.equal(view.retry.hidden, false);
  assert.deepEqual(view.downloads, []);
  view.exportError = false;
  view.retry.onclick();
  await settle();
  assert.deepEqual(view.downloads, ['/api/files/opaque%2Fretried.gcode']);
});

test('a late cancellation suppresses the file link and inline and palette hint ids are distinct', async () => {
  const view = setup();
  view.slice();
  view.expand();
  view.command.run();
  assert.notEqual(view.codeHint.id, view.dialog.body.children[3].children[1].id);
  await view.gcode.onclick();
  let release;
  view.hold = new Promise(resolve => { release = resolve; });
  view.expectedRef = 'opaque/pending.gcode';
  view.finish(sliced(view.expectedRef));
  await settle();
  assert.equal(view.queue.running.kind, 'desktop-gcode');
  await view.gcode.onclick();
  release();
  await settle();
  assert.deepEqual(view.downloads, []);
  assert.equal(view.queue.jobs.length, 0);
});

test('a newer completed slice cannot replace the intended output after reorder', async () => {
  const view = setup();
  view.slice();
  view.expand();
  await view.gcode.onclick();
  view.slice();
  assert.equal(view.queue.move(view.queue.waiting[1], -1), true);
  view.finish(sliced('opaque/first.gcode'));
  await settle();
  view.finish(sliced('opaque/second.gcode'));
  await settle();
  assert.equal(view.code, 'opaque/second.gcode');
  assert.equal(view.queue.jobs.length, 0);
  assert.deepEqual(view.requests, []);
});

test('an unrelated engine job never blocks a layout copy and an editor operation explains its own constraint', async () => {
  const view = setup();
  let release;
  const estimate = view.queue.submit({ kind: 'estimate', owner: { id: 'other' }, label: 'Other',
    run: () => new Promise(resolve => { release = resolve; }) });
  const panel = view.expand();
  await view.layout.onclick();
  assert.equal(view.saves, 1);
  view.busy = true;
  view.sync();
  assert.equal(view.layout.disabled, true);
  assert.match(panel.children[2].children[1].textContent, /layout edit or import/);
  release({ ok: true });
  await estimate;
});

test('opening a handoff collects only the active transfer notices, including the slice started before it opened', async () => {
  const view = setup();
  const unrelated = view.toast('Other activity');
  const otherProject = view.toast('Other project');
  view.ui.transferNotice({ id: 'other' }, 'slice', 'started', 'Other project', otherProject);
  view.slice();
  const slice = view.notices.at(-1);
  assert.match(slice.textContent, /Started.*Slice/);
  assert.equal(slice.isConnected, true);
  view.expand();
  assert.equal(slice.isConnected, false);
  await view.gcode.onclick();
  view.expectedRef = 'opaque/current.gcode';
  view.finish(sliced(view.expectedRef));
  await settle();
  assert.match(view.status.textContent, /Finished.*Download G-code/);
  const copy = view.toast('3MF ready');
  view.ui.transferNotice(view.ui.sessions.owner(), 'layout', 'done', '3MF ready', copy);
  assert.equal(view.status.textContent, '3MF ready');
  assert.deepEqual(view.notices.filter(n => n.isConnected), [unrelated, otherProject]);
  assert.equal(view.history.hidden, false);
  assert.equal(view.history.children[1].children.length, 6);
  assert.equal(view.status.role, 'status');
  assert.equal(view.attention.role, 'alert');
});

test('a paused or cancelled transfer remains actionable when another format completes', async () => {
  const view = setup();
  view.slice();
  view.expand();
  await view.gcode.onclick();
  view.finish({ ok: false, error: 'Slice unavailable' });
  await settle();
  assert.match(view.attention.textContent, /Paused.*Slice unavailable/);
  assert.equal(view.retry.hidden, false);
  view.ui.transferNotice(view.ui.sessions.owner(), 'layout', 'done', 'Copy ready', view.toast('Copy ready'));
  assert.match(view.attention.textContent, /Paused/);
  assert.equal(view.status.textContent, 'Copy ready');
  await view.gcode.onclick();
  assert.match(view.attention.textContent, /Cancelled/);
  assert.equal(view.notices.some(n => n.isConnected), false);
  view.toggle.onclick();
  view.queue.cancel(view.queue.failed);
  assert.equal(view.notices.at(-1).isConnected, true);
});
