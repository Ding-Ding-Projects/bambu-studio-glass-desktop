// Extensions: packages checked before install, new ones off with nothing allowed, updates that ask
// for more wait for review, each call a separate process that gets only its allowed data with
// secrets removed, stopped at the time limit, and an answer over the size limit refused whole.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const X = require('../extensions.cjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-ext-'));
const base = { manifest: 2, id: 'spool-sync', name: 'Spool inventory sync', version: '0.9.2', protocol: 'jsonrpc-stdio/1', run: 'run.js', permissions: ['read-ink-usage', 'read-printer-status', 'write-project-notes'] };
// Answers with what it was sent, and asks for one change it may make and one it may not.
const echo = `let b='';process.stdin.on('data',(d)=>{b+=d;const i=b.indexOf('\\n');if(i<0)return;const c=JSON.parse(b.slice(0,i));
process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:c.id,result:{message:'ok',params:c.params,changes:{notes:'left',gcode:['M1']}}})+'\\n');});`;
const pack = (dir, name, manifest, files = { 'run.js': echo }, top = '') => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, X.zipStore([{ name: `${top}manifest.json`, data: JSON.stringify(manifest) }, ...Object.entries(files).map(([n, d]) => ({ name: `${top}${n}`, data: d }))]));
  return file;
};

