// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { execFile, execFileSync, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { promisify } = require('node:util');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { createServer } = require('../server.cjs');
const exec = promisify(execFile);
const repo = path.resolve(__dirname, '../..');
const health = path.resolve(__dirname, '../health.cjs');
const openssl = process.env.OPENSSL_PATH || 'openssl';
const hasOpenSsl = spawnSync(openssl, ['version'], { stdio: 'ignore' }).status === 0;
const hasCompose = spawnSync('docker', ['compose', 'version'], { stdio: 'ignore' }).status === 0;

test('the default launcher can request a matching image even for a documentation release', async () => {
  const read = name => fs.readFile(path.join(repo, name), 'utf8');
  const [launcher, workflow] = await Promise.all([read('host.ps1'), read('.github/workflows/hosted.yml')]);
  assert.match(launcher, /git -C \$PSScriptRoot rev-parse HEAD/);
  assert.match(launcher, /bambu-studio-glass-desktop:sha-\$revision/);
  const trigger = workflow.slice(workflow.indexOf('on:'), workflow.indexOf('permissions:')).replace(/^[ \t]*#.*$/gm, '');
  assert.match(trigger, /push:\s+branches: \[main\]/);
  assert.doesNotMatch(trigger, /paths(?:-ignore)?:/);
  assert.match(workflow, /ref="\$IMAGE:sha-\$GITHUB_SHA"/);
});

test('Compose configuration keeps named volumes and LAN port bindings scoped to each project', {
  skip: !hasCompose && 'Docker Compose is unavailable',
}, () => {
  const image = 'ghcr.io/ding-ding-projects/bambu-studio-glass-desktop:sha-' + 'a'.repeat(40);
  const env = { ...process.env, GLASS_IMAGE: image, GLASS_PORT: '19080', GLASS_BIND: '192.168.42.7', GLASS_SETUP_CLIENT: '192.168.42.10' };
  const plan = (name) => JSON.parse(execFileSync('docker', ['compose', '-p', name, '-f', 'compose.yaml', 'config', '--format', 'json'], {
    cwd: repo, env, encoding: 'utf8',
  }));
  const first = plan('glass-first');
  const second = plan('glass-second');
  const service = first.services.glass;
  assert.equal(service.image, image);
  assert.equal(service.container_name, undefined);
  assert.equal(service.read_only, true);
  assert.equal(service.environment.BSG_SETUP_CLIENT, '192.168.42.10');
  assert.equal(service.ports[0].host_ip, '192.168.42.7');
  assert.equal(Number(service.ports[0].published), 19080);
  assert.equal(service.ports[0].target, 8080);
  assert.equal(service.volumes[0].target, '/data');
  assert.notEqual(first.volumes.glass_data.name, second.volumes.glass_data.name);
});

test('container health probe sends its request only after verifying the current TLS certificate', {
  skip: !hasOpenSsl && 'OpenSSL is unavailable',
}, async (t) => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'glass-container-health-'));
  t.after(() => fs.rm(temporary, { force: true, recursive: true }));
  async function generate(name) {
    const cert = path.join(temporary, name + '.pem');
    const key = path.join(temporary, name + '.key');
    await exec(openssl, [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
      '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', key, '-out', cert,
    ]);
    return { cert, key };
  }
  const [right, wrong] = await Promise.all([generate('right'), generate('wrong')]);
  const server = await createServer({ dataDir: path.join(temporary, 'data'), tls: { key: await fs.readFile(right.key), cert: await fs.readFile(right.cert) } });
  let incoming = 0;
  server.on('request', () => { incoming += 1; });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  const options = (cert) => ({
    env: { ...process.env, BSG_INTERNAL_PROXY: '0', BSG_TLS_CERT: cert, BSG_PORT: String(server.address().port) },
  });
  const fp = (await exec(process.execPath, [health, '--fingerprint'], options(right.cert))).stdout.trim();
  assert.match(fp, /^[a-f0-9]{64}$/);
  await assert.rejects(exec(process.execPath, [health], options(wrong.cert)));
  assert.equal(incoming, 0);
  await exec(process.execPath, [health], options(right.cert));
  assert.equal(incoming, 1);
});
