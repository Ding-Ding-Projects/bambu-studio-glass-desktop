// The built-in authenticator: time-based one-time codes (RFC 6238) for any account, kept on this
// computer. Each entry's secret is sealed with the system's own store when it has one and never goes
// to the window: the window gets names, settings and the current and next codes only. The list can
// be exported without secrets, or with them after the two-key confirmation in the window.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { base32, unbase32, totp } = require('./locks.cjs');

const FILE = 'authenticator.json';
const ALGORITHMS = { 'SHA-1': 'sha1', 'SHA-256': 'sha256', 'SHA-512': 'sha512' };
const MAX = 200;
const ISSUER_SEP = ':';

const clean = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '');
const algName = (a) => {
  const s = String(a || 'SHA1').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s === 'SHA1' ? 'SHA-1' : s === 'SHA256' ? 'SHA-256' : s === 'SHA512' ? 'SHA-512' : '';
};

// Checks one entry's settings and secret. Returns { entry } or { error, field }.
function checkEntry(raw) {
  const name = clean(raw.name, 80);
  if (!name) return { error: 'Give the entry a name, such as the site it is for.', field: 'name' };
  const secretText = String(raw.secret || '').toUpperCase().replace(/[\s=-]/g, '');
  const key = unbase32(secretText);
  if (!key || key.length < 10) return { error: 'That secret is not a base32 secret of at least 16 characters (letters A to Z and digits 2 to 7).', field: 'secret' };
  if (key.length > 128) return { error: 'That secret is too long.', field: 'secret' };
  const algorithm = algName(raw.algorithm);
  if (!algorithm) return { error: 'The algorithm must be SHA-1, SHA-256 or SHA-512.', field: 'algorithm' };
  const digits = Number(raw.digits ?? 6);
  if (!Number.isInteger(digits) || digits < 6 || digits > 8) return { error: 'Codes are 6, 7 or 8 digits.', field: 'digits' };
  const period = Number(raw.period ?? 30);
  if (!Number.isInteger(period) || period < 10 || period > 300) return { error: 'The period is 10 to 300 seconds.', field: 'period' };
  return { entry: { name, account: clean(raw.account, 120), group: clean(raw.group, 40), algorithm, digits, period, secret: base32(key) } };
}

