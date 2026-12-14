// Tests for the Extension examples page rules (src/ext-core.js) and its page script.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const E = require('../src/ext-core.js');
const X = require('../src/exports-core.js');

const run = (exe, behaviour, msg) => {
  const msgs = []; let h = null;
  const fake = { postMessage: (m) => msgs.push(m), addEventListener: (t, f) => { h = f; }, close: () => {} };
  fake.self = fake;
  vm.runInContext(E.workerSource(exe, behaviour), vm.createContext(fake));
  h({ data: msg });
  return msgs[0];
};

test('the refused sample gives the three reasons, secrets first', () => {
  const c = E.check(E.REFUSED_SAMPLE.manifest);
  assert.equal(c.ok, false);
  assert.deepEqual([...c.problems], ['Asks for printer access codes. No extension can ever receive them.', 'Manifest version 3 is newer than this app reads (version 2).', 'No entry point named for the run step.']);
});

test('every sample manifest, and every update, passes the check', () => {
  for (const s of E.SAMPLES) {
    assert.ok(E.check(E.manifestOf(s)).ok, s.id);
    if (s.next) assert.ok(E.check(E.manifestOf(s, true)).ok, s.id);
  }
  assert.deepEqual([...E.newPerms(E.SAMPLES[2].permissions, E.SAMPLES[2].next.permissions)], ['net:spool.local:7912']);
});

test('the manifest check refuses bad fields', () => {
  const good = E.manifestOf(E.SAMPLES[0]);
  const bad = (patch) => E.check(Object.assign({}, good, patch)).problems;
  assert.match(E.check('not json').problems[0], /not JSON/);
  assert.match(bad({ id: 'Bad Id' })[0], /lower-case/);
  assert.match(bad({ version: '1.0' })[0], /1\.0\.0/);
  assert.match(bad({ protocol: 'http' })[0], /protocol/);
  assert.match(bad({ run: '../evil.exe' })[0], /not a path/);
  assert.match(bad({ run: 'C:\\x.exe' })[0], /not a path/);
  assert.match(bad({ limits: { callSeconds: 99 } })[0], /callSeconds/);
  assert.match(bad({ permissions: ['net:spool.local:70000'] })[0], /not a port/);
  assert.match(bad({ permissions: ['read-everything'] })[0], /does not know/);
  for (const k of Object.keys(E.NEVER)) assert.match(bad({ permissions: [k] })[0], /No extension can ever/);
  assert.equal(E.describe('net:spool.local:7912').label, 'Talk to spool.local on port 7912');
});

test('secrets are removed and only allowed data is sent', () => {
  const { msg, sent } = E.request('run', ['read-printer-status'], E.DATA);
  assert.deepEqual([...sent], ['printer']);
  const text = JSON.stringify(msg);
  for (const k of E.SECRET_KEYS) assert.ok(!text.includes(k), k);
  assert.ok(!('usage' in msg.params));
  assert.equal(E.request('run', [], E.DATA).sent.length, 0);
  assert.deepEqual(E.redact({ a: [{ serial: 1, b: { accessCode: 2, c: 3 } }] }), { a: [{ b: { c: 3 } }] });
});

test('handlers run in the locked-down worker source, and answers are checked', () => {
  const allowed = ['read-ink-usage', 'read-spool-prices'];
  const a = run('cost-estimate', 'normal', E.request('run', allowed, E.DATA).msg);
  const out = E.checkAnswer(a, allowed, { answerKB: 256 });
  assert.ok(out.ok);
  assert.equal(out.result.total, Math.round((42.5 * 24.99 / 10 + 18 * 31.5 / 10)) / 100);
  // a write without its permission is refused, the rest applied
  const s = run('spool-sync', 'normal', E.request('run', ['read-ink-usage'], E.DATA).msg);
  const o2 = E.checkAnswer(s, ['read-ink-usage'], { answerKB: 256 });
  assert.deepEqual([...o2.refused], ['notes']);
  assert.match(E.checkAnswer(run('tl-rename', 'huge', { id: 1, params: {} }), [], { answerKB: 256 }).reason, /refused whole/);
  assert.match(E.checkAnswer(run('tl-rename', 'error', { id: 1, params: {} }), [], { answerKB: 256 }).reason, /error/);
  assert.deepEqual(E.limitsFor({ limits: { callSeconds: 2 } }, { callSeconds: 5, answerKB: 256 }), { callSeconds: 2, answerKB: 256 });
});

test('the worker source takes away network and storage before the handler runs', () => {
  const src = E.workerSource('plate-label');
  assert.match(src, /defineProperty\(self, k, \{ value: undefined/);
  const fake = { postMessage() {}, addEventListener() {}, close() {}, fetch() { return 1; }, indexedDB: {}, caches: {} };
  fake.self = fake;
  const ctx = vm.createContext(fake);
  vm.runInContext(src, ctx);
  assert.equal(vm.runInContext('typeof fetch', ctx), 'undefined');
  assert.equal(vm.runInContext('typeof indexedDB', ctx), 'undefined');
  assert.equal(vm.runInContext('typeof JSON', ctx), 'object');
});

test('a starter package made on the page is found and passes the check', () => {
  const man = { manifest: 2, id: 'my-first-extension', name: 'My first extension', version: '0.1.0', protocol: E.PROTOCOL, run: 'run.py', permissions: ['read-project'] };
  const z = X.zip([{ name: 'my-first-extension/manifest.json', data: JSON.stringify(man) }, { name: 'my-first-extension/run.py', data: 'print(1)\n' }]);
  const f = E.zipManifest(z);
  assert.equal(f.method, 0);
  assert.ok(E.check(new TextDecoder().decode(f.data)).ok);
  assert.equal(E.zipManifest(new Uint8Array(4)), null);
});

test('the page script sends nothing and keeps nothing', () => {
  for (const f of ['src/ext.js', 'src/ext-core.js']) {
    const js = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.ok(!/localStorage|sessionStorage|fetch\(|XMLHttpRequest|WebSocket|sendBeacon|importScripts\(|\bimport\(/.test(js), f);
  }
});
