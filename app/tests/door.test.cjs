'use strict';
// The Door chime card, the Door monitor card and the Queue button: door decoding and chimes that
// match the door monitor's own, the chime rules, the link to a real door monitor server, and the markup.
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const door = require('../door.cjs');
const { mergeStatus, commandPayload } = require('../printer/bambu-lan.cjs');
const { cleanChime, chimeForEdges, CHIME_DEFAULTS } = require('../printer/ipc.cjs');
const { createDoorMonitor, normalizeUrl, gcodeTo3mf, summarize } = require('../door-monitor.cjs');
const { openZip } = require('../cloud/unzip.cjs');

const ROOT = path.join(__dirname, '..', '..');
const SERVER = path.join(ROOT, 'door-monitor', 'server');
const ui = (f) => fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8');

const SAMPLES = [
  {}, null, { fun: '1000' }, { fun: '0' }, { fun: 'zz' },
  { stat: '800000' }, { stat: '1800000' }, { stat: '7800000' }, { stat: '0' }, { stat: 'not hex' },
  { home_flag: 1 << 23 }, { home_flag: 0 }, { stat: '', home_flag: 1 << 23 }, { fun: '3FFF', stat: '4800000' },
];

test('door decoding and chimes are the same as the door monitor\'s', async () => {
  const d = await import(pathToFileURL(path.join(SERVER, 'src', 'door.mjs')).href);
  const c = await import(pathToFileURL(path.join(SERVER, 'src', 'chimes.mjs')).href);
  assert.deepEqual(door.DOORS, d.DOORS);
  for (const s of SAMPLES) assert.deepEqual(door.readDoors(s), d.readDoors(s), JSON.stringify(s));
  for (const st of ['RUNNING', 'pause', 'PREPARE', 'SLICING', 'IDLE', 'FINISH', 'FAILED', null, undefined]) assert.equal(door.mayPlay(st), d.mayPlay(st), String(st));
  assert.deepEqual(door.OPEN_CHIMES, c.OPEN_CHIMES);
  assert.deepEqual(door.CLOSE_CHIMES, c.CLOSE_CHIMES);
  assert.equal(door.SILENT, c.SILENT);
  for (const ch of [...c.OPEN_CHIMES, ...c.CLOSE_CHIMES]) assert.equal(door.chimeGcode(ch), c.chimeGcode(ch), ch.id);
  assert.equal(door.findChime(door.OPEN_CHIMES, 'nope').id, c.findChime(c.OPEN_CHIMES, 'nope').id);
  const a = new door.DoorTracker(); const b = new d.DoorTracker();
  for (const doors of [{ front: false }, { front: true, top: null }, { front: true }, { front: false, left: true }, { left: false }]) assert.deepEqual(a.observe(doors), b.observe(doors));
});

test('printer status keeps each door until a report says otherwise', () => {
  let s = mergeStatus({}, { print: { fun: '1000', stat: '800000', gcode_state: 'IDLE' } });
  assert.equal(s.doorsSupported, true);
  assert.deepEqual(s.doors, { front: true, top: false, left: false, right: false });
  s = mergeStatus(s, { print: { nozzle_temper: 30 } });
  assert.deepEqual(s.doors, { front: true, top: false, left: false, right: false });
  s = mergeStatus(s, { print: { home_flag: 0 } });
  assert.equal(s.doors.front, false);
  assert.equal(mergeStatus({}, { print: { nozzle_temper: 30 } }).doors, undefined);
});

test('a chime goes to the printer as a gcode_line command', () => {
  const g = door.chimeGcode(door.OPEN_CHIMES[0]);
  assert.deepEqual(commandPayload('gcode-line', 7, { gcode: g }), { print: { sequence_id: '7', command: 'gcode_line', param: g } });
});

test('door chime settings start off and only take known chimes', () => {
  assert.deepEqual(cleanChime(null), { enabled: false, open: 'ding_dong', close: 'dong_ding' });
  assert.deepEqual(CHIME_DEFAULTS, cleanChime(undefined));
  assert.deepEqual(cleanChime({ enabled: true, open: 'shop_bell', close: 'nope' }), { enabled: true, open: 'shop_bell', close: 'dong_ding' });
  assert.equal(cleanChime({ enabled: 'yes' }).enabled, false);
  assert.equal(door.OPEN_CHIMES.find((c) => c.id === 'ding_dong').name, 'Ding-dong');
  assert.equal(door.CLOSE_CHIMES.find((c) => c.id === 'dong_ding').name, 'Dong-ding');
});

