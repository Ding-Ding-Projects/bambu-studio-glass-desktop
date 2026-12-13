'use strict';
// Open in your editor: finding editors, what may be added, and what is started.
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { find, addable, createEditors, preview } = require('../editors.cjs');

test('editors on PATH and in known places are found once each, in order', () => {
  const have = new Set(['/usr/bin/code', '/usr/local/bin/code', '/usr/bin/gedit']);
  const out = find({ platform: 'linux', env: { PATH: '/usr/local/bin:/usr/bin:relative' }, exists: (f) => have.has(f) });
  assert.deepStrictEqual(out.map((e) => [e.name, e.file, e.kind, e.folders]), [
    ['Visual Studio Code', '/usr/local/bin/code', 'code on PATH', true],
    ['gedit', '/usr/bin/gedit', 'gedit on PATH', false],
  ]);
});

test('on Windows the code.cmd on PATH leads to Code.exe, and known installs are found', () => {
  const have = new Set(['C:\\VS\\bin\\code.cmd', 'C:\\VS\\Code.exe', 'C:\\Users\\a\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe', 'C:\\Program Files\\Notepad++\\notepad++.exe', 'C:\\Tools\\cursor.cmd']);
  const out = find({ platform: 'win32', env: { Path: 'C:\\VS\\bin;C:\\Tools', LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local', ProgramFiles: 'C:\\Program Files' }, exists: (f) => have.has(f) });
  assert.deepStrictEqual(out.map((e) => [e.file, e.kind]), [
    ['C:\\VS\\Code.exe', 'code on PATH'],
    ['C:\\Users\\a\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe', 'Per-user install'],
    ['C:\\Program Files\\Notepad++\\notepad++.exe', 'Machine install'],
  ]);
});

test('only absolute programs may be added, and only .exe on Windows', () => {
  assert.strictEqual(addable('C:\\Tools\\VSCode\\Code.exe', 'win32'), true);
  assert.strictEqual(addable('C:\\Tools\\run.bat', 'win32'), false);
  assert.strictEqual(addable('C:\\Tools\\run.cmd', 'win32'), false);
  assert.strictEqual(addable('/opt/zed/zed', 'linux'), true);
  assert.strictEqual(addable('zed', 'linux'), false);
  assert.strictEqual(addable('/Applications/Nova.app', 'darwin'), true);
});

function fakeStarter(calls, event = 'spawn') {
  return (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    const c = new EventEmitter();
    c.unref = () => { c.unrefed = true; };
    setImmediate(() => c.emit(event, event === 'error' ? new Error('nope') : undefined));
    return c;
  };
}

test('the chosen editor is remembered and started with one argument, never through a shell', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-ed-'));
  const proj = path.join(dir, 'Hinge bracket set.3mf');
  fs.writeFileSync(proj, 'x');
  const store = path.join(dir, 'editors.json');
  const calls = [];
  const have = new Set(['/usr/bin/code', '/usr/bin/gedit', '/opt/zed/zed']);
  const opts = { file: store, platform: 'linux', env: { PATH: '/usr/bin' }, exists: (f) => have.has(f), starter: fakeStarter(calls) };
  const eds = createEditors(opts);
  assert.strictEqual(eds.list().chosen, 'found:/usr/bin/code');
  assert.strictEqual(eds.add('/opt/zed/zed').ok, true);
  assert.strictEqual(createEditors(opts).list().chosen, 'added:/opt/zed/zed');
  const r = await eds.open('added:/opt/zed/zed', dir, { folder: true });
  assert.deepStrictEqual(r, { ok: true, name: 'zed' });
  assert.deepStrictEqual(calls[0].args, [dir]);
  assert.strictEqual(calls[0].opts.shell, false);
  assert.strictEqual(calls[0].opts.detached, true);
  // gedit opens files only, so a folder is refused before anything starts.
  eds.choose('found:/usr/bin/gedit');
  assert.match((await eds.open('found:/usr/bin/gedit', dir, { folder: true })).error, /opens files, not folders/);
  assert.strictEqual(calls.length, 1);
  assert.strictEqual((await eds.open('found:/usr/bin/gedit', proj)).ok, true);
  // A file that is gone, or an editor that is not there, is refused.
  assert.match((await eds.open('found:/usr/bin/gedit', path.join(dir, 'gone.3mf'))).error, /not there any more/);
  assert.match((await eds.open('found:/nope', proj)).error, /Choose an editor/);
  // Removing the added editor falls back to the first found one.
  eds.remove('added:/opt/zed/zed');
  assert.ok(!eds.list().editors.some((e) => e.id === 'added:/opt/zed/zed'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('an editor that fails to start says so', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-ed-'));
  const f = path.join(dir, 'a.gcode');
  fs.writeFileSync(f, 'G1');
  const eds = createEditors({ file: path.join(dir, 's.json'), platform: 'linux', env: { PATH: '/usr/bin' }, exists: (p) => p === '/usr/bin/code', starter: fakeStarter([], 'error') });
  assert.deepStrictEqual(await eds.open('found:/usr/bin/code', f), { ok: false, error: 'Visual Studio Code could not be started.' });
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the preview lists a folder with folders first and hides dot files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-ed-'));
  fs.writeFileSync(path.join(dir, 'b.3mf'), 'x');
  fs.writeFileSync(path.join(dir, '.hidden'), 'x');
  fs.mkdirSync(path.join(dir, 'plates'));
  const p = preview(dir, { folder: true });
  assert.deepStrictEqual(p.items, [{ name: 'plates', folder: true }, { name: 'b.3mf', folder: false }]);
  assert.strictEqual(preview(path.join(dir, 'b.3mf')).size, 1);
  assert.strictEqual(preview(path.join(dir, 'none')), null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the page, its tab and its command are wired', () => {
  const ui = path.join(__dirname, '..', 'ui');
  const html = fs.readFileSync(path.join(ui, 'index.html'), 'utf8');
  assert.match(html, /id="ws-editor"/);
  assert.match(html, /<script src="editor\.js"><\/script>/);
  assert.match(fs.readFileSync(path.join(ui, 'shell.js'), 'utf8'), /label: 'Open in your editor', icon: 'code', run: \(\) => showWorkspace\('editor'\)/);
  assert.match(fs.readFileSync(path.join(ui, 'workspacetabs.js'), 'utf8'), /'prints', 'editor'[,\]]/);
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8');
  assert.match(main, /registerEditorIpc\(\{ ipcMain, dialog, shell, getWin: \(\) => win, checked, lastExport/);
});
