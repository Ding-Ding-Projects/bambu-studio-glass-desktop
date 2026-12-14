// The Installer studio: the payload read as names and sizes, toolchains found and checked against
// their pins, scripts written and built with stand-in tools into separate files, a real portable zip,
// the 7-Zip self-extractor, signing, the GitHub Actions workflow, a build inside a stand-in test
// machine, and the page wired into the app. Nothing here runs a real installer tool.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const I = require('../installer.cjs');
const T = require('../testvm.cjs');
const F = require('./fixtures/fake-toolchain.cjs');
const { openZip } = require('../cloud/unzip.cjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-inst-'));
function sample(dir) {
  const d = path.join(dir, 'dist');
  for (const [rel, text] of [['App.exe', 'MZ program'], ['LICENSE.txt', 'MIT licence text'], ['resources/app.asar', 'not really an archive'], ['resources/data/a.json', '{}'], ['tools/helper.exe', 'MZ helper']]) {
    fs.mkdirSync(path.dirname(path.join(d, rel)), { recursive: true });
    fs.writeFileSync(path.join(d, rel), text);
  }
  return d;
}
const planFor = (dir, over = {}) => {
  const p = I.makeStore(path.join(dir, 'plan.json')).get();
  return { ...p, m: { ...p.m, licence: 'MIT licence text', exe: 'App.exe' }, ...over };
};

test('the payload is read as names and sizes, sorted, without opening the files', () => {
  const dir = tmp();
  const p = I.scanPayload(sample(dir));
  assert.deepEqual(p.files.map((f) => f.path), ['App.exe', 'LICENSE.txt', 'resources/app.asar', 'resources/data/a.json', 'tools/helper.exe']);
  assert.equal(p.count, 5);
  assert.equal(p.bytes, p.files.reduce((n, f) => n + f.size, 0));
  assert.throws(() => I.scanPayload(path.join(dir, 'dist', 'App.exe')), /Pick a folder/);
});

test('toolchains are found and their versions checked against the pins', async () => {
  const dir = tmp();
  const tools = await I.toolchains({ BSG_INST_TOOLS: F.makeTools(path.join(dir, 'tools')) });
  assert.equal(tools.inno.version, '6.3.3'); assert.equal(tools.inno.pinned, true);
  assert.equal(tools.nsis.version, '3.10'); assert.equal(tools.wix.version, '5.0.2');
  assert.equal(tools.sevenzip.version, '24.08'); assert.ok(tools.sevenzip.sfx.endsWith('7z.sfx'));
  assert.equal(tools.squirrel.found, false); assert.equal(tools.makeappx.found, false);
  assert.equal(I.pinOk('6.2.2', '6.3'), false); assert.equal(I.pinOk('6.3.3', '6.3'), true); assert.equal(I.pinOk('3.10', '3.10'), true);
  // On Windows the usual install folders are looked in, and PATH first.
  const exists = (p) => p === path.join('C:\\Program Files (x86)', 'Inno Setup 6', 'ISCC.exe');
  assert.equal(I.findChain('inno', { 'ProgramFiles(x86)': 'C:\\Program Files (x86)', PATH: '' }, 'win32', exists).path, path.join('C:\\Program Files (x86)', 'Inno Setup 6', 'ISCC.exe'));
  assert.equal(I.findChain('inno', { PATH: '' }, 'linux', exists), null);
});

