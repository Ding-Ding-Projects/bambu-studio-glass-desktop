'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
// The chamber camera: the picture stream, the stand-in camera, and the Device card's wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const tls = require('node:tls');
const { X509Certificate } = require('node:crypto');
const { CameraStream, PictureReader, cameraKind, rtspAddress, jpegSize, signIn } = require('../printer/camera.cjs');
const { LanPrinter, makePeerCheck } = require('../printer/bambu-lan.cjs');
const { registerPrinterIpc } = require('../printer/ipc.cjs');
const fake = require('./fake-printer.cjs');

const pics = ['stand-in-camera-1.jpg', 'stand-in-camera-2.jpg'].map((f) => fs.readFileSync(path.join(__dirname, 'fixtures', f)));
const framed = (pic) => { const h = Buffer.alloc(16); h.writeUInt32LE(pic.length, 0); return Buffer.concat([h, pic]); };

test('the sign-in is 80 bytes with the user bblp and the access code', () => {
  const b = signIn('12345678');
  assert.equal(b.length, 80);
  assert.equal(b.readUInt32LE(0), 0x40);
  assert.equal(b.readUInt32LE(4), 0x3000);
  assert.equal(b.subarray(16, 20).toString(), 'bblp');
  assert.equal(b.subarray(48, 56).toString(), '12345678');
  assert.equal(b[56], 0);
});

test('pictures are split out of the stream however it arrives', () => {
  const r = new PictureReader();
  const all = Buffer.concat([framed(pics[0]), framed(pics[1])]);
  const got = [];
  for (let i = 0; i < all.length; i += 997) got.push(...r.push(all.subarray(i, i + 997)));
  assert.equal(got.length, 2);
  assert.ok(got[0].equals(pics[0]));
  assert.ok(got[1].equals(pics[1]));
  assert.throws(() => new PictureReader().push(Buffer.concat([Buffer.from([1, 0, 0, 0]), Buffer.alloc(12), Buffer.from('x')])), /not a picture/);
  const huge = Buffer.alloc(16); huge.writeUInt32LE(64 * 1024 * 1024, 0);
  assert.throws(() => new PictureReader().push(huge), /not a picture/);
});

test('the picture size comes from the JPEG header', () => {
  assert.deepEqual(jpegSize(pics[0]), { width: 1280, height: 720 });
  assert.equal(jpegSize(Buffer.from('nope')), null);
});

test('X1 and H2 printers send video, P1 and A1 printers send pictures', () => {
  assert.equal(cameraKind('00M09A350100123'), 'rtsp');
  assert.equal(cameraKind('03W00X000000000'), 'rtsp');
  assert.equal(cameraKind('01S00C000000000'), 'jpeg');
  assert.equal(cameraKind('01P00A000000000'), 'jpeg');
  assert.equal(cameraKind('03900A000000000'), 'jpeg');
  assert.equal(rtspAddress('192.168.1.40'), 'rtsps://192.168.1.40:322/streaming/live/1');
  assert.doesNotMatch(rtspAddress('192.168.1.40'), /bblp|@/);
});

test('the stand-in camera sends pictures after the right access code', async () => {
  const cam = fake.fakeCamera(pics, 50);
  const port = await fake.listen(cam.server);
  try {
    const s = new CameraStream({ host: '127.0.0.1', port, accessCode: fake.CODE, verifyPeer: makePeerCheck(fake.SERIAL, null) });
    const got = await new Promise((resolve, reject) => {
      const out = [];
      s.on('frame', (p) => { out.push(p); if (out.length === 3) resolve(out); });
      s.on('error', reject);
      s.start();
    });
    s.stop();
    assert.ok(got[0].equals(pics[0]));
    assert.ok(got[1].equals(pics[1]));
    assert.equal(cam.state.signIns, 1);
  } finally { cam.server.close(); }
});

test('a wrong access code ends in a clear error, not a hang', async () => {
  const cam = fake.fakeCamera(pics, 50);
  const port = await fake.listen(cam.server);
  try {
    const s = new CameraStream({ host: '127.0.0.1', port, accessCode: '00000000' });
    const err = await new Promise((resolve) => { s.on('error', resolve); s.on('frame', () => resolve(new Error('got a picture'))); s.start(); });
    assert.match(err.message, /access code/);
    assert.equal(cam.state.refused, 1);
  } finally { cam.server.close(); }
});

