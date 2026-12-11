'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const core = require('../core.cjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-ba-'));
const hex = (s) => crypto.createHash('sha256').update(s).digest('hex');

function makeBundle(files) {
  const dir = tmp();
  const entries = Object.entries(files).map(([p, text]) => {
    const to = path.join(dir, 'files', ...p.split('/'));
    fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text);
    return { path: p, size: text.length, sha256: hex(text) };
  });
  fs.writeFileSync(path.join(dir, 'source-manifest.json'), JSON.stringify({ schema: 1, commit: 'a'.repeat(40), files: entries }));
  return dir;
}

test('runs only the root scripts with fixed flags', () => {
  const c = core.jobCommand('build', 'C:\\src\\bsg', { platform: 'win32' });
  assert.equal(c.args.at(-1), '""C:\\src\\bsg\\build.bat" /s"');
  assert.equal(core.jobCommand('run', 'C:\\src\\bsg', { platform: 'win32' }).display, '> build.bat /s /run');
  assert.equal(core.jobCommand('installer', 'C:\\src\\bsg', { platform: 'win32' }).display, '> build-installer.bat /s');
  assert.equal(core.jobCommand('installer', 'C:\\src\\bsg', { platform: 'win32', publish: false }).display, '> build-installer.bat /s --no-publish');
  assert.throws(() => core.jobCommand('build', 'C:\\a&calc', { platform: 'win32' }), /cannot run safely/);
  assert.throws(() => core.jobCommand('build', 'C:\\100%', { platform: 'win32' }), /cannot run safely/);
  assert.throws(() => core.jobCommand('evil', 'C:\\src', { platform: 'win32' }), /Unknown job/);
  assert.throws(() => core.jobCommand('build', '/src', { platform: 'linux' }), /needs Windows/);
});

test('finds a checkout next to the exe or a few folders up', () => {
  const root = tmp();
  for (const f of ['build.bat', 'build-installer.bat', 'build.manifest.json']) fs.writeFileSync(path.join(root, f), '');
  const deep = path.join(root, 'tools', 'build-assistant', 'dist');
  fs.mkdirSync(deep, { recursive: true });
  assert.equal(core.findCheckout([deep]), root);
  assert.equal(core.findCheckout([tmp()]), null);
});

test('unpacks the built-in source, checks every file and writes SOURCE_COMMIT', () => {
  const bundle = makeBundle({ 'build.bat': '@echo off', 'scripts/build.ps1': 'Write-Host hi' });
  const dest = tmp();
  const r = core.unpackBundle(bundle, dest);
  assert.equal(r.reused, false);
  assert.equal(fs.readFileSync(path.join(r.dir, 'scripts', 'build.ps1'), 'utf8'), 'Write-Host hi');
  assert.equal(fs.readFileSync(path.join(r.dir, 'SOURCE_COMMIT'), 'utf8').trim(), 'a'.repeat(40));
  assert.equal(core.unpackBundle(bundle, dest).reused, true);
  fs.writeFileSync(path.join(r.dir, 'build.bat'), 'changed');
  assert.equal(core.unpackBundle(bundle, dest).reused, false, 'a changed copy is replaced');
  assert.equal(fs.readFileSync(path.join(r.dir, 'build.bat'), 'utf8'), '@echo off');
});

test('refuses a tampered bundle and unsafe paths', () => {
  const bundle = makeBundle({ 'build.bat': '@echo off' });
  fs.writeFileSync(path.join(bundle, 'files', 'build.bat'), 'tampered');
  const dest = tmp();
  assert.throws(() => core.unpackBundle(bundle, dest), /does not match/);
  assert.deepEqual(fs.readdirSync(dest), [], 'nothing is left behind');
  const evil = makeBundle({ 'ok.txt': 'x' });
  const m = JSON.parse(fs.readFileSync(path.join(evil, 'source-manifest.json')));
  m.files[0].path = '../escape.txt';
  fs.writeFileSync(path.join(evil, 'source-manifest.json'), JSON.stringify(m));
  assert.throws(() => core.unpackBundle(evil, tmp()), /Bad entry/);
});

test('tool states come from the fetcher receipts', () => {
  const src = tmp(); const local = tmp();
  fs.writeFileSync(path.join(src, 'build.manifest.json'), JSON.stringify({ toolchainRoot: '%LOCALAPPDATA%\\BambuStudioGlass\\toolchain'.replace(/\\/g, path.sep),
    tools: { node: { version: '22.12.0', sha256: 'n' }, cmake: { version: '3.31.6', sha256: 'c' }, gh: { version: '2.63.2', sha256: 'g', installerOnly: true } } }));
  const nodeDir = path.join(local, 'BambuStudioGlass', 'toolchain', 'node-22.12.0');
  fs.mkdirSync(nodeDir, { recursive: true });
  fs.writeFileSync(path.join(nodeDir, '.receipt.json'), '\uFEFF' + JSON.stringify({ archiveSha256: 'n' }));
  const s = core.toolStates(src, { platform: 'win32', env: { LOCALAPPDATA: local }, vswhere: () => '17.12.3' });
  assert.deepEqual(s.map((t) => [t.name, t.state, t.ok]), [
    ['Node.js', '22.12.0', true], ['Visual Studio Build Tools', '17.12.3', true],
    ['CMake', 'Downloaded on first build', false], ['GitHub CLI', 'Downloaded for installers', false]]);
  assert.equal(core.toolStates(src, { platform: 'linux' })[0].state, 'Windows only');
});

test('the bundler output matches the committed files', { skip: !process.env.BA_CHECK_BUNDLE && 'set BA_CHECK_BUNDLE=1 after npm run bundle' }, () => {
  const dir = path.join(__dirname, '..', 'source-bundle');
  const m = core.readBundle(dir);
  assert.ok(m.files.some((f) => f.path === 'build.bat'));
  assert.ok(!m.files.some((f) => f.path.startsWith('.agent/')), 'local-only files are never bundled');
  assert.deepEqual(core.verifyTree(path.join(dir, 'files'), m), []);
});
