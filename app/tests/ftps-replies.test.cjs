// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const tls = require('node:tls');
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
