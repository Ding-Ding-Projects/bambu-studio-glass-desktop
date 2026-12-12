'use strict';
// Door monitor deployment assistant: a window that puts the door monitor into Docker on this
// computer or on a Docker host reached over SSH, and looks after it there. It runs only the
// docker command, with the fixed arguments in core.cjs, and shows what Docker prints.
// SPDX-License-Identifier: AGPL-3.0-only
const { app, BrowserWindow, ipcMain, clipboard, shell, nativeTheme, protocol, net: electronNet } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const core = require('./core.cjs');

let win = null;
let current = null;   // the docker command of a running deployment, for Stop
let cancelled = false;
let busy = false;
let logChild = null;  // docker compose logs --follow

// A test or a screen capture can replace these. Nothing else is swapped.
const hooks = { openExternal: (url) => shell.openExternal(url) };

const uiDir = path.join(__dirname, 'ui');
const kitDir = () => (app.isPackaged ? path.join(process.resourcesPath, 'kit') : path.resolve(__dirname, '..', '..', 'app', 'ui'));
const sourceDir = () => core.findSource([app.isPackaged ? path.join(process.resourcesPath, 'source') : null, path.resolve(__dirname, '..', '..')]);
const prefsPath = () => path.join(app.getPath('userData'), 'choices.json');

function send(channel, payload) { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs docker once. `input` goes to standard input and is never logged; `secrets` are removed
// from every line before it is shown.
function run(args, o, { onLine, input, secrets, track = true } = {}) {
  return new Promise((resolve) => {
    let child;
    try { child = spawn('docker', args, { env: core.envFor(o), windowsHide: true }); }
    catch (err) { resolve({ code: -1, out: String(err.message) }); return; }
    if (track) current = child;
    let out = '';
    let rest = '';
    const take = (chunk) => {
      const text = core.redact(chunk.toString(), secrets);
      out += text;
      if (!onLine) return;
      const lines = (rest + text).split(/\r?\n/);
      rest = lines.pop();
      for (const line of lines) if (line.trim()) onLine(line);
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.on('error', (err) => { if (track) current = null; resolve({ code: -1, out: err.code === 'ENOENT' ? 'docker-missing' : err.message }); });
    child.on('close', (code) => { if (track) current = null; if (onLine && rest.trim()) onLine(rest); resolve({ code, out }); });
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
  });
}

function portAnswers(hostName, port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: hostName, port, timeout: 2500 });
    socket.on('connect', () => { socket.destroy(); resolve(true); });
    socket.on('timeout', () => { socket.destroy(); resolve(false); });
    socket.on('error', () => resolve(false));
  });
}

function getJson(url) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: 5000 }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => { try { resolve(JSON.parse(body)); } catch { resolve(null); } });
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.on('error', () => resolve(null));
  });
}

const address = (o) => core.lanAddress(o, os.networkInterfaces());

async function checkDocker(o) {
  const cli = await run(core.commands.version(), o);
  if (cli.code !== 0) return { ok: false, step: 'docker-missing' };
  const compose = await run(core.commands.composeVersion(), o);
  if (compose.code !== 0) return { ok: false, step: 'compose-missing' };
  const engine = await run(core.commands.info(), o);
  if (engine.code !== 0) return { ok: false, step: o.target === 'ssh' ? 'ssh-engine' : 'engine-stopped', detail: engine.out };
  const existing = await run(core.commands.state(), o);
  return { ok: true, docker: cli.out.trim(), compose: compose.out.trim(), engine: engine.out.trim(), existing: existing.code === 0 ? core.parseState(existing.out) : null };
}

async function checkPort(o) {
  const ours = await run(core.commands.ports(), o);
  if (ours.code === 0 && ours.out.split(/\s+/).includes(String(o.port))) return { free: true, ours: true };
  const taken = await portAnswers(address(o), o.port) || (o.target === 'local' && await portAnswers('127.0.0.1', o.port));
  return { free: !taken, ours: false };
}

async function status(o) {
  const st = await run(core.commands.state(), o, { track: false });
  if (st.code !== 0) return { installed: false };
  const ports = await run(core.commands.ports(), o, { track: false });
  const port = Number((ports.out.trim().split(/\s+/)[0]) || o.port);
  return { installed: true, ...core.parseState(st.out), port, url: core.urlFor(address(o), port), target: core.targetName(o) };
}

