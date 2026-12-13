'use strict';
// Open in your editor: finds the code editors on this computer, keeps the ones the person added
// and their choice, and opens the project folder, the current file or the last exported file in
// the chosen one. Only files opened in this window, or the export the person just saved, are
// ever handed to an editor, and only programs found here or picked in a file dialog are started.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const DOWNLOAD = 'https://code.visualstudio.com/download';
const MAX_ADDED = 12;

// Programs looked for on PATH, in this order. folders: whether it can open a folder as a workspace.
const ON_PATH = [
  { cmd: 'code', name: 'Visual Studio Code', folders: true },
  { cmd: 'code-insiders', name: 'Visual Studio Code Insiders', folders: true },
  { cmd: 'codium', name: 'VSCodium', folders: true },
  { cmd: 'cursor', name: 'Cursor', folders: true },
  { cmd: 'zed', name: 'Zed', folders: true },
  { cmd: 'zeditor', name: 'Zed', folders: true },
  { cmd: 'subl', name: 'Sublime Text', folders: true },
  { cmd: 'kate', name: 'Kate', folders: true },
  { cmd: 'gnome-text-editor', name: 'Text Editor', folders: false },
  { cmd: 'gedit', name: 'gedit', folders: false },
];

// Where editors are installed on Windows and macOS, beside what PATH finds.
function knownPlaces(platform, env, home) {
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA || (home && path.win32.join(home, 'AppData', 'Local'));
    const pf = env.ProgramFiles || 'C:\\Program Files';
    const j = path.win32.join;
    return [
      local && { file: j(local, 'Programs', 'Microsoft VS Code', 'Code.exe'), name: 'Visual Studio Code', kind: 'Per-user install', folders: true },
      { file: j(pf, 'Microsoft VS Code', 'Code.exe'), name: 'Visual Studio Code', kind: 'Machine install', folders: true },
      local && { file: j(local, 'Programs', 'Microsoft VS Code Insiders', 'Code - Insiders.exe'), name: 'Visual Studio Code Insiders', kind: 'Insiders', folders: true },
      { file: j(pf, 'Microsoft VS Code Insiders', 'Code - Insiders.exe'), name: 'Visual Studio Code Insiders', kind: 'Insiders', folders: true },
      local && { file: j(local, 'Programs', 'cursor', 'Cursor.exe'), name: 'Cursor', kind: 'Per-user install', folders: true },
      { file: j(pf, 'Sublime Text', 'sublime_text.exe'), name: 'Sublime Text', kind: 'Machine install', folders: true },
      { file: j(pf, 'Notepad++', 'notepad++.exe'), name: 'Notepad++', kind: 'Machine install', folders: false },
    ].filter(Boolean);
  }
  if (platform === 'darwin') {
    const apps = ['/Applications', home && path.posix.join(home, 'Applications')].filter(Boolean);
    const names = [['Visual Studio Code', true], ['Visual Studio Code - Insiders', true], ['VSCodium', true], ['Cursor', true], ['Zed', true], ['Sublime Text', true], ['BBEdit', true], ['TextEdit', false]];
    return apps.flatMap((dir, i) => names.map(([n, folders]) => ({ file: path.posix.join(dir, n + '.app'), name: n.replace(' - ', ' '), kind: i ? 'Per-user install' : 'Machine install', folders, app: true })));
  }
  return [];
}

// What a program found on PATH is called on this system.
function pathNames(cmd, platform) {
  if (platform !== 'win32') return [cmd];
  // Only .exe files are started directly. VS Code's bin\code.cmd is followed to the Code.exe beside it.
  return /^code(-insiders)?$/.test(cmd) ? [cmd + '.exe', cmd + '.cmd'] : [cmd + '.exe'];
}

