// SPDX-License-Identifier: AGPL-3.0-only
// Path boxes with a drop helper: a typed, browsed or dropped path is checked in the main process,
// kept only while it is really there, and used where Export G-code and Open project start.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { checkPath, registerPathIpc } = require('../paths.cjs');
const { registerShellIpc } = require('../shell-ipc.cjs');
const Prefs = require('../ui/lib/prefs.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-path-'));

test('a folder box takes a writable folder, and a dropped file means its folder', () => {
  const dir = tmp();
  const file = path.join(dir, 'Hinge bracket set.3mf');
  fs.writeFileSync(file, 'x');
  assert.deepEqual(checkPath(dir, { kind: 'folder' }), { ok: true, path: dir, kind: 'folder' });
  const r = checkPath(file, { kind: 'folder' });
  assert.equal(r.ok, true);
  assert.equal(r.path, dir);
  assert.match(r.note, /its folder is used/);
  assert.equal(checkPath('', { kind: 'folder' }).empty, true);
  assert.match(checkPath(path.join(dir, 'missing'), { kind: 'folder' }).error, /Nothing is at that path/);
  assert.match(checkPath('relative/folder', { kind: 'folder' }).error, /full path/);
  assert.match(checkPath(`${dir}\nmore`, { kind: 'folder' }).error, /line break/);
});

test('a file box takes only the named extensions', () => {
  const dir = tmp();
  const stl = path.join(dir, 'bed.STL');
  fs.writeFileSync(stl, 'solid');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
  assert.equal(checkPath(stl, { kind: 'file', ext: ['stl'] }).ok, true);
  assert.match(checkPath(path.join(dir, 'notes.txt'), { kind: 'file', ext: ['.stl'] }).error, /Only \.stl files/);
  assert.match(checkPath(dir, { kind: 'file', ext: ['stl'] }).error, /That is a folder/);
});

test('Preferences keeps a path only while it is there, and Browse is checked the same way', async () => {
  const handlers = {};
  const ipcMain = { handle: (ch, fn) => { handlers[ch] = fn; } };
  const data = tmp();
  const target = tmp();
  registerShellIpc({ ipcMain, app: { getPath: () => data }, allow: (p) => p, checked: (p) => p, exts: {} });
  let r = await handlers['prefs:set'](null, 'gcodeFolder', path.join(target, 'missing'));
  assert.equal(r.ok, false);
  assert.match(r.error, /Nothing is at that path/);
  r = await handlers['prefs:set'](null, 'gcodeFolder', target);
  assert.equal(r.ok, true);
  assert.equal(r.values.gcodeFolder, target);
  r = await handlers['prefs:set'](null, 'gcodeFolder', '');
  assert.equal(r.values.gcodeFolder, '');
  assert.equal(Prefs.validate('projectFolder', 'C:\\Users\\me\\Prints').ok, true);
  assert.equal(Prefs.validate('projectFolder', 'Prints').ok, false);
  assert.equal(Prefs.defaults().projectFolder, '');

  registerPathIpc({ ipcMain, dialog: { showOpenDialog: async (_w, o) => ({ canceled: false, filePaths: [o.properties.includes('openDirectory') ? target : path.join(target, 'x.txt')] }) }, getWin: () => null });
  assert.equal((await handlers['paths:browse'](null, { kind: 'folder' })).path, target);
  assert.equal((await handlers['paths:check'](null, target, { kind: 'folder' })).ok, true);
});

test('the chosen folders are where Export G-code and Open project start, and drops stay in the box', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.match(read('main.cjs'), /folderPref\('gcodeFolder'\) \? path\.join\(folderPref\('gcodeFolder'\)/);
  assert.match(read('main.cjs'), /folder: \(\) => folderPref\('projectFolder'\)/);
  assert.match(read('project.cjs'), /title: 'Open a project', defaultPath: folder\(\)/);
  assert.match(read('preload.cjs'), /forDrop: \(file\) =>/);
  assert.match(read('ui/comfort.js'), /onPathDrop\(e\)/);
  const html = read('ui/index.html');
  assert.ok(html.indexOf('pathfield.js') > 0 && html.indexOf('pathfield.js') < html.indexOf('preferences.js'));
  const field = read('ui/pathfield.js');
  assert.match(field, /e\.stopPropagation\(\)/);
  assert.match(field, /Drop one \$\{what\} at a time/);
});
