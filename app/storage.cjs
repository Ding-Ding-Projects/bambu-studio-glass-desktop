'use strict';
// Where your data lives: the profile folder (settings, printers, presets, history and encrypted
// secrets) and the save folder (where new projects are saved). A new folder is checked first.
// Moving the profile copies it, verifies every file of the app's own and the whole history, and
// only then points the app at the new folder from the next start; the old folder is never
// deleted. The profile folder is a Git repository: the app's own settings files are committed in
// the background once they have settled, by gitlite.cjs, so no Git program is needed.
// SPDX-License-Identifier: AGPL-3.0-only
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const git = require('./gitlite.cjs');
const { absolute } = require('./paths.cjs');

const POINTER = 'profile-location.json';
const MAX_TRACKED = 25 * 1024 * 1024;
const SETTLE_MS = 10000;
const GITIGNORE = [
  '# Written by Bambu Studio Glass. The history keeps the app\'s own settings files and project notes.',
  '# Everything else in this folder is a cache, a download or is rebuilt when the app starts.',
  '/*',
  '!/.gitignore',
  '!/*.json',
  '!/project-notes/',
  `/${POINTER}`,
  '/locks.json',
  '/authenticator.json',
  '*.lock',
  '*.tmp',
  '',
].join('\n');
// Files that hold secrets, as the app keeps them on disk (encrypted by the system where it can).
const SECRETS = {
  'printers.json': 'printer access codes',
  'destinations.json': 'slice place keys',
  'door-monitor.json': 'door monitor keys',
  'settings.json': 'the cloud sign-in',
  'locks.json': 'lock PINs, passwords and authenticator secrets',
  'authenticator.json': 'authenticator secrets',
};
// Plain names for the app's own files, used in commit messages.
const NAMES = {
  'prefs.json': 'settings', 'printers.json': 'printers', 'user-presets.json': 'your presets',
  'melody-picks.json': 'melody picks', 'printer-melodies.json': 'printer melodies', 'melody-draft.json': 'the melody draft',
  'print-history.json': 'print history', 'calibration.json': 'calibration results', 'destinations.json': 'slice places',
  'recents.json': 'recent files', 'editors.json': 'outside editors', 'door-monitor.json': 'the door monitor',
  'door-chime.json': 'the door chime', 'settings.json': 'cloud settings', 'slicer-presets.json': 'engine presets',
  'updates.json': 'update settings', 'release-notes.json': 'release notes', 'locks.json': 'locks', 'authenticator.json': 'authenticator',
};
// Copied when the profile moves, but never part of the history and never verified: Chromium's
// own caches, which it rebuilds, and files that only mean something while the app runs.
const SKIP_DIRS = new Set(['Cache', 'Code Cache', 'GPUCache', 'GPUPersistentCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'Crashpad', 'blob_storage', 'Shared Dictionary']);
const SKIP_FILE = (name) => /^Singleton|\.lock$|\.tmp$|^DevToolsActivePort$|^lockfile$/i.test(name) || name === POINTER;
const JUNK = new Set(['.DS_Store', 'desktop.ini', 'Thumbs.db']);

const human = (b) => (b >= 1e12 ? `${(b / 1e12).toFixed(1)} TB` : b >= 1e9 ? `${(b / 1e9).toFixed(b >= 1e11 ? 0 : 1)} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(0)} MB` : b >= 1e3 ? `${(b / 1e3).toFixed(0)} KB` : `${b} bytes`);
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const inside = (child, parent) => { const rel = path.relative(parent, child); return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel); };
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

// ---------- The pointer: which folder the app uses ----------
// Called before anything reads the profile. The pointer lives in the default folder, so it is
// found on every start; a pointer to a folder that is gone is ignored, and the default is used.
function applyProfileLocation(app) {
  const defaultDir = app.getPath('userData');
  const info = { defaultDir, dir: defaultDir, lost: '' };
  let want = '';
  try { want = JSON.parse(fs.readFileSync(path.join(defaultDir, POINTER), 'utf8')).path || ''; } catch { return info; }
  if (typeof want !== 'string' || !absolute(want)) return info;
  try {
    if (!fs.statSync(want).isDirectory()) throw new Error('not a folder');
    fs.accessSync(want, fs.constants.W_OK);
  } catch { info.lost = want; return info; }
  if (!same(want, defaultDir)) { app.setPath('userData', path.resolve(want)); info.dir = path.resolve(want); }
  return info;
}
function readPointer(defaultDir) { try { return fs.readFileSync(path.join(defaultDir, POINTER), 'utf8'); } catch { return null; } }
function writePointer(defaultDir, dir, from) {
  const file = path.join(defaultDir, POINTER);
  if (same(dir, defaultDir)) { fs.rmSync(file, { force: true }); return; }
  fs.mkdirSync(defaultDir, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ path: path.resolve(dir), from, at: new Date().toISOString() }, null, 2));
  fs.renameSync(tmp, file);
}

