// Publish to a forge, the main side. Accounts on GitHub, GitLab, Codeberg or a Forgejo or GitLab
// server at another address can be signed in at once with a personal access token. Each token is
// sealed with the system's key store under its own name and only this file reads it back: the page
// never sees a token. A publish makes a new repository (Copy and push) or forks one the person names
// (Fork), then puts this project's printer, process and Ink profiles in it with the forge's own REST
// calls, so no git install is needed. The route taken and its reason are always reported and kept
// in the publish history.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const KINDS = {
  github: { label: 'GitHub', host: 'github.com', api: () => 'https://api.github.com', custom: false },
  gitlab: { label: 'GitLab', host: 'gitlab.com', api: (h) => `https://${h}/api/v4`, custom: true },
  forgejo: { label: 'Codeberg', host: 'codeberg.org', api: (h) => `https://${h}/api/v1`, custom: true },
};
const HOST = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*(:\d{1,5})?$/i;
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(v, null, 1)); fs.renameSync(f + '.tmp', f); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The name a token is kept under; the same name is shown on the page.
const keyName = (a) => `bambu-studio-glass/forge/${a.host}/${a.user}`;
const label = (a) => (a.kind === 'forgejo' && a.host !== 'codeberg.org' ? 'Forgejo' : a.kind === 'gitlab' && a.host !== 'gitlab.com' ? 'GitLab' : KINDS[a.kind].label);

// Repository name rules of each forge, as forge-core.js on the website has them.
function checkName(kind, name) {
  const n = String(name || '');
  if (!n) return 'Give the repository a name.';
  if (n.length > 100) return 'Names can be 100 characters at most.';
  if (n === '.' || n === '..') return 'A name cannot be . or ..';
  if (/\.git$/i.test(n)) return 'A name cannot end in .git.';
  if (kind === 'gitlab' && /\.atom$/i.test(n)) return 'A name cannot end in .atom.';
  if (!/^[A-Za-z0-9._-]+$/.test(n)) return 'Use letters, digits, dots, dashes and underscores only.';
  if (kind === 'gitlab' && !/^[A-Za-z0-9_]/.test(n)) return 'GitLab names start with a letter, a digit or an underscore.';
  return '';
}
function checkUpstream(up) {
  const m = /^([A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*)\/([A-Za-z0-9._-]+)$/.exec(String(up || '').trim());
  return m ? { owner: m[1], name: m[2] } : null;
}

// The repository's files, from the profiles the Prepare page holds: Bambu Studio user presets, each
// naming the system preset it inherits and only the values changed from it.
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'profile';
const asValue = (v) => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v : JSON.stringify(v));
function profileFiles(p) {
  const project = String(p.project || 'This project').slice(0, 120);
  const out = [];
  const preset = (type, inherits, extra) => JSON.stringify({ type, from: 'User', inherits, name: `${inherits} (${project})`, ...extra }, null, 4) + '\n';
  if (p.printer) out.push({ path: `printers/${slug(p.printer)}.json`, data: preset('machine', p.printer, {}) });
  if (p.process) {
    const changes = Object.fromEntries(Object.entries(p.changes || {}).filter(([k]) => /^[a-z0-9_]+$/.test(k)).map(([k, v]) => [k, asValue(v)]));
    out.push({ path: `processes/${slug(p.process)}.json`, data: preset('process', p.process, { ...changes, compatible_printers: p.printer ? [p.printer] : [] }) });
  }
  const seen = new Set();
  for (const ink of p.inks || []) {
    if (!ink || !ink.name || seen.has(ink.name)) continue;
    seen.add(ink.name);
    out.push({ path: `inks/${slug(ink.name)}.json`, data: preset('filament', ink.name, ink.colour ? { filament_colour: [ink.colour] } : {}) });
  }
  if (!out.length) return out;
  const list = (dir) => out.filter((f) => f.path.startsWith(dir)).map((f) => `- ${f.path}`).join('\n') || '- none';
  out.push({ path: 'README.md', data: `# ${project}: printer and Ink profiles\n\nShared from Bambu Studio Glass. Each file is a user preset that names the system preset it is based on and the values changed from it. Import one with File > Import > Import configs.\n\n## Printer\n\n${list('printers/')}\n\n## Process\n\n${list('processes/')}\n\n## Inks\n\n${list('inks/')}\n` });
  out.push({ path: '.gitattributes', data: '*.json text eol=lf\n' });
  return out;
}
const bytes = (files) => files.reduce((n, f) => n + Buffer.byteLength(f.data), 0);

