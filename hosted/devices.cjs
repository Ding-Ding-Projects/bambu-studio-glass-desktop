// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const fs = require('node:fs');
const { createCipheriv, createDecipheriv, randomBytes } = require('node:crypto');
const { isIP } = require('node:net');
const { networkInterfaces } = require('node:os');
const path = require('node:path');
const { registerPrinterIpc } = require('../app/printer/ipc.cjs');
const { createDoorMonitor } = require('../app/door-monitor.cjs');
const { createPrintHistory } = require('../app/print-history.cjs');
const { readProject } = require('../app/project.cjs');
const { openZip } = require('../app/cloud/unzip.cjs');
const { parseGcode, readGcodeFile } = require('../app/gcode-reader.cjs');
const { MODELS, known, modelOf } = require('../app/ui/lib/printer-models.js');
const { reference } = require('./files.cjs');
const { fail } = require('./auth.cjs');


const TARGET_LIMIT = 32;
const STATUS_WINDOW_MS = 60_000;
const IDLE = new Set(['IDLE', 'FINISH']);

function privateAddress(raw, own) {
  const address = typeof raw === 'string' ? raw.trim() : '';
  if (isIP(address) !== 4 || own.has(address)) return null;
  const [a, b, , d] = address.split('.').map(Number);
  const privateRange = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  return privateRange && d !== 0 && d !== 255 ? address : null;
}

function monitorAddress(raw, own) {
  const text = typeof raw === 'string' ? raw.trim() : '';
  const match = /^https:\/\/(\d{1,3}(?:\.\d{1,3}){3})(?::([1-9][0-9]{0,4}))?\/?$/i.exec(text);
  const host = match && privateAddress(match[1], own);
  const port = match?.[2] ? Number(match[2]) : 443;
  if (!host || port > 65535) return null;
  return 'https://' + host + (port === 443 ? '' : ':' + port) + '/';
}

function localEndpoints() {
  let gateway = null;
  try {
    const line = fs.readFileSync('/proc/net/route', 'utf8').split('\n').find((row) => /^\S+\s+00000000\s+[0-9a-f]{8}\s/i.test(row));
    if (line) gateway = [...Buffer.from(line.split(/\s+/)[2], 'hex')].reverse().join('.');
  } catch { /* /proc is only available on Linux */ }
  return [gateway, ...Object.values(networkInterfaces()).flat().map((entry) => entry.address), process.env.BSG_TLS_HOST, process.env.GLASS_BIND];
}