test('the built-in extensions run as their own process under the same rules', async () => {
  const ex = X.makeExtensions({ root: tmp() });
  assert.deepEqual(ex.list().items.map((x) => x.id), ['cost-estimate', 'plate-label']);
  const r = await ex.run('plate-label', { project: { file: 'Hinge bracket set', plates: [{ name: 'Hinges' }, { name: 'Brackets' }] }, printer: { name: 'X1', accessCode: '12345678' } });
  assert.equal(r.ok, true);
  assert.deepEqual(r.sent, ['project']);
  assert.equal(r.result.changes.labels.length, 2);
  assert.match(r.result.changes.labels[0], /^P1 Hinges \d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(r.applied, ['labels']);
  const c = await ex.run('cost-estimate', { usage: { slots: [{ slot: 1, grams: 12.5 }] } });
  assert.match(c.result.message, /12\.5 g of Ink/);
  assert.equal((await ex.remove('plate-label')).ok, false);
});

test('a new package installs off with nothing allowed, and gets only allowed data with secrets removed', async () => {
  const dir = tmp();
  const ex = X.makeExtensions({ root: path.join(dir, 'profile') });
  const r = await ex.install(pack(dir, 'spool.bsgx', base, undefined, 'spool/'));
  assert.equal(r.ok, true);
  const v = ex.view('spool-sync');
  assert.equal(v.on, false);
  assert.deepEqual(Object.values(v.perms), [false, false, false]);
  assert.ok(fs.existsSync(path.join(dir, 'profile', 'extensions', 'spool-sync', 'run.js')));
  assert.match((await ex.run('spool-sync', {})).reason, /is off/);
  ex.setOn('spool-sync', true);
  ex.setPerm('spool-sync', 'read-printer-status', true);
  const out = await ex.run('spool-sync', { printer: { name: 'X1', serial: '00M', accessCode: '1234', wifiPassword: 'w', loaded: { 1: 'PLA' } }, usage: { slots: [{ slot: 1, grams: 3 }] }, prices: { perKg: { 1: 20 } } });
  assert.equal(out.ok, true);
  assert.deepEqual(Object.keys(out.result.params), ['printer']);
  assert.deepEqual(Object.keys(out.result.params.printer).sort(), ['loaded', 'name']);
  // Notes are not allowed yet and G-code is never asked for: both changes are refused.
  assert.deepEqual(out.refused.sort(), ['gcode', 'notes']);
  ex.setPerm('spool-sync', 'write-project-notes', true);
  assert.deepEqual((await ex.run('spool-sync', {})).applied, ['notes']);
  assert.equal((await ex.install(pack(dir, 'again.bsgx', base))).ok, false);
});

test('an update that asks for a new permission waits for review; allow or keep the old version', async () => {
  const dir = tmp();
  const ex = X.makeExtensions({ root: dir });
  await ex.install(pack(dir, 'a.bsgx', base));
  ex.setOn('spool-sync', true);
  const next = { ...base, version: '1.0.0', permissions: [...base.permissions, 'net:spool.local:7912'] };
  const u = await ex.install(pack(dir, 'b.bsgx', next));
  assert.equal(u.review, true);
  const v = ex.view('spool-sync');
  assert.deepEqual(v.added, ['net:spool.local:7912']);
  assert.match((await ex.run('spool-sync', {})).reason, /will not run until you allow/);
  assert.equal(ex.setOn('spool-sync', true).ok, false);
  await ex.decline('spool-sync');
  assert.equal(ex.view('spool-sync').version, '0.9.2');
  await ex.install(pack(dir, 'b.bsgx', next));
  const a = await ex.allow('spool-sync');
  assert.match(a.message, /1\.0\.0 allowed with 4 permissions/);
  const after = ex.view('spool-sync');
  assert.equal(after.version, '1.0.0');
  assert.equal(after.perms['net:spool.local:7912'], true);
  assert.equal(after.review, false);
  // An update with nothing new goes straight in.
  const same = await ex.install(pack(dir, 'c.bsgx', { ...next, version: '1.0.1' }));
  assert.equal(same.review, undefined);
  assert.equal(ex.view('spool-sync').version, '1.0.1');
});

test('a call is stopped at the time limit, and a large answer is refused whole', async () => {
  const dir = tmp();
  const ex = X.makeExtensions({ root: dir });
  await ex.install(pack(dir, 'slow.bsgx', { ...base, id: 'slow-one', name: 'Slow', permissions: [], limits: { callSeconds: 1 } }, { 'run.js': 'setInterval(() => {}, 1000);' }));
  ex.setOn('slow-one', true);
  const t0 = Date.now();
  const slow = await ex.run('slow-one', {});
  assert.equal(slow.ok, false);
  assert.match(slow.reason, /No answer within 1 s/);
  assert.ok(Date.now() - t0 < 4000);
  await ex.install(pack(dir, 'big.bsgx', { ...base, id: 'big-one', name: 'Big', permissions: [], limits: { answerKB: 16 } }, { 'run.js': "process.stdout.write('x'.repeat(40000));" }));
  ex.setOn('big-one', true);
  assert.match((await ex.run('big-one', {})).reason, /passed the 16 KB limit, so it was refused whole/);
  assert.ok(ex.list().log.some((l) => /stopped after/.test(l.text)));
});

test('packages that break the rules are refused with every reason, and nothing is written', async () => {
  const dir = tmp();
  const ex = X.makeExtensions({ root: path.join(dir, 'p') });
  const r = await ex.install(pack(dir, 'colour-swap-helper.bsgx', { manifest: 3, id: 'colour-swap-helper', name: 'Colour swap helper', version: '0.1.0', protocol: 'jsonrpc-stdio/1', permissions: ['read-printer-status', 'printer-access-code'] }, {}));
  assert.equal(r.refused, true);
  assert.deepEqual(r.problems, ['Asks for printer access codes. No extension can ever receive them.', 'Manifest version 3 is newer than this app reads (version 2).', 'No entry point named for the run step.']);
  const missing = await ex.install(pack(dir, 'm.bsgx', { ...base }, {}));
  assert.match(missing.problems[0], /run\.js named in the manifest is not in the package/);
  const climb = path.join(dir, 'climb.bsgx');
  fs.writeFileSync(climb, X.zipStore([{ name: 'manifest.json', data: JSON.stringify(base) }, { name: '../run.js', data: echo }]));
  assert.match((await ex.install(climb)).problems[0], /outside its own folder/);
  const builtinId = await ex.install(pack(dir, 'b.bsgx', { ...base, id: 'plate-label' }));
  assert.match(builtinId.problems.join(' '), /built into the app/);
  assert.equal(fs.existsSync(path.join(dir, 'p', 'extensions', 'colour-swap-helper')), false);
});

test('a folder with manifest.json installs, and removing takes the folder away', async () => {
  const dir = tmp();
  const src = path.join(dir, 'src', 'my-ext');
  fs.mkdirSync(path.join(src, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(src, 'manifest.json'), JSON.stringify({ ...base, id: 'my-ext', name: 'My ext', permissions: [] }));
  fs.writeFileSync(path.join(src, 'run.js'), echo);
  fs.writeFileSync(path.join(src, 'lib', 'helper.txt'), 'kept');
  const ex = X.makeExtensions({ root: path.join(dir, 'p') });
  assert.equal((await ex.install(path.join(src, 'manifest.json'))).ok, true);
  const where = path.join(dir, 'p', 'extensions', 'my-ext');
  assert.equal(fs.readFileSync(path.join(where, 'lib', 'helper.txt'), 'utf8'), 'kept');
  assert.equal((await ex.remove('my-ext')).ok, true);
  assert.equal(fs.existsSync(where), false);
  assert.equal(ex.list().items.some((x) => x.id === 'my-ext'), false);
});

test('the starter package installs and its Python program answers', async (t) => {
  try { execFileSync('python3', ['--version']); } catch { t.skip('Python 3 is not on this machine'); return; }
  const dir = tmp();
  const ex = X.makeExtensions({ root: dir });
  const file = path.join(dir, 'my-first-extension.bsgx');
  fs.writeFileSync(file, ex.starter());
  assert.equal((await ex.install(file)).ok, true);
  ex.setPerm('my-first-extension', 'read-project', true);
  ex.setOn('my-first-extension', true);
  const r = await ex.run('my-first-extension', { project: { plates: [{ name: 'a' }, { name: 'b' }, { name: 'c' }] } });
  assert.equal(r.ok, true);
  assert.equal(r.result.message, 'This project has 3 plates.');
});

test('entry points start with the program for their type, and unknown ones are not started', () => {
  assert.deepEqual(X.commandFor('C:\\x\\run.py', { platform: 'win32' }).cmd, 'py');
  assert.deepEqual(X.commandFor('/x/run.py', { platform: 'linux' }).cmd, 'python3');
  assert.equal(X.commandFor('/x/run.js', { platform: 'linux', node: '/n' }).cmd, '/n');
  assert.equal(X.commandFor('/x/run.exe', { platform: 'linux' }), null);
  assert.equal(X.commandFor('C:\\x\\run.sh', { platform: 'win32' }), null);
});

test('the page is wired in, and the app copy of the rules matches the website', () => {
  const ui = path.join(__dirname, '..', 'ui');
  const read = (f) => fs.readFileSync(path.join(ui, f), 'utf8');
  assert.match(read('index.html'), /id="ws-extensions"/);
  assert.match(read('index.html'), /lib\/ext-core\.js[\s\S]*extensions\.js/);
  assert.match(read('shell.js'), /'vdisks', 'extensions'[,\]]/);
  assert.match(read('workspacetabs.js'), /'vdisks', 'extensions'[,\]]/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'preload.cjs'), 'utf8'), /ext: \{/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8'), /registerExtensionsIpc\(/);
  const strip = (s) => s.replace(/^(\/\/.*\n)+/, '');
  const site = path.join(__dirname, '..', '..', 'site', 'src', 'ext-core.js');
  if (fs.existsSync(site)) assert.equal(strip(read('lib/ext-core.js')), strip(fs.readFileSync(site, 'utf8')));
});
