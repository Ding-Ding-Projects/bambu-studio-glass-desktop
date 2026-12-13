// The Workflows tab on the Tools page: the site's own YAML reader, and what each event starts,
// checked against the repository's real workflow files.
// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const require = createRequire(import.meta.url);
const W = require(join(here, '..', 'src', 'workflows-core.js'));
const dir = join(repo, '.github', 'workflows');
const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort();
const flows = files.map((f) => W.fromWorkflow(f, W.parseYaml(readFileSync(join(dir, f), 'utf8'))));
const byName = (plan, name) => plan.find((p) => p.workflow.name === name);
const started = (plan) => plan.filter((p) => p.started).map((p) => p.workflow.name).sort();

test('the YAML reader agrees with a full YAML library on every YAML file in the repository', { skip: !existsSync(join(repo, 'app', 'node_modules', 'js-yaml')) && 'js-yaml is not installed' }, () => {
  const yaml = require(join(repo, 'app', 'node_modules', 'js-yaml'));
  const all = execFileSync('git', ['ls-files', '*.yml', '*.yaml'], { cwd: repo, encoding: 'utf8' }).trim().split('\n').filter(Boolean);
  assert.ok(all.length >= files.length);
  for (const f of all) {
    const text = readFileSync(join(repo, f), 'utf8');
    assert.deepEqual(W.parseYaml(text), yaml.load(text), f);
  }
});

test('the YAML reader handles comments, quotes, flow lists and maps, and block text', () => {
  const v = W.parseYaml([
    'name: "Quoted # not a comment" # a comment',
    "single: 'it''s'",
    'on:',
    '  push:',
    "    branches: ['**', main]",
    '  workflow_dispatch:',
    'list:',
    '  - { arch: amd64, runner: ubuntu-24.04 }',
    '  - plain',
    '  - key: value',
    '    other: 2',
    'run: |',
    '  echo one',
    '',
    '  echo two',
    'folded: >-',
    '  a',
    '  b',
    'n: 55',
    'f: false',
    'v: 22.12.0',
  ].join('\n'));
  assert.equal(v.name, 'Quoted # not a comment');
  assert.equal(v.single, "it's");
  assert.deepEqual(v.on, { push: { branches: ['**', 'main'] }, workflow_dispatch: null });
  assert.deepEqual(v.list, [{ arch: 'amd64', runner: 'ubuntu-24.04' }, 'plain', { key: 'value', other: 2 }]);
  assert.equal(v.run, 'echo one\n\necho two\n');
  assert.equal(v.folded, 'a b');
  assert.equal(v.n, 55);
  assert.equal(v.f, false);
  assert.equal(v.v, '22.12.0');
});

test('a push to main starts the workflows that build and publish, and the slicer only for its files', () => {
  const web = W.plan(flows, { kind: 'push', branch: 'main', files: ['site/src/site.css'] });
  assert.ok(byName(web, 'Release').started);
  assert.ok(byName(web, 'Website').started);
  assert.ok(!byName(web, 'Slicer').started);
  assert.match(byName(web, 'Slicer').why, /changed files/);
  const slicer = W.plan(flows, { kind: 'push', branch: 'main', files: ['engine/slicer/fork.json'] });
  assert.ok(byName(slicer, 'Slicer').started);
  const site = byName(web, 'Website');
  assert.deepEqual(site.layers.map((l) => l.map((j) => j.id)), [['build'], ['deploy'], ['cloudflare']]);
  assert.ok(site.layers.flat().every((j) => j.runs));
});

test('a push to another branch builds a release but publishes no website', () => {
  const p = W.plan(flows, { kind: 'push', branch: 'feature', files: ['site/src/site.css'] });
  assert.ok(byName(p, 'Release').started);
  assert.ok(!byName(p, 'Website').started);
  assert.match(byName(p, 'Website').why, /main only/);
});

