// Updates: asks the project's public GitHub releases for a newer build and, while one is
// being built, reads the Release run's progress for the Home card. Nothing downloads until
// the person presses Restart and update. Then the new setup file is downloaded, checked
// against the release's SHA-256 list, started, and the app quits so setup can replace it.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const REPO = 'Ding-Ding-Projects/bambu-studio-glass-desktop';
const API = 'https://api.github.com';
const SETUP = /^BambuStudio-Glass-Setup-[0-9][0-9A-Za-z.+-]*\.exe$/;

// The Release workflow's steps, grouped into the four stages the Home card shows.
const STAGES = [
  { name: 'Build engine and app', steps: [/^build\.bat/i] },
  { name: 'Package installer', steps: [/^build-installer/i, /^Portable app/i] },
  { name: 'Start check', steps: [/^Start check/i, /^Build assistant/i] },
  { name: 'Hash and publish', steps: [/^Publish/i] },
];

const ms = (t) => (t ? Date.parse(t) : NaN);
const mins = (n) => Math.max(0, Math.round(n / 60000));

// What this copy of the app is. Release builds carry the commit and run number in
// package.json (written by the Release workflow); a build from a checkout carries neither.
function ownBuild(pkg, env = process.env) {
  const commit = env.BSG_BUILD_COMMIT || pkg.buildCommit || null;
  const run = Number(env.BSG_BUILD_RUN || pkg.buildRun) || null;
  return { version: pkg.version, commit, run };
}

// "0.1" from "0.1.0"; the Release workflow numbers each build 0.1.<run>.
function versionFor(own, run) {
  const [a = '0', b = '1'] = String(own.version || '0.1.0').split('.');
  return `${a}.${b}.${run}`;
}

function runFromTag(tag) {
  const m = /-ci\.(\d+)$/.exec(String(tag || ''));
  return m ? Number(m[1]) : null;
}

// From a list of releases: the published app release with the highest run number and a setup file.
// Engine packages and drafts are skipped.
function newestAppRelease(list) {
  let best = null;
  for (const r of Array.isArray(list) ? list : []) {
    if (!r || r.draft || r.prerelease || !/^v\d/.test(String(r.tag_name || ''))) continue;
    const n = runFromTag(r.tag_name);
    if (n === null || !(r.assets || []).some((a) => /-Setup-.*\.exe$/i.test(String(a.name || '')))) continue;
    if (!best || n > runFromTag(best.tag_name)) best = r;
  }
  return best;
}

// One line per commit: the first line of its message, as written in the repository.
function contentsFrom(compare, max = 4) {
  const commits = ((compare && compare.commits) || []).map((c) => String((c.commit && c.commit.message) || '').split('\n')[0].trim()).filter(Boolean);
  const list = commits.slice(-max).reverse();
  const total = Number((compare && compare.total_commits) || commits.length);
  return { list, total, more: Math.max(0, total - list.length) };
}

// The four stages of a Release run from its job's steps. A stage's share of time comes from
// the last finished run when there is one, so the bar and "about N min left" are estimates.
function stagesFrom(job, prevJob, now) {
  const steps = (job && job.steps) || [];
  const prevSteps = (prevJob && prevJob.steps) || [];
  const pick = (list, st) => list.filter((s) => st.steps.some((re) => re.test(String(s.name || ''))));
  const span = (list) => {
    const a = Math.min(...list.map((s) => ms(s.started_at)).filter(Number.isFinite));
    const b = Math.max(...list.map((s) => ms(s.completed_at)).filter(Number.isFinite));
    return Number.isFinite(a) && Number.isFinite(b) && b >= a ? b - a : null;
  };
  return STAGES.map((st) => {
    const mine = pick(steps, st);
    const before = span(pick(prevSteps, st));
    const done = mine.length > 0 && mine.every((s) => s.status === 'completed');
    const started = mine.some((s) => s.status === 'in_progress' || s.status === 'completed');
    if (done) {
      const took = span(mine);
      return { name: st.name, state: 'done', pct: 100, right: took == null ? 'Done' : `${Math.max(1, mins(took))} min` };
    }
    if (started) {
      const from = Math.min(...mine.map((s) => ms(s.started_at)).filter(Number.isFinite));
      let pct;
      if (before && Number.isFinite(from)) pct = Math.min(95, Math.max(3, Math.round(((now - from) / before) * 100)));
      else pct = Math.round((mine.filter((s) => s.status === 'completed').length / mine.length) * 100) || 5;
      return { name: st.name, state: 'run', pct, right: `${pct}%` };
    }
    return { name: st.name, state: 'wait', pct: 0, right: 'Waiting' };
  });
}

