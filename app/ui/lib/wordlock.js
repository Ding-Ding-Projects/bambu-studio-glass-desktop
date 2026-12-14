// Words behind a lock: your own words file can be sealed with a PIN or a password, so the words
// only you use show in the window only after the lock opens, and never in the settings file, its
// backup, the window title, problem reports or the lock dialogs. The checks behind the leak scan
// live here too. Nothing here touches the page; the window (ui/wordlock.js) and the tests load it.
// The PIN or password is never kept: PBKDF2 (SHA-256, 150000 rounds) turns it into 512 bits. The
// first half is kept to tell a wrong one; the second half is the AES-GCM key for the words.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgWordLock = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const subtle = () => globalThis.crypto.subtle;
  const ROUNDS = 150000;
  const b64 = (u8) => { const a = new Uint8Array(u8); let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const rand = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

  async function derive(secret, salt) {
    const base = await subtle().importKey('raw', new TextEncoder().encode(String(secret)), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(await subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: ROUNDS }, base, 512));
    const key = await subtle().importKey('raw', bits.slice(32), 'AES-GCM', false, ['encrypt', 'decrypt']);
    return { check: b64(bits.slice(0, 32)), key };
  }
  async function encrypt(key, entries) {
    const iv = rand(12);
    const data = await subtle().encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(entries)));
    return { iv: b64(iv), data: b64(data) };
  }
  const sameText = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

  // A new lock around these entries. meta: { name, bytes, relock }.
  async function seal(entries, secret, kind, meta = {}) {
    const salt = b64(rand(16));
    const { check, key } = await derive(secret, salt);
    const box = await encrypt(key, entries);
    return { lock: { kind, salt, check, ...box, count: Object.keys(entries).length, name: String(meta.name || '').slice(0, 200), bytes: meta.bytes | 0, relock: meta.relock !== false }, key };
  }
  // The same lock with new entries, sealed with the key from an open lock.
  async function reseal(lock, key, entries, meta = {}) {
    const box = await encrypt(key, entries);
    return { ...lock, ...box, count: Object.keys(entries).length, name: String(meta.name ?? lock.name).slice(0, 200), bytes: (meta.bytes ?? lock.bytes) | 0 };
  }
  // The entries and the key, or null for a wrong PIN or password.
  async function open(lock, secret) {
    const { check, key } = await derive(secret, lock.salt);
    if (!sameText(check, lock.check)) return null;
    const plain = await subtle().decrypt({ name: 'AES-GCM', iv: unb64(lock.iv) }, key, unb64(lock.data));
    return { entries: JSON.parse(new TextDecoder().decode(plain)), key };
  }

  // ---------- Which of your words are only yours ----------
  const WORD = /[\p{L}\p{N}_]+(?:['’-][\p{L}\p{N}_]+)*/gu;
  const tokens = (s) => String(s || '').toLowerCase().match(WORD) || [];
  // appText: the app's own English (every text it can show). A word the app already uses says
  // nothing about you; a word only you use must never show while the words are locked.
  function classify(entries, appText) {
    const own = new Set(tokens(appText));
    return Object.entries(entries || {}).map(([plain, mine]) => {
      const t = tokens(mine);
      const same = t.join(' ') === tokens(plain).join(' ');
      return { plain, mine, onlyYours: !same && t.length > 0 && !t.every((w) => own.has(w)) };
    });
  }
  // Every one of the phrases that appears in a text as a whole word or phrase, each once.
  function findIn(text, phrases) {
    const s = String(text || '');
    const out = [];
    for (const p of phrases) {
      const t = tokens(p);
      if (!t.length) continue;
      const re = new RegExp(`(?<![\\p{L}\\p{N}_])${t.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^\\p{L}\\p{N}_]+')}(?![\\p{L}\\p{N}_])`, 'iu');
      if (re.test(s)) out.push(p);
    }
    return out;
  }

  // The places your words must never reach before the lock opens, checked by the leak scan.
  const SURFACES = [
    { id: 'window', name: 'The window while locked', help: 'Every text and accessible name, drawn with your words off.' },
    { id: 'title', name: 'Window title and taskbar name', help: 'What the taskbar and the window switcher show.' },
    { id: 'settings', name: 'Saved settings file', help: 'With a lock set your words are sealed in it; without one they are plain text.' },
    { id: 'backup', name: 'Settings backup file', help: 'The last good copy of the settings file.' },
    { id: 'aside', name: 'Damaged settings set aside', help: 'A settings file that could not be read is kept aside, never deleted.' },
    { id: 'problems', name: 'Problem reports', help: 'The text Copy report puts on the clipboard.' },
    { id: 'dialogs', name: 'Lock and unlock dialogs', help: 'They always use the app\'s own words.' },
  ];

  // The shape kept in the settings file.
  function lockOk(l) {
    if (!l || typeof l !== 'object' || Array.isArray(l)) return false;
    const keys = ['kind', 'salt', 'check', 'iv', 'data', 'count', 'name', 'bytes', 'relock'];
    return Object.keys(l).every((k) => keys.includes(k)) && keys.every((k) => k in l) &&
      (l.kind === 'pin' || l.kind === 'password') && /^[A-Za-z0-9+/=]{16,64}$/.test(l.salt) && /^[A-Za-z0-9+/=]{40,64}$/.test(l.check) &&
      /^[A-Za-z0-9+/=]{16,24}$/.test(l.iv) && typeof l.data === 'string' && l.data.length >= 24 && l.data.length <= 1200000 && /^[A-Za-z0-9+/=]+$/.test(l.data) &&
      Number.isInteger(l.count) && l.count > 0 && l.count <= 5000 && typeof l.name === 'string' && l.name.length <= 200 && !/[\u0000-\u001f<>]/.test(l.name) &&
      Number.isInteger(l.bytes) && l.bytes >= 0 && l.bytes <= 262144 && typeof l.relock === 'boolean';
  }

  return { ROUNDS, seal, reseal, open, tokens, classify, findIn, SURFACES, lockOk };
});
