'use strict';
// Send print: the printer's Ink Dispenser trays, the print options sent with a .3mf, the
// options the window may ask for, the window's rules (ui/lib/sendprint.js) and its wiring.
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { LanPrinter, mergeStatus, readTrays, commandPayload, safeRemoteName } = require('../printer/bambu-lan.cjs');
const { sendOptions } = require('../printer/ipc.cjs');
const S = require('../ui/lib/sendprint.js');
const { SERIAL, CODE, fakeBroker, fakeFtps, listen } = require('./fake-printer.cjs');

const ui = (f) => fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8');

const REPORT = { print: {
  nozzle_diameter: '0.4',
  ams: { ams: [{ id: '0', tray: [
    { id: '0', tray_type: 'PLA', tray_color: 'FFFFFFFF', tray_sub_brands: 'PLA Basic', remain: 80 },
    { id: '1', tray_type: 'PETG', tray_color: '000000FF', tray_sub_brands: 'PETG HF' },
    { id: '2' },
    { id: '3', tray_type: 'PLA', tray_color: 'FF0000FF', tray_sub_brands: 'PLA Matte', remain: 300 },
  ] }] },
  vt_tray: { id: '254', tray_type: 'TPU', tray_color: '00FF00FF' },
} };

test('reads the Ink Dispenser trays and the nozzle size from a report, and keeps them through partial reports', () => {
  const trays = readTrays(REPORT.print);
  assert.deepEqual(trays.map((t) => [t.index, t.label, t.type, t.colour, t.empty]), [
    [0, 'A1', 'PLA', '#FFFFFF', false], [1, 'A2', 'PETG', '#000000', false], [2, 'A3', '', '', true],
    [3, 'A4', 'PLA', '#FF0000', false], [254, 'Outside spool', 'TPU', '#00FF00', false]]);
  assert.equal(trays[0].remain, 80);
  assert.equal(trays[3].remain, null, 'a remain over 100 is not believed');
  assert.equal(readTrays({ mc_percent: 4 }), null);
  let s = mergeStatus({}, REPORT);
  assert.equal(s.nozzleDiameter, 0.4);
  s = mergeStatus(s, { print: { mc_percent: 5 } });
  assert.equal(s.trays.length, 5, 'a report that says nothing of the trays keeps them');
  assert.equal(readTrays({ ams: { ams: [{ id: '99', tray: [{ id: '0', tray_type: 'PLA' }] }, { id: '1', tray: [{ id: '7' }] }] } }).length, 0, 'odd unit and tray numbers are dropped');
});

test('a .3mf print carries the options the person chose, and the old defaults stay when none are given', () => {
  const plain = commandPayload('print-3mf', 1, { name: 'a.3mf' }).print;
  assert.equal(plain.bed_levelling, true); assert.equal(plain.flow_cali, false); assert.equal(plain.timelapse, false);
  assert.equal(plain.ams_mapping, undefined);
  const p = commandPayload('print-3mf', 2, { name: 'Hinge.3mf', plate: 2, levelling: false, flowCali: true, timelapse: true, useAms: true, amsMapping: [3, -1, 0] }).print;
  assert.equal(p.param, 'Metadata/plate_2.gcode');
  assert.equal(p.bed_levelling, false); assert.equal(p.bed_leveling, false);
  assert.equal(p.flow_cali, true); assert.equal(p.timelapse, true); assert.equal(p.use_ams, true);
  assert.deepEqual(p.ams_mapping, [3, -1, 0]);
  assert.equal(commandPayload('print-3mf', 3, { name: 'a.3mf', useAms: false, amsMapping: [1] }).print.ams_mapping, undefined, 'no mapping without the Ink Dispenser');
});

test('the job name becomes the file name on the printer, made safe', () => {
  assert.equal(safeRemoteName('/x/cube.3mf', 'Hinge bracket, plate 2'), 'Hinge_bracket_plate_2.3mf');
  assert.equal(safeRemoteName('/x/cube.gcode', '../../etc/passwd'), 'etc_passwd.gcode');
  assert.equal(safeRemoteName('/x/cube.gcode', 'name.3mf'), 'name.gcode', 'the real file type wins');
  assert.equal(safeRemoteName('/x/My cube.gcode', '   '), 'My_cube.gcode');
});

