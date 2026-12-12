'use strict';
// Guards the deployment assistant's logic: what it accepts, the docker commands it builds,
// and that secrets never reach a log.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const core = require('../core.cjs');

const local = core.normalize({ port: 8790 });

test('the defaults build the image and run it on this computer', () => {
  assert.deepEqual(local, { target: 'local', ssh: '', port: 8790, source: 'build', image: 'bsg-door-monitor', tag: 'local' });
  assert.equal(core.imageName(local), 'bsg-door-monitor:local');
  assert.equal(core.targetName(local), 'this computer');
});

test('an SSH target must be user@host and nothing else', () => {
  const o = core.normalize({ target: 'ssh', ssh: ' docker@nas.local ', port: 8790 });
  assert.equal(o.ssh, 'docker@nas.local');
  assert.equal(core.targetName(o), 'docker@nas.local');
  for (const bad of ['', 'nas.local', 'me@host;rm -rf /', 'me@host -oProxyCommand=x', '-o@host', 'me@ho st', 'a@b@c']) {
    assert.throws(() => core.normalize({ target: 'ssh', ssh: bad, port: 8790 }), (e) => e instanceof core.InputError && e.code === 'ssh', bad);
  }
});

test('ports, image names and tags are checked before anything runs', () => {
  for (const port of [0, 80, 1023, 65536, 8790.5, 'x', undefined]) assert.throws(() => core.normalize({ port }), (e) => e.code === 'port', String(port));
  assert.equal(core.normalize({ port: '9000' }).port, 9000);
  assert.throws(() => core.normalize({ port: 8790, source: 'pull', image: '' }), (e) => e.code === 'image');
  for (const image of ['Has Space', '-flag', 'a//b', 'x;y', '$(id)', 'UPPER/name']) assert.throws(() => core.normalize({ port: 8790, source: 'pull', image }), (e) => e.code === 'image', image);
  for (const tag of ['-x', 'a b', 'a;b', 'x'.repeat(129)]) assert.throws(() => core.normalize({ port: 8790, source: 'pull', image: 'ghcr.io/o/door-monitor', tag }), (e) => e.code === 'tag', tag);
  assert.deepEqual(core.normalize({ port: 8790, source: 'pull', image: 'ghcr.io/o/door-monitor' }), { target: 'local', ssh: '', port: 8790, source: 'pull', image: 'ghcr.io/o/door-monitor', tag: 'latest' });
  assert.equal(core.imageName(core.normalize({ port: 8790, source: 'present' })), 'bsg-door-monitor:local', 'an empty image means the one an earlier build left');
  assert.equal(core.normalize({ port: 8790, source: 'nonsense' }).source, 'build');
});

test('building ignores a typed image, so a build never overwrites a published name', () => {
  const o = core.normalize({ port: 8790, source: 'build', image: 'ghcr.io/o/door-monitor', tag: '9' });
  assert.equal(core.imageName(o), 'bsg-door-monitor:local');
});

test('the environment names the engine and what the compose file reads', () => {
  const env = core.envFor(core.normalize({ target: 'ssh', ssh: 'me@host', port: 9001, source: 'pull', image: 'ghcr.io/o/dm', tag: '1.0.0' }), { PATH: '/bin', DOCKER_HOST: 'tcp://old' });
  assert.deepEqual(env, { PATH: '/bin', DOCKER_HOST: 'ssh://me@host', DOOR_MONITOR_PORT: '9001', DOOR_MONITOR_IMAGE: 'ghcr.io/o/dm', DOOR_MONITOR_TAG: '1.0.0' });
  assert.equal('DOCKER_HOST' in core.envFor(local, { DOCKER_HOST: 'tcp://old' }), false, 'this computer means the local engine');
});

test('the steps are the same seven the design shows, with the printer step only when asked', () => {
  assert.deepEqual(core.stepsFor(local).map((s) => s.id), ['docker', 'port', 'image', 'start', 'health', 'reach']);
  assert.deepEqual(core.stepsFor(local, { handOver: true }).map((s) => s.id), ['docker', 'port', 'image', 'start', 'health', 'printer', 'reach']);
  assert.match(core.stepsFor(core.normalize({ port: 8790, source: 'pull', image: 'ghcr.io/o/dm' }))[2].label, /^Pull ghcr\.io\/o\/dm:latest$/);
  assert.match(core.stepsFor(core.normalize({ port: 9000 }))[1].label, /9000/);
});

