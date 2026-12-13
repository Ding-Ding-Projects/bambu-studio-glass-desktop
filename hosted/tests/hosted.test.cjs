// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { once } = require('node:events');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { createServer } = require('../server.cjs');

test('first registration can be restricted to the selected LAN client and ignores forwarded headers', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'glass-first-owner-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const input = { username: 'workspace', password: require('node:crypto').randomUUID() };
  for (const setupClient of ['8.8.8.8', '0.0.0.0', '192.168.1.999', '192.168.1.5,192.168.1.6']) {
    await assert.rejects(createServer({ dataDir: dir, setupClient }), /private IPv4/);
  }
  const withClient = async (setupClient, check) => {
    const server = await createServer({ dataDir: dir, setupClient });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const origin = 'http://127.0.0.1:' + server.address().port;
      const headers = { Origin: origin, 'X-Forwarded-For': setupClient, 'Content-Type': 'application/json' };
      const state = await (await fetch(origin + '/api/session', { headers })).json();
      const post = route => fetch(origin + route, { method: 'POST', headers, body: JSON.stringify(input) });
      await check(state, post);
    } finally {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  };
  await withClient('192.168.1.8', async (state, post) => {
    assert.equal(state.setupRestricted, true);
    assert.equal((await post('/api/register')).status, 403);
  });
  await withClient('127.0.0.1', async (state, post) => {
    assert.equal(state.setupRequired, true);
    assert.equal((await post('/api/register')).status, 200);
  });
  await withClient('192.168.1.8', async (state, post) => {
    assert.equal(state.setupRequired, false);
    assert.equal(state.setupRestricted, undefined);
    assert.equal((await post('/api/login')).status, 200);
  });
});

