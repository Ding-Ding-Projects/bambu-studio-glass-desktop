// Tests for the signing example (src/selfsign-core.js): a real CRX3 package signed with a project key
// passes the browser's checks, a changed byte or a missing signature fails, and the scan finds keys.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const S = require('../src/selfsign-core.js');
const zip = new Uint8Array([80, 75, 5, 6, ...new Array(18).fill(0)]);

test('a signed CRX3 package passes and its signature checks with Node too', async () => {
  const keys = await S.makeKey(2048);
  const crx = await S.makeCrx(zip, keys);
  const out = await S.verifyCrx(crx.bytes);
  assert.equal(out.ok, true, out.message);
  assert.equal(out.id, crx.id);
  assert.match(crx.id, /^[a-p]{32}$/);
  const id = createHash('sha256').update(crx.spki).digest().subarray(0, 16);
  assert.equal(S.extensionId(id), crx.id);
  // Read the header by hand and check the signature with Node's own crypto
  const b = Buffer.from(crx.bytes);
  assert.equal(b.subarray(0, 4).toString(), 'Cr24');
  assert.equal(b.readUInt32LE(4), 3);
  const hlen = b.readUInt32LE(8);
  const parts = S.readFields(b.subarray(12, 12 + hlen));
  const proof = S.readFields(parts.find((p) => p.num === 2).bytes);
  const signed = parts.find((p) => p.num === 10000).bytes;
  const len = Buffer.alloc(4); len.writeUInt32LE(signed.length);
  const data = Buffer.concat([Buffer.from('CRX3 SignedData\x00'), len, signed, b.subarray(12 + hlen)]);
  const key = createPublicKey({ key: Buffer.from(proof.find((p) => p.num === 1).bytes), format: 'der', type: 'spki' });
  assert.equal(verify('sha256', data, key, Buffer.from(proof.find((p) => p.num === 2).bytes)), true);
});

test('a changed byte, a wrong magic or no signature fails', async () => {
  const keys = await S.makeKey(2048);
  const crx = await S.makeCrx(zip, keys);
  const t = crx.bytes.slice(); t[t.length - 5] ^= 1;
  assert.match((await S.verifyCrx(t)).message, /changed after it was signed/);
  const m = crx.bytes.slice(); m[0] = 0;
  assert.match((await S.verifyCrx(m)).message, /does not start with Cr24/);
  const header = S.field(10000, S.field(1, new Uint8Array(16)));
  const bare = new Uint8Array([...new TextEncoder().encode('Cr24'), 3, 0, 0, 0, header.length, 0, 0, 0, ...header, ...zip]);
  assert.match((await S.verifyCrx(bare)).message, /no signature/);
});

test('only outputs whose format demands it are signed, and nothing in today\'s release does', () => {
  assert.equal(S.OUTPUTS.filter((o) => o.here && o.need).length, 0);
  assert.ok(S.OUTPUTS.find((o) => o.id === 'crx').need);
  assert.ok(!S.OUTPUTS.find((o) => o.id === 'setup').need);
  assert.deepEqual(S.NEVER, ['Public certificate authority', 'Paid certificate', 'Signing service', 'Timestamp service']);
});

test('the scan finds private key material and passes clean files', () => {
  assert.equal(S.scanText(S.LEAK_SAMPLE.name, S.LEAK_SAMPLE.text).found[0].line, 2);
  for (const f of S.SAMPLE_FILES) assert.deepEqual(S.scanText(f.name, f.text).found, [], f.name);
  assert.equal(S.scanText('signing.pfx', '').found.length, 1);
  assert.equal(S.scanText('k.json', '{"kty":"RSA","n":"x","e":"AQAB","d":"secret"}').found[0].what, 'A private key in JSON Web Key form');
});

test('the page scripts send nothing anywhere and keep the private key in the tab', () => {
  const src = readFileSync(new URL('../src/selfsign.js', import.meta.url), 'utf8') + readFileSync(new URL('../src/selfsign-core.js', import.meta.url), 'utf8');
  for (const bad of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon(', 'localStorage.setItem(', 'import(', "exportKey('pkcs8'", "exportKey('jwk'"]) assert.ok(!src.includes(bad), bad);
  assert.match(src, /generateKey\([\s\S]*?\}, false, \['sign', 'verify'\]\)/);
});
