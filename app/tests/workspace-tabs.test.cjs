// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const tabs = require('../ui/lib/tabstate.js');
const read = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

test('first use, adding a new destination, and reopening a closed destination are distinct', () => {
  const ids = ['home', 'prepare', 'preview', 'discover'];
  assert.deepEqual(tabs.additions(ids, null, []), ids);
  assert.deepEqual(tabs.additions(ids, ids.slice(0, 3), ['prepare']), ['discover']);
  assert.deepEqual(tabs.additions(ids, ids, ['prepare']), []);
  assert.equal(tabs.startup('home', ['prepare', 'preview'], 'preview'), 'preview');
  assert.equal(tabs.startup('last', ['prepare', 'preview'], 'preview'), 'preview');
  assert.equal(tabs.startup('prepare', ['prepare', 'preview'], 'preview'), 'prepare');
});

test('a picker path can be reselected without confusing equal basenames or opaque handles', () => {
  assert.equal(tabs.key('C:\\parts\\A.3MF'), tabs.key('c:/parts/a.3mf'));
  assert.notEqual(tabs.key('C:/two/A.3mf'), tabs.key('C:/one/A.3mf'));
  assert.notEqual(tabs.key('file-A'), tabs.key('file-a'));
  assert.notEqual(tabs.key('/case/X'), tabs.key('/case/x'));
});

// Test the real document controller with an in-memory dock adapter. The pinned browser
// engine is exercised separately, so the adapter only emits selection and close events.
function session() {
  let active, notify, page = 'home', value = '', discard = false;
  const elements = new Map();
  const api = {
    get panels() { return [...elements.values()]; },
    getPanel: (id) => elements.get(id),
    onDidActivePanelChange: (listener) => { notify = listener; },
    addPanel({ id }) {
      const panel = { id, group: api, api: {
        get isActive() { return active === id; },
        setActive() { active = id; notify?.({ panel }); },
        setTitle() {}, close() { elements.delete(id); },
      } };
      elements.set(id, panel);
      return panel;
    },
  };
  const document = { querySelector: () => ({ prepend() {} }), addEventListener() {}, dispatchEvent() {} };
  const ui = { preparePanel: {}, toast() {}, addCommand() {}, look: () => ({}),
    showWorkspace: (id) => { page = id; }, current: () => page };
  const Kit = { el: () => ({ addEventListener() {} }), confirm: async () => discard };
  const window = { BsgTabStrip() {}, BsgTabText: (en) => en, addEventListener() {}, 'dockview-core': {
    createMaterialDockview: () => ({ api, locks: { isLocked: () => false }, pins: { isPinned: () => false } }),
  } };
  vm.runInNewContext(read('ui/projecttabs.js'), {
    window, document, Kit, BsgTabState: tabs, CustomEvent: class {}, ResizeObserver: class { observe() {} },
  });
  const controller = window.BsgProjectTabs({ ui, snapshot: () => ({ value }), restore: (state) => { value = state?.value || ''; }, isBusy: () => false });
  return { controller, api, value: () => value, edit(text) { value = text; controller.changed(); }, discard() { discard = true; } };
}

test('projects restore drafts, reject duplicate opens, and roll back unsuccessful reads', async () => {
  const s = session(), c = s.controller;
  const first = c.current();
  s.edit('plate and undo history');
  assert.ok(await c.open('model', 'C:/parts/a.stl', async () => true));
  const second = c.current();
  s.edit('preview settings');
  assert.ok(await c.open('model', 'c:/PARTS/A.stl', () => assert.fail('already open')));
  assert.equal(c.current(), second);
  assert.equal(s.api.panels.length, 2);
  assert.equal(await c.open('project', 'C:/bad.3mf', async () => false), false);
  assert.equal(s.api.panels.length, 2);
  assert.equal(s.value(), 'preview settings');
  s.api.getPanel(first).api.setActive();
  assert.equal(s.value(), 'plate and undo history');
  await c.close(first);
  assert.equal(c.current(), first);
  s.discard();
  await c.close(first);
  assert.equal(c.current(), second);
  assert.equal(s.value(), 'preview settings');
});

test('equal model names have distinct tab labels without exposing their directory names', async () => {
  const s = session();
  await s.controller.open('model', 'C:/first/part.stl', async () => true);
  await s.controller.open('model', 'C:/second/part.stl', async () => true);
  const labels = s.controller.items().map((it) => it.label);
  assert.equal(new Set(labels).size, 2);
  for (const label of labels) assert.match(label, /^part\.stl · \d+$/);
});

test('a job holds its document through asynchronous work and releases it even after rejection', async () => {
  const s = session(), c = s.controller;
  const first = c.current();
  s.edit('first');
  c.fresh();
  const second = c.current();
  await assert.rejects(c.runExclusive(async () => {
    await Promise.resolve();
    s.api.getPanel(first).api.setActive();
    assert.equal(c.current(), second);
    assert.equal(c.fresh(), false);
    await c.close(second);
    assert.equal(s.api.panels.length, 2);
    throw Error('cancelled');
  }), /cancelled/);
  assert.equal(c.busy(), false);
  s.api.getPanel(first).api.setActive();
  assert.equal(s.value(), 'first');
});

test('the workspace loads the local material dock and printable outputs use distinct directories', () => {
  const html = read('ui/index.html');
  assert.match(html, /vendor\/dockview\/dockview-core.min.js[\s\S]+workspacetabs.js[\s\S]+projecttabs.js[\s\S]+shell.js/);
  for (const file of ['ui/workspacetabs.js', 'ui/projecttabs.js']) assert.match(read(file), /dv\.createMaterialDockview\(/);
  assert.match(read('main.cjs'), /mkdtempSync\(path.join\(workDir\(\), 'slice-'\)\)[\s\S]*const out = path.join\(dir,/);
  assert.match(read('main.cjs'), /mkdtempSync\(path.join\(workDir\(\), 'import-'\)\)/);
});
