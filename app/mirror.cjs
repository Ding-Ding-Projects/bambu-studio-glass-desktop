// Sanitized instruction mirror: the main-process side. It opens a private instructions file, saves a
// mirror only when the leak scan finds nothing in it, reads a repository folder (every text file, or
// only the lines added in staged changes, read with git on this computer) for the leak scan, and
// checks the wording rules lock. It never sends anything anywhere.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
require('./ui/lib/mirror-core.js');

const M = globalThis.BSG_MIRROR;
const MAX_SOURCE = 1024 * 1024;
const MAX_FILE = 512 * 1024;
const MAX_FILES = 3000;
const SKIP = new Set(['node_modules', '.git', 'dist', 'out', 'build', '.cache', 'vendor']);
const TEXT = /\.(?:md|markdown|txt|json|ya?ml|toml|ini|cfg|conf|js|cjs|mjs|ts|tsx|jsx|html?|css|scss|c|cc|cpp|cxx|h|hpp|py|sh|ps1|bat|cmd|cmake|xml|svg|csv)$/i;
const KNOWN = new Set(['README', 'AGENTS', 'CLAUDE', 'LICENSE', 'Dockerfile', 'Makefile', 'CODEOWNERS', '.gitignore', '.gitattributes', '.editorconfig', '.env.example']);

/** Reads a private instructions file of at most 1 MiB. */
function readSource(file) {
  const st = fs.statSync(file);
  if (!st.isFile() || st.size > MAX_SOURCE) throw new Error('Pick a text file of at most 1 MiB, such as the shared instructions.');
  return { name: path.basename(file), text: fs.readFileSync(file, 'utf8') };
}

const isText = (name) => TEXT.test(name) || KNOWN.has(name) || KNOWN.has(name.replace(/\.[^.]+$/, ''));

/** Every text file of a folder as { name, text }, skipping build output, links and big files. */
function readFolder(dir) {
  const out = []; let skipped = 0; let capped = false;
  const walk = (d, rel, depth) => {
    if (depth > 12 || capped) return;
    let list;
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    list.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of list) {
      if (capped) return;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isSymbolicLink()) { skipped += 1; continue; }
      if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(path.join(d, e.name), r, depth + 1); continue; }
      if (!e.isFile() || !isText(e.name)) continue;
      const p = path.join(d, e.name);
      let st;
      try { st = fs.statSync(p); } catch { continue; }
      if (st.size > MAX_FILE) { skipped += 1; continue; }
      if (out.length >= MAX_FILES) { capped = true; return; }
      out.push({ name: r, text: fs.readFileSync(p, 'utf8') });
    }
  };
  walk(dir, '', 0);
  return { files: out, skipped, capped };
}

/** The lines added in the staged changes of a git folder, one surface per file. */
function readStaged(dir) {
  let diff;
  try {
    diff = execFileSync('git', ['-C', dir, 'diff', '--cached', '--no-color', '--no-ext-diff', '-U0', '--diff-filter=ACMR'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'], timeout: 20000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  } catch (e) {
    throw new Error('That folder is not a git repository, or git is not installed here.');
  }
  const files = []; let cur = null;
  for (const l of diff.split('\n')) {
    const m = l.match(/^\+\+\+ b\/(.+)$/);
    if (m) { cur = { name: m[1], text: '' }; files.push(cur); continue; }
    if (cur && l.startsWith('+') && !l.startsWith('+++')) cur.text += `${l.slice(1)}\n`;
  }
  return { files: files.filter((f) => f.text), skipped: 0, capped: false };
}

/** The wording rules lock of a repository folder: { state: 'none' | 'ok' | 'changed', ... }. */
function checkLock(dir) {
  let lock;
  try { lock = JSON.parse(fs.readFileSync(path.join(dir, 'wording-rules.lock.json'), 'utf8')); } catch { return { state: 'none' }; }
  let md;
  try { md = fs.readFileSync(path.join(dir, String(lock.file || 'AGENTS.md')), 'utf8'); } catch { return { state: 'changed', reason: `${lock.file || 'AGENTS.md'} is missing` }; }
  const sec = M.ruleSection(md, String(lock.section || ''));
  if (!sec) return { state: 'changed', reason: `${lock.file} has no "${lock.section}" section` };
  const actual = crypto.createHash('sha256').update(sec, 'utf8').digest('hex');
  return actual === lock.sha256 ? { state: 'ok', section: lock.section, hash: actual, changes: (lock.changes || []).length } : { state: 'changed', reason: `the "${lock.section}" section changed without a lock update` };
}

/** A mirror is saved only when the leak scan finds nothing in it. */
function canSave(text, words) {
  const r = M.scan([{ name: 'mirror', text: String(text || '') }], words || []);
  return r.state === 'clear' ? null : `${r.findings.length} private detail${r.findings.length === 1 ? ' is' : 's are'} still in the mirror, so it was not saved.`;
}

function registerMirrorIpc({ ipcMain, dialog, getWin }) {
  const h = (name, fn) => ipcMain.handle(name, async (_e, ...a) => { try { return { ok: true, v: await fn(...a) }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } });
  h('mirror:openSource', async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Open the shared instructions', properties: ['openFile'], filters: [{ name: 'Instructions', extensions: ['md', 'txt'] }, { name: 'Any file', extensions: ['*'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    return readSource(r.filePaths[0]);
  });
  h('mirror:save', async (target, text, words) => {
    const why = canSave(text, words);
    if (why) throw new Error(why);
    const name = target === 'AGENTS.md' ? 'AGENTS.md' : 'README.md';
    const r = await dialog.showSaveDialog(getWin(), { title: 'Save the sanitized mirror', defaultPath: name, filters: [{ name: 'Markdown', extensions: ['md'] }] });
    if (r.canceled || !r.filePath) return { saved: false };
    fs.writeFileSync(r.filePath, String(text));
    return { saved: true, name: path.basename(r.filePath) };
  });
  h('mirror:readRepo', async (mode, pick) => {
    let dir = process.env.BSG_MIRROR_REPO;
    if (pick || !dir) {
      const r = await dialog.showOpenDialog(getWin(), { title: 'Pick the repository folder to scan', properties: ['openDirectory'] });
      if (r.canceled || !r.filePaths[0]) return null;
      dir = r.filePaths[0];
    }
    const read = mode === 'staged' ? readStaged(dir) : readFolder(dir);
    return { dir: path.basename(dir), mode: mode === 'staged' ? 'staged' : 'all', ...read, lock: checkLock(dir) };
  });
}

module.exports = { readSource, readFolder, readStaged, checkLock, canSave, isText, registerMirrorIpc };
