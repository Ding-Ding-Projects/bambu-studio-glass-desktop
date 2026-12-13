// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');

const scrypt = promisify(crypto.scrypt);
const SID = /^[a-f0-9]{64}$/;
const newValue = () => crypto.randomBytes(32).toString('hex');
const lifetime = 12 * 60 * 60 * 1000;
const equal = (left, right) => typeof left === 'string' && typeof right === 'string'
  && Buffer.byteLength(left) === Buffer.byteLength(right)
  && crypto.timingSafeEqual(Buffer.from(left), Buffer.from(right));
const digest = async (password, salt) => (await scrypt(password, salt, 64)).toString('hex');

function fail(status, message) {
  return Object.assign(new Error(message), { status });
}

async function instanceCookieName(dir) {
  const file = path.join(dir, 'session-instance-id');
  let value;
  try { value = await fs.readFile(file, 'utf8'); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const temporary = path.join(dir, '.session-instance-' + newValue() + '.tmp');
    try {
      await fs.writeFile(temporary, crypto.randomBytes(16).toString('hex'), { flag: 'wx', mode: 0o600 });
      try { await fs.link(temporary, file); }
      catch (linkError) { if (linkError.code !== 'EEXIST') throw linkError; }
    } finally { await fs.rm(temporary, { force: true }); }
    value = await fs.readFile(file, 'utf8');
  }
  if (!/^[a-f0-9]{32}$/.test(value)) throw new Error('The hosted instance session identity is invalid.');
  return 'bsgsid_' + value;
}

async function createAuth(dir, { onSessionEnd = () => {} } = {}) {
  const cookieName = await instanceCookieName(dir);
  const cookiePrefix = cookieName + '=';
  const ownerFile = path.join(dir, 'owner.json');
  const sessions = new Map();
  const limits = new Map();
  let active = 0;

  async function owner() {
    try {
      const current = JSON.parse(await fs.readFile(ownerFile, 'utf8'));
      if (typeof current.username !== 'string' || !SID.test(current.salt) || !/^[a-f0-9]{128}$/.test(current.hash)) {
        throw fail(503, 'The account storage cannot be read.');
      }
      return current;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  function idFor(req) {
    const value = String(req.headers.cookie || '').split(';').map((item) => item.trim()).find((item) => item.startsWith(cookiePrefix))?.slice(cookiePrefix.length);
    return SID.test(value || '') ? value : '';
  }

  function revoke(id) {
    const ended = sessions.get(id);
    if (!ended) return;
    sessions.delete(id);
    onSessionEnd(ended);
  }

  function session(req) {
    const id = idFor(req);
    const value = sessions.get(id);
    if (value && value.expires > Date.now()) return value;
    revoke(id);
    return null;
  }

  function cookie(res, req, id, maxAge, secure) {
    const suffix = secure || req.socket.encrypted ? '; Secure' : '';
    res.setHeader('Set-Cookie', cookiePrefix + id + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + maxAge + suffix);
  }

  function establish(res, req, username, secure) {
    const now = Date.now();
    for (const [id, value] of sessions) if (value.expires <= now) revoke(id);
    revoke(idFor(req));
    while (sessions.size >= 64) revoke(sessions.keys().next().value);
    const id = newValue();
    const csrf = newValue();
    sessions.set(id, { csrf, username, expires: now + lifetime });
    cookie(res, req, id, lifetime / 1000, secure);
    return { authenticated: true, setupRequired: false, csrf };
  }

  async function authenticate(req, res, input, register, secure) {
    const username = typeof input?.username === 'string' ? input.username.trim() : '';
    const password = input?.password;
    if (!/^[\p{L}\p{N}][\p{L}\p{N}._@+-]{0,127}$/u.test(username) || typeof password !== 'string' || password.length > 256 || password.length < (register ? 12 : 1)) {
      throw fail(400, register ? 'Enter a valid username and a password of at least 12 characters.' : 'Enter your username and password.');
    }
    const now = Date.now();
    for (const [key, value] of limits) if (value.until <= now) limits.delete(key);
    const address = req.socket.remoteAddress || '';
    const attempt = limits.get(address) || { count: 0, until: now + 60_000 };
    if (active >= 4 || attempt.count >= 10 || (!limits.has(address) && limits.size >= 1024)) {
      throw fail(429, 'Too many sign-in attempts. Try again shortly.');
    }
    attempt.count += 1;
    limits.set(address, attempt);
    active += 1;
    try {
      const current = await owner();
      if (register) {
        if (current) throw fail(409, 'An owner already exists. Sign in to continue.');
        const salt = newValue();
        const record = { username, salt, hash: await digest(password, salt) };
        const temporary = path.join(dir, 'owner-' + newValue() + '.tmp');
        try {
          await fs.writeFile(temporary, JSON.stringify(record), { flag: 'wx', mode: 0o600 });
          await fs.link(temporary, ownerFile);
        } catch (error) {
          if (error.code === 'EEXIST') throw fail(409, 'An owner already exists. Sign in to continue.');
          throw error;
        } finally {
          await fs.rm(temporary, { force: true });
        }
      } else {
        const hash = await digest(password, current?.salt || 'unregistered');
        if (!current || !equal(current.hash, hash) || !equal(current.username, username)) throw fail(401, 'The username or password is incorrect.');
      }
      limits.delete(address);
      return establish(res, req, username, secure);
    } finally {
      active -= 1;
    }
  }

  function logout(req, res, secure) {
    revoke(idFor(req));
    cookie(res, req, '', 0, secure);
  }

  return { owner, session, authenticate, logout, verify(req, current) { return equal(req.headers['x-csrf-token'], current.csrf); } };
}

module.exports = { createAuth, fail };
