// SPDX-License-Identifier: AGPL-3.0-only
// Starting prints through Bambu's network plugin, as Bambu Studio's PrintJob does: the
// PrintParams it builds, the order of the plugin calls, the fallback to the direct route,
// and (when the C++ host and the stand-in plugin are built) what the plugin receives.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { buildPrintParams, mappingStrings, ftpFolderFor, createPluginSender } = require('../cloud/plugin-print.cjs');
const { CloudHost } = require('../cloud/host.cjs');
const { registerPrinterIpc } = require('../printer/ipc.cjs');
const { preparePrintFile } = require('../printer/bambu-lan.cjs');

const CODE = 'TEST0001';
const tmp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-plugin-print-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

test('the print folder on the printer follows Bambu Studio\'s printer files', () => {
  assert.equal(ftpFolderFor('01P00A000000001'), 'sdcard/');   // P1S
  assert.equal(ftpFolderFor('03900A000000001'), 'sdcard/');   // A1
  assert.equal(ftpFolderFor('31B00A000000001'), '');          // H2C
  assert.equal(ftpFolderFor('00M00A000000001'), '');          // X1 Carbon
  assert.equal(ftpFolderFor('UNKNOWN1', 'P1P'), 'sdcard/');
});

test('the Ink Dispenser mapping is written as Bambu Studio writes its three mapping arrays', () => {
  assert.deepEqual(mappingStrings(false, [0, 1]), { ams_mapping: '', ams_mapping2: '', ams_mapping_info: '' });
  assert.deepEqual(mappingStrings(true, []), { ams_mapping: '', ams_mapping2: '', ams_mapping_info: '' });
  const m = mappingStrings(true, [0, 5, -1, 254, 255]);
  assert.deepEqual(JSON.parse(m.ams_mapping), [0, 5, -1, -1, -1]);
  assert.deepEqual(JSON.parse(m.ams_mapping2), [
    { ams_id: 0, slot_id: 0 }, { ams_id: 1, slot_id: 1 }, { ams_id: 255, slot_id: 255 }, { ams_id: 255, slot_id: 0 }, { ams_id: 255, slot_id: 1 }]);
  assert.deepEqual(JSON.parse(m.ams_mapping_info).map((x) => x.ams), [0, 5, -1, -1, -1]);
});

test('PrintParams carries every send option in the fields PrintJob fills', () => {
  const p = buildPrintParams({
    serial: '01p00a000000001', ip: '192.0.2.40', accessCode: CODE, file: 'C:/jobs/Bench.gcode.3mf', name: 'Bench.gcode.3mf', plate: 2,
    options: { levelling: false, flowCali: true, timelapse: true, useAms: true, amsMapping: [1, 254], nozzleMapping: [0, 1] },
  });
  assert.equal(p.dev_id, '01P00A000000001');
  assert.equal(p.task_name, 'Bench');
  assert.equal(p.project_name, 'Bench');
  assert.equal(p.preset_name, 'Bench_plate_2');
  assert.equal(p.filename, 'C:/jobs/Bench.gcode.3mf');
  assert.equal(p.config_filename, p.filename);
  assert.equal(p.plate_index, 2);
  assert.equal(p.ftp_folder, 'sdcard/');
  assert.equal(p.connection_type, 'lan');
  assert.equal(p.print_type, 'from_normal');
  assert.equal(p.dev_ip, '192.0.2.40');
  assert.equal(p.username, 'bblp');
  assert.equal(p.password, CODE);
  assert.equal(p.use_ssl_for_ftp, true);
  assert.equal(p.use_ssl_for_mqtt, true);
  assert.equal(p.task_bed_leveling, false);
  assert.equal(p.auto_bed_leveling, 0);
  assert.equal(p.task_flow_cali, true);
  assert.equal(p.auto_flow_cali, 1);
  assert.equal(p.auto_offset_cali, 2);
  assert.equal(p.extruder_cali_manual_mode, 0);
  assert.equal(p.task_record_timelapse, true);
  assert.equal(p.task_layer_inspect, true);
  assert.equal(p.task_vibration_cali, false);
  assert.equal(p.task_use_ams, true);
  assert.equal(p.task_bed_type, 'auto');
  assert.equal(p.ams_mapping, '[1,-1]');
  assert.equal(p.nozzle_mapping, '[0,1]');
  assert.equal(p.nozzles_info, '[]');
  const plain = buildPrintParams({ serial: '31B00A000000001', ip: '192.0.2.41', accessCode: CODE, file: 'x.3mf', options: {} });
  assert.equal(plain.task_bed_leveling, true);
  assert.equal(plain.auto_bed_leveling, 1);
  assert.equal(plain.task_use_ams, false);
  assert.equal(plain.ams_mapping, '');
  assert.equal(plain.nozzle_mapping, '');
  assert.equal(plain.ftp_folder, '');
});

