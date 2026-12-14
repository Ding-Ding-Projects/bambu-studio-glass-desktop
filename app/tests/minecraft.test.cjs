// Game servers: making a server's folder, the EULA staying the person's, starting and stopping with a
// stand-in java and a stand-in docker, the console, visitor approval codes with the server's own
// whitelist read back, backups, the world generator and the pages' wiring. SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { makeServers, registerMinecraftIpc, cleanHost, readProps, setProps, readLine } = require('../minecraft.cjs');
const { unzip } = require('../extensions.cjs');

const JAVA = path.join(__dirname, 'fixtures', 'fake-java.cjs');
const DOCKER = path.join(__dirname, 'fixtures', 'fake-docker.cjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-mc-'));
const until = async (f, ms = 5000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 20)); } };
const jar = (d) => { const f = path.join(d, 'paper.jar'); fs.writeFileSync(f, Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(64)])); return f; };
function setup(extra = {}) {
  const dir = tmp();
  const log = path.join(dir, 'docker.log');
  process.env.FAKE_DOCKER_LOG = log;
  return { dir, log, mc: makeServers({ dir: path.join(dir, 'servers'), env: { BSG_JAVA: JAVA, BSG_DOCKER: DOCKER, ...extra } }) };
}
const spec = (o = {}) => ({ name: 'Workshop survival', edition: 'java', channel: 'Release', version: '1.21.4', flavour: 'Paper', place: 'This PC', whitelist: true, ...o });

test('a new server is a folder of start files, and its EULA stays unaccepted', () => {
  const { mc } = setup();
  const sv = mc.create(spec());
  assert.equal(sv.id, 'workshop-survival');
  assert.equal(sv.eula, false);
  assert.equal(sv.jar, false);
  const f = (n) => fs.readFileSync(path.join(sv.folder, n), 'utf8');
  assert.match(f('eula.txt'), /^eula=false$/m);
  assert.match(f('server.properties'), /^white-list=true$/m);
  assert.match(f('start.bat'), /-jar server\.jar nogui/);
  assert.equal(f('whitelist.json'), '[]\n');
  assert.equal(mc.create(spec()).id, 'workshop-survival-2');
  assert.throws(() => mc.create(spec({ channel: 'Preview', version: '25w02a' })), /Paper has no build for snapshot/);
  assert.throws(() => mc.create(spec({ place: 'SSH', host: '-oProxyCommand=x' })), /Type the machine/);
  assert.throws(() => mc.create(spec({ name: '  ' })), /Give the server a name/);
  const d = mc.create(spec({ name: 'Bench', place: 'Docker' }));
  assert.match(fs.readFileSync(path.join(d.folder, 'compose.yaml'), 'utf8'), /EULA: "FALSE"/);
  assert.ok(fs.existsSync(path.join(d.folder, 'data', 'server.properties')));
  assert.equal(cleanHost('pi@workshop.local:22'), 'pi@workshop.local:22');
});

test('it starts only after the person accepts the EULA and picks the server program', async () => {
  const { dir, mc } = setup();
  const sv = mc.create(spec());
  await assert.rejects(mc.start(sv.id), /accept the Minecraft EULA yourself/);
  assert.equal(mc.eula(sv.id, true).eula, true);
  await assert.rejects(mc.start(sv.id), /Pick the server \.jar/);
  const bad = path.join(dir, 'notes.txt'); fs.writeFileSync(bad, 'not a jar at all, just text');
  assert.throws(() => mc.setJar(sv.id, bad), /is a \.jar file/);
  assert.equal(mc.setJar(sv.id, jar(dir)).jar, true);
  assert.equal(mc.eula(sv.id, false).eula, false);
  assert.match(fs.readFileSync(path.join(sv.folder, 'eula.txt'), 'utf8'), /^eula=false$/m);
});

test('a server on this PC runs, answers its console, tracks players and stops cleanly', async () => {
  const { dir, mc } = setup();
  process.env.FAKE_MC_JOINS = 'maker_ana,bench_kai';
  const sv = mc.create(spec());
  mc.eula(sv.id, true); mc.setJar(sv.id, jar(dir));
  const seen = [];
  mc.onEvent((e) => seen.push(e));
  await mc.start(sv.id);
  await until(() => mc.state(sv.id).online.length === 2);
  assert.equal(mc.state(sv.id).ready, true);
  await mc.send(sv.id, '/list');
  await until(() => mc.state(sv.id).log.some(([l]) => /There are 2 of a max of 20 players online: maker_ana, bench_kai/.test(l)));
  assert.ok(mc.state(sv.id).log.some(([l, k]) => /> list/.test(l) && k === 3));
  assert.ok(fs.existsSync(path.join(sv.folder, 'world', 'level.dat')));
  const b = await mc.backup(sv.id);
  assert.match(path.basename(b.file), /^world-\d{8}-\d{6}\.zip$/);
  assert.ok(unzip(fs.readFileSync(b.file)).some((e) => e.name === 'world/level.dat'));
  await mc.stop(sv.id);
  assert.equal(mc.state(sv.id).running, false);
  assert.ok(seen.some((e) => e.stopped));
  await assert.rejects(mc.send(sv.id, 'list'), /stopped, so nothing was sent/);
  delete process.env.FAKE_MC_JOINS;
});