test('the window may ask only for known send options', () => {
  assert.deepEqual(sendOptions(null), { start: true, plate: 1, useAms: false, name: undefined, levelling: true, flowCali: false, timelapse: false, amsMapping: undefined, nozzleMapping: undefined });
  const o = sendOptions({ start: false, plate: 3, useAms: 1, name: 'x'.repeat(200), levelling: false, flowCali: 'yes', timelapse: true, amsMapping: [0, -1, 254], evil: 'rm' });
  assert.equal(o.start, false); assert.equal(o.plate, 3); assert.equal(o.useAms, true); assert.equal(o.name.length, 80);
  assert.equal(o.levelling, false); assert.equal(o.flowCali, true); assert.deepEqual(o.amsMapping, [0, -1, 254]);
  assert.equal('evil' in o, false);
  assert.equal(sendOptions({ plate: 999 }).plate, 1);
  assert.equal(sendOptions({ amsMapping: [0, 'x'] }).amsMapping, undefined);
  assert.equal(sendOptions({ amsMapping: [500] }).amsMapping, undefined);
});

test('sends a .3mf with a job name, plate, options and Ink mapping to a stand-in printer', async () => {
  const broker = fakeBroker(); const mqttPort = await listen(broker.server);
  const store = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-send-'));
  const ftp = fakeFtps(store); const ftpPort = await listen(ftp.server); await listen(ftp.data);
  const printer = new LanPrinter({ host: '127.0.0.1', serial: SERIAL, accessCode: CODE, mqttPort, ftpPort });
  try {
    await printer.connect();
    const file = path.join(store, 'src.3mf'); fs.writeFileSync(file, 'PK fake project');
    const res = await printer.sendFile(file, sendOptions({ plate: 2, name: 'Hinge set', levelling: false, flowCali: true, timelapse: true, useAms: true, amsMapping: [1, 0] }));
    assert.equal(res.name, 'Hinge_set.3mf');
    assert.equal(fs.readFileSync(path.join(store, 'Hinge_set.3mf'), 'utf8'), 'PK fake project');
    await new Promise((r) => setTimeout(r, 50));
    const last = broker.state.requests.at(-1).msg.print;
    assert.equal(last.command, 'project_file');
    assert.equal(last.param, 'Metadata/plate_2.gcode');
    assert.equal(last.subtask_name, 'Hinge_set');
    assert.equal(last.bed_levelling, false); assert.equal(last.flow_cali, true); assert.equal(last.timelapse, true);
    assert.deepEqual(last.ams_mapping, [1, 0]);
  } finally {
    printer.disconnect();
    broker.server.close(); ftp.server.close(); ftp.data.close();
  }
});

test('the Ink map follows Bambu Studio: type must match, then Ink class, then nearest colour, then extruder', () => {
  const trays = [
    { index: 0, type: 'PLA', colour: '#F5F5F5', idx: 'GFA00' },   // PLA Basic white
    { index: 1, type: 'PLA', colour: '#101010', idx: 'GFA01' },   // PLA Matte black
    { index: 2, type: 'PETG', colour: '#202020', idx: 'GFG00' },
    { index: 3, type: 'PLA-CF', colour: '#303030', idx: 'GFA50' },
  ];
  // PLA-CF black never goes to a PLA tray of the same colour, as the old colour-first guess did.
  assert.deepEqual(S.autoMap([{ slot: 1, type: 'PLA-CF', colour: '#101010' }], trays), [3]);
  // A different type never fits, whatever the colour.
  assert.deepEqual(S.autoMap([{ slot: 1, type: 'ABS', colour: '#F5F5F5' }], trays), [null]);
  // The same Ink class wins over a closer colour of another PLA.
  assert.deepEqual(S.autoMap([{ slot: 1, type: 'PLA', colour: '#111111', idx: 'GFA00' }], trays), [0]);
  // Without a class, the nearest colour wins; the closest pair over all Inks is taken first.
  assert.deepEqual(S.autoMap([{ slot: 1, type: 'PLA', colour: '#EEEEEE' }, { slot: 2, type: 'PLA', colour: '#F4F4F4' }], trays), [1, 0]);
  // A two-extruder printer: an Ink on the left extruder (map 1) only takes a tray on extruder 1.
  const dual = [{ index: 0, type: 'PLA', colour: '#FFFFFF', extruder: 0 }, { index: 4, type: 'PLA', colour: '#000000', extruder: 1 }];
  assert.deepEqual(S.autoMap([{ slot: 1, type: 'PLA', colour: '#FFFFFF', map: 1 }], dual), [4]);
  assert.deepEqual(S.autoMap([{ slot: 1, type: 'PLA', colour: '#000000', map: 2 }], dual), [0]);
});