function timingFrom(run, job, prevJob, now) {
  const start = ms((job && job.started_at) || (run && (run.run_started_at || run.created_at)));
  const prevTook = prevJob ? ms(prevJob.completed_at) - ms(prevJob.started_at) : NaN;
  const soFar = Number.isFinite(start) ? now - start : null;
  const left = Number.isFinite(prevTook) && soFar != null ? prevTook - soFar : null;
  return { startedAt: Number.isFinite(start) ? new Date(start).toISOString() : null, soFarMin: soFar == null ? null : mins(soFar), leftMin: left != null && left > 0 ? Math.max(1, mins(left)) : null };
}

// Decides what the Home card shows from what GitHub said.
function decide({ own, release, run, job, prevJob, compareReady, compareComing, dismissed, now = Date.now(), canInstall = false }) {
  if (!own.commit || !own.run) return { state: 'dev', own };
  const relRun = release ? runFromTag(release.tag_name) : null;
  if (release && relRun && relRun > own.run && release.target_commitish !== own.commit) {
    const setup = (release.assets || []).find((a) => SETUP.test(a.name));
    const sums = (release.assets || []).some((a) => a.name === 'SHA256SUMS.txt');
    const c = contentsFrom(compareReady);
    const ready = {
      tag: release.tag_name, run: relRun, version: versionFor(own, relRun), publishedAt: release.published_at,
      changes: c.total, contents: c.list, more: c.more, sizeMB: setup ? Math.round(setup.size / 1048576) : null,
      hashed: sums, page: release.html_url, canInstall: canInstall && !!setup && sums,
    };
    if (dismissed !== release.tag_name) return { state: 'ready', own, ready };
  }
  if (run && run.status !== 'completed' && Number(run.run_number) > own.run && run.head_sha !== own.commit) {
    const c = contentsFrom(compareComing);
    return {
      state: 'coming', own,
      coming: { run: run.run_number, version: versionFor(own, run.run_number), stages: stagesFrom(job, prevJob, now), ...timingFrom(run, job, prevJob, now), contents: c.list, more: c.more, changes: c.total },
    };
  }
  return { state: 'current', own };
}

// Reads the SHA-256 list a release carries ("<hash>  <name>" per line).
function parseSums(text) {
  const out = {};
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(line);
    if (m) out[m[2]] = m[1].toLowerCase();
  }
  return out;
}

// Setup can only update a copy that setup installed: Squirrel keeps Update.exe one folder
// above the app's own versioned folder.
function installedBySetup(execPath, exists = fs.existsSync) {
  if (process.platform !== 'win32') return false;
  return exists(path.join(path.dirname(path.dirname(execPath)), 'Update.exe'));
}

