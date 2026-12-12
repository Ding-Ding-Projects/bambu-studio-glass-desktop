// The request collection in ../../api is checked against this server: every route the server
// answers is in it, and its requests get real answers (never "not found") from a running server.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL, FILE, SCHEMA, VARIABLES, collection, collectionText } from '../../api/collection.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = await readFile(path.join(here, '..', 'src', 'server.mjs'), 'utf8');

// Routes as the server writes them: exact paths, the one-time link and the job actions.
function serverRoutes() {
  const routes = new Set();
  for (const line of source.split('\n')) {
    const method = /req\.method === '(GET|POST)'/.exec(line);
    if (!method) continue;
    for (const m of line.matchAll(/p === '(\/[^']*)'/g)) routes.add(`${method[1]} ${m[1]}`);
    if (line.includes("p.startsWith('/login/')")) routes.add(`${method[1]} /login/*`);
    if (line.includes('jobAction')) {
      const acts = /\/\(([a-z|]+)\)\$\//.exec(source.slice(source.indexOf('const jobAction')));
      for (const a of acts[1].split('|')) routes.add(`${method[1]} /api/queue/*/${a}`);
    }
  }
  return routes;
}
const asRoute = (r) => `${r.method} ${r.path.replace(/\{\{\w+\}\}/g, '*')}`;

test('every route of the server is in the collection, and nothing else', () => {
  const server = serverRoutes();
  const mine = new Set(ALL.map(asRoute));
  assert.ok(server.size >= 25, `found only ${server.size} routes`);
  for (const r of server) assert.ok(mine.has(r), `${r} is missing from door-monitor/api/collection.mjs`);
  for (const r of mine) assert.ok(server.has(r), `${r} is in the collection but not in the server`);
});

test('the collection file is current and is a Postman v2.1 collection', async () => {
  const text = await readFile(path.join(here, '..', '..', 'api', FILE), 'utf8');
  assert.equal(text, collectionText(), 'run node door-monitor/api/collection.mjs');
  const c = JSON.parse(text);
  assert.equal(c.info.schema, SCHEMA);
  assert.deepEqual(c.variable.map((v) => v.key), VARIABLES.map((v) => v.key));
  for (const v of c.variable.filter((x) => x.key !== 'baseUrl')) assert.equal(v.value, '', `${v.key} must ship empty`);
  const items = c.item.flatMap((f) => f.item);
  assert.equal(items.length, ALL.length);
  for (const it of items) {
    assert.match(it.request.url.raw, /^\{\{baseUrl\}\}\//);
    assert.deepEqual(it.request.url.host, ['{{baseUrl}}']);
    assert.ok(it.request.description.length > 10);
  }
});

test('open requests carry no password and the rest use the header', () => {
  const c = collection();
  assert.equal(c.auth.type, 'apikey');
  assert.ok(c.auth.apikey.some((a) => a.key === 'value' && a.value === '{{monitorPassword}}'));
  for (const it of c.item.flatMap((f) => f.item)) {
    const open = ALL.find((r) => r.name === it.name).open;
    assert.equal(it.request.auth?.type === 'noauth', Boolean(open), it.name);
  }
});

// A real server on a free port with an empty data folder and no printer.
let child;
let base;
let data;
const PASSWORD = 'collection-test-password';
before(async () => {
  data = await mkdtemp(path.join(tmpdir(), 'dm-api-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, [path.join(here, '..', 'src', 'server.mjs')], { env: { ...process.env, PORT: String(port), DATA_DIR: data }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server did not start')), 15000);
    child.stdout.on('data', (d) => { if (String(d).includes('listening')) { clearTimeout(t); resolve(); } });
    child.on('exit', (code) => reject(new Error('server exited ' + code)));
  });
});
after(async () => {
  child?.kill('SIGTERM');
  await new Promise((r) => (child && child.exitCode === null ? child.once('exit', r) : r()));
  await rm(data, { recursive: true, force: true });
});

const fill = (s, vars) => s.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');
async function send(r, vars) {
  const url = new URL(fill('{{baseUrl}}' + r.path, vars));
  for (const [k, v] of r.query || []) url.searchParams.set(k, v);
  const headers = {};
  if (!r.open) headers['x-monitor-password'] = vars.monitorPassword;
  let body;
  if (r.body?.kind === 'json') { headers['content-type'] = 'application/json'; body = fill(JSON.stringify(r.body.body), vars); }
  if (r.body?.kind === 'file') body = Buffer.from('not a 3mf');
  const ac = new AbortController();
  const res = await fetch(url, { method: r.method, headers, body, redirect: 'manual', signal: ac.signal });
  if (r.stream) ac.abort(); else await res.arrayBuffer();
  return res.status;
}

test('each request reaches its route on a running server', async () => {
  const vars = { baseUrl: base, monitorPassword: PASSWORD, provisionKey: '', jobId: '0123456789ab', loginToken: 'used' };
  const by = (name) => ALL.find((r) => r.name === name);
  // The first password, then everything else signed in with the header.
  assert.equal(await send(by('Set the first password'), vars), 200);
  const expect = {
    'Health check': [200], Session: [200], 'Set the first password': [403], 'Sign in': [200], 'Sign out': [200],
    'Open a one-time sign-in link': [302], Provision: [403],
    'Read the whole state': [200], 'Live updates': [200],
    'Send a print job': [400], 'Read the queue': [200], 'Pause or wait for a clear plate': [200], 'Mark the plate clear': [200],
    'Cancel a job': [404], 'Try a job again now': [404], 'Move a job up': [404], 'Move a job down': [404],
    'Days with history': [200], 'History status': [200], 'One day of events': [200], 'Export events as JSON lines': [200],
    'Download the history bundle': [200, 503],
    'Change the printer': [200], 'Change the chime': [200], 'Turn the cool down on or off': [200], 'Mark setup done': [200],
    'Play a chime on the printer': [409],
  };
  assert.deepEqual(Object.keys(expect).sort(), ALL.map((r) => r.name).sort());
  for (const r of ALL) {
    if (r.name === 'Set the first password') continue;
    const status = await send(r, vars);
    assert.ok(expect[r.name].includes(status), `${r.name}: ${status}`);
  }
  // Without the password the signed-in requests are refused, not missing.
  assert.equal(await send(by('Read the queue'), { ...vars, monitorPassword: 'wrong' }), 401);
});