test('the printer report names the extruder each Ink Dispenser feeds', () => {
  const trays = readTrays({ ams: { ams_exist_bits: '3', tray_exist_bits: '11', ams: [
    { id: '0', info: '1003', tray: [{ id: '0', tray_type: 'PLA', tray_color: 'FFFFFFFF' }] },
    { id: '1', info: '0103', tray: [{ id: '0', tray_type: 'PETG', tray_color: '000000FF' }] },
  ] } });
  assert.equal(trays.find((t) => t.index === 0).extruder, 0);
  assert.equal(trays.find((t) => t.index === 4).extruder, 1);
});

test('guesses each Ink a tray by type and colour, one tray each', () => {
  const trays = readTrays(REPORT.print);
  const inks = [
    { slot: 1, type: 'PLA', colour: '#FF0000' },   // same type and colour: A4
    { slot: 2, type: 'PETG', colour: '#000000' },  // A2
    { slot: 3, type: 'PLA', colour: '#123456' },   // same type, nearest colour left: A1
    { slot: 5, type: 'ABS', colour: '#ABCDEF' },   // nothing fits
  ];
  const picks = S.autoMap(inks, trays);
  assert.deepEqual(picks, [3, 1, 0, null]);
  assert.deepEqual(S.mappingArray(inks, picks), [3, 1, 0, -1, -1], 'one entry per slot, in slot order');
  assert.deepEqual(S.autoMap([{ slot: 1, type: 'PLA', colour: '' }], [{ index: 2, empty: true, type: '' }]), [null], 'an empty tray is never guessed');
  assert.equal(S.trayLabel(trays[0]), 'A1: PLA Basic, white');
  assert.equal(S.trayLabel(trays[3]), 'A4: PLA Matte, red');
  assert.equal(S.colourName('#00AE42'), 'green'); assert.equal(S.colourName('#2B2B2B'), 'black'); assert.equal(S.colourName('nope'), '');
  assert.equal(S.trayLabel(trays[2]), 'A3, empty');
});

test('a newly selected printer cannot take a quick start from another model or nozzle', () => {
  const S = require('../ui/lib/sendprint.js');
  const options = { kind: 'gcode', from: 'full', fast: true, slicedFor: 'Bambu Lab A1 0.4 nozzle' };
  const saved = { name: 'Workbench', serial: 'TESTBENCH01', model: 'A1' };
  assert.equal(S.banner({ ...options, printer: saved }).stop, false);
  const wrong = S.banner({ ...options, printer: { ...saved, model: 'H2C' } });
  assert.equal(wrong.stop, true);
  assert.match(wrong.text, /reslice/);
  assert.equal(S.banner({ ...options, printer: { ...saved, serial: '31B000000000' } }).stop, true);
  const live = status => S.banner({ ...options, connected: true, printer: { ...saved, status } }).stop;
  assert.equal(live({ nozzleDiameter: 0.4 }), true);
  assert.equal(live({ model: 'A1', nozzleDiameter: 0.4 }), false);
  assert.equal(live({ model: 'A1', nozzleDiameter: 0.6 }), true);
  assert.equal(live({ model: 'O1C', nozzleDiameter: 0.4 }), true);
  assert.equal(S.banner({ ...options, printer: saved, slicedFor: null }).stop, true);
});

