// Main process: the window, file dialogs and the bridge to the C++ engine.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const { app, BrowserWindow, clipboard, dialog, ipcMain, nativeImage, net, powerMonitor, safeStorage, session, shell } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { findEngine, runEngine, sliceArgs } = require('./engine.cjs');
const { createSlicer, registerSlicerIpc } = require('./slicer.cjs');
const { registerProfileIpc } = require('./profiles.cjs');
const { registerUserPresetIpc } = require('./userpresets.cjs');
const { registerCalibrationIpc } = require('./calibration.cjs');
const { registerHelpIpc } = require('./help.cjs');
const { registerToolsIpc } = require('./tools.cjs');
const { registerConvertIpc } = require('./convert.cjs');
const { registerEditorIpc } = require('./editors.cjs');
const { registerNotesIpc } = require('./notes.cjs');
const { handleSquirrelEvent } = require('./squirrel.cjs');
const { registerPrinterIpc } = require('./printer/ipc.cjs');
const { registerPrintHistoryIpc } = require('./print-history.cjs');
const { registerPathIpc, checkPath } = require('./paths.cjs');
const { registerDoorMonitorIpc } = require('./door-monitor.cjs');
const { registerCloudIpc } = require('./cloud/ipc.cjs');
const { registerShellIpc } = require('./shell-ipc.cjs');
const { registerProjectIpc } = require('./project.cjs');
const { registerProjectHistoryIpc } = require('./project-history.cjs');
const { registerProjectMeshIpc } = require('./project-meshes.cjs');
const { registerMelodyIpc, registerPrinterMelodyIpc } = require('./melodies.cjs');
const { createGcodeExport } = require('./gcode-export.cjs');
const { watchStart } = require('./start-check.cjs');
const { writePlate } = require('./plate.cjs');
const { registerStlExport } = require('./stl-export.cjs');
const { plateOptions, createPrintJobs } = require('./print-jobs.cjs');
const { registerUpdateIpc } = require('./updates.cjs');
const { applyProfileLocation, registerStorageIpc } = require('./storage.cjs');
const { registerLocksIpc } = require('./locks.cjs');
const { registerAuthenticatorIpc } = require('./authenticator.cjs');
const { registerTicketsIpc } = require('./tickets.cjs');
const { registerDrawIpc } = require('./draw.cjs');
const { registerDimSumIpc } = require('./dimsum.cjs');
const { registerVdiskIpc } = require('./vdisk.cjs');
const { registerRqpackIpc } = require('./rqpack-host.cjs');
const { registerExtensionsIpc } = require('./extensions.cjs');
const { registerTestvmIpc } = require('./testvm.cjs');
const { registerInstallerIpc } = require('./installer.cjs');
const { registerOllamaIpc } = require('./ollama.cjs');
const { registerWebAppIpc } = require('./webapp.cjs');
const { registerMinecraftIpc } = require('./minecraft.cjs');
const { registerApiRunnerIpc } = require('./apirunner.cjs');
const { registerForgeIpc } = require('./forge.cjs');
const { registerHubIpc } = require('./hub.cjs');
const { registerSigningIpc } = require('./signing.cjs');
const { registerRunnersIpc } = require('./runners.cjs');
const { registerSealBuildIpc } = require('./sealbuild.cjs');
const { registerMirrorIpc } = require('./mirror.cjs');
const { registerRecordsIpc } = require('./records.cjs');
const { registerBoardIpc } = require('./board.cjs');

const squirrelEvent = handleSquirrelEvent(app);
// The profile folder may have been moved (Where your data lives); this must run before anything
// reads the profile, so every later getPath('userData') gives the folder in use.
const profileLocation = applyProfileLocation(app);

