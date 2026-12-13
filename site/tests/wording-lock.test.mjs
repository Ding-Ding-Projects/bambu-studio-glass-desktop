// The lock on the wording rules in AGENTS.md (scripts/wording-lock.mjs).
// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkLock, LOCK_FILE, ruleSection, sha256, updateLock } from '../../scripts/wording-lock.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const AGENTS = '# Guide\n\nIntro.\n\n## Agent conversation vocabulary\n\nRule one.\n\n### Detail\n\nStill the rule.\n\n## Repository conventions\n\n- Other things.\n';

const temp = (agents = AGENTS) => { const d = mkdtempSync(join(tmpdir(), 'wlock-')); writeFileSync(join(d, 'AGENTS.md'), agents); return d; };

test('the section runs to the next heading of its level and ignores line ends', () => {
  const s = ruleSection(AGENTS);
  assert.ok(s.startsWith('## Agent conversation vocabulary\n'));
  assert.ok(s.includes('### Detail'));
  assert.ok(!s.includes('Repository conventions'));
  assert.equal(ruleSection(AGENTS.replace(/\n/g, '\r\n')), s);
  assert.equal(ruleSection(AGENTS.replace('Rule one.', 'Rule one.   ')), s);
  assert.equal(ruleSection('# Nothing here\n'), null);
});

test('the repository\'s own lock holds', () => {
  const r = checkLock(repo);
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.actual, sha256(ruleSection(readFileSync(join(repo, 'AGENTS.md'), 'utf8'))));
});

test('a quiet change is caught, and an update needs a reason that stays in the history', () => {
  const d = temp();
  try {
    assert.equal(checkLock(d).ok, false, 'no lock file yet');
    assert.throws(() => updateLock(d, ''), /reason/);
    assert.equal(updateLock(d, 'First lock for the test', '2026-12-12').changed, true);
    assert.equal(checkLock(d).ok, true);
    // Outside the section: still holds.
    writeFileSync(join(d, 'AGENTS.md'), AGENTS.replace('Other things.', 'Other things, changed.'));
    assert.equal(checkLock(d).ok, true);
    // Inside the section: stops.
    writeFileSync(join(d, 'AGENTS.md'), AGENTS.replace('Rule one.', 'Rule one, loosened.'));
    const bad = checkLock(d);
    assert.equal(bad.ok, false);
    assert.match(bad.reason, /changed without a lock update/);
    assert.equal(updateLock(d, 'Loosened rule one on purpose', '2026-12-13').changed, true);
    const lock = JSON.parse(readFileSync(join(d, LOCK_FILE), 'utf8'));
    assert.deepEqual(lock.changes.map((c) => c.reason), ['First lock for the test', 'Loosened rule one on purpose']);
    assert.equal(checkLock(d).ok, true);
    // Editing the hash by hand without a history entry is caught too.
    lock.sha256 = sha256(ruleSection(AGENTS));
    writeFileSync(join(d, LOCK_FILE), JSON.stringify(lock));
    assert.match(checkLock(d).reason, /history/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('the Release workflow and the pre-push hook run the check, and the hook can run', () => {
  assert.match(readFileSync(join(repo, '.github', 'workflows', 'release.yml'), 'utf8'), /run: node scripts\/wording-lock\.mjs/);
  const hook = join(repo, 'scripts', 'hooks', 'pre-push');
  assert.match(readFileSync(hook, 'utf8'), /wording-lock\.mjs/);
  if (process.platform === 'win32') {
    // NTFS has no POSIX executable bit. Check the actual mode Git will publish.
    const tracked = execFileSync('git', ['ls-files', '--stage', '--', 'scripts/hooks/pre-push'], { cwd: repo, encoding: 'utf8' });
    assert.match(tracked, /^100755 [a-f0-9]+ 0\tscripts\/hooks\/pre-push\s*$/);
  } else assert.ok(statSync(hook).mode & 0o100, 'the hook is executable');
});

test('the Docs page shows the lock and the two new articles', { skip: !existsSync(join(here, '..', 'dist', 'docs.html')) && 'build the website first' }, () => {
  const html = readFileSync(join(here, '..', 'dist', 'docs.html'), 'utf8');
  assert.ok(html.includes('id="wording-lock"'));
  assert.ok(html.includes(checkLock(repo).actual));
  for (const f of ['docs/operations.html', 'docs/agents.html']) assert.ok(existsSync(join(here, '..', 'dist', f)), f);
});