test('when a release finishes on main only the website starts again', () => {
  const p = W.plan(flows, { kind: 'after', workflow: 'Release', branch: 'main' });
  assert.deepEqual(started(p), ['Website']);
  assert.deepEqual(started(W.plan(flows, { kind: 'after', workflow: 'Release', branch: 'feature' })), []);
});

test('a run by hand follows the inputs and the jobs it waits for', () => {
  const hand = (inputs) => byName(W.plan(flows, { kind: 'dispatch', workflow: 'Glass appliance', branch: 'main', inputs }), 'Glass appliance');
  const rehearsal = hand({ architecture: 'both', release_tag: '' });
  assert.ok(rehearsal.started);
  const job = (p, id) => p.layers.flat().find((j) => j.id === id);
  assert.ok(job(rehearsal, 'media').runs);
  assert.ok(job(rehearsal, 'boot-arm').runs);
  assert.ok(!job(rehearsal, 'publish').runs);
  const x86 = hand({ architecture: 'x86_64', release_tag: 'v1' });
  assert.ok(!job(x86, 'boot-arm').runs);
  assert.ok(!job(x86, 'publish').runs);
  assert.ok(job(hand({ architecture: 'both', release_tag: 'v1' }), 'publish').runs);
  const offMain = byName(W.plan(flows, { kind: 'dispatch', workflow: 'Glass appliance', branch: 'feature', inputs: { architecture: 'both' } }), 'Glass appliance');
  assert.ok(offMain.layers.flat().every((j) => !j.runs));
  assert.deepEqual(started(W.plan(flows, { kind: 'dispatch', workflow: 'Engine', branch: 'main' })), ['Engine']);
});

test('machines, matrices, time limits and queues are read as written', () => {
  const hosted = flows.find((w) => w.file === 'hosted.yml');
  assert.deepEqual(hosted.jobs.find((j) => j.id === 'compile').runsOn, ['ubuntu-24.04', 'ubuntu-24.04-arm']);
  assert.equal(hosted.jobs.find((j) => j.id === 'compile').timeout, 140);
  assert.deepEqual(W.machine('ubuntu-24.04-arm'), { label: 'ubuntu-24.04-arm', os: 'Ubuntu 24.04', arch: 'Arm64', hosted: true, family: 'linux' });
  assert.equal(W.machine('windows-latest').family, 'windows');
  assert.match(W.queueText(hosted.concurrency), /per branch: a newer run waits/);
  assert.match(W.queueText(null), /side by side/);
  assert.match(W.queueText({ group: 'x', cancel: true }), /cancels/);
  assert.ok(W.globMatch('engine/slicer/**', 'engine/slicer/a/b.cpp'));
  assert.ok(!W.globMatch('engine/slicer/**', 'engine/other.cpp'));
  assert.ok(W.matchAny(['**'], 'any/branch'));
});

test('every job in the dependency list exists in the workflows', () => {
  const deps = W.dependencies(readFileSync(join(dir, 'DEPENDENCIES.md'), 'utf8'));
  assert.ok(deps.length >= 10);
  for (const d of deps) {
    const w = flows.find((x) => x.name === d.workflow);
    assert.ok(w, d.workflow);
    assert.ok(w.jobs.some((j) => j.id === d.job), `${d.workflow} ${d.job}`);
  }
});

test('the tab keeps nothing, sends nothing and every button has an icon', () => {
  const src = readFileSync(join(here, '..', 'src', 'workflows-core.js'), 'utf8');
  for (const bad of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon(', 'localStorage', 'indexedDB', 'import(']) assert.ok(!src.includes(bad), bad);
  const page = join(here, '..', 'dist', 'tools.html');
  if (!existsSync(page)) return;
  const html = readFileSync(page, 'utf8');
  const panel = html.slice(html.indexOf('data-tool="workflows"'), html.indexOf('data-tool="icon"'));
  assert.ok(panel.includes('id="wf-data"'));
  for (const b of panel.match(/<button\b[\s\S]*?<\/button>/g) || []) assert.ok(b.includes('<svg'), b.slice(0, 120));
});
