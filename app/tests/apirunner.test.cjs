// The API runner: collections with their scripts, sealed secrets, sending from this PC, Docker and
// SSH (stand-ins), the locked-down script child, the collection runner, and the page's wiring.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { makeApiRunner, readWithScripts, writeWithScripts, parseCurl, builtinFiles } = require('../apirunner.cjs');
const { runScript } = require('../apirun-script.cjs');
const A = require('../ui/lib/apirun-core.js');
const R = require('../ui/lib/requests-core.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-api-'));
const FAKE = path.join(__dirname, 'fixtures', 'fake-curl.cjs');
// A stand-in key store: reversible, so the test can see a value went through it.
const safeStorage = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from('sealed:' + s), decryptString: (b) => b.toString().replace(/^sealed:/, '') };

function server() {
  const seen = [];
  const s = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      if (req.url.startsWith('/printers/x1c')) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ printer: 'X1 Carbon, workshop', state: 'printing', progress: 42 })); return; }
      if (req.url === '/jobs' && req.method === 'POST') { res.statusCode = 201; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ id: 'job-2291' })); return; }
      res.statusCode = 404; res.end('nope');
    });
  });
  return new Promise((ok) => s.listen(0, '127.0.0.1', () => ok({ s, seen, base: `http://127.0.0.1:${s.address().port}` })));
}

