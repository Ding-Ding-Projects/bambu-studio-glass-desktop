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

test('MQTT rejects a broker close before CONNACK', { timeout: 2000 }, async (t) => {
  const broker = fakeBroker({ onConnect: (socket) => socket.end() });
  const mqttPort = await listen(broker.server);
  const printer = new LanPrinter({ host: '127.0.0.1', serial: SERIAL, accessCode: CODE, mqttPort });
  t.after(() => { printer.disconnect(); broker.server.close(); });
  await assert.rejects(printer.connect(), /closed the connection before acknowledging MQTT/);
  assert.equal(printer.mqtt.connected, false);
});

test('disconnecting after CONNECT cancels MQTT without waiting for CONNACK', { timeout: 2000 }, async (t) => {
  const received = Promise.withResolvers();
  const broker = fakeBroker({ onConnect: (socket) => received.resolve(socket) });
  const mqttPort = await listen(broker.server);
  const printer = new LanPrinter({ host: '127.0.0.1', serial: SERIAL, accessCode: CODE, mqttPort });
  t.after(() => { printer.disconnect(); broker.server.close(); });
  const connection = assert.rejects(printer.connect(), /closed the connection before acknowledging MQTT/);
  await received.promise;
  printer.disconnect();
  await connection;
  assert.equal(printer.mqtt.connected, false);
});

test('refuses a wrong access code and a changed certificate', async () => {
  const broker = fakeBroker(); const mqttPort = await listen(broker.server);
  await assert.rejects(new LanPrinter({ host: '127.0.0.1', serial: SERIAL, accessCode: '00000000', mqttPort }).connect(), /access code/);
  await assert.rejects(new LanPrinter({ host: '127.0.0.1', serial: SERIAL, accessCode: CODE, mqttPort, fingerprint: 'AA:BB' }).connect(), /certificate changed/);
  await assert.rejects(new LanPrinter({ host: '127.0.0.1', serial: '01P00OTHERPRINTER', accessCode: CODE, mqttPort }).connect(), /not 01P00OTHERPRINTER/);
  broker.server.close();
});

test('Device controls: temperature targets, print speed and the part fan, each checked before it is sent', () => {
  assert.equal(commandPayload('temp', 1, { part: 'nozzle', target: 220 }).print.param, 'M104 S220\n');
  assert.equal(commandPayload('temp', 1, { part: 'bed', target: 55 }).print.param, 'M140 S55\n');
  assert.throws(() => commandPayload('temp', 1, { part: 'bed', target: 140 }), /0 to 110/);
  assert.throws(() => commandPayload('temp', 1, { part: 'nozzle', target: 400 }), /0 to 300/);
  assert.throws(() => commandPayload('temp', 1, { part: 'chamber', target: 40 }));
  assert.deepEqual(commandPayload('speed', 2, { level: 3 }).print, { sequence_id: '2', command: 'print_speed', param: '3' });
  assert.throws(() => commandPayload('speed', 2, { level: 5 }));
  assert.equal(commandPayload('fan', 1, { percent: 100 }).print.param, 'M106 P1 S255\n');
  assert.equal(commandPayload('fan', 1, { percent: 0 }).print.param, 'M106 P1 S0\n');
  assert.throws(() => commandPayload('fan', 1, { percent: 120 }));
  const s = mergeStatus({}, { print: { cooling_fan_speed: '15', ams: { tray_now: '2', ams: [] } } });
  assert.equal(s.fan, 100);
  assert.equal(s.activeTray, 2);
  assert.equal(mergeStatus({}, { print: { ams: { tray_now: '255' } } }).activeTray, null);
  const ipc = fs.readFileSync(path.join(__dirname, '../printer/ipc.cjs'), 'utf8');
  assert.match(ipc, /'temp', 'speed', 'fan', 'nozzle-exchange'\]/);
});

test('the Device page follows its board: print card, temperatures, speed, camera, then Ink Dispenser, with nothing lost', () => {
  const html = fs.readFileSync(path.join(__dirname, '../ui/index.html'), 'utf8');
  const ws = html.slice(html.indexOf('id="ws-device"'), html.indexOf('id="ws-farm"'));
  const order = ['id="dv-top"', 'id="dv-printer"', 'id="d-state"', 'id="d-connect"', 'id="d-light"', 'id="d-more"',
    'id="dv-job"', 'id="d-pct"', 'id="d-progress"', 'id="d-pause"', 'id="d-stop"', 'id="d-send-plate"',
    'id="dv-temps"', 'id="dv-t-left"', 'id="dv-nozzle-ring"', 'id="dv-nozzle-spark"', 'id="dv-bed-up"', 'id="dv-t-chamber"', 'id="dv-chamber-ring"',
    'id="dv-speed"', 'id="dv-fan"', 'id="card-camera"', 'id="card-dispenser"', 'id="card-rack"'];
  let at = -1;
  for (const id of order) { const i = ws.indexOf(id); assert.ok(i > at, `${id} is in its board's place`); at = i; }
  // Every part that was on the page is still reachable: adding a printer and the account open in dialogs.
  for (const id of ['printer-form', 'pf-name', 'pf-host', 'pf-serial', 'pf-code', 'cloud-card', 'btn-cloud', 'd-send-file', 'd-queue-plate', 'card-door-chime', 'card-door-monitor', 'cam-save', 'cam-full', 'cam-copy']) assert.ok(ws.includes(`id="${id}"`), id);
  const js = fs.readFileSync(path.join(__dirname, '../ui/device.js'), 'utf8');
  assert.match(js, /function openAdd\(\)/);
  assert.match(js, /function openAccount\(\)/);
  assert.match(js, /Remove this printer', danger: true/);
  assert.match(js, /confirmTwoKey\(\{ title: `Remove /);
  // The important button shines and every text button carries an icon.
  assert.match(ws, /id="d-send-plate" type="button" data-g="cta"/);
  for (const b of ws.match(/<button[\s\S]*?<\/button>/g)) assert.match(b, /data-icon=/);
});

test('two toolheads: each nozzle reads its own temperature and takes its own target, as Bambu Studio does', () => {
  const s = mergeStatus({}, { print: { device: { extruder: { state: 2, info: [{ id: 0, hnow: 0, info: 8, temp: 235 * 65536 + 234 }, { id: 1, hnow: 1, info: 8, temp: 220 * 65536 + 219 }] } } } });
  assert.equal(s.extruders[0].temp, 234); assert.equal(s.extruders[0].target, 235);
  assert.equal(s.extruders[1].temp, 219); assert.equal(s.extruders[1].target, 220);
  const { commandPayload } = require('../printer/bambu-lan.cjs');
  assert.deepEqual(commandPayload('temp', 7, { part: 'nozzle', extruder: 1, target: 230 }), { print: { sequence_id: '7', command: 'set_nozzle_temp', extruder_index: 1, target_temp: 230 } });
  assert.equal(commandPayload('temp', 8, { part: 'nozzle', extruder: null, target: 230 }).print.param, 'M104 S230\n');
  assert.throws(() => commandPayload('temp', 9, { part: 'nozzle', extruder: 0, target: 400 }));
  const ipc = fs.readFileSync(path.join(__dirname, '../printer/ipc.cjs'), 'utf8');
  assert.match(ipc, /extruder: opts\?\.extruder === 0 \|\| opts\?\.extruder === 1/);
  const js = fs.readFileSync(path.join(__dirname, '../ui/device.js'), 'utf8');
  assert.match(js, /command\('temp', extruder !== null \? \{ part: 'nozzle', extruder, target: next \}/);
  assert.match(js, /function placeTop\(hasPrinter\)/);
});
