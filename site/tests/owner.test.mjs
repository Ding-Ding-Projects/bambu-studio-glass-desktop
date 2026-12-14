// Tests for the First account owner example rules (src/owner-core.js) and its page script.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const O = require('../src/owner-core.js');
const sam = { name: 'Sam', email: 'sam@example.com', password: 'blue-kettle-on-a-hill' };
const kit = { name: 'Kit', email: 'kit@example.com', password: 'seven-quiet-orange-boats' };

test('the first account becomes the owner and a later one is refused', async () => {
  const s = O.server({ iter: 1000 });
  const a = await O.register(s, sam);
  assert.equal(a.ok, true);
  assert.equal(a.account.role, 'owner');
  assert.equal(a.stored.hash.length, 64);
  assert.ok(!JSON.stringify(s).includes(sam.password));
  const b = await O.register(s, kit);
  assert.equal(b.ok, false);
  assert.equal(b.refused, true);
  assert.equal(s.owner, 'sam@example.com');
  assert.equal(s.accounts.length, 1);
});

test('two registrations at once: exactly one owner, the one that arrived first', async () => {
  for (const order of [[sam, kit], [kit, sam]]) {
    const s = O.server({ iter: 1000 });
    const outs = await Promise.all(order.map((p) => O.register(s, p)));
    assert.deepEqual(outs.map((o) => o.ok), [true, false]);
    assert.equal(s.owner, order[0].email);
  }
  // many at once
  const s = O.server({ iter: 500 });
  const many = await Promise.all(Array.from({ length: 8 }, (_, i) => O.register(s, { name: `P${i}`, email: `p${i}@example.com`, password: 'a-long-enough-password' })));
  assert.equal(many.filter((o) => o.ok).length, 1);
});

test('the checks refuse bad input before anything is kept', async () => {
  assert.equal(O.check(sam).length, 0);
  assert.match(O.check({ ...sam, name: ' ' })[0], /display name/);
  assert.match(O.check({ ...sam, email: 'sam' })[0], /email/);
  assert.match(O.check({ ...sam, password: 'short' })[0], /12/);
  assert.match(O.check({ ...sam, password: 'sam-is-my-password' })[0], /name part/);
  const s = O.server({ iter: 500 });
  assert.equal((await O.register(s, { ...sam, password: 'short' })).ok, false);
  assert.equal(s.owner, null);
});

test('sign in checks the kept hash and says the same for a wrong email or password', async () => {
  const s = O.server({ iter: 1000 });
  await O.register(s, sam);
  assert.equal((await O.signIn(s, 'SAM@example.com', sam.password)).ok, true);
  const w1 = await O.signIn(s, 'sam@example.com', 'wrong-password-here');
  const w2 = await O.signIn(s, 'nobody@example.com', sam.password);
  assert.equal(w1.ok, false);
  assert.equal(w1.problem, w2.problem);
  assert.equal(O.same('abcd', 'abcd'), true);
  assert.equal(O.same('abcd', 'abce'), false);
});

test('the hash is PBKDF2-SHA256 as published', async () => {
  // RFC 7914 test vector for PBKDF2-HMAC-SHA256, P="passwd", S="salt", c=1, dkLen=64 (first 32 bytes)
  const h = await O.hash('passwd', new TextEncoder().encode('salt'), 1);
  assert.equal(h, '55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc');
});

test('startup removes old setup-code files and says how ownership works', () => {
  const s = O.startup('docker', ['setup-code.txt', 'farm.db'], false, () => '14:00:01');
  assert.deepEqual([...s.removed], ['setup-code.txt']);
  assert.deepEqual([...s.kept], ['farm.db']);
  assert.ok(s.log.some((l) => /first account created becomes the owner/.test(l)));
  assert.ok(O.startup('other', [], true, () => '14:00:01').log.some((l) => /registration is closed/.test(l)));
  assert.throws(() => O.startup('nope', [], false, () => ''));
  for (const [, t] of O.SAID) assert.match(t, /owner/);
});

test('the page script keeps nothing and sends nothing', () => {
  for (const f of ['src/owner.js', 'src/owner-core.js']) {
    const js = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.ok(!/localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest|WebSocket|sendBeacon|importScripts\(|\bimport\(/.test(js), f);
  }
});