async function provision(o, request, secrets) {
  const r = await run(core.commands.provision(), o, { input: request, secrets, track: false });
  const reply = core.provisionReply(r.out);
  return { ok: r.code === 0 && Boolean(reply) && reply.ok === true, reply };
}

function options(raw) {
  try { return { o: core.normalize(raw) }; }
  catch (err) { if (err instanceof core.InputError) return { error: { field: err.code, message: err.message } }; throw err; }
}

ipcMain.handle('da:info', () => {
  let choices = null;
  try { choices = JSON.parse(fs.readFileSync(prefsPath(), 'utf8')); } catch { /* first run */ }
  return { source: Boolean(sourceDir()), platform: process.platform, version: app.getVersion(), choices, container: core.CONTAINER, volume: core.VOLUME, defaultPort: core.DEFAULT_PORT };
});

// Choices are remembered on this computer. No password, access code or serial number is kept.
ipcMain.handle('da:save-choices', (_e, c) => {
  const keep = { target: c.target === 'ssh' ? 'ssh' : 'local', ssh: String(c.ssh || '').slice(0, 300), port: Number(c.port) || core.DEFAULT_PORT,
    source: core.SOURCES.includes(c.source) ? c.source : 'build', image: String(c.image || '').slice(0, 200), tag: String(c.tag || '').slice(0, 128),
    handOver: c.handOver === true, signedIn: c.signedIn !== false };
  fs.mkdirSync(path.dirname(prefsPath()), { recursive: true });
  fs.writeFileSync(prefsPath(), JSON.stringify(keep, null, 2));
  return true;
});

ipcMain.handle('da:check', async (_e, raw) => {
  const { o, error } = options(raw);
  if (error) return { ok: false, step: 'input', error };
  const r = await checkDocker(o);
  return r.ok ? r : { ...r, problem: core.problem(r.step, o, r.detail) };
});

ipcMain.handle('da:check-port', async (_e, raw) => {
  const { o, error } = options(raw);
  if (error) return { free: false, error };
  return checkPort(o);
});

ipcMain.handle('da:status', async (_e, raw) => {
  const { o, error } = options(raw);
  if (error) return { installed: false, error };
  return status(o);
});

