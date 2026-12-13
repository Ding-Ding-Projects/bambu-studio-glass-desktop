// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const { test } = require('node:test');
const { createServer } = require('../server.cjs');

async function fixture(t, options = {}) {
  const dataDir = options.dataDir || await fs.mkdtemp(path.join(os.tmpdir(), 'glass-session-test-'));
  const server = await createServer({ ...options, dataDir });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    if (!options.dataDir) await fs.rm(dataDir, { recursive: true, force: true });
  });
  const url = 'http://127.0.0.1:' + server.address().port;
  const post = (route, body, headers, type = 'application/json') => fetch(url + route, {
    method: 'POST', headers: { Origin: url, 'Content-Type': type, ...headers },
    body: body === undefined ? undefined : type === 'application/json' ? JSON.stringify(body) : body,
  });
  const action = (headers, name, ...args) => post('/api/actions', { action: name, args }, headers);
  async function sign(action, username = 'owner') {
    const response = await post('/api/' + action, { username, password: 'fixture-session-password' });
    assert.equal(response.status, 200);
    return { Cookie: response.headers.get('set-cookie').split(';')[0], 'X-CSRF-Token': (await response.json()).csrf };
  }
  async function partial(route, initial, headers, type = 'application/json') {
    const arrived = once(server, 'request');
    const req = http.request(url + route, {
      method: 'POST', headers: { Origin: url, 'Content-Type': type, 'Transfer-Encoding': 'chunked', ...headers },
    });
    const result = new Promise((resolve, reject) => {
      req.once('response', (res) => {
        res.resume();
        res.once('end', () => resolve(res.statusCode));
        res.once('error', reject);
      });
      req.once('error', reject);
    });
    result.catch(() => {});
    req.write(initial);
    await arrived;
    return { end: (content) => req.end(content), abandon: () => req.destroy(), result };
  }
  return { url, post, action, sign, partial, dataDir };
}

async function until(predicate) {
  for (let count = 0; count < 80; count++) {
    if (await predicate()) return;
    await delay(10);
  }
  assert.fail('The abandoned upload reservation was not released.');
}

test('logout during undispatched JSON rejects the old session without mutating preferences', async (t) => {
  const api = await fixture(t);
  const old = await api.sign('register');
  const work = await api.partial('/api/actions', '{"action":"prefs:set",', old);
  assert.equal((await api.post('/api/logout', undefined, old)).status, 204);
  const current = await api.sign('login');
  work.end('"args":["previewAfterSlice",false]}');
  assert.equal(await work.result, 401);
  const { result } = await (await api.action(current, 'prefs:get')).json();
  assert.equal(result.values.previewAfterSlice, true);
  assert.equal((await api.action(current, 'prefs:set', 'previewAfterSlice', false)).status, 200);
});

test('revoked and disconnected upload requests release their files and both slots', async (t) => {
  const api = await fixture(t);
  const credentials = await api.sign('register');
  const files = path.join(api.dataDir, 'files');
  const count = async () => (await fs.readdir(files)).length;
  const interrupted = await api.partial('/api/files?name=abandoned.txt', 'abandoned', credentials, 'application/octet-stream');
  const revoked = await api.partial('/api/files?name=revoked.txt', 'revoked', credentials, 'application/octet-stream');
  await until(async () => await count() === 2);
  interrupted.abandon();
  await assert.rejects(interrupted.result);
  await until(async () => await count() === 1);
  assert.equal((await api.post('/api/logout', undefined, credentials)).status, 204);
  assert.equal(await revoked.result, 401);
  await until(async () => await count() === 0);
  const next = await api.sign('login');
  const started = await Promise.all([
    api.post('/api/files?name=one.txt', 'one', next, 'application/octet-stream'),
    api.post('/api/files?name=two.txt', 'two', next, 'application/octet-stream'),
  ]);
  assert.deepEqual(started.map((response) => response.status), [201, 201]);
});

test('an expired session cannot publish a file received before the final check', async (t) => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const api = await fixture(t);
  const old = await api.sign('register');
  const work = await api.partial('/api/files?name=expired.txt', 'part', old, 'application/octet-stream');
  now += 12 * 60 * 60 * 1000 + 1;
  work.end('done');
  assert.equal(await work.result, 401);
  await until(async () => (await fs.readdir(path.join(api.dataDir, 'files'))).length === 0);
});

test('an action already dispatched can settle after sign-out', async (t) => {
  let started, settle;
  const accepted = new Promise((resolve) => { started = resolve; });
  const result = new Promise((resolve) => { settle = resolve; });
  const api = await fixture(t, { discover: { list: () => { started(); return result; } } });
  const credentials = await api.sign('register');
  const response = api.action(credentials, 'discover:list', {});
  await accepted;
  try { assert.equal((await api.post('/api/logout', undefined, credentials)).status, 204); }
  finally { settle({ state: 'fixture-complete' }); }
  assert.deepEqual(await (await response).json(), { result: { state: 'fixture-complete' } });
});

test('same-host instances register and sign out independently using distinct persistent cookie names', async (t) => {
  const first = await fixture(t);
  const second = await fixture(t);
  const a = await first.sign('register', 'first-owner');
  const b = await second.sign('register', 'second-owner');
  const cookieName = (headers) => headers.Cookie.split('=')[0];
  assert.match(cookieName(a), /^bsgsid_[a-f0-9]{32}$/);
  assert.match(cookieName(b), /^bsgsid_[a-f0-9]{32}$/);
  assert.notEqual(cookieName(a), cookieName(b));
  const requestOwner = (api, Cookie) => fetch(api.url + '/api/session/owner', { headers: { Cookie } });
  const browserCookies = a.Cookie + '; ' + b.Cookie;
  assert.equal((await requestOwner(first, browserCookies)).status, 204);
  assert.equal((await requestOwner(second, browserCookies)).status, 204);
  assert.equal((await requestOwner(first, b.Cookie)).status, 401);
  assert.equal((await requestOwner(second, a.Cookie)).status, 401);
  const legacy = 'bsgsid=' + a.Cookie.split('=')[1];
  assert.equal((await requestOwner(first, legacy)).status, 401);
  const logout = await first.post('/api/logout', undefined, { ...a, Cookie: browserCookies });
  assert.equal(logout.status, 204);
  assert.equal(logout.headers.get('set-cookie').split('=')[0], cookieName(a));
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await requestOwner(first, browserCookies)).status, 401);
  assert.equal((await requestOwner(second, browserCookies)).status, 204);

  const reopened = await fixture(t, { dataDir: first.dataDir });
  assert.equal((await requestOwner(reopened, browserCookies)).status, 401);
  assert.equal((await reopened.post('/api/register', { username: 'third', password: 'fixture-session-password' })).status, 409);
  const newSession = await reopened.sign('login', 'first-owner');
  assert.equal(cookieName(newSession), cookieName(a));
  assert.notEqual(newSession.Cookie, a.Cookie);
  assert.equal((await requestOwner(reopened, newSession.Cookie)).status, 204);
});
