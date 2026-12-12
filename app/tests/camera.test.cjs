'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
// The chamber camera: the picture stream, the stand-in camera, and the Device card's wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { CameraStream, PictureReader, cameraKind, rtspAddress, jpegSize, signIn } = require('../printer/camera.cjs');
const { makePeerCheck } = require('../printer/bambu-lan.cjs');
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

test('the Device page has the camera card and the main process stops cameras', () => {
  const html = fs.readFileSync(path.join(__dirname, '../ui/index.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '../ui/camera.js'), 'utf8');
  const ipc = fs.readFileSync(path.join(__dirname, '../printer/ipc.cjs'), 'utf8');
  const preload = fs.readFileSync(path.join(__dirname, '../preload.cjs'), 'utf8');
  for (const id of ['card-camera', 'cam-chip', 'cam-toggle', 'cam-view', 'cam-img', 'cam-empty', 'cam-note', 'cam-save', 'cam-full', 'cam-copy']) assert.equal(html.split(`id="${id}"`).length, 2, id);
  assert.ok(html.indexOf('src="camera.js"') > html.indexOf('src="device.js"'));
  for (const ch of ['printer:camera-start', 'printer:camera-stop', 'printer:camera-save']) { assert.match(ipc, new RegExp(`'${ch}'`)); assert.match(preload, new RegExp(`'${ch}'`)); }
  assert.match(ipc, /printer:disconnect', \(_e, id\) => \{ stopCamera\(id\)/);
  assert.match(js, /Camera offline\./);
  assert.match(js, /URL\.revokeObjectURL/);
  // Every text button on the card has an icon.
  const card = html.slice(html.indexOf('id="card-camera"'), html.indexOf('</section>', html.indexOf('id="card-camera"')));
  for (const b of card.match(/<button[\s\S]*?<\/button>/g)) assert.match(b, /data-icon=/);
});