test('hosted owner, authenticated workspace, isolated files and CSRF enforcement', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'glass-host-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const fixture = path.join(dir, 'ui');
  await fs.mkdir(fixture);
  const handoffFiles = ['desktop-handoff.js', 'desktop-handoff.css'];
  for (const file of handoffFiles) await fs.copyFile(path.join(__dirname, '../ui', file), path.join(fixture, file));
  await fs.writeFile(path.join(fixture, 'index.html'), '<head></head><body>Sign in</body>');
  const server = await createServer({ dataDir: path.join(dir, 'data'), authUi: fixture });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const get = (route, headers) => fetch(origin + route, { headers, redirect: 'manual' });
  function post(route, payload, headers = {}, contentType = 'application/json') {
    return fetch(origin + route, {
      method: 'POST',
      headers: { 'Content-Type': contentType, Origin: origin, ...headers },
      body: contentType === 'application/json' ? JSON.stringify(payload) : payload,
    });
  }
  assert.deepEqual(await (await get('/healthz')).json(), { status: 'ok' });
  assert.equal((await get('/')).headers.get('Location'), '/sign-in');
  assert.equal((await get('/host-api.js')).status, 401);
  assert.equal((await get('/api/session/owner')).status, 401);
  for (const file of handoffFiles) assert.equal((await get('/host-ui/' + file)).status, 401);
  const manifest = await get('/glass.webmanifest');
  assert.equal(manifest.headers.get('content-type'), 'application/manifest+json');
  for (const icon of (await manifest.json()).icons) assert.equal((await get('/' + icon.src)).status, 200);
  assert.equal((await get('/brand/not-an-icon.png')).status, 401);
  assert.equal((await get('/sign-in')).status, 200);
  const setup = await (await get('/api/session')).json();
  assert.deepEqual(setup, { authenticated: false, setupRequired: true });
  const input = { username: 'owner', password: 'dummy-owner-password' };
  assert.equal((await post('/api/register', input, { Origin: 'https://foreign.example' })).status, 403);
  const attempts = await Promise.all([post('/api/register', input), post('/api/register', input)]);
  assert.deepEqual(attempts.map((response) => response.status).sort(), [200, 409]);
  const accepted = attempts.find((response) => response.status === 200);
  const session = await accepted.json();
  const setCookie = accepted.headers.get('Set-Cookie');
  assert.match(setCookie, /HttpOnly; SameSite=Strict/);
  assert.equal(Object.keys(session).sort().join(','), 'authenticated,csrf,setupRequired');
  const Cookie = setCookie.split(';')[0];
  const headers = { Cookie, 'X-CSRF-Token': session.csrf };
  const ownerCheck = await get('/api/session/owner', { Cookie });
  assert.equal(ownerCheck.status, 204);
  assert.equal(await ownerCheck.text(), '');
  const app = await get('/', headers);
  assert.equal(app.status, 200);
  const html = await app.text();
  assert.match(html, /<script src="\/host-api\.js"><\/script>/);
  for (const file of handoffFiles) {
    assert.ok(html.includes('/host-ui/' + file));
    const response = await get('/host-ui/' + file, headers);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(await response.text(), await fs.readFile(path.join(fixture, file), 'utf8'));
  }
  const bridge = await get('/host-api.js', headers);
  assert.doesNotMatch(await bridge.text(), /ipcRenderer/);
  assert.equal((await post('/api/actions', { action: 'prefs:get', args: [] }, { Cookie })).status, 403);
  const actions = async (action, ...args) => (await post('/api/actions', { action, args }, headers));
  assert.equal((await actions('constructor')).status, 501);
  assert.equal((await actions('prefs:set', 'projectFolder', dir)).status, 200);
  assert.equal((await (await actions('prefs:set', 'projectFolder', dir)).json()).result.ok, false);
  const preference = await (await actions('prefs:set', 'previewAfterSlice', false)).json();
  assert.equal(preference.result.values.previewAfterSlice, false);
  assert.doesNotMatch(JSON.stringify(preference), /host-test-/);
  const content = 'G28\nG1 X1 Y2 E1\n';
  const one = await post('/api/files?name=plate.gcode', content, headers, 'application/octet-stream');
  const two = await post('/api/files?name=plate.gcode', content, headers, 'application/octet-stream');
  assert.equal(one.status, 201);
  const file = await one.json();
  assert.notEqual(file.path, (await two.json()).path);
  assert.equal((await get('/api/files/' + encodeURIComponent(file.path))).status, 401);
  const exported = await get('/api/files/' + encodeURIComponent(file.path), headers);
  assert.match(exported.headers.get('Content-Disposition'), /attachment/);
  assert.equal(await exported.text(), content);
  assert.equal((await actions('gcode:read', path.join(dir, 'owner.json'))).status, 404);
  const b64 = (await (await actions('tools:b64-file', 'fixture', file.path, { mode: 'encode' })).json()).result;
  assert.equal(b64.ok, true, b64.error);
  assert.equal(b64.roundTrip, true);
  const encoded = await get('/api/files/' + encodeURIComponent(b64.out), headers);
  assert.equal(Buffer.from(await encoded.text(), 'base64').toString(), content);
  assert.equal((await (await actions('tools:b64-undo', b64.out)).json()).result.ok, true);
  assert.equal((await get('/api/files/' + encodeURIComponent(b64.out), headers)).status, 404);
  const bounds = await actions('convert:plan', file.path, 'md-pdf', 'pdf');
  assert.equal(bounds.status, 422);
  assert.equal((await actions('monitor:connect', { url: origin, password: input.password }).then((r) => r.json())).result.ok, false);
  assert.equal((await actions('printer:add', { host: '127.0.0.1', accessCode: input.password }).then((r) => r.json())).result.ok, false);
  assert.equal((await post('/api/logout', undefined, headers)).status, 204);
  assert.equal((await get('/api/session/owner', headers)).status, 401);
  assert.equal((await get('/host-api.js', headers)).status, 401);
  assert.equal((await post('/api/login', input)).status, 200);
});

