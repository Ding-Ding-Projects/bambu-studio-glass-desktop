// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const BsgTabState = require('../ui/lib/tabstate.js');
const source = file => fs.readFileSync(path.join(__dirname, '../ui', file), 'utf8');

function controller({ hosted = false, consent = false, cloud, language = 'en' } = {}) {
  const view = { uploads: [], opened: [], imported: [], notices: [], dialogs: [], consent: false, requests: 0 };
  function el(tag, props = {}, ...children) {
    return {
      tag, dataset: {}, ...props, children: children.flat().filter(Boolean),
      append(...next) { this.children.push(...next); },
      replaceChildren(...next) { this.children = next; },
      get lastChild() { return this.children.at(-1); },
      setAttribute(k, v) { this[k] = v; },
      click() { this.files = [view.file]; this.onchange(); }
    };
  }
  const root = el('section');
  const home = el('div');
  const Kit = {
    el, icon: name => el('svg', { name }),
    dialog: async options => { view.dialogs.push(options.body(() => {}, { classList: { add() {} } })); return view.consent; },
    confirm: async () => view.consent,
    search: () => ({ input: el('input'), el: el('input'), matcher: () => ({ test: () => true }) })
  };
  const api = {
    hosted,
    onDiscoverImport: callback => { view.prepare = callback; },
    discoverList: async () => {
      view.requests++;
      return { state: 'fresh', updatedAt: 1, staff: [{ title: 'Example', author: '圖形工房', url: 'https://makerworld.com/en/models/1' }], labs: [] };
    },
    discoverOpen: async url => { view.opened.push(url); return true; },
    dropped: async file => { view.uploads.push(file); return { path: file.name }; }
  };
  const ui = view.ui = {
    cloud, wording: { mode: () => language },
    sessions: { dock: { api: { panels: [{ id: 'old' }] } }, owner: () => ({ id: 'new', revision: 0 }) },
    project: () => ({ path: 'new.3mf', title: 'Example' }),
    openProject: async () => true,
    openProjectInPrepare: async (...args) => { view.imported.push(args); return true; },
    onShow() {}, addCommand() {}, toast: text => view.notices.push(text)
  };
  vm.runInNewContext(source('discover.js'), {
    window: { Kit, bsg: api, bsgUi: ui, BsgTabState, BsgTime: require('../ui/lib/time.js') }, URL, Intl,
    document: { body: {}, getElementById: id => id === 'ws-discover' ? root : home },
    localStorage: { getItem: key => key === 'discover-enabled' ? String(consent) : null },
    MutationObserver: class { observe() {} }
  });
  view.find = testNode => {
    const visit = n => typeof n === 'object' && n && (testNode(n) ? n : n.children?.map(visit).find(Boolean));
    return visit(root);
  };
  return view;
}

test('a missing creator photo keeps the full name and a decorative initial', async () => {
  const view = controller({ hosted: true, consent: true });
  await new Promise(resolve => setImmediate(resolve));
  const initial = view.find(node => node.class === 'dc-initial');
  assert.equal(initial.text, '圖');
  assert.equal(initial['aria-hidden'], 'true');
  assert.equal(view.find(node => node.class === 'dc-author').text, '圖形工房');
});

test('review opens the correct project before importing and leaves existing and edited projects alone', async () => {
  const view = controller();
  const file = { path: 'new.3mf', project: true };
  await view.prepare(file);
  assert.equal(view.imported[0][1].expectedOwner.id, 'new');
  view.ui.sessions.owner = () => ({ id: 'old', revision: 0 });
  await view.prepare(file);
  view.ui.sessions.owner = () => ({ id: 'new', revision: 2 });
  await view.prepare(file);
  view.ui.sessions.owner = () => ({ id: 'new', revision: 0 });
  await view.prepare({ ...file, path: 'different.3mf' });
  view.ui.openProject = async () => false;
  await view.prepare(file);
  assert.equal(view.imported.length, 1);
  assert.match(view.notices.join(' '), /already open.*changed.*could not be opened/);
});

