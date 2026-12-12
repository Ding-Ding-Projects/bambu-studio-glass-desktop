// Tests for slicing over SSH: a Docker host (docker-ssh) and a Windows machine
// (windows-vm). Stand-ins take the place of ssh, scp, docker and the engine
// (tests/fake-ssh.cjs), and the "host" is a folder.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ssh = require('../destinations/ssh.cjs');
const { partOf } = require('../destinations/job.cjs');

const FAKE = path.join(__dirname, 'fake-ssh.cjs');

function setup(kind, trouble = '') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-ssh-test-'));
  const home = path.join(dir, 'home');
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(path.join(home, 'resources'), { recursive: true });
  fs.mkdirSync(bin);
  for (const role of ['ssh', 'scp', 'docker']) {
    const f = path.join(bin, role);
    fs.writeFileSync(f, `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" ${role} "$@"\n`);
    fs.chmodSync(f, 0o755);
  }
  process.env.FAKE_HOME = home;
  process.env.FAKE_LOG_DIR = dir;
  process.env.FAKE_KIND = kind === 'windows-vm' ? 'windows' : 'linux';
  process.env.FAKE_TROUBLE = trouble;
  const dest = { id: 'h1', kind, label: kind === 'windows-vm' ? 'Windows 11 VM' : 'Workshop Docker host', settings: { host: 'slicer.example', user: 'maker', port: 2222 } };
  const model = (text) => { const f = path.join(dir, 'Bracket ü.stl'); fs.writeFileSync(f, text); return f; };
  const calls = () => (fs.existsSync(path.join(dir, 'calls.log')) ? fs.readFileSync(path.join(dir, 'calls.log'), 'utf8') : '');
  const jobs = () => (fs.existsSync(path.join(home, '.bsg-jobs')) ? fs.readdirSync(path.join(home, '.bsg-jobs')) : []);
  return { dir, home, dest, model, calls, jobs, tools: { ssh: path.join(bin, 'ssh'), scp: path.join(bin, 'scp') } };
}

const settings = { vendor: 'BBL', printer: 'Bambu Lab A1 0.4 nozzle', inks: ['Bambu PLA Basic @BBL A1'], overrides: { wall_loops: '3' } };

test('SSH settings are checked so no part of a remote command needs quoting', () => {
  const good = ssh.settings({ kind: 'docker-ssh', settings: { host: 'slicer.example', user: 'maker' } });
  assert.equal(good.ok, true);
  assert.equal(good.conf.port, 22);
  assert.equal(good.conf.image, ssh.DEFAULT_IMAGE);
  assert.equal(ssh.settings({ kind: 'docker-ssh', settings: { host: 'a;rm -rf ~', user: 'maker' } }).ok, false);
  assert.equal(ssh.settings({ kind: 'docker-ssh', settings: { host: 'h', user: '-oProxyCommand=x' } }).ok, false);
  assert.equal(ssh.settings({ kind: 'docker-ssh', settings: { host: 'h', user: 'u', image: 'img $(id)' } }).ok, false);
  assert.equal(ssh.settings({ kind: 'docker-ssh', settings: { host: 'h', user: 'u', port: 70000 } }).ok, false);
  assert.equal(ssh.settings({ kind: 'docker-ssh', settings: { host: '-oProxyCommand', user: 'u' } }).ok, false);
  assert.equal(ssh.settings({ kind: 'windows-vm', settings: { host: '[fe80::1]', user: 'u' } }).ok, true);
  assert.equal(ssh.settings({ kind: 'windows-vm', settings: { host: 'h', user: 'u', exe: 'C:\\Program Files\\bsg\\bsg-slicer.exe' } }).ok, false);
  assert.equal(ssh.settings({ kind: 'windows-vm', settings: { host: 'h', user: 'u', exe: 'C:\\bsg\\run.bat' } }).ok, false);
  assert.equal(ssh.settings({ kind: 'windows-vm', settings: { host: 'h', user: 'u', resources: 'C:\\bsg\\..\\x' } }).ok, false);
  assert.equal(ssh.settings({ kind: 'aws', settings: {} }).ok, false);
});

