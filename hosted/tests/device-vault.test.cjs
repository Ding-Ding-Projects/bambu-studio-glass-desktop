// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { EventEmitter, once } = require('node:events');
const { test } = require('node:test');
const { createServer } = require('../server.cjs');

const host = '192.168.84.47';
const serial = '039202612345678';
const fixtureCode = () => randomBytes(5).toString('hex');
const fixturePassword = () => randomBytes(16).toString('hex');

async function localServer(dir, createPrinter) {
  const server = await createServer({ dataDir: dir, printerHosts: host, localAddresses: [], createPrinter });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  let auth = {};
  async function post(route, body, headers = auth) {
    const response = await fetch(origin + route, {
      method: 'POST', headers: { Origin: origin, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
    });
    assert.equal(response.status, 200);
    return { payload: await response.json(), cookie: response.headers.get('set-cookie') };
  }
  return {
    async listStatus() {
      const response = await fetch(origin + '/api/actions', {
        method: 'POST', headers: { Origin: origin, 'content-type': 'application/json', ...auth },
        body: JSON.stringify({ action: 'printer:list', args: [] }),
      });
      return { status: response.status, payload: await response.json() };
    },
    async authenticate(mode, password) {
      const { payload, cookie } = await post('/api/' + mode, { username: 'fixture-owner', password }, {});
      assert.equal(payload.authenticated, true);
      auth = { Cookie: cookie.split(';')[0], 'X-CSRF-Token': payload.csrf };
    },
    async action(action, ...args) {
      return (await post('/api/actions', { action, args })).payload.result;
    },
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

async function isolated(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'glass-device-vault-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

function assertNotReturned(value, credential, ciphertext) {
  const body = JSON.stringify(value);
  assert.equal(body.includes(credential), false);
  if (ciphertext) assert.equal(body.includes(ciphertext), false);
  assert.equal(body.includes('"code"') || body.includes('"accessCode"'), false);
}

test('a new browser session can list, connect and remove the printer saved to host storage', async (t) => {
  const dir = await isolated(t);
  const code = fixtureCode();
  const password = fixturePassword();
  let connects = 0;
  const makePeer = (options) => {
    assert.equal(options.accessCode === code, true);
    assert.equal(options.serial, serial);
    assert.equal(options.host, host);
    const peer = new EventEmitter();
    peer.status = { state: 'IDLE' };
    peer.connect = async () => {
      connects++;
      if (!options.fingerprint) peer.emit('trusted', 'fixture-peer-fingerprint');
    };
    peer.disconnect = () => {};
    return peer;
  };
  const first = await localServer(dir, makePeer);
  const printerFile = path.join(dir, 'printers.json');
  const keyFile = path.join(dir, 'device-key');
  let encrypted;
  try {
    await first.authenticate('register', password);
    const saved = await first.action('printer:add', { host, serial, name: 'Workshop fixture', accessCode: code });
    assert.equal(saved.ok, true);
    assert.equal(saved.printer.id, serial);
    const stored = await fs.readFile(printerFile, 'utf8');
    encrypted = JSON.parse(stored)[0].code;
    assert.equal(stored.includes(code), false);
    assert.equal(Buffer.from(encrypted, 'base64').byteLength > code.length, true);
    assertNotReturned(saved, code, encrypted);
    assert.equal(connects, 0);
    if (process.platform !== 'win32') {
      assert.equal((await fs.stat(printerFile)).mode & 0o777, 0o600);
      assert.equal((await fs.stat(keyFile)).mode & 0o777, 0o600);
    }
  } finally { await first.close(); }

  const second = await localServer(dir, makePeer);
  try {
    await second.authenticate('login', password);
    const listed = await second.action('printer:list');
    assert.equal(listed[0].id, serial);
    assertNotReturned(listed, code, encrypted);
    const connection = await second.action('printer:connect', serial);
    assert.equal(connection.ok, true);
    assert.equal(connects, 1);
    assertNotReturned(connection, code, encrypted);
    assert.equal(JSON.parse(await fs.readFile(printerFile, 'utf8'))[0].fingerprint, 'fixture-peer-fingerprint');
    assert.equal((await second.action('printer:remove', serial)).ok, true);
    assert.deepEqual(JSON.parse(await fs.readFile(printerFile, 'utf8')), []);
    assert.deepEqual(await second.action('printer:list'), []);
    assert.equal((await second.action('printer:connect', serial)).ok, false);
  } finally { await second.close(); }
});

test('a missing or corrupt key cannot overwrite encrypted printers or report a successful change', async (t) => {
  const dir = await isolated(t);
  const server = await localServer(dir, () => assert.fail('No peer should be created with inaccessible storage.'));
  t.after(() => server.close());
  const code = fixtureCode();
  await server.authenticate('register', fixturePassword());
  const printerFile = path.join(dir, 'printers.json');
  const keyFile = path.join(dir, 'device-key');
  assert.equal((await server.action('printer:add', { host, serial, accessCode: code })).ok, true);
  const previous = await fs.readFile(printerFile);
  const original = await fs.readFile(keyFile);
  await fs.rm(keyFile);
  const add = () => server.action('printer:add', { host, serial: '039202612345679', accessCode: fixtureCode() });
  for (const key of [null, Buffer.alloc(1), randomBytes(32)]) {
    if (key) await fs.writeFile(keyFile, key, { mode: 0o600 });
    const refused = await add();
    assert.equal(refused.ok, false);
    assertNotReturned(refused, code);
    assert.equal((await server.action('printer:connect', serial)).ok, false);
    assert.equal((await server.action('printer:remove', serial)).ok, false);
    assert.equal((await fs.readFile(printerFile)).equals(previous), true);
    if (!key) await assert.rejects(fs.access(keyFile), { code: 'ENOENT' });
    else assert.equal((await fs.readFile(keyFile)).equals(key), true);
  }
  await fs.writeFile(keyFile, original, { mode: 0o600 });
  assert.equal((await add()).ok, true);
  assert.equal((await server.action('printer:list')).length, 2);
});

test('invalid printer storage prevents replacing the existing file and creating a new key', async (t) => {
  const dir = await isolated(t);
  const file = path.join(dir, 'printers.json');
  const damaged = Buffer.from('invalid document');
  await fs.writeFile(file, damaged, { mode: 0o600 });
  const server = await localServer(dir);
  t.after(() => server.close());
  await server.authenticate('register', fixturePassword());
  const state = await server.listStatus();
  assert.equal(state.status, 500);
  assert.deepEqual(state.payload, { error: 'The service could not complete the request.' });
  const result = await server.action('printer:add', { host, serial, accessCode: fixtureCode() });
  assert.equal(result.ok, false);
  assert.equal((await fs.readFile(file)).equals(damaged), true);
  await assert.rejects(fs.access(path.join(dir, 'device-key')), { code: 'ENOENT' });
});
