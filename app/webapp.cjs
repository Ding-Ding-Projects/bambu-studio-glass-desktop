// The Web app builder's work on this computer: each project is a folder and a Git repository under the
// app's data, every Make version or Deploy writes the project's files and commits them as the next
// version, and Deploy runs docker compose for the chosen place. Roll back commits the version before as
// a new version, so the newer one is kept. No container is started without a press of Deploy.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const W = require('./ui/lib/webapp-core.js');
const { asTool, run } = require('./testvm.cjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const APP_JS = () => fs.readFileSync(path.join(__dirname, 'ui', 'lib', 'webapp-app.js'), 'utf8').replace(/^(\/\/.*\n)+/, '');
const HOST_RE = /^(?:[A-Za-z0-9._-]{1,64}@)?[A-Za-z0-9.-]{1,253}(?::\d{1,5})?$/;
const IDENTITY = ['-c', 'user.name=Web app builder', '-c', 'user.email=web-app-builder@localhost', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false'];

function cleanHost(h) {
  const s = String(h || '').trim();
  if (!s) throw new Error('Type the Docker host, such as you@farm-pi.');
  if (!HOST_RE.test(s) || s.startsWith('-') || s.includes('..')) throw new Error('A Docker host is a name such as farm-pi or you@farm-pi, with no spaces or other signs.');
  return s;
}

// Runs a tool and hands each line of its output to onLine as it comes.
function stream(tool, args, { cwd, onLine, timeoutMs = 30 * 60000 } = {}) {
  return new Promise((resolve) => {
    let child;
    try { child = spawn(tool.cmd, [...tool.pre, ...args], { cwd, windowsHide: true, env: { ...process.env, ...tool.env } }); }
    catch (e) { resolve({ code: -1, out: '', err: e.message }); return; }
    let out = ''; let rest = '';
    const take = (d) => {
      out = (out + d).slice(-200000);
      const lines = (rest + d).split(/\r?\n/); rest = lines.pop();
      for (const l of lines) if (l.trim() && onLine) onLine(l.trimEnd());
    };
    const timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } }, timeoutMs);
    child.stdout.on('data', take); child.stderr.on('data', take);
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out, err: e.message }); });
    child.on('close', (code) => { clearTimeout(timer); if (rest.trim() && onLine) onLine(rest.trimEnd()); resolve({ code, out, err: '' }); });
  });
}