test('a door change plays its chime only when the chime is on and the printer is not printing', () => {
  const on = { enabled: true, open: 'ding_dong', close: 'goodnight' };
  assert.equal(chimeForEdges([{ door: 'front', open: true }], on, 'IDLE').id, 'ding_dong');
  assert.equal(chimeForEdges([{ door: 'front', open: true }, { door: 'top', open: false }], on, 'FINISH').id, 'goodnight');
  assert.equal(chimeForEdges([{ door: 'front', open: true }], on, 'RUNNING'), null);
  assert.equal(chimeForEdges([{ door: 'front', open: true }], { ...on, enabled: false }, 'IDLE'), null);
  assert.equal(chimeForEdges([], on, 'IDLE'), null);
  assert.equal(chimeForEdges([{ door: 'front', open: true }], { ...on, open: 'silent' }, 'IDLE'), null);
});

test('the door monitor address takes only a host and a port', () => {
  assert.equal(normalizeUrl('192.168.1.20:8790'), 'http://192.168.1.20:8790/');
  assert.equal(normalizeUrl(' http://monitor.local:8790/ '), 'http://monitor.local:8790/');
  assert.equal(normalizeUrl('https://door.example'), 'https://door.example/');
  for (const bad of ['', 'file:///etc/passwd', 'http://a:b@host:1/', 'http://host:8790/api/state', 'http://host/?x=1', 'ftp://host', 'http://']) assert.throws(() => normalizeUrl(bad), bad);
});

test('a plate is wrapped into a 3MF the printer reads from Metadata/plate_N.gcode', () => {
  const gcode = '; test\nG28\nG1 X10 Y10\n';
  const buf = gcodeTo3mf(gcode, 2);
  assert.equal(buf.subarray(0, 2).toString('latin1'), 'PK');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-3mf-')), 'plate.gcode.3mf');
  fs.writeFileSync(f, buf);
  const z = openZip(f);
  assert.equal(z.read('Metadata/plate_2.gcode').toString('utf8'), gcode);
  assert.equal(z.read('Metadata/plate_2.gcode.md5').toString('utf8'), crypto.createHash('md5').update(gcode).digest('hex').toUpperCase());
  assert.match(z.read('[Content_Types].xml').toString('utf8'), /3dmanufacturing-3dmodel/);
  assert.match(z.read('_rels/.rels').toString('utf8'), /3D\/3dmodel\.model/);
  z.close && z.close();
});

test('the card summary counts waiting jobs and names the active one', () => {
  const s = summarize({ version: '1.4.0', status: { connection: 'connected', gcodeState: 'RUNNING' }, settings: { printer: { serial: '01S' }, cooldown: { enabled: true } },
    queue: { settings: { paused: false }, jobs: [{ name: 'a.3mf', plate: 1, state: 'printing' }, { name: 'b.3mf', plate: 2, state: 'waiting' }, { name: 'c.3mf', plate: 1, state: 'retrying' }, { name: 'd.3mf', state: 'done' }] } });
  assert.deepEqual(s, { version: '1.4.0', connection: 'connected', printerSerial: '01S', gcodeState: 'RUNNING', cooldown: true,
    queue: { waiting: 2, next: { name: 'b.3mf', plate: 2 }, active: { name: 'a.3mf', plate: 1, state: 'printing' }, paused: false,
      list: [{ name: 'a.3mf', plate: 1, state: 'printing' }, { name: 'b.3mf', plate: 2, state: 'waiting' }, { name: 'c.3mf', plate: 1, state: 'retrying' }] } });
  assert.equal(summarize(null).queue.waiting, 0);
});

// A stand-in for Electron's safeStorage that keeps nothing in plain text.
const fakeSafe = {
  isEncryptionAvailable: () => true,
  encryptString: (t) => Buffer.from('enc:' + Buffer.from(t, 'utf8').toString('base64')),
  decryptString: (b) => Buffer.from(b.toString().slice(4), 'base64').toString('utf8'),
};

