// The request workbench on the Tools page: reading collections and curl commands, filling in
// variables and the sign-in, writing commands, and the rule that the website never sends a request.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { collection } from '../../door-monitor/api/collection.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const R = require(join(here, '..', 'src', 'requests-core.js'));

test('the door monitor collection reads in whole, with its variables and its sign-in', () => {
  const c = collection();
  const m = R.readCollection(JSON.stringify(c));
  const count = m.folders.reduce((n, f) => n + f.requests.length, 0);
  assert.equal(count, c.item.reduce((n, f) => n + f.item.length, 0));
  assert.equal(m.auth.type, 'apikey');
  assert.equal(m.auth.key, 'x-monitor-password');
  assert.ok(m.variables.some((v) => v.key === 'baseUrl'));
  // An open request carries "noauth": it must not get the password header.
  const open = m.folders.flatMap((f) => f.requests).find((r) => r.auth && r.auth.type === 'none');
  assert.ok(open, 'an open request is kept as open');
  const r = R.resolve(open, { ...m, variables: m.variables.map((v) => (v.key === 'monitorPassword' ? { ...v, value: 'pw' } : v)) });
  assert.ok(!r.headers.some((h) => h.key === 'x-monitor-password'));
});

test('variables fill in, missing ones are listed, and the collection sign-in is added', () => {
  const m = { variables: [{ key: 'base', value: 'http://localhost:8790' }, { key: 'pw', value: 's3cret' }], auth: { type: 'apikey', key: 'x-monitor-password', value: '{{pw}}', in: 'header' } };
  const req = { method: 'GET', url: '{{base}}/api/jobs/{{jobId}}', headers: [{ key: 'Accept', value: 'application/json', disabled: false }], body: { mode: 'none', raw: '' }, auth: null };
  const r = R.resolve(req, m);
  assert.equal(r.url, 'http://localhost:8790/api/jobs/{{jobId}}');
  assert.deepEqual(r.missing, ['jobId']);
  assert.deepEqual(r.headers.at(-1), { key: 'x-monitor-password', value: 's3cret' });
  const curl = R.toCurl(r, { hideSecrets: true });
  assert.match(curl, /x-monitor-password: \*{8}/);
  assert.doesNotMatch(curl, /s3cret/);
  assert.match(R.toCurl(r), /s3cret/);
});

test('bearer, basic and query keys', () => {
  const base = { method: 'GET', url: 'https://example.com/a', headers: [], body: { mode: 'none', raw: '' } };
  assert.equal(R.resolve({ ...base, auth: { type: 'bearer', token: 'tok' } }, {}).headers[0].value, 'Bearer tok');
  assert.equal(R.resolve({ ...base, auth: { type: 'basic', username: 'ann', password: 'pa' } }, {}).headers[0].value, 'Basic ' + Buffer.from('ann:pa').toString('base64'));
  assert.equal(R.resolve({ ...base, auth: { type: 'apikey', key: 'k', value: 'v w', in: 'query' } }, {}).url, 'https://example.com/a?k=v%20w');
});

test('a curl command reads in, and writes back out the same', () => {
  const cmd = `curl -X POST "$BASE/api/jobs" \\\n  -H 'Content-Type: application/json' \\\n  -H "x-monitor-password: $MONITOR_PASSWORD" \\\n  --data-raw '{"name":"it'\\''s a test"}'`;
  const { request } = R.fromCurl(cmd);
  assert.equal(request.method, 'POST');
  assert.equal(request.url, '{{BASE}}/api/jobs');
  assert.deepEqual(request.headers.map((h) => h.key), ['Content-Type', 'x-monitor-password']);
  assert.equal(request.headers[1].value, '{{MONITOR_PASSWORD}}');
  assert.equal(request.body.raw, `{"name":"it's a test"}`);
  const out = R.toCurl(R.resolve(request, { variables: [{ key: 'BASE', value: 'http://h:1' }, { key: 'MONITOR_PASSWORD', value: 'p' }] }));
  const back = R.fromCurl(out).request;
  assert.equal(back.url, 'http://h:1/api/jobs');
  assert.equal(back.body.raw, request.body.raw);
  assert.equal(back.method, 'POST');
  assert.throws(() => R.fromCurl('wget http://x'), R.RequestsError);
  assert.throws(() => R.fromCurl("curl 'http://x"), /quote/);
  assert.equal(R.fromCurl('curl -d a=1 http://x').request.method, 'POST');
  assert.equal(R.fromCurl('curl -u ann:pa http://x').request.auth.password, 'pa');
});

