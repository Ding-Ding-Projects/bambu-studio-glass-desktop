// Locks on elements: one-time codes against the RFC test values, making and opening locks with
// each mix, wrong tries and the wait, pairing an authenticator, removing a lock, the profile history
// leaving the locks file out, the QR maker matching the website's copy, and the page's wiring.
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const L = require('../locks.cjs');
const S = require('../storage.cjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-locks-'));
const root = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('one-time codes match the RFC 4226 and RFC 6238 test values', () => {
  const key = Buffer.from('12345678901234567890');
  assert.deepStrictEqual([0, 1, 2, 9].map((c) => L.hotp(key, c)), ['755224', '287082', '359152', '520489']);
  assert.strictEqual(L.totp(key, 59, 8), '94287082');
  assert.strictEqual(L.totp(key, 1111111109, 8), '07081804');
  assert.strictEqual(L.totp(key, 2000000000, 8), '69279037');
  // A code from one step before or after counts; two steps away does not.
  const now = 1700000000;
  assert.ok(L.codeMatches(key, L.totp(key, now - 30), now));
  assert.ok(L.codeMatches(key, L.totp(key, now + 30), now));
  assert.ok(!L.codeMatches(key, L.totp(key, now + 90), now));
  assert.ok(!L.codeMatches(key, 'abcdef', now));
});

test('base32 goes both ways and the setup address carries the standard values', () => {
  const b = Buffer.from('hello world, glass');
  assert.deepStrictEqual(L.unbase32(L.base32(b)), b);
  assert.strictEqual(L.base32(Buffer.from('foobar')), 'MZXW6YTBOI');
  assert.strictEqual(L.unbase32('not base32!'), null);
  const a = L.otpAddress('JBSWY3DPEHPK3PXP', 'Card: Printer');
  assert.match(a, /^otpauth:\/\/totp\/Bambu%20Studio%20Glass%3ACard%3A%20Printer\?secret=JBSWY3DPEHPK3PXP&issuer=Bambu%20Studio%20Glass&algorithm=SHA1&digits=6&period=30$/);
});

test('a PIN lock opens with its PIN only, counts wrong tries, then waits a minute', () => {
  let t = 1_000_000;
  const locks = L.createLocks({ dir: tmp(), now: () => t });
  assert.strictEqual(locks.make('ws-prepare', 'Tab: Prepare', { kinds: ['pin'], pin: '12' }).field, 'pin');
  assert.ok(locks.make('ws-prepare', 'Tab: Prepare', { kinds: ['pin'], pin: '4821' }).ok);
  const saved = fs.readFileSync(locks.file, 'utf8');
  assert.ok(!saved.includes('4821'), 'the PIN itself is never written');
  assert.strictEqual(locks.list()[0].open, false);
  let r = locks.tryOpen('ws-prepare', { pin: '0000' });
  assert.match(r.error, /Wrong PIN\. 4 tries left, then a 1 minute wait\./);
  for (let i = 0; i < 3; i += 1) locks.tryOpen('ws-prepare', { pin: '0000' });
  r = locks.tryOpen('ws-prepare', { pin: '0000' });
  assert.match(r.error, /Wait 1 minute/);
  r = locks.tryOpen('ws-prepare', { pin: '4821' });
  assert.ok(!r.ok && r.waitMs > 0, 'even the right PIN waits');
  t += L.WAIT_MS + 1;
  r = locks.tryOpen('ws-prepare', { pin: '4821' });
  assert.ok(r.ok && r.open);
  assert.strictEqual(locks.list()[0].open, true);
  locks.relock('ws-prepare');
  assert.strictEqual(locks.list()[0].open, false);
});

test('only the six mixes are accepted, and every factor of a mix must match', () => {
  const locks = L.createLocks({ dir: tmp() });
  assert.strictEqual(L.MIXES.length, 6);
  assert.match(locks.make('card-x', 'Card: X', { kinds: [] }).error, /six mixes/);
  assert.match(locks.make('card-x', 'Card: X', { kinds: ['otp'] }).error, /six mixes/);
  assert.match(locks.make('bad id!', 'X', { kinds: ['pin'], pin: '1234' }).error, /cannot be locked/);
  assert.strictEqual(locks.make('card-x', 'Card: X', { kinds: ['pin', 'password'], pin: '1234', password: 'short' }).field, 'password');
  assert.ok(locks.make('card-x', 'Card: X', { kinds: ['pin', 'password'], pin: '1234', password: 'long enough' }).ok);
  assert.match(locks.tryOpen('card-x', { pin: '1234', password: 'wrong one!' }).error, /Wrong answer/);
  assert.ok(locks.tryOpen('card-x', { pin: '1234', password: 'long enough' }).ok);
  assert.match(locks.make('card-y', 'Card: Y', { kinds: ['password', 'otp'], password: 'long enough' }).error, /Pair an authenticator first/);
});

