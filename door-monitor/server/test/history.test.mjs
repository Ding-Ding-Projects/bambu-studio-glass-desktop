import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { History, entryFilter } from '../src/history.mjs';

const hasGit = (() => { try { execFileSync('git', ['--version']); return true; } catch { return false; } })();

test('entries are written to a daily file and read back newest first with filters', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'history-'));
  const history = new History(dir, { commitEveryMs: 0 });
  try {
    await history.init();
    history.record('printer', 'state', 'IDLE → PREPARE');
    history.record('error', 'hms', 'HMS 0300_2000_0002_0001');
    history.record('queue', 'retry', 'pot upload failed: connection reset');
    await history.flush();
    const day = new Date().toISOString().slice(0, 10);
    const all = await history.readDay(day, entryFilter());
    assert.equal(all.total, 3);
    assert.equal(all.entries[0].kind, 'queue');
    const errors = await history.readDay(day, entryFilter({ q: 'upload|HMS', regex: true }));
    assert.deepEqual(errors.entries.map((e) => e.kind), ['queue', 'error']);
    const printerOnly = await history.readDay(day, entryFilter({ kinds: ['printer'] }));
    assert.equal(printerOnly.entries.length, 1);
    const days = await history.days();
    assert.equal(days[0].day, day);
    assert.equal(days[0].entries, 3);
    const lines = [];
    for await (const line of history.range(day, day, entryFilter())) lines.push(JSON.parse(line).text);
    assert.equal(lines[0], 'IDLE → PREPARE');
  } finally {
    history.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

test('the history is committed to a git repository and never loses earlier commits', { skip: !hasGit && 'git is not installed' }, async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'history-'));
  const history = new History(dir, { commitEveryMs: 0 });
  try {
    await history.init();
    history.record('door', 'front', 'Front door opened');
    assert.equal(await history.commit(), true);
    history.record('door', 'front', 'Front door closed');
    assert.equal(await history.commit(), true);
    assert.equal(await history.commit(), false);
    const status = await history.status();
    assert.equal(status.git, true);
    assert.equal(status.commits, 3);
    const bundle = await history.bundle();
    assert.match(execFileSync('git', ['bundle', 'verify', bundle], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) + 'ok', /ok/);
  } finally {
    history.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

test('a bad regular expression is reported, not swallowed', () => {
  assert.throws(() => entryFilter({ q: '(', regex: true }));
});
