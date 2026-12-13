// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const tls = require('node:tls');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Writable } = require('node:stream');
const { FtpsUploader } = require('../printer/ftps.cjs');

test('FTPS retains a completion reply received while the data connection closes', async () => {
  const uploader = new FtpsUploader({});
  uploader.uploading = true;
  const ready = uploader._reply();
  uploader._onData(Buffer.from('150 go\r\n226 done\r\n'));
  assert.equal((await ready).code, 150);
  assert.equal(uploader.lines.length, 1);
  assert.equal((await uploader._reply()).code, 226);
  assert.equal(uploader.lines.length, 0);
});

for (const reason of ['timeout', 'error', 'close']) {
  test('FTPS rejects current and future reply waits after ' + reason, async (t) => {
    const socket = new EventEmitter();
    socket.destroy = (error) => socket.emit('error', error);
    t.mock.method(tls, 'connect', () => socket);
    const uploader = new FtpsUploader({});
    const result = uploader.connect();
    socket.emit('secureConnect');
    await Promise.resolve();
    assert.equal(uploader.waiters.length, 1);
    socket.emit(reason, new Error('test connection error'));
    const message = reason === 'timeout' ? /answer in time/ : reason === 'close' ? /closed/ : /test connection error/;
    await assert.rejects(result, message);
    await assert.rejects(uploader._reply(), message);
    assert.equal(uploader.waiters.length, 0);
    await uploader.close();
  });
}

for (const { description, session, reused, fingerprint, accept } of [
  { description: 'verified control session resumption', session: true, reused: true, accept: true },
  { description: 'fresh handshake with the pinned certificate', fingerprint: 'AA:BB', accept: true },
  { description: 'fresh handshake with a different certificate despite offering the control session', session: true, fingerprint: 'CC:DD', accept: false },
  { description: 'no verified control session or matching certificate', reused: true, accept: false },
]) {
  test('FTPS data channel: ' + description, async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-ftps-pin-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, 'fixture.gcode');
    fs.writeFileSync(file, 'fixture bytes');
    const uploader = new FtpsUploader({ host: '127.0.0.1' });
    uploader.controlFingerprint = 'AA:BB';
    if (session) uploader.session = Buffer.from('verified fixture session');
    uploader._cmd = async (command) => command === 'PASV' ? { text: '227 (127,0,0,1,12,34)' } : { code: 150 };
    uploader._reply = async () => ({ code: 226 });
    uploader.ctrl = { setTimeout() {}, destroy() {} };
    let bytes = 0;
    const data = new Writable({ write(chunk, _, next) { bytes += chunk.length; next(); } });
    data.setTimeout = () => {};
    data.isSessionReused = () => reused;
    data.getPeerCertificate = () => fingerprint ? { fingerprint256: fingerprint } : {};
    t.mock.method(tls, 'connect', (opts) => {
      assert.equal(opts.session, uploader.session);
      queueMicrotask(() => data.emit('secureConnect'));
      return data;
    });
    if (accept) assert.deepEqual(await uploader.upload(file, 'fixture.gcode'), { bytes: 13 });
    // STOR is already asked for while the data channel opens, so a refused certificate leaves the outcome unknown; no byte is written.
    else await assert.rejects(uploader.upload(file, 'fixture.gcode'), (e) => e.code === 'upload-uncertain' && /Upload completion is unknown/.test(e.message));
    assert.equal(bytes, accept ? 13 : 0);
  });
}

test('FTPS will not open a data connection without a verified control peer', async (t) => {
  const connect = t.mock.method(tls, 'connect', () => assert.fail('unexpected connection'));
  await assert.rejects(new FtpsUploader({}).upload('fixture.gcode', 'fixture.gcode'), /control connection was not authenticated/);
  assert.equal(connect.mock.callCount(), 0);
});
