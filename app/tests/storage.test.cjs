// Where your data lives: the small Git writer, the folder checks, moving the profile with verify,
// the pointer read on the next start, the history messages and the page's wiring.
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const git = require('../gitlite.cjs');
const S = require('../storage.cjs');
const Prefs = require('../ui/lib/prefs.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-storage-'));
const ui = (f) => fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8');
const hasGit = (() => { try { execFileSync('git', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const profile = () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'prefs.json'), '{"theme":"dark"}');
  fs.writeFileSync(path.join(d, 'printers.json'), '[]');
  fs.mkdirSync(path.join(d, 'project-notes'));
  fs.writeFileSync(path.join(d, 'project-notes', 'a.md'), 'note');
  fs.mkdirSync(path.join(d, 'Cache'));
  fs.writeFileSync(path.join(d, 'Cache', 'big'), 'x'.repeat(100));
  fs.mkdirSync(path.join(d, 'plugins'));
  fs.writeFileSync(path.join(d, 'plugins', 'p.js'), '1');
  return d;
};

test('the Git writer makes commits that real Git reads, and skips a commit when nothing changed', () => {
  const d = tmp();
  assert.strictEqual(git.init(d), true);
  fs.writeFileSync(path.join(d, 'a.json'), '{}');
  fs.mkdirSync(path.join(d, 'project-notes'));
  fs.writeFileSync(path.join(d, 'project-notes', 'x.md'), 'hi');
  const first = git.commit(d, ['a.json', 'project-notes/x.md'], (c) => `first ${c.added.length}`, { when: 1700000000000 });
  assert.match(first, /^[0-9a-f]{40}$/);
  fs.writeFileSync(path.join(d, 'a.json'), '{"b":1}');
  const second = git.commit(d, ['a.json', 'project-notes/x.md'], (c) => `second ${c.changed.join(',')}`, { when: 1700000060000 });
  assert.notStrictEqual(second, first);
  assert.strictEqual(git.commit(d, ['a.json', 'project-notes/x.md'], 'none'), null);
  const log = git.log(d, 10);
  assert.deepStrictEqual(log.commits.map((c) => c.message), ['second a.json', 'first 2']);
  assert.strictEqual(git.count(d), 2);
  assert.strictEqual(git.head(d), second);
  if (hasGit) {
    assert.strictEqual(execFileSync('git', ['-C', d, 'status', '--porcelain'], { encoding: 'utf8' }), '');
    execFileSync('git', ['-C', d, 'fsck', '--strict'], { stdio: 'ignore' });
    assert.strictEqual(execFileSync('git', ['-C', d, 'log', '--format=%s'], { encoding: 'utf8' }), 'second a.json\nfirst 2\n');
  }
});

test('the history keeps the app\'s own files and the .gitignore leaves the rest out', () => {
  const d = profile();
  S.ensureRepo(d);
  assert.deepStrictEqual(S.trackedFiles(d), ['.gitignore', 'prefs.json', 'printers.json', 'project-notes/a.md']);
  assert.deepStrictEqual(S.leftOut(d), ['Cache/', 'plugins/']);
  assert.match(S.GITIGNORE, /^\/\*$/m);
  assert.match(S.GITIGNORE, /^!\/\*\.json$/m);
  assert.match(S.GITIGNORE, /^\/profile-location\.json$/m);
  assert.strictEqual(git.log(d, 5).commits[0].message, 'Profile created with .gitignore');
  assert.deepStrictEqual(S.secretsIn(d).map((s) => s.file), ['printers.json']);
  assert.ok(!S.copyList(d).some((f) => f.rel.startsWith('Cache/')), 'caches are not copied');
});

test('history messages say what changed in plain words', () => {
  assert.strictEqual(S.message({ added: [], changed: ['prefs.json'], removed: [] }), 'Change settings');
  assert.match(S.message({ added: ['project-notes/a.md'], changed: ['prefs.json', 'printers.json'], removed: [] }), /^Change settings and printers, add project note a\.md$/);
  assert.match(S.message({ added: [], changed: ['a.json', 'b.json', 'c.json', 'd.json'], removed: [] }), /and 2 more$/);
  assert.strictEqual(S.message({ added: [], changed: [], removed: [] }), 'Save the profile');
});

test('a commit waits until the files have settled', () => {
  const d = profile();
  S.ensureRepo(d);
  fs.writeFileSync(path.join(d, 'prefs.json'), '{"theme":"light"}');
  assert.strictEqual(S.commitSettled(d, Date.now()).waiting, true);
  const r = S.commitSettled(d, Date.now() + 20000);
  assert.match(r.sha, /^[0-9a-f]{40}$/);
  assert.strictEqual(S.history(d).commits[0].message, 'Change settings');
});

test('folder checks refuse what cannot work and say why', () => {
  const cur = profile();
  const empty = tmp();
  const busy = tmp();
  fs.writeFileSync(path.join(busy, 'mine.txt'), 'x');
  const file = path.join(empty, 'f.txt');
  fs.writeFileSync(file, 'x');
  const chk = (p, o = {}) => S.checkFolder(p, { purpose: 'profile', current: cur, ...o });
  assert.strictEqual(chk('').ok, false);
  assert.match(chk('relative/path').why, /full path/);
  assert.match(chk('/tmp/a\nb').why, /control characters/);
  assert.match(chk('/tmp/a|b').why, /cannot contain/);
  assert.strictEqual(chk(cur).same, true);
  assert.match(chk(path.join(cur, 'inner')).why, /inside the profile/);
  assert.match(chk(file).why, /that is a file/);
  assert.match(chk(busy).why, /not empty/);
  assert.match(S.checkFolder('C:\\Program Files\\Bambu', { platform: 'win32' }).why, /Windows protects/);
  const ok = chk(path.join(empty, 'new-profile'));
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.create, true);
  assert.ok(ok.chips.some((c) => c.label === 'Will be created'));
  const other = profile();
  assert.strictEqual(chk(other).hasProfile, true);
  assert.ok(S.checkFolder(path.join(empty, 'OneDrive', 'x'), { purpose: 'save' }).chips.some((c) => c.tone === 'warn' && /OneDrive/.test(c.label)));
  assert.match(chk(path.join(empty, 'n'), { need: 1e18 }).why, /Not enough|is free there/);
});

