// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { once } = require('node:events');
const { test } = require('node:test');
const { createServer } = require('../server.cjs');
const collection = require('../api/hosted-glass.postman_collection.json');
const master = require('../../docs/api/glass-http-apis.postman_collection.json');

const variables = Object.fromEntries(collection.variable.map(({ key, value }) => [key, value]));
const requests = new Map(collection.item.flatMap((folder) => folder.item.map((item) => [item.name, item])));
const script = new vm.Script('(function () {\n' + collection.event[0].script.exec.join('\n') + '\n})()');

function prepare(name, overrides = {}) {
  const selected = requests.get(name);
  const local = new Map(Object.entries({ ...variables, ...overrides }));
  let skipped = false;
  script.runInNewContext({
    pm: {
      info: { requestName: name },
      variables: { get: (key) => local.get(key), set: (key, value) => local.set(key, value), unset: (key) => local.delete(key) },
      execution: { skipRequest: () => { skipped = true; } },
    },
  }, { timeout: 500 });
  if (skipped) {
    assert.equal(local.has('glassRequestOrigin'), false);
    return null;
  }
  const replace = (raw) => raw.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    assert.ok(local.has(key), key);
    return local.get(key);
  });
  const request = selected.request;
  assert.equal(selected.protocolProfileBehavior.followRedirects, false);
  return {
    url: replace(request.url),
    method: request.method,
    headers: Object.fromEntries(request.header.map(({ key, value }) => [key, replace(value)])),
    body: request.body && replace(request.body.raw),
  };
}

test('request index preserves both APIs and the default collection only schedules public reads', async () => {
  assert.match(collection.info.schema, /collection\/v2\.1\.0/);
  assert.deepEqual(master.item.map((folder) => folder.item), [[], []]);
  for (const name of ['../../hosted/api/hosted-glass.postman_collection.json', '../../door-monitor/api/door-monitor.postman_collection.json']) {
    assert.ok(master.item.some((folder) => folder.description.includes(name)));
    await fs.access(path.resolve(__dirname, '../../docs/api', name));
  }
  assert.deepEqual([...requests.keys()].filter((name) => prepare(name)), ['Health', 'Session and setup state']);
  assert.ok(prepare('Health').url.startsWith('http://127.0.0.1:'));
  for (const glassBaseUrl of ['https://example.invalid', 'http://192.0.2.42', 'http://127.0.0.1:8080@example.invalid', 'http://127.0.0.1:65536', 'http://127.0.0.1/redirect']) {
    assert.equal(prepare('Health', { glassBaseUrl }), null);
  }
  assert.equal(prepare('Sign in as the owner', { glassAllowLogin: 'true' }), null);
  assert.equal(prepare('Register the first owner', { glassAllowRegistration: 'true', glassUsername: 'owner', glassPassword: 'short' }), null);
  assert.equal(prepare('Sign out of this instance', { glassAllowWrites: 'true' }), null);
  assert.equal(prepare('Download a known fixture', { glassAuthenticatedReads: 'true', glassFileRef: '../../etc/passwd' }), null);
  assert.doesNotMatch(JSON.stringify(collection), /printer:send|monitor:queue|cloud:|preinstall|child_process/);
  for (const key of ['glassUsername', 'glassPassword', 'glassCsrf']) assert.equal(Object.hasOwn(variables, key), false);
});

test('the collection exercises only the isolated local hosted service when enabled', { timeout: 12000 }, async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'glass-collection-test-'));
  const server = await createServer({ dataDir: dir, slicer: {
    state: async () => ({ available: true, mode: 'full', plateProtocol: 1 }),
    profiles: async ({ vendor }) => ({ ok: true, vendor, printers: ['Fixture printer'] }),
  } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dir, { recursive: true, force: true });
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const sent = [];
  let cookie = '';
  const values = { glassBaseUrl: base };
  async function send(name, override = {}) {
    const ready = prepare(name, { ...values, ...override });
    if (!ready) return null;
    const { url, ...request } = ready;
    assert.equal(new URL(url).origin, base);
    sent.push([request.method, url]);
    return fetch(url, { ...request, redirect: 'manual', headers: { ...request.headers, ...(cookie && { Cookie: cookie }) } });
  }
  for (const name of requests.keys()) {
    const response = await send(name);
    if (response) assert.equal(response.status, 200);
  }
  assert.deepEqual(sent.map(([method, url]) => [method, new URL(url).pathname]), [['GET', '/healthz'], ['GET', '/api/session']]);
  const account = { glassUsername: 'fixture', glassPassword: 'fixture-test-password' };
  const first = await send('Register the first owner', { ...account, glassAllowRegistration: 'true' });
  assert.equal(first.status, 200);
  assert.equal((await send('Register the first owner', { ...account, glassAllowRegistration: 'true' })).status, 409);
  const login = await send('Sign in as the owner', { ...account, glassAllowLogin: 'true' });
  assert.equal(login.status, 200);
  cookie = login.headers.get('set-cookie').split(';')[0];
  const current = await send('Session and setup state');
  values.glassCsrf = (await current.json()).csrf;
  values.glassAuthenticatedReads = 'true';
  assert.equal((await send('Owner-only session check')).status, 204);
  assert.equal((await (await send('Read engine and selection state')).json()).result.mode, 'full');
  assert.deepEqual((await (await send('List slicing profiles')).json()).result.printers, ['Fixture printer']);
  assert.equal((await send('Read printer preset settings', { glassProfileName: 'Fixture "printer"' })).status, 200);
  assert.equal((await send('Save a new empty plate layout', { glassAllowWrites: 'true' })).status, 200);
  const write = { glassAllowWrites: 'true', glassUploadName: 'fixture.txt', glassUploadText: 'local fixture bytes' };
  assert.equal((await send('Upload a small text fixture', { ...write, glassCsrf: 'a'.repeat(64) })).status, 403);
  const uploaded = await send('Upload a small text fixture', write);
  assert.equal(uploaded.status, 201);
  const { path: reference } = await uploaded.json();
  const result = await send('Download a known fixture', { glassFileRef: reference });
  assert.equal(await result.text(), write.glassUploadText);
  const events = await send('Observe authenticated events', { glassAllowEvents: 'true' });
  assert.match(events.headers.get('content-type'), /^text\/event-stream/);
  const reader = events.body.getReader();
  assert.match(Buffer.from((await reader.read()).value).toString(), /connected/);
  await reader.cancel();
  assert.equal((await send('Sign out of this instance', { glassAllowWrites: 'true' })).status, 204);
  assert.equal((await send('Owner-only session check')).status, 401);
});
