// Tests for building a private project on a public builder (src/encbuild-core.js): a payload sealed in
// the page opens with the builder's own script in Node and the other way round, a wrong key or a
// changed byte stops the run, the workflow is valid YAML, and the scan finds private names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const E = require('../src/encbuild-core.js');
const yaml = require('../../app/node_modules/js-yaml');

const withDir = async (fn) => {
  const dir = mkdtempSync(join(tmpdir(), 'encb-'));
  try { writeFileSync(join(dir, 'payload.mjs'), E.SCRIPT); mkdirSync(join(dir, 'payloads')); return await fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};
const run = (dir, args, key) => spawnSync(process.execPath, ['payload.mjs', ...args], { cwd: dir, env: { PATH: process.env.PATH, PAYLOAD_KEY: key }, encoding: 'utf8' });

test('a payload sealed in the page opens with the builder script, and its sealed output opens in the page', async () => {
  const key = await E.makeKey();
  const text = await E.keyText(key);
  const id = E.opaqueId();
  assert.match(id, /^[0-9a-f]{6}$/);
  const data = new TextEncoder().encode('payload bytes for the build');
  const blob = await E.seal(data, key, id);
  await withDir(async (dir) => {
    writeFileSync(join(dir, 'payloads', `${id}.enc`), blob);
    const r = run(dir, ['open', id, 'out.bin'], text);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(new Uint8Array(readFileSync(join(dir, 'out.bin'))), data);
    const s = run(dir, ['seal', id, 'out.bin', 'back.enc'], text);
    assert.equal(s.status, 0, s.stderr);
    const back = await E.open(readFileSync(join(dir, 'back.enc')), await E.keyFrom(text), id);
    assert.equal(back.ok, true);
    assert.deepEqual(back.bytes, data);
    const wrong = run(dir, ['open', id, 'x.bin'], await E.keyText(await E.makeKey()));
    assert.equal(wrong.status, 2);
    assert.match(wrong.stderr, /Exact blocker/);
    assert.equal(run(dir, ['open', id, 'x.bin'], '').status, 2);
    assert.equal(run(dir, ['open', 'ffffff', 'x.bin'], text).status, 2);
  });
});

test('a changed byte, another id or a wrong key does not open', async () => {
  const key = await E.makeKey();
  const blob = await E.seal(new Uint8Array([1, 2, 3]), key, 'abc123');
  const changed = blob.slice();
  changed[changed.length - 20] ^= 1;
  assert.equal((await E.open(changed, key, 'abc123')).ok, false);
  assert.equal((await E.open(blob, key, 'abc124')).ok, false);
  assert.equal((await E.open(blob, await E.makeKey(), 'abc123')).ok, false);
  assert.equal((await E.open(new Uint8Array(40), key, 'abc123')).ok, false);
  assert.equal((await E.open(blob, key, 'abc123')).ok, true);
  await assert.rejects(E.keyFrom('AAAA'), /32 bytes/);
});

test('the builder workflow is valid YAML and takes only an opaque id', () => {
  const doc = yaml.load(E.WORKFLOW);
  assert.deepEqual(Object.keys(doc.on.workflow_dispatch.inputs), ['id']);
  assert.equal(doc.permissions.contents, 'read');
  assert.ok(doc.jobs.build.steps.some((s) => /payload\.mjs open/.test(s.run || '')));
});

test('the public files name nothing private, and a leaking README is caught', async () => {
  const key = await E.makeKey();
  const id = E.opaqueId();
  const bytes = await E.seal(new TextEncoder().encode('Bambu Studio Glass source, tag v0.0.14-sample'), key, id);
  const clean = E.scan(E.publicFiles({ id, bytes }, false), E.PRIVATE_NAMES);
  assert.equal(clean.filter((r) => r.found.length).length, 0);
  const leak = E.scan(E.publicFiles({ id, bytes }, true), E.PRIVATE_NAMES);
  const hit = leak.find((r) => r.found.length);
  assert.equal(hit.name, 'README.md');
  assert.ok(hit.found.includes('Bambu Studio Glass'));
  assert.deepEqual(E.route(true).map((s) => s.state), ['ok', 'bad', 'bad']);
});
