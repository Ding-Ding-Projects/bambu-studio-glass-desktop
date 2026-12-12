'use strict';
// Bambu Studio Glass build assistant: a window over the repository's own build.bat
// and build-installer.bat. It runs exactly those scripts and shows their output.
const { app, BrowserWindow, ipcMain, dialog, clipboard, shell, nativeTheme } = require('electron');
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const core = require('./core.cjs');

let win = null;
let child = null;
let stopping = false;

const bundleDir = () => (app.isPackaged ? path.join(process.resourcesPath, 'source') : path.join(__dirname, 'source-bundle'));
const unpackRoot = () => (process.platform === 'win32' && process.env.LOCALAPPDATA
  ? path.join(process.env.LOCALAPPDATA, 'BambuStudioGlass', 'source')
  : path.join(app.getPath('userData'), 'source'));

function vswhere() {
  const exe = path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  if (!fs.existsSync(exe)) return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile(exe, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'catalog_productDisplayVersion'],
      { windowsHide: true, timeout: 15000 }, (err, out) => resolve(err ? null : (String(out).trim() || null)));
  });
}

function send(channel, payload) { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); }

function createWindow() {
  win = new BrowserWindow({
    width: 1120, height: 800, minWidth: 900, minHeight: 640, frame: false, show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#090b11' : '#eef1f7',
    title: 'Bambu Studio Glass build assistant',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
}

function sourceInfo() {
  const checkout = core.findCheckout([process.env.PORTABLE_EXECUTABLE_DIR, process.cwd(), path.resolve(__dirname, '..', '..')]);
  let bundle = null;
  try { const m = core.readBundle(bundleDir()); if (m) bundle = { commit: m.commit, files: m.files.length, bytes: m.files.reduce((a, f) => a + f.size, 0) }; } catch (err) { bundle = { error: err.message }; }
  return { checkout, bundle, platform: process.platform };
}

ipcMain.handle('ba:info', () => sourceInfo());
ipcMain.handle('ba:pick-folder', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose the Bambu Studio Glass source folder', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  return r.filePaths[0];
});
ipcMain.handle('ba:check-folder', (_e, dir) => ({ ok: core.isSourceFolder(dir), dir }));
ipcMain.handle('ba:use-bundle', () => core.unpackBundle(bundleDir(), unpackRoot()));
ipcMain.handle('ba:tools', async (_e, dir) => {
  const vs = process.platform === 'win32' ? await vswhere() : null;
  return core.toolStates(dir, { vswhere: () => vs });
});

ipcMain.handle('ba:start', (_e, { job, folder, publish }) => {
  if (child) throw new Error('A build is already running.');
  if (!core.isSourceFolder(folder)) throw new Error('That folder is not a Bambu Studio Glass source folder.');
  const cmd = core.jobCommand(job, folder, { publish });
  send('ba:log', `${cmd.display}\n`);
  stopping = false;
  child = spawn(cmd.file, cmd.args, { cwd: cmd.cwd, windowsVerbatimArguments: cmd.windowsVerbatimArguments, windowsHide: true, env: { ...process.env, NO_COLOR: '1' } });
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (d) => send('ba:log', d));
  child.stderr.on('data', (d) => send('ba:log', d));
  child.on('error', (err) => { send('ba:log', `\nCould not start: ${err.message}\n`); });
  child.on('close', (code) => {
    send('ba:done', { code, stopped: stopping, output: core.outputFolder(job, folder) });
    child = null;
  });
  return { pid: child.pid };
});

ipcMain.handle('ba:stop', () => {
  if (!child) return false;
  stopping = true;
  // Stop the whole tree: cmd.exe, PowerShell and whatever they started.
  if (process.platform === 'win32') execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
  else child.kill('SIGTERM');
  return true;
});
ipcMain.handle('ba:copy', (_e, text) => { clipboard.writeText(String(text)); return true; });
ipcMain.handle('ba:open-output', async (_e, dir) => {
  if (!dir || !fs.existsSync(dir)) return 'The output folder does not exist yet. Run a build first.';
  return shell.openPath(dir);
});
ipcMain.on('ba:window', (_e, what) => {
  if (!win) return;
  if (what === 'close') win.close();
  if (what === 'minimize') win.minimize();
});

app.on('window-all-closed', () => {
  if (child && process.platform === 'win32') execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => app.quit());
  else app.quit();
});
app.whenReady().then(createWindow);
