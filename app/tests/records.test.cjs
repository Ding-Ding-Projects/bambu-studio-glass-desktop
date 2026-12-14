// SPDX-License-Identifier: AGPL-3.0-only
// Discussion records: records are read with git from a repository folder (release announcements with
// their commits, progress from the roadmap, one record per feature with the app's state), coverage
// finds a missing feature, a simulated build moves only the app's pin, ideas are kept in the app
// profile, and the page sends nothing anywhere.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { buildRecords, coverage, simulateBuild, createIdeaStore, parseRoadmap } = require('../records.cjs');

const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' } });

function sampleRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-dr-'));
  git(dir, 'init', '-q', '-b', 'main');
  fs.mkdirSync(path.join(dir, 'docs', 'features'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'docs', 'features', 'alpha.md'), '# Alpha feature\n\nText.\n');
  fs.writeFileSync(path.join(dir, 'ROADMAP.md'), '# Roadmap\n\n## Stage one (small)\n- [ ] Draw the screens\n- [ ] Build the screens\n');
  git(dir, 'add', '.'); git(dir, 'commit', '-q', '-m', 'Start the roadmap');
  git(dir, 'tag', 'v0.1.0-ci.1');
  fs.writeFileSync(path.join(dir, 'ROADMAP.md'), '# Roadmap\n\n## Stage one (small)\n- [x] Draw the screens\n- [ ] Build the screens\n');
  fs.writeFileSync(path.join(dir, 'docs', 'features', 'beta.md'), '# Beta feature\n');
  fs.writeFileSync(path.join(dir, 'docs', 'app-features.md'), '| Feature | In the app | Note |\n| --- | --- | --- |\n| Alpha feature (`alpha`) | Built | x |\n| Beta feature (`beta`) | Part | y |\n');
  git(dir, 'add', '.'); git(dir, 'commit', '-q', '-m', 'Tick the drawing and add Beta');
  git(dir, 'tag', 'v0.1.1-ci.2');
  return dir;
}

test('records are read from the folder\'s own history', () => {
  const dir = sampleRepo();
  const d = buildRecords(dir, { now: 1800000000 });
  const rel = d.recs.filter((r) => r.k.startsWith('rel-'));
  assert.deepStrictEqual(rel.map((r) => r.t), ['Build 0.1.1-ci.2 changelog', 'Build 0.1.0-ci.1 changelog']);
  assert.strictEqual(rel[0].p, 'app'); assert.strictEqual(rel[1].p, '');
  assert.match(rel[0].m[0][1], /^Pushed [0-9a-f]{7}: Tick the drawing and add Beta$/);
  assert.strictEqual(d.recs.find((r) => r.k === 'welcome').p, 'owner');
  const prog = d.recs.find((r) => r.c === 2);
  assert.strictEqual(prog.t, 'Progress: Stage one');
  assert.strictEqual(prog.n, 1); assert.strictEqual(prog.open, 1);
  assert.strictEqual(prog.m[0][1], 'Milestone: Draw the screens');
  assert.match(prog.m[0][3], /^[0-9a-f]{40}$/);
  const beta = d.recs.find((r) => r.k === 'feat-beta');
  assert.strictEqual(beta.t, 'Feature record: Beta feature');
  assert.match(beta.m[beta.m.length - 1][1], /^In the desktop app: Part\./);
  assert.deepStrictEqual(d.features, ['alpha', 'beta']);
  assert.ok(coverage(d).ok);
  assert.throws(() => buildRecords(fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-dr-none-'))), /not a git repository/);
  assert.strictEqual(parseRoadmap('## A\n- [x] one\n  more\n').length, 1);
});

test('coverage finds a feature with no record, and a simulated build moves only the app pin', () => {
  const d = buildRecords(sampleRepo(), { now: 1800000000 });
  const gap = coverage({ ...d, features: [...d.features, 'gamma'] });
  assert.strictEqual(gap.ok, false); assert.deepStrictEqual(gap.missing, ['gamma']);
  const s = simulateBuild(d, 1800000100);
  assert.strictEqual(s.rec.t, 'Build 0.1.2-ci.3 changelog (simulated)');
  assert.strictEqual(s.rec.p, 'app');
  assert.strictEqual(s.unpinned, 'Build 0.1.1-ci.2 changelog');
  assert.strictEqual(d.recs.find((r) => r.k === 'welcome').p, 'owner');
});

test('ideas are kept in the app profile as written, and can be deleted and put back', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-dr-ideas-')), 'records-ideas.json');
  const store = createIdeaStore(file);
  assert.throws(() => store.add('   '), /title/);
  const i = store.add('  Show  the ink   used  ', 'Per plate.', 1800000000);
  assert.strictEqual(i.t, 'Show the ink used');
  assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).schemaVersion, 1);
  const gone = store.remove(i.id);
  assert.strictEqual(store.list().length, 0);
  store.restore(gone);
  assert.deepStrictEqual(store.list().map((x) => x.t), ['Show the ink used']);
});

test('the page and its core send nothing anywhere', () => {
  for (const f of ['records.js', 'lib/records-core.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8');
    assert.doesNotMatch(src, /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|https?:\/\//, f);
  }
});
