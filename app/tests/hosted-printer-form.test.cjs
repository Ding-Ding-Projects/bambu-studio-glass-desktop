// Run the shared Device and Quick add handlers offline with synthetic responses.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');
const W = require('../ui/lib/wording.js');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', 'ui', file), 'utf8');
const source = read('device.js');
const noop = () => {};
const first = { id: 'one', name: 'Bench', host: '192.0.2.1', serial: 'one' };
const next = { ...first, id: 'two', serial: 'two' };

function node() {
  return {
    isConnected: true, textContent: '', value: '', dataset: {}, elements: [], events: {},
    classList: { add: noop, remove: noop, toggle: noop }, style: { setProperty: noop },
    addEventListener(key, fn) { this.events[key] = fn; }, removeEventListener: noop, replaceWith: noop, append: noop, after: noop, before: noop,
    replaceChildren() { this.textContent = ''; }, setAttribute(key, v) { this[key] = v; }, querySelectorAll: () => [],
    closest() { return this; }, querySelector() { return this; }, focus: noop, reset: noop,
    get parentElement() { return this; },
  };
}

async function fixture(hosted = true, initialList = async () => []) {
  const elements = new Map();
  const get = (id) => {
    if (!elements.has(id)) elements.set(id, Object.assign(node(), { id }));
    return elements.get(id);
  };
  const alerts = [];
  let inlineAlert, toggle;
  const ui = {
    onShow: noop, addCommand: noop, gcodePath: () => null, problems: { resolve: noop },
    toast: (text, opts) => alerts.push({ text, error: !!opts?.error }),
  };
  const api = { list: initialList, onUpload: noop, onError: noop, onStatus: noop };
  const Kit = {
    icon: noop,
    el(tag, props = {}) {
      const element = Object.assign(node(), props, { textContent: props.text || '' });
      if (props.class === 'g-pf-error') inlineAlert = element;
      if (props.id === 'pf-code-toggle') toggle = element;
      return element;
    },
    dropdown: noop, search: () => ({ el: node() }), confirmTwoKey: async () => true,
  };
  const window = Object.assign(node(), {
    bsg: { hosted, printers: api }, bsgUi: ui, Kit,
    BsgTime: { clock: () => '12:00' }, BsgPrinterModels: require('../ui/lib/printer-models.js'), BsgSend: require('../ui/lib/sendprint.js'), BsgLiveChart: require('../ui/lib/livechart.js'),
  });
  const document = { getElementById: get, querySelector: () => null, dispatchEvent: noop, addEventListener: noop, removeEventListener: noop };
  vm.runInNewContext(read('password-field.js'), { window, document });
  vm.runInNewContext(source, { window, document, CustomEvent: class {} });
  await new Promise((resolve) => setImmediate(resolve));
  const form = get('printer-form');
  const code = get('pf-code');
  let added = false;
  const owner = ui.device.useForm(() => { added = true; }, noop);
  const submit = () => form.events.submit({ preventDefault: noop });
  return { ui, api, inlineAlert, toggle, window, owner, code, form, submit, alerts, Kit, added: () => added };
}

test('the password field discourages browser persistence and never goes to a client store', () => {
  const input = read('index.html').match(/<input[^>]*id="pf-code"[^>]*>/)[0];
  for (const attr of ['type="password"', 'autocomplete="off"', 'autocorrect="off"', 'autocapitalize="none"', 'spellcheck="false"']) {
    assert.ok(input.includes(attr));
  }
  assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB|document\.cookie|console\./);
});

test('hosted submit clears synchronously and waits for both save and list confirmation', async () => {
  const f = await fixture();
  const answer = Promise.withResolvers();
  const list = Promise.withResolvers();
  const value = randomUUID();
  let received = false;
  f.api.add = (data) => { received = data.accessCode === value; return answer.promise; };
  f.api.list = () => list.promise;
  f.code.value = value;
  const work = f.submit();
  assert.ok(received && !f.code.value && !f.added() && !f.alerts.length);
  answer.resolve({ ok: true, printer: first });
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(!f.added() && !f.alerts.length);
  list.resolve([first]);
  await work;
  assert.ok(f.added() && !f.owner.saving && !f.code.value);
  assert.ok(f.alerts.length === 1 && f.alerts[0].text.includes('encrypted') && !f.alerts[0].text.includes(value));
});