test('hosted review applies the 64 MiB limit before upload and requires explicit approval', async () => {
  const view = controller({ hosted: true });
  const importFile = view.find(node => node.tag === 'button' && node.lastChild.text === 'Import 3MF').onclick;
  view.file = { name: 'new.3mf', size: 64 * 1024 * 1024 + 1 };
  await importFile();
  assert.match(view.notices[0], /64 MiB/);
  view.file.size--;
  await importFile();
  assert.equal(view.uploads.length, 0);
  view.consent = true;
  await importFile();
  assert.equal(view.uploads.length, 1);
  assert.equal(view.imported.length, 1);
  assert.equal(view.requests, 0);
});

test('hosted preview does not navigate until the official tab is selected', async () => {
  const view = controller({ hosted: true, consent: true });
  await new Promise(resolve => setImmediate(resolve));
  const open = view.find(node => node.class === 'dc-card').onclick;
  await open();
  assert.equal(view.dialogs.length, 1);
  assert.equal(view.opened.length, 0);
  view.consent = true;
  await open();
  assert.deepEqual(view.opened, ['https://makerworld.com/en/models/1']);
});

test('the queued mesh reader checks project ownership before and after asynchronous reads', async () => {
  const code = source('app.js');
  const start = code.indexOf('  ui.openProjectInPrepare = async');
  const end = code.indexOf('  const importProject = ui.openProjectInPrepare;', start);
  assert.ok(start > 0 && end > start);
  let valid = false, reads = 0, writes = 0;
  const ui = {
    sessions: { current: () => 'new', valid: () => valid }, project: () => ({ path: 'new.3mf' }),
    plate: { bed: () => ({ width: 256 }), max: 10, importProject() { writes++; } }
  };
  const api = {
    project: { toPrepare: async () => { reads++; return { ok: true, plates: [{ objects: [{}] }] }; } },
    modelInfo: async () => { valid = false; return { ok: true }; }
  };
  vm.runInNewContext(code.slice(start, end), { window: { BsgTabState }, ui, api, setBusy() {}, toast() {} });
  const run = () => ui.openProjectInPrepare('new.3mf', { expectedOwner: { id: 'new' } });
  assert.equal((await run()).cancelled, true);
  assert.equal(reads, 0);
  valid = true;
  assert.equal((await run()).cancelled, true);
  assert.equal(reads, 1);
  assert.equal(writes, 0);
});

test('network review is optional, localized and limited to desktop profiles that can use it', () => {
  for (const prior of [false, true]) {
    let reviews = 0;
    const state = { termsAccepted: false, termsDeclined: prior };
    const cloud = { state: () => state, onChange() {}, reviewTerms: () => reviews++ };
    const view = controller({ cloud, language: 'both' });
    const action = view.find(node => node['aria-controls'] === 'terms');
    assert.equal(action.tag, 'button');
    assert.equal(action.type, 'button');
    assert.equal(action['aria-haspopup'], 'dialog');
    assert.equal(action.lastChild.text, 'Review network terms / 查看網絡服務條款');
    action.onclick();
    assert.equal(reviews, 1);
    assert.equal(view.requests, 0);
    assert.equal(state.termsDeclined, prior);
    assert.equal(state.termsAccepted, false);
    const hosted = controller({ cloud, hosted: true });
    assert.equal(hosted.find(node => node['aria-controls'] === 'terms'), undefined);
    assert.equal(hosted.requests, 0);
  }
});

test('hard profile and account restrictions never offer an ineffective consent action', () => {
  for (const flag of [{ available: false }, { localOnly: true }, { account: { restricted: true } },
    { modelsDisabled: true, makerlabDisabled: true }]) {
    const cloud = { state: () => ({ termsAccepted: true, ...flag }), onChange() {}, reviewTerms: assert.fail };
    const view = controller({ cloud });
    assert.ok(view.find(node => node.id === 'dc-access-title'));
    assert.equal(view.find(node => node['aria-controls'] === 'terms'), undefined);
    assert.equal(view.requests, 0);
  }
});
