// The Test machines page: VirtualBox machines listed with groups and pins, a throwaway machine made
// from a picked and checked ISO, throwaway machines going back to their clean snapshot when shut down,
// machines made elsewhere left alone, VMware machines written as files, and the domain controller's
// scripts and health checks. Everything runs against a stand-in VBoxManage; nothing real is started.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
require('../ui/lib/testvm-core.js');
const T = require('../testvm.cjs');

const FAKE = path.join(__dirname, 'fixtures', 'fake-vbox.cjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-testvm-'));

// The stand-in reads its folder and switches from the environment, so each test sets its own.
function withFake(over = {}) {
  const dir = tmp();
  const keep = {};
  const set = { FAKE_VBOX_DIR: path.join(dir, 'vbox'), FAKE_VBOX_SEED: '1', FAKE_VBOX_HEALTH: '', ...over };
  for (const [k, v] of Object.entries(set)) { keep[k] = process.env[k]; process.env[k] = v; }
  const restore = () => { for (const [k, v] of Object.entries(keep)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
  return { dir, restore, vbox: T.makeVbox(T.asTool(FAKE), { pollMs: 5, waitMs: 20000 }) };
}

// A pretend Electron: handlers kept by channel, sends recorded.
function fakeElectron(dir) {
  const handlers = {}; const sent = [];
  return {
    handlers, sent,
    call: (ch, ...a) => handlers[ch]({}, ...a),
    deps: {
      ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; } },
      dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
      shell: { openPath: () => '' },
      app: { getPath: (k) => path.join(dir, k) },
      getWin: () => ({ isDestroyed: () => false, webContents: { send: (ch, v) => sent.push([ch, v]) } }),
    },
  };
}

test('machinereadable output is read with its quotes taken off', () => {
  const i = T.parseInfo('name="Win11 test"\nUUID="abc"\nVMState="running"\ncpus=4\nSnapshotName="clean"\nSnapshotName-1="later"\n');
  assert.equal(i.name, 'Win11 test');
  assert.equal(i.VMState, 'running');
  assert.equal(i.cpus, '4');
  assert.equal(i['SnapshotName-1'], 'later');
});

test('the list shows every machine, marks the ones this app made, and reads their state', async () => {
  const f = withFake();
  try {
    const list = await f.vbox.list();
    assert.equal(list.length, 6);
    const by = Object.fromEntries(list.map((m) => [m.name, m]));
    assert.equal(by['Win11 clean install'].state, 'running');
    assert.equal(by['Win11 clean install'].throwaway, true);
    assert.equal(by['Win11 clean install'].clean, true);
    assert.equal(by['lab-dc01'].throwaway, false);
    assert.equal(by['lab-dc01'].memGb, 4);
    assert.equal(by['Old Windows 7 box'].mine, false);
    assert.match(await f.vbox.version(), /^7\./);
  } finally { f.restore(); }
});

test('a machine made elsewhere is never started, reverted or deleted', async () => {
  const f = withFake();
  try {
    const old = (await f.vbox.list()).find((m) => m.name === 'Old Windows 7 box');
    for (const what of ['start', 'revert', 'remove']) {
      await assert.rejects(f.vbox[what](old.id), /was not made by this app, so it is left alone/);
    }
    assert.ok((await f.vbox.list()).some((m) => m.name === 'Old Windows 7 box'));
  } finally { f.restore(); }
});

test('a throwaway machine goes back to its clean snapshot when it shuts down', async () => {
  const f = withFake();
  try {
    const m = (await f.vbox.list()).find((x) => x.name === 'Win11 clean install');
    const after = await f.vbox.shutdown(m.id);
    assert.equal(after.state, 'poweroff');
    const saved = JSON.parse(fs.readFileSync(path.join(process.env.FAKE_VBOX_DIR, 'state.json'), 'utf8'));
    assert.equal(saved.vms.find((v) => v.name === 'Win11 clean install').restored, 1);
    const kept = (await f.vbox.list()).find((x) => x.name === 'lab-dc01');
    await f.vbox.shutdown(kept.id);
    const again = JSON.parse(fs.readFileSync(path.join(process.env.FAKE_VBOX_DIR, 'state.json'), 'utf8'));
    assert.equal(again.vms.find((v) => v.name === 'lab-dc01').restored, undefined, 'a kept machine is not reverted');
  } finally { f.restore(); }
});