// Reads an otpauth://totp/ link: label "Issuer:account", then secret, issuer, algorithm, digits, period.
function parseLink(text) {
  let u;
  try { u = new URL(String(text || '').trim()); } catch { return { error: 'That is not an otpauth link. It starts with otpauth://totp/.' }; }
  if (u.protocol !== 'otpauth:') return { error: 'That is not an otpauth link. It starts with otpauth://totp/.' };
  if (u.hostname.toLowerCase() !== 'totp') return { error: 'Only time-based codes (totp) are supported, not counter-based (hotp) ones.' };
  let label = '';
  try { label = decodeURIComponent(u.pathname.replace(/^\//, '')); } catch { label = u.pathname.replace(/^\//, ''); }
  const at = label.indexOf(ISSUER_SEP);
  const fromLabel = at >= 0 ? label.slice(0, at).trim() : '';
  const account = at >= 0 ? label.slice(at + 1).trim() : label.trim();
  const p = u.searchParams;
  const issuer = (p.get('issuer') || fromLabel || '').trim();
  return checkEntry({ name: issuer || account || 'Account', account: issuer ? account : '', secret: p.get('secret') || '',
    algorithm: p.get('algorithm') || 'SHA1', digits: p.get('digits') || 6, period: p.get('period') || 30, group: '' });
}

const linkFor = (e, secret) => {
  const label = encodeURIComponent(e.account ? `${e.name}:${e.account}` : e.name);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(e.name)}&algorithm=${e.algorithm.replace('-', '')}&digits=${e.digits}&period=${e.period}`;
};
const group = (code) => (code.length === 8 ? `${code.slice(0, 4)} ${code.slice(4)}` : code.length === 7 ? `${code.slice(0, 4)} ${code.slice(4)}` : `${code.slice(0, 3)} ${code.slice(3)}`);

function createAuthenticator({ dir, safeStorage = null, now = () => Date.now() }) {
  const file = path.join(dir, FILE);
  const load = () => {
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (d && typeof d === 'object' && d.entries && typeof d.entries === 'object' && Array.isArray(d.order)) return d;
    } catch { /* new or unreadable: start empty */ }
    return { order: [], entries: {} };
  };
  const save = (d) => {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(d, null, 1), { mode: 0o600 });
    fs.renameSync(tmp, file);
  };
  const sealed = () => !!(safeStorage && safeStorage.isEncryptionAvailable && safeStorage.isEncryptionAvailable());
  const seal = (s) => (sealed() ? { enc: safeStorage.encryptString(s).toString('base64') } : { plain: s });
  const unseal = (o) => { try { return o && o.enc ? safeStorage.decryptString(Buffer.from(o.enc, 'base64')) : (o && o.plain) || ''; } catch { return ''; } };
  const ids = (d) => d.order.filter((id) => d.entries[id]);

  function codesFor(e, t = now()) {
    const key = unbase32(unseal(e.secret));
    if (!key) return { code: '', next: '', left: 0 };
    const s = t / 1000;
    const alg = ALGORITHMS[e.algorithm] || 'sha1';
    return { code: group(totp(key, s, e.digits, e.period, alg)), next: group(totp(key, s + e.period, e.digits, e.period, alg)), left: e.period - Math.floor(s % e.period) };
  }
  const pub = (id, e, t) => ({ id, name: e.name, account: e.account, group: e.group, algorithm: e.algorithm, digits: e.digits, period: e.period, ...codesFor(e, t) });

  function list() {
    const d = load();
    const t = now();
    return { entries: ids(d).map((id) => pub(id, d.entries[id], t)), sealed: sealed() };
  }
  function add(raw) {
    const r = raw && raw.link ? parseLink(raw.link) : checkEntry(raw || {});
    if (r.error) return { ok: false, error: r.error, field: r.field };
    const d = load();
    if (ids(d).length >= MAX) return { ok: false, error: `The authenticator holds up to ${MAX} entries.` };
    if (raw && raw.link && raw.group) r.entry.group = clean(raw.group, 40);
    for (const id of ids(d)) {
      if (unseal(d.entries[id].secret) === r.entry.secret) return { ok: false, error: `This secret is already here, as ${d.entries[id].name}.` };
    }
    const id = crypto.randomBytes(6).toString('hex');
    const { secret, ...rest } = r.entry;
    d.entries[id] = { ...rest, secret: seal(secret), made: new Date(now()).toISOString() };
    d.order.push(id);
    save(d);
    return { ok: true, entry: pub(id, d.entries[id], now()) };
  }
  function update(id, raw = {}) {
    const d = load();
    const e = d.entries[id];
    if (!e) return { ok: false, error: 'That entry is gone.' };
    if ('name' in raw) { const n = clean(raw.name, 80); if (!n) return { ok: false, error: 'An entry needs a name.', field: 'name' }; e.name = n; }
    if ('account' in raw) e.account = clean(raw.account, 120);
    if ('group' in raw) e.group = clean(raw.group, 40);
    save(d);
    return { ok: true, entry: pub(id, e, now()) };
  }
  function move(id, by) {
    const d = load();
    const order = ids(d);
    const i = order.indexOf(id);
    const j = i + (by < 0 ? -1 : 1);
    if (i < 0 || j < 0 || j >= order.length) return { ok: false };
    [order[i], order[j]] = [order[j], order[i]];
    d.order = order;
    save(d);
    return { ok: true };
  }
  function remove(id) {
    const d = load();
    if (!d.entries[id]) return { ok: true };
    delete d.entries[id];
    d.order = ids(d);
    save(d);
    return { ok: true };
  }
  function current(id) { const e = load().entries[id]; return e ? codesFor(e).code.replace(/\s/g, '') : ''; }
  // An export: without secrets it lists names and settings and says so; with them, each entry's otpauth link.
  function exportText({ secrets = false } = {}) {
    const d = load();
    const entries = ids(d).map((id) => {
      const e = d.entries[id];
      const out = { name: e.name, account: e.account, group: e.group, algorithm: e.algorithm, digits: e.digits, period: e.period };
      if (secrets) out.link = linkFor(e, unseal(e.secret));
      return out;
    });
    return { count: entries.length, text: JSON.stringify({ app: 'Bambu Studio Glass', kind: 'authenticator', exported: new Date(now()).toISOString(), secrets: secrets ? 'included' : 'left out', entries }, null, 1) };
  }
  return { list, add, update, move, remove, current, exportText, file };
}

// The clock check reads the Date header of the update server the app already talks to.
function skewFrom(dateHeader, sentAt, receivedAt) {
  const server = Date.parse(dateHeader || '');
  if (!Number.isFinite(server)) return null;
  const mid = (sentAt + receivedAt) / 2;
  const skew = Math.round((mid - server) / 1000);
  return Math.abs(skew) <= 2 ? 0 : skew;
}

function registerAuthenticatorIpc({ ipcMain, app, safeStorage, clipboard, dialog, getWin, fetch }) {
  const auth = createAuthenticator({ dir: app.getPath('userData'), safeStorage });
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  ipcMain.handle('auth:list', () => ({ ok: true, ...auth.list() }));
  ipcMain.handle('auth:add', (_e, raw) => auth.add(raw && typeof raw === 'object' ? {
    link: str(raw.link, 2000), name: str(raw.name, 200), account: str(raw.account, 300), group: str(raw.group, 100), secret: str(raw.secret, 300),
    algorithm: str(raw.algorithm, 20), digits: Number(raw.digits) || 6, period: Number(raw.period) || 30,
  } : {}));
  ipcMain.handle('auth:update', (_e, id, raw) => auth.update(str(id, 20), raw && typeof raw === 'object' ? Object.fromEntries(['name', 'account', 'group'].filter((k) => k in raw).map((k) => [k, str(raw[k], 300)])) : {}));
  ipcMain.handle('auth:move', (_e, id, by) => auth.move(str(id, 20), Number(by)));
  ipcMain.handle('auth:remove', (_e, id) => auth.remove(str(id, 20)));
  ipcMain.handle('auth:copy', (_e, id) => {
    const code = auth.current(str(id, 20));
    if (!code) return { ok: false };
    clipboard.writeText(code);
    setTimeout(() => { try { if (clipboard.readText() === code) clipboard.writeText(''); } catch { /* the app may be closing */ } }, 30000).unref?.();
    return { ok: true };
  });
  ipcMain.handle('auth:export', async (_e, opts) => {
    const secrets = !!(opts && opts.secrets);
    const r = await dialog.showSaveDialog(getWin(), { title: secrets ? 'Export the authenticator with secrets' : 'Export the authenticator list', defaultPath: secrets ? 'authenticator-with-secrets.json' : 'authenticator-list.json', filters: [{ name: 'Authenticator list', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    const { count, text } = auth.exportText({ secrets });
    await fs.promises.writeFile(r.filePath, text, { mode: 0o600 });
    return { ok: true, count, name: path.basename(r.filePath) };
  });
  ipcMain.handle('auth:clock', async () => {
    const sentAt = Date.now();
    try {
      const res = await fetch('https://api.github.com/', { method: 'HEAD', headers: { 'User-Agent': 'Bambu-Studio-Glass' } });
      const skew = skewFrom(res.headers.get('date'), sentAt, Date.now());
      return skew === null ? { ok: false, error: 'The time server gave no time.' } : { ok: true, skew };
    } catch { return { ok: false, error: 'The clock could not be checked: no connection.' }; }
  });
  return auth;
}

module.exports = { createAuthenticator, registerAuthenticatorIpc, parseLink, checkEntry, skewFrom, linkFor, ALGORITHMS };
