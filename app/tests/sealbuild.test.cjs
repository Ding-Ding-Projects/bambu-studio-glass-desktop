// SPDX-License-Identifier: AGPL-3.0-only
// Sealed builds on a public builder: the core matches the website's, a sealed payload opens only with
// its key and id, the leak scan finds a private name, and only sealed payloads and the builder's own
// file names can be written. The page makes no network calls.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const E = require('../ui/lib/encbuild-core.js');
const { writeBuilder, sealed, readPayload } = require('../sealbuild.cjs');

const strip = (s) => s.split('\n').filter((l) => !l.startsWith('//')).join('\n');

test('the sealed build core is the website\'s, apart from its header', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'ui', 'lib', 'encbuild-core.js'), 'utf8');
  const site = fs.readFileSync(path.join(__dirname, '..', '..', 'site', 'src', 'encbuild-core.js'), 'utf8');
  assert.strictEqual(strip(app), strip(site));
});

test('a sealed payload opens with its key and id, and not with another key or id', async () => {
  const key = await E.makeKey();
  const id = E.opaqueId();
  const bytes = new TextEncoder().encode('source zip stand-in');
  const box = await E.seal(bytes, key, id);
  assert.ok(sealed(box));
  const ok = await E.open(box, key, id);
  assert.ok(ok.ok);
  assert.strictEqual(new TextDecoder().decode(ok.bytes), 'source zip stand-in');
  assert.strictEqual((await E.open(box, await E.makeKey(), id)).ok, false);
  assert.strictEqual((await E.open(box, key, 'abcdef')).ok, false);
});

test('the leak scan passes the builder files and stops a leaky README', () => {
  const clean = E.scan(E.publicFiles(null, false), E.PRIVATE_NAMES);
  assert.ok(clean.every((r) => r.found.length === 0));
  const leaky = E.scan(E.publicFiles(null, true), E.PRIVATE_NAMES);
  assert.ok(leaky.find((r) => r.name === 'README.md').found.length > 0);
});

test('only sealed payloads and the builder\'s own files are written', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-eb-'));
  const key = await E.makeKey();
  const box = await E.seal(new Uint8Array([1, 2, 3]), key, 'a1b2c3');
  const r = writeBuilder(dir, E.BUILDER, [{ name: 'README.md', text: E.README }, { name: 'payloads/a1b2c3.enc', bytes: box }, { name: 'payloads/b04d22.enc', bytes: new Uint8Array(0) }]);
  assert.strictEqual(r.files, 2);
  assert.ok(fs.existsSync(path.join(dir, E.BUILDER, 'payloads', 'a1b2c3.enc')));
  assert.throws(() => writeBuilder(dir, E.BUILDER, [{ name: 'payloads/a1b2c3.enc', bytes: new Uint8Array(64) }]), /not sealed/);
  assert.throws(() => writeBuilder(dir, E.BUILDER, [{ name: 'src/main.cpp', text: 'x' }]), /not one of/);
  assert.throws(() => writeBuilder(dir, '../up', []), /builder name/);
  fs.writeFileSync(path.join(dir, 'p.zip'), 'zip');
  assert.strictEqual(readPayload(path.join(dir, 'p.zip')).name, 'p.zip');
});

test('the sealed builds page sends nothing over the network', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'ui', 'sealbuild.js'), 'utf8');
  assert.doesNotMatch(page, /fetch\(|XMLHttpRequest|WebSocket|https?:\/\//);
});