test('a turned-away player gets a one-time code, and approval is the server writing whitelist.json', async () => {
  const { dir, mc } = setup();
  process.env.FAKE_MC_TURNED = 'visitor_lu';
  const sv = mc.create(spec());
  mc.eula(sv.id, true); mc.setJar(sv.id, jar(dir));
  mc.update(sv.id, { visitor: true, codeLife: 5, bans: ['griefer_x'] });
  await mc.start(sv.id);
  await until(() => mc.state(sv.id).waiting.length === 1);
  const { code, name } = mc.state(sv.id).waiting[0];
  assert.equal(name, 'visitor_lu');
  assert.match(code, /^[A-Z2-9]{3}-[A-Z2-9]{3}$/);
  assert.equal((await mc.approve(sv.id, { name: 'someone_else', code })).why, 'profile');
  assert.equal((await mc.approve(sv.id, { name: 'visitor_lu', code: 'AAA-AAA' })).why, 'unknown');
  const banned = mc.issueFor(sv.id, 'griefer_x');
  assert.equal(banned, null);
  const ok = await mc.approve(sv.id, { name: 'visitor_lu', code });
  assert.equal(ok.ok, true, ok.text);
  assert.match(ok.text, /Read back from whitelist\.json: visitor_lu/);
  assert.deepEqual(mc.whitelist(sv.id).map((e) => e.name), ['visitor_lu']);
  assert.equal((await mc.approve(sv.id, { name: 'visitor_lu', code })).why, 'used');
  for (let i = 0; i < 3; i++) await mc.approve(sv.id, { name: 'x_y_z', code: 'BBB-BBB' });
  assert.equal((await mc.approve(sv.id, { name: 'x_y_z', code: 'BBB-BBB' })).why, 'rate');
  mc.update(sv.id, { visitor: false });
  assert.equal(mc.issueFor(sv.id, 'late_one'), null);
  await mc.stop(sv.id);
  delete process.env.FAKE_MC_TURNED;
});

test('the visitor page is a plain form that approves through the same checks', async () => {
  const { mc } = setup();
  const sv = mc.create(spec());
  mc.update(sv.id, { visitor: true });
  const page = await mc.visitorPage({ port: 0, host: '127.0.0.1' });
  const ask = (method, body) => new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port: page.port, method, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, (res) => { let t = ''; res.on('data', (d) => { t += d; }); res.on('end', () => resolve({ t, h: res.headers })); });
    req.end(body || '');
  });
  const get = await ask('GET');
  assert.match(get.t, /<option value="workshop-survival">Workshop survival<\/option>/);
  assert.equal(get.h['x-frame-options'], 'DENY');
  const post = await ask('POST', 'server=workshop-survival&name=visitor_lu&code=QQQ-QQQ');
  assert.match(post.t, /not issued by this server/);
  await page.close();
});

test('the world generator writes the settings for a stopped server and keeps an old world', async () => {
  const { dir, mc } = setup();
  const sv = mc.create(spec());
  const r = mc.world(sv.id, { seed: '-4172093318', levelType: 'minecraft:amplified', gamemode: 'creative', chunks: 100, structures: false, spawnProtection: 4 });
  assert.equal(r.plan.blocks, 1600);
  const p = Object.fromEntries(readProps(r.properties).filter((x) => x.k).map((x) => [x.k, x.v]));
  assert.equal(p['level-seed'], '-4172093318');
  assert.equal(p['level-type'], 'minecraft:amplified');
  assert.equal(p.gamemode, 'creative');
  assert.equal(p['generate-structures'], 'false');
  assert.equal(p['max-world-size'], '800');
  assert.equal(p['white-list'], 'true');
  fs.mkdirSync(path.join(sv.folder, 'world'));
  assert.throws(() => mc.world(sv.id, { seed: '1' }), /already has a world/);
  mc.world(sv.id, { seed: '1', replace: true });
  assert.equal(fs.existsSync(path.join(sv.folder, 'world')), false);
  assert.equal(fs.readdirSync(path.join(sv.folder, 'backups')).length, 1);
  const out = tmp();
  const z = mc.exportWorld(sv.id, { to: out, zip: true });
  assert.deepEqual(unzip(fs.readFileSync(z.file)).map((e) => e.name).sort(), ['eula.txt', 'server.properties', 'whitelist.json']);
  assert.match(fs.readFileSync(path.join(mc.exportWorld(sv.id, { to: out }).file, 'eula.txt'), 'utf8'), /eula=false/);
  mc.eula(sv.id, true); mc.setJar(sv.id, jar(dir));
  await mc.start(sv.id);
  assert.throws(() => mc.world(sv.id, {}), /Stop the server/);
  await mc.stop(sv.id);
});