// The bambu-studio-glass command (cli.cjs): --version and --help print and quit; files open in
// the window that is already running when there is one, else in this start's window.
const Cli = require('./cli.cjs');
const cli = squirrelEvent ? null : Cli.parseCommandLine(process.argv, { defaultApp: !!process.defaultApp });
const printOnly = !!cli && (cli.action === 'version' || cli.action === 'help');
const cliRequest = (c) => (c && c.action === 'open' ? { files: Cli.resolveFiles(c.files, process.cwd()), plate: c.plate, printer: c.printer, problems: c.problems } : null);
let cliPending = cliRequest(cli);
let mainInstance = !squirrelEvent && !printOnly;
if (printOnly) {
  const text = cli.action === 'version' ? Cli.versionText(require('./package.json').version) : Cli.helpText();
  process.stdout.write(text + '\n');
  if (cli.problems.length) process.stderr.write(cli.problems.join('\n') + '\n');
  app.exit(cli.problems.length ? 2 : 0);
} else if (mainInstance && !app.requestSingleInstanceLock(cliPending || {})) {
  // Another window is open: it takes this start's files, and this start ends.
  mainInstance = false;
  app.quit();
}
if (process.platform === 'win32') app.setAppUserModelId('com.squirrel.BambuStudioGlass.BambuStudioGlass');

const MODEL_EXT = new Set(['.stl', '.obj']);
const GCODE_EXT = new Set(['.gcode', '.gco', '.g']);
const PROJECT_EXT = new Set(['.3mf']);
// Only files the person picked or dropped may be read.
const allowed = new Set();
let win = null;
let enginePath = null;
let slicer = null;

function allow(p, exts) {
  if (typeof p !== 'string' || !p) return null;
  const full = path.resolve(p);
  if (!exts.has(path.extname(full).toLowerCase())) return null;
  allowed.add(full);
  return full;
}

function checked(p) {
  const full = typeof p === 'string' ? path.resolve(p) : '';
  if (!allowed.has(full)) throw new Error('That file was not opened in this window.');
  return full;
}

