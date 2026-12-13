// Locks on elements: a tab, a card or a panel can be locked with a PIN, a password, a code from an
// authenticator app, or a mix of them. This keeps out curious clicks, not a determined person: the
// recovery is deleting the app's data folder. PINs and passwords are kept only as salted scrypt
// hashes; an authenticator secret is encrypted with the system's own store when it has one. Wrong
// answers count per lock: five, then a wait of one minute that doubles with each lockout, up to
// eight minutes. An element opened stays open until the app closes or it is locked again.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { registerLadderIpc } = require('./ladder.cjs');

const FILE = 'locks.json';
const TRIES = 5;
const WAIT_MS = 60000;
const WAIT_MAX = 8 * WAIT_MS;
// The wait after the nth lockout (counting from 0): 1, 2, 4, then 8 minutes.
const waitFor = (n) => Math.min(WAIT_MS * 2 ** n, WAIT_MAX);
const minutes = (ms) => { const m = Math.round(ms / 60000); return `${m} ${m === 1 ? 'minute' : 'minutes'}`; };
const KINDS = ['pin', 'password', 'otp'];
// The six mixes the lock wizard offers, in its order.
const MIXES = [['pin'], ['password'], ['pin', 'password'], ['password', 'otp'], ['pin', 'otp'], ['pin', 'password', 'otp']];
const ISSUER = 'Bambu Studio Glass';

