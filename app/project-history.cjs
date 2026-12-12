'use strict';
// Versions of a project: each time a 3MF project is opened and its bytes differ from the last copy kept,
// a copy goes into the app's own data folder with a short summary of what it held. The project file
// itself is never changed. A kept copy can be saved somewhere else; nothing is ever restored over the file.
// SPDX-License-Identifier: AGPL-3.0-only
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const MAX_REVISIONS = 30;              // per project; the oldest copies go first
const MAX_COPY = 300 * 1024 * 1024;    // larger files keep their summary only

const sha = (file) => new Promise((resolve, reject) => {
  const h = crypto.createHash('sha256');
  fs.createReadStream(file).on('error', reject).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex')));
});

// What a version held, from what readProject gave back.
function summarize(p) {
  return {
    title: String(p.title || ''), plates: p.plates ? p.plates.length : 0, objects: Number(p.objectCount) || 0,
    process: String(p.process || ''), printer: String(p.printer || ''),
    inks: (p.inks || []).map((i) => String(i.name || i.type || '')).filter(Boolean),
    files: p.files ? p.files.length : 0,
    seconds: p.totals ? p.totals.seconds : 0, grams: p.totals ? p.totals.grams : 0,
    application: String(p.application || ''),
  };
}

// What changed from one version to the next, as short lines a person can read.
function changes(before, after) {
  if (!before) return ['First version kept on this computer'];
  const out = [];
  const was = (label, a, b) => { if (a !== b) out.push(`${label}: ${a || 'none'} to ${b || 'none'}`); };
  was('Title', before.title, after.title);
  if (before.plates !== after.plates) out.push(`Plates: ${before.plates} to ${after.plates}`);
  if (before.objects !== after.objects) out.push(`Objects: ${before.objects} to ${after.objects}`);
  was('Process', before.process, after.process);
  was('Printer', before.printer, after.printer);
  was('Ink', before.inks.join(', '), after.inks.join(', '));
  if (before.files !== after.files) out.push(`Files stored with it: ${before.files} to ${after.files}`);
  if (!out.length && (before.seconds !== after.seconds || before.grams !== after.grams)) out.push('Sliced again, so the estimates changed');
  if (!out.length) out.push('Saved again; the plates, profile and Ink are the same');
  return out;
}

function createProjectHistory(dir) {
  const folderOf = (file) => path.join(dir, crypto.createHash('sha256').update(path.resolve(file)).digest('hex').slice(0, 24));
  const indexOf = (folder) => path.join(folder, 'index.json');

  function readIndex(file) {
    try {
      const j = JSON.parse(fs.readFileSync(indexOf(folderOf(file)), 'utf8'));
      return Array.isArray(j.revisions) ? j : { revisions: [] };
    } catch { return { revisions: [] }; }
  }
  function writeIndex(file, index) {
    const folder = folderOf(file);
    fs.mkdirSync(folder, { recursive: true });
    const tmp = `${indexOf(folder)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(index, null, 1));
    fs.renameSync(tmp, indexOf(folder));
  }

  function view(file, index) {
    const revs = index.revisions;
    return revs.map((r, i) => ({
      n: r.n, at: r.at, size: r.size, kept: !!r.copy, current: i === revs.length - 1,
      summary: r.summary, changes: changes(i ? revs[i - 1].summary : null, r.summary),
    })).reverse();
  }

  // Keeps a copy of the file when its bytes are new, then lists every version, newest first.
  async function record(file, project) {
    const stat = fs.statSync(file);
    const hash = await sha(file);
    const index = readIndex(file);
    const last = index.revisions[index.revisions.length - 1];
    if (!last || last.sha !== hash) {
      const n = last ? last.n + 1 : 1;
      const folder = folderOf(file);
      fs.mkdirSync(folder, { recursive: true });
      let copy = null;
      if (stat.size <= MAX_COPY) { copy = `v${n}.3mf`; await fs.promises.copyFile(file, path.join(folder, copy)); }
      index.path = path.resolve(file);
      index.revisions.push({ n, sha: hash, at: Date.now(), size: stat.size, copy, summary: summarize(project) });
      while (index.revisions.length > MAX_REVISIONS) {
        const gone = index.revisions.shift();
        if (gone.copy) fs.rmSync(path.join(folder, gone.copy), { force: true });
      }
      writeIndex(file, index);
    }
    return view(file, index);
  }

  function list(file) { return view(file, readIndex(file)); }

  // Where the kept copy of version n is, or null when only its summary was kept.
  function copyOf(file, n) {
    const r = readIndex(file).revisions.find((x) => x.n === Number(n));
    if (!r || !r.copy || !/^v\d+\.3mf$/.test(r.copy)) return null;
    const p = path.join(folderOf(file), r.copy);
    return fs.existsSync(p) ? p : null;
  }

  return { record, list, copyOf };
}

function registerProjectHistoryIpc({ ipcMain, app, dialog, getWin, checked }) {
  const history = createProjectHistory(path.join(app.getPath('userData'), 'project-history'));
  const guarded = (fn) => async (...args) => { try { return await fn(...args); } catch (e) { return { ok: false, error: e.message }; } };
  ipcMain.handle('projectHistory:list', guarded((_e, p) => ({ ok: true, versions: history.list(checked(p)) })));
  ipcMain.handle('projectHistory:save', guarded(async (_e, p, n) => {
    const file = checked(p);
    const from = history.copyOf(file, n);
    if (!from) return { ok: false, error: 'Only the summary of this version was kept, so there is no copy to save.' };
    const base = path.basename(file, path.extname(file));
    const r = await dialog.showSaveDialog(getWin(), { title: `Save version ${Number(n)} as a copy`, defaultPath: `${base} version ${Number(n)}.3mf`, filters: [{ name: '3MF projects', extensions: ['3mf'] }] });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    if (path.resolve(r.filePath) === path.resolve(file)) return { ok: false, error: 'Choose another name, so the project file stays as it is.' };
    await fs.promises.copyFile(from, r.filePath);
    return { ok: true, path: r.filePath };
  }));
  return history;
}

module.exports = { createProjectHistory, registerProjectHistoryIpc, summarize, changes };