// A JavaScript stand-in for the plugin host: records each call and answers like bsg-cloud.
function fakeHost({ caps = { connect: true, local: true, verify: true, cloud: true, record: true }, answers = {} } = {}) {
  const calls = [];
  const host = {
    ready: true, printCaps: caps, onEvent: null, calls,
    async call(cmd, arg = '') {
      const body = arg ? JSON.parse(arg) : null;
      calls.push({ cmd, body });
      const a = answers[cmd === 'print' ? `print:${body.route}` : cmd];
      if (typeof a === 'function') return a(body, host);
      if (a) return a;
      if (cmd === 'print' && body.route === 'local') {
        host.onEvent?.({ event: 'print_progress', stage: 1, code: 50, info: '50%' });
        return { ok: true, cmd, route: 'local', code: 0 };
      }
      return { ok: true, cmd };
    },
  };
  return host;
}

test('a print goes connect, access check, start_local_print, then disconnect, as in Bambu Studio', async (t) => {
  const dir = tmp(t);
  const file = path.join(dir, 'Bench.3mf');
  fs.writeFileSync(file, 'x'.repeat(1000));
  const host = fakeHost();
  const progress = [];
  let readyAt = -1;
  const send = createPluginSender({ getHost: () => host, tmpdir: dir });
  const r = await send({ serial: '01P00A000000001', ip: '192.0.2.40', accessCode: CODE, file, name: 'Bench.3mf', plate: 1,
    options: { levelling: true }, ready: async () => { readyAt = host.calls.length; }, onProgress: (s, n) => progress.push([s, n]) });
  assert.deepEqual(r, { used: true, route: 'plugin-lan', code: 0 });
  assert.deepEqual(host.calls.map((c) => c.body?.route ? `print:${c.body.route}` : c.cmd), ['connect_printer', 'print:verify', 'print:local', 'disconnect_printer']);
  assert.equal(readyAt, 2, 'the checks run after the access check and before the print starts');
  assert.deepEqual(host.calls[0].body, { dev_id: '01P00A000000001', dev_ip: '192.0.2.40', password: CODE, use_ssl: true, wait_ms: 15000 });
  assert.equal(host.calls[1].body.project_name, 'verify_job');
  const local = host.calls[2].body;
  assert.equal(local.filename, file);
  assert.equal(local.ftp_folder, 'sdcard/');
  assert.equal(local.password, CODE);
  assert.deepEqual(progress, [[500, 1000], [1000, 1000]]);
  assert.equal(fs.readdirSync(dir).some((n) => n.startsWith('bsg-check-')), false, 'the access check file is removed');
});

test('the direct route is used when the plugin is missing, old or cannot reach the printer', async (t) => {
  const dir = tmp(t);
  const file = path.join(dir, 'a.3mf');
  fs.writeFileSync(file, 'x');
  const args = { serial: '31B00A000000001', ip: '192.0.2.40', accessCode: CODE, file, name: 'a.3mf' };
  assert.equal((await createPluginSender({ getHost: () => null })(args)).used, false);
  assert.equal((await createPluginSender({ getHost: () => ({ ready: false }) })(args)).used, false);
  const old = fakeHost({ caps: { connect: true, local: false } });
  assert.equal((await createPluginSender({ getHost: () => old })(args)).used, false);
  assert.equal(old.calls.length, 0);
  const refused = fakeHost({ answers: { connect_printer: { ok: false, cmd: 'connect_printer', status: 1 } } });
  const r = await createPluginSender({ getHost: () => refused, tmpdir: dir })(args);
  assert.equal(r.used, false);
  assert.match(r.reason, /could not connect/);
  assert.deepEqual(refused.calls.map((c) => c.cmd), ['connect_printer'], 'nothing is uploaded and nothing to disconnect');
  const badCheck = fakeHost({ answers: { 'print:verify': { ok: false, cmd: 'print', code: -5010 } } });
  const v = await createPluginSender({ getHost: () => badCheck, tmpdir: dir })(args);
  assert.equal(v.used, false);
  assert.deepEqual(badCheck.calls.map((c) => c.body?.route || c.cmd), ['connect_printer', 'verify', 'disconnect_printer']);
});

