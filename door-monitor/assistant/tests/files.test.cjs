'use strict';
// Guards the files that put the door monitor into Docker: the image recipe, the compose file
// and the Windows host script keep every option, and their names line up with the assistant.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../core.cjs');

const dm = path.join(__dirname, '..', '..');
const repo = path.join(dm, '..');
const read = (...p) => fs.readFileSync(path.join(dm, ...p), 'utf8');
const dockerfile = read('Dockerfile');
const ignore = read('Dockerfile.dockerignore');
const compose = read('compose.yaml');
const bat = read('host.bat');
const ps1 = read('scripts', 'host.ps1');
const pkg = JSON.parse(read('assistant', 'package.json'));

test('the image runs the server as a plain user, keeps its data in /data and reports its health', () => {
  assert.match(dockerfile, /^ARG BASE_IMAGE=node:22-alpine$/m);
  assert.match(dockerfile, /^FROM \$\{BASE_IMAGE\}$/m);
  assert.match(dockerfile, /npm ci --omit=dev/);
  assert.match(dockerfile, /^USER node$/m);
  assert.match(dockerfile, /^VOLUME \/data$/m);
  assert.match(dockerfile, /^EXPOSE 8790$/m);
  assert.match(dockerfile, /^HEALTHCHECK [\s\S]*\/healthz/m);
  assert.match(dockerfile, /^CMD \["node", ?"src\/server\.mjs"\]$/m);
  assert.match(dockerfile, /\bgit\b/, 'the print queue needs git inside the image');
  assert.doesNotMatch(dockerfile, /ACCESS_CODE|PASSWORD|SECRET/i, 'no secret is baked into the image');
});

test('the image carries the interface kit from the desktop app, and every copied path exists', () => {
  for (const m of dockerfile.matchAll(/^COPY (?:--\S+ )*(.+) \S+$/gm)) {
    for (const src of m[1].trim().split(/\s+/)) assert.ok(fs.existsSync(path.join(repo, src)), `the Dockerfile copies ${src}, which does not exist`);
  }
  for (const f of ['app/ui/kit.css', 'app/ui/kit.js', 'app/ui/lib/match.js', 'app/ui/fonts']) assert.ok(dockerfile.includes(f), `${f} is not copied into the image`);
  for (const f of ['door-monitor/server/src', 'door-monitor/server/public', 'app/ui/kit.css', 'app/ui/kit.js', 'app/ui/lib/match.js', 'app/ui/fonts']) assert.match(ignore, new RegExp(`^!${f.replace(/[.]/g, '\\.')}$`, 'm'), `${f} is not let through to the build`);
  assert.match(ignore, /^\*$/m, 'everything else stays out of the build');
});

test('the compose file and the assistant agree on every name', () => {
  assert.match(compose, new RegExp(`container_name: ${core.CONTAINER}$`, 'm'));
  assert.match(compose, new RegExp(`name: ${core.VOLUME}$`, 'm'));
  assert.match(compose, /image: \$\{DOOR_MONITOR_IMAGE:-bsg-door-monitor\}:\$\{DOOR_MONITOR_TAG:-local\}/);
  assert.match(compose, new RegExp(`"\\$\\{DOOR_MONITOR_PORT:-${core.DEFAULT_PORT}\\}:8790"`));
  assert.match(compose, /restart: unless-stopped/);
  assert.match(compose, /context: \.\.$/m);
  assert.match(compose, /dockerfile: door-monitor\/Dockerfile$/m);
  assert.match(compose, /data:\/data/);
  const env = core.envFor(core.normalize({ port: 8790 }), {});
  for (const name of Object.keys(env)) assert.ok(compose.includes(`\${${name}:-`), `the compose file does not read ${name}`);
  assert.equal(`${core.LOCAL_IMAGE}:local`, 'bsg-door-monitor:local');
});

test('the host script keeps every option it had, and gains the image choice', () => {
  for (const option of ['--detached', '--logs', '--stop', '--set-password', '--remote', '--port', '--tag', '--skip-pull', '--image']) {
    assert.ok(ps1.includes(`'${option}'`), `host.ps1 lost ${option}`);
    assert.ok(bat.includes(option), `host.bat no longer documents ${option}`);
  }
  assert.match(bat, /scripts\\host\.ps1" %\*/);
  assert.ok(ps1.includes(core.CONTAINER), 'the script and the assistant use the same container');
  assert.match(ps1, /provision-cli\.mjs/, 'the password goes to the container on standard input');
  assert.match(ps1, /SecureString|AsSecureString/, 'the password is typed without being shown');
  assert.match(ps1, /ssh:\/\//, 'a remote host is reached over SSH');
  assert.match(ps1, /healthz|Health\.Status/, 'the script waits for the health check');
  assert.doesNotMatch(ps1, /Write-Host[^\n]*\$(?:Password|plain)\b/i, 'the password is never printed');
  assert.ok(bat.includes('\r\n') && !/[^\r]\n/.test(bat), 'a batch file needs Windows line endings');
});

test('the packaged assistant carries the source it builds from and the kit it shows', () => {
  const extra = pkg.build.extraResources;
  const kit = extra.find((e) => e.to === 'kit');
  const source = extra.find((e) => e.to === 'source');
  assert.ok(kit && source);
  assert.equal(path.resolve(dm, 'assistant', kit.from), path.join(repo, 'app', 'ui'));
  assert.equal(path.resolve(dm, 'assistant', source.from), path.resolve(repo));
  for (const f of ['kit.css', 'kit.js', 'lib/match.js', 'fonts/**']) assert.ok(kit.filter.includes(f), `the packaged kit lacks ${f}`);
  for (const f of ['door-monitor/Dockerfile', 'door-monitor/Dockerfile.dockerignore', 'door-monitor/compose.yaml', 'door-monitor/server/package.json', 'door-monitor/server/package-lock.json', 'door-monitor/server/src/**', 'door-monitor/server/public/**', 'app/ui/kit.css', 'app/ui/kit.js', 'app/ui/lib/match.js', 'app/ui/fonts/**', 'LICENSE', 'NOTICE.md']) {
    assert.ok(source.filter.includes(f), `the packaged source lacks ${f}`);
  }
  assert.equal(pkg.license, 'AGPL-3.0-only');
  assert.equal(pkg.devDependencies.electron, require(path.join(repo, 'app', 'package.json')).devDependencies.electron, 'the same desktop runtime as the app');
});