function freePort() {
  return new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
}
async function waitFor(url, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const r = await fetch(url); if (r.ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('the door monitor did not start');
}

const haveServer = fs.existsSync(path.join(SERVER, 'node_modules', 'mqtt'));
test('the desktop app talks to a real door monitor server', { skip: haveServer ? false : 'run npm ci in door-monitor/server first' }, async (t) => {
  const port = await freePort();
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-door-data-'));
  const user = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-door-user-'));
  const child = spawn(process.execPath, ['src/server.mjs'], { cwd: SERVER, env: { ...process.env, PORT: String(port), DATA_DIR: data }, stdio: 'ignore' });
  t.after(() => child.kill());
  const base = `http://127.0.0.1:${port}/`;
  await waitFor(base + 'healthz');
  // First run: the first visitor sets the page password.
  const first = await fetch(base + 'api/password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'first-pass-1' }) });
  assert.equal(first.status, 200);

  const m = createDoorMonitor({ userDataDir: user, safeStorage: fakeSafe });
  assert.equal(m.info().configured, false);
  const wrong = await m.connect({ url: `127.0.0.1:${port}`, password: 'not-the-password' });
  assert.equal(wrong.ok, false);
  assert.match(wrong.error, /did not take the saved password/);
  assert.equal(m.info().configured, false);

  const r = await m.connect({ url: `127.0.0.1:${port}`, password: 'first-pass-1' });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.url, base);
  assert.equal(r.state.connection, 'not-configured');
  assert.equal(r.state.cooldown, false);
  const saved = fs.readFileSync(path.join(user, 'door-monitor.json'), 'utf8');
  assert.doesNotMatch(saved, /first-pass-1/);

  const cool = await m.cooldown(true);
  assert.deepEqual(cool, { ok: true, cooldown: true });
  assert.equal((await m.state()).state.cooldown, true);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-door-job-'));
  const g = path.join(dir, 'Hinge bracket.gcode');
  fs.writeFileSync(g, '; plate\nG28\n');
  const q = await m.queue(g, { plate: 1 });
  assert.equal(q.ok, true, q.error);
  assert.equal(q.name, 'Hinge bracket.3mf');
  assert.equal(q.position, 1);
  const st = (await m.state()).state;
  assert.equal(st.queue.waiting, 1);
  assert.deepEqual(st.queue.next, { name: 'Hinge bracket.3mf', plate: 1 });
  const jobs = await (await fetch(base + 'api/queue', { headers: { 'x-monitor-password': 'first-pass-1' } })).json();
  assert.equal(jobs.jobs[0].source, 'Bambu Studio Glass');

  const bad = path.join(dir, 'notes.txt'); fs.writeFileSync(bad, 'x');
  assert.equal((await m.queue(bad)).ok, false);

  assert.equal((await m.setPassword('short')).ok, false);
  const np = await m.setPassword('second-pass-2');
  assert.equal(np.ok, true, np.error);
  assert.equal(await m.password(), 'second-pass-2');
  assert.equal((await m.state()).ok, true);
  const old = await fetch(base + 'api/state', { headers: { 'x-monitor-password': 'first-pass-1' } });
  assert.equal(old.status, 401);

  m.forget();
  assert.equal(m.info().configured, false);
  assert.equal((await m.state()).ok, false);
});

test('a door monitor that does not answer gives a plain reason', async () => {
  const port = await freePort();
  const user = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-door-none-'));
  const m = createDoorMonitor({ userDataDir: user, safeStorage: fakeSafe, timeoutMs: 1500 });
  const r = await m.connect({ url: `127.0.0.1:${port}`, password: 'whatever-1' });
  assert.equal(r.ok, false);
  assert.match(r.error, /did not answer/);
});

test('the Device page has the Door chime card, the Door monitor card and the Queue button', () => {
  const html = ui('index.html');
  for (const id of ['card-door-chime', 'dc-on', 'dc-open', 'dc-close', 'dc-preview-open', 'dc-preview-close', 'dc-note',
    'card-door-monitor', 'dm-chip', 'dm-setup', 'dm-form', 'dm-url-in', 'dm-pw-in', 'dm-connect', 'dm-open', 'dm-copy', 'dm-password', 'dm-guide', 'dm-cool', 'dm-queue-line', 'dm-queue-chip', 'dm-forget', 'd-queue-plate']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  assert.match(html, /A chime never plays during a print\. Default: off, Ding-dong and Dong-ding\./);
  assert.match(html, /never in a file in the project/);
  const order = ['device.js', 'doorcards.js'].map((f) => html.indexOf(`<script src="${f}">`));
  assert.ok(order[0] > 0 && order[1] > order[0]);
  const pre = fs.readFileSync(path.join(__dirname, '..', 'preload.cjs'), 'utf8');
  for (const ch of ['door:chime-get', 'door:chime-set', 'door:chime-preview', 'monitor:connect', 'monitor:state', 'monitor:queue', 'monitor:cooldown', 'monitor:set-password', 'monitor:copy-password', 'printer:door']) assert.match(pre, new RegExp(ch), ch);
  // The password never reaches the page: no channel hands it over.
  assert.doesNotMatch(pre, /monitor:password'/);
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8');
  assert.match(main, /registerDoorMonitorIpc\(/);
});
