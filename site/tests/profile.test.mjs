// Tests for the profile folder: the website's settings as files in a folder, kept as a real Git
// repository. Every check that Git can make is made with the git command itself.
// Run with: node --test site/tests/
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, unlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const P = createRequire(import.meta.url)(join(here, '..', 'src', 'profile-core.js'));
const hasGit = (() => { try { execFileSync('git', ['--version']); return true; } catch { return false; } })();

// A folder handle shaped like the browser's, on the real disk.
function handle(path) {
  const err = (name) => Object.assign(new Error(name), { name });
  return {
    kind: 'directory', name: path.split('/').pop(),
    async getDirectoryHandle(n, o = {}) { const p = join(path, n); if (!existsSync(p)) { if (!o.create) throw err('NotFoundError'); mkdirSync(p); } else if (!statSync(p).isDirectory()) throw err('TypeMismatchError'); return handle(p); },
    async getFileHandle(n, o = {}) {
      const p = join(path, n);
      if (!existsSync(p)) { if (!o.create) throw err('NotFoundError'); writeFileSync(p, ''); } else if (statSync(p).isDirectory()) throw err('TypeMismatchError');
      return { kind: 'file', name: n, async getFile() { const b = readFileSync(p); return { async arrayBuffer() { return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); } }; },
        async createWritable() { const parts = []; return { async write(d) { parts.push(Buffer.from(d)); }, async close() { writeFileSync(p, Buffer.concat(parts)); }, async abort() {} }; } };
    },
    async removeEntry(n) { const p = join(path, n); if (!existsSync(p)) throw err('NotFoundError'); unlinkSync(p); },
    async *entries() { for (const n of readdirSync(path)) yield [n, { kind: statSync(join(path, n)).isDirectory() ? 'directory' : 'file' }]; },
  };
}
const fresh = () => mkdtempSync(join(tmpdir(), 'bsg-profile-'));
const git = (dir, ...args) => execFileSync('git', ['-c', 'safe.directory=*', '-C', dir, ...args], { encoding: 'utf8' }).trim();
const STORE = [['bsg-site-settings', '{"theme":"dark","accent":"teal"}'], ['bsg-site-prefs', '{"lang":"en","funEn":3}'], ['bsg-words', '{"schemaVersion":1,"entries":{"printer":"Bertha"}}'], ['bsg-school', '{"on":false}'], ['bsg-profile', '{"mode":"folder"}'], ['bsg-offline', '{}'], ['other-site', 'x'], ['bsg-tab-note', 'plain text']];

test('the files: settings and secrets apart, the folder record and the page cache left out', () => {
  const f = P.snapshot(STORE);
  assert.deepEqual(Object.keys(f).sort(), ['.gitignore', 'profile.json', 'secrets/school.json', 'secrets/words.json', 'settings/site-prefs.json', 'settings/site-settings.json', 'settings/tab-note.txt']);
  assert.match(f['.gitignore'], /^secrets\/$/m);
  assert.equal(P.snapshot(STORE, { secrets: true })['.gitignore'].includes('secrets/'), false);
  assert.deepEqual(Object.keys(P.tracked(f)).filter((p) => p.startsWith('secrets/')), []);
  const back = new Map(P.restore(f));
  assert.equal(back.get('bsg-site-settings'), '{"theme":"dark","accent":"teal"}');
  assert.equal(back.get('bsg-tab-note'), 'plain text');
  assert.equal(back.has('bsg-profile'), false);
});

