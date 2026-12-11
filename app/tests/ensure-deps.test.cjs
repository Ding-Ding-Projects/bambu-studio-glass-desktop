// The install check must notice anything that is missing or at another version.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const deps = require('../../scripts/ensure-deps.cjs');

const lock = { packages: {
  '': { name: 'x' },
  'node_modules/a': { version: '1.0.0' },
  'node_modules/b': { version: '2.0.0' },
  'node_modules/a/node_modules/c': { version: '3.0.0' },
  'node_modules/mac-only': { version: '1.0.0', optional: true, os: ['darwin'] },
} };

test('a complete install has nothing missing', () => {
  const installed = { packages: {
    'node_modules/a': { version: '1.0.0' }, 'node_modules/b': { version: '2.0.0' },
    'node_modules/a/node_modules/c': { version: '3.0.0' },
  } };
  assert.deepEqual(deps.missingPackages(lock, installed), []);
});

test('a missing package and a wrong version are both reported', () => {
  const installed = { packages: { 'node_modules/a': { version: '1.0.0' }, 'node_modules/b': { version: '2.1.0' } } };
  assert.deepEqual(deps.missingPackages(lock, installed), [
    { name: 'b', want: '2.0.0', have: '2.1.0' },
    { name: 'c', want: '3.0.0', have: 'missing' },
  ]);
});

test('no install record at all means everything is missing', () => {
  assert.equal(deps.missingPackages(lock, null).length, 3);
  assert.equal(deps.missingPackages(null, null).length, 1);
});

function fakeProject(withBinary) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-deps-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ devDependencies: { electron: '9.9.9' } }));
  fs.writeFileSync(path.join(dir, 'package-lock.json'), JSON.stringify({ packages: { '': {}, 'node_modules/electron': { version: '9.9.9' } } }));
  const root = path.join(dir, 'node_modules', 'electron');
  fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'node_modules', '.package-lock.json'), JSON.stringify({ packages: { 'node_modules/electron': { version: '9.9.9' } } }));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '9.9.9' }));
  if (withBinary) {
    fs.writeFileSync(path.join(root, 'dist', 'version'), 'v9.9.9');
    fs.writeFileSync(path.join(root, 'dist', deps.runtimeBinaryName(process.platform).split('/')[0]), '');
  }
  return dir;
}

test('packages without the runtime binary do not count as fully installed', () => {
  const dir = fakeProject(false);
  const p = deps.plan(dir);
  assert.equal(p.needInstall, false);
  assert.equal(p.needRuntime, true);
  assert.equal(deps.ensure(dir, { checkOnly: true }).ok, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('packages with the right runtime binary count as fully installed', () => {
  const dir = fakeProject(true);
  assert.equal(deps.ensure(dir, { checkOnly: true }).ok, true);
  fs.writeFileSync(path.join(dir, 'node_modules', 'electron', 'dist', 'version'), 'v1.0.0');
  assert.equal(deps.ensure(dir, { checkOnly: true }).ok, false, 'an old binary is not enough');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('every npm script that starts or packages the app checks the install first', () => {
  for (const file of ['../package.json', '../../tools/build-assistant/package.json']) {
    const s = require(file).scripts;
    assert.match(s.postinstall, /ensure-deps\.cjs \. --runtime-only$/, file);
    for (const name of Object.keys(s)) {
      if (name === 'start' || /^dist/.test(name)) assert.match(s[`pre${name}`] || '', /ensure-deps\.cjs \.$/, `${file} pre${name}`);
    }
  }
});

test('the build manifest leaves no tool for later', () => {
  const m = require('../../build.manifest.json');
  for (const [name, tool] of Object.entries(m.tools)) assert.ok(!tool.installerOnly, name);
});