function createUpdater({ fetch, pkg, getPrefs, file, base = API, repo = REPO, onChange = () => {}, now = () => Date.now(), canInstall = false, spawn, quit, env = process.env }) {
  const own = ownBuild(pkg, env);
  const etags = new Map();
  const cache = new Map();
  let state = own.commit ? { state: 'checking', own } : { state: 'dev', own };
  let install = null;
  let timer = null;
  let releaseAt = 0;
  let release = null;
  let dismissed = null;
  try { dismissed = JSON.parse(fs.readFileSync(file, 'utf8')).dismissed || null; } catch { dismissed = null; }

  async function json(url) {
    const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'Bambu-Studio-Glass-updater', 'X-GitHub-Api-Version': '2022-11-28' };
    if (etags.has(url)) headers['If-None-Match'] = etags.get(url);
    const res = await fetch(base + url, { headers });
    if (res.status === 304 && cache.has(url)) return cache.get(url);
    if (!res.ok) { const e = new Error(`GitHub answered ${res.status}`); e.status = res.status; throw e; }
    const body = await res.json();
    const tag = res.headers.get('etag');
    if (tag) etags.set(url, tag);
    cache.set(url, body);
    return body;
  }

  function emit() { onChange(snapshot()); }
  function snapshot() { return { ...state, install }; }

  async function check() {
    if (!own.commit) { state = { state: 'dev', own }; emit(); return snapshot(); }
    if (getPrefs && getPrefs().checkUpdates === false) { state = { state: 'off', own }; emit(); return snapshot(); }
    try {
      const t = now();
      // While a build is on the way the release is asked for each time (an unchanged answer costs
      // nothing against the limit), so the card turns to Update ready as soon as it is published.
      if (!release || state.state === 'coming' || t - releaseAt > 25 * 60000) {
        // The newest app release by run number. GitHub's own "latest" mark has pointed at an old
        // release before, which hid every newer build, so it is only the fallback.
        let list = null;
        try { list = await json(`/repos/${repo}/releases?per_page=30`); } catch (e) { if (e.status !== 404) throw e; }
        release = newestAppRelease(list);
        if (!release) {
          try { release = await json(`/repos/${repo}/releases/latest`); } catch (e) { if (e.status !== 404) throw e; release = null; }
        }
        releaseAt = t;
      }
      const runs = await json(`/repos/${repo}/actions/workflows/release.yml/runs?branch=main&per_page=1`);
      const run = (runs.workflow_runs || [])[0] || null;
      let job = null; let prevJob = null; let compareComing = null; let compareReady = null;
      if (run && run.status !== 'completed' && Number(run.run_number) > own.run && run.head_sha !== own.commit) {
        job = ((await json(`/repos/${repo}/actions/runs/${run.id}/jobs`)).jobs || [])[0] || null;
        const prevKey = 'prev';
        if (!cache.has(prevKey)) {
          const done = ((await json(`/repos/${repo}/actions/workflows/release.yml/runs?branch=main&status=success&per_page=1`)).workflow_runs || [])[0];
          cache.set(prevKey, done ? ((await json(`/repos/${repo}/actions/runs/${done.id}/jobs`)).jobs || [])[0] || null : null);
        }
        prevJob = cache.get(prevKey);
        compareComing = await json(`/repos/${repo}/compare/${own.commit}...${run.head_sha}`).catch(() => null);
      }
      const relRun = release ? runFromTag(release.tag_name) : null;
      if (release && relRun > own.run) compareReady = await json(`/repos/${repo}/compare/${own.commit}...${release.target_commitish}`).catch(() => null);
      state = decide({ own, release, run, job, prevJob, compareReady, compareComing, dismissed, now: t, canInstall });
    } catch (e) {
      state = { ...state, state: state.state === 'checking' ? 'error' : state.state, error: e.message };
    }
    emit();
    schedule();
    return snapshot();
  }

  function schedule() {
    clearTimeout(timer);
    if (!own.commit) return;
    const wait = state.state === 'coming' ? 4 * 60000 : 30 * 60000;
    timer = setTimeout(check, wait);
    if (timer.unref) timer.unref();
  }

  function later() {
    if (state.state === 'ready') {
      dismissed = state.ready.tag;
      try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify({ dismissed })); } catch { /* a lost choice only shows the card again */ }
      state = { state: 'current', own };
      emit();
    }
    return snapshot();
  }

  async function download(url, dest, onPct) {
    const res = await fetch(url, { headers: { 'User-Agent': 'Bambu-Studio-Glass-updater' } });
    if (!res.ok || !res.body) throw new Error(`The download stopped: ${res.status}`);
    const total = Number(res.headers.get('content-length')) || 0;
    const hash = crypto.createHash('sha256');
    const out = fs.createWriteStream(dest);
    let got = 0; let last = -1;
    for await (const chunk of res.body) {
      hash.update(chunk);
      got += chunk.length;
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      const pct = total ? Math.floor((got / total) * 100) : 0;
      if (pct !== last) { last = pct; onPct(pct); }
    }
    await new Promise((r, j) => out.end((err) => (err ? j(err) : r())));
    return hash.digest('hex');
  }

  async function installNow() {
    if (state.state !== 'ready' || !state.ready.canInstall) return { ok: false, error: 'There is no update that this copy can install by itself.' };
    const rel = release;
    const setup = (rel.assets || []).find((a) => SETUP.test(a.name));
    const sumsAsset = (rel.assets || []).find((a) => a.name === 'SHA256SUMS.txt');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-update-'));
    const dest = path.join(dir, setup.name);
    try {
      install = { phase: 'downloading', pct: 0 }; emit();
      const sumsRes = await fetch(sumsAsset.browser_download_url, { headers: { 'User-Agent': 'Bambu-Studio-Glass-updater' } });
      if (!sumsRes.ok) throw new Error('The SHA-256 list could not be read.');
      const want = parseSums(await sumsRes.text())[setup.name];
      if (!want) throw new Error('The SHA-256 list does not name the setup file.');
      const got = await download(setup.browser_download_url, dest, (pct) => { install = { phase: 'downloading', pct }; emit(); });
      install = { phase: 'checking', pct: 100 }; emit();
      if (got !== want) throw new Error('The downloaded setup file does not match its SHA-256, so it was not started.');
      install = { phase: 'starting', pct: 100 }; emit();
      spawn(dest);
      quit();
      return { ok: true };
    } catch (e) {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* temp folder */ }
      install = { phase: 'failed', error: e.message }; emit();
      return { ok: false, error: e.message };
    }
  }

  return { check, later, installNow, state: snapshot, stop: () => clearTimeout(timer) };
}