test('a failed check sends nothing, and a plugin failure after the upload is never retried', async (t) => {
  const dir = tmp(t);
  const file = path.join(dir, 'a.3mf');
  fs.writeFileSync(file, 'x');
  const args = { serial: '31B00A000000001', ip: '192.0.2.40', accessCode: CODE, file, name: 'a.3mf' };
  const host = fakeHost();
  await assert.rejects(createPluginSender({ getHost: () => host, tmpdir: dir })({ ...args, ready: async () => { throw new Error('The printer changed'); } }), /printer changed/);
  assert.equal(host.calls.some((c) => c.body?.route === 'local'), false);
  assert.equal(host.calls.at(-1).cmd, 'disconnect_printer');
  const published = fakeHost({ answers: { 'print:local': { ok: false, cmd: 'print', route: 'local', code: -4030 } } });
  await assert.rejects(createPluginSender({ getHost: () => published, tmpdir: dir })(args), (e) => e.code === 'start-uncertain' && /uploaded/.test(e.message));
  const upload = fakeHost({ answers: { 'print:local': { ok: false, cmd: 'print', route: 'local', code: -4020 } } });
  await assert.rejects(createPluginSender({ getHost: () => upload, tmpdir: dir })(args), (e) => e.pluginCode === -4020 && /could not be uploaded/.test(e.message));
  const gone = fakeHost({ answers: { 'print:local': () => { throw new Error('The plugin host stopped'); } } });
  await assert.rejects(createPluginSender({ getHost: () => gone, tmpdir: dir })(args), (e) => e.code === 'start-uncertain');
});

// Send print in the main process: the plugin route first, the direct route as the fallback,
// and the route used reported in the result.
async function sendSetup(t, pluginSend) {
  const dir = tmp(t);
  const handlers = {};
  const codes = new Map();
  const store = {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (value) => { const o = require('node:crypto').randomBytes(16); codes.set(o.toString('hex'), value); return o; },
    decryptStringAsync: async (o) => codes.get(o.toString('hex')),
  };
  const printers = [];
  class StubPrinter extends EventEmitter {
    constructor(cfg) { super(); this.cfg = { ...cfg }; this.status = { state: 'IDLE' }; this.mqtt = { connected: false }; this.direct = []; printers.push(this); }
    async connect() { this.mqtt.connected = true; }
    disconnect() { this.mqtt.connected = false; }
    send() {}
    prepareFile(p, o) { return preparePrintFile(p, { ...o, ftpPaths: false }); }
    async sendFile(p, o) { this.direct.push({ p, o }); return { name: 'direct.3mf' }; }
  }
  const order = [];
  registerPrinterIpc({
    ipcMain: { handle: (key, fn) => { handlers[key] = fn; } },
    app: { getPath: () => dir, on: () => {} }, safeStorage: store, checked: (p) => p,
    getWin: () => ({ isDestroyed: () => false, webContents: { send: () => {} } }),
    beforeUpload: async () => { order.push('beforeUpload'); }, beforePrint: async () => { order.push('beforePrint'); },
    pluginSend, createPrinter: (o) => new StubPrinter(o),
  });
  const added = await handlers['printer:add'](null, { host: '192.0.2.40', serial: '01P00A000000001', accessCode: CODE });
  assert.equal(added.ok, true);
  const file = path.join(dir, 'printers.json');
  const list = JSON.parse(fs.readFileSync(file));
  list[0].fingerprint = 'AA:BB';
  fs.writeFileSync(file, JSON.stringify(list));
  assert.equal((await handlers['printer:connect'](null, '01P00A000000001')).ok, true);
  const job = path.join(dir, 'Bench.3mf');
  fs.writeFileSync(job, 'project');
  return { handlers, printers, job, order };
}

test('Send print starts through the plugin with every option and says which route it used', async (t) => {
  const seen = [];
  const pluginSend = async (a) => { seen.push(a); await a.ready(); return { used: true, route: 'plugin-lan', code: 0 }; };
  const { handlers, printers, job, order } = await sendSetup(t, pluginSend);
  const r = await handlers['printer:send'](null, '01P00A000000001', job, { plate: 2, name: 'Bench', levelling: false, flowCali: true, timelapse: true, useAms: true, amsMapping: [0, 254], nozzleMapping: [1] });
  assert.deepEqual(r, { ok: true, name: 'Bench.3mf', route: 'plugin-lan' });
  assert.equal(printers[0].direct.length, 0, 'nothing went the direct route');
  assert.equal(seen[0].accessCode, CODE);
  assert.equal(seen[0].ip, '192.0.2.40');
  assert.equal(seen[0].plate, 2);
  assert.deepEqual([seen[0].options.levelling, seen[0].options.flowCali, seen[0].options.timelapse, seen[0].options.useAms], [false, true, true, true]);
  assert.deepEqual(seen[0].options.amsMapping, [0, 254]);
  assert.deepEqual(seen[0].options.nozzleMapping, [1]);
  assert.deepEqual(order, ['beforeUpload', 'beforePrint']);
});

