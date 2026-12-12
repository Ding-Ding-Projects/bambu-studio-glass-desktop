// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const fs = require('node:fs');
const { createCipheriv, createDecipheriv, randomBytes } = require('node:crypto');
const { isIP } = require('node:net');
const path = require('node:path');
const { registerPrinterIpc } = require('../app/printer/ipc.cjs');
const { createDoorMonitor, normalizeUrl } = require('../app/door-monitor.cjs');
const { createPrintHistory } = require('../app/print-history.cjs');
const { reference } = require('./files.cjs');
const { fail } = require('./auth.cjs');

function vault(dataDir) {
  const filename = path.join(dataDir, 'device-key');
  let key;
  function loadKey() {
    if (key) return key;
    try {
      fs.writeFileSync(filename, randomBytes(32), { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    key = fs.readFileSync(filename);
    if (key.byteLength !== 32) { key = null; throw new Error('The device key is invalid.'); }
    return key;
  }
  return {
    isEncryptionAvailable: () => Boolean(loadKey()),
    encryptString(text) {
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', loadKey(), nonce);
      const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
      return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]);
    },
    decryptString(data) {
      const decipher = createDecipheriv('aes-256-gcm', loadKey(), data.subarray(0, 12));
      decipher.setAuthTag(data.subarray(12, 28));
      return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
    },
  };
}

function createDevices({ dataDir, files, emit, printerHosts, monitorUrls }) {
  const hosts = new Set((printerHosts || process.env.BSG_PRINTER_HOSTS || '').split(',').map((s) => s.trim()).filter((s) => isIP(s) === 4));
  const monitors = new Set((monitorUrls || process.env.BSG_MONITOR_URLS || '').split(',').filter((s) => s.trim()).map(normalizeUrl));
  const safeStorage = vault(dataDir);
  const history = createPrintHistory(path.join(dataDir, 'print-history.json'), { onChange: () => emit('history:changed') });
  const monitor = createDoorMonitor({
    userDataDir: dataDir, safeStorage,
    fetchImpl(url, options) {
      if (!monitors.has(url.origin + '/')) throw fail(403, 'The door monitor is outside the configured addresses.');
      return fetch(url, options);
    },
  });

  // Share printer connections, commands and certificate decisions with the desktop edition.
  // Only the named methods below are reachable by HTTP. Host paths come from the file library.
  const handlers = new Map();
  const teardown = [];
  let captureFile = null;
  const fileToken = Symbol('validated printer file');
  registerPrinterIpc({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, (...args) => handler(null, ...args)) },
    safeStorage, history,
    getWin: () => ({ isDestroyed: () => false, webContents: { send(channel, msg) {
      if (channel === 'printer:camera-frame' && Buffer.isBuffer(msg.jpeg)) {
        emit(channel, { ...msg, jpeg: msg.jpeg.toString('base64'), encoding: 'base64' });
      } else emit(channel, msg);
    } } }),
    app: { getPath: () => dataDir, on: (event, fn) => { if (event === 'before-quit') teardown.push(fn); } },
    dialog: { async showSaveDialog(_win, opts) {
      captureFile = await files.create(path.basename(opts.defaultPath), 'data');
      return { canceled: false, filePath: captureFile.path };
    } },
    checked: (scope) => {
      if (!scope || typeof scope !== 'object' || !scope[fileToken]) throw fail(404, 'The print file is unavailable.');
      return scope[fileToken];
    },
  });
  const method = (name) => handlers.get(name);
  const printer = (id) => method('printer:list')().find((item) => item.id === id && hosts.has(item.host));
  const byPrinter = (name) => (id, ...args) => {
    if (!printer(id)) return { ok: false, error: 'The printer address is unavailable on this hosted instance.' };
    return method(name)(id, ...args);
  };
  const printFile = async (ref) => {
    const file = await files.get(ref);
    if (file.kind !== 'gcode' && file.kind !== 'project') throw fail(415, 'Choose a G-code or 3MF file.');
    return file;
  };
  let sending = false;
  let capturing = false;
  let connecting = false;
  return {
    actions: {
      'history:list': () => ({ ok: true, entries: history.list().map(({ file, ...entry }) => ({ ...entry, file: path.basename(file || '') })) }),
      'history:remove': (id) => ({ ok: history.remove(String(id || '')) }),
      'history:clear': () => { history.clear(); return { ok: true }; },
      'printer:list': method('printer:list'),
      'printer:add': (input) => {
        const list = method('printer:list')();
        if (!hosts.has(String(input?.host || '').trim())) return { ok: false, errors: ['The printer address must be enabled by the deployment operator.'] };
        if (list.length >= 32 && !list.some((item) => item.id === String(input?.serial || '').toUpperCase())) return { ok: false, errors: ['The printer list is full.'] };
        return method('printer:add')(input);
      },
      'printer:remove': method('printer:remove'),
      'printer:connect': async (id) => {
        if (connecting) throw fail(429, 'Wait for the current printer connection.');
        connecting = true;
        try { return await byPrinter('printer:connect')(id); } finally { connecting = false; }
      },
      'printer:disconnect': method('printer:disconnect'),
      'printer:command': byPrinter('printer:command'),
      'printer:melody-play': byPrinter('printer:melody-play'),
      'printer:send': async (id, ref, options) => {
        if (sending) throw fail(429, 'Wait for the current print upload.');
        sending = true;
        try {
          const file = await printFile(ref);
          return await byPrinter('printer:send')(id, { [fileToken]: file.path }, options);
        } finally { sending = false; }
      },
      'printer:camera-start': byPrinter('printer:camera-start'),
      'printer:camera-stop': method('printer:camera-stop'),
      'printer:camera-save': async (id) => {
        if (capturing) throw fail(429, 'Wait for the current camera download.');
        capturing = true;
        try {
          const result = await byPrinter('printer:camera-save')(id);
          if (!result.ok) return result;
          await files.finish(captureFile);
          const output = { ok: true, path: reference(captureFile), name: captureFile.name };
          captureFile = null;
          return output;
        } finally {
          try { if (captureFile) await files.discard(captureFile); }
          finally { capturing = false; captureFile = null; }
        }
      },
      'door:chime-get': method('door:chime-get'),
      'door:chime-set': method('door:chime-set'),
      'door:chime-preview': byPrinter('door:chime-preview'),
      'monitor:info': monitor.info,
      'monitor:connect': (input) => {
        let allowed = false;
        try { allowed = monitors.has(normalizeUrl(input?.url)); } catch { /* show hosted allowlist feedback */ }
        return allowed ? monitor.connect(input) : { ok: false, error: 'The monitor URL must be enabled by the deployment operator.' };
      },
      'monitor:state': monitor.state,
      'monitor:forget': monitor.forget,
      'monitor:set-password': monitor.setPassword,
      'monitor:cooldown': monitor.cooldown,
      'monitor:queue': async (ref, options) => monitor.queue((await printFile(ref)).path, options),
    },
    close: () => teardown.forEach((fn) => fn()),
  };
}

module.exports = { createDevices };
