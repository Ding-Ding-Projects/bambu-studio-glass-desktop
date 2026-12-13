// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { createDevices, verifyPrintFile } = require('../devices.cjs');
const { projectEntries, SAMPLE } = require('../../app/tests/make-3mf.cjs');
const { zip } = require('../../app/zip.cjs');

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'glass-device-safety-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

test('owner approvals save exact private device targets without connecting', async (t) => {
  const dataDir = await fixture(t);
  const config = {
    dataDir, files: {}, emit: () => {}, allowOwnerTargets: true, localAddresses: ['192.168.10.20'],
    printerHosts: '192.168.10.21', monitorUrls: 'https://192.168.10.22:8790/',
    monitorFetch: async () => assert.fail('Adding an address contacted a device.'),
  };
  const disabled = createDevices({
    ...config, allowOwnerTargets: false,
    bindPrinters({ ipcMain }) { ipcMain.handle('printer:list', () => [{ host: '192.168.10.42' }]); },
  }).actions;
  const enabled = createDevices(config).actions;
  const save = (kind, target, confirmed = true) => enabled['targets:save']({ kind, target, confirmed });
  assert.equal(disabled['targets:save']({ kind: 'printer', target: '192.168.10.42', confirmed: true }).code, 'management-off');
  assert.equal(save('printer', '192.168.10.42', false).code, 'approval-required');
  for (const input of ['127.0.0.1', '169.254.169.254', '192.168.10.20', '192.168.10.255', '192.168.10.0', '192.168.001.10', '1.1.1.1', 'printer.local', '*']) {
    assert.equal(save('printer', input).code, 'invalid-target', input);
  }
  for (const input of ['http://192.168.10.42/', 'https://example.test/', 'https://192.168.10.20:443/', 'https://192.168.10.42:70000/', 'https://192.168.10.42/config', 'https://user@192.168.10.42/']) {
    assert.equal(save('monitor', input).code, 'invalid-target', input);
  }
  assert.deepEqual(save('printer', '192.168.10.42').printers, [
    { address: '192.168.10.21', managed: true }, { address: '192.168.10.42', managed: false },
  ]);
  assert.deepEqual(save('printer', '192.168.10.42'), enabled['targets:list']());
  assert.equal(save('monitor', 'https://192.168.10.42:443').monitors[1].url, 'https://192.168.10.42/');
  assert.equal(enabled['targets:remove']({ kind: 'printer', target: '192.168.10.21', confirmed: true }).code, 'managed-target');
  assert.deepEqual(createDevices(config).actions['targets:list'](), enabled['targets:list']());
  assert.equal(disabled['targets:list']().printers.length, 1);
  assert.deepEqual(disabled['printer:list'](), []);
});

test('monitor management sends a password only to an explicitly approved HTTPS origin', async (t) => {
  const dataDir = await fixture(t);
  let requests = 0;
  const fixturePassword = 'fixture-password-only';
  const host = '192.168.84.55:9443';
  const url = 'https://' + host + '/';
  const actions = createDevices({
    dataDir, emit: () => {}, allowOwnerTargets: true,
    monitorFetch: async (target, options) => {
      requests += 1;
      assert.equal(target.href, url + 'api/state');
      assert.equal(options.headers['x-monitor-password'], fixturePassword);
      assert.equal(options.redirect, 'error');
      return new Response(JSON.stringify({ status: { connection: 'connected' } }));
    },
  }).actions;
  actions['targets:save']({ kind: 'monitor', target: url, confirmed: true });
  assert.equal(requests, 0);
  assert.equal((await actions['monitor:connect']({ url: 'http://' + host, password: fixturePassword })).ok, false);
  assert.equal((await actions['monitor:connect']({ url: 'https://192.168.84.56:9443/', password: fixturePassword })).ok, false);
  assert.equal(requests, 0);
  assert.equal((await actions['monitor:connect']({ url, password: fixturePassword })).ok, true);
  assert.equal(requests, 1);
  assert.doesNotMatch(await fs.readFile(path.join(dataDir, 'door-monitor.json'), 'utf8'), /fixture-password-only/);
  const withoutApproval = createDevices({ dataDir, emit: () => {}, allowOwnerTargets: false }).actions;
  assert.equal(withoutApproval['monitor:info']().configured, false);
  assert.equal(withoutApproval['monitor:info']().url, null);
  assert.equal(actions['targets:remove']({ kind: 'monitor', target: url, confirmed: true }).code, 'target-busy');
  actions['monitor:forget']();
  assert.equal(actions['targets:remove']({ kind: 'monitor', target: url, confirmed: true }).ok, true);
  assert.equal((await actions['monitor:state']()).ok, false);
  assert.equal(requests, 1);
});

