// The built-in authenticator: codes against the RFC 6238 values for SHA-1, SHA-256 and SHA-512,
// reading otpauth links, checks on typed entries, the store (sealed secrets, order, rename, remove,
// duplicates), exports with and without secrets, the clock check and the page's wiring.
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Au = require('../authenticator.cjs');
const L = require('../locks.cjs');
const S = require('../storage.cjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-auth-'));
const root = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const plain = (code) => code.replace(/\s/g, '');

test('codes match the RFC 6238 test values for all three algorithms', () => {
  const k1 = Buffer.from('12345678901234567890');
  const k256 = Buffer.from('12345678901234567890123456789012');
  const k512 = Buffer.from('1234567890123456789012345678901234567890123456789012345678901234');
  assert.strictEqual(L.totp(k1, 59, 8, 30, 'sha1'), '94287082');
  assert.strictEqual(L.totp(k256, 59, 8, 30, 'sha256'), '46119246');
  assert.strictEqual(L.totp(k512, 59, 8, 30, 'sha512'), '90693936');
  assert.strictEqual(L.totp(k256, 1111111109, 8, 30, 'sha256'), '68084774');
  assert.strictEqual(L.totp(k512, 20000000000, 8, 30, 'sha512'), '47863826');
});

test('an otpauth link gives the name, account and settings', () => {
  const r = Au.parseLink('otpauth://totp/Example%20Site:you%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=Example%20Site&algorithm=SHA256&digits=8&period=60');
  assert.deepStrictEqual(r.entry, { name: 'Example Site', account: 'you@example.com', group: '', algorithm: 'SHA-256', digits: 8, period: 60, secret: 'JBSWY3DPEHPK3PXP' });
  assert.strictEqual(Au.parseLink('otpauth://totp/alice?secret=JBSWY3DPEHPK3PXP').entry.name, 'alice');
  assert.match(Au.parseLink('https://example.com').error, /not an otpauth link/);
  assert.match(Au.parseLink('otpauth://hotp/x?secret=JBSWY3DPEHPK3PXP&counter=1').error, /counter-based/);
  assert.match(Au.parseLink('otpauth://totp/x?secret=ABC').error, /base32/);
  // A link written back holds the same values.
  const e = Au.parseLink(Au.linkFor(r.entry, r.entry.secret)).entry;
  assert.deepStrictEqual(e, r.entry);
});

test('typed entries are checked field by field', () => {
  const ok = { name: 'Site', secret: 'jbsw y3dp ehpk 3pxp' };
  assert.strictEqual(Au.checkEntry(ok).entry.secret, 'JBSWY3DPEHPK3PXP');
  assert.strictEqual(Au.checkEntry({ ...ok, name: ' ' }).field, 'name');
  assert.strictEqual(Au.checkEntry({ ...ok, secret: 'not-a-secret' }).field, 'secret');
  assert.strictEqual(Au.checkEntry({ ...ok, algorithm: 'MD5' }).field, 'algorithm');
  assert.strictEqual(Au.checkEntry({ ...ok, digits: 9 }).field, 'digits');
  assert.strictEqual(Au.checkEntry({ ...ok, period: 5 }).field, 'period');
});

