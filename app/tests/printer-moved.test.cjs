// SPDX-License-Identifier: AGPL-3.0-only
// A printer whose network address changes is found again by its serial and reconnected,
// with nothing typed. Uses the stand-in printer on loopback addresses (127.0.0.x), where a
// "new address" is just another loopback address.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const tls = require('node:tls');
const { X509Certificate } = require('node:crypto');
const fake = require('./fake-printer.cjs');
const { registerPrinterIpc } = require('../printer/ipc.cjs');
const { createDiscovery } = require('../printer/discovery.cjs');
const { createLocator, sweepFor, sweepHosts, networksToSweep, isLocal } = require('../printer/locate.cjs');

const crt = fs.readFileSync(path.join(__dirname, 'fixtures', 'test-printer.crt'));
const key = fs.readFileSync(path.join(__dirname, 'fixtures', 'test-printer.key'));
const PIN = new X509Certificate(crt).fingerprint256;
const listenOn = (server, host, port = 0) => new Promise((resolve) => server.listen(port, host, () => resolve(server.address().port)));

test('only private and loopback networks are swept, the last address first and never itself', () => {
  assert.equal(isLocal('192.168.1.40'), true);
  assert.equal(isLocal('10.2.3.4'), true);
  assert.equal(isLocal('172.20.0.9'), true);
  assert.equal(isLocal('8.8.8.8'), false);
  assert.equal(isLocal('172.32.0.1'), false);
  const nets = networksToSweep('192.168.1.40', { eth0: [{ family: 'IPv4', address: '10.0.0.7', internal: false }, { family: 'IPv4', address: '8.8.4.4', internal: false }] });
  assert.deepEqual(nets, ['192.168.1', '10.0.0']);
  const hosts = sweepHosts('192.168.1.40', {});
  assert.equal(hosts.length, 253);
  assert.deepEqual(hosts.slice(0, 4), ['192.168.1.39', '192.168.1.41', '192.168.1.38', '192.168.1.42']);
  assert.ok(!hosts.includes('192.168.1.40'));
  assert.deepEqual(sweepHosts('8.8.8.8', {}), []);
});

test('the sweep finds the printer by the serial in its certificate and sends it nothing', async (t) => {
  let received = 0;
  const server = tls.createServer({ key, cert: crt }, (sock) => { sock.on('data', (d) => { received += d.length; }); sock.on('error', () => {}); });
  const port = await listenOn(server, '127.0.0.77');
  t.after(() => server.close());
  const hosts = Array.from({ length: 80 }, (_, i) => '127.0.0.' + (i + 1));
  assert.equal(await sweepFor({ serial: fake.SERIAL.toLowerCase(), port, hosts, timeout: 800 }), '127.0.0.77');
  assert.equal(await sweepFor({ serial: fake.SERIAL, fingerprint: PIN, port, hosts, timeout: 800 }), '127.0.0.77');
  // A different trusted fingerprint or serial is not the saved printer.
  assert.equal(await sweepFor({ serial: fake.SERIAL, fingerprint: 'AA:BB', port, hosts, timeout: 800 }), null);
  assert.equal(await sweepFor({ serial: '01P00OTHERPRINTER', port, hosts, timeout: 800 }), null);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(received, 0, 'the access code or anything else is never sent while looking');
});

test('the locator asks the announcements first and sweeps a lost printer at most once a minute', async () => {
  let t = 0;
  let sweeps = 0;
  const heard = [];
  const loc = createLocator({ discovery: { list: () => heard, scan: async () => {} }, now: () => t, sweep: async () => { sweeps += 1; return null; } });
  heard.push({ serial: fake.SERIAL, host: '192.168.1.52' });
  assert.deepEqual(await loc.find({ serial: fake.SERIAL, host: '192.168.1.40' }), { host: '192.168.1.52', how: 'announce' });
  heard.length = 0;
  assert.equal(await loc.find({ serial: fake.SERIAL, host: '192.168.1.40' }), null);
  assert.equal(await loc.find({ serial: fake.SERIAL, host: '192.168.1.40' }), null);
  assert.equal(sweeps, 1);
  t = 61 * 1000;
  await loc.find({ serial: fake.SERIAL, host: '192.168.1.40' });
  assert.equal(sweeps, 2);
  // Without a sweep (a hosted instance), only announcements count.
  const quiet = createLocator({ discovery: { list: () => [], scan: async () => {} }, sweep: null });
  assert.equal(await quiet.find({ serial: fake.SERIAL, host: '192.168.1.40' }), null);
});

