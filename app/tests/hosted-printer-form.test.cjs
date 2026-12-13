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
    addEventListener(key, fn) { this.events[key] = fn; }, append: noop, after: noop, before: noop,
    replaceChildren() { this.textContent = ''; }, setAttribute: noop, querySelectorAll: () => [],
    closest() { return this; }, querySelector() { return this; }, focus: noop, reset: noop,
    get parentElement() { return this; },
  };
}

async function fixture(hosted = true) {
  const elements = new Map();
  const get = (id) => {
    if (!elements.has(id)) elements.set(id, node());
    return elements.get(id);
  };
  const alerts = [];
  let inlineAlert;
  const ui = {
    onShow: noop, addCommand: noop, gcodePath: () => null, problems: { resolve: noop },
    toast: (text, opts) => alerts.push({ text, error: !!opts?.error }),
  };
  const api = { list: async () => [], onUpload: noop, onError: noop, onStatus: noop };
  const Kit = {
    el(tag, props = {}) {
      const element = Object.assign(node(), props, { textContent: props.text || '' });
      if (props.role === 'alert') inlineAlert = element;
      return element;
    },
    dropdown: noop, search: () => ({ el: node() }), confirmTwoKey: async () => true,
  };
  const window = Object.assign(node(), {
    bsg: { hosted, printers: api }, bsgUi: ui, Kit,
    BsgTime: { clock: () => '12:00' }, BsgPrinterModels: require('../ui/lib/printer-models.js'),
  });
  const document = { getElementById: get, querySelector: () => null, dispatchEvent: noop };
  vm.runInNewContext(source, { window, document, CustomEvent: class {} });
  await new Promise((resolve) => setImmediate(resolve));
  const form = get('printer-form');
  const code = get('pf-code');
  let added = false;
  const owner = ui.device.useForm(() => { added = true; }, noop);
  const submit = () => form.events.submit({ preventDefault: noop });
  return { ui, api, inlineAlert, window, owner, code, form, submit, alerts, Kit, added: () => added };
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

test('desktop validation retains its retry behavior', async () => {
  const f = await fixture(false);
  f.code.value = randomUUID();
  f.api.add = async () => ({ ok: false, errors: ['Check the printer address.'] });
  await f.submit();
  assert.ok(f.code.value && !f.added());
  assert.equal(f.window.events.pagehide, undefined);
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