test('pairing arms only after a current code, then the lock needs the password and the code', () => {
  let t = 1_700_000_000_000;
  const locks = L.createLocks({ dir: tmp(), now: () => t });
  const p = locks.pairStart('Card: Printer');
  assert.ok(p.ok && /^[A-Z2-7]{32}$/.test(p.secret));
  assert.strictEqual(p.uri, L.otpAddress(p.secret, 'Card: Printer'));
  const key = L.unbase32(p.secret);
  assert.match(locks.pairConfirm(p.pairing, '000000').error, /does not match/);
  assert.match(locks.make('card-printer', 'Card: Printer', { kinds: ['password', 'otp'], password: 'glass-sample-pw', pairing: p.pairing }).error, /Pair an authenticator first/);
  assert.ok(locks.pairConfirm(p.pairing, L.totp(key, t / 1000)).ok);
  assert.ok(locks.make('card-printer', 'Card: Printer', { kinds: ['password', 'otp'], password: 'glass-sample-pw', pairing: p.pairing }).ok);
  assert.match(locks.pairConfirm(p.pairing, L.totp(key, t / 1000)).error, /expired/, 'a pairing is used once');
  assert.ok(!locks.tryOpen('card-printer', { password: 'glass-sample-pw', code: '123456' }).ok);
  t += 120000;
  assert.ok(locks.tryOpen('card-printer', { password: 'glass-sample-pw', code: L.totp(key, t / 1000) }).ok);
  // A pairing left open goes after 15 minutes.
  const q = locks.pairStart('Tab: Device');
  t += 16 * 60000;
  locks.pairStart('Tab: Other');
  assert.match(locks.pairConfirm(q.pairing, '123456').error, /expired/);
});

test('the secret is sealed by the system store when it has one', () => {
  const box = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(`sealed:${s}`), decryptString: (b) => b.toString().slice(7) };
  let t = 1_700_000_000_000;
  const locks = L.createLocks({ dir: tmp(), safeStorage: box, now: () => t });
  const p = locks.pairStart('Tab: Prepare');
  const key = L.unbase32(p.secret);
  locks.pairConfirm(p.pairing, L.totp(key, t / 1000));
  assert.ok(locks.make('ws-prepare', 'Tab: Prepare', { kinds: ['pin', 'otp'], pin: '2468', pairing: p.pairing }).ok);
  const saved = JSON.parse(fs.readFileSync(locks.file, 'utf8'))['ws-prepare'];
  assert.ok(saved.otp.enc && !saved.otp.plain && !JSON.stringify(saved).includes(p.secret));
  assert.ok(locks.tryOpen('ws-prepare', { pin: '2468', code: L.totp(key, t / 1000) }).ok);
});

test('a lock can be removed only while it is open', () => {
  const locks = L.createLocks({ dir: tmp() });
  locks.make('aside-props', 'Panel: Properties', { kinds: ['password'], password: 'open sesame' });
  assert.match(locks.remove('aside-props').error, /Unlock it first/);
  locks.tryOpen('aside-props', { password: 'open sesame' });
  assert.ok(locks.remove('aside-props').ok);
  assert.deepStrictEqual(locks.list(), []);
});

test('the profile history and its move leave the locks file out', () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'prefs.json'), '{}');
  fs.writeFileSync(path.join(d, 'locks.json'), '{}');
  assert.ok(!S.trackedFiles(d).includes('locks.json'));
  assert.ok(S.GITIGNORE.includes('/locks.json'));
  assert.ok(S.SECRETS['locks.json']);
});

test('the QR maker is the website\'s own, below its header', () => {
  const body = (rel) => read(rel).slice(read(rel).indexOf('(() => {'));
  assert.strictEqual(body('app/ui/lib/qr.js'), body('site/src/qr-core.js'));
});

test('the Locks page is wired in', () => {
  const html = read('app/ui/index.html');
  assert.match(html, /<section id="ws-locks" class="g-ws" role="tabpanel" aria-label="Locks" hidden>/);
  assert.ok(html.indexOf('lib/qr.js') < html.indexOf('locks.js"'));
  assert.match(read('app/ui/shell.js'), /'locks'/);
  assert.match(read('app/ui/shell.js'), /Lock this element/);
  assert.match(read('app/ui/workspacetabs.js'), /locks: '/);
  const pre = read('app/preload.cjs');
  for (const ch of ['locks:list', 'locks:pair-start', 'locks:pair-confirm', 'locks:make', 'locks:open', 'locks:relock', 'locks:remove', 'locks:copy-secret']) assert.ok(pre.includes(ch), ch);
  assert.match(read('app/main.cjs'), /registerLocksIpc\(/);
  const page = read('app/ui/locks.js');
  assert.match(page, /Just for fun, never security/);
  assert.match(page, /inert = true/);
  assert.match(page, /match\.test\(/);
});