test('every printer notice reaches the listeners, which follow a saved serial', () => {
  const d = createDiscovery();
  const seen = [];
  const off = d.onFound((p) => seen.push(p.host));
  const notice = (host) => Buffer.from(['NOTIFY * HTTP/1.1', 'Location: ' + host, 'NT: urn:bambulab-com:device:3dprinter:1',
    'USN: ' + fake.SERIAL, 'DevName.bambu.com: Bench', '', ''].join('\r\n'));
  d.onMessage(notice('192.168.1.40'), { address: '192.168.1.40' });
  d.onMessage(notice('192.168.1.52'), { address: '192.168.1.52' });
  off();
  d.onMessage(notice('192.168.1.60'), { address: '192.168.1.60' });
  assert.deepEqual(seen, ['192.168.1.40', '192.168.1.52']);
  assert.equal(d.list()[0].host, '192.168.1.60');
});

function setup(t, { host = '127.0.0.5', fingerprint = PIN, locator, discovery, authorizeTarget } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-moved-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'printers.json');
  fs.writeFileSync(file, JSON.stringify([{ id: fake.SERIAL, name: 'Bench P1S', host, serial: fake.SERIAL, model: 'P1S', code: 'Y29kZQ==', fingerprint }]));
  const handlers = {};
  const emitted = [];
  const ports = { mqtt: 0 };
  registerPrinterIpc({
    ipcMain: { handle: (name, fn) => { handlers[name] = fn; } },
    app: { getPath: () => dir, on: () => {} },
    safeStorage: { isAsyncEncryptionAvailable: async () => true, decryptStringAsync: async () => fake.CODE },
    getWin: () => ({ isDestroyed: () => false, webContents: { send: (name, payload) => emitted.push({ name, payload }) } }),
    createPrinter: (o) => new (require('../printer/bambu-lan.cjs').LanPrinter)({ ...o, mqttPort: ports.mqtt }),
    locator, discovery, authorizeTarget,
  });
  const call = (name, ...args) => handlers['printer:' + name](null, ...args);
  t.after(() => call('disconnect', fake.SERIAL));
  return { call, emitted, ports, saved: () => JSON.parse(fs.readFileSync(file, 'utf8'))[0] };
}

test('a printer that moved is found by its serial, saved at the new address and connected', { timeout: 15000 }, async (t) => {
  const broker = fake.fakeBroker();
  const port = await listenOn(broker.server, '127.0.0.77');
  t.after(() => broker.server.close());
  const hosts = Array.from({ length: 90 }, (_, i) => '127.0.0.' + (i + 1));
  const locator = createLocator({ discovery: { list: () => [], scan: async () => {} }, sweep: (o) => sweepFor({ ...o, port, hosts, timeout: 800 }) });
  const s = setup(t, { locator });
  s.ports.mqtt = port;
  const [before] = await s.call('list');
  const r = await s.call('connect', fake.SERIAL, before.binding);
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.moved, { from: '127.0.0.5', to: '127.0.0.77' });
  assert.equal(s.saved().host, '127.0.0.77');
  assert.equal(s.saved().fingerprint, PIN, 'the trusted certificate is kept');
  const moved = s.emitted.find((e) => e.name === 'printer:moved');
  assert.deepEqual(moved.payload, { id: fake.SERIAL, name: 'Bench P1S', from: '127.0.0.5', to: '127.0.0.77', how: 'sweep' });
  assert.ok(s.emitted.some((e) => e.name === 'printer:searching'));
  const [after] = await s.call('list');
  assert.equal(after.binding, before.binding, 'the window keeps its handle on the printer');
  assert.equal(after.host, '127.0.0.77');
  assert.ok(after.connection);
});

