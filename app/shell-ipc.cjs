'use strict';
// The window shell's side of the main process: saved preferences and facts about this build.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const Prefs = require('./ui/lib/prefs.js');
const Recents = require('./ui/lib/recents.js');
const PrefHistory = require('./ui/lib/prefhistory.js');
const { createStore } = require('./store.cjs');
const { checkPath } = require('./paths.cjs');

// The recent files list. The page can only ask to reopen a path that is already in this list.
function createRecents(file) {
  let list = null;
  const load = () => {
    if (list) return list;
    try { list = Recents.sanitize(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { list = []; }
    return list;
  };
  const save = (next) => {
    list = next;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2));
    fs.renameSync(tmp, file);
    return list;
  };
  return {
    list: () => load().map((e) => ({ ...e, name: Recents.baseName(e.path), folder: Recents.folderOf(e.path), exists: fs.existsSync(e.path) })),
    has: (p) => load().some((e) => e.path === p),
    add: (p, keep) => save(Recents.add(load(), p, Date.now(), keep)),
    pin: (p, on) => save(Recents.pin(load(), p, on)),
    note: (p, sum) => save(Recents.note(load(), p, sum)),
    remove: (p) => save(Recents.remove(load(), p)),
    // A project moved to another folder keeps its place in the list.
    rename: (from, to) => save(load().map((e) => (e.path === from ? { ...e, path: to } : e))),
    clear: () => save(Recents.clear(load())),
    trim: (keep) => save(Recents.trim(load(), keep)),
  };
}

// Every change to a visible setting, kept in its own file beside the settings (lib/prefhistory.js).
function createPrefHistory(file) {
  let list = null;
  const load = () => {
    if (list) return list;
    try { list = PrefHistory.sanitize(JSON.parse(fs.readFileSync(file, 'utf8')), Prefs); } catch { list = []; }
    return list;
  };
  const save = (next) => {
    list = next;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(list, null, 1));
      fs.renameSync(tmp, file);
    } catch { /* the history is a help, never a reason for a setting to fail */ }
    return list;
  };
  return {
    list: () => load().slice(),
    // Notes every kept setting whose value differs between before and after.
    note(before, after, t = Date.now()) {
      let next = load();
      for (const key of Object.keys(after)) {
        if (PrefHistory.keeps(Prefs, key)) next = PrefHistory.add(next, { t, key, from: before[key], to: after[key] });
      }
      if (next !== load()) save(next);
    },
    clear: () => save([]),
  };
}

function registerShellIpc({ ipcMain, app, allow, checked, exts }) {
  const store = createStore(path.join(app.getPath('userData'), 'prefs.json'), { sanitize: Prefs.sanitize, defaults: Prefs.defaults });
  const snapshot = () => ({ values: store.get(), state: store.state() });
  const history = createPrefHistory(path.join(app.getPath('userData'), 'prefs-history.json'));

  ipcMain.handle('prefs:get', () => snapshot());
  // The Cantonese wording file, read from the app's own folder; the window checks its shape again.
  let wording = null;
  ipcMain.handle('wording:get', () => {
    if (!wording) {
      try { wording = JSON.parse(fs.readFileSync(path.join(__dirname, 'ui', 'i18n', 'yue-HK.json'), 'utf8')); } catch { wording = { format: 'none' }; }
    }
    return wording;
  });
  ipcMain.handle('prefs:set', (_e, key, value) => {
    const r = Prefs.validate(String(key), value);
    if (!r.ok) return { ok: false, error: r.error, ...snapshot() };
    // A path setting is kept only while the folder or file is really there.
    const row = Prefs.rowFor(String(key));
    if (row && row.type === 'path' && r.value) {
      const c = checkPath(r.value, { kind: row.kind, ext: row.ext });
      if (!c.ok) return { ok: false, error: c.error, ...snapshot() };
      r.value = c.path;
    }
    const before = store.get();
    store.set(String(key), r.value, { keepBackup: !!Prefs.HIDDEN[key] });
    history.note(before, store.get());
    if (key === 'recentsKeep') recents.trim(r.value);
    return { ok: true, ...snapshot() };
  });
  ipcMain.handle('prefs:reset', (_e, keys) => {
    const list = Array.isArray(keys) ? keys.map(String).filter((k) => Prefs.rowFor(k)) : null;
    // A full reset keeps the fact that first start was finished.
    const before = store.get();
    store.reset(list, ['firstStartDone']);
    history.note(before, store.get());
    return { ok: true, ...snapshot() };
  });
  ipcMain.handle('prefs:restore-backup', () => { const before = store.get(); const r = store.restoreBackup(); if (r.ok) history.note(before, store.get()); return { ok: r.ok, error: r.error, ...snapshot() }; });
  ipcMain.handle('prefs:history', () => history.list());
  ipcMain.handle('prefs:history-clear', () => history.clear());
  // Words behind a lock: the settings files as they are on disk, for the leak scan, and a fresh
  // backup once the words were sealed, so no older copy keeps them as plain text.
  ipcMain.handle('wordlock:files', () => {
    const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
    return { settings: read(store.file), backup: read(store.backup), aside: read(store.aside) };
  });
  ipcMain.handle('wordlock:fresh-backup', () => {
    try { if (fs.existsSync(store.file)) fs.copyFileSync(store.file, store.backup); return { ok: true }; } catch (e) { return { ok: false, error: `The backup could not be refreshed: ${e.message}` }; }
  });
  ipcMain.handle('prefs:acknowledge-damage', () => { store.acknowledgeDamage(); return { ok: true, ...snapshot() }; });

  const recents = createRecents(path.join(app.getPath('userData'), 'recents.json'));
  ipcMain.handle('recents:list', () => recents.list());
  // Only a file that was opened in this window can be added.
  ipcMain.handle('recents:add', (_e, p) => { recents.add(checked(p), store.get().recentsKeep); return recents.list(); });
  ipcMain.handle('recents:pin', (_e, p, on) => { if (recents.has(String(p))) recents.pin(String(p), !!on); return recents.list(); });
  // A print summary is only noted on a file that is already in the list.
  ipcMain.handle('recents:note', (_e, p, sum) => { if (recents.has(String(p))) recents.note(String(p), sum); return true; });
  ipcMain.handle('recents:remove', (_e, p) => { recents.remove(String(p)); return recents.list(); });
  ipcMain.handle('recents:clear', () => { recents.clear(); return recents.list(); });
  ipcMain.handle('recents:open', (_e, p) => {
    const full = String(p);
    if (!recents.has(full)) return { ok: false, error: 'That file is not in the recent files list.' };
    if (!fs.existsSync(full)) return { ok: false, missing: true, error: 'That file is no longer where it was.' };
    const kind = Recents.kindOf(full);
    const opened = allow(full, exts[kind]);
    return opened ? { ok: true, kind, path: opened } : { ok: false, error: 'That kind of file cannot be opened.' };
  });

  ipcMain.handle('app:info', () => ({ version: require('./package.json').version, userData: app.getPath('userData'), platform: process.platform }));
  return { store, recents };
}

module.exports = { registerShellIpc, createRecents, createPrefHistory };