const gcode = ['; printer_model = Bambu Lab A1', '; nozzle_diameter = 0.4', 'G90', 'M82', 'G28', 'G1 Z0.2', 'G1 X1 Y1 E1', 'G1 X10 Y10 E2', ''].join('\n');

test('hosted printer send validates the connected printer before upload and before start', async (t) => {
  const dataDir = await fixture(t);
  const file = { path: path.join(dataDir, 'print.gcode'), name: 'print.gcode', kind: 'gcode' };
  await fs.writeFile(file.path, gcode);
  const id = '039123456789012';
  const printer = { id, serial: id, host: '192.168.10.42', trusted: true, status: { state: 'IDLE', stateReportedAt: Date.now(), updatedAt: Date.now(), nozzleDiameter: .4 } };
  const connection = { cfg: { host: printer.host, serial: id, fingerprint: 'fixture-fingerprint' }, mqtt: { connected: true } };
  let blockStart = false;
  let uploads = 0;
  let started = 0;
  const printJobs = require('../../app/print-jobs.cjs').createPrintJobs();
  const actions = createDevices({
    dataDir, files: { get: () => file }, emit: () => {}, printerHosts: printer.host, printJobs,
    bindPrinters({ ipcMain, beforePrint }) {
      ipcMain.handle('printer:list', () => [printer]);
      ipcMain.handle('printer:send', async (_event, serial, _file, { start }) => {
        uploads += 1;
        if (start) {
          if (blockStart) printer.status.state = 'RUNNING';
          beforePrint(serial, connection);
          started += 1;
        }
        return { ok: true };
      });
    },
  }).actions;
  const send = (options) => actions['printer:send'](id, 'fixture', options);
  await assert.rejects(send({}), /explicitly choose/);
  await assert.rejects(send({ start: true, startupMode: 'express' }), /set when slicing/);
  printer.status.state = 'RUNNING';
  await assert.rejects(send({ start: false }), /busy/);
  printer.status.state = 'IDLE';
  printer.status.stateReportedAt = Date.now() - 61_000;
  printer.status.updatedAt = Date.now();
  await assert.rejects(send({ start: true }), /fresh/);
  printer.status.stateReportedAt = Date.now();
  printer.status.nozzleDiameter = .2;
  await assert.rejects(send({ start: false }), /different nozzle/);
  printer.status.nozzleDiameter = .4;
  await fs.writeFile(file.path, gcode.replace('Bambu Lab A1', 'Bambu Lab X1'));
  await assert.rejects(send({ start: true }), /different printer/);
  await fs.writeFile(file.path, gcode.replace('; printer_model = Bambu Lab A1\n', ''));
  await assert.rejects(send({ start: true }), /does not identify/);
  assert.equal(uploads, 0);
  assert.equal((await send({ start: false })).ok, true);
  await fs.writeFile(file.path, gcode);
  blockStart = true;
  await assert.rejects(send({ start: true }), /busy/);
  assert.equal(started, 0);
  printer.status.state = 'IDLE';
  blockStart = false;
  assert.equal((await send({ start: true })).ok, true);
  assert.equal(uploads, 3);
  assert.equal(started, 1);
  assert.equal((await send({ start: false, startupMode: 'normal' })).ok, true);
  await printJobs.record(file.path, { ok: true, startup_mode: 'super-express', plate_protocol: 1, printer: 'Bambu Lab A1 0.4 nozzle' });
  await assert.rejects(send({ start: false, startupMode: 'normal' }), /set when slicing/);
  await assert.rejects(send({ start: false }), /set when slicing/);
  assert.equal((await send({ start: false, startupMode: 'super-express' })).ok, true);
  assert.equal(uploads, 5);
  assert.equal(started, 1);
});

test('the exact sliced 3MF plate must include verified printing moves', async (t) => {
  const dir = await fixture(t);
  const file = { path: path.join(dir, 'fixture.3mf'), name: 'fixture.3mf', kind: 'project' };
  const entries = projectEntries({ ...SAMPLE, printer: 'Bambu Lab A1 0.4 nozzle' })
    .filter(([name]) => name !== 'Metadata/plate_3.gcode')
    .map(([name, bytes]) => [name, name === 'Metadata/plate_1.gcode' ? gcode : bytes]);
  await fs.writeFile(file.path, zip(entries));
  await assert.rejects(verifyPrintFile(file, undefined, true), /Select the actual sliced/);
  await assert.rejects(verifyPrintFile(file, 3, true), /no sliced G-code/);
  await assert.rejects(verifyPrintFile(file, 2, true), /no readable printing moves/);
  assert.deepEqual(await verifyPrintFile(file, 1, true), { model: 'a1', nozzle: .4 });
});

