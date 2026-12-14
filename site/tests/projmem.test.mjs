// Project memory folders: folders from any picked path, the four layout checks, the public mirror
// and a new project's folder.
// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const M = require('../src/projmem-core.js');

test('folders come from memory/projects, projects or the picked projects folder itself', () => {
  const a = M.folders([{ path: 'memory/projects/a/README.md', text: '' }, { path: 'repo/memory/projects/b/lessons.md', text: '' }]);
  assert.deepEqual(a.map((d) => d.name), ['a', 'b']);
  const b = M.folders([{ path: 'projects/c/private/x.md', text: '' }]);
  assert.equal(b[0].name, 'c');
  assert.equal(b[0].priv.length, 1);
  const c = M.folders([{ path: 'projects/d/README.md', text: '' }, { path: 'projects/README.md', text: '' }]);
  assert.deepEqual(c.map((d) => d.name), ['d']);
});

test('the samples pass all four checks in both views', () => {
  const d = M.folders(M.SAMPLE);
  assert.equal(d.length, 4);
  assert.equal(M.check(d).passed, 4);
  assert.equal(M.check(M.folders(M.mirror(M.SAMPLE)), { mirrorView: true }).passed, 4);
});

test('each check fails for its own reason', () => {
  const files = [
    { path: 'memory/projects/no-readme/lessons.md', text: '# Lessons\n' },
    { path: 'memory/projects/no-scope/README.md', text: '# No scope\n\nJust notes.\n' },
    { path: 'memory/projects/too-wide/README.md', text: '# Wide\n\nScope: this.\n\nApply this to every project.\n' },
    { path: 'memory/projects/kept/README.md', text: '# Kept\n\n## Scope\n\nOne.\n' },
    { path: 'memory/projects/kept/private/s.md', text: 'x' },
    { path: 'memory/projects/Bad Name/README.md', text: 'Scope: x' },
  ];
  const r = M.check(M.folders(files), { mirrorView: true });
  const by = Object.fromEntries(r.items.map((x) => [x.id, x.bad]));
  assert.ok(by.readme.some((x) => x.startsWith('no-readme')) && by.readme.some((x) => x.startsWith('Bad Name')));
  assert.deepEqual(by.scope, ['no-scope/README.md has no Scope heading or Scope: line']);
  assert.match(by.global[0], /^too-wide\/README\.md: "every project"/);
  assert.deepEqual(by.mirror, ['kept/private/s.md is in the mirror']);
  assert.equal(M.check(M.folders(files)).items.find((x) => x.id === 'mirror').ok, true, 'the repository view may hold a snapshot');
});

test('the public mirror leaves every private snapshot behind', () => {
  const m = M.mirror(M.SAMPLE);
  assert.equal(m.length, M.SAMPLE.length - 1);
  assert.ok(m.every((f) => !M.isPrivate(f.path)));
});

test('a new project folder passes the check, and a wide or bad one is refused', () => {
  const r = M.newFolder('Print-Shop', 'Orders for one print shop.');
  assert.ok(r.ok);
  assert.deepEqual(r.files.map((f) => f.path), ['memory/projects/print-shop/README.md', 'memory/projects/print-shop/lessons.md']);
  assert.equal(M.check(M.folders(r.files)).passed, 4);
  assert.equal(M.newFolder('a b', 'x').ok, false);
  assert.equal(M.newFolder('ok', 'Rules for all projects').ok, false);
});
