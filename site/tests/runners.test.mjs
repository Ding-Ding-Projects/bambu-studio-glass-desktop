// Tests for choosing where a build job runs (src/runners-core.js): the pick rules, reading what
// `gh api .../actions/runners` prints, and the workflow file, whose pick script is run for real with a
// stand-in for gh that prints a runner list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const R = require('../src/runners-core.js');
const yaml = require('../../app/node_modules/js-yaml');

test('reads the runner list that gh api prints', () => {
  const list = R.parse(JSON.stringify(R.SAMPLE));
  assert.equal(list.length, 4);
  assert.deepEqual(list[0].labels, ['self-hosted', 'windows', 'x64', 'slicer-build']);
  assert.equal(list[0].plat, 'Windows x64');
  assert.equal(R.stateOf(list[1]), 'Offline');
  assert.equal(R.stateOf(list[2]), 'Busy');
  assert.throws(() => R.parse('nope'), /not JSON/);
  assert.throws(() => R.parse('{"a":1}'), /No runners list/);
});

test('a free runner with every label is chosen, and a pull_request never runs self-hosted', () => {
  const list = R.parse(R.SAMPLE);
  const a = R.decide(list, 'push', 'build-installer');
  assert.equal(a.where, 'self');
  assert.equal(a.runner.name, 'workshop-win-01');
  assert.deepEqual(a.labels, ['self-hosted', 'windows', 'x64', 'slicer-build']);
  const pr = R.decide(list, 'pull_request', 'build-installer');
  assert.equal(pr.where, 'hosted');
  assert.deepEqual(pr.labels, ['windows-2025']);
  assert.equal(pr.rules.find((r) => r.id === 'pr').warn, true);
  const off = list.map((r) => ({ ...r, online: r.name === 'workshop-win-01' ? false : r.online }));
  const b = R.decide(off, 'workflow_dispatch', 'build-installer');
  assert.equal(b.where, 'hosted');
  assert.match(b.reason, /2 offline/);
  assert.equal(R.decide(list, 'push', 'publish-release').runner.name, 'workshop-win-01');
});

const runPick = (text, env, runners) => {
  const dir = mkdtempSync(join(tmpdir(), 'pick-'));
  try {
    writeFileSync(join(dir, 'gh'), `#!/bin/sh\ncat "${join(dir, 'list.json')}"\n`, { mode: 0o755 });
    writeFileSync(join(dir, 'list.json'), JSON.stringify(runners));
    writeFileSync(join(dir, 'out'), '');
    writeFileSync(join(dir, 'sum'), '');
    execFileSync('bash', ['-c', R.pickScript(text)], {
      cwd: dir,
      env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_OUTPUT: join(dir, 'out'), GITHUB_STEP_SUMMARY: join(dir, 'sum'), REPO: 'owner/bambu-studio-glass', ...env },
    });
    return Object.fromEntries(readFileSync(join(dir, 'out'), 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  } finally { rmSync(dir, { recursive: true, force: true }); }
};

test('the workflow file is valid YAML and its build job runs where the pick job says', () => {
  const text = R.workflow('build-installer');
  const doc = yaml.load(text);
  assert.equal(doc.jobs['build-installer']['runs-on'], '${{ fromJSON(needs.pick.outputs.runs-on) }}');
  const env = doc.jobs.pick.steps[0].env;
  assert.deepEqual(JSON.parse(env.NEED), ['self-hosted', 'windows', 'x64', 'slicer-build']);
  assert.equal(JSON.parse(env.HOSTED), 'windows-2025');
});

test('the pick script in the workflow makes the same choice as the page', () => {
  const text = R.workflow('build-installer');
  const doc = yaml.load(text);
  const base = { NEED: doc.jobs.pick.steps[0].env.NEED, HOSTED: doc.jobs.pick.steps[0].env.HOSTED };
  const free = runPick(text, { ...base, EVENT: 'push', GH_TOKEN: 'x' }, R.SAMPLE);
  assert.deepEqual(JSON.parse(free['runs-on']), R.decide(R.parse(R.SAMPLE), 'push', 'build-installer').labels);
  const pr = runPick(text, { ...base, EVENT: 'pull_request', GH_TOKEN: 'x' }, R.SAMPLE);
  assert.equal(JSON.parse(pr['runs-on']), 'windows-2025');
  const none = JSON.parse(JSON.stringify(R.SAMPLE));
  none.runners[0].busy = true;
  const busy = runPick(text, { ...base, EVENT: 'push', GH_TOKEN: 'x' }, none);
  assert.equal(JSON.parse(busy['runs-on']), 'windows-2025');
  assert.equal(R.decide(R.parse(none), 'push', 'build-installer').where, 'hosted');
  const noToken = runPick(text, { ...base, EVENT: 'push', GH_TOKEN: '' }, R.SAMPLE);
  assert.equal(JSON.parse(noToken['runs-on']), 'windows-2025');
});
