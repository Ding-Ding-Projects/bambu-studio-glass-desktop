'use strict';
// Print melodies kept with the app's settings, so every new project starts with the
// same picks, plus saving them to a file and reading a file back.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const M = require('./ui/lib/melodies.js');
const { createStore } = require('./store.cjs');

function createMelodyStore(file) {
  const store = createStore(file, { defaults: () => ({ picks: {} }), sanitize: (v) => ({ picks: M.clean(v && v.picks).picks }) });
  return {
    get: () => store.get().picks,
    set: (picks) => store.set('picks', M.clean(picks).picks).picks,
    file,
  };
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
  return store;
}

module.exports = { createMelodyStore, readImport, registerMelodyIpc };