test('a device whose certificate names another serial is refused', async () => {
  const cam = fake.fakeCamera(pics, 50);
  const port = await fake.listen(cam.server);
  try {
    const s = new CameraStream({ host: '127.0.0.1', port, accessCode: fake.CODE, verifyPeer: makePeerCheck('01P00SOMEOTHER', null) });
    const err = await new Promise((resolve) => { s.on('error', resolve); s.on('frame', () => resolve(new Error('got a picture'))); s.start(); });
    assert.match(err.message, /not 01P00SOMEOTHER/);
    assert.equal(cam.state.signIns, 0);
  } finally { cam.server.close(); }
});

async function setupCameraIpc(t, fingerprint) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-camera-ipc-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'printers.json');
  const rec = { id: 'camera-fixture', name: 'Fixture', host: '127.0.0.1', serial: fake.SERIAL, code: 'Y29kZQ==', fingerprint };
  const save = (patch) => fs.writeFileSync(file, JSON.stringify([{ ...rec, ...patch }]));
  save();
  const handlers = {};
  const emitted = [];
  const frame = Promise.withResolvers();
  const safeStorage = { isAsyncEncryptionAvailable: async () => true, decryptStringAsync: async () => fake.CODE };
  t.mock.method(LanPrinter.prototype, 'connect', async () => {});
  registerPrinterIpc({
    ipcMain: { handle: (name, fn) => { handlers[name] = fn; } },
    app: { getPath: () => dir, on: () => {} }, safeStorage,
    getWin: () => ({ isDestroyed: () => false, webContents: { send: (name, payload) => {
      emitted.push({ name, payload });
      if (name === 'printer:camera-frame') frame.resolve(payload);
    } } }),
  });
  const call = (name) => handlers['printer:' + name](null, rec.id);
  const joined = await call('connect');
  assert.equal(joined.ok, true);
  assert.match(joined.binding, /^[0-9a-f-]{36}$/);
  assert.match(joined.connection, /^[0-9a-f-]{36}$/);
  t.after(() => call('disconnect'));
  return { call, safeStorage, save, emitted, frame: frame.promise };
}

for (const mode of ['valid pin', 'different pin', 'saved identity changed before TLS login']) {
  test('camera IPC before access-code write: ' + mode, { timeout: 3000 }, async (t) => {
    const peer = new X509Certificate(fs.readFileSync(path.join(__dirname, 'fixtures', 'test-printer.crt')));
    const pin = mode === 'different pin' ? 'AA:BB' : peer.fingerprint256;
    const ipc = await setupCameraIpc(t, pin);
    const fakeCam = fake.fakeCamera(pics, 50);
    const port = await fake.listen(fakeCam.server);
    t.after(() => fakeCam.server.close());
    const realConnect = tls.connect;
    const closed = Promise.withResolvers();
    t.mock.method(tls, 'connect', (opts) => {
      assert.equal(opts.host, '127.0.0.1');
      const sock = realConnect({ ...opts, port });
      sock.once('close', closed.resolve);
      if (mode === 'saved identity changed before TLS login') sock.prependOnceListener('secureConnect', () => ipc.save({ code: 'Y2hhbmdlZA==' }));
      return sock;
    });
    assert.deepEqual(await ipc.call('camera-start'), { ok: true, kind: 'jpeg' });
    if (mode === 'valid pin') {
      assert.ok((await ipc.frame).jpeg.equals(pics[0]));
      ipc.call('camera-stop');
      await closed.promise;
      assert.equal(fakeCam.state.signIns, 1);
    } else {
      await closed.promise;
      assert.match(ipc.emitted.find(({ name }) => name === 'printer:camera-state').payload.error, mode === 'different pin' ? /certificate changed/ : /cancelled/);
      assert.equal(fakeCam.state.signIns, 0);
      assert.equal(fakeCam.state.refused, 0);
    }
  });
}

for (const action of ['disconnect', 'camera-stop', 'remove']) {
  test('camera IPC cancels pending access-code lookup on ' + action, async (t) => {
    const ipc = await setupCameraIpc(t, 'AA:BB');
    const entered = Promise.withResolvers();
    const finish = Promise.withResolvers();
    ipc.safeStorage.decryptStringAsync = () => { entered.resolve(); return finish.promise; };
    const dial = t.mock.method(tls, 'connect', () => assert.fail('obsolete camera attempt must never dial'));
    const start = ipc.call('camera-start');
    await entered.promise;
    ipc.call(action);
    finish.resolve(fake.CODE);
    assert.deepEqual(await start, { ok: false, error: 'The camera connection was cancelled.' });
    assert.equal(dial.mock.callCount(), 0);
  });
}

