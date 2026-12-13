// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { registerPrinterIpc } = require('../printer/ipc.cjs');
const { mergeStatus } = require('../printer/bambu-lan.cjs');
const farm = require('../ui/lib/farm.js');
const send = require('../ui/lib/sendprint.js');

test('H2C uses one serial prefix, two firmware identifiers and a manual choice', () => {
  for (const id of ['O1C', 'O1C2']) {
    assert.equal(farm.modelOf(id), 'H2C');
    const status = mergeStatus({}, { print: { model_id: id } });
    assert.equal(mergeStatus(status, { print: { gcode_state: 'IDLE' } }).model, 'H2C');
    const p = { name: 'Workshop', serial: 'UNKNOWN1', status };
    assert.equal(farm.row(p, true).model, 'H2C');
    assert.match(send.printerLine(p, true).label, /Workshop, H2C/);
  }
  assert.equal(farm.modelOf('31b00001'), 'H2C');
  assert.equal(farm.modelOf('O1C2FAKE'), 'Other model');
  assert.equal(farm.row({ serial: 'UNKNOWN1', model: 'H2C' }, false).model, 'H2C');
});

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glass-add-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const handlers = {};
  const emitted = [];
  const localCodes = new Map();
  const store = {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (value) => {
      const opaque = require('node:crypto').randomBytes(24);
      localCodes.set(opaque.toString('hex'), value);
      return opaque;
    },
    decryptStringAsync: async (opaque) => localCodes.get(opaque.toString('hex')),
  };
  registerPrinterIpc({
    ipcMain: { handle: (key, fn) => { handlers[key] = fn; } },
    app: { getPath: () => dir, on: () => {} }, safeStorage: store,
    getWin: () => ({ isDestroyed: () => false, webContents: { send: (...args) => emitted.push(args) } }),
  });
  const add = (input = {}) => handlers['printer:add'](null, { host: '192.0.2.1', serial: '31B00001', accessCode: 'TEST0001', ...input });
  return { add, store, handlers, emitted, list: handlers['printer:list'], file: path.join(dir, 'printers.json') };
}

test('concurrent saves keep one record per serial, the previous trust and the other printers', async (t) => {
  const { add, list, file } = setup(t);
  const saved = await add();
  assert.equal(saved.printer.model, 'H2C');
  const [record] = JSON.parse(fs.readFileSync(file));
  record.fingerprint = 'fixture';
  fs.writeFileSync(file, JSON.stringify([record]));
  const results = await Promise.all([add({ serial: '31b00001', host: '192.0.2.2' }),
    add({ serial: 'TEST0002', model: 'H2C' }), add({ serial: 'TEST0002', model: 'H2C' }), add({ serial: 'TEST0003' })]);
  assert.equal(results[0].ok, false);
  assert.match(results[0].errors[0], /already saved/);
  assert.equal(results.filter((r) => r.ok).length, 2);
  assert.deepEqual(JSON.parse(fs.readFileSync(file))[0], record);
  assert.equal(list().length, 3);
  assert.equal(list().find((p) => p.serial === 'TEST0002').model, 'H2C');
  assert.ok(list().every((p) => !('code' in p) && !('accessCode' in p) && !('fingerprint' in p)));
  assert.ok(!fs.readFileSync(file, 'utf8').includes('TEST0001'));
});

test('invalid input, unavailable encryption and an unreadable list never replace data', async (t) => {
  const { add, file, store } = setup(t);
  for (const input of [{ model: 'invented' }, { host: 'x' }, { serial: '' }, { accessCode: '' }]) assert.equal((await add(input)).ok, false);
  store.isAsyncEncryptionAvailable = async () => false;
  assert.equal((await add()).ok, false);
  assert.ok(!fs.existsSync(file));
  store.isAsyncEncryptionAvailable = async () => true;
  fs.writeFileSync(file, 'damaged');
  assert.equal((await add()).ok, false);
  assert.equal(fs.readFileSync(file, 'utf8'), 'damaged');
});

