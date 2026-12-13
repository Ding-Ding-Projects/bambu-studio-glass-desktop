// Tests for the School mode security key: the answer a key gives is checked in the browser against
// the kept public half. Run with: node --test site/tests/
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { test } from 'node:test';
import { webcrypto } from 'node:crypto';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');
const box = { crypto: webcrypto, btoa, atob, TextDecoder, TextEncoder, Uint8Array, JSON };
box.globalThis = box;
vm.runInNewContext(readFileSync(join(here, '..', 'src', 'seckey-core.js'), 'utf8'), box);
const SK = box.BSG_SECKEY;
const ORIGIN = 'https://x.test';
const subtle = webcrypto.subtle;

// raw r||s to DER, the way a key sends it
function toDer(raw) {
  const int = (b) => { let v = [...b]; while (v.length > 1 && v[0] === 0 && v[1] < 0x80) v.shift(); if (v[0] >= 0x80) v = [0, ...v]; return [0x02, v.length, ...v]; };
  const body = [...int(raw.slice(0, 32)), ...int(raw.slice(32))];
  return new Uint8Array([0x30, body.length, ...body]);
}

async function setup() {
  const pair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const spki = new Uint8Array(await subtle.exportKey('spki', pair.publicKey));
  const rawId = webcrypto.getRandomValues(new Uint8Array(16));
  const lock = SK.lockFrom({ rawId, response: { getPublicKey: () => spki, getPublicKeyAlgorithm: () => -7 } });
  const answer = async (challenge, { origin = ORIGIN, type = 'webauthn.get', flags = 0x01, id = rawId, tamper = false } = {}) => {
    const cdj = new TextEncoder().encode(JSON.stringify({ type, challenge: SK.b64u(challenge), origin }));
    const auth = new Uint8Array(37); auth[32] = flags;
    const hash = new Uint8Array(await subtle.digest('SHA-256', cdj));
    const signed = new Uint8Array([...auth, ...hash]);
    const raw = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, signed));
    if (tamper) raw[5] ^= 0xff;
    return { rawId: id, response: { clientDataJSON: cdj.buffer, authenticatorData: auth.buffer, signature: toDer(raw).buffer } };
  };
  return { lock, answer };
}

test('a right answer from the kept key turns School mode off', async () => {
  const { lock, answer } = await setup();
  assert.equal(lock.kind, 'key'); assert.equal(lock.alg, -7);
  const ch = webcrypto.getRandomValues(new Uint8Array(32));
  assert.equal(await SK.verify(lock, await answer(ch), ch, ORIGIN, subtle), true);
});

test('a wrong challenge, address, kind, key id, signature or no touch is refused', async () => {
  const { lock, answer } = await setup();
  const ch = webcrypto.getRandomValues(new Uint8Array(32));
  const other = webcrypto.getRandomValues(new Uint8Array(32));
  assert.equal(await SK.verify(lock, await answer(other), ch, ORIGIN, subtle), false);
  assert.equal(await SK.verify(lock, await answer(ch, { origin: 'https://y.test' }), ch, ORIGIN, subtle), false);
  assert.equal(await SK.verify(lock, await answer(ch, { type: 'webauthn.create' }), ch, ORIGIN, subtle), false);
  assert.equal(await SK.verify(lock, await answer(ch, { id: new Uint8Array(16) }), ch, ORIGIN, subtle), false);
  assert.equal(await SK.verify(lock, await answer(ch, { flags: 0 }), ch, ORIGIN, subtle), false);
  assert.equal(await SK.verify(lock, await answer(ch, { tamper: true }), ch, ORIGIN, subtle), false);
  assert.equal(await SK.verify({ kind: 'pin' }, await answer(ch), ch, ORIGIN, subtle), false);
});

test('a signature from another key is refused', async () => {
  const a = await setup(); const b = await setup();
  const ch = webcrypto.getRandomValues(new Uint8Array(32));
  const ans = await b.answer(ch);
  ans.rawId = SK.unb64u(a.lock.id);
  assert.equal(await SK.verify(a.lock, ans, ch, ORIGIN, subtle), false);
});

test('DER signatures turn into r and s side by side, short parts padded', () => {
  const raw = new Uint8Array(64); raw[31] = 7; raw.fill(0x90, 32);
  assert.deepEqual([...SK.derToRaw(toDer(raw))], [...raw]);
  assert.throws(() => SK.derToRaw(new Uint8Array([0x31, 0])));
  assert.equal(SK.b64u(SK.unb64u('AQID_-8')), 'AQID_-8');
});

test('the key keeps only the public half, and a lock with an unknown kind of signature is refused', () => {
  assert.throws(() => SK.lockFrom({ rawId: new Uint8Array(4), response: { getPublicKey: () => new Uint8Array(4), getPublicKeyAlgorithm: () => -8 } }));
  const o = SK.createOptions('School mode', new Uint8Array(32), new Uint8Array(16));
  assert.equal(o.publicKey.attestation, 'none');
  assert.deepEqual([...o.publicKey.pubKeyCredParams.map((p) => p.alg)], [-7, -257]);
});

test('the built settings page offers a security key and lists what School mode leaves out', { skip: !existsSync(join(dist, 'settings.html')) }, () => {
  const html = readFileSync(join(dist, 'settings.html'), 'utf8');
  assert.match(html, /data-value="key"[^>]*>.*Security key/s);
  assert.match(html, /seckey-core\.js/);
  assert.equal((html.match(/<li data-item[^>]*>[^]*?slout/g) || []).length >= 8, true);
  assert.ok(existsSync(join(dist, 'seckey-core.js')));
});
