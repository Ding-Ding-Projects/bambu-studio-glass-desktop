// The status report a shared status hub reads: status.json and the Status page.
// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { channelOf, STATUS_SCHEMA, statusReport } from '../status.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = 'Ding-Ding-Projects/bambu-studio-glass-desktop';
const checked = {
  state: 'checked', tag: 'v0.1.134-ci.134', name: 'Bambu Studio Glass 0.1.134 (build 134) · Code name', prerelease: false,
  publishedAt: '2026-12-12T11:06:55Z', htmlUrl: `https://github.com/${repo}/releases/tag/v0.1.134-ci.134`,
  setup: { name: 'Setup.exe', size: 10, sha256: 'a'.repeat(64), url: 'https://github.com/x' }, checks: ['One', 'Two'], checkedAt: '2026-12-12T12:00:00Z',
};
const base = { repo, commit: 'b'.repeat(40), builtAt: '2026-12-12T12:01:00Z', version: '0.1.0', tally: { here: 80, part: 9, article: 49, todo: 0 }, roadmap: { done: 108, total: 176 }, site: 'https://example.invalid/' };

test('release tags map to their channel', () => {
  assert.equal(channelOf('v0.1.134-ci.134'), 'ci');
  assert.equal(channelOf('v1.2.0'), 'stable');
  assert.equal(channelOf('v1.2.0', true), 'prerelease');
  assert.equal(channelOf('v1.2.0-beta.3'), 'beta');
  assert.equal(channelOf('nightly'), 'unknown');
  assert.equal(channelOf(undefined), 'unknown');
});

test('a checked release reports its repository, channel, checks and installer', () => {
  const s = statusReport({ ...base, release: checked });
  assert.equal(s.schema, STATUS_SCHEMA);
  assert.deepEqual(s.repository, { name: repo, url: `https://github.com/${repo}`, branch: 'main' });
  assert.equal(s.overall, 'ok');
  assert.equal(s.channel, 'ci');
  assert.equal(s.release.name, 'Bambu Studio Glass 0.1.134 (build 134)', 'the code name stays on the release page');
  assert.deepEqual(s.release.checks, { result: 'passed', passed: ['One', 'Two'], reason: null });
  assert.equal(s.release.installer.sha256, 'a'.repeat(64));
  assert.equal(s.release.published, '2026-12-12T11:06:55.000Z');
  assert.equal(s.building, null);
  assert.deepEqual(s.website.features, { total: 138, here: 80, part: 9, article: 49, todo: 0 });
  assert.deepEqual(s.website.roadmap, { done: 108, total: 176 });
  assert.equal(s.checkedAt, '2026-12-12T12:00:00.000Z');
});

test('a failed check is failing with its reason, and nothing published is none', () => {
  const f = statusReport({ ...base, release: { state: 'failed', tag: 'v0.1.2-ci.2', reason: 'No installer.' } });
  assert.equal(f.overall, 'failing');
  assert.deepEqual(f.release.checks, { result: 'failed', passed: [], reason: 'No installer.' });
  assert.equal(f.release.installer, null);
  const n = statusReport({ ...base, release: { state: 'none' } });
  assert.equal(n.overall, 'none');
  assert.equal(n.release, null);
  assert.equal(n.channel, null);
  assert.equal(statusReport({ ...base, release: { state: 'odd' } }).overall, 'failing', 'an unknown state is never reported as ok');
});

test('a running build is reported as waiting, and odd values are dropped, not passed on', () => {
  const s = statusReport({ ...base, release: { ...checked, htmlUrl: 'https://evil.example/x', building: { commit: 'c'.repeat(40), queued: false, started: 'yesterday', url: 'javascript:alert(1)', steps: [{ state: 'done' }, { state: 'running' }, { state: 'skipped' }] } } });
  assert.deepEqual(s.building, { commit: 'c'.repeat(40), queued: false, started: null, stepsDone: 1, steps: 2, url: null });
  assert.equal(s.release.url, null);
});

test('the build publishes status.json and a Status page that shows the same gates', { skip: !existsSync(join(here, '..', 'dist', 'status.json')) }, () => {
  const s = JSON.parse(readFileSync(join(here, '..', 'dist', 'status.json'), 'utf8'));
  const page = readFileSync(join(here, '..', 'dist', 'status.html'), 'utf8');
  assert.equal(s.schema, STATUS_SCHEMA);
  assert.equal(s.repository.name, repo);
  for (const c of s.release ? s.release.checks.passed : []) assert.ok(page.includes(c.replace(/'/g, '&#39;')) || page.includes(c), c);
  assert.equal((page.match(/<li data-item data-group="(pass|wait|fail)"/g) || []).length, (s.release ? s.release.checks.passed.length + (s.release.checks.result === 'failed' ? 1 : 0) : 1) + (s.building ? 1 : 0));
  assert.match(page, /href="status\.json" download/);
  assert.ok(!/[一-鿿]/.test(JSON.stringify(s)), 'no code name in the report');
  const home = readFileSync(join(here, '..', 'dist', 'index.html'), 'utf8');
  assert.match(home, /href="status\.html"[^>]*>.*Status<\/span>|<a href="status\.html">Status<\/a>/s, 'the footer and More list link it');
});