test('a checksum is read from sha256sum and from both kinds of certutil output', () => {
  const hex = 'ab'.repeat(32);
  assert.equal(ssh.hashFrom(`${hex}  .bsg-jobs/x/out.gcode\n`), hex);
  assert.equal(ssh.hashFrom(`SHA256 hash of out.gcode:\r\n${hex}\r\nCertUtil: done.\r\n`), hex);
  assert.equal(ssh.hashFrom(`SHA256 hash of out.gcode:\r\n${hex.match(/../g).join(' ')}\r\nCertUtil: done.\r\n`), hex);
  assert.equal(ssh.hashFrom('CertUtil: -hashfile command FAILED'), null);
});

for (const kind of ['docker-ssh', 'windows-vm']) {
  test(`${kind}: send, slice, download, check and tidy up`, async () => {
    const t = setup(kind);
    const out = path.join(t.dir, 'out', 'Bracket.gcode');
    fs.mkdirSync(path.dirname(out));
    const phases = new Set();
    const steps = [];
    const res = await ssh.slice(t.dest, t.model('a bracket'), out, settings, (p) => { phases.add(p.phase); steps.push(p.percent); }, { tools: t.tools });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.deepEqual([...phases], ['send', 'slice', 'download']);
    assert.ok(steps.every((p, i) => i === 0 || p >= steps[i - 1]), 'progress never goes back');
    assert.ok(steps.includes(44), 'the engine\'s own progress shows inside the slicing step');
    assert.equal(fs.readFileSync(out, 'utf8'), '; sliced for Bambu Lab A1 0.4 nozzle\nA BRACKET\n');
    assert.equal(res.sha256, crypto.createHash('sha256').update(fs.readFileSync(out)).digest('hex'));
    assert.equal(res.destination.kind, kind);
    assert.equal(res.estimated_time, '20m 31s');
    assert.equal(res.cleaned, true);
    assert.equal(fs.existsSync(partOf(out)), false);
    assert.deepEqual(t.jobs(), [], 'the job folder on the host is removed');
    const log = t.calls();
    assert.match(log, /BatchMode=yes|ssh /);
    if (kind === 'docker-ssh') {
      assert.match(log, /docker run --rm --name bsg-[0-9a-f]{16} --network none --user \S+ -e HOME=\/job -v \S+:\/job --entrypoint \/opt\/bsg\/bin\/bsg-slicer bsg-slice-service:latest --args-file \/job\/job\.args/);
    } else {
      assert.match(log, /C:\\bsg\\bsg-slicer\.exe --args-file \.bsg-jobs\\[0-9a-f]{16}\\job\.args/);
      assert.match(log, /cmd \/c rmdir \/s \/q \.bsg-jobs\\/);
    }
  });

  test(`${kind}: a model the engine cannot slice fails at the slicing step and is tidied up`, async () => {
    const t = setup(kind);
    const out = path.join(t.dir, 'x.gcode');
    fs.writeFileSync(out, 'an older slice');
    const res = await ssh.slice(t.dest, t.model('FAIL'), out, settings, null, { tools: t.tools });
    assert.equal(res.ok, false);
    assert.equal(res.code, 'bad-model');
    assert.equal(res.step, 'slice');
    assert.equal(res.stepLabel, 'Slicing');
    assert.equal(res.destination.label, t.dest.label);
    assert.equal(res.canFallBack, true);
    assert.equal(res.cleaned, true);
    assert.deepEqual(t.jobs(), []);
    assert.equal(fs.readFileSync(out, 'utf8'), 'an older slice', 'a failed slice leaves the older file alone');
  });

  test(`${kind}: an engine that crashes or answers nonsense is a plain failure`, async () => {
    const t = setup(kind);
    const out = path.join(t.dir, 'x.gcode');
    let res = await ssh.slice(t.dest, t.model('CRASH'), out, settings, null, { tools: t.tools });
    assert.equal(res.code, 'engine-failed');
    assert.match(res.error, /Segmentation fault/);
    res = await ssh.slice(t.dest, t.model('ODD'), out, settings, null, { tools: t.tools });
    assert.equal(res.code, 'bad-result');
    assert.equal(fs.existsSync(out), false);
    assert.deepEqual(t.jobs(), []);
  });
}