function deviceTargets({ dataDir, printerHosts, monitorUrls, allowOwnerTargets, localAddresses }) {
  const own = new Set(localAddresses || localEndpoints());
  const normalize = { printer: (value) => privateAddress(value, own), monitor: (value) => monitorAddress(value, own) };
  const readConfigured = (value, kind) => new Set(String(value || '').split(',').map(normalize[kind]).filter(Boolean));
  const fixed = {
    printer: readConfigured(printerHosts ?? process.env.BSG_PRINTER_HOSTS, 'printer'),
    monitor: readConfigured(monitorUrls ?? process.env.BSG_MONITOR_URLS, 'monitor'),
  };
  const canManage = allowOwnerTargets ?? (process.env.BSG_ALLOW_OWNER_TARGETS === '1');
  const filename = path.join(dataDir, 'approved-device-targets.json');
  let records = { printer: [], monitor: [] };
  if (canManage) {
    try {
      const stored = JSON.parse(fs.readFileSync(filename, 'utf8'));
      for (const kind of Object.keys(records)) {
        if (!Array.isArray(stored[kind]) || stored[kind].length > TARGET_LIMIT) throw new Error('Invalid device target list.');
        records[kind] = [...new Set(stored[kind].map(normalize[kind]).filter(Boolean))];
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error('The approved device target list could not be read.');
    }
  }
  const approved = (kind, value) => {
    const target = normalize[kind](value);
    return Boolean(target && (fixed[kind].has(target) || records[kind].includes(target)));
  };
  const list = () => ({
    ok: true, canManage,
    printers: [...new Set([...fixed.printer, ...records.printer])].sort().map((address) => ({ address, managed: fixed.printer.has(address) })),
    monitors: [...new Set([...fixed.monitor, ...records.monitor])].sort().map((url) => ({ url, managed: fixed.monitor.has(url) })),
  });
  function change(input, remove, inUse) {
    const { kind, target, confirmed } = input || {};
    if (!canManage) return { ok: false, code: 'management-off', error: 'The deployment operator manages approved devices on this instance.' };
    if (confirmed !== true) return { ok: false, code: 'approval-required', error: 'Review and confirm this exact device address first.' };
    const value = (kind === 'printer' || kind === 'monitor') && normalize[kind](target);
    if (!value) {
      return { ok: false, code: 'invalid-target', error: kind === 'monitor'
        ? 'Enter the exact private IPv4 HTTPS origin and port of the door monitor.'
        : 'Enter the exact private IPv4 address of a printer other than this service.' };
    }
    if (fixed[kind].has(value)) return remove
      ? { ok: false, code: 'managed-target', error: 'Only the deployment operator can remove this address.' } : list();
    const previous = records[kind];
    if (previous.includes(value) !== remove) return list();
    if (remove && inUse(kind, value)) return { ok: false, code: 'target-busy', error: 'Disconnect this printer or forget this monitor before removing the address.' };
    if (!remove && previous.length >= TARGET_LIMIT) return { ok: false, code: 'target-limit', error: 'Remove an unused approved address before adding another.' };
    const next = { ...records, [kind]: remove ? previous.filter((item) => item !== value) : [...previous, value] };
    const temp = filename + '.' + randomBytes(12).toString('hex') + '.tmp';
    try {
      fs.writeFileSync(temp, JSON.stringify(next), { flag: 'wx', mode: 0o600 });
      fs.renameSync(temp, filename);
    } finally { fs.rmSync(temp, { force: true }); }
    records = next;
    return list();
  }
  return { approved, list, change, canManage };
}


const modelNames = MODELS.map(([, name]) => name.toLowerCase()).sort((a, b) => b.length - a.length);
function fileModel(raw) {
  const model = typeof raw === 'string' ? raw.trim().replace(/^Bambu Lab\s+/i, '').toLowerCase() : '';
  return modelNames.find((name) => model === name || model.startsWith(name + ' ')) || '';
}

async function verifyPrintFile(file, selectedPlate, start) {
  const ext = path.extname(file.name).toLowerCase();
  const isProject = file.kind === 'project' && ext === '.3mf';
  if (!(isProject || file.kind === 'gcode' && ext === '.gcode')) throw fail(415, 'Choose a .gcode or sliced .3mf file.');
  if (isProject && (!Number.isInteger(selectedPlate) || selectedPlate < 1 || selectedPlate > 64)) {
    throw fail(422, 'Select the actual sliced 3MF plate before sending.');
  }
  if (!isProject && selectedPlate !== undefined && selectedPlate !== 1) throw fail(422, 'G-code contains one plate.');
  const limit = { maxMoves: 64 };
  let preview;
  let project;
  try {
    if (isProject) {
      project = readProject(file.path);
      if (!project.ok || !project.plates.some((plate) => plate.index === selectedPlate && plate.sliced)) {
        throw fail(422, 'The selected 3MF plate has no sliced G-code.');
      }
      const zip = openZip(file.path);
      try {
        const bytes = zip.read('Metadata/plate_' + selectedPlate + '.gcode', { maxBytes: 32 * 1024 * 1024 });
        if (bytes.includes(0)) throw fail(422, 'The selected plate does not contain readable G-code.');
        preview = parseGcode(bytes.toString('utf8'), limit);
      } finally { zip.close(); }
    } else {
      const fd = fs.openSync(file.path, 'r');
      try {
        const header = Buffer.alloc(4096);
        if (header.subarray(0, fs.readSync(fd, header)).includes(0)) throw fail(422, 'The file contains binary data instead of G-code.');
      } finally { fs.closeSync(fd); }
      preview = await readGcodeFile(file.path, limit);
    }
  } catch (error) {
    if (error.status) throw error;
    throw fail(422, 'The print file or its selected plate could not be verified.');
  }
  if (!preview?.ok) throw fail(422, 'The selected file has no readable printing moves.');
  const embedded = fileModel(preview.meta?.printer);
  const declared = fileModel(project?.printer);
  if (embedded && declared && embedded !== declared) throw fail(422, 'The 3MF and its selected G-code name different printer models.');
  const model = embedded || declared;
  if (start && !model) throw fail(422, 'This file does not identify a supported printer model. Re-slice for the selected printer or choose upload only.');
  return { model, nozzle: Number(preview.meta?.nozzle) || Number(/(\d+(?:\.\d+)?)\s*nozzle\s*$/i.exec(project?.printer || '')?.[1]) || 0 };
}

function assertPrintTarget(printer, id, verified) {
  const status = printer?.status;
  if (!printer || printer.id !== id || printer.serial !== id || !printer.trusted ||
      !status || !Number.isFinite(status.stateReportedAt) || Math.abs(Date.now() - status.stateReportedAt) > STATUS_WINDOW_MS ||
      status.state === 'OFFLINE') {
    throw fail(409, 'Connect to the approved printer and wait for a fresh, verified status before sending.');
  }
  if (!IDLE.has(status.state)) throw fail(409, 'The printer is busy or needs attention. Wait until it reports idle before sending.');
  if (verified?.model) {
    const serialModel = modelOf(printer.serial);
    const liveModel = known(status.model);
    if (serialModel !== 'Other model' && liveModel && liveModel !== serialModel) {
      throw fail(422, 'The live printer model does not match the registered serial.');
    }
    const verifiedModel = serialModel === 'Other model' && liveModel === 'H2C' ? liveModel : serialModel;
    if (verifiedModel === 'Other model') throw fail(422, 'This printer has an unverified printer model.');
    if (verifiedModel.toLowerCase() !== verified.model) throw fail(422, 'This file was sliced for a different printer model.');
  }
  const nozzle = Number(status.nozzleDiameter);
  if (verified?.nozzle > 0 && nozzle > 0 && Math.abs(verified.nozzle - nozzle) > 0.001) {
    throw fail(422, 'This file was sliced for a different nozzle diameter.');
  }
  return printer;
}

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

function createDevices(options) {
  const jobs = options.printJobs;
  const { dataDir, files, emit } = options;
  const targets = deviceTargets(options);
  const monitorFetch = options.monitorFetch || fetch;
  const safeStorage = vault(dataDir);
  const history = createPrintHistory(path.join(dataDir, 'print-history.json'), { onChange: () => emit('history:changed') });
  const monitor = createDoorMonitor({
    userDataDir: dataDir, safeStorage,
    fetchImpl(url, options) {
      if (url.protocol !== 'https:' || !targets.approved('monitor', url.origin + '/')) throw fail(403, 'The door monitor is outside the approved HTTPS addresses.');
      return monitorFetch(url, { ...options, redirect: 'error' });
    },
  });

  // Share printer connections, commands and certificate decisions with the desktop edition.
  // Only the named methods below are reachable by HTTP. Host paths come from the file library.
  const handlers = new Map();
  const teardown = [];
  let captureFile = null;
  const fileToken = Symbol('validated printer file');
  const bindPrinters = options.bindPrinters || registerPrinterIpc;
  bindPrinters({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, (...args) => handler(null, ...args)) },
    safeStorage, history, printJobs: options.printJobs,
    beforePrint(id, connection) {
      let ready;
      try { ready = assertPrintTarget(printer(id), id, sending?.verified); }
      catch (error) { throw fail(error.status, error.message + ' The uploaded file was not started.'); }
      if (id !== sending?.id || ready.host !== sending.host || connection.cfg?.host !== ready.host ||
          connection.cfg?.serial !== id || !connection.cfg?.fingerprint || !connection.mqtt?.connected) {
        throw fail(409, 'The printer connection changed during upload. The uploaded file was not started.');
      }
    },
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
  const printer = (id) => method('printer:list')().find((item) => item.id === id && targets.approved('printer', item.host));
  const byPrinter = (name) => (id, ...args) => {
    if (!printer(id)) return { ok: false, error: 'The printer address is unavailable on this hosted instance.' };
    return method(name)(id, ...args);
  };
  const withMonitor = (run) => (...args) => {
    if (!targets.approved('monitor', monitor.info().url)) return { ok: false, error: 'Connect to an approved HTTPS monitor with a certificate trusted by this instance.' };
    return run(...args);
  };
  const printFile = async (ref) => {
    const file = await files.get(ref);
    if (file.kind !== 'gcode' && file.kind !== 'project') throw fail(415, 'Choose a G-code or 3MF file.');
    return file;
  };
  let sending = null;
  let capturing = false;
  let connecting = false;
  let modifyingPrinter = false;
  let monitorConnecting = null;
  return {
    actions: {
      'targets:list': targets.list,
      'targets:save': (input) => targets.change(input, false),
      'targets:remove': (input) => targets.change(input, true, (kind, target) => kind === 'printer'
        ? sending?.host === target || connecting || modifyingPrinter || method('printer:list')().some((item) => item.host === target && item.status?.state !== 'OFFLINE')
        : monitorConnecting === target || monitor.info().url === target),
      'history:list': () => ({ ok: true, entries: history.list().map(({ file, ...entry }) => ({ ...entry, file: path.basename(file || '') })) }),
      'history:remove': (id) => ({ ok: history.remove(String(id || '')) }),
      'history:clear': () => { history.clear(); return { ok: true }; },
      'printer:list': () => method('printer:list')().filter((item) => targets.approved('printer', item.host)),
      'printer:add': async (input) => {
        if (sending || connecting || modifyingPrinter) throw fail(409, 'Wait for the current printer operation before changing the target.');
        const list = method('printer:list')();
        if (!targets.approved('printer', input?.host)) return { ok: false, errors: [targets.canManage ? 'Approve the exact printer IP in Approved devices on Device.' : 'The deployment operator must approve this printer address.'] };
        if (list.length >= 32 && !list.some((item) => item.id === String(input?.serial || '').toUpperCase())) return { ok: false, errors: ['The printer list is full.'] };
        if (list.some((item) => item.id === String(input?.serial || '').trim().toUpperCase())) {
          return { ok: false, errors: ['Remove the existing printer entry before replacing its network address or code.'] };
        }
        modifyingPrinter = true;
        try { return await method('printer:add')(input); } finally { modifyingPrinter = false; }
      },
      'printer:remove': (id) => {
        if (sending || connecting || modifyingPrinter) throw fail(409, 'Wait for the current printer operation before removing a target.');
        return method('printer:remove')(id);
      },
      'printer:connect': async (id) => {
        if (connecting || sending || modifyingPrinter) throw fail(429, 'Wait for the current printer connection or upload.');
        connecting = true;
        try { return await byPrinter('printer:connect')(id); } finally { connecting = false; }
      },
      'printer:disconnect': (id) => {
        if (sending?.id === id) throw fail(409, 'Wait for the current upload before disconnecting.');
        return method('printer:disconnect')(id);
      },
      'printer:command': byPrinter('printer:command'),
      'printer:melody-play': byPrinter('printer:melody-play'),
      'printer:send': async (id, ref, options) => {
        if (typeof options?.start !== 'boolean') throw fail(422, 'Choose upload only or explicitly choose to start the print.');
        if (sending || connecting || modifyingPrinter) throw fail(429, 'Wait for the current printer connection or upload.');
        const selected = assertPrintTarget(printer(id), id);
        sending = { id, host: selected.host, verified: null };
        try {
          const file = await printFile(ref);
          // The renderer can acknowledge a mode but cannot select one at send time.
          const mode = jobs?.mode(file.path) || 'normal';
          if ((options.startupMode ?? 'normal') !== mode) throw fail(422, 'Startup mode is set when slicing. G-code and 3MF print with their embedded preparation.');
          sending.verified = await verifyPrintFile(file, options.plate, options.start);
          const current = assertPrintTarget(printer(id), id, sending.verified);
          if (current.host !== selected.host) throw fail(409, 'The approved printer changed. Select it again.');
          return await byPrinter('printer:send')(id, { [fileToken]: file.path }, options);
        } finally { sending = null; }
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
      'monitor:info': () => {
        const info = monitor.info();
        return targets.approved('monitor', info.url) ? info : { ...info, configured: false, url: null };
      },
      'monitor:connect': async (input) => {
        if (!targets.approved('monitor', input?.url)) {
          return { ok: false, error: targets.canManage
            ? 'Approve the exact private HTTPS origin in Approved devices on Device.'
            : 'The deployment operator must approve this private HTTPS monitor origin.' };
        }
        if (typeof input?.password !== 'string' || input.password.length < 8 || input.password.length > 200) {
          return { ok: false, error: 'The monitor password must be between 8 and 200 characters.' };
        }
        if (monitorConnecting) throw fail(409, 'Wait for the current monitor connection.');
        monitorConnecting = monitorAddress(input.url, new Set());
        try {
          const result = await monitor.connect(input);
          return !result.ok && !result.status
            ? { ...result, error: 'The HTTPS monitor connection or certificate could not be verified. Use its trusted certificate.' }
            : result;
        } finally { monitorConnecting = null; }
      },
      'monitor:state': withMonitor(monitor.state),
      'monitor:forget': monitor.forget,
      'monitor:set-password': withMonitor(monitor.setPassword),
      'monitor:cooldown': withMonitor(monitor.cooldown),
      'monitor:queue': withMonitor(async (ref, options) => {
        const selected = monitor.operation();
        if (!selected || !targets.approved('monitor', selected.url)) throw fail(409, 'The approved door monitor changed. Select it again.');
        const file = await printFile(ref);
        if (jobs && jobs.mode(file.path) !== 'normal')
          throw fail(422, 'Quick preparation requires a direct connection to verify the printer and nozzle.');
        const job = await verifyPrintFile(file, options?.plate, true);
        const linked = await selected.state();
        if (!linked.ok) return linked;
        if (!linked.state?.printerSerial || modelOf(linked.state.printerSerial).toLowerCase() !== job.model) {
          throw fail(422, 'The monitor does not report a printer matching the model in this print file.');
        }
        return selected.queue(file.path, options);
      }),
    },
    close: () => teardown.forEach((fn) => fn()),
  };
}

module.exports = { createDevices, verifyPrintFile };
