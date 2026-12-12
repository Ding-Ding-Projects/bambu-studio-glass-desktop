'use strict';
// Print melodies kept with the app's settings, so every new project starts with the
// same picks, plus saving them to a file and reading a file back.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const M = require('./ui/lib/melodies.js');
const MM = require('./ui/lib/melody-model.js');
const { createStore } = require('./store.cjs');

function createMelodyStore(file) {
  const store = createStore(file, { defaults: () => ({ picks: {} }), sanitize: (v) => ({ picks: M.clean(v && v.picks).picks }) });
  return {
    get: () => store.get().picks,
    set: (picks) => store.set('picks', M.clean(picks).picks).picks,
    file,
  };
}

// The Melody creator's tune in progress, kept so closing the app loses nothing.
function createDraftStore(file) {
  const store = createStore(file, { defaults: () => ({ melody: null }), sanitize: (v) => ({ melody: MM.clean(v && v.melody) }) });
  return { get: () => store.get().melody, set: (m) => store.set('melody', MM.clean(m)).melody, file };
}

async function readMelodyFile(file) {
  let stat;
  try { stat = await fs.promises.stat(file); } catch { return { ok: false, error: 'That file could not be opened.' }; }
  if (!stat.isFile() || stat.size > MM.FILE_LIMIT) return { ok: false, error: 'The file is too big to be a melody.' };
  try { return { ok: true, melody: MM.fromJson(await fs.promises.readFile(file, 'utf8')) }; } catch (e) { return { ok: false, error: e.message }; }
}

async function readImport(file) {
  let stat;
  try { stat = await fs.promises.stat(file); } catch { return { ok: false, error: 'That file could not be opened.' }; }
  if (!stat.isFile() || stat.size > 256 * 1024) return { ok: false, error: 'This file is too big to be a melody file.' };
  return M.importText(await fs.promises.readFile(file, 'utf8'));
}

function registerMelodyIpc({ ipcMain, app, dialog, getWin }) {
  const store = createMelodyStore(path.join(app.getPath('userData'), 'melody-picks.json'));
  ipcMain.handle('melodies:get', () => store.get());
  ipcMain.handle('melodies:set', (_e, picks) => store.set(picks));
  ipcMain.handle('melodies:export', async (_e, picks) => {
    const r = await dialog.showSaveDialog(getWin(), { title: 'Export melody picks', defaultPath: 'print-melodies.json', filters: [{ name: 'Melody picks', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    await fs.promises.writeFile(r.filePath, M.exportText(picks && typeof picks === 'object' ? picks : store.get()));
    return { ok: true, name: path.basename(r.filePath) };
  });
  // Reads and checks a file. Nothing is replaced here: the window applies the picks
  // and can undo them.
  ipcMain.handle('melodies:import', async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Import melody picks', properties: ['openFile'], filters: [{ name: 'Melody picks', extensions: ['json'] }] });
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, canceled: true };
    const res = await readImport(r.filePaths[0]);
    return res.ok ? { ...res, name: path.basename(r.filePaths[0]) } : res;
  });

  // ---------- Melody creator ----------
  const draft = createDraftStore(path.join(app.getPath('userData'), 'melody-draft.json'));
  ipcMain.handle('melody:draft-get', () => draft.get());
  ipcMain.handle('melody:draft-set', (_e, m) => draft.set(m));
  ipcMain.handle('melody:save', async (_e, raw) => {
    const m = MM.clean(raw);
    if (!m) return { ok: false, error: 'This tune cannot be saved.' };
    const p = MM.problem(m);
    if (p) return { ok: false, error: MM.problemText(p) };
    const base = (m.name || 'melody').replace(/[^\w\- ]+/g, '').trim() || 'melody';
    const r = await dialog.showSaveDialog(getWin(), { title: 'Save melody', defaultPath: `${base}.json`, filters: [{ name: 'Melody', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    try { await fs.promises.writeFile(r.filePath, MM.toJson(m)); } catch { return { ok: false, error: `Could not write ${path.basename(r.filePath)}.` }; }
    return { ok: true, name: path.basename(r.filePath) };
  });
  ipcMain.handle('melody:open', async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Open melody', properties: ['openFile'], filters: [{ name: 'Melody', extensions: ['json'] }] });
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, canceled: true };
    const res = await readMelodyFile(r.filePaths[0]);
    return res.ok ? { ...res, name: path.basename(r.filePaths[0]) } : { ...res, error: `${path.basename(r.filePaths[0])}: ${res.error}` };
  });
  return store;
}

module.exports = { createMelodyStore, createDraftStore, readImport, readMelodyFile, registerMelodyIpc };