// ---------- Base32 and one-time codes (RFC 4226 and RFC 6238) ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(buf) {
  let bits = 0, value = 0, out = '';
  for (const b of buf) { value = (value << 8) | b; bits += 8; while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function unbase32(text) {
  const s = String(text).toUpperCase().replace(/[\s=-]/g, '');
  if (!/^[A-Z2-7]+$/.test(s)) return null;
  let bits = 0, value = 0;
  const out = [];
  for (const ch of s) { value = (value << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
function hotp(key, counter, digits = 6, algorithm = 'sha1') {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac(algorithm, key).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 10 ** digits).padStart(digits, '0');
}
const totp = (key, unixSeconds, digits = 6, period = 30, algorithm = 'sha1') => hotp(key, Math.floor(unixSeconds / period), digits, algorithm);
// A code from the step before or after counts too, for a clock that is a little off.
function codeMatches(key, code, unixSeconds) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return false;
  return [0, -1, 1].some((s) => crypto.timingSafeEqual(Buffer.from(totp(key, unixSeconds + s * 30)), Buffer.from(c)));
}
const otpAddress = (secret, label) => `otpauth://totp/${encodeURIComponent(`${ISSUER}:${label}`)}?secret=${secret}&issuer=${encodeURIComponent(ISSUER)}&algorithm=SHA1&digits=6&period=30`;

// ---------- PIN and password checks ----------
function checkPin(pin) { return /^\d{4,8}$/.test(String(pin || '')) ? '' : 'A PIN is 4 to 8 digits.'; }
function checkPassword(pw) { const s = String(pw || ''); return s.length < 8 ? 'A password is at least 8 characters.' : s.length > 200 ? 'A password is at most 200 characters.' : ''; }
function hash(text, salt = crypto.randomBytes(16)) {
  return { salt: salt.toString('base64'), hash: crypto.scryptSync(String(text).normalize('NFC'), salt, 32).toString('base64') };
}
function same(text, rec) {
  if (!rec || typeof rec.salt !== 'string' || typeof rec.hash !== 'string') return false;
  const want = Buffer.from(rec.hash, 'base64');
  const got = crypto.scryptSync(String(text || '').normalize('NFC'), Buffer.from(rec.salt, 'base64'), 32);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

// ---------- The store ----------
// store({ dir, safeStorage, now }) keeps locks.json in dir. A lock: { name, kinds, pin?, password?,
// otp?: { enc | plain }, made }. Nothing else is written there.
function createLocks({ dir, safeStorage = null, now = () => Date.now() }) {
  const file = path.join(dir, FILE);
  const open = new Set();
  const tries = new Map();
  const pending = new Map();   // pairing id to { secret, label, made, paired }
  const load = () => {
    try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; } catch { return {}; }
  };
  const save = (d) => {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(d, null, 1), { mode: 0o600 });
    fs.renameSync(tmp, file);
  };
  const seal = (secret) => (safeStorage && safeStorage.isEncryptionAvailable && safeStorage.isEncryptionAvailable()
    ? { enc: safeStorage.encryptString(secret).toString('base64') } : { plain: secret });
  const unseal = (o) => { try { return o.enc ? safeStorage.decryptString(Buffer.from(o.enc, 'base64')) : o.plain || ''; } catch { return ''; } };
  const waitLeft = (id) => { const t = tries.get(id); return t && t.until > now() ? t.until - now() : 0; };
  const outs = (id) => (tries.get(id) || {}).outs || 0;
  const pub = (id, l) => ({ id, name: l.name, kinds: l.kinds.slice(), open: open.has(id), waitMs: waitLeft(id), triesLeft: TRIES - ((tries.get(id) || {}).n || 0), lockouts: outs(id), made: l.made });
  const validId = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(id);

  function list() { const d = load(); return Object.entries(d).filter(([id, l]) => validId(id) && l && Array.isArray(l.kinds)).map(([id, l]) => pub(id, l)); }

  // Pairing: a new secret shown once, as a QR code and as text, until a current code is typed back.
  function pairStart(label) {
    const id = crypto.randomBytes(9).toString('hex');
    const secret = base32(crypto.randomBytes(20));
    const name = String(label || 'Lock').slice(0, 60);
    for (const [k, p] of pending) if (now() - p.made > 15 * 60000) pending.delete(k);
    pending.set(id, { secret, label: name, made: now(), paired: false });
    return { ok: true, pairing: id, secret, uri: otpAddress(secret, name), algorithm: 'SHA-1', digits: 6, period: 30 };
  }
  function pairConfirm(pairing, code) {
    const p = pending.get(pairing);
    if (!p) return { ok: false, error: 'This pairing has expired. Start again.' };
    if (!codeMatches(unbase32(p.secret), code, now() / 1000)) return { ok: false, error: 'That code does not match. Nothing was armed. Try the newest code.' };
    p.paired = true;
    return { ok: true };
  }
  function pairCancel(pairing) { pending.delete(pairing); return { ok: true }; }

  // make(id, name, { kinds, pin, password, pairing }): kinds must be one of the six mixes.
  function make(id, name, answers = {}) {
    if (!validId(id)) return { ok: false, error: 'That element cannot be locked.' };
    const kinds = Array.isArray(answers.kinds) ? KINDS.filter((k) => answers.kinds.includes(k)) : [];
    if (!MIXES.some((m) => m.length === kinds.length && m.every((k) => kinds.includes(k)))) return { ok: false, error: 'Pick one of the six mixes.' };
    const lock = { name: String(name || id).slice(0, 80), kinds, made: new Date(now()).toISOString() };
    if (kinds.includes('pin')) { const e = checkPin(answers.pin); if (e) return { ok: false, error: e, field: 'pin' }; lock.pin = hash(answers.pin); }
    if (kinds.includes('password')) { const e = checkPassword(answers.password); if (e) return { ok: false, error: e, field: 'password' }; lock.password = hash(answers.password); }
    if (kinds.includes('otp')) {
      const p = pending.get(answers.pairing);
      if (!p || !p.paired) return { ok: false, error: 'Pair an authenticator first: scan the code and type back the number it shows.', field: 'otp' };
      lock.otp = seal(p.secret);
      pending.delete(answers.pairing);
    }
    const d = load();
    d[id] = lock;
    save(d);
    open.delete(id);
    tries.delete(id);
    return { ok: true, lock: pub(id, lock) };
  }

  // tryOpen(id, { pin, password, code }): every factor of the lock must match.
  function tryOpen(id, answers = {}) {
    const l = load()[id];
    if (!l) return { ok: true, open: true };
    const wait = waitLeft(id);
    if (wait) return { ok: false, waitMs: wait, error: `Too many wrong tries. Wait ${Math.ceil(wait / 1000)} seconds.` };
    const good = l.kinds.every((k) => (k === 'pin' ? same(answers.pin, l.pin) : k === 'password' ? same(answers.password, l.password)
      : codeMatches(unbase32(unseal(l.otp)) || Buffer.alloc(0), answers.code, now() / 1000)));
    if (good) { open.add(id); tries.delete(id); return { ok: true, open: true, lock: pub(id, l) }; }
    const t = tries.get(id) || { n: 0, until: 0, outs: 0 };
    t.n += 1;
    let waited = 0;
    if (t.n >= TRIES) { waited = waitFor(t.outs || 0); t.until = now() + waited; t.n = 0; t.outs = (t.outs || 0) + 1; }
    tries.set(id, t);
    const what = l.kinds.length === 1 ? { pin: 'PIN', password: 'password', otp: 'code' }[l.kinds[0]] : 'answer';
    const next = minutes(waitFor(t.outs || 0));
    return waited
      ? { ok: false, waitMs: waited, error: `Wrong ${what}. Wait ${minutes(waited)} before the next try.` }
      : { ok: false, triesLeft: TRIES - t.n, error: `Wrong ${what}. ${TRIES - t.n} ${TRIES - t.n === 1 ? 'try' : 'tries'} left, then a ${next.replace('minutes', 'minute')} wait.` };
  }
  function relock(id) { open.delete(id); return { ok: true }; }
  // Removing a lock needs it open first.
  function remove(id) {
    const d = load();
    if (!d[id]) return { ok: true };
    if (!open.has(id)) return { ok: false, error: 'Unlock it first, then remove its lock.' };
    delete d[id];
    save(d);
    open.delete(id);
    return { ok: true };
  }
  // Used by the unlock ladder: ends the current wait and leaves one try, never five. The count of
  // lockouts stays, so the next wait is still doubled.
  function clearWait(id) {
    const t = tries.get(id);
    if (!t || t.until <= now()) return { ok: false, error: 'There is no wait to clear.' };
    t.until = 0;
    t.n = TRIES - 1;
    return { ok: true };
  }
  return { list, pairStart, pairConfirm, pairCancel, make, tryOpen, relock, remove, clearWait, waitLeft, file };
}

function registerLocksIpc({ ipcMain, app, safeStorage, clipboard }) {
  const locks = createLocks({ dir: app.getPath('userData'), safeStorage });
  const str = (v, max = 300) => (typeof v === 'string' ? v.slice(0, max) : '');
  const answers = (a) => (a && typeof a === 'object' ? { kinds: Array.isArray(a.kinds) ? a.kinds.map((k) => str(k, 20)) : [], pin: str(a.pin, 20), password: str(a.password, 200), code: str(a.code, 20), pairing: str(a.pairing, 40) } : {});
  ipcMain.handle('locks:list', () => ({ ok: true, locks: locks.list(), folder: app.getPath('userData') }));
  ipcMain.handle('locks:pair-start', (_e, label) => locks.pairStart(str(label, 60)));
  ipcMain.handle('locks:pair-confirm', (_e, pairing, code) => locks.pairConfirm(str(pairing, 40), str(code, 20)));
  ipcMain.handle('locks:pair-cancel', (_e, pairing) => locks.pairCancel(str(pairing, 40)));
  ipcMain.handle('locks:make', (_e, id, name, a) => locks.make(str(id, 80), str(name, 80), answers(a)));
  ipcMain.handle('locks:open', (_e, id, a) => locks.tryOpen(str(id, 80), answers(a)));
  ipcMain.handle('locks:relock', (_e, id) => locks.relock(str(id, 80)));
  ipcMain.handle('locks:remove', (_e, id) => locks.remove(str(id, 80)));
  registerLadderIpc({ ipcMain, locks });
  // The secret is copied for 30 seconds, then the clipboard is cleared if it still holds it.
  ipcMain.handle('locks:copy-secret', (_e, text) => {
    const s = str(text, 64);
    if (!/^[A-Z2-7]{16,64}$/.test(s)) return { ok: false };
    clipboard.writeText(s);
    setTimeout(() => { try { if (clipboard.readText() === s) clipboard.writeText(''); } catch { /* the app may be closing */ } }, 30000).unref?.();
    return { ok: true };
  });
  return locks;
}

module.exports = { createLocks, registerLocksIpc, base32, unbase32, hotp, totp, codeMatches, otpAddress, checkPin, checkPassword, MIXES, TRIES, WAIT_MS, WAIT_MAX, waitFor };
