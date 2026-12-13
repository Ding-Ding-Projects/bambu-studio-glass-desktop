// Isolate all third-party pages from the editor and its file bridge.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs/promises');
const { createDiscover, isOfficial, isMedia, regionHosts } = require('./discover.cjs');

const extensions = new Set(['.stl', '.obj', '.3mf']);
const MAX = 128 * 1024 * 1024;
function access(state) {
  const enabled = !!state?.termsAccepted && !state.termsDeclined && !state.localOnly && !state.account?.restricted;
  return { region: state?.region === 'CN' ? 'cn' : 'global',
    staff: enabled && !state.modelsDisabled && !state.account?.modelsDisabled,
    labs: enabled && !state.makerlabDisabled && !state.account?.makerlabDisabled };
}
function canOpen(url, options) {
  if (!isOfficial(url, options.region)) return false;
  const { pathname } = new URL(url);
  if (/^\/(?:[a-zA-Z-]+\/)?makerlab(?:\/|$)/.test(pathname)) return options.labs;
  if (/^\/(?:[a-zA-Z-]+\/)?models(?:\/|$)/.test(pathname)) return options.staff;
  return options.staff && options.labs;
}
function validDownload(name, chain, region, size) {
  return typeof name === 'string' && extensions.has(path.extname(name).toLowerCase()) &&
    Number.isSafeInteger(size) && size >= 0 && size <= MAX && !!chain.length &&
    chain.every(url => isOfficial(url, region) || isMedia(url, region));
}

function registerDiscover({ app, BrowserWindow, session, dialog, ipcMain, getWin, state, allow }) {
  const source = createDiscover({ dataDir: app.getPath('userData') });
  let panel;
  function editor(event) {
    const win = getWin();
    return win && !win.isDestroyed() && event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame;
  }
  ipcMain.handle('discover:list', async (event, options) => {
    if (!editor(event)) return null;
    const policy = access(state());
    const result = await source.list({ ...policy, refresh: options?.refresh === true });
    return JSON.stringify(access(state())) === JSON.stringify(policy) ? result : null;
  });
  ipcMain.handle('discover:open', async (event, url) => {
    if (!editor(event)) return false;
    const { region } = access(state());
    const allowed = value => {
      const current = access(state());
      return region === current.region && canOpen(value, current);
    };
    if (!allowed(url)) return false;
    const parent = getWin();
    panel?.destroy();
    const isolated = session.fromPartition('discover-' + randomUUID(), { cache: false });
    isolated.setPermissionRequestHandler((_w, _permission, respond) => respond(false));
    isolated.setPermissionCheckHandler(() => false);
    isolated.setDevicePermissionHandler(() => false);
    const win = panel = new BrowserWindow({
      parent, width: 1140, height: 800, autoHideMenuBar: true, title: 'MakerWorld',
      webPreferences: { session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false,
        webviewTag: false, webSecurity: true, devTools: false, navigateOnDragDrop: false }
    });
    win.removeMenu();
    const page = win.webContents;
    const valid = () => !win.isDestroyed() && !parent.isDestroyed() && allowed(page.getURL() || url);
    const timer = setInterval(() => { if (!allowed(url)) win.destroy(); }, 1000);
    win.once('closed', () => {
      clearInterval(timer);
      if (panel === win) panel = null;
      isolated.webRequest.onBeforeRequest(null);
      isolated.removeAllListeners('will-download');
      isolated.clearStorageData().catch(() => {});
    });
    page.setWindowOpenHandler(({ url: target }) => {
      if (allowed(target)) page.loadURL(target).catch(() => {});
      return { action: 'deny' };
    });
    for (const eventName of ['will-navigate', 'will-redirect']) {
      page.on(eventName, (e, target) => { if (!allowed(target)) e.preventDefault(); });
    }
    isolated.webRequest.onBeforeRequest((details, done) => {
      const target = details.url;
      const host = regionHosts(region);
      const allowedAsset = isMedia(target, region) || isOfficial(target, region) ||
        target.startsWith('https://' + host.api + '/') || target.startsWith('data:') ||
        target.startsWith('blob:https://' + host.web + '/');
      done({ cancel: !(details.resourceType === 'mainFrame' ? allowed(target) : allowedAsset) });
    });
    let pending = false;
    isolated.on('will-download', (e, item, sender) => {
      const name = item.getFilename();
      if (pending || !valid() || sender !== page || !validDownload(name, item.getURLChain(), region, item.getTotalBytes())) {
        const error = pending ? 'busy' : !extensions.has(path.extname(name).toLowerCase()) ? 'type'
          : item.getTotalBytes() > MAX ? 'size' : 'source';
        e.preventDefault();
        if (valid()) parent.webContents.send('discover:import', { error });
        return;
      }
      pending = true;
      const ext = path.extname(name).toLowerCase();
      const file = path.join(app.getPath('temp'), 'glass-' + randomUUID() + ext);
      item.setSavePath(file);
      let oversized = false;
      item.on('updated', () => {
        oversized = item.getReceivedBytes() > MAX;
        if (!valid() || oversized) item.cancel();
      });
      item.once('done', async (_event, outcome) => {
        let keep = false;
        try {
          if (!valid()) return;
          const size = (await fs.stat(file)).size;
          if (outcome !== 'completed' || !size || size > MAX) throw Error();
          const answer = await dialog.showMessageBox(win, {
            type: 'question', title: 'Review MakerWorld download / 檢查下載',
            message: 'Import into Prepare? / 匯入準備工作區？',
            detail: name.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, 200) +
              '\n' + ext + ' · ' + size.toLocaleString() + ' bytes · ' + regionHosts(region).web +
              '\nReview the model before slicing. Nothing is sent to a printer.\n切片前請檢查模型。唔會自動傳送到打印機。',
            buttons: ['Cancel / 取消', 'Import / 匯入'], defaultId: 0, cancelId: 0
          });
          if (!valid() || answer.response !== 1 || !allow(file, extensions)) return;
          parent.webContents.send('discover:import', { path: file, project: ext === '.3mf' });
          keep = true;
          win.close();
        } catch { if (valid()) parent.webContents.send('discover:import', { error: oversized ? 'size' : 'download' }); }
        finally { pending = false; if (!keep) await fs.unlink(file).catch(() => {}); }
      });
    });
    try { await page.loadURL(url); return true; }
    catch { if (!win.isDestroyed()) win.destroy(); return false; }
  });
}
module.exports = { registerDiscover, access, canOpen, validDownload };