test('moving the profile copies, verifies and points the next start at the new folder', () => {
  const from = profile();
  const defaultDir = from;
  S.ensureRepo(from);
  const to = path.join(tmp(), 'moved');
  const steps = [];
  const r = S.moveProfile({ from, to, mode: 'move', defaultDir, onStep: (s) => steps.push(`${s.id}:${s.state}`) });
  assert.strictEqual(r.ok, true, r.error);
  assert.deepStrictEqual(r.steps, ['check', 'copy', 'repo', 'verify', 'switch']);
  assert.deepStrictEqual(steps.filter((s) => s.endsWith(':ok')), ['check:ok', 'copy:ok', 'repo:ok', 'verify:ok', 'switch:ok']);
  assert.ok(fs.existsSync(path.join(to, 'prefs.json')) && fs.existsSync(path.join(to, 'plugins', 'p.js')));
  assert.ok(!fs.existsSync(path.join(to, 'Cache')), 'caches stay behind');
  assert.ok(fs.existsSync(path.join(from, 'prefs.json')), 'the old folder is kept');
  assert.strictEqual(git.head(to), git.head(from));
  // The next start reads the pointer.
  const app = { p: defaultDir, getPath() { return this.p; }, setPath(_k, v) { this.p = v; } };
  const loc = S.applyProfileLocation(app);
  assert.strictEqual(loc.dir, path.resolve(to));
  assert.strictEqual(app.p, path.resolve(to));
  // Undo goes back to no pointer.
  S.undoMove(defaultDir, r.previous);
  assert.strictEqual(S.readPointer(defaultDir), null);
});