// One deployment: every step in core.stepsFor, in order. A step that fails ends the run with
// what went wrong, why, and what to do.
ipcMain.handle('da:deploy', async (_e, raw, handOver) => {
  if (busy) return { ok: false, step: 'busy' };
  const { o, error } = options(raw);
  if (error) return { ok: false, step: 'input', error };
  let request = null;
  const secrets = [];
  if (handOver && handOver.printer) {
    try { request = core.provisionRequest({ printer: handOver.printer }); }
    catch (err) { if (err instanceof core.InputError) return { ok: false, step: 'input', error: { field: err.code, message: err.message } }; throw err; }
    secrets.push(String(handOver.printer.accessCode || '').trim(), String(handOver.printer.serial || '').trim());
  }
  busy = true; cancelled = false;
  const log = (line) => send('da:log', line);
  let now = null; let startedAt = 0;
  const begin = (id) => { now = id; startedAt = Date.now(); send('da:step', { id, state: 'now' }); };
  const pass = (detail) => send('da:step', { id: now, state: 'done', ms: Date.now() - startedAt, detail });
  const fail = (code, detail) => {
    send('da:step', { id: now, state: 'failed', ms: Date.now() - startedAt });
    return { ok: false, step: now, problem: core.problem(cancelled ? 'cancelled' : code, o, detail) };
  };
  try {
    send('da:steps', core.stepsFor(o, { handOver: Boolean(request) }));
    const source = sourceDir();
    const file = source ? core.composeFile(source) : null;

    begin('docker');
    const docker = await checkDocker(o);
    if (cancelled || !docker.ok) return fail(docker.step, docker.detail);
    log(`${docker.docker}, Compose ${docker.compose}, engine ${docker.engine} on ${core.targetName(o)}`);
    pass(`Engine ${docker.engine.split(' ')[0]}`);

    begin('port');
    const port = await checkPort(o);
    if (cancelled || !port.free) return fail('port');
    pass(port.ours ? 'Already the door monitor\'s' : 'Free');

    begin('image');
    if (!file) return fail('source');
    if (o.source === 'build') {
      log(`docker ${core.commands.build('door-monitor/compose.yaml').join(' ')}`);
      const built = await run(core.commands.build(file), o, { onLine: log });
      if (cancelled || built.code !== 0) return fail('build', built.out);
      pass('Built');
    } else if (o.source === 'pull') {
      log(`docker ${core.commands.pull('door-monitor/compose.yaml').join(' ')}`);
      const pulled = await run(core.commands.pull(file), o, { onLine: log });
      if (cancelled) return fail('cancelled');
      if (pulled.code !== 0) {
        // Without the registry an image already on the target still works; say so rather than fail.
        const present = await run(core.commands.imagePresent(o), o);
        if (present.code !== 0) return fail('pull', pulled.out);
        log(`Could not pull ${core.imageName(o)}; using the copy already on ${core.targetName(o)}.`);
        pass('Copy already there');
      } else pass('Pulled');
    } else {
      const present = await run(core.commands.imagePresent(o), o);
      if (cancelled || present.code !== 0) return fail('present');
      pass('Found');
    }

    begin('start');
    log(`docker ${core.commands.up('door-monitor/compose.yaml').join(' ')}`);
    const up = await run(core.commands.up(file), o, { onLine: log });
    if (cancelled || up.code !== 0) return fail('start', up.out);
    pass('Started');

    begin('health');
    let healthy = false;
    for (let i = 0; i < core.HEALTH_TRIES && !cancelled; i += 1) {
      const h = await run(core.commands.health(), o);
      if (h.out.trim() === 'healthy') { healthy = true; break; }
      await sleep(2000);
    }
    if (cancelled || !healthy) return fail('health');
    pass('Healthy');

    if (request) {
      begin('printer');
      const handed = await provision(o, request, secrets);
      request = null;
      if (cancelled || !handed.ok) return fail('printer', handed.reply && handed.reply.error ? `The door monitor answered: ${handed.reply.error}` : '');
      log('The printer details went to the door monitor. They are not in this log.');
      pass('Accepted');
    }

    begin('reach');
    const url = core.urlFor(address(o), o.port);
    const reply = await getJson(`${url}healthz`);
    if (!reply || !reply.ok) return fail('reach');
    pass(url);
    log(`Door monitor ${reply.version} is running on ${core.targetName(o)}: ${url}`);
    return { ok: true, url, version: String(reply.version || ''), status: await status(o) };
  } finally {
    busy = false; request = null;
  }
});

ipcMain.handle('da:cancel', () => { cancelled = true; if (current) current.kill(); return true; });

// Opens the page. Signed in: with a link from the container that works once, for five minutes.
ipcMain.handle('da:open', async (_e, raw, { signedIn = false } = {}) => {
  const { o, error } = options(raw);
  if (error) return { ok: false, error };
  const st = await status(o);
  if (!st.installed) return { ok: false, message: 'The door monitor is not installed there.' };
  let url = st.url; let signed = false;
  if (signedIn) {
    const r = await provision(o, '{}', []);
    const login = core.loginPath(r.reply);
    if (login) { url = st.url + login.slice(1); signed = true; }
  }
  if (!core.safeUrl(url)) return { ok: false, message: 'The address did not look right, so it was not opened.' };
  await hooks.openExternal(url);
  return { ok: true, signed, url: st.url };
});

ipcMain.handle('da:copy', (_e, text) => { clipboard.writeText(String(text)); return true; });

// A new page password, typed twice in the window. It goes to the container on standard input
// and signs every browser out. It is never logged or kept.
ipcMain.handle('da:set-password', async (_e, raw, password) => {
  const { o, error } = options(raw);
  if (error) return { ok: false, error };
  let request;
  try { request = core.provisionRequest({ password, replacePassword: true }); }
  catch (err) { if (err instanceof core.InputError) return { ok: false, message: err.message }; throw err; }
  const r = await provision(o, request, [password]);
  return { ok: r.ok && r.reply.passwordSet === true, message: r.ok ? '' : 'The door monitor did not take the password. Check that it is running.' };
});

