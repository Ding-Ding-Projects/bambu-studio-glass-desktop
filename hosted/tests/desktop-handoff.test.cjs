// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const fs = require('node:fs');
const read = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');

function setup() {
  const view = { id: 'first', revision: 1, models: 1, busy: false, code: 'opaque/file.gcode', mode: 'en',
    requests: [], downloads: [], saves: 0, result: { ok: true, path: 'layout.3mf' } };
  function el(tag, props = {}, ...children) {
    return {
      tag, ...props, textContent: props.text || '', children, isConnected: true,
      append(child) { this.children.push(child); },
      setAttribute(k, v) { this[k] = v; },
      scrollIntoView() {}, remove() { this.isConnected = false; },
      click() { view.downloads.push(this.href); }
    };
  }
  const row = el('div'), card = el('div');
  card.querySelector = () => row;
  const document = {
    getElementById: id => id === 'cloud-card' ? card : null,
    addEventListener() {}, createElement: tag => el(tag), body: {}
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
      assert.deepEqual(input.args, ['opaque/file.gcode']);
      return { ok: true, json: async () => ({ result: { ok: true, path: input.args[0], name: 'file.gcode' } }) };
    }
  });
  vm.runInContext(read('browser.js'), context);
  vm.runInContext(read('ui/desktop-handoff.js'), context);
  view.toggle = row.children[0];
  view.expand = () => {
    view.toggle.onclick();
    const panel = card.children.at(-1);
    view.layout = panel.children[2].children[0];
    view.gcode = panel.children[3].children[0];
    view.status = panel.children[4];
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