test('hosted save rejection, transport errors and failed readback cannot report success or reflect input', async () => {
  const f = await fixture();
  const value = randomUUID();
  for (const reply of [() => ({ ok: false, errors: [value] }), () => { throw new Error(value); },
    () => ({ ok: true, printer: first }), () => ({ ok: 'yes', printer: first })]) {
    f.code.value = value;
    f.api.add = reply;
    await f.submit();
    assert.ok(!f.code.value && !f.added() && !f.owner.saving && !f.alerts.length);
    assert.ok(f.inlineAlert.textContent && !f.inlineAlert.textContent.includes(value));
  }
});

test('a missing approval gives fixed guidance without echoing additional server text', async () => {
  const f = await fixture();
  const value = randomUUID();
  f.code.value = value;
  f.api.add = async () => ({ ok: false, errors: ['Approve the exact printer IP in Approved devices on Device.', value] });
  await f.submit();
  assert.ok(!f.code.value && f.inlineAlert.textContent.includes('Approved devices') && !f.inlineAlert.textContent.includes(value));
});

test('validation, page exit, and dismissing the shared hosted form all discard input', async () => {
  const f = await fixture();
  for (const clear of [f.form.events.invalid, f.window.events.pagehide, () => f.owner.release()]) {
    f.code.value = randomUUID();
    clear();
    assert.ok(!f.code.value);
  }
  assert.ok(!f.added() && !f.alerts.length);
});

test('removal needs server acknowledgement and disappearance from Device, including partial bulk failures', async () => {
  const f = await fixture();
  f.api.add = async () => ({ ok: true, printer: first });
  f.api.list = async () => [first, next];
  await f.submit();
  f.alerts.length = 0;
  f.Kit.confirmTwoKey = async () => false;
  let calls = 0;
  f.api.remove = async () => { calls++; return { ok: false }; };
  await f.ui.device.remove();
  assert.equal(calls, 0);
  f.Kit.confirmTwoKey = async () => true;
  await f.ui.device.remove();
  assert.ok(f.alerts.pop().error);
  f.api.remove = async () => ({ ok: true });
  await f.ui.device.remove();
  assert.ok(f.alerts.pop().error);
  f.api.remove = async (id) => ({ ok: id === first.id });
  f.api.list = async () => [next];
  assert.equal(await f.ui.forgetPrinters(), false);
  assert.equal(f.ui.printers().list.length, 1);
  f.api.remove = async () => ({ ok: true });
  f.api.list = async () => [];
  await f.ui.device.remove();
  assert.ok(f.alerts.length === 1 && !f.alerts[0].error && f.alerts[0].text.includes('encrypted'));
});

test('lost removal acknowledgement or malformed lists never become success', async () => {
  const f = await fixture();
  f.api.add = async () => ({ ok: true, printer: first });
  f.api.list = async () => [first];
  await f.submit();
  f.alerts.length = 0;
  const value = randomUUID();
  f.api.remove = async () => { throw new Error(value); };
  await f.ui.device.remove();
  f.api.remove = async () => ({ ok: true });
  f.api.list = async () => ({ ok: false, error: value });
  await f.ui.device.remove();
  assert.ok(f.alerts.length === 2 && f.alerts.every((a) => a.error && !a.text.includes(value)));
  assert.equal(f.ui.printers().list.length, 1);
});

for (const hosted of [false, true]) {
  test((hosted ? 'hosted' : 'desktop') + ' retry requires fresh input and visibility resets on every exit', async () => {
    const f = await fixture(hosted);
    assert.equal(f.code.type, 'password');
    assert.equal(f.toggle.type, 'button');
    assert.equal(f.toggle['aria-controls'], f.code.id);
    const sample = randomUUID();
    f.api.add = (payload) => {
      assert.ok(!f.code.value && f.code.type === 'password');
      return { ok: false, errors: [sample] };
    };
    for (const exit of [f.submit, f.form.events.invalid, f.window.events.pagehide, () => f.owner.release()]) {
      f.code.value = sample;
      f.toggle.events.click();
      assert.equal(f.code.type, 'text');
      assert.equal(f.toggle['aria-label'], 'Hide printer access code');
      f.toggle.events.click();
      assert.ok(f.code.value === sample && f.code.type === 'password');
      f.toggle.events.click();
      await exit();
      assert.ok(!f.code.value && !f.added() && !f.inlineAlert.textContent.includes(sample));
      assert.equal(f.code.type, 'password');
      assert.equal(f.toggle['aria-label'], 'Show printer access code');
      assert.equal(f.toggle['aria-pressed'], 'false');
    }
  });
}