test('removing and adding the same serial invalidates a pending connection before it can reach the network', async (t) => {
  const { add, store, handlers, list } = setup(t);
  const { printer } = await add();
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const decrypt = store.decryptStringAsync;
  store.decryptStringAsync = () => { entered.resolve(); return release.promise; };
  const { LanPrinter } = require('../printer/bambu-lan.cjs');
  const connect = t.mock.method(LanPrinter.prototype, 'connect', async () => {});
  const pending = handlers['printer:connect'](null, printer.id);
  await entered.promise;
  assert.equal(handlers['printer:remove'](null, printer.id).ok, true);
  store.decryptStringAsync = decrypt;
  assert.equal((await add({ name: 'Replacement' })).ok, true);
  release.resolve('fixture');
  assert.equal((await pending).ok, false);
  assert.equal(connect.mock.callCount(), 0);
  assert.equal(list()[0].name, 'Replacement');
  assert.equal(list()[0].trusted, false);
  assert.equal(list()[0].status.state, 'OFFLINE');
});

test('a stale MQTT rejection and callbacks cannot affect a newer connection', async (t) => {
  const { add, store, handlers, emitted, list } = setup(t);
  const { printer } = await add();
  store.decryptStringAsync = async () => 'fixture';
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  let old;
  let active;
  const { LanPrinter } = require('../printer/bambu-lan.cjs');
  t.mock.method(LanPrinter.prototype, 'connect', async function () {
    if (!old) {
      old = this;
      entered.resolve();
      await release.promise;
    } else active = this;
  });
  const pending = handlers['printer:connect'](null, printer.id);
  await entered.promise;
  const joined = await handlers['printer:connect'](null, printer.id);
  assert.equal(joined.ok, true);
  assert.match(joined.binding, /^[0-9a-f-]{36}$/);
  assert.match(joined.connection, /^[0-9a-f-]{36}$/);
  active.status = { state: 'IDLE' };
  // A stale peer check throws, which stops that TLS handshake; it never saves a fingerprint.
  assert.throws(() => old.emit('trusted', 'old fingerprint'), /saved printer changed/);
  old.emit('status', { state: 'RUNNING' });
  old.emit('error', new Error('old connection'));
  old.emit('close');
  release.reject(new Error('old transport closed'));
  assert.deepEqual(await pending, { ok: false, error: 'The connection was cancelled.' });
  assert.equal(emitted.length, 0);
  assert.equal(list()[0].trusted, false);
  assert.equal(list()[0].status.state, 'IDLE');
});

test('Quick add is inline, localized and has no network or upload action', () => {
  const source = fs.readFileSync(path.join(__dirname, '../ui/sendprint.js'), 'utf8');
  const words = require('../ui/i18n/yue-HK.json').strings;
  const form = source.slice(source.indexOf('function openAdd()'), source.indexOf('function renderJob()'));
  assert.match(source, /id: 'sp-add-printer'.*is-tonal/);
  assert.match(source, /Kit\.icon\('plus', 20\),\s*el\('span', \{ text: text\('Quick add printer', '快速加入打印機'\) \}\)/);
  assert.match(source, /printerNote\.hidden = !p/);
  assert.match(source, /printerSel\), addBtn, retryList\), printerNote, addPanel/);
  assert.match(form, /dev\.useForm/);
  assert.match(form, /choose\(added\.id, list\)/);
  const choose = source.slice(source.indexOf('function choose(id, list)'), source.indexOf('function choose(id, list)') + 400);
  assert.match(choose, /st\.printerId = id;\s*lastPrinter = printer\(\)/);
  assert.match(choose, /fillPrinters\(\)/);
  assert.match(form, /e\.stopImmediatePropagation/);
  assert.doesNotMatch(form, /Kit\.dialog|\.send\(|\.connect\(|\.queue\(/);
  for (const text of ['Quick add printer', 'Detect automatically', 'Printer model', 'Printer saved and selected. Review the job before sending.']) {
    assert.match(words[text], /[㐀-鿿]/);
  }
});

test('a pending save locks dismissal until the shared Device form reports success or an error', () => {
  const device = fs.readFileSync(path.join(__dirname, '../ui/device.js'), 'utf8');
  const send = fs.readFileSync(path.join(__dirname, '../ui/sendprint.js'), 'utf8');
  const submit = device.slice(device.indexOf("addForm.addEventListener('submit'"), device.indexOf('async function connect(id)'));
  assert.match(submit, /owner\.saving\) return/);
  assert.match(submit, /owner\.setSaving\(true\)[\s\S]*await api\.add[\s\S]*finally[\s\S]*owner\.setSaving\(false\)/);
  assert.match(submit, /editor === owner && addForm\.isConnected/);
  assert.match(device, /addForm\.setAttribute\('aria-busy', String\(saving\)\)/);
  assert.match(device, /active\?\.saving && event\.key === 'Escape'/);
  assert.match(device, /role: 'alert'/);
  assert.match(send, /if \(!editor \|\| editor\.saving\) return/);
  assert.match(send, /\[cancelAdd, cancelBtn, closeBtn, addBtn, melody\][\s\S]*button\.disabled = saving/);
  assert.match(send, /\}, savingPrinter\)/);
});

