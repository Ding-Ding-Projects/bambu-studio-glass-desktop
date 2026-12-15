'use strict';
// Print history: every print a connected printer reports, kept on this computer. A file sent from
// the app is noted with its plate, Ink and weight; the printer's own reports start and end each
// entry. Kept in print-history.json in the app's data folder, newest first, 500 at most.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');

const MAX = 500;
const ACTIVE = new Set(['PREPARE', 'RUNNING', 'PAUSE', 'SLICING']);
// The print_error code a printer reports when its print was stopped by hand.
const CANCEL_CODES = new Set([50348044]);
// How long a sent file may wait on the printer before its start is no longer matched to the send.
const SEND_WINDOW_MS = 6 * 60 * 60 * 1000;
const RESULTS = new Set(['sent', 'printing', 'finished', 'failed', 'cancelled']);

const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '');
const num = (v, max) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= max ? n : null; };
const hex = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(v) ? v.slice(0, 7).toUpperCase() : '');
const stripExt = (n) => String(n || '').replace(/\.gcode\.3mf$/i, '').replace(/\.(gcode|3mf)$/i, '');

// What the window may say about a file it sends; anything else is dropped.
function cleanRecord(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const inks = Array.isArray(r.inks) ? r.inks.slice(0, 16).map((i) => ({ name: text(i && i.name, 40), colour: hex(i && i.colour) })).filter((i) => i.name) : [];
  return { inks, grams: num(r.grams, 100000), estimate: num(r.seconds, 30 * 24 * 3600) };
}

function cleanEntry(e) {
  if (!e || typeof e !== 'object' || typeof e.id !== 'string') return null;
  const result = RESULTS.has(e.result) ? e.result : 'finished';
  return {
    id: e.id.slice(0, 40), printerId: text(e.printerId, 80), printer: text(e.printer, 80), file: text(e.file, 160), job: text(e.job, 160),
    plate: num(e.plate, 64), ...cleanRecord({ inks: e.inks, grams: e.grams, seconds: e.estimate }),
    sentAt: num(e.sentAt, 1e13), startedAt: num(e.startedAt, 1e13), endedAt: num(e.endedAt, 1e13), result, from: e.from === 'app' ? 'app' : 'printer',
  };
}

