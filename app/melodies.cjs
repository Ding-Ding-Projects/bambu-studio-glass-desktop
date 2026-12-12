'use strict';
// Print melodies kept with the app's settings, so every new project starts with the
// same picks, plus saving them to a file and reading a file back.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const M = require('./ui/lib/melodies.js');
const MM = require('./ui/lib/melody-model.js');
const PM = require('./ui/lib/printer-melodies.js');
const { createStore } = require('./store.cjs');

function createMelodyStore(file) {
  // random: the stages that play a different tune at every slice, with the next and last tune of each.
  const store = createStore(file, {
    defaults: () => ({ picks: {}, random: M.cleanRandom(null) }),
    sanitize: (v) => ({ picks: M.clean(v && v.picks).picks, random: M.cleanRandom(v && v.random) }),
  });
  return {
    get: () => store.get().picks,
    set: (picks) => store.set('picks', M.clean(picks).picks).picks,
    getRandom: () => store.get().random,
    setRandom: (r) => store.set('random', M.cleanRandom(r)).random,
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
  ipcMain.handle('melodies:random-get', () => store.getRandom());
  ipcMain.handle('melodies:random-set', (_e, r) => store.setRandom(r));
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

// ---------- Printer start and end G-code ----------
// "Add to start G-code" and "Add to end G-code": a creator tune kept for each printer preset and
// side, put into every slice for that printer (see ui/lib/printer-melodies.js).
const MAX_PRINTERS = 100;
const printerName = (v) => typeof v === 'string' && v.length > 0 && v.length <= 200 && !/[\u0000-\u001f\u007f\u2028\u2029]/.test(v);
function cleanPrinterMelodies(raw) {
  const out = {};
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  for (const name of Object.keys(src).slice(0, MAX_PRINTERS)) {
    if (!printerName(name)) continue;
    const entry = {};
    for (const side of PM.SIDES) {
      const m = MM.clean(src[name] && src[name][side]);
      if (m && m.steps.length && !MM.problem(m, true)) entry[side] = m;
    }
    if (Object.keys(entry).length) out[name] = entry;
  }
  return out;
}

function createPrinterMelodyStore(file) {
  const store = createStore(file, { defaults: () => ({ printers: {} }), sanitize: (v) => ({ printers: cleanPrinterMelodies(v && v.printers) }) });
  const all = () => store.get().printers;
  return {
    file,
    all,
    get: (printer) => (printerName(printer) && all()[printer]) || {},
    // melody null takes the tune out. Returns { ok, replaced } or { ok: false, error }.
    set(printer, side, melody) {
      if (!printerName(printer)) return { ok: false, error: 'Choose a printer in Prepare first.' };
      if (!PM.SIDES.includes(side)) return { ok: false, error: 'Only the start and end G-code take a melody.' };
      const printers = all();
      if (!printers[printer] && melody != null && Object.keys(printers).length >= MAX_PRINTERS) return { ok: false, error: 'Too many printers keep a melody already.' };
      const entry = { ...(printers[printer] || {}) };
      const replaced = !!entry[side];
      if (melody == null) delete entry[side];
      else {
        const m = MM.clean(melody);
        const p = m ? MM.problem(m, true) : 'empty';
        if (!m || p || !m.steps.length) return { ok: false, error: m && p ? MM.problemText(p) : 'This tune cannot go into the G-code.' };
        entry[side] = m;
      }
      if (Object.keys(entry).length) printers[printer] = entry; else delete printers[printer];
      store.set('printers', printers);
      return { ok: true, replaced, printers: all() };
    },
  };
}

// Puts the printer's kept tunes into a sliced G-code file. Leaves the file as it is when the
// printer keeps none. Returns { start, end } saying how each went in, or null.
async function applyPrinterMelodies(file, printer, store, startupMode = 'normal') {
  const kept = store.get(printer);
  const blocks = { start: startupMode === 'normal' && kept.start ? MM.toGcode(kept.start) : '', end: kept.end ? MM.toGcode(kept.end) : '' };
  if (!blocks.start && !blocks.end) return null;
  const text = await fs.promises.readFile(file, 'utf8');
  const r = PM.apply(text, blocks);
  if (r.skipped) return { start: null, end: null, note: r.skipped };
  await fs.promises.writeFile(file, r.text);
  return { start: r.start, end: r.end };
}

function registerPrinterMelodyIpc({ ipcMain, app }) {
  const store = createPrinterMelodyStore(path.join(app.getPath('userData'), 'printer-melodies.json'));
  ipcMain.handle('printer-melodies:get', () => store.all());
  ipcMain.handle('printer-melodies:set', (_e, printer, side, melody) => store.set(printer, side, melody));
  return { store, applyToFile: (file, printer, mode) => applyPrinterMelodies(file, printer, store, mode) };
}

module.exports = {
  createMelodyStore, createDraftStore, readImport, readMelodyFile, registerMelodyIpc,
  cleanPrinterMelodies, createPrinterMelodyStore, applyPrinterMelodies, registerPrinterMelodyIpc,
};