test('the banner stops a send that cannot work and warns about one that may not print well', () => {
  const idle = { id: 'p', name: 'X1 Carbon', status: { state: 'IDLE', nozzleDiameter: 0.4 } };
  assert.equal(S.banner({}).stop, true);
  assert.match(S.banner({ printer: idle, connected: true, kind: null }).text, /Only \.gcode and \.3mf/);
  const busy = S.banner({ printer: { ...idle, status: { state: 'RUNNING' } }, connected: true, kind: 'gcode' });
  assert.equal(busy.stop, true); assert.match(busy.text, /X1 Carbon is printing\. Wait until it finishes, or queue this plate\./);
  const inks = [{ slot: 1 }, { slot: 2 }];
  const missing = S.banner({ printer: idle, connected: true, kind: '3mf', useAms: true, inks, picks: [0, null], trays: [{ index: 0 }] });
  assert.equal(missing.stop, true); assert.match(missing.text, /Pick a slot for one more Ink/);
  assert.equal(S.banner({ printer: idle, connected: true, kind: '3mf', useAms: false, inks, picks: [null, null], trays: [] }).stop, false, 'the outside spool needs no slots');
  assert.equal(S.banner({ printer: idle, connected: false, kind: '3mf', useAms: true, inks, picks: null, trays: [] }).stop, false, 'Send connects first');
  const noz = S.banner({ printer: idle, connected: true, kind: 'gcode', nozzleFile: 0.6 });
  // Bambu Studio turns Send off when the sliced size and the mounted one differ.
  assert.equal(noz.tone, 'danger'); assert.equal(noz.stop, true); assert.match(noz.text, /sliced for 0\.6 mm, and X1 Carbon has 0\.4 mm/);
  assert.equal(S.banner({ printer: idle, connected: true, kind: 'gcode', from: 'walls-only' }).tone, 'warn');
  assert.equal(S.banner({ printer: idle, connected: true, kind: 'gcode' }).text, 'Ready to send to X1 Carbon.');
  assert.equal(S.banner({ printer: idle, connected: false, kind: 'gcode' }).text, 'Send connects to X1 Carbon first, then uploads.');
});

test('says what happens before the print and after it is sent', () => {
  assert.equal(S.plan({ kind: '3mf', levelling: true, flowCali: true }), 'Bed levelling and flow calibration run first. The print starts when the upload finishes.');
  assert.equal(S.plan({ kind: '3mf', levelling: false, timelapse: true }), 'The print starts when the upload finishes, and the chamber camera records a timelapse.');
  assert.match(S.plan({ kind: 'gcode' }), /runs as it is/);
  assert.match(S.plan({ kind: '3mf', start: false }), /Nothing starts/);
  assert.match(S.sentNote({ kind: '3mf', start: true, levelling: true }), /^Bed levelling runs first/);
  assert.match(S.sentNote({ kind: 'gcode', start: false }), /Start it from the printer screen/);
  assert.equal(S.fmtTime(8040), '2 h 14 min'); assert.equal(S.fmtTime(2280), '38 min'); assert.equal(S.fmtTime(0), '');
  assert.equal(S.fmtBytes(4404019), '4.2 MB');
  assert.equal(S.printerLine({ name: 'P1S', status: { state: 'RUNNING' } }, true).label, 'P1S (printing)');
  assert.equal(S.printerLine({ name: 'P1S', status: { state: 'IDLE' } }, false).label, 'P1S (not connected)');
  assert.equal(S.kindOf('C:\\a\\b.3MF'), '3mf'); assert.equal(S.kindOf('a.stl'), null);
});

