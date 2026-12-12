// Calibration values of your own, saved from the Calibration workspace. Each save is kept in
// calibration.json in the profile folder: a history entry, and, when "Use it for every print with
// this Ink" is on, the value Prepare slices with for that printer preset and Ink preset. The preset
// files themselves are never changed.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const C = require('./ui/lib/calibration.js');

const MAX_HISTORY = 500;
const BAD_CHARS = /[\u0000-\u001f\u007f\u2028\u2029]/;

function cleanText(v, what) {
  const s = String(v == null ? '' : v).trim();
  if (!s) throw new Error(`The ${what} is missing.`);
  if (s.length > 160 || BAD_CHARS.test(s)) throw new Error(`The ${what} cannot be kept.`);
  return s;
}

function createCalibrationStore(file) {
  let data = null;
  function load() {
    if (data) return data;
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      data = {
        history: Array.isArray(raw.history) ? raw.history.filter((h) => h && C.kind(h.kind) && typeof h.printer === 'string' && typeof h.ink === 'string' && Number.isFinite(Number(h.value))) : [],
        applied: raw.applied && typeof raw.applied === 'object' && !Array.isArray(raw.applied) ? raw.applied : {},
      };
    } catch { data = { history: [], applied: {} }; }
    return data;
  }
  function write() {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
  }
  const copy = () => JSON.parse(JSON.stringify(load()));

  function list() { return { ok: true, ...copy() }; }

  // q: { kind, printer, ink, value, useAll, keepOld, now }
  function save(q = {}) {
    try {
      const k = C.kind(q.kind);
      if (!k) throw new Error('That is not a calibration this app knows.');
      const printer = cleanText(q.printer, 'printer preset');
      const ink = cleanText(q.ink, 'Ink preset');
      const v = Number(q.value);
      if (!Number.isFinite(v) || v < k.min || v > k.max) throw new Error(`${k.short} must be between ${k.min} and ${k.max}.`);
      const value = C.round(k, v);
      const d = load();
      const same = (h) => h.kind === k.id && h.printer === printer && h.ink === ink;
      if (q.keepOld === false) d.history = d.history.filter((h) => !same(h));
      const entry = { kind: k.id, printer, ink, value, when: q.now || new Date().toISOString(), used: q.useAll !== false };
      d.history.push(entry);
      if (d.history.length > MAX_HISTORY) d.history = d.history.slice(-MAX_HISTORY);
      const at = C.slot(printer, ink);
      if (q.useAll !== false) d.applied[at] = { ...(d.applied[at] || {}), [k.key]: value };
      write();
      return { ok: true, entry, ...copy() };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  // Stops using a saved value for one printer and Ink; its history stays.
  function forget(q = {}) {
    const k = C.kind(q.kind);
    if (!k) return { ok: false, error: 'That is not a calibration this app knows.' };
    const d = load();
    const at = C.slot(String(q.printer || ''), String(q.ink || ''));
    if (d.applied[at]) {
      delete d.applied[at][k.key];
      if (!Object.keys(d.applied[at]).length) delete d.applied[at];
      write();
    }
    return { ok: true, ...copy() };
  }

  return { list, save, forget };
}

function registerCalibrationIpc({ ipcMain, app }) {
  const store = createCalibrationStore(path.join(app.getPath('userData'), 'calibration.json'));
  ipcMain.handle('calibration:list', () => store.list());
  ipcMain.handle('calibration:save', (_e, q) => store.save({ ...(q || {}), now: undefined }));
  ipcMain.handle('calibration:forget', (_e, q) => store.forget(q || {}));
  return store;
}

module.exports = { createCalibrationStore, registerCalibrationIpc };
