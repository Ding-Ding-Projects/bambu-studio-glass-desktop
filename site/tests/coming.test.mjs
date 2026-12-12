// "Update coming soon": while the Release workflow builds a newer commit, the website says so, with its stages.
// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildingNow } from '../release.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const A = 'a'.repeat(40); const B = 'b'.repeat(40); const C = 'c'.repeat(40);
const run = { path: '.github/workflows/release.yml', head_branch: 'main', status: 'in_progress', head_sha: A, html_url: 'https://github.com/o/r/actions/runs/9', run_started_at: '2026-12-12T18:00:00Z' };
const newest = { commit: C, timing: { parts: [{ name: 'build.bat /s', seconds: 400 }, { name: 'Publish', seconds: 30 }] } };
const jobs = [{ name: 'Build', steps: [
  { name: 'Set up job', status: 'completed', conclusion: 'success', started_at: '2026-12-12T18:00:01Z', completed_at: '2026-12-12T18:00:02Z' },
  { name: 'Checkout', status: 'completed', conclusion: 'success', started_at: '2026-12-12T18:00:02Z', completed_at: '2026-12-12T18:00:12Z' },
  { name: 'build.bat /s', status: 'in_progress', conclusion: null, started_at: '2026-12-12T18:00:20Z', completed_at: null },
  { name: 'Publish', status: 'queued', conclusion: null, started_at: null, completed_at: null },
] }];
const commits = [{ sha: A, commit: { message: 'Newest change\n\nbody' } }, { sha: B, commit: { message: 'Middle <b>change</b>' } }, { sha: C, commit: { message: 'Released' } }];
const now = '2026-12-12T18:01:40Z';

test('a running Release build of a newer commit becomes stages, time so far and an estimate', () => {
  const b = buildingNow(run, jobs, { newest, commits, now });
  assert.equal(b.commit, A);
  assert.equal(b.url, run.html_url);
  assert.equal(b.soFar, 100);
  assert.equal(b.read, '2026-12-12T18:01:40.000Z');
  assert.equal(b.queued, false);
  assert.deepEqual(b.steps.map((s) => [s.name, s.state]), [['Checkout', 'done'], ['build.bat /s', 'running'], ['Publish', 'waiting']], 'runner steps are left out');
  assert.equal(b.steps[1].seconds, 80);
  assert.equal(b.steps[1].percent, 20);
  assert.equal(b.left, (400 - 80) + 30, 'what is left of the running step and the waiting ones');
});

test('a waiting step the last build never had means no estimate is made up', () => {
  const b = buildingNow(run, [{ name: 'Build', steps: [...jobs[0].steps, { name: 'New step', status: 'queued', started_at: null, completed_at: null }] }], { newest, commits, now });
  assert.equal(b.left, null);
});

test('what it brings: the commits after the newest release, up to the one being built', () => {
  const b = buildingNow(run, jobs, { newest, commits, now });
  assert.deepEqual(b.brings.map((c) => c.subject), ['Newest change', 'Middle  b change /b']);
  assert.equal(b.more, 0);
  assert.equal(buildingNow(run, jobs, { newest, commits: null, now }).brings, null, 'no list means no list, not an empty one');
});

test('nothing is shown for a finished run, the released commit, another branch or another workflow', () => {
  assert.equal(buildingNow({ ...run, status: 'completed' }, jobs, { newest, commits, now }), null);
  assert.equal(buildingNow({ ...run, head_sha: C }, jobs, { newest, commits, now }), null);
  assert.equal(buildingNow({ ...run, head_branch: 'feature' }, jobs, { newest, commits, now }), null);
  assert.equal(buildingNow({ ...run, path: '.github/workflows/pages.yml' }, jobs, { newest, commits, now }), null);
  assert.equal(buildingNow(run, null, { newest, commits, now }), null);
  assert.equal(buildingNow({ ...run, head_sha: 'nope' }, jobs, { newest, commits, now }), null);
});

test('a queued run and an odd address are handled honestly', () => {
  const b = buildingNow({ ...run, status: 'queued', html_url: 'https://evil.example/actions/runs/1' }, jobs, { newest, commits, now });
  assert.equal(b.queued, true);
  assert.equal(b.url, null);
});

test('the fetch reads the newest Release run on main and its jobs', () => {
  const src = readFileSync(join(here, '..', 'fetch-release.mjs'), 'utf8');
  assert.match(src, /actions\/workflows\/release\.yml\/runs\?branch=main&per_page=1/);
  assert.match(src, /result\.building = b/);
});

test('the Download page carries the card and Home links to it, only while a build is running', { skip: !existsSync(join(here, '..', 'dist', 'download.html')) || !existsSync(join(here, '..', '.cache', 'release.json')) }, () => {
  const rel = JSON.parse(readFileSync(join(here, '..', '.cache', 'release.json'), 'utf8'));
  const dl = readFileSync(join(here, '..', 'dist', 'download.html'), 'utf8');
  const home = readFileSync(join(here, '..', 'dist', 'index.html'), 'utf8');
  const on = !!rel.building;
  assert.equal(/id="coming"[^>]*data-coming/.test(dl), on);
  assert.equal(home.includes('href="download.html#coming"'), on);
  if (on) {
    assert.equal((dl.match(/<li class="(done|running|waiting|failed)">/g) || []).length, rel.building.steps.filter((s) => s.state !== 'skipped').length);
    assert.match(dl, /role="tablist" aria-label="Update coming soon"/);
  }
});
