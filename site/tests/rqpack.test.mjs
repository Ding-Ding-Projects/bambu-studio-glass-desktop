// Tests for Quick pack on a hosted machine: the encrypted stream decrypts back exactly, every part is
// checked against the hash recorded before upload, and a changed, dropped, reordered or cut part fails
// before anything is decrypted.
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src');
const dist = join(here, '..', 'dist');
const box = { crypto: globalThis.crypto, btoa: globalThis.btoa, TextEncoder, TextDecoder, Uint8Array, DataView, BigInt, Number, Math, String, Array, Error, Object };
runInNewContext(readFileSync(join(src, 'rqpack-core.js'), 'utf8'), box);
const Q = box.BSG_RQ;
const enc = new TextEncoder();
const files = [{ path: 'Archive/plate 1.gcode', bytes: enc.encode('G1 X10 Y10\n'.repeat(5000)) }, { path: 'Archive/notes.txt', bytes: enc.encode('Ink: PETG\n') }, { path: 'Archive/empty.txt', bytes: new Uint8Array(0) }];

test('a job password is long and new each time', () => {
  const a = Q.makePassword();
  assert.equal(a.length, 43);
  assert.match(a, /^[A-Za-z0-9_-]+$/);
  assert.notEqual(a, Q.makePassword());
  assert.ok(Q.ITER >= 210000);
});

test('files bundle, encrypt, split, rejoin and decrypt back exactly', async () => {
  const pw = Q.makePassword();
  const stream = await Q.encrypt(Q.bundle(files), pw, 4096);
  const parts = await Q.split(stream, Math.ceil(stream.length / 3));
  assert.deepEqual([...parts.map((p) => p.name)], ['part-01.bin', 'part-02.bin', 'part-03.bin']);
  assert.equal((await Q.checkParts(parts, parts)).length, 0);
  const back = Q.unbundle(await Q.decrypt(Q.join(parts), pw));
  assert.equal(back.length, 3);
  for (const [n, f] of back.entries()) {
    assert.equal(f.path, files[n].path);
    assert.equal(await Q.sha256(f.bytes), await Q.sha256(files[n].bytes));
  }
});

test('a changed, missing or reordered part fails its check', async () => {
  const stream = await Q.encrypt(Q.bundle(files), Q.makePassword(), 4096);
  const parts = await Q.split(stream, Math.ceil(stream.length / 3));
  const changed = parts.map((p) => ({ name: p.name, bytes: p.bytes.slice() }));
  changed[1].bytes[10] ^= 1;
  const bad = await Q.checkParts(changed, parts);
  assert.equal(bad.length, 1);
  assert.equal(bad[0].name, 'part-02.bin');
  assert.match(bad[0].why, /hash recorded before upload/);
  assert.ok((await Q.checkParts(parts.slice(0, 2), parts)).length > 0);
  assert.ok((await Q.checkParts([parts[1], parts[0], parts[2]], parts)).length > 0);
});

test('decryption refuses a wrong password, a changed byte and a cut stream', async () => {
  const pw = Q.makePassword();
  const stream = await Q.encrypt(Q.bundle(files), pw, 4096);
  await assert.rejects(() => Q.decrypt(stream, Q.makePassword()), /failed its check/);
  const changed = stream.slice(); changed[changed.length - 40] ^= 1;
  await assert.rejects(() => Q.decrypt(changed, pw), /failed its check/);
  const cut = stream.slice(0, 33 + 2 * (4096 + 16));
  await assert.rejects(() => Q.decrypt(cut, pw), /failed its check/);
  await assert.rejects(() => Q.decrypt(stream.slice(0, 33 + 2 * (4096 + 16) + 4), pw), /cut short/);
  await assert.rejects(() => Q.decrypt(enc.encode('not a stream at all, sorry'.repeat(3)), pw), /not a packed stream/);
});

test('the public log holds no file names and the checks before starting add up', () => {
  assert.equal(Q.leaksNames(['12:00:00  part 1 of 3 uploaded, 155 KB'], files), false);
  assert.equal(Q.leaksNames(['12:00:00  copied plate 1.gcode'], files), true);
  const c = Q.preflight({ bytes: 3.8 * 1073741824 });
  assert.match(c[0].val, /8\.4 needed/);
  assert.match(c[2].val, /1\.5 of 1\.5 GB, 3 parts/);
  assert.equal(Q.STAGES.length, 8);
});

test('the tab sends nothing', { skip: !existsSync(join(dist, 'vdisk.html')) && 'the website is not built' }, () => {
  const html = readFileSync(join(dist, 'vdisk.html'), 'utf8');
  assert.ok(html.includes('id="hosted"') && html.includes('data-rq-run'));
  const js = readFileSync(join(src, 'rqpack.js'), 'utf8') + readFileSync(join(src, 'rqpack-core.js'), 'utf8');
  assert.ok(!/localStorage|fetch\(|XMLHttpRequest|WebSocket|sendBeacon/.test(js));
});
