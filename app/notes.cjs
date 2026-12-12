'use strict';
// Project notes: rich text notes kept with each project in the app's own data folder, one file per
// project, keyed by the project's path. The project file itself is never changed. Each save keeps the
// note's earlier text as a revision that can be put back, and plain plate labels sit beside the notes.
// SPDX-License-Identifier: AGPL-3.0-only
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const Rich = require('./ui/lib/richdoc.js');

const MAX_NOTES = 200;
const MAX_REVISIONS = 25;
const LABEL_MAX = 40;
const SETTINGS = { autosave: true, spell: 'en-GB', toolbar: 'full' };

function createNotes(dir) {
  const keyOf = (project) => (project ? crypto.createHash('sha256').update(path.resolve(String(project))).digest('hex').slice(0, 24) : 'no-project');
  const fileOf = (project) => path.join(dir, `${keyOf(project)}.json`);
  const settingsFile = path.join(dir, 'settings.json');
  const writeJson = (file, value) => {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value));
    fs.renameSync(tmp, file);
  };
  function read(project) {
    try {
      const j = JSON.parse(fs.readFileSync(fileOf(project), 'utf8'));
      return { project: j.project || (project ? path.resolve(project) : ''), notes: Array.isArray(j.notes) ? j.notes : [], labels: j.labels && typeof j.labels === 'object' ? j.labels : {} };
    } catch { return { project: project ? path.resolve(project) : '', notes: [], labels: {} }; }
  }
  const brief = (n) => ({ id: n.id, title: n.title || Rich.title(n.doc) || 'Untitled note', at: n.at, words: Rich.words(n.doc), text: Rich.plain(n.doc).slice(0, 4000), revisions: (n.revisions || []).length });
  const find = (data, id) => {
    const n = data.notes.find((x) => x.id === id);
    if (!n) throw new Error('That note is not there any more.');
    return n;
  };
  const checkSize = (doc) => { if (JSON.stringify(doc).length > Rich.MAX_JSON) throw new Error('This note is too long to keep. Split it into two notes.'); };

  return {
    list(project) {
      const d = read(project);
      return { project: project ? { path: path.resolve(project), name: path.basename(project) } : null, notes: d.notes.map(brief).sort((a, b) => b.at - a.at), labels: d.labels };
    },
    get(project, id) { const n = find(read(project), id); return { ...brief(n), doc: Rich.normalize(n.doc) }; },
    create(project, doc) {
      const d = read(project);
      if (d.notes.length >= MAX_NOTES) throw new Error(`A project keeps up to ${MAX_NOTES} notes.`);
      const clean = Rich.normalize(doc || { blocks: [{ t: 'h1', runs: [{ text: 'New note' }] }, { t: 'p', runs: [] }] });
      checkSize(clean);
      const n = { id: `n${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`, doc: clean, at: Date.now(), revisions: [] };
      d.notes.push(n);
      writeJson(fileOf(project), d);
      return { ...brief(n), doc: clean };
    },
    save(project, id, doc) {
      const d = read(project);
      const n = find(d, id);
      const clean = Rich.normalize(doc);
      checkSize(clean);
      if (JSON.stringify(clean) === JSON.stringify(Rich.normalize(n.doc))) return { ok: true, at: n.at, changed: false };
      // One revision per few minutes of typing, so autosave does not fill the history with every pause.
      const last = (n.revisions || [])[0];
      if (!last || n.at - last.at > 5 * 60 * 1000) n.revisions = [{ at: n.at, doc: n.doc }, ...(n.revisions || [])].slice(0, MAX_REVISIONS);
      n.doc = clean;
      n.at = Date.now();
      writeJson(fileOf(project), d);
      return { ok: true, at: n.at, changed: true };
    },
    history(project, id) {
      const n = find(read(project), id);
      return (n.revisions || []).map((r) => ({ at: r.at, words: Rich.words(r.doc), title: Rich.title(r.doc), text: Rich.plain(r.doc).slice(0, 400) }));
    },
    restore(project, id, at) {
      const d = read(project);
      const n = find(d, id);
      const r = (n.revisions || []).find((x) => x.at === Number(at));
      if (!r) throw new Error('That earlier version is not there any more.');
      // The text being replaced becomes a revision itself, so a restore can be undone the same way.
      n.revisions = [{ at: n.at, doc: n.doc }, ...n.revisions.filter((x) => x !== r)].slice(0, MAX_REVISIONS);
      n.doc = Rich.normalize(r.doc);
      n.at = Date.now();
      writeJson(fileOf(project), d);
      return { ...brief(n), doc: n.doc };
    },
    remove(project, id) {
      const d = read(project);
      find(d, id);
      d.notes = d.notes.filter((x) => x.id !== id);
      writeJson(fileOf(project), d);
      return true;
    },
    label(project, plate, text) {
      const d = read(project);
      const k = String(Number(plate) || 0);
      if (k === '0') throw new Error('There is no such plate.');
      // A plain field: one line of text, no marks, at most 40 characters.
      const v = String(text == null ? '' : text).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, LABEL_MAX);
      if (v) d.labels[k] = v; else delete d.labels[k];
      writeJson(fileOf(project), d);
      return { ok: true, label: v };
    },
    settings(over) {
      let s = { ...SETTINGS };
      try { s = { ...s, ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')) }; } catch { /* defaults */ }
      if (over && typeof over === 'object') {
        if ('autosave' in over) s.autosave = !!over.autosave;
        if (typeof over.spell === 'string' && /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})?$/.test(over.spell)) s.spell = over.spell;
        if (over.toolbar === 'full' || over.toolbar === 'minimal') s.toolbar = over.toolbar;
        writeJson(settingsFile, s);
      }
      return s;
    },
  };
}