test('the shared printer uploader awaits its hosted check before publishing a start command', async (t) => {
  const { LanPrinter } = require('../../app/printer/bambu-lan.cjs');
  const { FtpsUploader } = require('../../app/printer/ftps.cjs');
  const history = [];
  const original = { connect: FtpsUploader.prototype.connect, upload: FtpsUploader.prototype.upload, close: FtpsUploader.prototype.close };
  for (const name of Object.keys(original)) FtpsUploader.prototype[name] = async () => { history.push(name); };
  t.after(() => Object.assign(FtpsUploader.prototype, original));
  const device = new LanPrinter({ host: '192.168.10.42', serial: '039123456789012' });
  device.send = (command) => history.push(command);
  await assert.rejects(device.sendFile('fixture.gcode', {
    start: true,
    async beforePrint() {
      history.push('guard');
      throw new Error('Printer became busy.');
    },
  }), /Printer became busy/);
  assert.deepEqual(history, ['connect', 'upload', 'close', 'guard']);
  history.length = 0;
  await device.sendFile('fixture.gcode', { start: false, beforePrint: () => assert.fail('Upload-only invoked the start check.') });
  assert.deepEqual(history, ['connect', 'upload', 'close']);
  history.length = 0;
  await device.sendFile('fixture.gcode', { start: true, beforePrint: async () => history.push('guard') });
  assert.deepEqual(history, ['connect', 'upload', 'close', 'guard', 'print-gcode']);
});

test('partial telemetry cannot refresh explicit print readiness', () => {
  const { mergeStatus } = require('../../app/printer/bambu-lan.cjs');
  const old = { state: 'IDLE', stateReportedAt: Date.now() - 61_000 };
  const partial = mergeStatus(old, { print: { nozzle_temper: 20 } });
  assert.equal(partial.stateReportedAt, old.stateReportedAt);
  assert.ok(partial.updatedAt > old.stateReportedAt);
  assert.equal(mergeStatus(partial, { print: { gcode_state: 'UNKNOWN' } }).stateReportedAt, null);
  assert.ok(mergeStatus(partial, { print: { gcode_state: 'FINISH' } }).stateReportedAt > old.stateReportedAt);
});

test('an unknown serial prefix accepts only a verified live H2C identity', async (t) => {
  const dataDir = await fixture(t);
  const file = { path: path.join(dataDir, 'h2c.gcode'), name: 'h2c.gcode', kind: 'gcode' };
  await fs.writeFile(file.path, gcode.replace('Bambu Lab A1', 'Bambu Lab H2C'));
  const id = 'ZZZ123456789012';
  const row = { id, serial: id, host: '192.168.10.42', trusted: true, model: 'H2C', status: { state: 'IDLE', stateReportedAt: Date.now(), nozzleDiameter: .4 } };
  let sent = 0;
  const actions = createDevices({
    dataDir, files: { get: () => file }, emit: () => {}, printerHosts: row.host,
    bindPrinters({ ipcMain }) {
      ipcMain.handle('printer:list', () => [row]);
      ipcMain.handle('printer:send', () => { sent += 1; return { ok: true }; });
    },
  }).actions;
  const send = () => actions['printer:send'](id, 'fixture', { start: true });
  await assert.rejects(send(), /unverified printer model/);
  assert.equal(sent, 0);
  row.status.model = 'H2C';
  assert.equal((await send()).ok, true);
  assert.equal(sent, 1);
});

test('replacing the approved monitor while its model check is pending blocks the queued upload', async (t) => {
  const dataDir = await fixture(t);
  const file = { path: path.join(dataDir, 'print.gcode'), name: 'print.gcode', kind: 'gcode' };
  await fs.writeFile(file.path, gcode);
  const first = 'https://192.168.84.55:9443/';
  const second = 'https://192.168.84.56:9443/';
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  let sawState;
  const started = new Promise((resolve) => { sawState = resolve; });
  let gets = 0;
  const uploads = [];
  const actions = createDevices({
    dataDir, files: { get: () => file }, emit: () => {}, monitorUrls: first + ',' + second,
    monitorFetch: async (url, options) => {
      if (options.method === 'POST') uploads.push(url.href);
      if (url.href === first + 'api/state' && ++gets === 2) { sawState(); await pending; }
      return new Response(JSON.stringify({ settings: { printer: { serial: '039123456789012' } } }));
    },
  }).actions;
  const password = 'fixture-monitor-passphrase';
  assert.equal((await actions['monitor:connect']({ url: first, password })).ok, true);
  const trying = actions['monitor:queue']('fixture', {});
  await started;
  try { assert.equal((await actions['monitor:connect']({ url: second, password })).ok, true); }
  finally { release(); }
  const result = await trying;
  assert.equal(result.ok, false);
  assert.match(result.error, /configuration changed/);
  assert.deepEqual(uploads, []);
  assert.equal((await actions['monitor:queue']('fixture', {})).ok, true);
  assert.match(uploads[0], /^https:\/\/192\.168\.84\.56:9443\/api\/queue\?/);
});