function healthz(host, port, tries, gap) {
  const once = () => new Promise((resolve) => {
    const req = http.get({ host, port, path: '/healthz', timeout: 2000 }, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
  return (async () => { for (let i = 0; i < tries; i++) { if (await once()) return true; if (i < tries - 1) await sleep(gap); } return false; })();
}

function makeWebApps({ dir, env = process.env }) {
  fs.mkdirSync(dir, { recursive: true });
  const docker = asTool(env.BSG_DOCKER || 'docker');
  const git = asTool(env.BSG_GIT || 'git');
  const port = Number(env.BSG_WEBAPP_PORT) || 8080;
  const tries = Number(env.BSG_WEBAPP_HEALTH_TRIES) || 10;
  const gap = Number(env.BSG_WEBAPP_HEALTH_GAP) || 1000;
  const metaFile = path.join(dir, 'web-apps.json');
  const meta = () => { try { return JSON.parse(fs.readFileSync(metaFile, 'utf8')); } catch { return { current: '', live: {}, place: {} }; } };
  const putMeta = (m) => fs.writeFileSync(metaFile, JSON.stringify(m, null, 1));
  const folder = (slug) => {
    const s = W.slug(slug);
    if (s !== slug) throw new Error('That is not a web app project here.');
    return path.join(dir, s);
  };
  const g = async (cwd, args) => {
    const r = await run({ ...git, cwd }, [...IDENTITY, ...args]);
    if (r.code !== 0) throw new Error(`Git: ${(r.err || r.out).trim().split(/\r?\n/).pop() || 'stopped without saying why.'}`);
    return r.out;
  };
  const versions = async (cwd) => {
    if (!fs.existsSync(path.join(cwd, '.git'))) return [];
    const out = await g(cwd, ['for-each-ref', '--format=%(refname:short)|%(creatordate:iso-strict)|%(contents:subject)', 'refs/tags']);
    return out.split(/\r?\n/).map((l) => /^v(\d+)\|([^|]*)\|(.*)$/.exec(l)).filter(Boolean)
      .map((m) => ({ n: Number(m[1]), at: m[2], note: m[3] })).sort((a, b) => a.n - b.n);
  };

  async function dockerState() {
    const r = await run(docker, ['version', '--format', '{{.Server.Version}}'], { timeoutMs: 15000 });
    const v = r.out.trim().split(/\r?\n/).pop();
    if (r.code === 0 && v) return { found: true, version: v };
    const why = (r.err || r.out).trim().split(/\r?\n/).pop() || '';
    return { found: false, error: /not installed|ENOENT|not found|not recognized/i.test(why) ? 'Docker is not installed on this computer.' : `Docker is not answering: ${why || 'no reply.'}` };
  }

  async function state() {
    const m = meta();
    const projects = [];
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      if (!fs.statSync(p).isDirectory() || W.slug(name) !== name) continue;
      let page = null;
      try { page = JSON.parse(fs.readFileSync(path.join(p, 'project.json'), 'utf8')); } catch { /* no version yet */ }
      projects.push({ slug: name, name: page ? page.name : name, versions: await versions(p), live: m.live[name] || 0, place: m.place[name] || { target: 'local', host: '', dataDir: '' } });
    }
    return { docker: await dockerState(), projects, current: m.current, dir, port };
  }

  // The page to edit: the draft if one was kept, else the newest version, else the sample.
  function open(slug) {
    if (!slug) return { page: W.sample(), slug: '', fresh: true };
    const f = folder(slug);
    for (const file of [`${f}.draft.json`, path.join(f, 'project.json')]) {
      try { const page = W.check(JSON.parse(fs.readFileSync(file, 'utf8'))); delete page.version; putMeta({ ...meta(), current: slug }); return { page, slug }; } catch { /* try the next */ }
    }
    throw new Error('That project has no page to open.');
  }

  function draft(page) {
    const p = W.check(page);
    const slug = W.slug(p.name);
    fs.writeFileSync(`${path.join(dir, slug)}.draft.json`, JSON.stringify(p));
    putMeta({ ...meta(), current: slug });
    return { slug };
  }

  // Writes the page's files and commits them as the next version.
  async function save(page, place = {}, onStep = () => {}) {
    const p = W.check(page);
    const target = W.TARGETS.some((t) => t.id === place.target) ? place.target : 'local';
    const host = target === 'ssh' ? cleanHost(place.host) : '';
    const dataDir = W.dataPath(place.dataDir);
    const slug = W.slug(p.name);
    const f = path.join(dir, slug);
    fs.mkdirSync(f, { recursive: true });
    if (!fs.existsSync(path.join(f, '.git'))) await g(f, ['init', '-q', '-b', 'main']);
    const have = await versions(f);
    const n = (have.length ? have[have.length - 1].n : 0) + 1;
    onStep({ id: 'files', state: 'run' });
    const proj = W.project(p, target, n, null, APP_JS(), { dataDir });
    for (const name of fs.readdirSync(f)) if (name !== '.git') fs.rmSync(path.join(f, name), { recursive: true, force: true });
    for (const file of proj.files) {
      const out = path.join(f, file.name);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      const data = file.name === 'README.md' ? String(file.data).replace('on the Bambu Studio Glass website', 'in the Bambu Studio Glass desktop app') : file.data;
      fs.writeFileSync(out, typeof data === 'string' ? data : Buffer.from(data));
    }
    onStep({ id: 'files', state: 'done', detail: `${proj.files.length} files` });
    onStep({ id: 'commit', state: 'run' });
    await g(f, ['add', '-A']);
    await g(f, ['commit', '-q', '--allow-empty', '-m', `Version ${n}`]);
    await g(f, ['tag', '-a', `v${n}`, '-m', `Version ${n}`]);
    onStep({ id: 'commit', state: 'done', detail: `v${n}` });
    try { fs.rmSync(`${f}.draft.json`, { force: true }); } catch { /* fine */ }
    const m = meta();
    putMeta({ ...m, current: slug, place: { ...m.place, [slug]: { target, host, dataDir: place.dataDir || '' } } });
    return { slug, version: n, target, host, files: proj.files.length };
  }

  // Starts the project's folder as it stands with docker compose, then asks the site's /healthz.
  async function up(slug, version, onStep) {
    const f = folder(slug);
    const pl = meta().place[slug] || { target: 'local' };
    if (pl.target !== 'local' && pl.target !== 'ssh') {
      onStep({ id: 'build', state: 'skip', detail: 'Made for the deployment assistant' });
      return { deployed: false, why: 'This place takes the project through the Deployment assistant; the version is saved and nothing was started.' };
    }
    const pre = pl.target === 'ssh' ? ['-H', `ssh://${cleanHost(pl.host)}`] : [];
    onStep({ id: 'build', state: 'run' });
    const r = await stream(docker, [...pre, 'compose', '-p', slug, 'up', '-d', '--build'], { cwd: f, onLine: (line) => onStep({ id: 'build', state: 'run', line }) });
    if (r.code !== 0) {
      onStep({ id: 'build', state: 'fail' });
      throw new Error(`docker compose stopped: ${(r.err || r.out).trim().split(/\r?\n/).pop() || 'no reason given.'}`);
    }
    onStep({ id: 'build', state: 'done' });
    onStep({ id: 'health', state: 'run' });
    const where = pl.target === 'ssh' ? cleanHost(pl.host).replace(/^.*@/, '').replace(/:\d+$/, '') : '127.0.0.1';
    const ok = await healthz(where, port, tries, gap);
    onStep({ id: 'health', state: ok ? 'done' : 'warn', detail: ok ? 'Answering' : 'Not answering yet' });
    const m = meta();
    putMeta({ ...m, live: { ...m.live, [slug]: version } });
    return { deployed: true, healthy: ok, url: `http://${where === '127.0.0.1' ? 'localhost' : where}:${port}` };
  }

  async function deploy(page, place, onStep = () => {}) {
    const s = await save(page, place, onStep);
    return { ...s, ...(await up(s.slug, s.version, onStep)) };
  }

  // Commits the version before the live one again, as a new version, and starts it.
  async function rollback(slug, onStep = () => {}) {
    const f = folder(slug);
    const have = await versions(f);
    const live = meta().live[slug] || (have.length ? have[have.length - 1].n : 0);
    const back = [...have].reverse().find((v) => v.n < live);
    if (!back) throw new Error('There is no version before this one to roll back to.');
    const n = have[have.length - 1].n + 1;
    onStep({ id: 'files', state: 'run' });
    await g(f, ['rm', '-rq', '--ignore-unmatch', '.']);
    await g(f, ['checkout', `v${back.n}`, '--', '.']);
    onStep({ id: 'files', state: 'done', detail: `From v${back.n}` });
    onStep({ id: 'commit', state: 'run' });
    await g(f, ['add', '-A']);
    await g(f, ['commit', '-q', '--allow-empty', '-m', `Roll back to version ${back.n}`]);
    await g(f, ['tag', '-a', `v${n}`, '-m', `Roll back to version ${back.n}`]);
    onStep({ id: 'commit', state: 'done', detail: `v${n}` });
    try { fs.rmSync(`${f}.draft.json`, { force: true }); } catch { /* fine */ }
    return { slug, version: n, from: back.n, ...(await up(slug, n, onStep)) };
  }

  async function stop(slug) {
    const f = folder(slug);
    const pl = meta().place[slug] || { target: 'local' };
    const pre = pl.target === 'ssh' ? ['-H', `ssh://${cleanHost(pl.host)}`] : [];
    const r = await run({ ...docker, cwd: f }, [...pre, 'compose', '-p', slug, 'down']);
    if (r.code !== 0) throw new Error(`docker compose down stopped: ${(r.err || r.out).trim().split(/\r?\n/).pop() || 'no reason given.'}`);
    const m = meta(); const live = { ...m.live }; delete live[slug];
    putMeta({ ...m, live });
    return { slug };
  }

  // The address of a running site, worked out here and never taken from the page.
  function siteUrl(slug) {
    folder(slug);
    const m = meta();
    if (!m.live[slug]) throw new Error('That site is not running. Deploy it first.');
    const pl = m.place[slug] || { target: 'local' };
    const where = pl.target === 'ssh' ? cleanHost(pl.host).replace(/^.*@/, '').replace(/:\d+$/, '') : 'localhost';
    return `http://${where}:${port}/`;
  }

  return { state, open, draft, save, deploy, rollback, stop, siteUrl, folder, dir };
}

function registerWebAppIpc({ ipcMain, shell, app, getWin, env = process.env }) {
  const wa = makeWebApps({ dir: env.BSG_WEBAPP_DIR || path.join(app.getPath('userData'), 'web-apps'), env });
  const send = (ch, v) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send(ch, v); };
  const handle = (ch, fn) => ipcMain.handle(ch, async (...a) => { try { const r = await fn(...a); return r && typeof r === 'object' ? { ok: true, ...r } : { ok: true, value: r }; } catch (e) { return { ok: false, error: e.message }; } });
  let busy = false;
  const once = async (fn) => {
    if (busy) throw new Error('A deploy is already running.');
    busy = true;
    try { return await fn((s) => send('wa:step', s)); } finally { busy = false; }
  };
  handle('wa:state', () => wa.state());
  handle('wa:open', (_e, slug) => wa.open(slug ? String(slug) : ''));
  handle('wa:draft', (_e, page) => wa.draft(page));
  handle('wa:save', (_e, page, place) => once((step) => wa.save(page, place || {}, step)));
  handle('wa:deploy', (_e, page, place) => once((step) => wa.deploy(page, place || {}, step)));
  handle('wa:rollback', (_e, slug) => once((step) => wa.rollback(String(slug || ''), step)));
  handle('wa:stop', (_e, slug) => wa.stop(String(slug || '')));
  handle('wa:open-site', async (_e, slug) => { const url = wa.siteUrl(String(slug || '')); await shell.openExternal(url); return { url }; });
  handle('wa:open-dir', async (_e, slug) => {
    const f = slug ? wa.folder(String(slug)) : wa.dir;
    if (!fs.existsSync(f)) throw new Error('That folder is not there yet. Make a version first.');
    const err = await shell.openPath(f);
    if (err) throw new Error(err);
    return { dir: f };
  });
  return wa;
}

module.exports = { makeWebApps, registerWebAppIpc, cleanHost };