test('a slice that takes too long is stopped, the container removed and the folder tidied', async () => {
  const t = setup('docker-ssh');
  const out = path.join(t.dir, 'x.gcode');
  const res = await ssh.slice(t.dest, t.model('HANG'), out, settings, null, { tools: t.tools, waitMs: 700 });
  assert.equal(res.code, 'timeout');
  assert.equal(res.step, 'slice');
  assert.match(t.calls(), /docker rm -f bsg-[0-9a-f]{16}/);
  assert.equal(res.cleaned, true);
  assert.deepEqual(t.jobs(), []);
});

test('a download that arrives short is thrown away, never shown as sliced', async () => {
  const t = setup('docker-ssh', 'short-download');
  const out = path.join(t.dir, 'x.gcode');
  const res = await ssh.slice(t.dest, t.model('fine'), out, settings, null, { tools: t.tools });
  assert.equal(res.code, 'checksum');
  assert.equal(res.step, 'download');
  assert.equal(fs.existsSync(out), false);
  assert.equal(fs.existsSync(partOf(out)), false);
  assert.deepEqual(t.jobs(), []);
});

test('SSH troubles are named in words the person can act on', async () => {
  for (const [trouble, code] of [['denied', 'unauthorized'], ['hostkey', 'host-key'], ['down', 'unreachable']]) {
    const t = setup('docker-ssh', trouble);
    const res = await ssh.slice(t.dest, t.model('fine'), path.join(t.dir, 'x.gcode'), settings, null, { tools: t.tools });
    assert.equal(res.code, code);
    assert.equal(res.step, 'send');
    assert.equal(res.canRetry, true);
    assert.equal(res.canFallBack, true);
    const c = await ssh.check(t.dest, { tools: t.tools });
    assert.equal(c.code, code);
  }
  const t = setup('docker-ssh', 'nodocker-access');
  const res = await ssh.slice(t.dest, t.model('fine'), path.join(t.dir, 'x.gcode'), settings, null, { tools: t.tools });
  assert.equal(res.code, 'no-docker-access');
  const missing = await ssh.slice(t.dest, t.model('fine'), path.join(t.dir, 'x.gcode'), settings, null, { tools: { ssh: path.join(t.dir, 'no-ssh-here'), scp: 'x' } });
  assert.equal(missing.code, 'no-ssh');
});

test('check() runs the engine on the host and reports its version', async () => {
  for (const kind of ['docker-ssh', 'windows-vm']) {
    const t = setup(kind);
    const c = await ssh.check(t.dest, { tools: t.tools });
    assert.equal(c.ok, true, JSON.stringify(c));
    assert.equal(c.engine.version, '02.09.02.65');
  }
  const t = setup('windows-vm');
  t.dest.settings.exe = 'C:\\other\\bsg-slicer.exe';
  const c = await ssh.check(t.dest, { tools: t.tools });
  assert.equal(c.code, 'no-engine');
  assert.match(c.error, /C:\\other\\bsg-slicer\.exe/);
});

test('a stop from the window ends the slice and tidies up', async () => {
  const t = setup('docker-ssh');
  const ctrl = new AbortController();
  const p = ssh.slice(t.dest, t.model('HANG'), path.join(t.dir, 'x.gcode'), settings, (pr) => { if (pr.phase === 'slice') setTimeout(() => ctrl.abort(), 300); }, { tools: t.tools, signal: ctrl.signal });
  const res = await p;
  assert.equal(res.code, 'cancelled');
  assert.deepEqual(t.jobs(), []);
});