function workDir() {
  const dir = path.join(os.tmpdir(), 'bambu-studio-glass');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

let systemLockWatched = false;
function createWindow() {
  win = new BrowserWindow({
    icon: path.join(__dirname, 'ui', 'brand', 'glass-256.png'),
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 640,
    frame: false,
    backgroundColor: '#090b11',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('maximize', () => win.webContents.send('window:state', { maximized: true }));
  win.on('unmaximize', () => win.webContents.send('window:state', { maximized: false }));
  // Words behind a lock close again when this computer locks its screen or goes to sleep.
  if (!systemLockWatched) {
    systemLockWatched = true;
    for (const ev of ['lock-screen', 'suspend']) powerMonitor.on(ev, () => { if (win && !win.isDestroyed()) win.webContents.send('wordlock:system-lock', ev); });
  }
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
}

function registerIpc() {
  ipcMain.handle('engine:version', async () => {
    const res = await runEngine(enginePath, ['version'], { timeoutMs: 15000 });
    return { ...res, path: enginePath };
  });

  // With projects: true the picker also takes 3MF projects, which open as a project.
  ipcMain.handle('model:pick', async (_event, options) => {
    const projects = !!(options && options.projects);
    const r = await dialog.showOpenDialog(win, {
      title: projects ? 'Open a model or 3MF project' : 'Open a model',
      properties: ['openFile'],
      filters: projects
        ? [{ name: 'Models and 3MF projects', extensions: ['stl', 'obj', '3mf'] }, { name: 'Models', extensions: ['stl', 'obj'] }, { name: '3MF projects', extensions: ['3mf'] }]
        : [{ name: 'Models', extensions: ['stl', 'obj'] }],
    });
    if (r.canceled) return null;
    const file = r.filePaths[0];
    return projects && PROJECT_EXT.has(path.extname(file).toLowerCase()) ? allow(file, PROJECT_EXT) : allow(file, MODEL_EXT);
  });

  ipcMain.handle('gcode:pick', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: 'Open G-code',
      properties: ['openFile'],
      filters: [{ name: 'G-code', extensions: ['gcode', 'gco', 'g'] }],
    });
    return r.canceled ? null : allow(r.filePaths[0], GCODE_EXT);
  });

  ipcMain.handle('file:dropped', (_e, p) => {
    const ext = path.extname(String(p || '')).toLowerCase();
    if (MODEL_EXT.has(ext)) return { kind: 'model', path: allow(p, MODEL_EXT) };
    if (GCODE_EXT.has(ext)) return { kind: 'gcode', path: allow(p, GCODE_EXT) };
    if (PROJECT_EXT.has(ext)) return { kind: 'project', path: allow(p, PROJECT_EXT) };
    return { kind: 'unsupported', path: null };
  });

  ipcMain.handle('model:info', async (_e, p, opts = {}) => {
    const args = ['info', checked(p), '--mesh', '--bed', String(Number(opts.bed) || 256)];
    return runEngine(enginePath, args);
  });

  // Tunes added to a printer's start or end G-code in the Melody creator go into its slices.
  const printerMelodies = registerPrinterMelodyIpc({ ipcMain, app });
  const printJobs = createPrintJobs();
  ipcMain.handle('model:slice', async (_e, p, options = {}) => {
    const { plate, estimate, ...input } = options && typeof options === 'object' ? options : {};
    let opts;
    try { opts = plateOptions(input, plate, await slicer.state()); }
    catch (err) { return { ok: false, error: err.message }; }
    // An estimate (Compare to preset on Process settings) slices on this computer into a file of its own,
    // so the plate's sliced G-code and the slice card are left as they are.
    const tag = estimate === 'yours' || estimate === 'preset' ? estimate : '';
    if (tag) opts.destination = 'local';
    // A plate of text alone has no model file; writePlate checks every file the plate names.
    let model = Array.isArray(plate) && plate.length && p == null ? null : checked(p);
    // Identical basenames and repeated slices must never replace another tab’s printable file.
    const dir = fs.mkdtempSync(path.join(workDir(), 'slice-'));
    // Positioned plates retain each part and its Ink. Older engines receive one STL.
    if (Array.isArray(plate) && plate.length) {
      try {
        model = await writePlate(plate, {
          checked, dir, format: opts.positionedPlate ? 'full' : undefined, plateName: opts.plateSettings?.name,
          readMesh: (f) => runEngine(enginePath, ['info', f, '--mesh', '--bed', String(Number(opts.bed) || 256)]),
        });
      } catch (err) {
        return { ok: false, error: String(err && err.message || err) };
      }
    }
    const out = path.join(dir, `${path.basename(model, path.extname(model))}${tag ? `.estimate-${tag}` : ''}.gcode`);
    // The full slicing engine when it is installed, the small walls-only engine otherwise.
    const res = await slicer.slice(model, out, opts, (m) => win && win.webContents.send(tag ? 'slicer:estimate' : 'slicer:progress', tag ? { ...m, estimate: tag } : m))
      || await runEngine(enginePath, sliceArgs(model, out, opts));
    // An estimate only compares times, so it keeps the slice as the engine wrote it.
    if (res.ok && !tag && opts.presets && opts.presets.printer) {
      try {
        const placed = await printerMelodies.applyToFile(out, opts.presets.printer, res.startup_mode);
        if (placed) res.printerMelodies = placed;
      } catch (err) {
        res.printerMelodies = { start: null, end: null, note: `The printer melody could not be added: ${String(err && err.message || err)}` };
      }
    }
    if (res.ok) {
      try { if (!tag) await printJobs.record(out, res); }
      catch (err) { return { ok: false, error: err.message }; }
      allowed.add(path.resolve(out));
    }
    return res;
  });

  registerSlicerIpc({ ipcMain, slicer });
  registerProfileIpc({ ipcMain, slicer });
  registerUserPresetIpc({ ipcMain, app });
  registerCalibrationIpc({ ipcMain, app });
  registerHelpIpc({ ipcMain, app, net, pkg: require('./package.json') });
  registerToolsIpc({ ipcMain, dialog, shell, getWin: () => win });
  registerConvertIpc({ ipcMain, dialog, shell, getWin: () => win, BrowserWindow, nativeImage, session, workDir });
  registerNotesIpc({ ipcMain, clipboard, getWin: () => win, dir: path.join(app.getPath('userData'), 'project-notes') });
  registerPathIpc({ ipcMain, dialog, getWin: () => win });
  const printHistory = registerPrintHistoryIpc({ ipcMain, app, emit: (ch, payload) => { if (win && !win.isDestroyed()) win.webContents.send(ch, payload); } });
  // Prints start through Bambu's network plugin when it is running, as in Bambu Studio.
  let pluginHost = () => null;
  const pluginSend = require('./cloud/plugin-print.cjs').createPluginSender({ getHost: () => pluginHost() });
  registerPrinterIpc({ ipcMain, safeStorage, dialog, app, getWin: () => win, checked, allow, history: printHistory, printJobs, pluginSend });
  registerDoorMonitorIpc({ ipcMain, safeStorage, app, shell, clipboard, checked, printJobs });
  const cloudState = registerCloudIpc({ ipcMain, app, BrowserWindow, shell, getWin: () => win, exposeHost: (get) => { pluginHost = get; } });
  require('./discover-window.cjs').registerDiscover({
    app, BrowserWindow, session, dialog, ipcMain, getWin: () => win, state: cloudState, allow
  });
  const shellParts = registerShellIpc({ ipcMain, app, allow, checked, exts: { model: MODEL_EXT, gcode: GCODE_EXT, project: PROJECT_EXT } });
  registerStorageIpc({ ipcMain, app, dialog, getWin: () => win, location: profileLocation, prefs: shellParts.store, recents: shellParts.recents });
  registerLocksIpc({ ipcMain, app, safeStorage, clipboard });
  registerAuthenticatorIpc({ ipcMain, app, safeStorage, clipboard, dialog, getWin: () => win, fetch: (url, opts) => net.fetch(url, opts) });
  registerTicketsIpc({ ipcMain, app, shell, clipboard, dialog, getWin: () => win });
  registerDrawIpc({ ipcMain, dialog, getWin: () => win });
  registerDimSumIpc({ ipcMain, app, net, nativeImage });
  const vdiskList = registerVdiskIpc({ ipcMain, dialog, shell, app, getWin: () => win });
  // BSG_RQ_GH names a stand-in for the GitHub CLI, used only by the screenshot runner.
  const rqTools = process.env.BSG_RQ_GH ? { gh: process.execPath, ghPre: [process.env.BSG_RQ_GH], env: { ELECTRON_RUN_AS_NODE: '1' } } : {};
  registerRqpackIpc({ ipcMain, shell, getWin: () => win, onDone: vdiskList.addDisk, tools: rqTools });
  registerExtensionsIpc({ ipcMain, dialog, shell, app, getWin: () => win });
  registerTestvmIpc({ ipcMain, dialog, shell, app, safeStorage, clipboard, getWin: () => win, fetch: (url, opts) => net.fetch(url, opts) });
  registerInstallerIpc({ ipcMain, dialog, shell, app, getWin: () => win });
  registerOllamaIpc({ ipcMain, shell, getWin: () => win });
  registerWebAppIpc({ ipcMain, shell, app, getWin: () => win });
  registerMinecraftIpc({ ipcMain, shell, dialog, app, getWin: () => win });
  registerApiRunnerIpc({ ipcMain, dialog, app, safeStorage, getWin: () => win });
  registerForgeIpc({ ipcMain, app, safeStorage, shell, getWin: () => win });
  registerHubIpc({ ipcMain, app, dialog, shell, getWin: () => win });
  registerSigningIpc({ ipcMain, dialog, getWin: () => win });
  registerRunnersIpc({ ipcMain, dialog, getWin: () => win });
  registerSealBuildIpc({ ipcMain, dialog, getWin: () => win });
  registerMirrorIpc({ ipcMain, dialog, getWin: () => win });
  registerRecordsIpc({ ipcMain, app, dialog, getWin: () => win });
  registerBoardIpc({ ipcMain, app, dialog, getWin: () => win });
  registerUpdateIpc({ ipcMain, app, shell, net, getWin: () => win, getPrefs: () => shellParts.store.get() });
  registerProjectMeshIpc({ ipcMain, checked, allow, workDir: () => fs.mkdtempSync(path.join(workDir(), 'import-')) });
  const projectHistory = registerProjectHistoryIpc({ ipcMain, app, dialog, getWin: () => win, checked });
  // A folder chosen in Preferences, Projects and files, used only while it is still there and writable.
  const folderPref = (key) => { const r = checkPath(shellParts.store.get()[key] || '', { kind: 'folder' }); return r.ok && r.path ? r.path : ''; };
  registerProjectIpc({ ipcMain, dialog, getWin: () => win, allow, checked, ext: PROJECT_EXT, history: projectHistory, folder: () => folderPref('projectFolder'),
    meshFor: (ref, bed) => runEngine(enginePath, ['info', checked(ref), '--mesh', '--bed', String(bed.width)]),
  });
  registerMelodyIpc({ ipcMain, app, dialog, getWin: () => win });

  // Preview reads G-code in the app itself, so it can show speed, fan, heat and Ink for every move.
  const { readGcodeFile, request, finish } = createGcodeExport({
    choose: src => dialog.showSaveDialog(win, {
      title: 'Export G-code · Choose a new filename / 匯出 G-code · 請用新檔名',
      defaultPath: path.join(folderPref('gcodeFolder'), path.parse(src).name + '-copy.gcode'),
      filters: [{ name: 'G-code', extensions: ['gcode'] }],
    })
  });
  const editor = event => win && !win.isDestroyed() && event.sender === win.webContents &&
    event.senderFrame === win.webContents.mainFrame;
  ipcMain.handle('gcode:read', async (e, p) => editor(e) && readGcodeFile(checked(p), e.senderFrame));
  registerStlExport({ ipcMain, dialog, getWin: () => win, folder: () => folderPref('projectFolder'), isEditor: editor });
  ipcMain.handle('gcode:export', (e, p, id) => editor(e) && request(checked(p), id, e.senderFrame, () => editor(e)));
  // The last file exported here is one Open in your editor may hand on.
  let lastExport = null;
  ipcMain.handle('gcode:export-finish', async (e, ticket, proceed) => {
    if (!editor(e)) return false;
    const r = await finish(ticket, e.senderFrame, proceed === true);
    if (r && r.ok && r.path) lastExport = path.resolve(r.path);
    return r;
  });
  registerEditorIpc({ ipcMain, dialog, shell, getWin: () => win, checked, lastExport: () => lastExport, file: path.join(app.getPath('userData'), 'editors.json') });

  ipcMain.on('window:minimize', () => win && win.minimize());
  ipcMain.on('window:toggle-maximize', () => {
    if (!win) return;
    if (win.isMaximized()) win.unmaximize(); else win.maximize();
  });
  ipcMain.on('window:close', () => win && win.close());
}

