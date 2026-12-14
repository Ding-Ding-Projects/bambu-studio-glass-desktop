// Web app builder: versions as Git commits, deploy with docker compose (a stand-in docker), health
// check, roll back, stop, and the page's wiring. SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');
const W = require('../ui/lib/webapp-core.js');
const { makeWebApps, registerWebAppIpc, cleanHost } = require('../webapp.cjs');

const FAKE = path.join(__dirname, 'fixtures', 'fake-docker.cjs');
const hasGit = (() => { try { execFileSync('git', ['--version']); return true; } catch { return false; } })();
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-wa-'));
const logOf = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
function health(code = 200) {
  return new Promise((resolve) => {
    const s = http.createServer((req, res) => { res.statusCode = req.url === '/healthz' ? code : 404; res.end('ok\n'); });
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
}
function setup(extra = {}) {
  const dir = tmp();
  const log = path.join(dir, 'docker.log');
  process.env.FAKE_DOCKER_LOG = log;
  const env = { BSG_DOCKER: FAKE, BSG_WEBAPP_HEALTH_TRIES: '2', BSG_WEBAPP_HEALTH_GAP: '20', ...extra };
  return { dir, log, wa: makeWebApps({ dir: path.join(dir, 'apps'), env }) };
}

test('docker is found through the stand-in, and a missing daemon is said plainly', async () => {
  const { wa } = setup();
  const s = await wa.state();
  assert.deepEqual(s.docker, { found: true, version: '27.4.1' });
  process.env.FAKE_DOCKER_MISSING = '1';
  try { const t = await wa.state(); assert.equal(t.docker.found, false); assert.match(t.docker.error, /Docker is not answering: Cannot connect to the Docker daemon/); }
  finally { delete process.env.FAKE_DOCKER_MISSING; }
  const none = makeWebApps({ dir: path.join(tmp(), 'a'), env: { BSG_DOCKER: path.join(tmp(), 'no-docker-here') } });
  assert.equal((await none.state()).docker.error, 'Docker is not installed on this computer.');
});

test('hosts and data folders are checked before anything runs', () => {
  assert.equal(cleanHost('you@farm-pi'), 'you@farm-pi');
  assert.equal(cleanHost('farm-pi.local:2222'), 'farm-pi.local:2222');
  for (const bad of ['', '-oProxyCommand=x', 'a b', 'x;rm', 'a..b', 'you@farm pi']) assert.throws(() => cleanHost(bad));
  assert.throws(() => W.dataPath('data; rm'), /data folder path/);
});

test('each Make version is a Git commit and tag, with the project files written', { skip: !hasGit }, async () => {
  const { wa } = setup();
  const page = W.sample();
  const steps = [];
  const a = await wa.save(page, { target: 'local' }, (s) => steps.push(s.id + ':' + s.state));
  assert.equal(a.version, 1);
  assert.deepEqual(steps, ['files:run', 'files:done', 'commit:run', 'commit:done']);
  const f = wa.folder(a.slug);
  for (const name of ['index.html', 'styles.css', 'app.js', 'Dockerfile', 'compose.yaml', 'nginx.conf', 'README.md', 'project.json', 'data/printers.json']) assert.ok(fs.existsSync(path.join(f, name)), name);
  assert.match(fs.readFileSync(path.join(f, 'README.md'), 'utf8'), /in the Bambu Studio Glass desktop app/);
  assert.doesNotMatch(fs.readFileSync(path.join(f, 'app.js'), 'utf8'), /^\/\//);
  const next = W.update(page, 'e1', { text: 'Printers this minute' });
  const b = await wa.save(next, { target: 'local' });
  assert.equal(b.version, 2);
  const st = await wa.state();
  const p = st.projects.find((x) => x.slug === a.slug);
  assert.deepEqual(p.versions.map((v) => v.n), [1, 2]);
  assert.equal(p.versions[1].note, 'Version 2');
  assert.match(execFileSync('git', ['log', '--format=%an %ae', '-1'], { cwd: f, encoding: 'utf8' }), /Web app builder web-app-builder@localhost/);
  assert.equal(wa.open(a.slug).page.items[0].text, 'Printers this minute');
  assert.throws(() => wa.open('../x'), /not a web app project/);
  await assert.rejects(wa.save({ v: 1, name: '', items: [] }), /needs a name/);
});

test('Deploy runs docker compose up and asks the site whether it answers', { skip: !hasGit }, async () => {
  const srv = await health();
  try {
    const { wa, log } = setup({ BSG_WEBAPP_PORT: String(srv.address().port) });
    const lines = [];
    const r = await wa.deploy(W.sample(), { target: 'local' }, (s) => { if (s.line) lines.push(s.line); });
    assert.equal(r.deployed, true);
    assert.equal(r.healthy, true);
    assert.equal(r.version, 1);
    assert.match(r.url, /^http:\/\/localhost:\d+$/);
    assert.ok(lines.some((l) => /Started/.test(l)));
    const up = logOf(log).find((c) => c.args.includes('up'));
    assert.deepEqual(up.args, ['compose', '-p', 'print-farm', 'up', '-d', '--build']);
    assert.equal(fs.realpathSync(up.cwd), fs.realpathSync(wa.folder('print-farm')));
    assert.equal((await wa.state()).projects[0].live, 1);
    assert.equal(wa.siteUrl('print-farm'), `http://localhost:${srv.address().port}/`);
    assert.throws(() => wa.siteUrl('other'), /not running/);
  } finally { srv.close(); }
});

test('a site that does not answer is a warning, and a failed build is an error', { skip: !hasGit }, async () => {
  const srv = await health(503);
  try {
    const { wa } = setup({ BSG_WEBAPP_PORT: String(srv.address().port) });
    const steps = [];
    const r = await wa.deploy(W.sample(), { target: 'local' }, (s) => steps.push(s));
    assert.equal(r.healthy, false);
    assert.ok(steps.some((s) => s.id === 'health' && s.state === 'warn'));
    process.env.FAKE_DOCKER_FAIL = '1';
    try { await assert.rejects(wa.deploy(W.sample(), { target: 'local' }), /docker compose stopped: failed to solve/); }
    finally { delete process.env.FAKE_DOCKER_FAIL; }
  } finally { srv.close(); }
});

test('a Docker host over SSH gets -H, and image places only save the version', { skip: !hasGit }, async () => {
  const { wa, log } = setup({ BSG_WEBAPP_HEALTH_TRIES: '1' });
  await wa.deploy(W.sample(), { target: 'ssh', host: 'you@127.0.0.1' });
  const up = logOf(log).find((c) => c.args.includes('up'));
  assert.deepEqual(up.args.slice(0, 3), ['-H', 'ssh://you@127.0.0.1', 'compose']);
  await assert.rejects(wa.deploy(W.sample(), { target: 'ssh', host: 'x;y' }), /Docker host/);
  fs.writeFileSync(log, '');
  const r = await wa.deploy(W.sample(), { target: 'awsimage' });
  assert.equal(r.deployed, false);
  assert.match(r.why, /Deployment assistant/);
  assert.equal(logOf(log).filter((c) => c.args.includes('up')).length, 0);
});

test('Roll back commits the version before as a new version and keeps the newer one', { skip: !hasGit }, async () => {
  const srv = await health();
  try {
    const { wa } = setup({ BSG_WEBAPP_PORT: String(srv.address().port) });
    const page = W.sample();
    await wa.deploy(page, { target: 'local' });
    const two = W.update(page, 'e1', { text: 'Second wording' });
    await wa.deploy(two, { target: 'local' });
    const f = wa.folder('print-farm');
    assert.match(fs.readFileSync(path.join(f, 'index.html'), 'utf8'), /Second wording/);
    const r = await wa.rollback('print-farm');
    assert.deepEqual([r.version, r.from, r.deployed], [3, 1, true]);
    assert.doesNotMatch(fs.readFileSync(path.join(f, 'index.html'), 'utf8'), /Second wording/);
    const st = (await wa.state()).projects[0];
    assert.deepEqual(st.versions.map((v) => v.n), [1, 2, 3]);
    assert.equal(st.versions[2].note, 'Roll back to version 1');
    assert.equal(st.live, 3);
    assert.equal(JSON.parse(fs.readFileSync(path.join(f, 'project.json'), 'utf8')).version, 1);
    await wa.stop('print-farm');
    assert.equal((await wa.state()).projects[0].live, 0);
    const lone = setup().wa;
    await lone.save(W.sample(), {});
    await assert.rejects(lone.rollback('print-farm'), /no version before/);
  } finally { srv.close(); }
});

test('drafts are kept between visits and reopened before the newest version', { skip: !hasGit }, async () => {
  const { wa } = setup();
  await wa.save(W.sample(), {});
  wa.draft(W.update(W.sample(), 'e2', { text: 'Still being written' }));
  assert.equal(wa.open('print-farm').page.items[1].text, 'Still being written');
  await wa.save(wa.open('print-farm').page, {});
  assert.equal(fs.existsSync(path.join(wa.dir, 'print-farm.draft.json')), false);
  assert.equal(wa.open('').fresh, true);
});

test('the IPC answers ok or an error, and only one deploy runs at a time', { skip: !hasGit }, async () => {
  const h = {};
  const sent = [];
  const env = { BSG_DOCKER: FAKE, BSG_WEBAPP_DIR: path.join(tmp(), 'apps'), BSG_WEBAPP_HEALTH_TRIES: '1', BSG_WEBAPP_HEALTH_GAP: '1' };
  registerWebAppIpc({ ipcMain: { handle: (ch, fn) => { h[ch] = fn; } }, shell: { openPath: async () => '' }, app: { getPath: () => tmp() }, getWin: () => ({ isDestroyed: () => false, webContents: { send: (ch, v) => sent.push([ch, v]) } }), env });
  for (const ch of ['wa:state', 'wa:open', 'wa:draft', 'wa:save', 'wa:deploy', 'wa:rollback', 'wa:stop', 'wa:open-site', 'wa:open-dir']) assert.equal(typeof h[ch], 'function', ch);
  const [a, b] = await Promise.all([h['wa:deploy']({}, W.sample(), { target: 'local' }), h['wa:deploy']({}, W.sample(), { target: 'local' })]);
  assert.equal(a.ok, true);
  assert.deepEqual(b, { ok: false, error: 'A deploy is already running.' });
  assert.ok(sent.some(([ch, v]) => ch === 'wa:step' && v.id === 'build'));
  assert.equal((await h['wa:open-dir']({}, 'print-farm')).ok, true);
  assert.equal((await h['wa:open-dir']({}, 'nothing-here')).ok, false);
  assert.equal((await h['wa:open']({}, 'no/such')).ok, false);
});

test('the page is wired in, and the app copies match the website', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8');
  assert.match(read('shell.js'), /'installer', 'llm', 'webapp'[,\]]/);
  assert.match(read('workspacetabs.js'), /webapp: '/);
  assert.match(read('index.html'), /id="ws-webapp"/);
  assert.match(read('index.html'), /lib\/webapp-core\.js[\s\S]*webapp\.js/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'preload.cjs'), 'utf8'), /webapp: \{/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8'), /registerWebAppIpc\(/);
  const strip = (s) => s.replace(/^(\/\/.*\n)+/, '').replace(/^\/\*[\s\S]*?\*\/\n/, '');
  const site = (f) => path.join(__dirname, '..', '..', 'site', 'src', f);
  if (fs.existsSync(site('webapp-core.js'))) assert.equal(strip(read('lib/webapp-core.js')), strip(fs.readFileSync(site('webapp-core.js'), 'utf8')));
  if (fs.existsSync(site('webapp-app.js'))) assert.equal(strip(read('lib/webapp-app.js')), strip(fs.readFileSync(site('webapp-app.js'), 'utf8')));
});