function runnable(file, platform, isApp) {
  try {
    const st = fs.statSync(file);
    if (isApp) return st.isDirectory();
    if (!st.isFile()) return false;
    if (platform !== 'win32') fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch { return false; }
}

// The Code.exe a VS Code "bin\code.cmd" on PATH belongs to.
function exeForCmd(cmdFile) {
  const dir = path.win32.dirname(path.win32.dirname(cmdFile));
  const base = /insiders/i.test(cmdFile) ? 'Code - Insiders.exe' : 'Code.exe';
  return path.win32.join(dir, base);
}

function find({ platform = process.platform, env = process.env, home = '', exists = runnable } = {}) {
  const found = [];
  const seen = new Set();
  const key = (f) => (platform === 'win32' || platform === 'darwin' ? f.toLowerCase() : f);
  const add = (e) => {
    if (!e.file || seen.has(key(e.file)) || !exists(e.file, platform, !!e.app)) return;
    seen.add(key(e.file));
    found.push({ id: 'found:' + e.file, name: e.name, file: e.file, kind: e.kind, folders: e.folders, app: !!e.app });
  };
  const sep = platform === 'win32' ? ';' : ':';
  const dirs = String(env.PATH || env.Path || '').split(sep).filter((d) => d && (platform === 'win32' ? path.win32.isAbsolute(d) : d.startsWith('/')));
  for (const p of ON_PATH) {
    for (const dir of dirs) {
      const hit = pathNames(p.cmd, platform).map((n) => (platform === 'win32' ? path.win32.join(dir, n) : path.posix.join(dir, n))).find((f) => exists(f, platform, false));
      if (!hit) continue;
      const file = platform === 'win32' && /\.cmd$/i.test(hit) ? exeForCmd(hit) : hit;
      add({ file, name: p.name, kind: p.cmd + ' on PATH', folders: p.folders });
      break;
    }
  }
  for (const k of knownPlaces(platform, env, home)) add(k);
  return found;
}

// What a person may add: a program, or an app bundle on macOS. On Windows only .exe files,
// because a .bat or .cmd file would have to go through the command shell.
function addable(file, platform = process.platform) {
  if (typeof file !== 'string' || !file) return false;
  const abs = platform === 'win32' ? path.win32.isAbsolute(file) : file.startsWith('/');
  if (!abs) return false;
  if (platform === 'win32') return /\.exe$/i.test(file);
  if (platform === 'darwin' && /\.app$/i.test(file)) return true;
  return true;
}

function createEditors({ file: storeFile, platform = process.platform, env = process.env, home = '', exists = runnable, starter = spawn } = {}) {
  let saved = { added: [], chosen: null, remember: true };
  try {
    const raw = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
    if (raw && typeof raw === 'object') {
      saved.added = (Array.isArray(raw.added) ? raw.added : []).filter((a) => a && addable(a.file, platform) && typeof a.name === 'string').slice(0, MAX_ADDED)
        .map((a) => ({ name: a.name.slice(0, 80), file: a.file, folders: a.folders !== false }));
      saved.chosen = typeof raw.chosen === 'string' ? raw.chosen : null;
      saved.remember = raw.remember !== false;
    }
  } catch { /* nothing saved yet */ }
  const save = () => {
    try {
      fs.mkdirSync(path.dirname(storeFile), { recursive: true });
      fs.writeFileSync(storeFile + '.tmp', JSON.stringify(saved, null, 1));
      fs.renameSync(storeFile + '.tmp', storeFile);
    } catch { /* the choice lasts for this session */ }
  };

  function list() {
    const found = find({ platform, env, home, exists });
    const added = saved.added.map((a) => ({ id: 'added:' + a.file, name: a.name, file: a.file, kind: 'Added by you', folders: a.folders, app: platform === 'darwin' && /\.app$/i.test(a.file), missing: !exists(a.file, platform, platform === 'darwin' && /\.app$/i.test(a.file)) }));
    const editors = [...found, ...added];
    const chosen = editors.some((e) => e.id === saved.chosen && !e.missing) ? saved.chosen : (editors.find((e) => !e.missing)?.id || null);
    return { editors, chosen, remember: saved.remember, platform };
  }

  function choose(id) {
    const e = list().editors.find((x) => x.id === id && !x.missing);
    if (!e) return { ok: false, error: 'That editor is no longer on this computer.' };
    saved.chosen = id;
    save();
    return { ok: true, ...list() };
  }
  function setRemember(on) { saved.remember = !!on; save(); return list(); }
  function add(file) {
    if (!addable(file, platform)) return { ok: false, error: platform === 'win32' ? 'Choose a program file that ends in .exe.' : 'Choose a program file.' };
    const isApp = platform === 'darwin' && /\.app$/i.test(file);
    if (!exists(file, platform, isApp)) return { ok: false, error: 'That file is not a program this app can start.' };
    const name = path.basename(file).replace(/\.(exe|app)$/i, '');
    saved.added = [{ name, file, folders: true }, ...saved.added.filter((a) => a.file !== file)].slice(0, MAX_ADDED);
    saved.chosen = 'added:' + file;
    save();
    return { ok: true, ...list() };
  }
  function remove(id) {
    saved.added = saved.added.filter((a) => 'added:' + a.file !== id);
    if (saved.chosen === id) saved.chosen = null;
    save();
    return list();
  }

  // Starts the editor with one argument, the folder or file, and waits until it has started.
  function open(id, target, { folder = false } = {}) {
    const e = list().editors.find((x) => x.id === id && !x.missing);
    if (!e) return Promise.resolve({ ok: false, error: 'Choose an editor first.' });
    if (folder && !e.folders) return Promise.resolve({ ok: false, error: `${e.name} opens files, not folders. Choose Current file or another editor.` });
    let st;
    try { st = fs.statSync(target); } catch { return Promise.resolve({ ok: false, error: 'That file or folder is not there any more.' }); }
    if (folder ? !st.isDirectory() : !st.isFile()) return Promise.resolve({ ok: false, error: 'That file or folder is not there any more.' });
    const [cmd, args] = e.app ? ['/usr/bin/open', ['-a', e.file, target]] : [e.file, [target]];
    return new Promise((resolve) => {
      let child;
      try { child = starter(cmd, args, { detached: true, stdio: 'ignore', windowsHide: false, shell: false }); } catch { resolve({ ok: false, error: `${e.name} could not be started.` }); return; }
      child.once('error', () => resolve({ ok: false, error: `${e.name} could not be started.` }));
      child.once('spawn', () => { child.unref(); resolve({ ok: true, name: e.name }); });
    });
  }

  return { list, choose, setRemember, add, remove, open };
}

// What the right side shows for a target: a folder's first entries, or a file's name and size.
function preview(target, { folder = false } = {}) {
  try {
    if (folder) {
      const items = fs.readdirSync(target, { withFileTypes: true })
        .filter((d) => !d.name.startsWith('.'))
        .sort((a, b) => (b.isDirectory() - a.isDirectory()) || a.name.localeCompare(b.name))
        .slice(0, 9).map((d) => ({ name: d.name, folder: d.isDirectory() }));
      return { name: path.basename(target), folder: true, items };
    }
    const st = fs.statSync(target);
    return { name: path.basename(target), folder: false, size: st.size, modified: st.mtimeMs };
  } catch { return null; }
}

function registerEditorIpc({ ipcMain, dialog, shell, getWin, checked, lastExport, file }) {
  const editors = createEditors({ file, home: require('node:os').homedir() });
  // The target is a file opened in this window (its folder for Project folder), or the export just saved.
  const target = (what, p) => {
    if (what === 'export') {
      const x = lastExport();
      return x ? { path: x, folder: false } : null;
    }
    const f = checked(p);
    return what === 'folder' ? { path: path.dirname(f), folder: true } : { path: f, folder: false };
  };
  ipcMain.handle('editors:list', () => editors.list());
  ipcMain.handle('editors:choose', (_e, id) => editors.choose(String(id || '')));
  ipcMain.handle('editors:remember', (_e, on) => editors.setRemember(on === true));
  ipcMain.handle('editors:remove', (_e, id) => editors.remove(String(id || '')));
  ipcMain.handle('editors:add', async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Add an editor', properties: ['openFile'], filters: process.platform === 'win32' ? [{ name: 'Programs', extensions: ['exe'] }] : [] });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    return editors.add(r.filePaths[0]);
  });
  ipcMain.handle('editors:preview', (_e, what, p) => {
    try { const t = target(String(what), p); return t ? preview(t.path, t) : null; } catch { return null; }
  });
  ipcMain.handle('editors:open', async (_e, id, what, p) => {
    let t;
    try { t = target(String(what), p); } catch { return { ok: false, error: 'Open the project in this window first.' }; }
    if (!t) return { ok: false, error: 'Nothing has been exported in this session yet.' };
    return editors.open(String(id || ''), t.path, t);
  });
  ipcMain.handle('editors:download', () => { shell.openExternal(DOWNLOAD); return { ok: true }; });
  return editors;
}

module.exports = { find, addable, createEditors, preview, registerEditorIpc, ON_PATH, DOWNLOAD };