test('a build on this PC writes the scripts and makes each installer as its own file', async () => {
  const dir = tmp();
  const pay = I.scanPayload(sample(dir));
  const tools = await I.toolchains({ BSG_INST_TOOLS: F.makeTools(path.join(dir, 'tools')) });
  const steps = [];
  const r = await I.build(planFor(dir), pay, tools, { onStep: (s) => steps.push(s) });
  assert.equal(r.outDir, path.join(dir, 'dist-installers'));
  const by = Object.fromEntries(r.results.map((x) => [x.id, x]));
  for (const id of ['inno', 'nsis', 'wix', 'sevenzip', 'portable']) assert.equal(by[id].state, 'done', `${id}: ${by[id].text}`);
  const names = new Set(Object.values(by).map((x) => path.basename(x.file)));
  assert.equal(names.size, 5, 'no installer overwrites another');
  assert.ok(fs.existsSync(path.join(r.outDir, 'setup.iss')) && fs.existsSync(path.join(r.outDir, 'setup.nsi')) && fs.existsSync(path.join(r.outDir, 'Package.wxs')));
  assert.match(fs.readFileSync(path.join(r.outDir, 'setup.iss'), 'utf8'), /#define SourceDir "\.\.\/dist"/);
  assert.match(fs.readFileSync(path.join(r.outDir, 'setup.nsi'), 'utf8'), /OutFile "Output\\BambuStudioGlass-Setup-NSIS\.exe"/);
  assert.ok(steps.some((s) => s.state === 'working'));
  // The portable zip is real: every file, under the install folder's name, with the right bytes.
  const z = openZip(by.portable.file);
  assert.deepEqual(z.list().map((e) => e.name).sort(), pay.files.map((f) => `Bambu Studio Glass/${f.path}`).sort());
  assert.equal(z.read('Bambu Studio Glass/LICENSE.txt').toString(), 'MIT licence text');
  z.close();
  try { execFileSync('unzip', ['-tq', by.portable.file], { stdio: 'pipe' }); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  // The self-extractor is the 7z.sfx module followed by the archive.
  assert.match(fs.readFileSync(by.sevenzip.file, 'utf8'), /^MZ stand-in 7z\.sfx module\n7z stand-in archive/);
});

test('missing tools leave the script written, and a failing tool is reported', async () => {
  const dir = tmp();
  const pay = I.scanPayload(sample(dir));
  const tools = await I.toolchains({ BSG_INST_TOOLS: F.makeTools(path.join(dir, 'tools'), ['nsis']) });
  let r = await I.build(planFor(dir), pay, tools);
  const by = Object.fromEntries(r.results.map((x) => [x.id, x]));
  assert.equal(by.inno.state, 'script'); assert.match(by.inno.text, /Inno Setup is not on this PC/);
  assert.equal(by.nsis.state, 'done');
  assert.equal(by.sevenzip.state, 'skip');
  process.env.FAKE_TOOL_FAIL = 'nsis';
  try { r = await I.build(planFor(dir), pay, tools); } finally { delete process.env.FAKE_TOOL_FAIL; }
  const nsis = r.results.find((x) => x.id === 'nsis');
  assert.equal(nsis.state, 'fail'); assert.match(nsis.text, /told to fail/);
  // A plan the scripts cannot be written from stops that format with the reason.
  r = await I.build(planFor(dir, { m: { ...planFor(dir).m, version: 'one' } }), pay, tools);
  assert.equal(r.results.find((x) => x.id === 'inno').state, 'fail');
  assert.match(r.results.find((x) => x.id === 'inno').text, /numbers with dots/);
});

test('signing uses the certificate thumbprint with SignTool', async () => {
  const dir = tmp();
  const pay = I.scanPayload(sample(dir));
  const tools = await I.toolchains({ BSG_INST_TOOLS: F.makeTools(path.join(dir, 'tools')) });
  const thumb = 'AB12'.repeat(10);
  const r = await I.build(planFor(dir, { signing: { on: true, thumb } }), pay, tools);
  const inno = r.results.find((x) => x.id === 'inno');
  assert.match(inno.text, /Signed/);
  assert.match(fs.readFileSync(inno.file, 'utf8'), new RegExp(`signed ${thumb}`));
  assert.doesNotMatch(r.results.find((x) => x.id === 'portable').text, /Signed/);
});

test('GitHub Actions gets the scripts and a workflow, and nothing is built here', async () => {
  const dir = tmp();
  const pay = I.scanPayload(sample(dir));
  const tools = await I.toolchains({ BSG_INST_TOOLS: F.makeTools(path.join(dir, 'tools')) });
  const r = await I.build(planFor(dir, { buildOn: 'github' }), pay, tools);
  const wf = fs.readFileSync(r.workflow, 'utf8');
  assert.match(wf, /runs-on: windows-latest/); assert.match(wf, /ISCC\.exe" setup\.iss/); assert.match(wf, /makensis\.exe" setup\.nsi/); assert.match(wf, /wix build Package\.wxs/);
  assert.equal(fs.existsSync(path.join(r.outDir, 'Output')), false);
  assert.deepEqual(r.results.filter((x) => x.state === 'script').map((x) => x.id), ['inno', 'nsis', 'wix']);
});

test('a test machine build copies one zip in and reads what was built there', async () => {
  const dir = tmp();
  const keep = { d: process.env.FAKE_VBOX_DIR, s: process.env.FAKE_VBOX_SEED };
  process.env.FAKE_VBOX_DIR = path.join(dir, 'vbox'); process.env.FAKE_VBOX_SEED = '1';
  try {
    const vbox = T.makeVbox(T.asTool(path.join(__dirname, 'fixtures', 'fake-vbox.cjs')), { pollMs: 5 });
    const vm = (await vbox.list()).find((x) => x.mine && x.state === 'running' && /windows/i.test(x.os));
    assert.ok(vm, 'the seeded stand-in has a running Windows machine made here');
    const pay = I.scanPayload(sample(dir));
    const tools = await I.toolchains({ BSG_INST_TOOLS: F.makeTools(path.join(dir, 'tools'), []) });
    const r = await I.build(planFor(dir, { buildOn: 'vm', vm: vm.id }), pay, tools, { vbox, cred: { user: 'tester', password: 'only-for-tests' } });
    const by = Object.fromEntries(r.results.map((x) => [x.id, x]));
    assert.equal(by.inno.state, 'done'); assert.match(by.inno.text, /inside the test machine/);
    assert.equal(by.nsis.state, 'script'); assert.equal(by.portable.state, 'skip');
    const state = JSON.parse(fs.readFileSync(path.join(dir, 'vbox', 'state.json'), 'utf8'));
    assert.ok(state.vms.find((x) => x.name === vm.name).copied.some((c) => /bsg-build\\bsg-build\.zip$/.test(c)));
  } finally { for (const [k, v] of [['FAKE_VBOX_DIR', keep.d], ['FAKE_VBOX_SEED', keep.s]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
});

test('through IPC: the plan is kept, the payload picked, and wrong input is refused', async () => {
  const dir = tmp();
  const handlers = {}; const sent = [];
  const d = sample(dir);
  const env = { BSG_INST_TOOLS: F.makeTools(path.join(dir, 'tools')), BSG_INST_APP: d, PATH: '' };
  I.registerInstallerIpc({
    ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; } },
    dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
    shell: { openPath: () => '', showItemInFolder: () => {} },
    app: { getPath: (k) => path.join(dir, k), isPackaged: false },
    getWin: () => ({ isDestroyed: () => false, webContents: { send: (ch, v) => sent.push([ch, v]) } }),
    env,
  });
  const call = (ch, ...a) => handlers[ch]({}, ...a);
  let v = await call('inst:state');
  assert.equal(v.ok, true); assert.equal(v.payload, null); assert.equal(v.fromApp, d);
  let r = await call('inst:build');
  assert.equal(r.ok, false); assert.match(r.error, /Pick the folder/);
  v = await call('inst:pick-payload', 'app');
  assert.equal(v.payload.count, 5); assert.equal(v.plan.m.exe, 'App.exe'); assert.equal(v.plan.m.licence, 'MIT licence text');
  v = await call('inst:set', { m: { name: 'Glass', version: '2.1.0', pages: { ready: { show: true, head: 'Ready', text: 'Go' } } }, formats: { msix: true, squirrel: true }, buildOn: 'nowhere', signing: { on: true, thumb: 'zz-ab' } });
  assert.equal(v.plan.m.name, 'Glass'); assert.equal(v.plan.m.pages.ready.show, true);
  assert.equal(v.plan.formats.msix, false, 'MSIX cannot be turned on'); assert.equal(v.plan.formats.squirrel, true);
  assert.equal(v.plan.buildOn, 'pc'); assert.equal(v.plan.signing.thumb, 'AB');
  r = await call('inst:build');
  assert.equal(r.ok, false); assert.match(r.error, /thumbprint/);
  await call('inst:set', { signing: { on: false } });
  r = await call('inst:build');
  assert.equal(r.ok, true);
  assert.ok(sent.some(([ch, s]) => ch === 'inst:step' && s.id === 'portable'));
  // The plan is kept between visits, without the file list.
  const kept = JSON.parse(fs.readFileSync(path.join(dir, 'userData', 'installer-studio.json'), 'utf8'));
  assert.equal(kept.m.name, 'Glass'); assert.deepEqual(kept.m.files, []); assert.equal(kept.payload, d);
  // Show only opens places this studio writes to.
  assert.equal((await call('inst:show', '/etc/passwd')).value, false);
  assert.equal((await call('inst:show', r.outDir)).value, true);
  await call('inst:set', { buildOn: 'vm' });
  r = await call('inst:build');
  assert.equal(r.ok, false); assert.match(r.error, /test machine/);
});

test('the page is wired in and the app copy of the shared plan matches the website', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8');
  assert.match(read('shell.js'), /'testvm', 'installer'[,\]]/);
  assert.match(read('workspacetabs.js'), /'testvm', 'installer'[,\]]/);
  assert.match(read('index.html'), /id="ws-installer"/);
  assert.match(read('index.html'), /lib\/installer-core\.js[\s\S]*installer\.js/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'preload.cjs'), 'utf8'), /installer: \{/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8'), /registerInstallerIpc\(/);
  const strip = (s) => s.replace(/^(\/\/.*\n)+/, '');
  const site = path.join(__dirname, '..', '..', 'site', 'src', 'installer-core.js');
  if (fs.existsSync(site)) assert.equal(strip(read('lib/installer-core.js')), strip(fs.readFileSync(site, 'utf8')));
});