test('the Device page has the camera card and the main process stops cameras', () => {
  const html = fs.readFileSync(path.join(__dirname, '../ui/index.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '../ui/camera.js'), 'utf8');
  const ipc = fs.readFileSync(path.join(__dirname, '../printer/ipc.cjs'), 'utf8');
  const preload = fs.readFileSync(path.join(__dirname, '../preload.cjs'), 'utf8');
  for (const id of ['card-camera', 'cam-chip', 'cam-toggle', 'cam-view', 'cam-img', 'cam-empty', 'cam-note', 'cam-save', 'cam-full', 'cam-copy']) assert.equal(html.split(`id="${id}"`).length, 2, id);
  assert.ok(html.indexOf('src="camera.js"') > html.indexOf('src="device.js"'));
  for (const ch of ['printer:camera-start', 'printer:camera-stop', 'printer:camera-save']) { assert.match(ipc, new RegExp(`'${ch}'`)); assert.match(preload, new RegExp(`'${ch}'`)); }
  assert.match(ipc, /function disconnect\(id\)[\s\S]*?stopCamera\(id\)/);
  assert.match(js, /Camera offline\./);
  assert.match(js, /URL\.revokeObjectURL/);
  // Every text button on the card has an icon.
  const card = html.slice(html.indexOf('id="card-camera"'), html.indexOf('</section>', html.indexOf('id="card-camera"')));
  for (const b of card.match(/<button[\s\S]*?<\/button>/g)) assert.match(b, /data-icon=/);
});

test('the video helper output is split into whole JPEG pictures across chunk boundaries', () => {
  const { JpegSplitter, findFfmpeg } = require('../printer/rtsp-camera.cjs');
  const pic = (n) => Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(n, 7), Buffer.from([0xff, 0xd9])]);
  const s = new JpegSplitter();
  const stream = Buffer.concat([Buffer.from([1, 2]), pic(10), pic(20), pic(5)]);
  const got = [...s.push(stream.subarray(0, 9)), ...s.push(stream.subarray(9, 30)), ...s.push(stream.subarray(30))];
  assert.deepEqual(got.map((p) => p.length), [14, 24, 9]);
  assert.equal(findFfmpeg(null, { BSG_FFMPEG: 'Z:\\nothing\\ffmpeg.exe' }) === 'Z:\\nothing\\ffmpeg.exe', false);
});

test('the camera relay names the printer and signs in itself, Digest or Basic', () => {
  const crypto = require('node:crypto');
  const { RtspSession } = require('../printer/rtsp-camera.cjs');
  const toServer = []; const toClient = [];
  const s = new RtspSession({ from: 'rtsp://127.0.0.1:5000', to: 'rtsps://192.168.1.40', user: 'bblp', password: 'code1234',
    toServer: (b) => toServer.push(b.toString('latin1')), toClient: (b) => toClient.push(b.toString('latin1')) });
  s.fromClient(Buffer.from('DESCRIBE rtsp://127.0.0.1:5000/streaming/live/1 RTSP/1.0\r\nCSeq: 2\r\nAuthorization: Basic zzz\r\n\r\n'));
  assert.match(toServer[0], /^DESCRIBE rtsps:\/\/192\.168\.1\.40\/streaming\/live\/1 RTSP\/1\.0/);
  assert.doesNotMatch(toServer[0], /Authorization|127\.0\.0\.1/);
  s.fromServer(Buffer.from('RTSP/1.0 401 Unauthorized\r\nCSeq: 2\r\nWWW-Authenticate: Digest realm="cam", nonce="abc"\r\n\r\n'));
  assert.equal(toClient.length, 0, 'the 401 is answered by the relay');
  const md5 = (t) => crypto.createHash('md5').update(t).digest('hex');
  const want = md5(`${md5('bblp:cam:code1234')}:abc:${md5('DESCRIBE:rtsps://192.168.1.40/streaming/live/1')}`);
  assert.match(toServer[1], new RegExp(`response="${want}"`));
  s.fromServer(Buffer.from('RTSP/1.0 200 OK\r\nCSeq: 2\r\nContent-Length: 3\r\n\r\nsdp'));
  assert.match(toClient[0], /200 OK[\s\S]*sdp$/);
  s.fromServer(Buffer.from([0x24, 0, 0, 2, 9, 9]));
  assert.equal(toClient.length, 2);
  const b = new RtspSession({ from: 'x', to: 'y', user: 'bblp', password: 'p', toServer: (x) => toServer.push(x.toString('latin1')), toClient: () => {} });
  b.fromClient(Buffer.from('OPTIONS x/1 RTSP/1.0\r\nCSeq: 1\r\n\r\n'));
  b.fromServer(Buffer.from('RTSP/1.0 401 Unauthorized\r\nWWW-Authenticate: Basic realm="cam"\r\n\r\n'));
  assert.match(toServer[toServer.length - 1], /Authorization: Basic YmJscDpw/);
});