function registerUpdateIpc({ ipcMain, app, shell, getWin, getPrefs, net }) {
  const { spawn } = require('node:child_process');
  const pkg = require('./package.json');
  const updater = createUpdater({
    fetch: (url, opts) => net.fetch(url, opts),
    base: process.env.BSG_UPDATE_API || API,
    pkg, getPrefs,
    file: path.join(app.getPath('userData'), 'updates.json'),
    canInstall: installedBySetup(process.execPath) || process.env.BSG_UPDATE_CAN_INSTALL === '1',
    onChange: (s) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send('updates:changed', s); },
    spawn: (exe) => spawn(exe, [], { detached: true, stdio: 'ignore' }).unref(),
    quit: () => setTimeout(() => app.quit(), 300),
  });
  ipcMain.handle('updates:state', () => updater.state());
  ipcMain.handle('updates:check', () => updater.check());
  ipcMain.handle('updates:later', () => updater.later());
  ipcMain.handle('updates:install', () => updater.installNow());
  ipcMain.handle('updates:page', () => {
    const s = updater.state();
    const url = s.ready && s.ready.page;
    if (url && /^https:\/\/github\.com\//.test(url)) shell.openExternal(url);
    return { ok: !!url };
  });
  const first = setTimeout(() => updater.check(), Number(process.env.BSG_UPDATE_DELAY_MS || 8000));
  if (first.unref) first.unref();
  return updater;
}

module.exports = { registerUpdateIpc, createUpdater, decide, stagesFrom, timingFrom, contentsFrom, parseSums, ownBuild, runFromTag, newestAppRelease, versionFor, installedBySetup, STAGES };
