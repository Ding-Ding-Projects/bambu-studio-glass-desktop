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
const A = require('../testvm-auto.cjs');

const FAKE = path.join(__dirname, 'fixtures', 'fake-vbox.cjs');
const FAKE_VMW = path.join(__dirname, 'fixtures', 'fake-vmware.cjs');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
// A pretend system key store: reversible, but never the plain text.
const fakeSafe = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(`sealed:${Buffer.from(s).toString('hex').split('').reverse().join('')}`), decryptString: (b) => Buffer.from(String(b).slice(7).split('').reverse().join(''), 'hex').toString() };
// The publishers' folders, laid out host first as BSG_TVM_MEDIA_BASE wants them.
function publishers(dir, { ubuntuBad = false } = {}) {
  const base = path.join(dir, 'publishers');
  const ub = path.join(base, 'releases.ubuntu.com', '24.04');
  fs.mkdirSync(ub, { recursive: true });
  const iso = crypto.randomBytes(3000);
  fs.writeFileSync(path.join(ub, 'ubuntu-24.04.3-desktop-amd64.iso'), iso);
  fs.writeFileSync(path.join(ub, 'SHA256SUMS'), [
    `${'1'.repeat(64)} *ubuntu-24.04.2-desktop-amd64.iso`,
    `${ubuntuBad ? '2'.repeat(64) : sha(iso)} *ubuntu-24.04.3-desktop-amd64.iso`,
    `${'3'.repeat(64)} *ubuntu-24.04.3-live-server-amd64.iso`, ''].join('\n'));
  const vb = path.join(base, 'download.virtualbox.org', 'virtualbox');
  fs.mkdirSync(path.join(vb, '7.1.4'), { recursive: true });
  fs.writeFileSync(path.join(vb, 'LATEST-STABLE.TXT'), '7.1.4\n');
  const inst = crypto.randomBytes(2000);
  fs.writeFileSync(path.join(vb, '7.1.4', 'VirtualBox-7.1.4-165100-Win.exe'), inst);
  fs.writeFileSync(path.join(vb, '7.1.4', 'SHA256SUMS'), `${sha(inst)} *VirtualBox-7.1.4-165100-Win.exe\n${'4'.repeat(64)} *VirtualBox-7.1.4-165100-macOSArm64.dmg\n`);
  return base;
}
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
      shell: { openPath: (p) => { sent.push(['openPath', p]); return ''; }, openExternal: (u) => sent.push(['openExternal', u]) },
      safeStorage: fakeSafe,
      clipboard: { text: '', writeText(t) { this.text = t; }, readText() { return this.text; } },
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
    // Step 0, the install media, belongs to the caller.
    for (let n = 1; n < T.CREATE_STEPS.length; n++) assert.ok(steps.some((s) => s.n === n && s.state === 'done'), `step ${n} done`);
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
    T.registerTestvmIpc({ ...e.deps, env: { BSG_VBOX: FAKE, BSG_TVM_HOME: path.join(f.dir, 'home'), BSG_TVM_DOWNLOADS: path.join(f.dir, 'Downloads'), BSG_TVM_MEDIA_BASE: publishers(f.dir) }, pollMs: 5 });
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

    // A Windows guest: the licence is the person's, the ISO is their download, found in Downloads and
    // checked against the SHA-256 they paste from Microsoft's page.
    const base = { provider: 'virtualbox', name: 'Server smoke', guest: 'srv2025', cpu: 2, memGb: 4, diskGb: 48, throwaway: false };
    assert.match((await e.call('tvm:create', base)).error, /licence terms for Windows Server 2025 Desktop first/);
    assert.match((await e.call('tvm:create', { ...base, licence: true })).error, /Download the ISO from microsoft\.com first/);
    assert.equal((await e.call('tvm:media', 'srv2025')).media.state, 'yours');
    const dl = path.join(f.dir, 'Downloads');
    fs.mkdirSync(dl, { recursive: true });
    const iso = path.join(dl, '26100.1742.240906-0331.ge_release_svc_refresh_SERVER_EVAL_x64FRE_en-us.iso');
    fs.writeFileSync(iso, Buffer.from('not really an ISO'));
    const seen = (await e.call('tvm:media', 'srv2025')).media;
    assert.equal(seen.state, 'check');
    assert.equal(seen.sha256, sha(fs.readFileSync(iso)));
    assert.equal((await e.call('tvm:media-expect', 'srv2025', 'nope')).ok, false);
    assert.equal((await e.call('tvm:media-expect', 'srv2025', '0'.repeat(64))).media.mismatch, true);
    assert.match((await e.call('tvm:create', { ...base, licence: true })).error, /Paste the SHA-256 microsoft\.com lists/);
    const ready = (await e.call('tvm:media-expect', 'srv2025', seen.sha256.toUpperCase())).media;
    assert.equal(ready.state, 'ready');
    const picked = await e.call('tvm:pick-iso', iso, 'srv2025');
    assert.equal(picked.match, true);
    assert.match((await e.call('tvm:create', { ...base, licence: true, name: 'lab-dc01' })).error, /./);
    const made = await e.call('tvm:create', { ...base, licence: true });
    assert.equal(made.ok, true, made.error);
    assert.equal(made.machine.clean, true);
    assert.equal(made.why, 'Domain lab');
    assert.ok(e.sent.some(([ch, v]) => ch === 'tvm:step' && v.n === 0 && v.state === 'done'));
    assert.ok(e.sent.some(([ch, v]) => ch === 'tvm:step' && v.n === 5 && v.state === 'done'));
    // The password was made here, sealed, never handed over in plain words, and can be copied.
    const kept = fs.readFileSync(path.join(f.dir, 'userData', 'testvm.json'), 'utf8');
    const cp = await e.call('tvm:copy-password', made.machine.id);
    assert.equal(cp.ok, true, cp.error);
    assert.equal(cp.user, 'tester');
    const pw = e.deps.clipboard.text;
    assert.match(pw, /^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)(?=.*[#%+=?@]).{20}$/);
    assert.ok(!kept.includes(pw), 'the password is sealed in the settings file');
    assert.ok(!fs.readFileSync(path.join(process.env.FAKE_VBOX_DIR, 'state.json'), 'utf8').includes(pw));
    assert.equal((await e.call('tvm:state')).machines.find((m) => m.id === made.machine.id).hasCred, true);
    assert.equal((await e.call('tvm:copy-password', old.id)).ok, false);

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

test('a Linux guest: the image is fetched from its publisher and checked against its SHA-256 list', async () => {
  const f = withFake({ FAKE_VBOX_SEED: '' });
  const e = fakeElectron(f.dir);
  try {
    const home = path.join(f.dir, 'home');
    T.registerTestvmIpc({ ...e.deps, env: { BSG_VBOX: FAKE, BSG_TVM_HOME: home, BSG_TVM_DOWNLOADS: path.join(f.dir, 'Downloads'), BSG_TVM_MEDIA_BASE: publishers(f.dir) }, pollMs: 5 });
    const m0 = (await e.call('tvm:media', 'ubuntu')).media;
    assert.equal(m0.state, 'auto');
    assert.equal(m0.name, 'ubuntu-24.04.3-desktop-amd64.iso', 'the newest image in the list');
    const made = await e.call('tvm:create', { provider: 'virtualbox', name: 'Ubuntu smoke', guest: 'ubuntu', cpu: 2, memGb: 4, diskGb: 32, throwaway: true });
    assert.equal(made.ok, true, made.error);
    assert.equal(made.media, 'ubuntu-24.04.3-desktop-amd64.iso');
    assert.equal(made.why, 'Linux targets');
    assert.ok(fs.existsSync(path.join(home, 'Test machines', 'Install media', 'ubuntu-24.04.3-desktop-amd64.iso')));
    assert.ok(e.sent.some(([ch, v]) => ch === 'tvm:step' && v.n === 0 && /Downloading/.test(v.text)));
    assert.equal((await e.call('tvm:media', 'ubuntu')).media.state, 'ready');
  } finally { f.restore(); }
  const g = withFake({ FAKE_VBOX_SEED: '' });
  const e2 = fakeElectron(g.dir);
  try {
    const home = path.join(g.dir, 'home');
    T.registerTestvmIpc({ ...e2.deps, env: { BSG_VBOX: FAKE, BSG_TVM_HOME: home, BSG_TVM_DOWNLOADS: path.join(g.dir, 'Downloads'), BSG_TVM_MEDIA_BASE: publishers(g.dir, { ubuntuBad: true }) }, pollMs: 5 });
    const bad = await e2.call('tvm:create', { provider: 'virtualbox', name: 'Ubuntu smoke', guest: 'ubuntu', cpu: 2, memGb: 4, diskGb: 32, throwaway: true });
    assert.match(bad.error, /does not match the publisher's list, so it was deleted/);
    assert.deepEqual(fs.readdirSync(path.join(home, 'Test machines', 'Install media')), [], 'nothing unchecked is kept');
    assert.equal((await e2.call('tvm:state')).machines.length, 0, 'no machine was made');
  } finally { g.restore(); }
});

test('VirtualBox missing: its installer is fetched from virtualbox.org and checked, and running it is the person\'s press', async () => {
  const f = withFake();
  const e = fakeElectron(f.dir);
  try {
    T.registerTestvmIpc({ ...e.deps, platform: 'win32', env: { BSG_TVM_HOME: path.join(f.dir, 'home'), BSG_TVM_MEDIA_BASE: publishers(f.dir), ProgramFiles: path.join(f.dir, 'nowhere') }, pollMs: 5 });
    const s = await e.call('tvm:state');
    assert.equal(s.providers.virtualbox.found, false);
    assert.equal(s.hostAuto, true);
    assert.match((await e.call('tvm:create', { provider: 'virtualbox', name: 'x1', guest: 'ubuntu', cpu: 2, memGb: 4, diskGb: 32 })).error, /installing it is your step/);
    assert.match((await e.call('tvm:host-install')).error, /Get the VirtualBox installer/);
    const got = await e.call('tvm:host-get');
    assert.equal(got.ok, true, got.error);
    assert.equal(got.version, '7.1.4');
    assert.equal((await e.call('tvm:state')).host.name, 'VirtualBox-7.1.4-165100-Win.exe');
    assert.ok(!e.sent.some(([ch]) => ch === 'openPath'), 'nothing runs until the person presses Install');
    const inst = await e.call('tvm:host-install');
    assert.equal(inst.ok, true, inst.error);
    assert.ok(e.sent.some(([ch, p]) => ch === 'openPath' && p.endsWith('VirtualBox-7.1.4-165100-Win.exe')));
    assert.equal((await e.call('tvm:open-page', 'https://example.com')).ok, false, 'only the listed pages open');
    assert.equal((await e.call('tvm:open-page', 'win11')).ok, true);
    assert.ok(e.sent.some(([ch, u]) => ch === 'openExternal' && /microsoft\.com/.test(u)));
  } finally { f.restore(); }
});

test('VMware Workstation: a Windows guest is made, installed from a seed floppy, snapshotted, and the floppy is deleted', async () => {
  const f = withFake();
  const e = fakeElectron(f.dir);
  const keep = process.env.FAKE_VMWARE_DIR;
  process.env.FAKE_VMWARE_DIR = path.join(f.dir, 'vmw');
  try {
    const dl = path.join(f.dir, 'Downloads');
    fs.mkdirSync(dl, { recursive: true });
    const iso = path.join(dl, 'Win11_24H2_English_x64.iso');
    fs.writeFileSync(iso, crypto.randomBytes(1000));
    const home = path.join(f.dir, 'home');
    T.registerTestvmIpc({ ...e.deps, env: { BSG_VBOX: FAKE, BSG_VMRUN: FAKE_VMW, BSG_VMDISK: FAKE_VMW, BSG_TVM_HOME: home, BSG_TVM_DOWNLOADS: dl, BSG_TVM_MEDIA_BASE: publishers(f.dir) }, pollMs: 5 });
    assert.equal((await e.call('tvm:state')).providers.vmware.drives, true);
    await e.call('tvm:media-expect', 'win11', sha(fs.readFileSync(iso)));
    const made = await e.call('tvm:create', { provider: 'vmware', name: 'Win11 vmw', guest: 'win11', cpu: 4, memGb: 8, diskGb: 64, throwaway: true, licence: true });
    assert.equal(made.ok, true, made.error);
    assert.equal(made.machine.ip, '192.168.217.131');
    const dir = path.join(home, 'Test machines', 'Win11-vmw');
    assert.ok(!fs.existsSync(path.join(dir, 'seed.flp')), 'the floppy with the password is gone');
    const vmx = fs.readFileSync(path.join(dir, 'Win11-vmw.vmx'), 'utf8');
    assert.match(vmx, /floppy0\.present = "FALSE"/);
    assert.match(vmx, /managedvm\.autoAddVTPM = "software"/);
    const vs = JSON.parse(fs.readFileSync(path.join(f.dir, 'vmw', 'state.json'), 'utf8'));
    assert.deepEqual(Object.values(vs.vms)[0].snapshots, ['clean']);
    const row = (await e.call('tvm:state')).machines.find((m) => m.name === 'Win11 vmw');
    assert.equal(row.provider, 'vmware');
    assert.equal(row.clean, true);
    assert.equal(row.hasCred, true);
    const lin = await e.call('tvm:create', { provider: 'vmware', name: 'Ubuntu vmw', guest: 'ubuntu', cpu: 2, memGb: 4, diskGb: 32 });
    assert.ok(lin.written, 'a Linux guest on VMware is written as files');
  } finally { if (keep === undefined) delete process.env.FAKE_VMWARE_DIR; else process.env.FAKE_VMWARE_DIR = keep; f.restore(); }
});

test('the domain controller in one run: made, role, promoted with a sealed restore password, DNS, health checks', async () => {
  const f = withFake({ FAKE_VBOX_SEED: '' });
  const e = fakeElectron(f.dir);
  try {
    const dl = path.join(f.dir, 'Downloads');
    fs.mkdirSync(dl, { recursive: true });
    const iso = path.join(dl, 'SERVER_2025_EVAL_x64FRE_en-us.iso');
    fs.writeFileSync(iso, crypto.randomBytes(800));
    T.registerTestvmIpc({ ...e.deps, env: { BSG_VBOX: FAKE, BSG_TVM_HOME: path.join(f.dir, 'home'), BSG_TVM_DOWNLOADS: dl, BSG_TVM_MEDIA_BASE: publishers(f.dir) }, pollMs: 5 });
    assert.match((await e.call('tvm:dc-run', 'lab.local')).error, /licence terms/);
    await e.call('tvm:media-expect', 'srv2025', sha(fs.readFileSync(iso)));
    assert.equal((await e.call('tvm:dc-run', 'not a domain!', { licence: true })).ok, false);
    const r = await e.call('tvm:dc-run', 'lab.local', { licence: true });
    assert.equal(r.ok, true, r.error);
    assert.equal(r.pass, true);
    assert.equal(r.domain, 'lab.local');
    for (let n = 0; n < A.DC_STEPS.length; n++) assert.ok(e.sent.some(([ch, v]) => ch === 'tvm:dcstep' && v.n === n && v.state === 'done'), `dc step ${n} done`);
    const vbs = JSON.parse(fs.readFileSync(path.join(process.env.FAKE_VBOX_DIR, 'state.json'), 'utf8'));
    const dc = vbs.vms.find((v) => v.name === 'lab-dc01');
    assert.equal(dc.promoted, true);
    assert.ok(!/throwaway/.test(dc.description), 'the domain controller is kept');
    const kept = fs.readFileSync(path.join(f.dir, 'userData', 'testvm.json'), 'utf8');
    assert.ok(JSON.parse(kept).creds['dsrm:lab.local'].sealed, 'the restore password is sealed');
    // Health checks again later, with the kept sign-in and no typing.
    const h = await e.call('tvm:dc-health', dc.uuid, 'lab.local');
    assert.equal(h.pass, true, h.error);
  } finally { f.restore(); }
});

test('the seed floppy reads back as FAT12 with Autounattend.xml, and the answers keep the licence the person\'s', () => {
  const text = A.autounattend({ guest: 'win11', password: 'p<w>&"1', hostname: 'WIN11-SMOKE', licenceAccepted: false });
  assert.ok(!/AcceptEula|HideEULAPage/.test(text), 'without the person\'s yes, Setup shows the licence');
  assert.match(text, /p&lt;w&gt;&amp;&quot;1/);
  const srv = A.autounattend({ guest: 'srv2025', password: 'x', hostname: 'H', licenceAccepted: true });
  assert.match(srv, /<AcceptEula>true<\/AcceptEula>/);
  assert.match(srv, /Datacenter Evaluation \(Desktop Experience\)/);
  const big = Buffer.alloc(1500, 65);
  const img = A.fat12Image([{ name: 'Autounattend.xml', data: text }, { name: 'meta-data', data: big }], 'CIDATA');
  assert.equal(img.length, 1474560);
  assert.equal(img.readUInt16LE(510), 0xAA55);
  assert.equal(img.toString('ascii', 43, 49), 'CIDATA');
  // Read the root folder back: long names, then each short entry's first cluster and size.
  const root = img.subarray(19 * 512, 33 * 512);
  const fat = img.subarray(512, 10 * 512);
  const next = (n) => { const o = Math.floor(n * 1.5); const v = fat.readUInt16LE(o); return n % 2 ? v >> 4 : v & 0xFFF; };
  const files = {}; let long = [];
  for (let o = 0; o < root.length && root[o]; o += 32) {
    if (root[o + 11] === 0x0F) { const at = [1, 3, 5, 7, 9, 14, 16, 18, 20, 22, 24, 28, 30]; long.unshift(at.map((k) => root.readUInt16LE(o + k)).filter((c) => c && c !== 0xFFFF).map((c) => String.fromCharCode(c)).join('')); continue; }
    if (root[o + 11] & 0x08) continue;
    const name = long.join(''); long = [];
    let c = root.readUInt16LE(o + 26); const size = root.readUInt32LE(o + 28); const parts = [];
    while (c < 0xFF8) { parts.push(img.subarray((33 + c - 2) * 512, (34 + c - 2) * 512)); c = next(c); }
    files[name] = Buffer.concat(parts).subarray(0, size);
  }
  assert.equal(files['Autounattend.xml'].toString('utf8'), text);
  assert.ok(files['meta-data'].equals(big));
});

test('passwords, the vault and the publisher lists', async () => {
  for (let i = 0; i < 20; i++) assert.match(A.makePassword(), /^(?=.*[A-Z])(?=.*[a-z])(?=.*[2-9])(?=.*[#%+=?@])[A-HJ-NP-Za-km-z2-9#%+=?@]{20}$/);
  const v = A.makeVault(fakeSafe);
  const rec = v.seal('a', 'secret one');
  assert.ok(rec.sealed && !Buffer.from(rec.sealed, 'base64').toString().includes('secret'));
  assert.equal(v.open('a', rec), 'secret one');
  const m = A.makeVault(null);
  const r2 = m.seal('b', 'only in memory');
  assert.deepEqual(r2, { memory: true });
  assert.equal(m.open('b', r2), 'only in memory');
  assert.equal(A.relocate('https://releases.ubuntu.com/24.04/SHA256SUMS', 'http://127.0.0.1:9/m/'), 'http://127.0.0.1:9/m/releases.ubuntu.com/24.04/SHA256SUMS');
  const sums = A.parseSums(`${'a'.repeat(64)}  debian-12.10.0-amd64-netinst.iso\n${'b'.repeat(64)} *debian-12.9.0-amd64-netinst.iso\nnot a line\n`);
  assert.equal(sums.size, 2);
  const fake = async () => ({ ok: true, status: 200, text: async () => `${'a'.repeat(64)}  debian-12.10.0-amd64-netinst.iso\n${'b'.repeat(64)}  debian-12.9.0-amd64-netinst.iso\n${'c'.repeat(64)}  debian-13.1.0-amd64-netinst.iso\n` });
  const pub = await A.publisherImage(fake, 'debiansrv');
  assert.equal(pub.name, 'debian-12.10.0-amd64-netinst.iso', 'numbers compared as numbers, and only Debian 12');
  assert.equal(await A.publisherImage(fake, 'win11'), null, 'Windows is never fetched here');
});

test('a download over HTTP is hashed as it streams and kept only when it matches', async () => {
  const http = require('node:http');
  const body = crypto.randomBytes(300000);
  const srv = http.createServer((q, s) => { s.writeHead(200, { 'content-length': body.length }); s.end(body); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const dir = tmp();
  try {
    const url = `http://127.0.0.1:${srv.address().port}/x.iso`;
    const seen = [];
    const ok = await A.download(fetch, url, path.join(dir, 'x.iso'), sha(body), { onProgress: (f) => seen.push(f) });
    assert.equal(ok.size, body.length);
    assert.ok(fs.readFileSync(path.join(dir, 'x.iso')).equals(body));
    await assert.rejects(A.download(fetch, url, path.join(dir, 'y.iso'), '0'.repeat(64)), /does not match/);
    assert.deepEqual(fs.readdirSync(dir), ['x.iso']);
  } finally { srv.close(); }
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