ipcMain.handle('da:hand-over', async (_e, raw, printer) => {
  const { o, error } = options(raw);
  if (error) return { ok: false, error };
  let request;
  try { request = core.provisionRequest({ printer }); }
  catch (err) { if (err instanceof core.InputError) return { ok: false, field: err.code, message: err.message }; throw err; }
  const r = await provision(o, request, [String(printer.accessCode || ''), String(printer.serial || '')]);
  return { ok: r.ok, message: r.ok ? '' : 'The door monitor did not accept the printer details. Check that it is running.' };
});

function stopLogs() { if (logChild) { logChild.kill(); logChild = null; } }
ipcMain.handle('da:logs', (_e, raw, on) => {
  stopLogs();
  if (!on) return true;
  const { o, error } = options(raw);
  const source = sourceDir();
  if (error || !source) return false;
  const child = spawn('docker', core.commands.logs(core.composeFile(source), { follow: true }), { env: core.envFor(o), windowsHide: true });
  logChild = child;
  let rest = '';
  const take = (chunk) => { const lines = (rest + chunk.toString()).split(/\r?\n/); rest = lines.pop(); for (const l of lines) if (l.trim()) send('da:log', l); };
  child.stdout.on('data', take); child.stderr.on('data', take);
  child.on('error', () => { if (logChild === child) logChild = null; });
  child.on('close', () => { if (logChild === child) { logChild = null; send('da:logs-ended', true); } });
  return true;
});

ipcMain.handle('da:stop', async (_e, raw) => {
  const { o, error } = options(raw);
  const source = sourceDir();
  if (error || !source) return { ok: false };
  stopLogs();
  const r = await run(core.commands.stop(core.composeFile(source)), o, { onLine: (l) => send('da:log', l), track: false });
  return { ok: r.code === 0, status: await status(o) };
});

// Removing takes two turned keys and a full slide in the window; nothing is typed. When that
// dialog opens the window asks for a one-time ticket, and removing only goes ahead with it, so a
// page that skipped the dialog cannot remove. A ticket works once, for two minutes.
let removeTicket = null;
ipcMain.handle('da:remove-ticket', () => {
  removeTicket = { id: require('node:crypto').randomUUID(), until: Date.now() + 120000 };
  return removeTicket.id;
});
ipcMain.handle('da:remove', async (_e, raw, { ticket, removeData = false } = {}) => {
  const valid = removeTicket && ticket === removeTicket.id && Date.now() < removeTicket.until;
  removeTicket = null;
  if (!valid) return { ok: false, message: 'Turn both keys and slide all the way to remove.' };
  const { o, error } = options(raw);
  const source = sourceDir();
  if (error || !source) return { ok: false };
  stopLogs();
  const r = await run(core.commands.down(core.composeFile(source), { removeData: removeData === true }), o, { onLine: (l) => send('da:log', l), track: false });
  return { ok: r.code === 0, status: await status(o) };
});

ipcMain.on('da:window', (_e, what) => {
  if (!win) return;
  if (what === 'close') win.close();
  if (what === 'minimize') win.minimize();
});

protocol.registerSchemesAsPrivileged([{ scheme: 'bsg', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

function createWindow() {
  // The window's own files and the interface kit are served under one address, so the page
  // can use the same kit as the desktop app without a second copy.
  protocol.handle('bsg', (request) => {
    const file = core.pageFile(new URL(request.url).pathname, { ui: uiDir, kit: kitDir() });
    if (!file || !fs.existsSync(file)) return new Response('Not found', { status: 404 });
    return electronNet.fetch(pathToFileURL(file).toString());
  });
  win = new BrowserWindow({
    width: 1200, height: 840, minWidth: 940, minHeight: 660, frame: false, show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#090b11' : '#eef1f7',
    title: 'Door monitor deployment assistant',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.once('ready-to-show', () => win.show());
  win.loadURL('bsg://assistant/index.html');
}

app.on('window-all-closed', () => { if (current) current.kill(); stopLogs(); app.quit(); });
app.whenReady().then(createWindow);

module.exports = { hooks };
