// Reads the repository's releases from GitHub and writes site/.cache/release.json
// for build.mjs. It never fails the build: when GitHub cannot be read the file says
// so, and the Download page shows "check failed" with no download button.
//
//   node site/fetch-release.mjs
//
// GITHUB_TOKEN is used when set. SITE_RELEASES_FILE and SITE_SUMS_FILE can point at
// files that were fetched some other way (the release list as JSON, and the newest
// release's SHA256SUMS.txt); then nothing is fetched.
// SPDX-License-Identifier: AGPL-3.0-only
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO, changelog, newest, verifyRelease } from './release.mjs';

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
} catch (err) {
  result = { state: 'failed', reason: 'GitHub could not be read when this page was built (' + String(err.message || err).slice(0, 120) + ').' };
}
result.checkedAt = new Date().toISOString();
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(result, null, 2) + '\n');
console.log(`release check: ${result.state}${result.tag ? ' ' + result.tag : ''}${result.reason ? ' (' + result.reason + ')' : ''}`);