function registerNotesIpc({ ipcMain, clipboard, getWin, dir }) {
  const store = createNotes(dir);
  const guarded = (fn) => async (...a) => { try { return { ok: true, ...(await fn(...a)) }; } catch (e) { return { ok: false, error: e.message }; } };
  const proj = (p) => (p ? String(p) : '');
  ipcMain.handle('notes:list', guarded((_e, p) => store.list(proj(p))));
  ipcMain.handle('notes:get', guarded((_e, p, id) => ({ note: store.get(proj(p), String(id)) })));
  ipcMain.handle('notes:create', guarded((_e, p, doc) => ({ note: store.create(proj(p), doc) })));
  ipcMain.handle('notes:save', guarded((_e, p, id, doc) => store.save(proj(p), String(id), doc)));
  ipcMain.handle('notes:history', guarded((_e, p, id) => ({ revisions: store.history(proj(p), String(id)) })));
  ipcMain.handle('notes:restore', guarded((_e, p, id, at) => ({ note: store.restore(proj(p), String(id), at) })));
  ipcMain.handle('notes:remove', guarded((_e, p, id) => ({ removed: store.remove(proj(p), String(id)) })));
  ipcMain.handle('notes:label', guarded((_e, p, plate, text) => store.label(proj(p), plate, text)));
  ipcMain.handle('notes:settings', guarded((_e, over) => {
    const s = store.settings(over);
    const w = getWin();
    const langs = w && !w.isDestroyed() ? w.webContents.session.availableSpellCheckerLanguages || [] : [];
    // Turning a language on may need a dictionary download that this computer cannot reach; that only
    // means the spelling marks do not show, so it is not an error.
    if (w && !w.isDestroyed() && langs.includes(s.spell)) { try { w.webContents.session.setSpellCheckerLanguages([s.spell]); } catch { /* not on this system */ } }
    return { settings: s, languages: langs };
  }));
  // A web page from the clipboard: its HTML is read here and cleaned in the window before it goes in.
  ipcMain.handle('notes:clipboard', () => ({ html: clipboard.readHTML().slice(0, 4 * 1024 * 1024), text: clipboard.readText().slice(0, 1024 * 1024) }));
  return store;
}

module.exports = { createNotes, registerNotesIpc, LABEL_MAX };
