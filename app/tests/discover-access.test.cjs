// Exercise the sign-in controller without a browser profile or a real account.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');
const source = path.join(__dirname, '../../hosted/ui');
const script = fs.readFileSync(path.join(source, 'access.js'), 'utf8');
const markup = fs.readFileSync(path.join(source, 'index.html'), 'utf8');

async function render(session, answers = []) {
  const element = () => ({ textContent: '', value: '', focus() {}, setAttribute(name, value) { this[name] = value; },
    setSelectionRange() {} });
  const fields = Object.fromEntries(Array.from(markup.matchAll(/id="([^"]+)"/g), m => [m[1], element()]));
  const username = Object.assign(element(), { value: 'Test.User' });
  const password = fields.password || element();
  const form = { elements: { username, password }, querySelector: () => ({}) };
  const requests = [], redirects = [], storage = new Map();
  const context = {
    AbortSignal, AbortController, navigator: { language: 'en' }, window: { addEventListener() {} },
    setTimeout: () => 0, clearTimeout() {},
    localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) },
    location: { replace: url => redirects.push(url) },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    document: { body: { dataset: {}, classList: { toggle() {} } }, documentElement: {},
      getElementById: id => fields[id], querySelector: () => form, addEventListener() {} },
    fetch: async (url, options) => {
      requests.push(url);
      if (url === '/api/session') return { ok: true, json: async () => session };
      assert.equal(options.method, 'POST');
      assert.equal(options.redirect, 'error');
      const status = answers.shift();
      return { status, ok: status === 200 };
    }
  };
  vm.runInNewContext(script, context);
  await new Promise(resolve => setImmediate(resolve));
  const submit = async () => {
    password.value = randomUUID();
    if (fields.confirmPassword && fields.confirmPassword.required) fields.confirmPassword.value = password.value;
    username.value = 'Test.User';
    await form.onsubmit({ preventDefault() {} });
    assert.equal(password.value, '');
  };
  return { fields, form, submit, password, requests, redirects, storage };
}

test('first owner setup switches to sign-in after a simultaneous registration', async () => {
  const view = await render({ setupRequired: true }, [409, 200]);
  assert.equal(view.form.hidden, false);
  assert.equal(view.password.autocomplete, 'new-password');
  assert.match(view.fields.description.textContent, /first account becomes the owner/i);
  await view.submit();
  assert.equal(view.password.autocomplete, 'current-password');
  assert.match(view.fields.status.textContent, /owner already exists/);
  assert.deepEqual(view.redirects, []);
  await view.submit();
  assert.deepEqual(view.requests, ['/api/session', '/api/register', '/api/login']);
  assert.deepEqual(view.redirects, ['/']);
  assert.equal(view.storage.size, 0);
});

test('sign-in keeps only the language preference and presents a localized cooldown', async () => {
  const view = await render({ setupRequired: false }, [429]);
  view.fields.language.value = 'both';
  view.fields.language.onchange();
  await view.submit();
  assert.match(view.fields.status.textContent, /Too many attempts.*嘗試次數太多/);
  assert.deepEqual([...view.storage], [['glass-access-language', 'both']]);
  assert.deepEqual(view.redirects, []);
  assert.deepEqual(view.requests, ['/api/session', '/api/login']);
});

test('an existing session returns directly to the workspace', async () => {
  const view = await render({ authenticated: true });
  assert.deepEqual(view.redirects, ['/']);
  assert.deepEqual(view.requests, ['/api/session']);
});
