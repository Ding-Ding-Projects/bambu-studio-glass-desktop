// Tests for publishing to a forge (src/forge-core.js): name rules, visibility per owner, the route a
// publish takes and why, the API calls and git lines of each route, and the repository's files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const F = require('../src/forge-core.js');
const [gh, gl, cb] = F.ACCOUNTS;

test('names follow each forge, and a taken name is refused without overwriting', () => {
  assert.equal(F.checkName('github', 'hinge-bracket.profiles_2'), '');
  for (const bad of ['', '.', '..', 'has space', 'x.git', 'a'.repeat(101), 'naïve']) assert.notEqual(F.checkName('github', bad), '', bad);
  assert.match(F.checkName('gitlab', '-dash'), /GitLab names start/);
  assert.match(F.checkName('gitlab', 'feed.atom'), /\.atom/);
  const d = F.decide(gh, { owner: 'maker-one', name: 'Hinge-Profiles', visibility: 'public', route: 'copy' });
  assert.equal(d.ok, false);
  assert.match(d.title, /already exists/);
});

test('visibility depends on the forge and the owner', () => {
  assert.deepEqual(F.visibilities(gh, 'maker-one'), ['public', 'private']);
  assert.deepEqual(F.visibilities(gh, 'acme-fab'), ['public', 'private', 'internal']);
  assert.deepEqual(F.visibilities(gl, 'workshop-two'), ['public', 'internal', 'private']);
  assert.deepEqual(F.visibilities(cb, 'studio-three'), ['public', 'private']);
  assert.equal(F.decide(gh, { owner: 'maker-one', name: 'x', visibility: 'internal', route: 'copy' }).ok, false);
});

test('fork is taken only when it can be, and the reason is always reported', () => {
  const r = (a, o) => F.decide(a, { name: 'shared-profiles', visibility: 'public', route: 'fork', ...o });
  assert.equal(r(gh, { owner: 'maker-one' }).route, 'fork');
  assert.equal(r(gh, { owner: 'acme-fab' }).route, 'fork');
  assert.match(r(gh, { owner: 'maker-one', visibility: 'private' }).reason, /stays public/);
  assert.equal(r(gh, { owner: 'print-lab' }).route, 'copy');
  assert.match(r(gh, { owner: 'print-lab' }).reason, /already has a fork/);
  assert.equal(r(gl, { owner: 'workshop-two' }).route, 'copy');
  assert.match(r(cb, { owner: 'studio-three' }).reason, /cannot fork them/);
  for (const a of F.ACCOUNTS) assert.ok(F.decide(a, { owner: a.user, name: 'z1', visibility: 'public', route: 'copy' }).reason);
});

test('each route makes the forge\'s real calls and keeps the token out of every line', () => {
  const req = { owner: 'acme-fab', name: 'shared', visibility: 'internal', route: 'copy' };
  const out = F.publish(gh, req, F.files());
  assert.equal(out.route, 'copy');
  assert.equal(out.calls[0].url, 'https://api.github.com/orgs/acme-fab/repos');
  assert.equal(out.calls[0].body.visibility, 'internal');
  assert.equal(F.calls(gh, { owner: 'maker-one', name: 'p' }, 'copy')[0].url, 'https://api.github.com/user/repos');
  assert.equal(F.calls(gh, { owner: 'maker-one', name: 'p', visibility: 'private' }, 'copy')[0].body.private, true);
  const fork = F.calls(gh, { owner: 'acme-fab', name: 'p' }, 'fork')[0];
  assert.equal(fork.url, 'https://api.github.com/repos/print-commons/glass-profiles/forks');
  assert.deepEqual(fork.body, { organization: 'acme-fab', name: 'p', default_branch_only: true });
  assert.equal(F.calls(gl, { owner: 'bench-group', name: 'p', visibility: 'internal' }, 'copy')[0].url, 'https://gitlab.com/api/v4/projects');
  assert.equal(F.calls(cb, { owner: 'studio-three', name: 'p', visibility: 'private' }, 'copy')[0].body.private, true);
  assert.equal(out.git.at(-1), 'git -c credential.helper=manager push -u origin main');
  assert.ok(out.git.includes('git remote add origin https://github.com/acme-fab/shared.git'));
  assert.ok(!JSON.stringify(out).match(/token|ghp_|glpat/i));
  assert.equal(F.keyName(gl), 'bambu-studio-glass/forge/gitlab.com/workshop-two');
});

test('the repository holds a profile per printer and ink, valid JSON, and a README listing them', () => {
  const list = F.files('Hinge bracket set');
  const printers = list.filter((f) => f.name.startsWith('printers/'));
  const inks = list.filter((f) => f.name.startsWith('inks/'));
  assert.equal(printers.length, 17);
  assert.equal(inks.length, 12);
  for (const f of [...printers, ...inks, list.find((x) => x.name === 'project.json')]) JSON.parse(f.data);
  const readme = list.find((f) => f.name === 'README.md').data;
  for (const f of [...printers, ...inks]) assert.ok(readme.includes(f.name), f.name);
  assert.equal(new Set(list.map((f) => f.name)).size, list.length);
  assert.ok(F.size(list) > 5000);
});