const RAW = {
  info: { name: 'Workshop', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
  variable: [{ key: 'base_url', value: 'http://127.0.0.1:1' }, { key: 'printer_token', value: 'tok-12345' }],
  item: [
    { name: 'Ping', request: { method: 'GET', url: '{{base_url}}/ping' } },
    { name: 'Printers', item: [
      { name: 'Printer status', request: { method: 'GET', url: '{{base_url}}/printers/{{printer_id}}?fields=state', header: [{ key: 'Authorization', value: 'Bearer {{printer_token}}' }] },
        event: [{ listen: 'test', script: { exec: ["pm.test('is printing', () => pm.expect(pm.response.json().state).to.equal('printing'));", "pm.environment.set('last', pm.response.json().progress);"] } }] },
      { name: 'New job', request: { method: 'POST', url: '{{base_url}}/jobs', header: [{ key: 'Content-Type', value: 'application/json' }], body: { mode: 'raw', raw: '{"file":"Hinge bracket"}' } },
        event: [{ listen: 'prerequest', script: { exec: ["pm.environment.set('stamp', 'abc');"] } }, { listen: 'test', script: { exec: ["pm.test('made', () => pm.response.to.have.status(201)); pm.collectionVariables.set('job_id', pm.response.json().id);"] } }] },
    ] },
  ],
};

test('collections keep their scripts through reading, saving and writing back out', () => {
  const { model, scripts } = readWithScripts(JSON.stringify(RAW));
  assert.deepStrictEqual(model.folders.map((f) => f.name), ['Workshop', 'Printers']);
  const status = model.folders[1].requests[0];
  assert.match(scripts[status.id].test, /is printing/);
  assert.match(scripts[model.folders[1].requests[1].id].pre, /stamp/);
  assert.strictEqual(scripts[model.folders[0].requests[0].id], undefined);
  const out = writeWithScripts(model, scripts);
  assert.strictEqual(out.item[1].item[1].event[0].listen, 'prerequest');
  assert.strictEqual(out.variable.find((v) => v.key === 'printer_token').value, '', 'secrets are left out of an export');
  const back = readWithScripts(JSON.stringify(out));
  assert.match(back.scripts[back.model.folders[1].requests[0].id].test, /is printing/);
});

test('saved collections seal secret values, keep the app\'s own read only, and copy them', () => {
  const dir = tmp();
  const api = makeApiRunner({ dir, safeStorage });
  const { id } = api.importText(JSON.stringify(RAW));
  const disk = fs.readFileSync(path.join(dir, 'collections', id + '.json'), 'utf8');
  assert.ok(!disk.includes('tok-12345'), 'the token is not written as it is');
  assert.ok(disk.includes(Buffer.from('sealed:tok-12345').toString('base64')));
  const c = api.find(id);
  assert.strictEqual(c.model.variables.find((v) => v.key === 'printer_token').value, 'tok-12345');
  const own = api.list().collections.filter((x) => x.readOnly);
  assert.ok(own.some((x) => x.name === 'Printer Door Monitor'), 'the door monitor collection is there');
  assert.throws(() => api.save(own[0].id, own[0]), /read only/);
  assert.throws(() => api.remove(own[0].id), /cannot be removed/);
  const cp = api.copy(own[0].id);
  assert.match(api.find(cp).name, /my copy/);
  assert.ok(!api.find(cp).readOnly);
  const noKey = makeApiRunner({ dir: tmp(), safeStorage: { isEncryptionAvailable: () => false } });
  const r2 = noKey.importText(JSON.stringify(RAW));
  assert.strictEqual(noKey.find(r2.id).model.variables.find((v) => v.key === 'printer_token').value, '', 'without a key store a secret is not saved at all');
  const p = api.importText("curl -X POST 'https://example.test/a?b=1' -H 'X-Key: $KEY' -F file=@x.gcode");
  assert.ok(p.notes[0].includes('-F'));
  assert.strictEqual(api.find(p.id).name, 'Pasted requests');
  assert.throws(() => api.importText('{"info":{}}'), /not a request collection/);
  assert.strictEqual(api.create('App things').startsWith('my-'), true, 'a name starting with app- never takes the app\'s own ids');
});

test('environments seal secrets and keep globals', () => {
  const dir = tmp();
  const api = makeApiRunner({ dir, safeStorage });
  const e = api.saveEnvs({ envs: [{ id: 'lan', name: 'Workshop LAN', values: [{ key: 'base_url', value: 'http://192.168.1.42' }, { key: 'printer_token', value: 'secret-1' }, { key: '', value: 'dropped' }] }], current: 'lan', globals: [{ key: 'serial', value: '01S00C-SAMPLE' }] });
  assert.strictEqual(e.current, 'lan');
  assert.deepStrictEqual(e.envs[0].values.map((v) => [v.key, v.value, v.secret]), [['base_url', 'http://192.168.1.42', false], ['printer_token', 'secret-1', true]]);
  assert.ok(!fs.readFileSync(path.join(dir, 'environments.json'), 'utf8').includes('secret-1'));
  assert.strictEqual(e.globals[0].value, '01S00C-SAMPLE');
});

test('sending from this PC, and from Docker and SSH through curl', async () => {
  const { s, seen, base } = await server();
  try {
    const dir = tmp();
    const log = path.join(dir, 'ssh.log');
    const api = makeApiRunner({ dir, safeStorage, env: { BSG_DOCKER: FAKE, BSG_SSH: FAKE, FAKE_SSH_LOG: log } });
    process.env.FAKE_SSH_LOG = log;
    const r = { method: 'POST', url: base + '/jobs', headers: [{ key: 'Content-Type', value: 'application/json' }, { key: 'X-Note', value: "it's here" }], body: { mode: 'raw', text: '{"file":"Hinge bracket"}' } };
    const pc = await api.send(r, { runOn: 'pc' });
    assert.strictEqual(pc.code, 201);
    assert.strictEqual(JSON.parse(pc.text).id, 'job-2291');
    assert.strictEqual(pc.place, 'This PC');
    const dk = await api.send(r, { runOn: 'docker' });
    assert.strictEqual(dk.code, 201);
    assert.strictEqual(dk.ms, 12);
    assert.strictEqual(JSON.parse(dk.text).id, 'job-2291');
    const sh = await api.send(r, { runOn: 'ssh', host: 'pi@bench.local:2222' });
    assert.strictEqual(sh.code, 201);
    assert.strictEqual(sh.place, 'SSH pi@bench.local:2222');
    assert.match(fs.readFileSync(log, 'utf8'), /-o BatchMode=yes -p 2222 -- pi@bench\.local/);
    assert.strictEqual(seen[2].headers['x-note'], "it's here", 'a quote inside a header survives the shell');
    assert.strictEqual(seen[2].body, '{"file":"Hinge bracket"}');
    await assert.rejects(api.send(r, { runOn: 'ssh', host: '-oProxyCommand=x' }), /Type the machine/);
    await assert.rejects(api.send({ ...r, url: 'ftp://x' }), /http:\/\/ or https:\/\//);
    const nf = await api.send({ method: 'GET', url: base + '/missing', headers: [], body: { mode: 'none' } });
    assert.strictEqual(nf.code, 404);
  } finally { s.close(); delete process.env.FAKE_SSH_LOG; }
});

test('curl output with a 100 Continue first is read as the final answer', () => {
  const p = parseCurl('HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 200 OK\r\nContent-Type: text/plain\r\n\r\nhello\n__BSG_TIME__0.084');
  assert.strictEqual(p.code, 200);
  assert.strictEqual(p.text, 'hello');
  assert.strictEqual(p.ms, 84);
  assert.deepStrictEqual(p.headers, [['Content-Type', 'text/plain']]);
  assert.throws(() => parseCurl('curl: (6) Could not resolve host'), /no answer/);
});

test('scripts run with no file access, a time limit and a pm object', async () => {
  const ok = await runScript({ code: "pm.environment.set('a', 1); pm.test('fine', () => pm.expect([1,2]).to.include(2)); pm.test('bad', () => pm.expect(pm.response.code).to.equal(500)); console.log('done')", vars: { environment: {} }, response: { code: 200, text: '{}', headers: [] } });
  assert.strictEqual(ok.vars.environment.a, '1');
  assert.deepStrictEqual(ok.tests.map((t) => t.ok), [true, false]);
  assert.deepStrictEqual(ok.logs, ['done']);
  const escape = await runScript({ code: "const p = this.constructor.constructor('return process')(); p.getBuiltinModule('fs').readFileSync(__filename)", vars: {} });
  assert.match(escape.error, /restricted|not defined/);
  const spawnTry = await runScript({ code: "const p = this.constructor.constructor('return process')(); p.getBuiltinModule('child_process').execSync('true')", vars: {} });
  assert.match(spawnTry.error, /restricted|permission|ERR_ACCESS_DENIED/i);
  const slow = await runScript({ code: 'while (true) {}', vars: {}, timeoutMs: 200 });
  assert.match(slow.error, /timed out/);
});

test('the collection runner runs scripts around each send, round after round', async () => {
  const { s, base } = await server();
  try {
    const { model, scripts } = readWithScripts(JSON.stringify(RAW));
    const api = makeApiRunner({ dir: tmp(), safeStorage });
    const vars = { environment: { base_url: base, printer_id: 'x1c' }, collection: Object.fromEntries(model.variables.map((v) => [v.key, v.value])), globals: {} };
    const requests = model.folders[1].requests.map((req) => ({ req, scripts: scripts[req.id] }));
    const steps = [];
    const sum = await A.runCollection({ R, requests, model, vars, send: (r) => api.send(r), script: (j) => api.script(j), iterations: 3, onStep: (one, n, of) => steps.push(`${n}/${of} ${one.code}`) });
    assert.strictEqual(sum.requests, 6);
    assert.strictEqual(sum.passed, 6);
    assert.strictEqual(sum.failed, 0);
    assert.strictEqual(vars.collection.job_id, 'job-2291');
    assert.strictEqual(vars.environment.last, '42');
    assert.strictEqual(vars.environment.stamp, 'abc');
    assert.deepStrictEqual(steps.slice(0, 2), ['1/6 200', '2/6 201']);
    delete vars.environment.printer_id;
    const one = await A.runOne({ R, req: requests[0].req, scripts: requests[0].scripts, model, vars, send: (r) => api.send(r), script: (j) => api.script(j) });
    assert.match(one.error, /No value for \{\{printer_id\}\}/);
    let n = 0;
    const stopped = await A.runCollection({ R, requests, model, vars: { ...vars, environment: { ...vars.environment, printer_id: 'x1c' } }, send: (r) => api.send(r), script: async () => null, iterations: 5, stop: () => ++n > 2 });
    assert.strictEqual(stopped.stopped, true);
    assert.strictEqual(stopped.requests, 2);
  } finally { s.close(); }
});

test('query rows, variable names and scopes', () => {
  assert.deepStrictEqual(A.queryRows('{{b}}/p?fields=state,nozzle&x'), [{ key: 'fields', value: 'state,nozzle' }, { key: 'x', value: '' }]);
  assert.strictEqual(A.withQuery('{{b}}/p?old=1', [{ key: 'id', value: '{{printer_id}}' }, { key: 'q', value: 'a b' }]), '{{b}}/p?id={{printer_id}}&q=a%20b');
  assert.deepStrictEqual(A.usedNames('{{base_url}}/x/{{ id }}/{{base_url}}'), ['base_url', 'id']);
  const m = A.merged({ environment: { a: 'env' }, collection: { a: 'col', b: 'col' }, globals: { b: 'glob', c: 'glob' } });
  assert.deepStrictEqual(m.map((v) => `${v.key}=${v.value}:${v.scope}`), ['a=env:environment', 'b=col:collection', 'c=glob:globals']);
  assert.strictEqual(A.sizeText(1434), '1.4 KB');
});

test('the page is wired into the app, and its request library matches the website\'s', () => {
  const ui = path.join(__dirname, '..', 'ui');
  const read = (f) => fs.readFileSync(path.join(ui, f), 'utf8');
  assert.match(read('shell.js'), /'mcworld', 'api'[,\]]/);
  assert.match(read('workspacetabs.js'), /api: '/);
  assert.match(read('index.html'), /id="ws-api"/);
  assert.ok(read('index.html').indexOf('lib/apirun-core.js') < read('index.html').indexOf('apirunner.js'));
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'preload.cjs'), 'utf8'), /apiRunner: \{/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8'), /registerApiRunnerIpc\(/);
  const strip = (t) => t.split('\n').filter((l) => !l.startsWith('//')).join('\n');
  assert.strictEqual(strip(read('lib/requests-core.js')), strip(fs.readFileSync(path.join(__dirname, '..', '..', 'site', 'src', 'requests-core.js'), 'utf8')));
  assert.ok(builtinFiles('').length >= 1);
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.ok(pkg.build.extraResources.some((r) => r.to === 'api'), 'the app\'s own collections are packed beside the app');
});