test('a rejected list is unavailable, even if a removal request succeeded', async () => {
  const f = await fixture(false, async () => { throw new Error('Unreadable'); });
  assert.equal(f.ui.printers().available, false);
  assert.equal(await f.ui.forgetPrinters(), false);
  f.api.list = async () => [first];
  f.api.add = async () => ({ ok: true, printer: first });
  await f.submit();
  assert.equal(f.ui.printers().available, true);
  f.api.remove = async () => ({ ok: true });
  f.api.list = async () => { throw new Error('Unreadable'); };
  assert.equal(await f.ui.forgetPrinters(), false);
  assert.equal(f.ui.printers().available, false);
  assert.equal(f.ui.printers().list.length, 1);
  assert.match(read('preferences.js'), /snapshot\.available === false/);
});

test('hosted storage and removal messages render in English, Cantonese and bilingual modes', () => {
  const { words } = W.load(JSON.parse(read('i18n/yue-HK.json')));
  for (const en of ['The host encrypts and stores the access code. This browser clears the field when you submit or close the form.',
    'Printer saved. The host keeps the encrypted access code.', 'The host removed the printer and its encrypted access code.',
    'The host did not confirm removal. Check Device before trying again.',
    'The host did not confirm every removal. Check the remaining printers on Device.']) {
    assert.equal(W.show(words, en, 'en').text, en);
    assert.match(W.show(words, en, 'yue').text, /[㐀-鿿]/);
    const both = W.show(words, en, 'both', 'under').text;
    assert.ok(both.includes(en) && /[㐀-鿿]/.test(both));
  }
});

test('every visibility action is translated, keyboard accessible and scoped to its own field', () => {
  const html = read('index.html');
  const { words } = W.load(JSON.parse(read('i18n/yue-HK.json')));
  const helper = read('password-field.js');
  assert.match(helper, /type: 'button'/);
  assert.match(helper, /'aria-controls': input.id/);
  assert.match(helper, /'focusout'/);
  assert.match(helper, /'visibilitychange'/);
  assert.match(read('mobile-devices.css'), /\.g-private-toggle\.g-btn\s*\{[^}]*min-height: 48px/);
  for (const file of ['device.js', 'doorcards.js', 'comfort.js']) {
    assert.ok(html.indexOf('src="password-field.js"') > 0);
    assert.ok(html.indexOf('src="password-field.js"') < html.indexOf('src="' + file + '"'));
    const js = read(file);
    for (const m of js.matchAll(/(?:show|hide): '([^']+)'/g)) {
      assert.match(W.show(words, m[1], 'yue').text, /[㐀-鿿]/);
      assert.match(W.show(words, m[1], 'both', 'under').text, /[㐀-鿿]/);
    }
  }
});

test('door monitor changes require both entries and release both on cancellation or submission', () => {
  const js = read('doorcards.js');
  assert.match(js, /monitorField\.take\(\)/);
  assert.match(js, /ok && first\.input\.value === second\.input\.value/);
  assert.match(js, /first\.release\(\);\s+second\.release\(\);\s+if \(!ok\) return;/);
  assert.ok(js.indexOf('if (!matching)') < js.indexOf('await monitor.setPassword('));
  const comfort = read('comfort.js');
  assert.ok(comfort.indexOf('if (a.value !== b.value)') < comfort.indexOf('digest(first.take(), salt)'));
  assert.match(comfort, /digest\(unlock\.take\(\), s.lock.salt\)/);
  assert.match(comfort, /first\?\.release\(\); repeat\?\.release\(\)/);
  assert.match(comfort, /unlock\?\.release\(\)/);
});
