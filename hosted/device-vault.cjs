// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } = require('node:crypto');

function createDeviceVault(dir) {
  const keyFile = path.join(dir, 'device-key');
  const printerFile = path.join(dir, 'printers.json');
  const monitorFile = path.join(dir, 'door-monitor.json');

  function privateFile(file) {
    const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0);
    // Check both the path and the opened file. Windows does not implement POSIX mode bits.
    if (!fs.lstatSync(file).isFile()) throw new Error('A device storage file is not a regular file.');
    const fd = fs.openSync(file, flags);
    try {
      const info = fs.fstatSync(fd);
      if (!info.isFile() || (process.platform !== 'win32' && (info.mode & 0o077))) throw new Error('A device storage file is not private.');
      return fs.readFileSync(fd);
    } finally { fs.closeSync(fd); }
  }

  function readJson(file, missing) {
    try { return JSON.parse(privateFile(file).toString('utf8')); }
    catch (error) {
      if (error.code === 'ENOENT') return missing;
      throw error;
    }
  }

  function readPrinters() {
    const records = readJson(printerFile, []);
    if (!Array.isArray(records) || records.some((record) => !record || typeof record.id !== 'string' ||
        typeof record.serial !== 'string' || typeof record.host !== 'string' || typeof record.code !== 'string')) {
      throw new Error('The printer storage is invalid.');
    }
    return records;
  }

  function syncRoot() {
    if (process.platform === 'win32') return;
    const fd = fs.openSync(dir, 'r');
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  }

  function staged(bytes, publish, verify) {
    const temporary = path.join(dir, '.device-' + randomBytes(16).toString('hex') + '.tmp');
    const descriptor = fs.openSync(temporary, 'wx', 0o600);
    try {
      try { fs.writeFileSync(descriptor, bytes); fs.fsyncSync(descriptor); }
      finally { fs.closeSync(descriptor); }
      verify(privateFile(temporary));
      publish(temporary);
      syncRoot();
    } finally { fs.rmSync(temporary, { force: true }); }
  }

  function readKey() {
    const key = privateFile(keyFile);
    if (key.length !== 32) throw new Error('The device key is invalid.');
    return key;
  }

  function loadKey(allowCreate) {
    try { return readKey(); }
    catch (error) {
      if (error.code !== 'ENOENT' || !allowCreate) throw error;
    }
    // A lost key must be restored with the encrypted records. Generating a replacement
    // would hide the cause of the outage and make future recovery harder.
    if (readPrinters().length || readJson(monitorFile, undefined) !== undefined) {
      throw new Error('Device records exist but their key is missing.');
    }
    const candidate = randomBytes(32);
    staged(candidate, (temporary) => {
      try { fs.linkSync(temporary, keyFile); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
    }, (readBack) => {
      if (readBack.length !== candidate.length || !timingSafeEqual(readBack, candidate)) throw new Error('The device key could not be verified.');
    });
    return readKey();
  }

  function decrypt(data, key = loadKey(false)) {
    if (!Buffer.isBuffer(data) || data.length < 29) throw new Error('An encrypted device record is invalid.');
    const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
    decipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
  }

  function verifyCiphertext(value, key) {
    if (typeof value !== 'string') throw new Error('An encrypted device record is invalid.');
    const bytes = Buffer.from(value, 'base64');
    if (bytes.toString('base64') !== value) throw new Error('An encrypted device record is invalid.');
    decrypt(bytes, key);
  }

  function savePrinters(records) {
    const previous = readPrinters();
    const monitored = readJson(monitorFile, undefined);
    const key = previous.length || records.length || monitored !== undefined ? loadKey(false) : null;
    for (const record of [...previous, ...records]) verifyCiphertext(record.code, key);
    if (monitored !== undefined) verifyCiphertext(monitored?.pw, key);

    const bytes = Buffer.from(JSON.stringify(records, null, 2));
    const verify = (readBack) => {
      if (!readBack.equals(bytes)) throw new Error('The printer storage could not be read back.');
      const written = JSON.parse(readBack.toString('utf8'));
      for (const record of written) verifyCiphertext(record.code, key);
    };
    staged(bytes, (temporary) => fs.renameSync(temporary, printerFile), verify);
    verify(privateFile(printerFile));
  }

  return {
    storage: {
      isEncryptionAvailable() {
        try { loadKey(true); return true; }
        catch { return false; }
      },
      encryptString(text) {
        const key = loadKey(true);
        const nonce = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm', key, nonce);
        const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
        return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]);
      },
      decryptString: decrypt,
    },
    printerStore: { read: readPrinters, save: savePrinters },
  };
}

module.exports = { createDeviceVault };
