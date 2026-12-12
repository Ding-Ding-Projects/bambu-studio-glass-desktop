// Tests for slicing on a Windows server on Amazon Web Services: S3 for the
// files and Systems Manager Run Command for the engine. A stand-in takes the
// place of the AWS CLI (tests/fake-aws.cjs).
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { requireWithCliFixtures } = require('./cli-fixtures.cjs');

const amazon = requireWithCliFixtures(require.resolve('../destinations/aws.cjs'), { aws: [path.join(__dirname, 'fake-aws.cjs')] });
const { partOf } = require('../destinations/job.cjs');

const SETTINGS = { profile: 'workshop', region: 'us-east-1', bucket: 'maker-slices', instance: 'i-0123456789abcdef0' };

function setup(trouble = '') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-aws-test-'));
  fs.mkdirSync(path.join(dir, 'resources'));
  fs.mkdirSync(path.join(dir, 's3', 'maker-slices'), { recursive: true });
  process.env.FAKE_AWS_DIR = dir;
  process.env.FAKE_AWS_TROUBLE = trouble;
  const dest = { id: 'a1', kind: 'aws', label: 'AWS Windows server', settings: { ...SETTINGS } };
  const model = (text) => { const f = path.join(dir, 'Bracket.stl'); fs.writeFileSync(f, text); return f; };
  // S3 has objects, not folders: what is left is every file under the bucket.
  const left = () => fs.readdirSync(path.join(dir, 's3', 'maker-slices'), { recursive: true })
    .filter((f) => fs.statSync(path.join(dir, 's3', 'maker-slices', f)).isFile());
  const calls = () => fs.readFileSync(path.join(dir, 'calls.log'), 'utf8');
  return { dir, dest, model, left, calls, tools: {} };
}
const run = (t, text, opts = {}) => amazon.slice(t.dest, t.model(text), path.join(t.dir, 'x.gcode'), { printer: 'Bambu Lab A1 0.4 nozzle' }, opts.onProgress, { tools: t.tools, pollMs: 5, ...opts });

test('AWS settings are checked before anything runs', () => {
  assert.equal(amazon.settings({ settings: SETTINGS }).ok, true);
  assert.equal(amazon.settings({ settings: SETTINGS }).conf.exe, 'C:\\bsg\\bsg-slicer.exe');
  for (const bad of [{ region: 'mars' }, { bucket: 'Bad_Bucket' }, { instance: 'i-xyz' }, { profile: 'a b' }, { exe: "C:\\bsg\\x'; rm.exe" }, { resources: 'C:\\a b' }]) {
    assert.equal(amazon.settings({ settings: { ...SETTINGS, ...bad } }).ok, false, JSON.stringify(bad));
  }
});

test('the instance script only holds checked values, waits with a limit and tidies its folder', () => {
  const lines = amazon.script(amazon.settings({ settings: SETTINGS }).conf, 'ab12cd34ef56ab78', 's3://maker-slices/bsg-jobs/ab12cd34ef56ab78/', 1200);
  const text = lines.join('\n');
  assert.match(text, /WaitForExit\(1200000\)/);
  assert.match(text, /Remove-Item -Recurse -Force \$d/);
  assert.match(text, /Get-FileHash -Algorithm SHA256 out\.gcode/);
  assert.doesNotMatch(text, /Write-Output|Write-Host/, 'nothing about the job is printed to the command output');
});

test('a slice goes to S3, runs on the server, comes back checked, and S3 is emptied', async () => {
  const t = setup();
  const phases = new Set();
  const res = await run(t, 'a bracket', { onProgress: (p) => phases.add(p.phase) });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.deepEqual([...phases], ['send', 'slice', 'download']);
  const out = path.join(t.dir, 'x.gcode');
  assert.equal(fs.readFileSync(out, 'utf8'), '; sliced for Bambu Lab A1 0.4 nozzle\nA BRACKET\n');
  assert.equal(res.sha256, crypto.createHash('sha256').update(fs.readFileSync(out)).digest('hex'));
  assert.equal(res.cleaned, true);
  assert.deepEqual(t.left(), [], 'the job objects are deleted');
  assert.match(t.calls(), /--profile workshop --region us-east-1/);
  assert.match(t.calls(), /ssm send-command --instance-ids i-0123456789abcdef0 --document-name AWS-RunPowerShellScript/);
});

test('AWS failures name the place and the step, and nothing is left in S3', async () => {
  let t = setup('expired');
  let res = await run(t, 'fine');
  assert.equal(res.code, 'not-signed-in');
  assert.equal(res.needsSignIn, true);
  assert.match(res.error, /profile workshop/);
  t = setup('offline');
  res = await run(t, 'fine');
  assert.equal(res.code, 'instance-not-ready');
  assert.equal(res.step, 'slice');
  assert.deepEqual(t.left(), []);
  t = setup('no-engine');
  res = await run(t, 'fine');
  assert.equal(res.code, 'run-failed');
  assert.match(res.error, /C:\\bsg\\bsg-slicer\.exe/);
  t = setup();
  res = await run(t, 'FAIL');
  assert.equal(res.code, 'bad-model');
  assert.equal(res.canRetry, false);
  res = await run(t, 'ODD');
  assert.equal(res.code, 'bad-result');
  assert.deepEqual(t.left(), []);
  t = setup('short-download');
  res = await run(t, 'fine');
  assert.equal(res.code, 'checksum');
  assert.equal(fs.existsSync(path.join(t.dir, 'x.gcode')), false);
  assert.equal(fs.existsSync(partOf(path.join(t.dir, 'x.gcode'))), false);
  t = setup();
  t.dest.settings.bucket = 'not-there';
  res = await run(t, 'fine');
  assert.equal(res.code, 'no-bucket');
});

test('a command that runs too long is cancelled', async (context) => {
  const t = setup('hang');
  const now = Date.now.bind(Date);
  context.mock.method(Date, 'now', () => now() + (/ssm get-command-invocation/.test(t.calls()) ? 120000 : 0));
  const res = await run(t, 'fine', { waitMs: 2500 });
  assert.equal(res.code, 'timeout');
  assert.match(t.calls(), /ssm cancel-command/);
  assert.deepEqual(t.left(), []);
});

test('check() looks at the sign-in, the bucket and the instance', async () => {
  let t = setup();
  assert.equal((await amazon.check(t.dest, { tools: t.tools })).ok, true);
  t = setup('offline');
  assert.equal((await amazon.check(t.dest, { tools: t.tools })).code, 'instance-not-ready');
  t = setup('expired');
  assert.equal((await amazon.check(t.dest, { tools: t.tools })).code, 'not-signed-in');
  assert.equal((await amazon.check(t.dest, { tools: { aws: path.join(t.dir, 'none') } })).code, 'no-aws');
});