test('a failed copy stops before switching and leaves the app on the old folder', () => {
  const from = profile();
  const to = path.join(tmp(), 'broken');
  let n = 0;
  const r = S.moveProfile({ from, to, mode: 'copy', defaultDir: from, copyFile: (a, b, f) => { if (++n === 2) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); fs.copyFileSync(a, b, f); } });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.step, 'copy');
  assert.match(r.error, /still using the old folder/);
  assert.strictEqual(S.readPointer(from), null);
});

test('a pointer to a folder that is gone is ignored, and said', () => {
  const d = tmp();
  S.writePointer(d, path.join(d, 'gone-away'), d);
  const app = { getPath: () => d, setPath: () => assert.fail('must not switch') };
  const loc = S.applyProfileLocation(app);
  assert.strictEqual(loc.dir, d);
  assert.match(loc.lost, /gone-away$/);
});

test('a fresh profile starts with a .gitignore and one commit; switch uses one already there', () => {
  const from = profile();
  const fresh = path.join(tmp(), 'fresh');
  const r = S.moveProfile({ from, to: fresh, mode: 'fresh', defaultDir: from });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(git.count(fresh), 1);
  assert.ok(fs.existsSync(path.join(fresh, '.gitignore')));
  const other = profile();
  const s = S.moveProfile({ from, to: other, mode: 'switch', defaultDir: from });
  assert.strictEqual(s.ok, true);
  assert.strictEqual(JSON.parse(S.readPointer(from)).path, path.resolve(other));
  assert.strictEqual(S.moveProfile({ from, to: other, mode: 'move', defaultDir: from }).ok, false, 'never copies over a profile');
});

test('moving the save folder moves project files and updates the recent list', () => {
  const a = tmp();
  const b = path.join(tmp(), 'saves');
  fs.writeFileSync(path.join(a, 'one.3mf'), 'x');
  fs.writeFileSync(path.join(a, 'notes.txt'), 'y');
  const renamed = [];
  const r = S.moveProjects(a, b, { onMoved: (x, y) => renamed.push([path.basename(x), path.basename(y)]) });
  assert.deepStrictEqual(r.moved, ['one.3mf']);
  assert.ok(fs.existsSync(path.join(b, 'one.3mf')) && fs.existsSync(path.join(a, 'notes.txt')));
  assert.deepStrictEqual(renamed, [['one.3mf', 'one.3mf']]);
});

test('the backup choice is a checked setting', () => {
  const H = Prefs.HIDDEN.profileBackup;
  assert.ok(H);
  assert.deepStrictEqual(H.default, { on: false, host: 'github', secrets: false });
  assert.ok(H.check({ on: true, host: 'local', secrets: true }));
  assert.ok(!H.check({ on: true, host: 'github', secrets: true }), 'secrets only go to a backup on this computer');
  assert.ok(!H.check({ on: true, host: 'ftp', secrets: false }));
});

test('the page is wired in', () => {
  const html = ui('index.html');
  assert.match(html, /<section id="ws-storage"/);
  assert.match(html, /<script src="storage\.js"><\/script>/);
  assert.match(ui('shell.js'), /'Where your data lives'/);
  assert.match(ui('workspacetabs.js'), /storage: '/);
  const page = ui('storage.js');
  assert.match(page, /^\/\/[^\n]*\n[\s\S]*const ui = window\.bsgUi;/);
  assert.match(page, /ui\.onShow\('storage'/);
  const pre = fs.readFileSync(path.join(__dirname, '..', 'preload.cjs'), 'utf8');
  assert.match(pre, /storage: \{/);
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8');
  assert.ok(main.indexOf('applyProfileLocation(app)') < main.indexOf('registerShellIpc('), 'the profile folder is chosen before anything reads it');
});