test('a commit is a real Git repository: fsck, log, status clean, show', { skip: !hasGit }, async () => {
  const dir = fresh();
  try {
    const root = handle(dir);
    const files = P.snapshot(STORE);
    assert.deepEqual(await P.writeWorkTree(root, files), Object.keys(files));
    const c1 = await P.commit(root, files, { time: Date.UTC(2026, 11, 13, 20, 0), tzMinutesWest: 300 });
    assert.match(c1.sha, /^[0-9a-f]{40}$/);
    assert.equal(c1.first, true);
    assert.equal(git(dir, 'fsck', '--strict', '--no-dangling'), '');
    assert.equal(git(dir, 'rev-parse', 'HEAD'), c1.sha);
    assert.equal(git(dir, 'log', '-1', '--format=%s|%an|%ai'), 'Profile created with .gitignore, 5 files|Bambu Studio Glass website|2026-12-13 15:00:00 -0500');
    assert.equal(git(dir, 'status', '--porcelain'), '', 'secrets are written but ignored, and the index matches');
    assert.ok(existsSync(join(dir, 'secrets', 'words.json')));
    assert.equal(git(dir, 'show', 'HEAD:settings/site-settings.json'), files['settings/site-settings.json'].trim());
    // nothing changed, nothing recorded
    assert.equal((await P.commit(root, files)).sha, null);
    // a change is a second commit with a plain message, and git agrees about the parent
    const next = P.snapshot(STORE.map(([k, v]) => (k === 'bsg-site-settings' ? [k, '{"theme":"light","accent":"teal"}'] : [k, v])));
    await P.writeWorkTree(root, next);
    const c2 = await P.commit(root, next);
    assert.deepEqual(c2.changed, ['settings/site-settings.json']);
    assert.equal(git(dir, 'log', '--format=%s', '-1'), 'Change site-settings');
    assert.equal(git(dir, 'rev-parse', 'HEAD~1'), c1.sha);
    assert.equal(git(dir, 'status', '--porcelain'), '');
    assert.equal(git(dir, 'fsck', '--strict', '--no-dangling'), '');
    // our reader reads the history back
    const l = await P.log(root);
    assert.deepEqual(l.commits.map((c) => c.sha), [c2.sha, c1.sha]);
    assert.equal(l.commits[0].files, 1);
    assert.equal(l.packed, false);
    const old = await P.filesAt(root, c1.sha);
    assert.equal(new Map(P.restore(old)).get('bsg-site-settings'), '{"theme":"dark","accent":"teal"}');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('secrets go into history only when asked, and a removed setting leaves the folder', { skip: !hasGit }, async () => {
  const dir = fresh();
  try {
    const root = handle(dir);
    const files = P.snapshot(STORE, { secrets: true });
    await P.writeWorkTree(root, files);
    await P.commit(root, files);
    assert.equal(git(dir, 'show', 'HEAD:secrets/words.json').includes('Bertha'), true);
    const fewer = P.snapshot(STORE.filter(([k]) => k !== 'bsg-site-prefs'), { secrets: true });
    const wrote = await P.writeWorkTree(root, fewer);
    assert.ok(wrote.includes('settings/site-prefs.json'));
    assert.equal(existsSync(join(dir, 'settings', 'site-prefs.json')), false);
    await P.commit(root, fewer);
    assert.equal(git(dir, 'status', '--porcelain'), '');
    assert.equal(git(dir, 'log', '-1', '--format=%s'), 'Change site-prefs');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('it reads commits made by git itself, and stops where Git packed the history', { skip: !hasGit }, async () => {
  const dir = fresh();
  try {
    const root = handle(dir);
    const files = P.snapshot(STORE);
    await P.writeWorkTree(root, files);
    const ours = await P.commit(root, files);
    writeFileSync(join(dir, 'settings', 'site-settings.json'), '{\n  "theme": "light"\n}\n');
    git(dir, 'add', '-A');
    git(dir, '-c', 'user.name=Someone', '-c', 'user.email=someone@example.invalid', 'commit', '-q', '-m', 'Changed by hand');
    const l = await P.log(root);
    assert.equal(l.commits[0].message, 'Changed by hand');
    assert.equal(l.commits[1].sha, ours.sha);
    assert.equal((await P.readWorkTree(root))['settings/site-settings.json'], '{\n  "theme": "light"\n}\n');
    git(dir, 'gc', '-q');
    const packed = await P.log(root);
    assert.equal(packed.commits.length, 0);
    assert.equal(packed.packed, true);
    assert.equal(await P.headSha(root) !== null, true, 'the branch is found in packed-refs too');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('inspect, the write check, verify and the backup commands', async () => {
  const dir = fresh();
  try {
    const root = handle(dir);
    assert.deepEqual(await P.inspect(root), { empty: true, count: 0, hasGit: false, profile: false, head: null });
    assert.equal(await P.canWrite(root), true);
    assert.deepEqual(readdirSync(dir), [], 'the check leaves nothing behind');
    const files = P.snapshot(STORE);
    await P.writeWorkTree(root, files);
    assert.equal((await P.verify(root, files)).ok, true);
    writeFileSync(join(dir, 'settings', 'site-prefs.json'), 'changed');
    assert.deepEqual((await P.verify(root, files)).bad, ['settings/site-prefs.json']);
    await P.commit(root, files);
    const seen = await P.inspect(root);
    assert.equal(seen.profile && seen.hasGit && /^[0-9a-f]{40}$/.test(seen.head), true);
    assert.deepEqual(P.remoteCommands('My "profile"', 'git@example.invalid:me/profile.git'), ['cd "My \\"profile\\""', 'git remote add backup git@example.invalid:me/profile.git', 'git push -u backup main']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the built Settings page has the profile folder, and every page loads it', () => {
  const dist = join(here, '..', 'dist');
  assert.equal(P.skipKey('bsg-tabs'), true, 'which tab a page showed is not a setting');
  if (!existsSync(join(dist, 'settings.html'))) return;
  const html = readFileSync(join(dist, 'settings.html'), 'utf8');
  assert.match(html, /id="storage"/);
  for (const k of ['data-pf-browse', 'data-pf-mode', 'data-pf-fail', 'data-pf-log', 'data-pf-remote', 'data-pf-secrets', 'data-sf-browse', 'pfdlg']) assert.ok(html.includes(k), k);
  for (const page of ['index.html', 'tools.html', 'settings.html']) {
    const h = readFileSync(join(dist, page), 'utf8');
    assert.ok(h.indexOf('profile-core.js') > 0 && h.indexOf('profile-core.js') < h.indexOf('profile.js?'), page);
  }
  assert.doesNotMatch(readFileSync(join(dist, 'profile.js'), 'utf8'), /class="top"/, 'the page header class is not reused');
});