test('every docker command is a fixed list of arguments', () => {
  const file = '/src/door-monitor/compose.yaml';
  assert.deepEqual(core.commands.build(file), ['compose', '-f', file, 'build']);
  assert.deepEqual(core.commands.pull(file), ['compose', '-f', file, 'pull']);
  assert.deepEqual(core.commands.up(file), ['compose', '-f', file, 'up', '-d', '--no-build']);
  assert.deepEqual(core.commands.stop(file), ['compose', '-f', file, 'stop']);
  assert.deepEqual(core.commands.down(file), ['compose', '-f', file, 'down'], 'removing keeps the data volume unless asked');
  assert.deepEqual(core.commands.down(file, { removeData: true }), ['compose', '-f', file, 'down', '--volumes']);
  assert.deepEqual(core.commands.logs(file, { follow: true }), ['compose', '-f', file, 'logs', '--no-color', '--tail', '200', '--follow']);
  assert.deepEqual(core.commands.provision(), ['exec', '-i', 'bsg-door-monitor', 'node', 'src/provision-cli.mjs']);
  assert.deepEqual(core.commands.imagePresent(local).slice(-1), ['bsg-door-monitor:local']);
  for (const c of [core.commands.state(), core.commands.health(), core.commands.ports()]) assert.equal(c[c.length - 1], 'bsg-door-monitor');
});

test('the request to the container holds only checked fields', () => {
  assert.equal(core.provisionRequest({}), '{}', 'an empty request only asks for a fresh sign-in link');
  assert.deepEqual(JSON.parse(core.provisionRequest({ password: 'long enough', replacePassword: true })), { password: 'long enough', replacePassword: true });
  assert.deepEqual(JSON.parse(core.provisionRequest({ printer: { host: ' 192.168.1.50 ', serial: '01P00A000000000', accessCode: ' 12345678 ' } })), { printer: { host: '192.168.1.50', serial: '01P00A000000000', accessCode: '12345678' } });
  assert.throws(() => core.provisionRequest({ password: 'short' }), (e) => e.code === 'password');
  assert.throws(() => core.provisionRequest({ printer: { host: 'bad host', serial: '01P00A000000000', accessCode: '12345678' } }), (e) => e.code === 'host');
  assert.throws(() => core.provisionRequest({ printer: { host: '192.168.1.50', serial: 'x', accessCode: '12345678' } }), (e) => e.code === 'serial');
  assert.throws(() => core.provisionRequest({ printer: { host: '192.168.1.50', serial: '01P00A000000000', accessCode: 'no' } }), (e) => e.code === 'access-code');
});

test('the container reply is read as one line of JSON, and a sign-in link must look like one', () => {
  assert.deepEqual(core.provisionReply('noise\n{"ok":true,"login":"/login/' + 'ab'.repeat(16) + '"}\n'), { ok: true, login: '/login/' + 'ab'.repeat(16) });
  assert.equal(core.provisionReply('not json'), null);
  assert.equal(core.provisionReply(''), null);
  assert.equal(core.loginPath({ login: '/login/' + 'ab'.repeat(16) }), '/login/' + 'ab'.repeat(16));
  for (const login of [null, '', '/login/short', 'https://evil.example/login/' + 'ab'.repeat(16), '/login/' + 'ab'.repeat(16) + '?next=//evil', '/settings']) assert.equal(core.loginPath({ login }), null, String(login));
  assert.equal(core.safeUrl('http://192.168.1.20:8790/'), true);
  assert.equal(core.safeUrl('http://192.168.1.20:8790/login/' + 'ab'.repeat(16)), true);
  for (const url of ['https://192.168.1.20:8790/', 'http://192.168.1.20:8790/x', 'file:///etc/passwd', 'http://a/@b/', 'javascript:alert(1)']) assert.equal(core.safeUrl(url), false, url);
});

test('secrets are taken out of every line before it is shown', () => {
  assert.equal(core.redact('connecting with 12345678 to 01P00A000000000', ['12345678', '01P00A000000000']), 'connecting with [hidden] to [hidden]');
  assert.equal(core.redact('nothing here', ['', undefined, 'abc']), 'nothing here', 'very short values are not treated as secrets');
});