// ---------- What is in a profile ----------
// The files the history keeps, matching the .gitignore above: top-level .json files and every
// file under project-notes, each at most 25 MB.
function trackedFiles(dir) {
  const out = [];
  let top = [];
  try { top = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  if (fs.existsSync(path.join(dir, '.gitignore'))) out.push('.gitignore');
  for (const e of top) {
    if (e.isFile() && /\.json$/i.test(e.name) && e.name !== POINTER && e.name !== 'locks.json' && e.name !== 'authenticator.json' && !/\.(lock|tmp)$/i.test(e.name)) {
      try { if (fs.statSync(path.join(dir, e.name)).size <= MAX_TRACKED) out.push(e.name); } catch { /* gone */ }
    }
  }
  const walk = (rel, depth) => {
    if (depth > 4) return;
    let list = [];
    try { list = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(r, depth + 1);
      else if (e.isFile() && !/\.(lock|tmp)$/i.test(e.name)) { try { if (fs.statSync(path.join(dir, r)).size <= MAX_TRACKED) out.push(r); } catch { /* gone */ } }
    }
  };
  walk('project-notes', 1);
  return out.sort();
}
// What the .gitignore leaves out at the top of the folder, folders first.
function leftOut(dir) {
  let top = [];
  try { top = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  const kept = new Set(trackedFiles(dir).map((r) => r.split('/')[0]));
  return top.filter((e) => e.name !== '.git' && !kept.has(e.name) && !JUNK.has(e.name))
    .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
    .sort((a, b) => Number(b.endsWith('/')) - Number(a.endsWith('/')) || a.localeCompare(b));
}
// Every file a move copies, with its size.
function copyList(dir) {
  const out = [];
  const walk = (rel, depth) => {
    if (depth > 12) return;
    let list = [];
    try { list = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!(depth === 0 && SKIP_DIRS.has(e.name))) walk(r, depth + 1); }
      else if (e.isFile() && !SKIP_FILE(e.name) && !JUNK.has(e.name)) { try { out.push({ rel: r, size: fs.statSync(path.join(dir, r)).size }); } catch { /* gone */ } }
    }
  };
  walk('', 0);
  return out;
}
function secretsIn(dir) { return Object.keys(SECRETS).filter((f) => fs.existsSync(path.join(dir, f))).map((f) => ({ file: f, holds: SECRETS[f] })); }

// ---------- History ----------
const nameOf = (rel) => NAMES[rel] || (rel.startsWith('project-notes/') ? `project note ${rel.split('/').pop()}` : rel === '.gitignore' ? 'the .gitignore' : rel);
function list(words) { return words.length <= 2 ? words.join(' and ') : `${words.slice(0, 2).join(', ')} and ${words.length - 2} more`; }
function message({ added, changed, removed }) {
  const parts = [];
  if (changed.length) parts.push(`Change ${list(changed.map(nameOf))}`);
  if (added.length) parts.push(`${parts.length ? 'add' : 'Add'} ${list(added.map(nameOf))}`);
  if (removed.length) parts.push(`${parts.length ? 'remove' : 'Remove'} ${list(removed.map(nameOf))}`);
  return parts.join(', ') || 'Save the profile';
}
function ensureRepo(dir) {
  const fresh = git.init(dir);
  const ignore = path.join(dir, '.gitignore');
  if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, GITIGNORE);
  if (fresh || !git.head(dir)) git.commit(dir, trackedFiles(dir), 'Profile created with .gitignore');
  return fresh;
}
// Commits the app's own files when they changed and none was written in the last few seconds.
function commitSettled(dir, now = Date.now(), text) {
  ensureRepo(dir);
  const rels = trackedFiles(dir);
  const newest = Math.max(0, ...rels.map((r) => { try { return fs.statSync(path.join(dir, r)).mtimeMs; } catch { return 0; } }));
  if (!text && now - newest < SETTLE_MS) return { ok: true, waiting: true };
  const sha = git.commit(dir, rels, text || message);
  return { ok: true, sha };
}
function history(dir, max = 50) {
  if (!git.isRepo(dir)) return { ok: true, commits: [], total: 0, complete: true };
  const r = git.log(dir, max);
  return { ok: true, commits: r.commits, total: git.count(dir), complete: r.complete };
}

