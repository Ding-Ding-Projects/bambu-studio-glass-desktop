// Each release says how long every part of its build took, read from the GitHub Actions run that built it.
// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTiming, spell } from '../release.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const run = { html_url: 'https://github.com/o/r/actions/runs/123', run_started_at: '2026-12-12T15:58:13Z', updated_at: '2026-12-12T16:14:57Z' };
const step = (name, a, b, conclusion = 'success') => ({ name, started_at: a, completed_at: b, conclusion });

test('a run and its jobs become one row per step, in order, with seconds', () => {
  const t = buildTiming(run, [{ name: 'Build', steps: [
    step('Set up job', '2026-12-12T15:58:16Z', '2026-12-12T15:58:17Z'),
    step('build.bat /s', '2026-12-12T15:58:31Z', '2026-12-12T16:06:00Z'),
    step('Publish a normal release', '2026-12-12T16:14:06Z', '2026-12-12T16:14:33Z', 'failure'),
    step('Not run yet', null, null, null),
    step('Post Run actions/checkout@v4', '2026-12-12T16:14:53Z', '2026-12-12T16:14:55Z'),
  ] }]);
  assert.equal(t.total, 1004);
  assert.equal(t.url, run.html_url);
  assert.equal(t.left, 1, 'a step with no times is counted, not dropped silently');
  assert.deepEqual(t.parts.map((p) => [p.name, p.seconds, p.state, p.runner]), [
    ['Set up job', 1, 'success', true], ['build.bat /s', 449, 'success', false],
    ['Publish a normal release', 27, 'failure', false], ['Post Run actions/checkout@v4', 2, 'success', true],
  ]);
});

test('anything odd from GitHub is refused or cleaned, never trusted', () => {
  assert.equal(buildTiming(null, []), null);
  assert.equal(buildTiming(run, null), null);
  assert.equal(buildTiming(run, [{ name: 'x', steps: [step('a', 'nope', 'nope')] }]), null);
  const t = buildTiming({ ...run, html_url: 'https://evil.example/actions/runs/1' }, [{ name: 'J<b>', steps: [step('<img src=x>', '2026-12-12T15:58:16Z', '2026-12-12T15:58:15Z'), step('ok', '2026-12-12T15:58:16Z', '2026-12-12T15:58:18Z', 'weird')] }]);
  assert.equal(t.url, null, 'only a run address on github.com is linked');
  assert.equal(t.left, 1, 'an end before its start is left out');
  assert.equal(t.parts[0].state, 'other');
  assert.ok(!/[<>]/.test(t.parts[0].job));
});

test('durations read the way people say them', () => {
  assert.equal(spell(0), '0 s');
  assert.equal(spell(59), '59 s');
  assert.equal(spell(60), '1 min');
  assert.equal(spell(489), '8 min 9 s');
  assert.equal(spell(3600), '1 h');
  assert.equal(spell(3725), '1 h 2 min');
});

test('the fetch reads the Release run of each of the ten newest releases', () => {
  const src = readFileSync(join(here, '..', 'fetch-release.mjs'), 'utf8');
  assert.match(src, /result\.history\.slice\(0, 10\)/);
  assert.match(src, /r\.path === '\.github\/workflows\/release\.yml'/);
  assert.match(src, /actions\/runs\/\$\{run\.id\}\/jobs/);
});

test('the Changes page shows the parts of every release that has them', { skip: !existsSync(join(here, '..', 'dist', 'changes.html')) || !existsSync(join(here, '..', '.cache', 'release.json')) }, () => {
  const html = readFileSync(join(here, '..', 'dist', 'changes.html'), 'utf8');
  const rel = JSON.parse(readFileSync(join(here, '..', '.cache', 'release.json'), 'utf8'));
  const want = (rel.history || []).filter((h) => h.timing?.parts?.length).length;
  assert.equal((html.match(/<details class="reltime" data-timing>/g) || []).length, want);
});