test('a new machine is made, installed, checked and snapshotted, and the password file is gone after', async () => {
  const f = withFake();
  try {
    const iso = path.join(f.dir, 'Win11_24H2.iso');
    fs.writeFileSync(iso, crypto.randomBytes(4096));
    const steps = [];
    const m = await f.vbox.create({ name: 'Win11 smoke', guest: 'win11', cpu: 4, memGb: 8, diskGb: 64, throwaway: true, iso, password: 'correct horse', folder: path.join(f.dir, 'machines') }, (s) => steps.push(s));
    assert.equal(m.name, 'Win11 smoke');
    assert.equal(m.mine, true);
    assert.equal(m.throwaway, true);
    assert.equal(m.clean, true);
    assert.equal(m.state, 'poweroff');
    assert.match(m.ip, /^10\.0\.2\./);
    assert.ok(m.tools);
    for (let n = 0; n < T.CREATE_STEPS.length; n++) assert.ok(steps.some((s) => s.n === n && s.state === 'done'), `step ${n} done`);
    assert.ok(fs.existsSync(path.join(f.dir, 'machines', 'Win11-smoke', 'Win11 smoke.vdi')));
    const left = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('bsg-tvm-pw-'));
    for (const n of left) assert.equal(fs.readdirSync(path.join(os.tmpdir(), n)).length, 0, 'no password left on disk');
    assert.ok(!fs.readFileSync(path.join(process.env.FAKE_VBOX_DIR, 'state.json'), 'utf8').includes('correct horse'), 'the password is not handed over on the command line');
    await f.vbox.remove(m.id);
    assert.ok(!(await f.vbox.list()).some((x) => x.name === 'Win11 smoke'));
  } finally { f.restore(); }
});

test('health checks pass, and a failing run names the check that failed', async () => {
  assert.deepEqual(T.healthFrom(0, ['All health checks pass.']).map((c) => c.ok), [true, true, true, true]);
  assert.deepEqual(T.healthFrom(1, ['SYSVOL share missing']).map((c) => c.ok), [true, false, true, true]);
  assert.deepEqual(T.healthFrom(1, ['something else']).map((c) => c.ok), [false, true, true, true]);
  const f = withFake({ FAKE_VBOX_HEALTH: 'fail' });
  try {
    const dc = (await f.vbox.list()).find((m) => m.name === 'lab-dc01');
    const s = globalThis.BSG_VM.dcScripts('lab.local');
    const r = await f.vbox.runPs(dc.id, s.files[1].text, { user: 'tester', password: 'pw-for-test' });
    assert.notEqual(r.code, 0);
    assert.equal(T.healthFrom(r.code, r.lines)[1].ok, false);
  } finally { f.restore(); }
});

