// Reads the repository's releases from GitHub and writes site/.cache/release.json
// for build.mjs. It never fails the build: when GitHub cannot be read the file says
// so, and the Download page shows "check failed" with no download button.
//
//   node site/fetch-release.mjs
//
// GITHUB_TOKEN is used when set. SITE_RELEASES_FILE and SITE_SUMS_FILE can point at
// files that were fetched some other way (the release list as JSON, and the newest
// release's SHA256SUMS.txt); then nothing is fetched. SITE_ACTIONS_FILE can hold
// {"status": 403, "body": {...}}, what GitHub answered for the Actions runs.
// SPDX-License-Identifier: AGPL-3.0-only
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO, actionsState, buildTiming, buildingNow, changelog, newest, verifyRelease } from './release.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '.cache', 'release.json');
const headers = { 'User-Agent': 'bambu-studio-glass-site-build', 'X-GitHub-Api-Version': '2022-11-28' };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

async function get(url, accept) {
  const res = await fetch(url, { headers: { ...headers, Accept: accept }, redirect: 'follow' });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  return res;
}

let result;
try {
  let releases;
  let sumsText = null;
  let commits = null;
  if (process.env.SITE_RELEASES_FILE) {
    releases = JSON.parse(await readFile(process.env.SITE_RELEASES_FILE, 'utf8'));
    if (process.env.SITE_SUMS_FILE) sumsText = await readFile(process.env.SITE_SUMS_FILE, 'utf8');
    if (process.env.SITE_COMMITS_FILE) commits = JSON.parse(await readFile(process.env.SITE_COMMITS_FILE, 'utf8'));
  } else {
    releases = await (await get(`https://api.github.com/repos/${REPO}/releases?per_page=30`, 'application/vnd.github+json')).json();
    const sums = newest(releases)?.assets?.find((a) => a.name === 'SHA256SUMS.txt');
    if (sums) sumsText = await (await get(`https://api.github.com/repos/${REPO}/releases/assets/${sums.id}`, 'application/octet-stream')).text();
    // The commits on main, for the list of changes in each release. Losing them never fails the check.
    try {
      commits = [];
      for (let page = 1; page <= 4; page++) {
        const batch = await (await get(`https://api.github.com/repos/${REPO}/commits?sha=main&per_page=100&page=${page}`, 'application/vnd.github+json')).json();
        commits.push(...batch);
        if (batch.length < 100) break;
      }
    } catch { commits = null; }
  }
  result = verifyRelease(releases, () => sumsText);
  result.history = changelog(releases, commits);
  // How long each part of the newest releases' builds took, from the Release run of the commit
  // each was built from. A release whose run cannot be read simply shows its total only.
  const timings = process.env.SITE_TIMINGS_FILE ? JSON.parse(await readFile(process.env.SITE_TIMINGS_FILE, 'utf8')) : null;
  for (const h of result.history.slice(0, 10)) {
    if (!h.commit) continue;
    try {
      let run; let jobs;
      if (timings) ({ run, jobs } = timings[h.commit] || {});
      else if (!process.env.SITE_RELEASES_FILE) {
        const runs = await (await get(`https://api.github.com/repos/${REPO}/actions/runs?head_sha=${h.commit}&per_page=30`, 'application/vnd.github+json')).json();
        run = (runs.workflow_runs || []).find((r) => r.path === '.github/workflows/release.yml' && r.status === 'completed');
        if (run) jobs = (await (await get(`https://api.github.com/repos/${REPO}/actions/runs/${run.id}/jobs?per_page=50`, 'application/vnd.github+json')).json()).jobs;
      }
      const t = buildTiming(run, jobs);
      if (t) h.timing = t;
    } catch { /* the total from the release notes still shows */ }
  }
  // A newer build that is being made while this page is built: the Download and Home pages say so.
  try {
    let run; let jobs;
    if (process.env.SITE_BUILDING_FILE) ({ run, jobs } = JSON.parse(await readFile(process.env.SITE_BUILDING_FILE, 'utf8')));
    else if (!process.env.SITE_RELEASES_FILE) {
      run = (await (await get(`https://api.github.com/repos/${REPO}/actions/workflows/release.yml/runs?branch=main&per_page=1`, 'application/vnd.github+json')).json()).workflow_runs?.[0];
      if (run && run.status !== 'completed') jobs = (await (await get(`https://api.github.com/repos/${REPO}/actions/runs/${run.id}/jobs?per_page=50`, 'application/vnd.github+json')).json()).jobs;
    }
    const b = buildingNow(run, jobs, { newest: result.history[0] || null, commits, now: new Date().toISOString() });
    if (b) result.building = b;
  } catch { /* no card: the page shows the newest checked release only */ }
} catch (err) {
  result = { state: 'failed', reason: 'GitHub could not be read when this page was built (' + String(err.message || err).slice(0, 120) + ').' };
}
// Whether GitHub Actions, the build service, is on for the repository's account. A failed
// read is "unknown"; only GitHub's own word that Actions is disabled turns the drumroll on.
try {
  if (process.env.SITE_ACTIONS_FILE) {
    const a = JSON.parse(await readFile(process.env.SITE_ACTIONS_FILE, 'utf8'));
    result.actions = actionsState(Number(a.status), a.body);
  } else if (!process.env.SITE_RELEASES_FILE) {
    const res = await fetch(`https://api.github.com/repos/${REPO}/actions/runs?per_page=1`, { headers: { ...headers, Accept: 'application/vnd.github+json' }, redirect: 'follow' });
    result.actions = actionsState(res.status, await res.json().catch(() => null));
  }
} catch (err) {
  result.actions = { state: 'unknown', account: REPO.split('/')[0], message: String(err.message || err).slice(0, 120) };
}
result.checkedAt = new Date().toISOString();
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(result, null, 2) + '\n');
console.log(`release check: ${result.state}${result.tag ? ' ' + result.tag : ''}${result.reason ? ' (' + result.reason + ')' : ''}`);
console.log(`build times read for ${(result.history || []).filter((h) => h.timing).length} of the newest releases${result.building ? `; a newer build is being made from ${result.building.commit.slice(0, 7)}` : ''}`);