function createPrintHistory(file, { now = () => Date.now(), onChange = () => {} } = {}) {
  let list = null;
  const last = new Map();
  let seq = 0;
  const newId = () => `p${now().toString(36)}${(seq++).toString(36)}`;
  function load() {
    if (list) return list;
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      list = (Array.isArray(raw.entries) ? raw.entries : []).map(cleanEntry).filter(Boolean).slice(0, MAX);
    } catch { list = []; }
    return list;
  }
  function save() {
    list = load().slice(0, MAX);
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify({ version: 1, entries: list }, null, 1));
      fs.renameSync(`${file}.tmp`, file);
    } catch { /* a full disk keeps the history in memory for this run */ }
    onChange();
  }

  // The app sent a file. It becomes a print when the printer reports it running.
  function noteSend({ printerId, printer, file: name, remote, plate, start, record } = {}) {
    const r = cleanRecord(record);
    const e = cleanEntry({ id: newId(), printerId, printer, file: path.basename(String(name || '')), job: stripExt(path.basename(String(remote || name || ''))), plate,
      inks: r.inks, grams: r.grams, seconds: r.estimate, sentAt: now(), result: 'sent', from: 'app' });
    if (!e.printerId) return null;
    load().unshift(e);
    // A file sent to start at once is printing as soon as the printer says so; mark it now if it already does.
    if (start !== false && ACTIVE.has(last.get(e.printerId))) { e.result = 'printing'; e.startedAt = now(); }
    save();
    return e;
  }

  // A status report from a connected printer: starts and ends entries on its state changes.
  // printer is its name, or a function that gives it, read only when a new entry needs it.
  function observe(printerId, printer, status) {
    const state = String(status && status.state || '').toUpperCase();
    if (!printerId || !state || state === 'OFFLINE') return false;
    const before = last.get(printerId);
    last.set(printerId, state);
    if (before === state) return false;
    const entries = load();
    const open = entries.find((e) => e.printerId === printerId && e.result === 'printing');
    if (ACTIVE.has(state)) {
      if (open || before === undefined && state === 'PAUSE') return false;
      const job = text(status.job, 160);
      const t = now();
      // The newest file sent to this printer that has not started, preferring one whose name matches.
      const waiting = entries.filter((e) => e.printerId === printerId && e.result === 'sent' && t - (e.sentAt || 0) < SEND_WINDOW_MS);
      const named = waiting.find((e) => job && (e.job === stripExt(job) || stripExt(e.file) === stripExt(job)));
      // A printer may report another name; a file sent in the last ten minutes is still taken as this print.
      const match = named || waiting.find((e) => t - (e.sentAt || 0) < 10 * 60 * 1000);
      if (match) { match.result = 'printing'; match.startedAt = t; if (job) match.job = stripExt(job); } else {
        // A print started elsewhere (the printer's screen, a phone). Only a start seen live counts.
        if (before === undefined) return false;
        const name = typeof printer === 'function' ? printer() : printer;
        entries.unshift(cleanEntry({ id: newId(), printerId, printer: name, job: stripExt(job), file: job, startedAt: t, result: 'printing', from: 'printer' }));
      }
      save();
      return true;
    }
    if (!open) return false;
    if (state === 'FINISH') open.result = 'finished';
    else if (state === 'FAILED') open.result = CANCEL_CODES.has(Number(status.error)) ? 'cancelled' : 'failed';
    else if (state === 'IDLE') open.result = 'cancelled';
    else return false;
    open.endedAt = now();
    save();
    return true;
  }

  function remove(id) {
    const entries = load();
    const i = entries.findIndex((e) => e.id === id);
    if (i < 0) return false;
    entries.splice(i, 1);
    save();
    return true;
  }
  // Several at once, for the page's Remove: one save, and the removed entries back for Undo.
  function removeMany(ids) {
    const want = new Set((Array.isArray(ids) ? ids : []).slice(0, MAX).map((id) => String(id || '')));
    const entries = load();
    const gone = entries.filter((e) => want.has(e.id));
    if (!gone.length) return [];
    list = entries.filter((e) => !want.has(e.id));
    save();
    return gone.map((e) => ({ ...e, inks: e.inks.map((i) => ({ ...i })) }));
  }
  // Undo: puts removed entries back where their time puts them; an id already there is skipped.
  function restore(raw) {
    const entries = load();
    const have = new Set(entries.map((e) => e.id));
    const back = (Array.isArray(raw) ? raw : []).slice(0, MAX).map(cleanEntry).filter((e) => e && !have.has(e.id));
    if (!back.length) return 0;
    const at = (e) => e.startedAt || e.sentAt || e.endedAt || 0;
    list = [...entries, ...back].sort((a, b) => at(b) - at(a)).slice(0, MAX);
    save();
    return back.length;
  }
  function clear() { list = []; save(); }
  return { list: () => load().map((e) => ({ ...e, inks: e.inks.map((i) => ({ ...i })) })), noteSend, observe, remove, removeMany, restore, clear };
}

function registerPrintHistoryIpc({ ipcMain, app, emit }) {
  const history = createPrintHistory(path.join(app.getPath('userData'), 'print-history.json'), { onChange: () => emit('history:changed', {}) });
  ipcMain.handle('history:list', () => ({ ok: true, entries: history.list() }));
  ipcMain.handle('history:remove', (_e, id) => ({ ok: history.remove(String(id || '')) }));
  ipcMain.handle('history:removeMany', (_e, ids) => { const gone = history.removeMany(ids); return { ok: gone.length > 0, removed: gone }; });
  ipcMain.handle('history:restore', (_e, entries) => ({ ok: true, restored: history.restore(entries) }));
  ipcMain.handle('history:clear', () => { history.clear(); return { ok: true }; });
  return history;
}

module.exports = { createPrintHistory, registerPrintHistoryIpc, cleanRecord, cleanEntry, ACTIVE, CANCEL_CODES, MAX };