test('PowerShell, HTTPie and the HTTP message', () => {
  const r = R.resolve({ method: 'PUT', url: 'https://example.com/p?q=1', headers: [{ key: 'Content-Type', value: 'application/json' }], body: { mode: 'raw', raw: `{"a":"it's"}` }, auth: { type: 'bearer', token: 't' } }, {});
  const ps = R.toPowerShell(r);
  assert.match(ps, /Invoke-WebRequest -Method PUT -Uri 'https:\/\/example\.com\/p\?q=1'/);
  assert.match(ps, /-Body '\{"a":"it''s"\}'/);
  assert.match(R.toHttpie(r, { hideSecrets: true }), /'Authorization:\*{8}'/);
  const http = R.toHttp(r);
  assert.match(http, /^PUT \/p\?q=1 HTTP\/1\.1\nHost: example\.com\n/);
  assert.match(http, /Content-Length: 12\n\n\{"a":"it's"\}$/);
});

test('problems are named before anything is copied', () => {
  const base = { method: 'POST', headers: [{ key: 'Content-Type', value: 'application/json' }], auth: null };
  assert.match(R.resolve({ ...base, url: 'ftp://x/y', body: { mode: 'none' } }, {}).problem, /http/);
  assert.match(R.resolve({ ...base, url: '', body: { mode: 'none' } }, {}).problem, /no address/);
  assert.match(R.resolve({ ...base, url: 'http://x', body: { mode: 'raw', raw: '{oops' } }, {}).problem, /JSON/);
  assert.equal(R.resolve({ ...base, url: 'http://x', body: { mode: 'raw', raw: '{"id": {{jobId}}}' } }, {}).problem, '');
});

test('saving a collection leaves secrets out unless asked', () => {
  const m = R.readCollection(JSON.stringify(collection()));
  m.variables = m.variables.map((v) => (v.key === 'monitorPassword' ? { ...v, value: 'pw1' } : v));
  const out = R.writeCollection(m);
  assert.equal(out.info.schema, R.SCHEMA);
  assert.equal(out.variable.find((v) => v.key === 'monitorPassword').value, '');
  assert.equal(out.variable.find((v) => v.key === 'baseUrl').value, 'http://localhost:8790');
  assert.equal(R.writeCollection(m, { keepSecrets: true }).variable.find((v) => v.key === 'monitorPassword').value, 'pw1');
  // And it reads back as the same requests.
  const again = R.readCollection(JSON.stringify(out));
  assert.deepEqual(again.folders.map((f) => f.requests.map((r) => r.method + ' ' + r.url)), m.folders.map((f) => f.requests.map((r) => r.method + ' ' + r.url)));
});

test('nested folders flatten, odd bodies are noted, and wrong files are refused clearly', () => {
  const c = { info: { name: 'N', schema: 'https://schema.getpostman.com/json/collection/v2.0.0/collection.json' }, item: [
    { name: 'Top', request: 'https://example.com/' },
    { name: 'Outer', item: [{ name: 'Inner', item: [{ name: 'Deep', request: { method: 'POST', url: { protocol: 'https', host: ['example', 'com'], path: ['x'], query: [{ key: 'a', value: '1' }] }, body: { mode: 'formdata', formdata: [] } } }] }] },
  ] };
  const m = R.readCollection(c);
  assert.deepEqual(m.folders.map((f) => f.name), ['N', 'Outer / Inner']);
  assert.equal(m.folders[1].requests[0].url, 'https://example.com/x?a=1');
  assert.ok(m.notes.some((n) => /formdata/.test(n)));
  assert.throws(() => R.readCollection('{'), /not JSON/);
  assert.throws(() => R.readCollection('{"a":1}'), /not a request collection/);
  assert.throws(() => R.readCollection({ info: { schema: 'https://schema.getpostman.com/json/collection/v1.0.0/x' }, item: [] }), /2\.0 and 2\.1/);
});

test('the workbench never sends: no network call in its scripts', () => {
  for (const f of ['requests-core.js', 'tools.js']) {
    const src = readFileSync(join(here, '..', 'src', f), 'utf8');
    assert.doesNotMatch(src, /\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon\(|import\(/, f);
  }
});

test('a password inside the body is hidden too', () => {
  const m = { variables: [{ key: 'monitorPassword', value: 'hunter22' }, { key: 'note', value: 'abcd' }], auth: null };
  const r = R.resolve({ method: 'POST', url: 'http://x/api/password', headers: [{ key: 'content-type', value: 'application/json' }], body: { mode: 'raw', raw: '{"password":"{{monitorPassword}}","note":"{{note}}"}' }, auth: null }, m);
  for (const f of R.FORMATS) {
    const out = f.write(r, { hideSecrets: true });
    assert.doesNotMatch(out, /hunter22/, f.id);
    assert.match(out, /abcd/, f.id);
    assert.match(f.write(r), /hunter22/, f.id);
  }
});