test('desktop secure storage verifies the keychain round trip before publishing a private record', async (t) => {
  const { add, handlers, file, store } = setup(t);
  const originalDecrypt = store.decryptStringAsync;
  store.decryptStringAsync = async () => null;
  assert.equal((await add()).ok, false);
  assert.equal(fs.existsSync(file), false);

  store.decryptStringAsync = originalDecrypt;
  const realRead = fs.readFileSync;
  let published = false;
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (source, target) => {
    rename(source, target);
    if (target === file) published = true;
  });
  const read = t.mock.method(fs, 'readFileSync', (name, ...args) => {
    if (name === file && published) throw new Error('Internal read-back detail');
    return realRead(name, ...args);
  });
  const unavailable = await add();
  assert.equal(unavailable.ok, false);
  assert.equal(JSON.stringify(unavailable).includes('Internal read-back detail'), false);
  read.mock.restore();
  assert.equal(handlers['printer:list']().length, 1);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test('desktop removal failure keeps the prior disk record and the active connection', async (t) => {
  const { add, file, handlers } = setup(t);
  const { printer } = await add();
  const { LanPrinter } = require('../printer/bambu-lan.cjs');
  t.mock.method(LanPrinter.prototype, 'connect', async function () { this.status = { state: 'IDLE' }; });
  const disconnected = t.mock.method(LanPrinter.prototype, 'disconnect', () => {});
  assert.equal((await handlers['printer:connect'](null, printer.id)).ok, true);
  const before = fs.readFileSync(file);
  const rename = fs.renameSync;
  const inaccessible = t.mock.method(fs, 'renameSync', (temporary, destination) => {
    if (destination === file) throw new Error('Internal filesystem detail');
    return rename(temporary, destination);
  });
  const refused = handlers['printer:remove'](null, printer.id);
  assert.equal(refused.ok, false);
  assert.equal(JSON.stringify(refused).includes('Internal filesystem detail'), false);
  assert.equal(disconnected.mock.callCount(), 0);
  assert.equal(handlers['printer:list']()[0].status.state, 'IDLE');
  assert.equal(fs.readFileSync(file).equals(before), true);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['printers.json']);
  inaccessible.mock.restore();
  assert.equal(handlers['printer:remove'](null, printer.id).ok, true);
  assert.equal(disconnected.mock.callCount(), 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), []);
});

test('a damaged desktop list is an explicit bounded error, never a confirmed empty list or removal', async (t) => {
  const { file, handlers } = setup(t);
  const damaged = 'An internal file path in invalid JSON';
  fs.writeFileSync(file, damaged);
  assert.throws(() => handlers['printer:list'](), { message: 'Saved printers could not be read. Check secure storage and try again.' });
  assert.equal(handlers['printer:remove'](null, '31B00001').ok, false);
  assert.equal((await handlers['printer:connect'](null, '31B00001')).ok, false);
  assert.equal(fs.readFileSync(file, 'utf8') === damaged, true);
});