test('fixture model can be sliced and previewed through hosted HTTP', {
  skip: !process.env.BSG_HOST_TEST_MESH_ENGINE && 'provide BSG_HOST_TEST_MESH_ENGINE',
}, async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'glass-host-engine-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const server = await createServer({ dataDir: dir, meshEngine: process.env.BSG_HOST_TEST_MESH_ENGINE });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  async function post(route, payload, headers = {}, contentType = 'application/json') {
    const response = await fetch(origin + route, {
      method: 'POST',
      headers: { 'Content-Type': contentType, Origin: origin, ...headers },
      body: contentType === 'application/json' ? JSON.stringify(payload) : payload,
    });
    return { response, data: await response.json() };
  }
  const auth = await post('/api/register', { username: 'fixture', password: 'fixture-password-123' });
  const headers = { Cookie: auth.response.headers.get('Set-Cookie').split(';')[0], 'X-CSRF-Token': auth.data.csrf };
  const action = async (action, ...args) => {
    const value = await post('/api/actions', { action, args }, headers);
    assert.equal(value.response.status, 200, value.data.error);
    return value.data.result;
  };
  const model = [
    'v 0 0 0', 'v 10 0 0', 'v 10 10 0', 'v 0 10 0', 'v 0 0 10', 'v 10 0 10', 'v 10 10 10', 'v 0 10 10',
    'f 1 3 2', 'f 1 4 3', 'f 5 6 7', 'f 5 7 8', 'f 1 2 6', 'f 1 6 5', 'f 2 3 7', 'f 2 7 6',
    'f 3 4 8', 'f 3 8 7', 'f 4 1 5', 'f 4 5 8',
  ].join('\n') + '\n';
  const upload = await post('/api/files?name=cube.obj', model, headers, 'application/octet-stream');
  assert.equal(upload.response.status, 201, upload.data.error);
  const ref = upload.data.path;
  const info = await action('model:info', ref, { bed: 256 });
  assert.equal(info.triangles, 12, info.error);
  assert.ok(info.positions.length);
  const state = await action('slicer:state');
  if (process.env.BSG_ENGINE) assert.equal(state.mode, 'full', state.error);
  const sliced = await action('model:slice', ref, { plate: [{ path: ref, x: 128, y: 128 }], layerHeight: 0.2 });
  assert.equal(sliced.ok, true, sliced.error);
  const preview = await action('gcode:read', sliced.gcode);
  assert.equal(preview.ok, true, preview.error);
  assert.ok(preview.layers.length > 10);
  assert.doesNotMatch(JSON.stringify(sliced), /glass-host-engine-/);
  const output = await fetch(origin + '/api/files/' + encodeURIComponent(sliced.gcode), { headers });
  assert.equal(output.status, 200);
  assert.match(await output.text(), /G1 /);
});

test('a protocol 0 engine fails closed for advanced hosted slicing', async (t) => {
  const { createWorkspace } = require('../workspace.cjs');
  const work = createWorkspace({
    dataDir: os.tmpdir(),
    files: { get: async () => ({ name: 'model.stl', path: 'fixture' }) },
    slicer: { state: async () => ({ plateProtocol: 0 }), slice: () => assert.fail('The old engine was invoked.') },
  });
  await assert.rejects(() => work['model:slice']('fixture', { startupMode: 'express' }), /updated full slicing engine/);
  await assert.rejects(() => work['model:slice']('fixture', { plate: [{ path: 'fixture', inkSlot: 2 }] }), /updated full slicing engine/);
});

test('a positioned plate uses the shared format and requires engine confirmation', {
  skip: !require('../../app/slicer.cjs').requiresFullSlice && 'shared plate protocol is not present',
}, async (t) => {
  const { createWorkspace } = require('../workspace.cjs');
  const { createFiles } = require('../files.cjs');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'glass-positioned-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const files = createFiles(dir);
  let confirm = false;
  const work = createWorkspace({
    dataDir: dir, files, emit: () => {},
    slicer: {
      state: async () => ({ plateProtocol: 1 }),
      async slice(model, output, options) {
        assert.match(model, /\.bsgp$/);
        assert.equal((await fs.readFile(model)).subarray(0, 8).toString(), 'BSGPLT01');
        assert.equal(options.positionedPlate, true);
        assert.equal(options.startupMode, 'express');
        await fs.writeFile(output, 'G28\n');
        return { ok: true, plate_protocol: confirm ? 1 : undefined, gcode: output };
      },
    },
  });
  const input = { plate: [{ path: null, mesh: { positions: [0,0,0,1,0,0,1,1,0], indices: [0,1,2] } }], startupMode: 'express' };
  await assert.rejects(() => work['model:slice'](null, input), /did not confirm/);
  assert.deepEqual(await fs.readdir(dir), []);
  confirm = true;
  const result = await work['model:slice'](null, input);
  assert.equal(result.ok, true);
  assert.equal(result.plate_protocol, 1);
  assert.equal(result.gcode, result.path);
  assert.equal((await files.get(result.path, 'gcode')).name, 'Text plate.gcode');
});