test('the window: Print plate and Device open Send print, which sends, queues and reports through Problems', () => {
  const html = ui('index.html');
  const order = (f) => html.indexOf(`src="${f}"`);
  assert.ok(order('lib/sendprint.js') > 0 && order('lib/sendprint.js') < order('sendprint.js'));
  assert.ok(order('sendprint.js') > order('doorcards.js'), 'Queue is offered once the door cards have loaded');
  assert.ok(!html.includes('id="d-start"'), 'Start printing after upload moved into Send print');
  const send = ui('sendprint.js');
  for (const id of ['sp-printer', 'sp-job', 'sp-level', 'sp-flow', 'sp-lapse', 'sp-ams', 'sp-start', 'sp-queue', 'sp-send']) assert.ok(send.includes(`'${id}'`), id);
  assert.match(send, /'Start printing after upload'/);
  assert.match(send, /id: 'sp-send', 'data-g': 'cta'/, 'Send shines');
  assert.match(send, /report\('send-failed'/);
  assert.match(send, /dev\.connect\(p\.id[,)]/, 'Send connects through the Device page');
  assert.match(send, /'Back to Prepare'/); assert.match(send, /'Watch on Device'/);
  assert.match(ui('doorcards.js'), /ui\.doorQueue = \{/);
  assert.match(ui('device.js'), /ui\.device = \{/);
  assert.match(ui('previewpage.js'), /summary, state:/);
});

test('Escape in an open list closes only the list, not the window under it', () => {
  const kit = ui('kit.js');
  assert.match(kit, /if \(e\.key === 'Escape' && openPop\) \{ e\.stopImmediatePropagation\(\);/);
  assert.ok(kit.indexOf("if (e.key === 'Escape' && openPop)") < kit.indexOf('function dialog('), 'the list listener is added first, so it runs first');
});

test('the Ink Dispenser card reads humidity and sums up the slots', () => {
  const { readTrays } = require('../printer/bambu-lan.cjs');
  const S = require('../ui/lib/sendprint.js');
  const trays = readTrays({ ams: { ams: [{ id: '0', humidity_raw: '18', tray: [
    { id: '0', tray_type: 'PLA', tray_color: '00AE42FF', tray_sub_brands: 'PLA Basic', remain: 72 },
    { id: '1', tray_type: 'PETG', tray_color: '2B2B2BFF', remain: 9 },
    { id: '2' }, { id: '3', tray_type: 'PLA', tray_color: 'F4F4F4FF', remain: -1 }] }] },
    vt_tray: { id: '254', tray_type: 'TPU', tray_color: 'D02828FF' } });
  assert.equal(trays[0].humidity, 18);
  assert.equal(trays[4].label, 'Outside spool');
  assert.equal(readTrays({ ams: { ams: [{ id: '0', humidity: '4', tray: [{ id: '0' }] }] } })[0].humidity, null);
  assert.equal(readTrays({ ams: { ams: [{ id: '0', humidity_raw: '', tray: [{ id: '0' }] }] } })[0].humidity, null);
  const v = S.dispenser(trays);
  assert.equal(v.chip, '3 of 4 slots loaded');
  assert.equal(v.air, 'Humidity 18 %, dry.');
  assert.equal(v.damp, false);
  assert.match(v.note, /^One Ink Dispenser, plus the outside spool\./);
  assert.equal(v.rows.length, 5);
  assert.equal(v.rows[0].title, 'PLA Basic, green');
  assert.equal(v.rows[0].remain, 72);
  assert.equal(v.rows[2].title, 'Empty');
  assert.equal(v.rows[3].remain, null);
  assert.match(v.rows[1].search, /PETG/);
  const wet = S.dispenser(trays.map((t) => ({ ...t, humidity: t.index === 254 ? null : 55 })));
  assert.equal(wet.damp, true);
  assert.match(wet.air, /damp/);
  const none = S.dispenser([]);
  assert.equal(none.chip, 'None found');
  assert.equal(none.note, 'This printer reports no Ink Dispenser.');
  assert.equal(S.dispenser([{ index: 0, unit: 0, label: 'A1', type: 'PLA', colour: '#FFFFFF' }]).air, 'The printer does not report the humidity inside.');
});

test('the Device page shows the Ink Dispenser card for a connected printer', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '../ui/index.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '../ui/device.js'), 'utf8');
  for (const id of ['card-dispenser', 'dis-chip', 'dis-air', 'dis-search', 'dis-slots', 'dis-note']) assert.equal(html.split(`id="${id}"`).length, 2, id);
  assert.match(html, /<h2 id="dis-title">Ink Dispenser<\/h2>/);
  assert.match(js, /function renderDispenser\(\)/);
  assert.match(js, /BsgSend\.dispenser\(/);
  assert.match(js, /No slot matches this search\./);
});