test('Send print falls back to the direct route when the plugin cannot take the job', async (t) => {
  const pluginSend = async () => ({ used: false, reason: 'The Bambu network plugin is not installed or not running.' });
  const { handlers, printers, job } = await sendSetup(t, pluginSend);
  const r = await handlers['printer:send'](null, '01P00A000000001', job, { plate: 1 });
  assert.equal(r.ok, true);
  assert.equal(r.route, 'direct');
  assert.match(r.fallback, /not installed/);
  assert.equal(printers[0].direct.length, 1);
  // Upload only never uses the plugin, which always starts what it sends.
  const only = await handlers['printer:send'](null, '01P00A000000001', job, { start: false });
  assert.equal(only.route, 'direct');
  assert.equal(only.fallback, undefined);
});

test('a plugin failure after the upload is reported and the direct route is not tried', async (t) => {
  const pluginSend = async () => { throw Object.assign(new Error('The file was uploaded, but the start command could not be sent.'), { code: 'start-uncertain' }); };
  const { handlers, printers, job } = await sendSetup(t, pluginSend);
  const r = await handlers['printer:send'](null, '01P00A000000001', job, {});
  assert.equal(r.ok, false);
  assert.equal(r.code, 'start-uncertain');
  assert.equal(r.retryable, false);
  assert.equal(printers[0].direct.length, 0);
});

// The real C++ host with the stand-in plugin: what the plugin receives, field for field.
const hostExe = process.env.BSG_CLOUD;
const fakeDir = process.env.BSG_FAKE_PLUGIN_DIR;
test('the plugin receives exactly the PrintParams Glass builds', { skip: !(hostExe && fakeDir) && 'set BSG_CLOUD and BSG_FAKE_PLUGIN_DIR' }, async (t) => {
  const dir = tmp(t);
  const log = path.join(dir, 'calls.jsonl');
  const before = process.env.BSG_FAKE_PRINT_LOG;
  process.env.BSG_FAKE_PRINT_LOG = log;
  t.after(() => { if (before === undefined) delete process.env.BSG_FAKE_PRINT_LOG; else process.env.BSG_FAKE_PRINT_LOG = before; });
  const h = new CloudHost(hostExe);
  await h.start();
  t.after(() => h.stop());
  const load = await h.call('load', fakeDir);
  assert.equal(load.ok, true);
  h.printCaps = load.print;
  assert.deepEqual(load.print, { connect: true, local: true, record: true, cloud: true, verify: true });
  assert.equal((await h.call('init', [dir, dir, dir, 'US'].join('\t'))).ok, true);
  const file = path.join(dir, 'Bench é.3mf');
  fs.writeFileSync(file, 'x'.repeat(4000));
  const send = createPluginSender({ getHost: () => h, tmpdir: dir });
  const options = { levelling: false, flowCali: true, timelapse: true, useAms: true, amsMapping: [2, 254], nozzleMapping: [0, 1] };
  const progress = [];
  const r = await send({ serial: '01P00A000000001', ip: '192.0.2.40', accessCode: CODE, file, name: 'Bench.3mf', plate: 3, options, onProgress: (s, n) => progress.push([s, n]) });
  assert.deepEqual(r, { used: true, route: 'plugin-lan', code: 0 });
  assert.deepEqual(progress, [[2000, 4000], [4000, 4000], [4000, 4000]]);
  const calls = fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(calls.map((c) => c.call), ['start_send_gcode_to_sdcard', 'start_local_print']);
  assert.equal(calls[0].params.project_name, 'verify_job');
  const { password, ...expected } = buildPrintParams({ serial: '01P00A000000001', ip: '192.0.2.40', accessCode: CODE, file, name: 'Bench.3mf', plate: 3, options });
  assert.equal(password, CODE);
  // File names reach the plugin in the Windows ANSI code page, as Bambu Studio passes them
  // (boost path string()); the stand-in found the file under that name, so the job succeeded.
  const { filename, config_filename, ...rest } = calls[1].params;
  assert.deepEqual(rest, { ...Object.fromEntries(Object.entries(expected).filter(([k]) => k !== 'filename' && k !== 'config_filename')), has_password: true });
  assert.equal(filename, config_filename);
  assert.equal(path.basename(filename).startsWith('Bench '), true);
  if (process.platform !== 'win32') assert.equal(filename, file);
  assert.equal(fs.readFileSync(log, 'utf8').includes(CODE), false, 'the access code is never written');
  // A refused access code means nothing was sent, so the direct route may run.
  const refused = await send({ serial: '01P00A000000001', ip: '192.0.2.40', accessCode: 'badcode1', file, name: 'Bench.3mf' });
  assert.equal(refused.used, false);
  assert.equal(fs.readFileSync(log, 'utf8').trim().split('\n').length, 2);
});
