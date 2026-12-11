'use strict';
// Printer IPC for the main process. Access codes are kept encrypted with the
// operating system's key store (Electron safeStorage) and never sent to the page.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const { LanPrinter, validatePrinter } = require('./bambu-lan.cjs');

function registerPrinterIpc({ ipcMain, safeStorage, dialog, app, getWin, checked, allow }) {
  const file = path.join(app.getPath('userData'), 'printers.json');
  const live = new Map();
  const PRINT_EXT = new Set(['.gcode', '.3mf']);

  const load = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return []; } };
  const save = (list) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(list, null, 2)); };
  const publicView = (p) => ({ id: p.id, name: p.name, host: p.host, serial: p.serial, trusted: !!p.fingerprint, status: live.get(p.id)?.status || { state: 'OFFLINE' } });
  const emit = (ch, payload) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send(ch, payload); };
  const hasAsync = typeof safeStorage.isAsyncEncryptionAvailable === 'function';
  const canEncrypt = async () => (hasAsync ? safeStorage.isAsyncEncryptionAvailable() : safeStorage.isEncryptionAvailable());
  const encrypt = async (t) => (hasAsync ? safeStorage.encryptStringAsync(t) : safeStorage.encryptString(t));
  const secret = async (p) => {
    if (!(await canEncrypt())) return null;
    const buf = Buffer.from(p.code, 'base64');
    if (!hasAsync) return safeStorage.decryptString(buf);
    const r = await safeStorage.decryptStringAsync(buf);
    return typeof r === 'string' ? r : r.result;
  };

  ipcMain.handle('printer:list', () => load().map(publicView));

  ipcMain.handle('printer:add', async (_e, input) => {
    const p = { host: String(input?.host || '').trim(), serial: String(input?.serial || '').trim().toUpperCase(), accessCode: String(input?.accessCode || '').trim(), name: String(input?.name || '').trim().slice(0, 40) };
    const errors = validatePrinter(p);
    if (errors.length) return { ok: false, errors };
    if (!(await canEncrypt())) return { ok: false, errors: ['This computer has no secure key store, so the access code cannot be saved.'] };
    const list = load().filter((x) => x.serial !== p.serial);
    const rec = { id: p.serial, name: p.name || p.serial, host: p.host, serial: p.serial, code: Buffer.from(await encrypt(p.accessCode)).toString('base64'), fingerprint: null };
    list.push(rec); save(list);
    return { ok: true, printer: publicView(rec) };
  });

  ipcMain.handle('printer:remove', (_e, id) => {
    live.get(id)?.disconnect(); live.delete(id);
    save(load().filter((x) => x.id !== id));
    return { ok: true };
  });

  ipcMain.handle('printer:connect', async (_e, id) => {
    const rec = load().find((x) => x.id === id);
    if (!rec) return { ok: false, error: 'Unknown printer' };
    live.get(id)?.disconnect();
    let code = null; try { code = await secret(rec); } catch { code = null; }
    if (!code) return { ok: false, error: 'The saved access code cannot be read on this computer. Remove the printer and add it again.' };
    const pr = new LanPrinter({ host: rec.host, serial: rec.serial, accessCode: code, fingerprint: rec.fingerprint });
    pr.on('trusted', (fp) => { const list = load(); const r = list.find((x) => x.id === id); if (r) { r.fingerprint = fp; save(list); } });
    pr.on('status', (s) => emit('printer:status', { id, status: s }));
    pr.on('error', (e) => emit('printer:error', { id, error: e.message }));
    try { await pr.connect(); } catch (e) { return { ok: false, error: e.message }; }
    live.set(id, pr);
    return { ok: true };
  });

  ipcMain.handle('printer:disconnect', (_e, id) => { live.get(id)?.disconnect(); live.delete(id); return { ok: true }; });

  ipcMain.handle('printer:command', (_e, id, kind, opts) => {
    if (!['pause', 'resume', 'stop', 'light', 'pushall'].includes(kind)) return { ok: false, error: 'Unknown command' };
    const pr = live.get(id); if (!pr) return { ok: false, error: 'Connect to the printer first' };
    try { pr.send(kind, { on: !!opts?.on }); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('printer:pick-file', async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Choose a file to print', properties: ['openFile'], filters: [{ name: 'Print files', extensions: ['gcode', '3mf'] }] });
    return r.canceled ? null : allow(r.filePaths[0], PRINT_EXT);
  });

  ipcMain.handle('printer:send', async (_e, id, p, opts) => {
    const pr = live.get(id); if (!pr) return { ok: false, error: 'Connect to the printer first' };
    let local; try { local = checked(p); } catch (e) { return { ok: false, error: e.message }; }
    try {
      const res = await pr.sendFile(local, { start: opts?.start !== false, plate: Number(opts?.plate) || 1, useAms: !!opts?.useAms },
        (sent, total) => emit('printer:upload', { id, sent, total }));
      return { ok: true, ...res };
    } catch (e) { return { ok: false, error: e.message }; }
  });

  app.on('before-quit', () => { for (const pr of live.values()) pr.disconnect(); });
}

module.exports = { registerPrinterIpc };
