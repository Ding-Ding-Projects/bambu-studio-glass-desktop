// Hosted setup controller tests use only synthetic fields and an in-memory store.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const BsgFirstStart = require('../ui/lib/firststart.js');
const Prefs = require('../ui/lib/prefs.js');
const BsgMatch = require('../ui/lib/match.js');
const script = fs.readFileSync(path.join(__dirname, '../ui/firststart.js'), 'utf8');
const key = 'glass-first-start-v1';

test('hosted drafts restore only recognized language, progress and models, never consent or a network choice', () => {
  const draft = { step: 'ready', owned: ['other', 'invalid', 'h2c', 'h2c'], accepted: true, language: 'both', network: 'plugin' };
  const session = BsgFirstStart.hostedStart(draft);
  assert.deepEqual(session, {
    at: 1, resume: 3, language: 'both',
    answers: { owned: ['other', 'h2c'], region: 'US', accepted: false, network: 'lan' }
  });
  assert.deepEqual(BsgFirstStart.hostedSettings(session.answers, 'both'), []);
  const settings = BsgFirstStart.hostedSettings({ ...session.answers, accepted: true }, 'both');
  assert.deepEqual(settings.at(-1), ['firstStartDone', true]);
  for (const [name, value] of settings) assert.ok(Prefs.validate(name, value).ok);
  assert.deepEqual(BsgFirstStart.hostedDraft({ step: 'invalid', language: 'xx', owned: null }),
    { step: 'welcome', language: 'en', owned: [] });
});

async function launch(store = new Map()) {
  const session = { changes: [], calls: [], store, logoutOk: true };
  function el(tag, props = {}, ...children) {
    const events = {};
    return {
      tag, ...props, children: [], style: {}, classList: { toggle() {} },
      append(...nodes) {
        for (const n of nodes.flat()) if (n) {
          if (typeof n === 'object') n.parentNode = this;
          this.children.push(n);
        }
        return this;
      },
      set textContent(text) { this.children = []; this.text = text; },
      setAttribute(k, v) { this[k] = v; },
      addEventListener(name, fn) { events[name] = fn; },
      change() { events.change(); },
      remove() { this.parentNode.children = this.parentNode.children.filter(n => n !== this); },
      focus() { session.focus = this; },
      querySelector(selector) {
        return find(n => n.tag === selector || (n.dataset?.id && selector === '[data-id="' + n.dataset.id + '"]'), this);
      },
      click() {
        if (this.tag === 'input' && this.type === 'file') {
          if (!session.file) return this.oncancel();
          this.files = [session.file];
          return this.onchange();
        }
        if (!this.disabled) return this.onclick();
      }
    }.append(...children);
  }
  const body = el('body');
  function find(testNode, node = body) {
    if (testNode(node)) return node;
    for (const child of node.children) {
      if (typeof child !== 'object') continue;
      const match = find(testNode, child);
      if (match) return match;
    }
  }
  const prefs = Prefs.defaults();
  const bsg = {
    hosted: true,
    logout: async () => { session.calls.push('logout'); return { ok: session.logoutOk }; },
    dropped: async file => { session.calls.push('upload'); return { path: file.name }; }
  };
  const bsgUi = {
    prefs: () => prefs, ready: Promise.resolve(prefs), prefState: () => ({}),
    cloud: { ready: Promise.resolve(), state: () => ({ available: false, termsDeclined: true }) },
    setPref: async (k, v) => {
      session.changes.push(k);
      if (session.fail === k) return { ok: false };
      prefs[k] = v;
      return { ok: true };
    },
    preparePanel: { ready: Promise.resolve(), mode: () => 'full', firstPrinter: async owned => session.calls.push('preset:' + owned[0]) },
    addCommand() {}, showWorkspace: name => session.calls.push(name),
    openFile: (kind, p) => session.calls.push(kind + ':' + p),
    device: { openAdd: () => session.calls.push('add') }
  };
  const Kit = {
    el, icon: name => el('svg', { name }), closePop() {}, toast() {}, celebrate() {},
    dialog: async () => true, search: () => ({ el: el('input'), matcher: () => BsgMatch.makeMatcher('') })
  };
  const document = { activeElement: null, body, getElementById: () => null, querySelector: () => null };
  const localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
  vm.runInNewContext(script, { document, localStorage, navigator: { language: 'en' }, window: { bsg, bsgUi, Kit, BsgFirstStart, BsgMatch } });
  await new Promise(resolve => setImmediate(resolve));
  session.byId = id => find(n => n.id === id);
  session.step = () => find(n => n.dataset?.step)?.dataset.step;
  session.next = () => session.byId('fs-next').click();
  session.back = () => find(n => n.class === 'g-btn is-text' && n.id !== 'fs-quit').click();
  session.tick = () => {
    const tick = session.byId('fs-accept');
    assert.equal(tick.checked, false);
    tick.checked = true;
    tick.change();
  };
  session.choose = id => find(n => n.dataset?.id === id).click();
  return session;
}

test('Back and resume preserve printer choices, but resume returns to the terms unchecked', async () => {
  const first = await launch();
  assert.equal(first.step(), 'welcome');
  first.next();
  first.next();
  assert.equal(first.step(), 'terms');
  first.tick();
  first.next();
  first.choose('h2c');
  first.next();
  first.back();
  assert.equal(first.step(), 'printers');
  first.next();
  await first.byId('fs-quit').click();
  assert.deepEqual(first.calls, ['logout']);
  assert.deepEqual(first.changes, []);
  assert.deepEqual(JSON.parse(first.store.get(key)), { step: 'ready', language: 'en', owned: ['h2c'] });
  const again = await launch(first.store);
  assert.equal(again.step(), 'terms');
  again.tick();
  again.next();
  assert.equal(again.step(), 'ready');
  await again.byId('fs-add-printer').click();
  assert.deepEqual(again.calls, ['preset:h2c', 'add']);
  assert.equal(again.changes.at(-1), 'firstStartDone');
  assert.equal(again.store.has(key), false);
});

test('a cancelled upload, oversized model and failed save keep setup open for retry', async () => {
  const session = await launch();
  session.next(); session.tick(); session.next(); session.next();
  const model = session.byId('fs-open-model');
  await model.click();
  session.file = { name: 'model.stl', size: 64 * 1024 * 1024 + 1 };
  await model.click();
  assert.deepEqual(session.changes, []);
  assert.deepEqual(session.calls, []);
  session.fail = 'ownedPrinters';
  await session.next();
  assert.equal(session.step(), 'ready');
  assert.equal(session.changes.includes('firstStartDone'), false);
  session.fail = null;
  session.file.size = 100;
  await model.click();
  assert.deepEqual(session.calls, ['upload', 'model:model.stl']);
  assert.equal(session.step(), undefined);
});

test('hosted terms can be declined by signing out, and an unsuccessful sign-out remains actionable', async () => {
  const session = await launch(new Map([['glass-access-language', 'zh-HK']]));
  session.next();
  session.logoutOk = false;
  await session.byId('fs-quit').click();
  assert.equal(session.byId('fs-quit').disabled, false);
  assert.equal(session.byId('fs-next').disabled, true);
  assert.equal(JSON.parse(session.store.get(key)).language, 'yue');
  assert.deepEqual(session.changes, []);
});