// A second start of the command hands its files to this window and brings it to the front.
app.on('second-instance', (_e, _argv, _cwd, data) => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  const req = data && Array.isArray(data.files) ? data : null;
  if (req) win.webContents.send('cli:open', cliPrepare(req));
});

function cliPrepare(req) {
  return Cli.prepare(req, { allow, exts: { model: MODEL_EXT, gcode: GCODE_EXT, project: PROJECT_EXT }, exists: (f) => fs.existsSync(f) });
}

function registerCliIpc() {
  // The files this start was asked to open, once.
  ipcMain.handle('cli:take', () => { const r = cliPending; cliPending = null; return r ? cliPrepare(r) : null; });
  // The command line page: the command, its launcher and the user PATH, read only.
  ipcMain.handle('cli:path', () => {
    const { COMMAND, binDir, readUserPath } = require('./squirrel.cjs');
    const windows = process.platform === 'win32';
    const base = { platform: process.platform, command: COMMAND, version: require('./package.json').version, help: Cli.helpText(COMMAND), packaged: app.isPackaged };
    if (!windows) return { ...base, entries: Cli.pathEntries(process.env.PATH, null, { windows: false }), launcher: null, found: false, onPath: false };
    const local = process.env.LOCALAPPDATA || path.join(require('node:os').homedir(), 'AppData', 'Local');
    const dir = binDir(local);
    const launcher = path.join(dir, `${COMMAND}.cmd`);
    let value = '', error = null;
    try { value = readUserPath().value; } catch (e) { error = 'Your PATH could not be read.'; }
    const entries = Cli.pathEntries(value, dir, { windows: true });
    return { ...base, entries, launcher, dir, found: fs.existsSync(launcher), onPath: entries.some((x) => x.ours), error };
  });
}

if (mainInstance) app.whenReady().then(() => {
  enginePath = findEngine(process.resourcesPath);
  slicer = createSlicer({ resourcesPath: process.resourcesPath, userDataDir: app.getPath('userData'), safeStorage });
  registerIpc();
  registerCliIpc();
  createWindow();
  if (process.env.BSG_START_CHECK) watchStart(app, win, process.env.BSG_START_CHECK);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