test('an announcement of a saved serial at a new address moves it before anyone presses Connect', async (t) => {
  let hear = null;
  const discovery = { onFound: (fn) => { hear = fn; }, start: () => {}, list: () => [], scan: async () => ({ printers: [], errors: [] }) };
  const s = setup(t, { discovery, locator: createLocator({ discovery, sweep: null }) });
  await s.call('list');
  assert.equal(typeof hear, 'function', 'listening starts with the first saved printer');
  hear({ serial: fake.SERIAL, host: '192.168.1.52' });
  assert.equal(s.saved().host, '192.168.1.52');
  assert.equal(s.emitted.find((e) => e.name === 'printer:moved').payload.how, 'announce');
  hear({ serial: '01P00SOMEONEELSE', host: '192.168.1.99' });
  assert.equal(s.saved().host, '192.168.1.52', 'a serial that is not saved changes nothing');
});

test('a connected printer is not moved by an announcement from another network', { timeout: 10000 }, async (t) => {
  const broker = fake.fakeBroker();
  const port = await listenOn(broker.server, '127.0.0.1');
  t.after(() => broker.server.close());
  let hear = null;
  const discovery = { onFound: (fn) => { hear = fn; }, start: () => {}, list: () => [], scan: async () => ({ printers: [], errors: [] }) };
  const s = setup(t, { host: '127.0.0.1', discovery, locator: createLocator({ discovery, sweep: null }) });
  s.ports.mqtt = port;
  assert.equal((await s.call('connect', fake.SERIAL)).ok, true);
  hear({ serial: fake.SERIAL, host: '192.168.7.20' });
  assert.equal(s.saved().host, '127.0.0.1');
  assert.ok(!s.emitted.some((e) => e.name === 'printer:moved'));
});

test('where addresses must be approved, a moved printer waits for the new address to be approved', async (t) => {
  const heard = [{ serial: fake.SERIAL, host: '192.168.1.52' }];
  const s = setup(t, {
    locator: createLocator({ discovery: { list: () => heard, scan: async () => {} }, sweep: null }),
    authorizeTarget: (host) => { if (host !== '127.0.0.5') throw new Error('not approved'); },
  });
  const r = await s.call('connect', fake.SERIAL);
  assert.equal(r.ok, false);
  assert.match(r.error, /Bench P1S now answers at 192\.168\.1\.52\. Approve that address/);
  assert.equal(s.saved().host, '127.0.0.5');
});

test('a wrong access code is not treated as a move', { timeout: 10000 }, async (t) => {
  const broker = fake.fakeBroker();
  const port = await listenOn(broker.server, '127.0.0.1');
  t.after(() => broker.server.close());
  let finds = 0;
  const s = setup(t, { host: '127.0.0.1', locator: { find: async () => { finds += 1; return null; }, heard: () => null } });
  s.ports.mqtt = port;
  t.mock.method(require('../printer/bambu-lan.cjs').LanPrinter.prototype, 'connect', async () => { throw new Error('The printer refused the access code'); });
  const r = await s.call('connect', fake.SERIAL);
  assert.match(r.error, /refused the access code/);
  assert.equal(finds, 0);
});

test('the door monitor finds a moved printer the same way, by its certificate serial', async (t) => {
  const { pathToFileURL } = require('node:url');
  const dm = await import(pathToFileURL(path.join(__dirname, '..', '..', 'door-monitor', 'server', 'src', 'locate.mjs')).href);
  const server = tls.createServer({ key, cert: crt }, (sock) => sock.on('error', () => {}));
  const port = await listenOn(server, '127.0.0.66');
  t.after(() => server.close());
  const hosts = Array.from({ length: 70 }, (_, i) => '127.0.0.' + (i + 1));
  assert.equal(await dm.sweepFor({ serial: fake.SERIAL, port, hosts, timeout: 800 }), '127.0.0.66');
  assert.equal(await dm.sweepFor({ serial: '01P00OTHERPRINTER', port, hosts, timeout: 800 }), null);
  assert.deepEqual(dm.sweepHosts('192.168.1.40', {}), sweepHosts('192.168.1.40', {}));
  assert.deepEqual(dm.networksToSweep('10.1.2.3', {}), networksToSweep('10.1.2.3', {}));
});