test('through the app: create checks the ISO first, VMware is written as files, and groups and pins are kept', async () => {
  const f = withFake();
  const e = fakeElectron(f.dir);
  try {
    T.registerTestvmIpc({ ...e.deps, env: { BSG_VBOX: FAKE, BSG_TVM_HOME: path.join(f.dir, 'home') }, pollMs: 5 });
    const s = await e.call('tvm:state');
    assert.equal(s.providers.virtualbox.found, true);
    assert.equal(s.machines.length, 6);
    const old = s.machines.find((m) => m.name === 'Old Windows 7 box');
    assert.equal(old.group, 'other');
    assert.equal(s.machines.find((m) => m.name === 'lab-dc01').group, 'domain');
    assert.equal(s.machines.find((m) => m.name === 'Ubuntu desktop smoke').group, 'linux');

    const win = s.machines.find((m) => m.name === 'Win11 clean install');
    await e.call('tvm:mark', win.id, { pinned: true, group: 'domain', evil: 1 });
    const s2 = await e.call('tvm:state');
    const w2 = s2.machines.find((m) => m.id === win.id);
    assert.equal(w2.pinned, true);
    assert.equal(w2.group, 'domain');

    const iso = path.join(f.dir, 'Server.iso');
    fs.writeFileSync(iso, Buffer.from('not really an ISO'));
    const base = { provider: 'virtualbox', name: 'Server smoke', guest: 'srv2025', cpu: 2, memGb: 4, diskGb: 48, throwaway: false, iso, password: 'longenough1' };
    assert.match((await e.call('tvm:create', { ...base, isoSha: 'x', matched: true })).error, /Pick the install ISO first/);
    const picked = await e.call('tvm:pick-iso', iso);
    assert.equal(picked.sha256, crypto.createHash('sha256').update(fs.readFileSync(iso)).digest('hex'));
    assert.ok(e.sent.some(([ch]) => ch === 'tvm:hash'));
    assert.match((await e.call('tvm:create', { ...base, isoSha: picked.sha256, matched: false })).error, /Compare the ISO/);
    assert.match((await e.call('tvm:create', { ...base, isoSha: picked.sha256, matched: true, password: 'short' })).error, /at least 8/);
    assert.match((await e.call('tvm:create', { ...base, name: 'lab-dc01', isoSha: picked.sha256, matched: true })).error, /./);
    const made = await e.call('tvm:create', { ...base, isoSha: picked.sha256, matched: true });
    assert.equal(made.ok, true, made.error);
    assert.equal(made.machine.clean, true);
    assert.ok(e.sent.some(([ch, v]) => ch === 'tvm:step' && v.n === 4 && v.state === 'done'));

    const vw = await e.call('tvm:create', { provider: 'vmware', name: 'Win11 vmware', guest: 'win11', cpu: 4, memGb: 8, diskGb: 64, throwaway: true });
    assert.equal(vw.ok, true, vw.error);
    assert.ok(vw.written.some((p) => p.endsWith('.vmx')));
    for (const p of vw.written) assert.ok(fs.existsSync(p));
    const s3 = await e.call('tvm:state');
    const v3 = s3.machines.find((m) => m.name === 'Win11 vmware');
    assert.equal(v3.provider, 'vmware');
    assert.equal(v3.state, 'written');
    assert.match((await e.call('tvm:action', v3.id, 'start')).error, /VMware Workstation is not installed/);

    const del = await e.call('tvm:action', old.id, 'delete');
    assert.equal(del.ok, false);
    const dcs = await e.call('tvm:dc-save', 'lab.local');
    assert.deepEqual(dcs.files.sort(), ['dc-health.ps1', 'promote-dc.ps1']);
    assert.equal((await e.call('tvm:dc-save', 'not a domain!')).ok, false);
    const dc = s3.machines.find((m) => m.name === 'lab-dc01');
    const h = await e.call('tvm:dc-health', dc.id, 'lab.local', { user: 'tester', password: 'pw-for-test' });
    assert.equal(h.ok, true, h.error);
    assert.equal(h.pass, true);
  } finally { f.restore(); }
});

test('the page is wired in, and the app copy of the machine rules matches the website', () => {
  const ui = path.join(__dirname, '..', 'ui');
  const read = (p) => fs.readFileSync(path.join(ui, p), 'utf8');
  assert.match(read('index.html'), /id="ws-testvm"/);
  assert.match(read('index.html'), /lib\/testvm-core\.js[\s\S]*testvm\.js/);
  assert.match(read('shell.js'), /'extensions', 'testvm'[,\]]/);
  assert.match(read('workspacetabs.js'), /'extensions', 'testvm'[,\]]/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'preload.cjs'), 'utf8'), /testvm: \{/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8'), /registerTestvmIpc\(/);
  const strip = (s) => s.replace(/^(\/\/.*\n)+/, '');
  const site = path.join(__dirname, '..', '..', 'site', 'src', 'testvm-core.js');
  if (fs.existsSync(site)) assert.equal(strip(read('lib/testvm-core.js')), strip(fs.readFileSync(site, 'utf8')));
});
