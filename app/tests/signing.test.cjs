// SPDX-License-Identifier: AGPL-3.0-only
// Signing only where it is required: the core matches the website's, a CRX3 signed with a project key
// passes the browser's check and fails after one changed byte, the folder scan finds private key
// material, and only a public key can be saved.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const S = require('../ui/lib/selfsign-core.js');
const { scanFolder, isPublicPem, readCrx } = require('../signing.cjs');

const strip = (s) => s.split('\n').filter((l) => !l.startsWith('//')).join('\n');

test('the signing core is the website\'s, apart from its header', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'ui', 'lib', 'selfsign-core.js'), 'utf8');
  const site = fs.readFileSync(path.join(__dirname, '..', '..', 'site', 'src', 'selfsign-core.js'), 'utf8');
  assert.strictEqual(strip(app), strip(site));
});

test('a CRX3 signed with the project key passes, and one changed byte fails', async () => {
  const keys = await S.makeKey(2048);
  const zip = Buffer.from('PK\x05\x06' + '\0'.repeat(18), 'latin1');
  const crx = await S.makeCrx(new Uint8Array(zip), keys);
  const ok = await S.verifyCrx(crx.bytes);
  assert.ok(ok.ok, ok.message);
  assert.strictEqual(ok.id, crx.id);
  const bad = crx.bytes.slice();
  bad[bad.length - 3] ^= 1;
  const no = await S.verifyCrx(bad);
  assert.ok(!no.ok);
  assert.match(no.message, /changed after it was signed/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-sg-'));
  fs.writeFileSync(path.join(dir, 'x.crx'), crx.bytes);
  assert.strictEqual(readCrx(path.join(dir, 'x.crx')).bytes.length, crx.bytes.length);
});

test('a folder scan finds a private key and skips what it should', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-sg-'));
  for (const f of [...S.SAMPLE_FILES, S.LEAK_SAMPLE]) {
    fs.mkdirSync(path.dirname(path.join(dir, f.name)), { recursive: true });
    fs.writeFileSync(path.join(dir, f.name), f.text);
  }
  fs.mkdirSync(path.join(dir, 'node_modules', 'x'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'node_modules', 'x', 'k.txt'), S.LEAK_SAMPLE.text);
  const r = scanFolder(dir);
  assert.strictEqual(r.files, S.SAMPLE_FILES.length + 1);
  assert.deepStrictEqual(r.findings.map((f) => f.name), ['scripts/old-sign.txt']);
  assert.strictEqual(r.places.find((p) => p.place === 'scripts').found, 1);
  assert.throws(() => scanFolder(path.join(dir, 'missing')));
});

test('only a public key in PEM form can be saved', async () => {
  const keys = await S.makeKey(2048);
  const pem = S.pem(await S.spkiOf(keys.publicKey));
  assert.ok(isPublicPem(pem));
  assert.ok(!isPublicPem(S.LEAK_SAMPLE.text));
  assert.ok(!isPublicPem('not a key'));
});

test('the page is wired in and never sends anything', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'ui', 'signing.js'), 'utf8');
  assert.ok(!/fetch\(|XMLHttpRequest|WebSocket|sendBeacon/.test(page));
  const html = fs.readFileSync(path.join(__dirname, '..', 'ui', 'index.html'), 'utf8');
  assert.match(html, /id="ws-signing"/);
  assert.ok(html.indexOf('lib/selfsign-core.js') < html.indexOf('signing.js"'));
});