test('the store seals secrets, keeps order, renames, refuses duplicates and removes', () => {
  const box = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(`sealed:${s}`), decryptString: (b) => b.toString().slice(7) };
  let t = 1_700_000_005_000;
  const au = Au.createAuthenticator({ dir: tmp(), safeStorage: box, now: () => t });
  const a = au.add({ name: 'One', secret: 'JBSWY3DPEHPK3PXP', group: 'Work' });
  const b = au.add({ link: 'otpauth://totp/Two?secret=GEZDGNBVGY3TQOJQ&digits=8', group: 'Home' });
  assert.ok(a.ok && b.ok);
  assert.match(au.add({ name: 'Again', secret: 'JBSWY3DPEHPK3PXP' }).error, /already here, as One/);
  const saved = fs.readFileSync(au.file, 'utf8');
  assert.ok(!saved.includes('JBSWY3DPEHPK3PXP') && saved.includes('"enc"'), 'secrets are sealed');
  const l = au.list();
  assert.strictEqual(l.sealed, true);
  assert.deepStrictEqual(l.entries.map((e) => e.name), ['One', 'Two']);
  assert.ok(l.entries.every((e) => !('secret' in e)), 'the window never gets a secret');
  const key = L.unbase32('JBSWY3DPEHPK3PXP');
  assert.strictEqual(plain(l.entries[0].code), L.totp(key, t / 1000));
  assert.strictEqual(plain(l.entries[0].next), L.totp(key, t / 1000 + 30));
  assert.strictEqual(l.entries[0].left, 5);
  assert.match(l.entries[1].code, /^\d{4} \d{4}$/);
  assert.strictEqual(l.entries[1].group, 'Home');
  assert.ok(au.move(b.entry.id, -1).ok);
  assert.deepStrictEqual(au.list().entries.map((e) => e.name), ['Two', 'One']);
  assert.ok(!au.move(b.entry.id, -1).ok, 'the top one cannot move up');
  assert.ok(au.update(a.entry.id, { name: 'One renamed', group: '' }).ok);
  assert.strictEqual(au.update(a.entry.id, { name: '' }).field, 'name');
  assert.strictEqual(au.current(a.entry.id), L.totp(key, t / 1000));
  assert.ok(au.remove(a.entry.id).ok);
  assert.deepStrictEqual(au.list().entries.map((e) => e.name), ['Two']);
});

test('the list export leaves secrets out and says so; the full export carries links', () => {
  const au = Au.createAuthenticator({ dir: tmp() });
  au.add({ name: 'Site', account: 'me', secret: 'JBSWY3DPEHPK3PXP' });
  const lean = JSON.parse(au.exportText().text);
  assert.strictEqual(lean.secrets, 'left out');
  assert.ok(!JSON.stringify(lean).includes('JBSWY3DPEHPK3PXP'));
  const full = JSON.parse(au.exportText({ secrets: true }).text);
  assert.strictEqual(full.secrets, 'included');
  assert.strictEqual(Au.parseLink(full.entries[0].link).entry.secret, 'JBSWY3DPEHPK3PXP');
});

test('the clock check reads the server time and ignores a small difference', () => {
  const server = Date.parse('Sun, 13 Dec 2026 22:00:00 GMT');
  assert.strictEqual(Au.skewFrom('Sun, 13 Dec 2026 22:00:00 GMT', server + 40000, server + 42000), 41);
  assert.strictEqual(Au.skewFrom('Sun, 13 Dec 2026 22:00:00 GMT', server - 31000, server - 29000), -30);
  assert.strictEqual(Au.skewFrom('Sun, 13 Dec 2026 22:00:00 GMT', server + 1000, server + 1500), 0);
  assert.strictEqual(Au.skewFrom('', 0, 0), null);
});

test('the profile history leaves the authenticator file out', () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'prefs.json'), '{}');
  fs.writeFileSync(path.join(d, 'authenticator.json'), '{}');
  assert.ok(!S.trackedFiles(d).includes('authenticator.json'));
  assert.ok(S.GITIGNORE.includes('/authenticator.json'));
  assert.ok(S.SECRETS['authenticator.json']);
});

test('the Authenticator page is wired in', () => {
  assert.match(read('app/ui/index.html'), /<section id="ws-authenticator" class="g-ws" role="tabpanel" aria-label="Authenticator" hidden>/);
  assert.match(read('app/ui/index.html'), /<script src="authenticator.js"><\/script>/);
  assert.match(read('app/ui/shell.js'), /'authenticator'[,\]]/);
  assert.match(read('app/ui/workspacetabs.js'), /authenticator: '/);
  const pre = read('app/preload.cjs');
  for (const ch of ['auth:list', 'auth:add', 'auth:update', 'auth:move', 'auth:remove', 'auth:copy', 'auth:export', 'auth:clock']) assert.ok(pre.includes(ch), ch);
  assert.match(read('app/main.cjs'), /registerAuthenticatorIpc\(/);
  const page = read('app/ui/authenticator.js');
  assert.match(page, /confirmTwoKey\(\{ title: 'Export with secrets\?'/);
  assert.match(page, /confirmTwoKey\(\{ title: `Remove /);
  assert.ok(!/\.secret\b/.test(page), 'the page never reads a secret');
});