// ---------- Checking a new folder ----------
function nearestExisting(p) { let d = p; while (!fs.existsSync(d)) { const up = path.dirname(d); if (up === d) return null; d = up; } return d; }
function freeBytes(p) { try { const s = fs.statfsSync(p); return Number(s.bavail) * Number(s.bsize); } catch { return null; } }
function sizeOf(dir) { return copyList(dir).reduce((n, f) => n + f.size, 0); }
function projectsIn(dir) {
  if (!dir) return [];
  try { return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && /\.3mf$/i.test(e.name)).map((e) => ({ name: e.name, size: fs.statSync(path.join(dir, e.name)).size })); } catch { return []; }
}

// { ok, same, path, why, chips: [{ label, tone }], hasProfile, create, projects }
// purpose 'profile' wants an empty folder (or one that already holds a profile, to switch to);
// purpose 'save' takes any folder it can write to.
function checkFolder(raw, { purpose = 'profile', current = '', platform = process.platform, need = 0 } = {}) {
  const p = typeof raw === 'string' ? raw.trim() : '';
  const bad = (why, ...chips) => ({ ok: false, why, chips: chips.map((label) => ({ label, tone: 'bad' })) });
  if (!p) return bad('Type a folder path or use Browse.', 'No folder chosen');
  if (p.length > 1000) return bad('Refused: a path can be at most 1000 characters. Nothing changed.', 'Too long');
  if (/[\u0000-\u001f\u007f]/.test(p)) return bad('Refused: a path cannot hold a line break or other control characters. Nothing changed.', 'Invalid characters');
  if (/[*?"<>|]/.test(p.replace(/^[A-Za-z]:/, '').replace(/^\\\\\?\\/, ''))) return bad('Refused: a folder name cannot contain * ? " < > or |. Nothing changed.', 'Invalid characters');
  if (!absolute(p)) return bad('Refused: use a full path, starting at a drive or at /. Nothing changed.', 'Not a full path');
  const full = path.resolve(p);
  if (current && same(full, current)) return { ok: false, same: true, path: full, why: 'This is the folder in use now.', chips: [{ label: 'In use now', tone: 'ok' }, { label: 'Writable', tone: 'ok' }] };
  if (platform === 'win32' && /^[A-Za-z]:\\(Program Files( \(x86\))?|Windows)(\\|$)/i.test(path.win32.resolve(p))) return bad('Refused: Windows protects this folder, so the app cannot write there. Nothing changed.', 'Not writable', 'Protected by Windows');
  if (purpose === 'profile' && current && inside(full, current)) return bad('Refused: that folder is inside the profile folder in use, so it cannot hold a copy of it. Nothing changed.', 'Inside the profile');
  let st = null;
  try { st = fs.statSync(full); } catch { st = null; }
  if (st && !st.isDirectory()) return bad('Refused: that is a file, not a folder. Nothing changed.', 'Not a folder');
  const base = st ? full : nearestExisting(full);
  if (!base) return bad('Refused: no part of that path exists. Nothing changed.', 'Not found');
  try { fs.accessSync(base, fs.constants.W_OK); } catch { return bad('Refused: the app cannot write to that folder. Nothing changed.', 'Not writable'); }
  const chips = [{ label: 'Writable', tone: 'ok' }];
  const notes = [];
  let hasProfile = false;
  let entries = [];
  if (st) { try { entries = fs.readdirSync(full).filter((n) => !JUNK.has(n)); } catch { entries = []; } }
  if (purpose === 'profile' && entries.length) {
    hasProfile = entries.includes('prefs.json');
    if (!hasProfile) return bad('Refused: this folder is not empty. Choose an empty folder or a new one, so nothing of yours is mixed in. Nothing changed.', 'Writable', 'Not empty');
    chips.push({ label: 'Holds a profile', tone: 'ok' });
  } else if (!st) chips.push({ label: 'Will be created', tone: 'ok' });
  else if (purpose === 'profile') chips.push({ label: 'Empty folder', tone: 'ok' });
  const free = freeBytes(base);
  if (free !== null) {
    if (need && free < need * 1.2) return bad(`Refused: ${human(free)} is free there, and the profile needs ${human(need)}. Nothing changed.`, 'Writable', 'Not enough space');
    chips.push({ label: `${human(free)} free`, tone: 'ok' });
  }
  const network = /^\\\\|^\/\//.test(p);
  const synced = (/OneDrive|Dropbox|iCloud Drive|Mobile Documents|Google Drive|My Drive/i.exec(full) || [])[0];
  if (network) { chips.push({ label: 'Network share', tone: 'warn' }); notes.push(purpose === 'profile' ? 'Network folder accepted. Saving and history may be slower when the share is busy.' : 'Network folder accepted. Saving may be slower when the share is busy.'); }
  else chips.push({ label: 'Local drive', tone: 'ok' });
  if (synced) { const who = /iCloud|Mobile Documents/i.test(synced) ? 'iCloud' : /Google|My Drive/i.test(synced) ? 'Google Drive' : synced; chips.push({ label: `Synced by ${who}`, tone: 'warn' }); notes.push('Accepted, with a warning: a synced folder can lock files while the app writes.'); }
  const projects = purpose === 'save' ? projectsIn(st ? full : '') : [];
  if (purpose === 'save' && projects.length) chips.push({ label: `${projects.length} project${projects.length === 1 ? '' : 's'} already there`, tone: 'ok' });
  const why = hasProfile ? 'This folder already holds a profile. The app can switch to it as it is, without copying.'
    : notes.length ? notes.join(' ') : `Checked: writable${purpose === 'profile' ? ', empty' : ''} and on a local drive.`;
  return { ok: true, path: full, why, chips, hasProfile, create: !st, projects: projects.length };
}

// ---------- Moving the profile ----------
// mode: 'move' or 'copy' copy everything and verify it; 'fresh' starts an empty profile with a new
// history; 'switch' uses a profile already in that folder. Either way the old folder stays, and
// the app uses the new one from its next start. onStep({ i, state, sub }) reports each step.
function moveProfile({ from, to, mode, defaultDir, onStep = () => {}, copyFile = fs.copyFileSync }) {
  const steps = mode === 'fresh' ? ['check', 'repo', 'switch'] : mode === 'switch' ? ['check', 'verify', 'switch'] : ['check', 'copy', 'repo', 'verify', 'switch'];
  const report = (id, state, sub) => onStep({ i: steps.indexOf(id), id, state, sub });
  const fail = (id, error, extra = {}) => { report(id, 'bad', error); return { ok: false, step: id, error, steps, ...extra }; };
  const check = checkFolder(to, { purpose: 'profile', current: from, need: mode === 'fresh' || mode === 'switch' ? 0 : sizeOf(from) });
  if (!check.ok) return fail('check', check.why);
  if (mode === 'switch' && !check.hasProfile) return fail('check', 'That folder does not hold a profile.');
  if ((mode === 'move' || mode === 'copy') && check.hasProfile) return fail('check', 'That folder already holds a profile. Switch to it instead.');
  const dst = check.path;
  report('check', 'ok', check.chips.map((c) => c.label).join(', '));
  let files = [];
  let bytes = 0;
  let commits = 0;
  if (mode === 'move' || mode === 'copy') {
    try { commitSettled(from, Date.now(), 'Before moving the profile folder'); } catch { /* the copy below still carries the history as it is */ }
    files = copyList(from);
    bytes = files.reduce((n, f) => n + f.size, 0);
    fs.mkdirSync(dst, { recursive: true });
    report('copy', 'run', `${files.length} files, ${human(bytes)}`);
    let copied = 0;
    for (const f of files) {
      const out = path.join(dst, ...f.rel.split('/'));
      try { fs.mkdirSync(path.dirname(out), { recursive: true }); copyFile(path.join(from, ...f.rel.split('/')), out, fs.constants.COPYFILE_EXCL); copied++; }
      catch (e) { if (e.code === 'ENOENT') continue; return fail('copy', `${f.rel} could not be copied: ${e.message}. The app is still using the old folder, which was not touched.`, { copied }); }
    }
    report('copy', 'ok', `${copied} files, ${human(bytes)}`);
    commits = git.isRepo(from) ? git.count(from) : 0;
    report('repo', 'ok', `${commits} commit${commits === 1 ? '' : 's'}`);
    // Verify: every file of the app's own and the whole history, by content; a file the running
    // app saved during the copy is copied once more.
    const ours = [...trackedFiles(from), ...files.filter((f) => f.rel.startsWith('.git/')).map((f) => f.rel)];
    let differ = [];
    for (let round = 0; round < 2; round++) {
      differ = ours.filter((rel) => { try { return sha256(path.join(from, ...rel.split('/'))) !== sha256(path.join(dst, ...rel.split('/'))); } catch { return true; } });
      if (!differ.length || round) break;
      for (const rel of differ) { try { fs.copyFileSync(path.join(from, ...rel.split('/')), path.join(dst, ...rel.split('/'))); } catch { /* checked again below */ } }
    }
    const headSame = (git.head(from) || '') === (git.head(dst) || '');
    const countSame = (git.isRepo(dst) ? git.count(dst) : 0) === commits;
    if (differ.length || !headSame || !countSame) {
      const what = differ.length ? `${differ.length} file${differ.length === 1 ? '' : 's'} differ in the copy` : 'the history in the copy does not match';
      return fail('verify', `Verify found that ${what}. The app is still using the old folder, which was not touched. The partial copy is left in place so you can inspect it.`, { files: files.length, bytes, commits });
    }
    report('verify', 'ok', `${ours.length} files and ${commits} commits match`);
  } else if (mode === 'fresh') {
    fs.mkdirSync(dst, { recursive: true });
    ensureRepo(dst);
    commits = 1;
    report('repo', 'ok', '.gitignore, first commit');
  } else {
    report('verify', 'ok', git.isRepo(dst) ? `${git.count(dst)} commits there` : 'No history there yet');
  }
  const previous = readPointer(defaultDir);
  writePointer(defaultDir, dst, from);
  report('switch', 'ok', 'From the next start. The old folder is kept until you remove it.');
  return { ok: true, path: dst, files: files.length, bytes, commits, previous, steps };
}
function undoMove(defaultDir, previous) {
  const file = path.join(defaultDir, POINTER);
  if (previous === null || previous === undefined) fs.rmSync(file, { force: true });
  else fs.writeFileSync(file, previous);
  return { ok: true };
}

// ---------- Moving projects to a new save folder ----------
function moveProjects(from, to, { onMoved = () => {} } = {}) {
  fs.mkdirSync(to, { recursive: true });
  const moved = [];
  const skipped = [];
  for (const p of projectsIn(from)) {
    const a = path.join(from, p.name);
    const b = path.join(to, p.name);
    if (fs.existsSync(b)) { skipped.push(p.name); continue; }
    try { fs.renameSync(a, b); }
    catch (e) {
      if (e.code !== 'EXDEV') { skipped.push(p.name); continue; }
      fs.copyFileSync(a, b, fs.constants.COPYFILE_EXCL);
      if (sha256(a) !== sha256(b)) { fs.rmSync(b, { force: true }); skipped.push(p.name); continue; }
      fs.rmSync(a);
    }
    moved.push(p.name);
    onMoved(a, b);
  }
  return { ok: true, moved, skipped };
}

// ---------- The window's side ----------
function registerStorageIpc({ ipcMain, app, dialog, getWin, location, prefs, recents, interval = 60000 }) {
  // prefs: the settings store (get() gives the saved values); recents: the recent files list.
  const dir = () => location.dir;
  let pendingUndo = null;
  try { ensureRepo(dir()); } catch { /* a read-only profile still opens; the history waits */ }
  const timer = setInterval(() => { try { commitSettled(dir()); } catch { /* tried again next time */ } }, interval);
  if (timer.unref) timer.unref();
  app.on('before-quit', () => { try { commitSettled(dir(), Date.now() + SETTLE_MS); } catch { /* the next start commits it */ } });

  const saveFolder = () => { const v = prefs.get().projectFolder; return typeof v === 'string' ? v : ''; };
  const documents = () => { try { return app.getPath('documents'); } catch { return ''; } };
  ipcMain.handle('storage:info', () => {
    const files = copyList(dir());
    const save = saveFolder();
    const projects = projectsIn(save);
    return {
      ok: true, platform: process.platform,
      profile: { dir: dir(), defaultDir: location.defaultDir, lost: location.lost, files: files.length, bytes: files.reduce((n, f) => n + f.size, 0), size: human(files.reduce((n, f) => n + f.size, 0)), tracked: trackedFiles(dir()).length, leftOut: leftOut(dir()), secrets: secretsIn(dir()), moved: !!pendingUndo },
      save: { dir: save, defaultLabel: documents() ? `where the system chooses, usually ${documents()}` : 'where the system chooses', projects: projects.length, size: human(projects.reduce((n, p) => n + p.size, 0)) },
    };
  });
  ipcMain.handle('storage:check', (_e, raw, purpose) => {
    const p = purpose === 'save' ? 'save' : 'profile';
    return checkFolder(raw, { purpose: p, current: p === 'save' ? saveFolder() : dir() });
  });
  ipcMain.handle('storage:browse', async (_e, purpose) => {
    const r = await dialog.showOpenDialog(getWin(), { title: purpose === 'save' ? 'Choose the save folder' : 'Choose a folder for the profile', properties: ['openDirectory', 'createDirectory'] });
    return r.canceled || !r.filePaths[0] ? { ok: false, canceled: true } : { ok: true, path: r.filePaths[0] };
  });
  ipcMain.handle('storage:history', () => history(dir()));
  ipcMain.handle('storage:move', (event, to, mode) => {
    const m = ['move', 'copy', 'fresh', 'switch'].includes(mode) ? mode : 'move';
    const r = moveProfile({ from: dir(), to, mode: m, defaultDir: location.defaultDir, onStep: (s) => event.sender.send('storage:step', s) });
    if (r.ok) pendingUndo = { previous: r.previous };
    return r;
  });
  ipcMain.handle('storage:undo', () => {
    if (!pendingUndo) return { ok: false, error: 'There is no move to undo.' };
    undoMove(location.defaultDir, pendingUndo.previous);
    pendingUndo = null;
    return { ok: true };
  });
  ipcMain.handle('storage:restart', () => { app.relaunch(); app.exit(0); return { ok: true }; });
  ipcMain.handle('storage:use-save', (_e, to, move) => {
    const check = checkFolder(to, { purpose: 'save', current: saveFolder() });
    if (!check.ok) return { ok: false, error: check.why };
    fs.mkdirSync(check.path, { recursive: true });
    const from = saveFolder();
    let moved = { moved: [], skipped: [] };
    if (move && from) moved = moveProjects(from, check.path, { onMoved: (a, b) => recents && recents.rename && recents.rename(a, b) });
    // The window saves the new folder as the projectFolder setting, as every other setting is saved.
    return { ok: true, path: check.path, moved: moved.moved.length, skipped: moved.skipped };
  });
}

module.exports = {
  POINTER, GITIGNORE, SECRETS, applyProfileLocation, writePointer, readPointer, undoMove, trackedFiles, leftOut, copyList, secretsIn,
  message, ensureRepo, commitSettled, history, checkFolder, moveProfile, moveProjects, projectsIn, registerStorageIpc, human,
};
