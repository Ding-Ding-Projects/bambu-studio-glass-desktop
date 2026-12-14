// Rules for the page "First account owner example": on a fresh print-farm server with accounts,
// the first account created becomes the owner and nobody else can. The check and the write happen
// inside one lock, so two people pressing Create together cannot both win. Passwords are kept only
// as a PBKDF2-SHA256 hash with its own salt. Pure functions and a small server object, no storage.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(globalThis);
  else root.BSG_OWNER = factory(root);
})(typeof window === 'object' ? window : globalThis, function (G) {
  'use strict';
  const ITER = 210000;
  const enc = new TextEncoder();
  const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

  /** Checks a registration. Returns a list of problems, empty when it can go ahead. */
  function check(input) {
    const out = [];
    const name = String(input.name || '').trim();
    const email = String(input.email || '').trim();
    const pw = String(input.password || '');
    if (!name) out.push('Type a display name.');
    else if (name.length > 60) out.push('The display name must be 60 characters or fewer.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) out.push('Type an email address like sam@example.com.');
    if (pw.length < 12) out.push('The password must be at least 12 characters.');
    else if (pw.length > 256) out.push('The password must be 256 characters or fewer.');
    else if (email && pw.toLowerCase().includes(email.split('@')[0].toLowerCase()) && email.split('@')[0].length >= 3) out.push('The password must not contain the name part of the email.');
    return out;
  }

  /** PBKDF2-SHA256 of a password with a salt, as hex. */
  async function hash(password, saltBytes, iter = ITER) {
    const key = await G.crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await G.crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: iter }, key, 256);
    return hex(bits);
  }
  /** Compares two hex strings in time that does not depend on where they differ. */
  function same(a, b) {
    if (a.length !== b.length) return false;
    let d = 0;
    for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return d === 0;
  }

  /** A lock with one holder at a time, in arrival order. The page uses the browser's own lock when there is one. */
  function makeLock() {
    let tail = Promise.resolve();
    return (fn) => {
      const run = tail.then(fn, fn);
      tail = run.then(() => {}, () => {});
      return run;
    };
  }

  /** A fresh server: no owner, no accounts. */
  function server(opts = {}) {
    return { owner: null, accounts: [], iter: opts.iter || ITER, lock: opts.lock || makeLock(), events: [] };
  }

  /**
   * Registers an account. On a server with no owner the first one to commit becomes the owner;
   * once there is an owner, open registration is closed and the answer points to sign-in.
   * The owner check and the write sit inside one lock: that is the transaction.
   */
  async function register(srv, input, now = () => Date.now()) {
    const problems = check(input);
    if (problems.length) return { ok: false, problems };
    const email = String(input.email).trim().toLowerCase();
    const salt = G.crypto.getRandomValues(new Uint8Array(16));
    return srv.lock(async () => {
      if (srv.owner) { srv.events.push({ at: now(), what: 'refused', email }); return { ok: false, refused: true, problems: ['This server already has an owner. Sign in instead, or ask the owner for an invitation.'] }; }
      const h = await hash(String(input.password), salt, srv.iter);
      const acct = { name: String(input.name).trim(), email, role: 'owner', salt: hex(salt), hash: h, iter: srv.iter, created: now() };
      srv.accounts.push(acct);
      srv.owner = email;
      srv.events.push({ at: now(), what: 'owner', email });
      return { ok: true, account: { name: acct.name, email, role: 'owner' }, stored: { salt: acct.salt, hash: acct.hash, iter: acct.iter } };
    });
  }

  /** Signs in by checking the password against the kept hash. Says the same for an unknown email and a wrong password. */
  async function signIn(srv, email, password) {
    const a = srv.accounts.find((x) => x.email === String(email || '').trim().toLowerCase());
    const salt = a ? Uint8Array.from(a.salt.match(/../g).map((x) => parseInt(x, 16))) : new Uint8Array(16);
    const h = await hash(String(password || ''), salt, a ? a.iter : srv.iter);
    if (!a || !same(h, a.hash)) return { ok: false, problem: 'That email and password do not match an account here.' };
    return { ok: true, account: { name: a.name, email: a.email, role: a.role } };
  }

  // ---------------------------------------------------------------- Startup
  const HOSTS = {
    docker: { label: 'Docker', first: 'docker compose up, container print-farm' },
    appliance: { label: 'Appliance', first: 'Appliance image 0.1, first boot' },
    other: { label: 'Other host', first: 'Non-Docker host, service print-farm' },
  };
  const OLD_FILES = /^(setup-code\.txt|first-run-token|bootstrap\.key)$/;
  /** What the server does when it starts: removes setup-code files from older versions and says how ownership works. */
  function startup(host, files, hasOwner, clock) {
    const h = HOSTS[host];
    if (!h) throw new Error(`Unknown host ${host}.`);
    const log = [h.first, `${clock(0)} Looking for old setup-code files`];
    const removed = files.filter((f) => OLD_FILES.test(f));
    for (const f of removed) log.push(`${clock(0)} Removed ${f} from an older version`);
    if (!removed.length) log.push(`${clock(0)} None found`);
    log.push(`${clock(0)} No setup code is used`);
    log.push(hasOwner ? `${clock(1)} The owner is set: open registration is closed` : `${clock(1)} No owner yet: the first account created becomes the owner`);
    log.push(`${clock(1)} Listening on port 8080`);
    return { log, removed, kept: files.filter((f) => !OLD_FILES.test(f)) };
  }

  const SAID = [
    ['Setup form', 'The first account created becomes the owner.'],
    ['Appliance console', 'No setup code. The first account to register is the owner.'],
    ['Launcher output', 'Open the address above. The first account created becomes the owner.'],
    ['Deployment app', 'After deploy, the first sign-up becomes the owner.'],
    ['README setup section', 'There is no setup code: the first account created becomes the owner.'],
  ];

  return Object.freeze({ ITER, check, hash, same, makeLock, server, register, signIn, HOSTS, startup, SAID });
});
