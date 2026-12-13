// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const U = require('../updates.cjs');
const { fakeGithub, OWN, NEXT } = require('./fake-github.cjs');

const pkg = { version: '0.1.0', buildCommit: OWN.commit, buildRun: OWN.run };

async function withServer(fn) {
  const gh = fakeGithub();
  await new Promise((r) => gh.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${gh.server.address().port}`;
  try { await fn(gh, base); } finally { gh.server.close(); }
}

function updater(base, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-upd-'));
  const seen = [];
  const u = U.createUpdater({ fetch, base, pkg, getPrefs: () => ({ checkUpdates: true }), file: path.join(dir, 'updates.json'), onChange: (s) => seen.push(s), env: {}, ...extra });
  return { u, seen, dir };
}

test('a build from a checkout has no commit and never asks GitHub', async () => {
  const calls = [];
  const u = U.createUpdater({ fetch: (url) => { calls.push(url); throw new Error('no'); }, pkg: { version: '0.1.0' }, file: path.join(os.tmpdir(), 'x.json') });
  const s = await u.check();
  u.stop();
  assert.equal(s.state, 'dev');
  assert.equal(calls.length, 0);
});

test('the build number comes from the release tag and the version from it', () => {
  assert.equal(U.runFromTag('v0.1.0-ci.93'), 93);
  assert.equal(U.runFromTag('v1.2.3'), null);
  assert.equal(U.versionFor({ version: '0.1.0' }, 95), '0.1.95');
});

test('stages follow the Release run steps and the last finished run sets the estimate', () => {
  const now = Date.parse('2026-12-12T10:16:00Z');
  const b = Date.parse('2026-12-12T10:02:00Z');
  const iso = (m) => new Date(b + m * 60000).toISOString();
  const job = { started_at: iso(0), steps: [
    { name: 'build.bat /s', status: 'completed', started_at: iso(0), completed_at: iso(4) },
    { name: 'build-installer.bat /s --no-publish', status: 'completed', started_at: iso(4), completed_at: iso(6) },
    { name: 'Portable app', status: 'completed', started_at: iso(6), completed_at: iso(7) },
    { name: 'Start check (the packaged app must open its window)', status: 'in_progress', started_at: iso(7), completed_at: null },
    { name: 'Publish a normal release', status: 'queued' },
  ] };
  const prev = { started_at: iso(-100), completed_at: iso(-77), steps: [
    { name: 'Start check', status: 'completed', started_at: iso(-90), completed_at: iso(-76) },
  ] };
  const st = U.stagesFrom(job, prev, now);
  assert.deepEqual(st.map((s) => s.state), ['done', 'done', 'run', 'wait']);
  assert.equal(st[0].right, '4 min');
  assert.equal(st[1].right, '3 min');
  assert.equal(st[2].pct, 50); // 7 of the 14 minutes the last run took
  const t = U.timingFrom({}, job, prev, now);
  assert.equal(t.soFarMin, 14);
  assert.equal(t.leftMin, 9);
});

test('commit lines are the first line of each message, newest first, with a count of the rest', () => {
  const c = U.contentsFrom({ total_commits: 6, commits: ['a', 'b', 'c', 'd', 'e', 'f'].map((m) => ({ commit: { message: m + '\n\nbody' } })) });
  assert.deepEqual(c.list, ['f', 'e', 'd', 'c']);
  assert.equal(c.more, 2);
});

test('a building run shows Update coming soon with its four stages', async () => {
  await withServer(async (gh, base) => {
    const { u } = updater(base);
    const s = await u.check();
    u.stop();
    assert.equal(s.state, 'coming');
    assert.equal(s.coming.version, '0.1.95');
    assert.equal(s.coming.run, NEXT.run);
    assert.deepEqual(s.coming.stages.map((x) => x.state), ['done', 'done', 'run', 'wait']);
    assert.equal(s.coming.contents[0], 'Regex button inside every search field');
    assert.equal(s.coming.more, 1);
    assert.ok(s.coming.leftMin > 0);
  });
});

test('a newer release shows Update ready, and Not now hides it until a newer one', async () => {
  await withServer(async (gh, base) => {
    gh.setMode('ready');
    const { u, dir } = updater(base);
    let s = await u.check();
    assert.equal(s.state, 'ready');
    assert.equal(s.ready.version, '0.1.95');
    assert.equal(s.ready.changes, 5);
    assert.equal(s.ready.sizeMB, 48);
    assert.equal(s.ready.hashed, true);
    assert.equal(s.ready.canInstall, false, 'a copy setup did not install opens the download page instead');
    s = u.later();
    assert.equal(s.state, 'current');
    u.stop();
    const again = U.createUpdater({ fetch, base, pkg, file: path.join(dir, 'updates.json') });
    assert.equal((await again.check()).state, 'current');
    again.stop();
  });
});

test('when the building run is published the next check shows Update ready at once', async () => {
  await withServer(async (gh, base) => {
    const { u } = updater(base);
    gh.setMode('current'); assert.equal((await u.check()).state, 'current');
    gh.setMode('coming'); assert.equal((await u.check()).state, 'coming');
    gh.setMode('ready');
    const s = await u.check();
    u.stop();
    assert.equal(s.state, 'ready');
    assert.equal(s.ready.run, NEXT.run);
  });
});

test('nothing newer, or update checks turned off, shows no card', async () => {
  await withServer(async (gh, base) => {
    gh.setMode('current');
    const { u } = updater(base);
    assert.equal((await u.check()).state, 'current');
    u.stop();
    const off = U.createUpdater({ fetch, base, pkg, getPrefs: () => ({ checkUpdates: false }), file: path.join(os.tmpdir(), 'y.json') });
    const before = gh.seen.length;
    assert.equal((await off.check()).state, 'off');
    assert.equal(gh.seen.length, before, 'no request when turned off');
    off.stop();
  });
});

test('Restart and update downloads setup, checks its SHA-256, starts it and quits', async () => {
  await withServer(async (gh, base) => {
    gh.setMode('ready');
    const started = []; let quit = 0;
    const { u } = updater(base, { canInstall: true, spawn: (exe) => started.push(fs.readFileSync(exe)), quit: () => { quit++; } });
    await u.check();
    const r = await u.installNow();
    u.stop();
    assert.equal(r.ok, true);
    assert.equal(quit, 1);
    assert.deepEqual(started[0], gh.setupBytes);
  });
});

test('a setup file that does not match its SHA-256 is never started', async () => {
  await withServer(async (gh, base) => {
    gh.setMode('ready');
    gh.breakSum();
    const started = [];
    const { u } = updater(base, { canInstall: true, spawn: (exe) => started.push(exe), quit: () => {} });
    await u.check();
    const r = await u.installNow();
    u.stop();
    assert.equal(r.ok, false);
    assert.match(r.error, /does not match its SHA-256/);
    assert.equal(started.length, 0);
    assert.equal(u.state().install.phase, 'failed');
  });
});

test('the SHA-256 list is read as the release writes it', () => {
  const sums = U.parseSums(`${'a'.repeat(64)}  BambuStudio-Glass-Setup-0.1.95.exe\r\n${'B'.repeat(64)} *RELEASES\n`);
  assert.equal(sums['BambuStudio-Glass-Setup-0.1.95.exe'], 'a'.repeat(64));
  assert.equal(sums.RELEASES, 'b'.repeat(64));
});

test('the newest app release wins even when GitHub marks an older one as latest', () => {
  const { newestAppRelease } = require('../updates.cjs');
  const rel = (tag, extra = {}) => ({ tag_name: tag, draft: false, prerelease: false, assets: [{ name: `BambuStudio-Glass-Setup-${tag}.exe` }], ...extra });
  const list = [rel('v0.1.276-ci.276'), rel('v0.1.300-ci.300'), rel('v0.1.301-ci.301', { draft: true }),
    { tag_name: 'slicer-0.1.0-ci.999', draft: false, prerelease: false, assets: [{ name: 'bsg-slicer-windows-x64.zip' }] },
    rel('v0.1.299-ci.299', { assets: [] })];
  assert.equal(newestAppRelease(list).tag_name, 'v0.1.300-ci.300');
  assert.equal(newestAppRelease([]), null);
});