function makeForge({ dir, safeStorage, fetchImpl = globalThis.fetch, apiBase, now = Date.now, wait = sleep } = {}) {
  const accFile = path.join(dir, 'accounts.json');
  const keyFile = path.join(dir, 'tokens.json');
  const histFile = path.join(dir, 'history.json');
  const canSeal = () => !!(safeStorage && safeStorage.isEncryptionAvailable && safeStorage.isEncryptionAvailable());
  const accounts = () => readJson(accFile, { list: [], active: '' });
  const api = (a) => (apiBase ? apiBase(a) : KINDS[a.kind].api(a.host));
  const tokenOf = (a) => {
    const k = readJson(keyFile, {})[keyName(a)];
    if (!k || !canSeal()) throw new Error(`The token for ${a.user} on ${a.host} is not in the key store. Sign in again.`);
    try { return safeStorage.decryptString(Buffer.from(k, 'base64')); } catch { throw new Error(`The token for ${a.user} on ${a.host} could not be opened. Sign in again.`); }
  };
  const view = (a, active) => ({ id: a.id, kind: a.kind, host: a.host, user: a.user, label: label(a), owners: [{ name: a.user, kind: 'user' }, ...a.orgs.map((o) => ({ name: o.name, kind: 'org' }))], key: keyName(a), active: a.id === active, added: a.added });
  const list = () => { const s = accounts(); return { accounts: s.list.map((a) => view(a, s.active)), sealed: canSeal(), history: readJson(histFile, []).slice(-20) }; };

  // One call to the forge. The token goes only to the account's own API address, and redirects are
  // refused so it never follows one elsewhere.
  async function call(a, method, p, body, token) {
    const headers = { Accept: 'application/json', 'User-Agent': 'BambuStudioGlass' };
    if (a.kind === 'github') Object.assign(headers, { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', Authorization: `Bearer ${token}` });
    else if (a.kind === 'gitlab') headers['PRIVATE-TOKEN'] = token;
    else headers.Authorization = `token ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let r;
    try { r = await fetchImpl(api(a) + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error' }); }
    catch (e) { throw new Error(`${a.host} could not be reached (${e.cause && e.cause.code || e.message}).`); }
    const text = await r.text();
    let v = null;
    try { v = text ? JSON.parse(text) : null; } catch { v = text; }
    if (!r.ok) {
      const why = v && typeof v === 'object' ? (v.message || v.error || (Array.isArray(v.errors) && v.errors[0] && (v.errors[0].message || v.errors[0].code))) : '';
      const err = new Error(r.status === 401 ? `${a.host} did not accept the token. Sign in again with a new one.`
        : r.status === 403 ? `${a.host} refused this (${why || 'no permission'}). The token may need more scopes.`
          : `${a.host} answered ${r.status}${why ? `: ${typeof why === 'string' ? why : JSON.stringify(why)}` : ''}.`);
      err.status = r.status;
      throw err;
    }
    return v;
  }

  // Who the token belongs to and which groups or organisations it may publish into.
  async function whoami(a, token) {
    const me = await call(a, 'GET', '/user', undefined, token);
    const user = String(a.kind === 'gitlab' ? me.username : me.login || me.username || '');
    if (!user) throw new Error(`${a.host} did not say whose token this is.`);
    let orgs = [];
    try {
      if (a.kind === 'github') orgs = (await call(a, 'GET', '/user/orgs?per_page=100', undefined, token)).map((o) => ({ name: o.login }));
      else if (a.kind === 'gitlab') orgs = (await call(a, 'GET', '/groups?min_access_level=30&per_page=100', undefined, token)).map((g) => ({ name: g.full_path, id: g.id }));
      else orgs = (await call(a, 'GET', '/user/orgs?limit=50', undefined, token)).map((o) => ({ name: o.username || o.name }));
    } catch { orgs = []; }
    return { user, orgs: orgs.filter((o) => o.name) };
  }

  async function add({ kind, host, token }) {
    if (!KINDS[kind]) throw new Error('Pick GitHub, GitLab or a Forgejo server.');
    const h = String(host || KINDS[kind].host).trim().toLowerCase().replace(/^https:\/\//, '').replace(/\/+$/, '');
    if (!KINDS[kind].custom && h !== KINDS[kind].host) throw new Error('GitHub accounts are on github.com.');
    if (!HOST.test(h)) throw new Error('Give the server as its name, like git.example.org.');
    const t = String(token || '').trim();
    if (!t || /\s/.test(t)) throw new Error('Paste the personal access token.');
    if (!canSeal()) throw new Error('This PC has no key store to seal the token with, so it is not kept.');
    const draft = { kind, host: h };
    const who = await whoami(draft, t);
    const s = accounts();
    const old = s.list.find((x) => x.host === h && x.user.toLowerCase() === who.user.toLowerCase());
    const a = { id: old ? old.id : crypto.randomUUID(), kind, host: h, user: who.user, orgs: who.orgs, added: now() };
    const keys = readJson(keyFile, {});
    keys[keyName(a)] = safeStorage.encryptString(t).toString('base64');
    writeJson(keyFile, keys);
    s.list = old ? s.list.map((x) => (x.id === a.id ? a : x)) : [...s.list, a];
    if (!s.active || !s.list.some((x) => x.id === s.active)) s.active = a.id;
    writeJson(accFile, s);
    return { added: view(a, s.active), ...list() };
  }
  function signOut(id) {
    const s = accounts();
    const a = s.list.find((x) => x.id === id);
    if (!a) throw new Error('That account is already signed out.');
    const keys = readJson(keyFile, {});
    delete keys[keyName(a)];
    writeJson(keyFile, keys);
    s.list = s.list.filter((x) => x.id !== id);
    if (s.active === id) s.active = s.list[0] ? s.list[0].id : '';
    writeJson(accFile, s);
    return list();
  }
  function setActive(id) {
    const s = accounts();
    if (!s.list.some((x) => x.id === id)) throw new Error('That account is not signed in.');
    s.active = id;
    writeJson(accFile, s);
    return list();
  }
  // Read each account's groups again with its own token.
  async function refresh() {
    const s = accounts();
    const failed = [];
    for (const a of s.list) {
      try { Object.assign(a, await whoami(a, tokenOf(a))); } catch (e) { failed.push(`${a.user} on ${a.host}: ${e.message}`); }
    }
    writeJson(accFile, s);
    return { ...list(), failed };
  }
  const find = (id) => { const a = accounts().list.find((x) => x.id === id); if (!a) throw new Error('Pick a signed-in account.'); return a; };
  const repoPath = (a, owner, name) => (a.kind === 'gitlab' ? `/projects/${encodeURIComponent(`${owner}/${name}`)}` : `/repos/${owner}/${name}`);
  async function exists(a, token, owner, name) {
    try { return await call(a, 'GET', repoPath(a, owner, name), undefined, token); } catch (e) { if (e.status === 404) return null; throw e; }
  }
  async function check({ account, owner, name }) {
    const a = find(account);
    const bad = checkName(a.kind, name);
    if (bad) return { bad };
    return { bad: '', taken: !!(await exists(a, tokenOf(a), owner, name)) };
  }
  // A fork or a new repository can take a moment before it answers.
  async function settle(a, token, owner, name) {
    for (let i = 0; i < 20; i++) {
      const r = await exists(a, token, owner, name);
      if (r && (a.kind !== 'gitlab' || !r.import_status || r.import_status === 'finished' || r.import_status === 'none')) return r;
      if (r && a.kind === 'gitlab' && r.import_status === 'failed') throw new Error(`${a.host} could not finish the fork.`);
      await wait(1000);
    }
    throw new Error(`${owner}/${name} did not appear on ${a.host} in time. It may still be on its way.`);
  }

  // The files already on the branch, so a file is updated in place and others are added.
  async function existing(a, token, owner, name, branch, repo) {
    const out = new Map();
    if (a.kind === 'gitlab') {
      for (let page = 1; page < 50; page++) {
        let rows;
        try { rows = await call(a, 'GET', `/projects/${repo.id}/repository/tree?recursive=true&per_page=100&page=${page}&ref=${encodeURIComponent(branch)}`, undefined, token); }
        catch (e) { if (e.status === 404) break; throw e; }
        for (const r of rows || []) if (r.type === 'blob') out.set(r.path, r.id);
        if (!rows || rows.length < 100) break;
      }
    } else if (a.kind === 'forgejo') {
      try {
        const t = await call(a, 'GET', `/repos/${owner}/${name}/git/trees/${encodeURIComponent(branch)}?recursive=true&per_page=10000`, undefined, token);
        for (const e of (t && t.tree) || []) if (e.type === 'blob') out.set(e.path, e.sha);
      } catch (e) { if (e.status !== 404 && e.status !== 409) throw e; }
    }
    return out;
  }

  async function push(a, token, owner, name, repo, files, message) {
    const branch = repo.default_branch || 'main';
    if (a.kind === 'github') {
      const base = `/repos/${owner}/${name}`;
      let ref;
      for (let i = 0; i < 10 && !ref; i++) {
        try { ref = await call(a, 'GET', `${base}/git/ref/heads/${encodeURIComponent(branch)}`, undefined, token); }
        catch (e) { if (e.status !== 404 && e.status !== 409) throw e; await wait(1000); }
      }
      if (!ref) throw new Error(`The ${branch} branch of ${owner}/${name} did not appear in time.`);
      const head = ref.object.sha;
      const commit = await call(a, 'GET', `${base}/git/commits/${head}`, undefined, token);
      const tree = await call(a, 'POST', `${base}/git/trees`, { base_tree: commit.tree.sha, tree: files.map((f) => ({ path: f.path, mode: '100644', type: 'blob', content: f.data })) }, token);
      const made = await call(a, 'POST', `${base}/git/commits`, { message, tree: tree.sha, parents: [head] }, token);
      await call(a, 'PATCH', `${base}/git/refs/heads/${encodeURIComponent(branch)}`, { sha: made.sha }, token);
      return made.sha;
    }
    const have = await existing(a, token, owner, name, branch, repo);
    if (a.kind === 'gitlab') {
      const r = await call(a, 'POST', `/projects/${repo.id}/repository/commits`, { branch, commit_message: message,
        actions: files.map((f) => ({ action: have.has(f.path) ? 'update' : 'create', file_path: f.path, content: f.data })) }, token);
      return r.id;
    }
    const r = await call(a, 'POST', `/repos/${owner}/${name}/contents`, { branch, message,
      files: files.map((f) => ({ operation: have.has(f.path) ? 'update' : 'create', path: f.path, content: Buffer.from(f.data).toString('base64'), ...(have.has(f.path) ? { sha: have.get(f.path) } : {}) })) }, token);
    return r && r.commit ? r.commit.sha : '';
  }

  // Publish. step(i, text) reports each step as it is done; the result names the route and why.
  async function publish(req, step = () => {}) {
    const a = find(req.account);
    const owner = String(req.owner || a.user);
    const name = String(req.name || '');
    const visibility = req.visibility === 'public' ? 'public' : 'private';
    const isOrg = owner !== a.user;
    const org = a.orgs.find((o) => o.name === owner);
    if (isOrg && !org) throw new Error(`${a.user} cannot publish into ${owner}. Refresh the accounts if it is new.`);
    const bad = checkName(a.kind, name);
    if (bad) throw new Error(bad);
    const files = (req.files || []).filter((f) => f && typeof f.path === 'string' && typeof f.data === 'string' && /^[A-Za-z0-9._/-]+$/.test(f.path) && !f.path.split('/').includes('..'));
    if (!files.length) throw new Error('There are no profiles to publish. Pick a printer on the Prepare page first.');
    const route = req.route === 'fork' ? 'fork' : 'copy';
    const up = route === 'fork' ? checkUpstream(req.upstream) : null;
    if (route === 'fork' && !up) throw new Error('Name the repository to fork as owner/name.');

    const token = tokenOf(a);
    step(0, 'Token read from the key store');
    if (await exists(a, token, owner, name)) throw new Error(`${owner}/${name} already exists on ${a.host}. Pick another name; nothing is overwritten.`);
    let repo;
    let reason;
    if (route === 'fork') {
      const src = await exists(a, token, up.owner, up.name);
      if (!src) throw new Error(`${up.owner}/${up.name} is not on ${a.host}, or this token cannot see it.`);
      const srcPublic = a.kind === 'gitlab' ? src.visibility === 'public' : !src.private;
      if (a.kind === 'github' && srcPublic && visibility === 'private') throw new Error('A fork of a public repository on GitHub stays public. Pick Public, or use Copy and push.');
      if (a.kind === 'gitlab') await call(a, 'POST', `/projects/${encodeURIComponent(`${up.owner}/${up.name}`)}/fork`, { namespace_path: owner, name, path: name, visibility }, token);
      else await call(a, 'POST', `/repos/${up.owner}/${up.name}/forks`, { ...(isOrg ? { organization: owner } : {}), name, ...(a.kind === 'github' ? { default_branch_only: true } : {}) }, token);
      repo = await settle(a, token, owner, name);
      reason = `${label(a)} holds ${up.owner}/${up.name}, so it was forked and the profiles were pushed on top.`;
      step(1, `Fork created on ${a.host}`);
    } else {
      const description = 'Printer, process and Ink profiles shared from Bambu Studio Glass';
      if (a.kind === 'github') await call(a, 'POST', isOrg ? `/orgs/${owner}/repos` : '/user/repos', { name, description, private: visibility === 'private', auto_init: true }, token);
      else if (a.kind === 'gitlab') await call(a, 'POST', '/projects', { name, path: name, description, visibility, ...(isOrg ? { namespace_id: org.id } : {}), initialize_with_readme: false }, token);
      else await call(a, 'POST', isOrg ? `/orgs/${owner}/repos` : '/user/repos', { name, description, private: visibility === 'private', auto_init: true, readme: 'Default', default_branch: 'main' }, token);
      repo = await settle(a, token, owner, name);
      reason = 'Copy and push was picked. It works on every forge.';
      step(1, `Repository created on ${a.host}`);
    }
    const commit = await push(a, token, owner, name, repo, files, 'Share printer, process and Ink profiles');
    step(2, `${files.length} file${files.length === 1 ? '' : 's'} pushed`);
    const url = repo.html_url || repo.web_url || `https://${a.host}/${owner}/${name}`;
    const entry = { at: now(), route, reason, host: a.host, owner, name, visibility, files: files.length, bytes: bytes(files), commit: String(commit || ''), url: /^https:\/\//.test(url) ? url : `https://${a.host}/${owner}/${name}`, ...(up ? { upstream: `${up.owner}/${up.name}` } : {}) };
    writeJson(histFile, [...readJson(histFile, []), entry].slice(-200));
    step(3, 'Route recorded in the publish history');
    return entry;
  }

  // Only an address this PC itself published to can be opened from the page.
  const published = (url) => readJson(histFile, []).some((e) => e.url === url);
  return { list, add, signOut, setActive, refresh, check, publish, canSeal, published };
}

function registerForgeIpc({ ipcMain, app, safeStorage, shell, getWin, env = process.env }) {
  const dir = env.BSG_FORGE_DIR || path.join(app.getPath('userData'), 'forge');
  // BSG_FORGE_API points every forge at a stand-in, for the screenshots; never set in a real install.
  const forge = makeForge({ dir, safeStorage, apiBase: env.BSG_FORGE_API ? (a) => `${env.BSG_FORGE_API}/${a.kind}` : undefined });
  const h = (name, fn) => ipcMain.handle(name, async (_e, ...a) => { try { return { ok: true, v: await fn(...a) }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } });
  h('forge:list', () => forge.list());
  h('forge:add', (d) => forge.add(d || {}));
  h('forge:sign-out', (id) => forge.signOut(id));
  h('forge:active', (id) => forge.setActive(id));
  h('forge:refresh', () => forge.refresh());
  h('forge:check', (q) => forge.check(q || {}));
  h('forge:files', (p) => { const f = profileFiles(p || {}); return { files: f.map((x) => x.path), count: f.length, bytes: bytes(f) }; });
  h('forge:publish', (req) => forge.publish({ ...(req || {}), files: profileFiles((req && req.profiles) || {}) }, (i, text) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send('forge:step', { i, text }); }));
  h('forge:open', (url) => { if (/^https:\/\//.test(String(url)) && forge.published(String(url))) return shell.openExternal(String(url)); throw new Error('Only a repository published from here can be opened.'); });
  return forge;
}

module.exports = { makeForge, registerForgeIpc, profileFiles, checkName, checkUpstream, keyName, KINDS };