test('the address is the host for SSH and the network address for this computer', () => {
  assert.equal(core.lanAddress({ target: 'ssh', ssh: 'me@nas.local:2222' }, {}), 'nas.local');
  const nics = { lo: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }], auto: [{ family: 'IPv4', internal: false, address: '169.254.3.4' }], eth0: [{ family: 'IPv6', internal: false, address: 'fe80::1' }, { family: 'IPv4', internal: false, address: '192.168.1.20' }] };
  assert.equal(core.lanAddress(local, nics), '192.168.1.20');
  assert.equal(core.lanAddress(local, {}), '127.0.0.1');
  assert.equal(core.urlFor('192.168.1.20', 8790), 'http://192.168.1.20:8790/');
});

test('the container state is read from one line', () => {
  assert.deepEqual(core.parseState('running|healthy|2026-12-12T01:02:03.4Z|bsg-door-monitor:local\n'), { status: 'running', health: 'healthy', startedAt: '2026-12-12T01:02:03.4Z', image: 'bsg-door-monitor:local' });
  assert.deepEqual(core.parseState('exited||0001-01-01T00:00:00Z|x'), { status: 'exited', health: null, startedAt: '0001-01-01T00:00:00Z', image: 'x' });
  assert.equal(core.parseState(''), null);
});

test('every way a deployment can fail says what happened, why, and what to do', () => {
  const ssh = core.normalize({ target: 'ssh', ssh: 'me@nas.local', port: 8790 });
  for (const step of ['docker-missing', 'compose-missing', 'engine-stopped', 'ssh-engine', 'port', 'source', 'build', 'pull', 'present', 'start', 'health', 'printer', 'reach', 'cancelled', 'something-new']) {
    for (const o of [local, ssh]) {
      const p = core.problem(step, o, 'one\ntwo\nthree\nfour');
      assert.ok(p.title.length > 3 && p.why.length > 10, step);
      assert.ok(p.fixes.length >= 1 && p.fixes.every((f) => f.length > 5), step);
      assert.equal(p.detail, 'two\nthree\nfour', 'only the last three lines of the output are kept');
      assert.doesNotMatch(p.title + p.why + p.fixes.join(''), /undefined|—|–/, step);
    }
  }
  assert.match(core.problem('ssh-engine', ssh).fixes[0], /ssh me@nas\.local docker info/);
  assert.match(core.problem('ssh-engine', ssh).why, /never asks for an SSH password/);
  assert.match(core.problem('port', local).title, /Port 8790 is already used on this computer/);
});

test('the window is served only its own files and the interface kit', () => {
  const dirs = { ui: '/a/ui', kit: '/b/kit' };
  assert.equal(core.pageFile('/', dirs), path.join('/a/ui', 'index.html'));
  assert.equal(core.pageFile('/app.js', dirs), path.join('/a/ui', 'app.js'));
  assert.equal(core.pageFile('/kit/kit.css', dirs), path.join('/b/kit', 'kit.css'));
  assert.equal(core.pageFile('/kit/lib/match.js', dirs), path.join('/b/kit', 'lib', 'match.js'));
  assert.equal(core.pageFile('/kit/fonts/inter-latin-wght-normal.woff2', dirs), path.join('/b/kit', 'fonts', 'inter-latin-wght-normal.woff2'));
  for (const bad of ['/../main.cjs', '/kit/../../etc/passwd', '/kit/app.js', '/kit/pages/home.js', '/%2e%2e/main.cjs', '/.env', '/sub/file.js', '/kit/fonts/../kit.js']) assert.equal(core.pageFile(bad, dirs), null, bad);
});

test('the source to build from is found only where every needed file is', () => {
  const repo = path.resolve(__dirname, '..', '..', '..');
  assert.equal(core.isSource(repo), true);
  assert.equal(core.findSource([null, os.tmpdir(), repo]), repo);
  assert.equal(core.findSource([null, os.tmpdir()]), null);
  assert.equal(core.composeFile(repo), path.join(repo, 'door-monitor', 'compose.yaml'));
  assert.ok(fs.existsSync(core.composeFile(repo)));
});