test('a Docker server runs with docker compose here or over SSH, and plain SSH only saves', async () => {
  const { log, mc } = setup();
  const d = mc.create(spec({ name: 'Bench creative', place: 'SSH Docker', host: 'pi@bench.local' }));
  mc.eula(d.id, true);
  assert.match(fs.readFileSync(path.join(d.folder, 'compose.yaml'), 'utf8'), /EULA: "TRUE"/);
  await mc.start(d.id);
  await until(() => mc.state(d.id).ready);
  await mc.send(d.id, 'list');
  await mc.stop(d.id);
  const calls = fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l).args);
  assert.deepEqual(calls[0], ['-H', 'ssh://pi@bench.local', 'compose', '-p', 'bench-creative', 'up', '-d']);
  assert.ok(calls.some((a) => a.join(' ') === '-H ssh://pi@bench.local compose -p bench-creative exec -T bench-creative rcon-cli list'));
  assert.ok(calls.some((a) => a.slice(-1)[0] === 'stop'));
  const s = mc.create(spec({ name: 'Old modpack', place: 'SSH', host: 'studio' }));
  mc.eula(s.id, true);
  await assert.rejects(mc.start(s.id), /start files are saved for studio/);
  assert.ok(fs.existsSync(path.join(s.folder, 'old-modpack.service')));
});

test('server.properties keeps its comments and order, and server lines are read', () => {
  const t = '#Minecraft server properties\nmotd=Hi\\:there\nview-distance=10\n';
  assert.equal(setProps(t, { 'view-distance': 12, 'level-seed': 5 }), '#Minecraft server properties\nmotd=Hi\\:there\nview-distance=12\nlevel-seed=5\n');
  assert.deepEqual(readLine('[12:00:01] [Server thread/INFO]: Done (6.2s)! For help, type "help"'), { kind: 'ready' });
  assert.deepEqual(readLine('[12:00:01] [Server thread/INFO]: maker_ana joined the game'), { kind: 'join', name: 'maker_ana' });
  assert.deepEqual(readLine('[12:00:01] [Server thread/INFO]: Disconnecting visitor_lu (/1.2.3.4:5): You are not white-listed on this server!'), { kind: 'turned-away', name: 'visitor_lu' });
  assert.equal(readLine('[12:00:01] [Server thread/INFO]: <maker_ana> joined the game is a lie'), null);
});

test('the IPC answers ok or an error and opens the visitor page only while a server wants it', async () => {
  const h = {};
  const dir = tmp();
  const env = { BSG_JAVA: JAVA, BSG_DOCKER: DOCKER, BSG_MC_DIR: path.join(dir, 's'), BSG_MC_VISITOR_PORT: '0' };
  registerMinecraftIpc({ ipcMain: { handle: (ch, fn) => { h[ch] = fn; } }, shell: { openPath: async () => '' }, dialog: {}, app: { getPath: () => dir }, getWin: () => null, env });
  for (const ch of ['mc:list', 'mc:create', 'mc:eula', 'mc:pick-jar', 'mc:update', 'mc:start', 'mc:send', 'mc:stop', 'mc:backup', 'mc:whitelist', 'mc:issue', 'mc:approve', 'mc:world', 'mc:export', 'mc:remove', 'mc:open-dir']) assert.equal(typeof h[ch], 'function', ch);
  const made = await h['mc:create']({}, spec());
  assert.equal(made.ok, true);
  assert.deepEqual(await h['mc:start']({}, made.v.id), { ok: false, error: 'The server starts once you accept the Minecraft EULA yourself.' });
  assert.equal((await h['mc:list']({})).v.java.major, 21);
  assert.equal((await h['mc:list']({})).v.visitorPort, 0);
  await h['mc:update']({}, made.v.id, { visitor: true });
  const port = (await h['mc:list']({})).v.visitorPort;
  assert.ok(port > 0);
  await h['mc:update']({}, made.v.id, { visitor: false });
  assert.equal((await h['mc:list']({})).v.visitorPort, 0);
});

test('the pages are wired in, and the app copy matches the website', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8');
  assert.match(read('shell.js'), /'webapp', 'mc', 'mcvisitor', 'mcworld'[,\]]/);
  assert.match(read('workspacetabs.js'), /mc: '[\s\S]*mcvisitor: '[\s\S]*mcworld: '/);
  for (const id of ['ws-mc', 'ws-mcvisitor', 'ws-mcworld']) assert.match(read('index.html'), new RegExp(`id="${id}"`));
  assert.match(read('index.html'), /lib\/mc-core\.js[\s\S]*minecraft\.js/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'preload.cjs'), 'utf8'), /mc: \{/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8'), /registerMinecraftIpc\(/);
  const strip = (s) => s.replace(/^(\/\/.*\n)+/, '');
  const site = path.join(__dirname, '..', '..', 'site', 'src', 'mc-core.js');
  if (fs.existsSync(site)) assert.equal(strip(read('lib/mc-core.js')), strip(fs.readFileSync(site, 'utf8')));
});
