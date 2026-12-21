'use strict';
// Bambu account: first-start terms, automatic plugin download in the background,
// and sign-in through Bambu's own page. No user experience tracking anywhere.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const { ensurePlugin, verifySignatures, pluginDir, installedInfo, isTrustedUrl } = require('./plugin.cjs');
const { CloudHost, findCloudHost } = require('./host.cjs');

const TERMS_VERSION = 1;

// The plugin creates "<logDir>/log" with a non-recursive create_directory, so every
// parent must already exist or init fails with "cannot find the path specified".
function prepareHostFolders(userData) {
  const configDir = path.join(userData, 'bambu');
  const logDir = path.join(userData, 'logs');
  for (const dir of [configDir, logDir, path.join(logDir, 'log')]) fs.mkdirSync(dir, { recursive: true });
  return { configDir, logDir };
}

// exposeHost receives a function that returns the running plugin host (or null), so printing
// can go through the same plugin as sign-in.
function registerCloudIpc({ ipcMain, app, BrowserWindow, shell, getWin, exposeHost }) {
  const settingsFile = path.join(app.getPath('userData'), 'settings.json');
  const readSettings = () => { try { return JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch { return {}; } };
  const writeSettings = (patch) => { const s = { ...readSettings(), ...patch }; fs.mkdirSync(path.dirname(settingsFile), { recursive: true }); fs.writeFileSync(settingsFile, JSON.stringify(s, null, 2)); return s; };
  const emit = (ch, m) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send(ch, m); };

  let plugin = { state: 'idle', version: installedInfo(app.getPath('userData'))?.version || null, error: null };
  let account = { signedIn: false, name: null, host: null };
  let host = null;
  let running = null;

  const setPlugin = (p) => { plugin = { ...plugin, ...p }; emit('cloud:plugin', plugin); };
  const settings = () => { const s = readSettings(); return { termsAccepted: s.termsVersion === TERMS_VERSION && !!s.termsAcceptedAt, termsDeclined: !!s.termsDeclined, autoPlugin: s.autoPlugin !== false, region: s.region === 'CN' ? 'CN' : 'US' }; };

  async function startHost() {
    if (host?.ready) return;
    if (host) await host.stop();
    const exe = findCloudHost(process.resourcesPath);
    if (!exe) throw new Error('The plugin host program is missing from this build');
    const h = new CloudHost(exe);
    try {
      await h.start();
      const ud = app.getPath('userData');
      const dir = pluginDir(ud);
      verifySignatures(dir, { installed: true });
      const load = await h.call('load', dir);
      if (!load.ok) throw new Error(load.error);
      // Which print calls this plugin version exports (connect, local, record, cloud, verify).
      h.printCaps = load.print && typeof load.print === 'object' ? load.print : null;
      const certDir = [path.join(process.resourcesPath || '', 'cert'), path.join(__dirname, '..', 'resources', 'cert')].find((d) => fs.existsSync(path.join(d, 'slicer_base64.cer'))) || '';
      const { configDir, logDir } = prepareHostFolders(ud);
      const init = await h.call('init', [configDir, logDir, certDir, settings().region].join('\t'));
      if (!init.ok) throw new Error(init.error);
      host = h;
      await refreshAccount();
    } catch (error) {
      host = h;
      await h.stop();
      host = null;
      throw error;
    }
  }

  async function refreshAccount() {
    if (!host) return account;
    const s = await host.call('status');
    if (s.ok) account = { signedIn: !!s.signedIn, name: s.name || null, host: s.host || null };
    emit('cloud:account', account);
    return account;
  }

  // Background: check Bambu's server, download and install when needed, then start the host.
  function runPluginUpdate() {
    if (running) return running;
    running = (async () => {
      try {
        if (host && !host.ready) {
          await host.stop();
          host = null;
        }
        const r = await ensurePlugin({ userData: app.getPath('userData'), country: settings().region, activate: startHost, canReplace: () => !host, onState: (state) => { if (state !== 'ready') setPlugin({ state, error: null }); } });
        setPlugin({ state: 'ready', version: r.version, justInstalled: r.updated });
      } catch (e) {
        setPlugin({ state: 'error', error: e.message });
      } finally { running = null; }
    })();
    return running;
  }

  exposeHost?.(() => (host?.ready ? host : null));

  ipcMain.handle('cloud:state', () => ({ ...settings(), plugin, account }));

  ipcMain.handle('cloud:accept-terms', () => {
    writeSettings({ termsVersion: TERMS_VERSION, termsAcceptedAt: new Date().toISOString(), termsDeclined: false });
    if (settings().autoPlugin) runPluginUpdate();
    return settings();
  });
  ipcMain.handle('cloud:decline-terms', () => { writeSettings({ termsDeclined: true, termsAcceptedAt: null }); return settings(); });
  ipcMain.handle('cloud:set-auto', (_e, on) => { writeSettings({ autoPlugin: !!on }); if (on && settings().termsAccepted) runPluginUpdate(); return settings(); });
  ipcMain.handle('cloud:set-region', (_e, region) => { writeSettings({ region: region === 'CN' ? 'CN' : 'US' }); return settings(); });
  ipcMain.handle('cloud:download-now', () => { if (!settings().termsAccepted) return { ok: false, error: 'Agree to the terms first' }; runPluginUpdate(); return { ok: true }; });

  ipcMain.handle('cloud:signin', async () => {
    if (!host) return { ok: false, error: 'The Bambu network plugin is not ready yet' };
    const st = await host.call('status');
    const base = st.host && isTrustedUrl(st.host) ? st.host.replace(/\/+$/, '') : 'https://bambulab.com';
    const win = new BrowserWindow({
      parent: getWin(), modal: true, width: 520, height: 720, title: 'Sign in to Bambu Lab', autoHideMenuBar: true,
      webPreferences: { preload: path.join(__dirname, 'signin-preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, partition: 'persist:bambu-signin' },
    });
    win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
    win.webContents.on('will-navigate', (e, url) => { if (!isTrustedUrl(url)) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); } });
    win.loadURL(`${base}/sign-in`);
    return { ok: true };
  });

  ipcMain.on('cloud:page-message', async (e, raw) => {
    const frameUrl = e.senderFrame && e.senderFrame.url;
    if (!frameUrl || !isTrustedUrl(frameUrl)) return;
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    const sender = BrowserWindow.fromWebContents(e.sender);
    if (msg.command === 'user_login' && host) {
      const r = await host.call('change_user', JSON.stringify(msg));
      await refreshAccount();
      if (r.signedIn && sender) sender.close();
      if (!r.signedIn) emit('cloud:error', 'Bambu Lab did not accept the sign-in. Try again.');
    } else if (msg.command === 'thirdparty_login' && msg.data && typeof msg.data.url === 'string' && /^https:\/\//.test(msg.data.url)) {
      shell.openExternal(msg.data.url);
    }
  });

  ipcMain.handle('cloud:signout', async () => { if (host) { await host.call('logout'); await refreshAccount(); } return account; });

  app.whenReady().then(() => {
    const s = settings();
    if (s.termsAccepted && s.autoPlugin) setTimeout(runPluginUpdate, 1500);
  });
  app.on('before-quit', () => { if (host) host.stop().catch(() => {}); });
  return () => ({ ...settings(), account: { restricted: account.restricted, modelsDisabled: account.modelsDisabled, makerlabDisabled: account.makerlabDisabled } });
}

module.exports = { registerCloudIpc, prepareHostFolders, TERMS_VERSION };
