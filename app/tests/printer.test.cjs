'use strict';
// LAN mode against a fake printer: a tiny MQTT broker and FTPS server over TLS.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { LanPrinter, validatePrinter, mergeStatus, commandPayload, safeRemoteName } = require('../printer/bambu-lan.cjs');

const { SERIAL, CODE, fakeBroker, fakeFtps, listen } = require('./fake-printer.cjs');

test('validates printer details before connecting', () => {
  assert.deepEqual(validatePrinter({ host: '192.168.1.40', serial: SERIAL, accessCode: CODE }), []);
  assert.equal(validatePrinter({ host: 'printer.local; rm', serial: 'x', accessCode: '1' }).length, 3);
});

test('merges partial status reports', () => {
  let s = mergeStatus({}, { print: { gcode_state: 'RUNNING', mc_percent: 10, nozzle_temper: 220 } });
  s = mergeStatus(s, { print: { mc_percent: 11 } });
  assert.equal(s.state, 'RUNNING'); assert.equal(s.percent, 11); assert.equal(s.nozzle, 220);
});

test('builds print commands and safe file names', () => {
  assert.equal(commandPayload('pause', 3).print.command, 'pause');
  assert.equal(commandPayload('print-gcode', 1, { name: 'cube.gcode' }).print.param, '/sdcard/cube.gcode');
  assert.equal(commandPayload('print-3mf', 1, { name: 'a.3mf' }).print.url, 'file:///sdcard/a.3mf');
  assert.equal(safeRemoteName('/x/My cube; v2.gcode'), 'My_cube_v2.gcode');
  assert.throws(() => safeRemoteName('/x/evil.exe'));
});

test('connects, trusts on first use, reads status, uploads and starts a print', async () => {
  const broker = fakeBroker(); const mqttPort = await listen(broker.server);
  const store = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-ftp-'));
  const ftp = fakeFtps(store); const ftpPort = await listen(ftp.server); await listen(ftp.data);
  const printer = new LanPrinter({ host: '127.0.0.1', serial: SERIAL, accessCode: CODE, mqttPort, ftpPort });
  let trusted = null; printer.on('trusted', (fp) => { trusted = fp; });
  const firstStatus = new Promise((r) => printer.once('status', r));
  await printer.connect();
  const st = await firstStatus;
  assert.equal(st.state, 'IDLE'); assert.equal(st.nozzle, 25.5);
  assert.ok(trusted && trusted.includes(':'));
  const file = path.join(store, 'src cube.gcode'); fs.writeFileSync(file, 'G28\nG1 X10\n');
  const res = await printer.sendFile(file);
  assert.equal(res.name, 'src_cube.gcode');
  assert.equal(fs.readFileSync(path.join(store, 'src_cube.gcode'), 'utf8'), 'G28\nG1 X10\n');
  await new Promise((r) => setTimeout(r, 50));
  const last = broker.state.requests.at(-1);
  assert.equal(last.topic, `device/${SERIAL}/request`);
  assert.equal(last.msg.print.command, 'gcode_file');
  printer.disconnect();
  broker.server.close(); ftp.server.close(); ftp.data.close();
});

test('refuses a wrong access code and a changed certificate', async () => {
  const broker = fakeBroker(); const mqttPort = await listen(broker.server);
  await assert.rejects(new LanPrinter({ host: '127.0.0.1', serial: SERIAL, accessCode: '00000000', mqttPort }).connect(), /access code/);
  await assert.rejects(new LanPrinter({ host: '127.0.0.1', serial: SERIAL, accessCode: CODE, mqttPort, fingerprint: 'AA:BB' }).connect(), /certificate changed/);
  await assert.rejects(new LanPrinter({ host: '127.0.0.1', serial: '01P00OTHERPRINTER', accessCode: CODE, mqttPort }).connect(), /not 01P00OTHERPRINTER/);
  broker.server.close();
});
