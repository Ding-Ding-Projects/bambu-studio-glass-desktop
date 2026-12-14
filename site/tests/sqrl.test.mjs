// Tests for the Windows installer release check (src/sqrl-core.js): it must keep the release's own
// rules (publish-release.ps1, app/updates.cjs, app/squirrel.cjs) and block a broken release.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Q = require('../src/sqrl-core.js');
const U = require('../../app/updates.cjs');
const SQ = require('../../app/squirrel.cjs');

const hashed = async (list) => {
  for (const f of list) { f.size = f.bytes.length; f.sha1 = await Q.sha1(f.bytes); f.sha256 = await Q.sha256(f.bytes); }
  return list;
};
const sample = async () => {
  const set = await hashed(Q.SAMPLE('0.1.0'));
  const text = Q.releasesText(set.filter((f) => /\.nupkg$/.test(f.name)));
  const rel = { name: 'RELEASES', text, bytes: new TextEncoder().encode(text) };
  await hashed([rel]);
  return [...set, rel];
};

test('hashes are the real SHA-1 and SHA-256', async () => {
  const b = new TextEncoder().encode('abc');
  assert.equal(await Q.sha1(b), createHash('sha1').update(b).digest('hex'));
  assert.equal(await Q.sha256(b), createHash('sha256').update(b).digest('hex'));
});

test('the required assets are the ones the publish script requires', () => {
  const ps = readFileSync(new URL('../../.github/scripts/publish-release.ps1', import.meta.url), 'utf8');
  const want = /foreach \(\$want in @\(([^)]*)\)\)/.exec(ps)[1].match(/'([^']+)'/g).map((s) => s.slice(1, -1));
  assert.deepEqual(Q.REQUIRED.map((r) => r.src), want);
});

test('a complete sample release passes and writes SHA256SUMS.txt the updater can read', async () => {
  const files = await sample();
  const out = Q.releaseCheck(files);
  assert.equal(out.ok, true, out.reasons.join(' '));
  const sums = U.parseSums(out.sums);
  assert.equal(Object.keys(sums).length, files.length);
  const setup = files.find((f) => /Setup.*\.exe$/.test(f.name));
  assert.equal(sums[setup.name], setup.sha256);
  assert.equal(Q.checkSetup(out.sums, setup.name, setup.sha256).ok, true);
  assert.match(Q.checkSetup(out.sums, setup.name, '0'.repeat(64)).message, /was not started/);
  assert.match(Q.checkSetup('', setup.name, setup.sha256).message, /does not name the setup file/);
});

test('a missing delta package, a missing asset or a changed byte blocks the release', async () => {
  let files = (await sample()).filter((f) => !/-delta\.nupkg$/.test(f.name));
  let out = Q.releaseCheck(files);
  assert.equal(out.ok, false);
  assert.ok(out.reasons.some((r) => /-delta\.nupkg, but that file was not produced/.test(r)));
  files = (await sample()).filter((f) => !/-x64\.exe$/.test(f.name));
  out = Q.releaseCheck(files);
  assert.deepEqual(out.reasons, ['Missing release asset matching -x64\\.exe$']);
  files = await sample();
  const full = files.find((f) => /-full\.nupkg$/.test(f.name));
  full.bytes = full.bytes.slice(); full.bytes[3] ^= 1; await hashed([full]);
  out = Q.releaseCheck(files);
  assert.ok(out.reasons.some((r) => /does not match the SHA-1/.test(r)));
  assert.equal(out.sums, '');
});

test('RELEASES lines are read strictly', () => {
  const r = Q.parseReleases(`\uFEFF${'A'.repeat(40)} App-1.0.0-full.nupkg 1234\r\nnot a line\r\n`);
  assert.equal(r.lines.length, 1);
  assert.equal(r.lines[0].sha1, 'a'.repeat(40));
  assert.equal(r.problems.length, 1);
});

test('Squirrel events match the app', () => {
  for (const e of Q.EVENTS) assert.equal(Q.squirrelAction(e.arg), SQ.squirrelAction(e.arg), e.arg);
  const exists = (p) => p === 'C:\\L\\BambuStudioGlass\\Update.exe';
  assert.equal(Q.installedBySetup('C:\\L\\BambuStudioGlass\\app-1.0.0\\BambuStudioGlass.exe', exists), true);
  assert.equal(Q.installedBySetup('C:\\Downloads\\BambuStudio-Glass-1.0.0-x64.exe', exists), false);
});

test('the page scripts send nothing anywhere', () => {
  const src = readFileSync(new URL('../src/sqrl.js', import.meta.url), 'utf8') + readFileSync(new URL('../src/sqrl-core.js', import.meta.url), 'utf8');
  for (const bad of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon(', 'localStorage.setItem(', 'import(']) assert.ok(!src.includes(bad), bad);
});
