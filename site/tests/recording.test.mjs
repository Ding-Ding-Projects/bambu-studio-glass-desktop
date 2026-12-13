// The film of the built app: its record, the check against later changes, and the Recording page.
// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appChangedSince, filmLength, readRecording } from '../recording.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');
const WEBM = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0]);

function fakeRepo(record, film = WEBM) {
  const dir = mkdtempSync(join(tmpdir(), 'rec-'));
  mkdirSync(join(dir, 'docs', 'recording'), { recursive: true });
  writeFileSync(join(dir, 'docs', 'recording', 'app-tour.webm'), film);
  writeFileSync(join(dir, 'docs', 'recording', 'app-tour.png'), 'png');
  if (record) writeFileSync(join(dir, 'docs', 'recording', 'recording.json'), JSON.stringify(record));
  return dir;
}
const good = { file: 'app-tour.webm', poster: 'app-tour.png', commit: 'c'.repeat(40), recordedAt: '2026-12-12T19:34:26Z', seconds: 116, width: 960, height: 600 };

test('the length reads in minutes and seconds', () => {
  assert.equal(filmLength(116), '1 min 56 s');
  assert.equal(filmLength(45), '45 s');
  assert.equal(filmLength(120), '2 min 0 s');
});

test('a sound record is read, and the size comes from the file itself', () => {
  const dir = fakeRepo({ ...good, bytes: 999999 });
  try {
    const r = readRecording(dir);
    assert.equal(r.commit, good.commit);
    assert.equal(r.seconds, 116);
    assert.equal(r.bytes, WEBM.length);
    assert.equal(r.dirty, false);
  } finally { rmSync(dir, { recursive: true }); }
});

test('a record that does not hold up is ignored', () => {
  for (const [record, film] of [
    [null, WEBM],
    [{ ...good, commit: 'not a commit' }, WEBM],
    [{ ...good, file: '../escape.webm' }, WEBM],
    [{ ...good, poster: 'app-tour.gif' }, WEBM],
    [{ ...good, recordedAt: 'someday' }, WEBM],
    [good, Buffer.from('not a film')],
  ]) {
    const dir = fakeRepo(record, film);
    try { assert.equal(readRecording(dir), null, JSON.stringify(record)); } finally { rmSync(dir, { recursive: true }); }
  }
});

test('git tells whether the app changed after the filmed commit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'recgit-'));
  try {
    const git = (...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t.invalid', ...a], { encoding: 'utf8' }).trim();
    git('init', '-q');
    mkdirSync(join(dir, 'app'));
    writeFileSync(join(dir, 'app', 'a.js'), '1');
    git('add', '.'); git('commit', '-qm', 'one');
    const first = git('rev-parse', 'HEAD');
    writeFileSync(join(dir, 'notes.md'), 'docs only');
    git('add', '.'); git('commit', '-qm', 'two');
    assert.equal(appChangedSince(dir, first), false, 'a change outside the app does not count');
    writeFileSync(join(dir, 'app', 'a.js'), '2');
    git('add', '.'); git('commit', '-qm', 'three');
    assert.equal(appChangedSince(dir, first), true);
    assert.equal(appChangedSince(dir, 'f'.repeat(40)), null, 'an unknown commit cannot be compared');
    assert.equal(appChangedSince(dir, '--help'), null);
  } finally { rmSync(dir, { recursive: true }); }
});

test('the repository holds a recording, and the build shows it with how it was made', { skip: !existsSync(join(here, '..', 'dist', 'recording.html')) }, () => {
  const r = readRecording(repoRoot);
  assert.ok(r, 'docs/recording holds a sound record');
  const page = readFileSync(join(here, '..', 'dist', 'recording.html'), 'utf8');
  assert.match(page, new RegExp(`<video controls preload="none"[^>]*poster="img/recording/${r.poster}" src="img/recording/${r.file}"`));
  assert.ok(page.includes(r.commit.slice(0, 7)));
  assert.match(page, /data-changed="(true|false|unknown)"/);
  assert.match(page, /Windows installer was not used/);
  for (const f of [r.file, r.poster]) assert.ok(existsSync(join(here, '..', 'dist', 'img', 'recording', f)));
  assert.match(readFileSync(join(here, '..', 'dist', 'screens.html'), 'utf8'), /href="recording.html"/);
  const readme = readFileSync(join(repoRoot, 'README.md'), 'utf8');
  assert.match(readme, /\]\(docs\/visual-archive\.md\)/, 'the current guide links the historical archive');
  const archive = readFileSync(join(repoRoot, 'docs', 'visual-archive.md'), 'utf8');
  assert.ok(archive.includes(`(recording/${r.poster})](recording/${r.file})`), 'the archive links the poster to the film');
  assert.ok(archive.includes(`\`${r.commit.slice(0, 7)}\``), 'the archive names the original commit');
  assert.ok(!readme.includes(`docs/recording/${r.poster}`), 'the archived poster must not represent the current build');
});
