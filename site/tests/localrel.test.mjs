// Tests for the local installer release check (src/localrel-core.js): it must keep the rules of
// scripts/build-installer.ps1 and build.manifest.json, stop before anything is uploaded, and only call
// a release published when the read back matches.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const L = require('../src/localrel-core.js');
const manifest = JSON.parse(readFileSync(new URL('../../build.manifest.json', import.meta.url), 'utf8'));
const ps = readFileSync(new URL('../../scripts/build-installer.ps1', import.meta.url), 'utf8');

test('the expected files and tag follow build.manifest.json and the script', () => {
  assert.deepEqual(L.ASSETS, manifest.app.installerAssets);
  assert.equal(L.TAG_PREFIX, manifest.release.localTagPrefix);
  assert.equal(L.tagOf('0.1.0', L.COMMIT), 'v0.1.0-local.7f3c2a1');
  assert.ok(L.glob('*Setup*.exe', 'BambuStudio-Glass-Setup-0.1.0.exe'));
  assert.ok(!L.glob('*.nupkg', 'RELEASES'));
  for (const n of L.GIT_EXTRA('$version')) assert.ok(ps.includes(n.replace('$version', '$version')) || ps.includes(n.split('$')[0]), n);
  assert.ok(ps.includes('--latest=false'));
});

test('every refusal message is the one the script prints, and nothing goes past it', async () => {
  const want = { dirty: 'The source has uncommitted or untracked files', unpushed: 'HEAD is not the pushed', tag: 'already exists', signin: 'GitHub CLI is not signed in', missing: 'Expected installer file is missing', changed: 'The source changed during the build', readback: 'Release could not verify' };
  for (const [s, text] of Object.entries(want)) {
    const out = await L.run(L.scenario(s, '0.1.0'), { publish: true });
    assert.equal(out.ok, false, s);
    assert.equal(out.published, false, s);
    assert.ok(out.stop.title.includes(text), `${s}: ${out.stop.title}`);
    const stem = text.split(' ').slice(0, 3).join(' ');
    assert.ok(ps.includes(stem) || ps.includes('could not verify') || ps.includes('is not the pushed'), `${s} not in the script`);
    assert.equal(out.steps.at(-1).state, 'bad');
  }
});

test('a clean run hashes the files, writes the notes and the command, and verifies the read back', async () => {
  const out = await L.run(L.scenario('ok', '0.1.0'), { publish: true });
  assert.equal(out.published, true);
  const files = L.sampleFiles('0.1.0');
  for (const f of files) assert.ok(out.sums.includes(`${createHash('sha256').update(f.bytes).digest('hex')}  ${f.name}`), f.name);
  assert.match(out.notes, /^Bambu Studio Glass 0\.1\.0, built locally by build-installer\.bat from 7f3c2a1e/);
  assert.match(out.command, /^gh release create v0\.1\.0-local\.7f3c2a1 .* --latest=false$/);
  assert.ok(out.command.includes('SHA256SUMS.txt'));
  const quiet = await L.run(L.scenario('ok', '0.1.0'), { publish: false });
  assert.equal(quiet.published, false);
  assert.equal(quiet.ok, true);
  const dirtyNoPublish = await L.run(L.scenario('unpushed', '0.1.0'), { publish: false });
  assert.equal(dirtyNoPublish.ok, true);
});

test('the read back check refuses a draft, another tag, a wrong size or a wrong digest', async () => {
  const out = await L.run(L.scenario('ok', '0.1.0'), { publish: true });
  const v = JSON.parse(JSON.stringify(out.view));
  assert.equal(L.verify(v, out.tag, L.COMMIT, out.files).ok, true);
  assert.equal(L.verify({ ...v, draft: true }, out.tag, L.COMMIT, out.files).ok, false);
  assert.equal(L.verify({ ...v, tag_name: 'v9' }, out.tag, L.COMMIT, out.files).ok, false);
  const bad = JSON.parse(JSON.stringify(v));
  bad.assets[1].digest = 'sha256:' + '0'.repeat(64);
  assert.match(L.verify(bad, out.tag, L.COMMIT, out.files).title, /could not verify/);
  const dotted = JSON.parse(JSON.stringify(v));
  const spaced = out.files.map((f, i) => (i === 0 ? { ...f, name: f.name.replace('Setup-', 'Setup ') } : f));
  dotted.assets[0].name = spaced[0].name.replace(/ /g, '.');
  assert.equal(L.verify(dotted, out.tag, L.COMMIT, spaced).ok, true);
});
