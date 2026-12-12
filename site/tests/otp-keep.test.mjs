// One-time code accounts kept locked, the setup address and checking a typed-back code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('../src/tools.js');
const secret = T.base32Decode(T.TEST_SECRET);

test('base32 encodes back to the same secret', () => {
  assert.equal(T.base32Encode(secret), T.TEST_SECRET);
  for (let n = 1; n < 40; n++) {
    const b = Uint8Array.from({ length: n }, (_, i) => (i * 37 + n) & 255);
    assert.deepEqual([...T.base32Decode(T.base32Encode(b))], [...b]);
  }
  assert.equal(T.newSecret().length, 20);
});

test('the setup address reads back as the same account', () => {
  const a = { name: 'Print farm', issuer: 'Bambu Studio Glass', secret, algorithm: 'SHA256', digits: 8, period: 60 };
  const url = T.otpAuthUrl(a);
  assert.match(url, /^otpauth:\/\/totp\/Bambu%20Studio%20Glass:Print%20farm\?/);
  const p = T.parseOtpAuth(url);
  assert.deepEqual({ issuer: p.issuer, account: p.account, algorithm: p.algorithm, digits: p.digits, period: p.period }, { issuer: 'Bambu Studio Glass', account: 'Print farm', algorithm: 'SHA256', digits: 8, period: 60 });
  assert.equal(p.secret, T.TEST_SECRET);
  assert.doesNotMatch(T.otpAuthUrl({ name: 'Plain', issuer: '', secret, algorithm: 'SHA1', digits: 6, period: 30 }), /algorithm|digits|period|issuer/);
});

test('a typed-back code matches its step, the one before or the one after', async () => {
  const a = { secret, algorithm: 'SHA1', digits: 8, period: 30 };
  assert.equal(await T.checkCode(a, '9428 7082', 59), 0);
  assert.equal(await T.checkCode(a, '94287082', 89), -1);
  assert.equal(await T.checkCode(a, '94287082', 29), 1);
  assert.equal(await T.checkCode(a, '94287082', 200), null);
  await assert.rejects(T.checkCode(a, '942870', 59), /8 digits/);
  await assert.rejects(T.checkCode(a, '9428a082', 59), /only the digits/);
});

test('kept accounts are sealed, hold no secret in the clear and open only with the passphrase', async () => {
  const accounts = [{ name: 'Test account', issuer: 'RFC 6238', secret, algorithm: 'SHA1', digits: 6, period: 30 }];
  await assert.rejects(T.sealVault(accounts, 'short'), /at least 8/);
  const rec = await T.sealVault(accounts, 'correct horse battery', { rounds: 100000 });
  assert.equal(rec.schema, 'bsg-otp-vault/1');
  const text = JSON.stringify(rec);
  assert.ok(!text.includes(T.TEST_SECRET) && !text.includes('Test account'));
  const back = await T.openVault(rec, 'correct horse battery');
  assert.equal(back.length, 1);
  assert.equal(back[0].name, 'Test account');
  assert.equal(T.base32Encode(back[0].secret), T.TEST_SECRET);
  await assert.rejects(T.openVault(rec, 'wrong horse battery'), /does not open/);
  const changed = Object.assign({}, rec, { data: rec.data.slice(0, -4) + (rec.data.slice(-4) === 'AAAA' ? 'BBBB' : 'AAAA') });
  await assert.rejects(T.openVault(changed, 'correct horse battery'), /does not open/);
  await assert.rejects(T.openVault(Object.assign({}, rec, { rounds: 10 }), 'correct horse battery'), /not in a form/);
});
