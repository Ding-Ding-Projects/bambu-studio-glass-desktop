'use strict';
// A small Git writer and reader for the profile folder's history, so the app needs no Git program.
// It writes loose objects, the main branch and an index that Git itself reads as clean, and it
// reads the commits back for the Profile history list. Objects that Git has packed (after a
// "git gc" run by hand) cannot be read here; the list then ends at the last loose commit.
// SPDX-License-Identifier: AGPL-3.0-only
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const sha1 = (buf) => crypto.createHash('sha1').update(buf).digest('hex');
const gitDirOf = (dir) => path.join(dir, '.git');
const BRANCH = 'refs/heads/main';

function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

function writeObject(gitDir, type, body) {
  const data = Buffer.concat([Buffer.from(`${type} ${body.length}\0`), body]);
  const sha = sha1(data);
  const file = path.join(gitDir, 'objects', sha.slice(0, 2), sha.slice(2));
  if (!fs.existsSync(file)) writeAtomic(file, zlib.deflateSync(data));
  return sha;
}

function readObject(gitDir, sha) {
  const file = path.join(gitDir, 'objects', sha.slice(0, 2), sha.slice(2));
  const data = zlib.inflateSync(fs.readFileSync(file));
  const nul = data.indexOf(0);
  const [type] = data.subarray(0, nul).toString().split(' ');
  return { type, body: data.subarray(nul + 1) };
}

function isRepo(dir) { return fs.existsSync(path.join(gitDirOf(dir), 'HEAD')); }

function init(dir) {
  const g = gitDirOf(dir);
  if (isRepo(dir)) return false;
  fs.mkdirSync(path.join(g, 'objects'), { recursive: true });
  fs.mkdirSync(path.join(g, 'refs', 'heads'), { recursive: true });
  fs.writeFileSync(path.join(g, 'HEAD'), `ref: ${BRANCH}\n`);
  fs.writeFileSync(path.join(g, 'config'), '[core]\n\trepositoryformatversion = 0\n\tfilemode = false\n\tbare = false\n');
  return true;
}

function head(dir) {
  const g = gitDirOf(dir);
  let ref = BRANCH;
  try { const h = fs.readFileSync(path.join(g, 'HEAD'), 'utf8').trim(); if (h.startsWith('ref: ')) ref = h.slice(5); else if (/^[0-9a-f]{40}$/.test(h)) return h; } catch { return null; }
  try { return fs.readFileSync(path.join(g, ref), 'utf8').trim(); } catch { /* maybe packed */ }
  try {
    const line = fs.readFileSync(path.join(g, 'packed-refs'), 'utf8').split('\n').find((l) => l.endsWith(` ${ref}`));
    return line ? line.slice(0, 40) : null;
  } catch { return null; }
}

// Git orders tree entries by name, comparing a folder as if its name ended in "/".
const treeKey = (e) => (e.tree ? `${e.name}/` : e.name);
function writeTree(gitDir, files) {
  const here = new Map();
  for (const f of files) {
    const [first, ...rest] = f.rel.split('/');
    if (!rest.length) here.set(first, { name: first, sha: f.sha });
    else { const t = here.get(first) || { name: first, tree: true, files: [] }; t.files.push({ rel: rest.join('/'), sha: f.sha }); here.set(first, t); }
  }
  const entries = [...here.values()].map((e) => (e.tree ? { ...e, sha: writeTree(gitDir, e.files) } : e));
  entries.sort((a, b) => Buffer.compare(Buffer.from(treeKey(a)), Buffer.from(treeKey(b))));
  const body = Buffer.concat(entries.map((e) => Buffer.concat([Buffer.from(`${e.tree ? '40000' : '100644'} ${e.name}\0`), Buffer.from(e.sha, 'hex')])));
  return writeObject(gitDir, 'tree', body);
}

function parseCommit(body) {
  const text = body.toString('utf8');
  const split = text.indexOf('\n\n');
  const headers = text.slice(0, split).split('\n');
  const out = { tree: '', parents: [], when: 0, message: text.slice(split + 2).replace(/\n$/, '') };
  for (const h of headers) {
    if (h.startsWith('tree ')) out.tree = h.slice(5);
    else if (h.startsWith('parent ')) out.parents.push(h.slice(7));
    else if (h.startsWith('committer ')) { const m = / (\d+) [+-]\d{4}$/.exec(h); if (m) out.when = Number(m[1]) * 1000; }
  }
  return out;
}

// path -> blob sha for every file in a tree.
function flatten(gitDir, treeSha, prefix = '', out = new Map()) {
  const { body } = readObject(gitDir, treeSha);
  let i = 0;
  while (i < body.length) {
    const sp = body.indexOf(0x20, i);
    const nul = body.indexOf(0, sp);
    const mode = body.subarray(i, sp).toString();
    const name = body.subarray(sp + 1, nul).toString('utf8');
    const sha = body.subarray(nul + 1, nul + 21).toString('hex');
    i = nul + 21;
    if (mode === '40000') flatten(gitDir, sha, `${prefix}${name}/`, out);
    else out.set(prefix + name, sha);
  }
  return out;
}

// The index Git keeps for the working folder, so "git status" shows the folder as clean.
function writeIndex(dir, files) {
  const sorted = files.slice().sort((a, b) => Buffer.compare(Buffer.from(a.rel), Buffer.from(b.rel)));
  const parts = [];
  const headBuf = Buffer.alloc(12);
  headBuf.write('DIRC', 0);
  headBuf.writeUInt32BE(2, 4);
  headBuf.writeUInt32BE(sorted.length, 8);
  parts.push(headBuf);
  for (const f of sorted) {
    const st = f.stat;
    const name = Buffer.from(f.rel);
    const len = 62 + name.length;
    const entry = Buffer.alloc(len + (8 - (len % 8)));
    const secs = (ms) => Math.floor(ms / 1000) >>> 0;
    const nanos = (ms) => Math.round((ms % 1000) * 1e6) >>> 0;
    entry.writeUInt32BE(secs(st.ctimeMs), 0); entry.writeUInt32BE(nanos(st.ctimeMs), 4);
    entry.writeUInt32BE(secs(st.mtimeMs), 8); entry.writeUInt32BE(nanos(st.mtimeMs), 12);
    entry.writeUInt32BE(st.dev >>> 0, 16); entry.writeUInt32BE(st.ino >>> 0, 20);
    entry.writeUInt32BE(0o100644, 24); entry.writeUInt32BE(st.uid >>> 0, 28); entry.writeUInt32BE(st.gid >>> 0, 32);
    entry.writeUInt32BE(st.size >>> 0, 36);
    Buffer.from(f.sha, 'hex').copy(entry, 40);
    entry.writeUInt16BE(Math.min(name.length, 0xfff), 60);
    name.copy(entry, 62);
    parts.push(entry);
  }
  const body = Buffer.concat(parts);
  writeAtomic(path.join(gitDirOf(dir), 'index'), Buffer.concat([body, crypto.createHash('sha1').update(body).digest()]));
}

// Commits the given files (paths relative to dir, with "/") when anything changed since the last
// commit. The message may be a function of { added, changed, removed }. Returns the new commit's
// sha, or null when nothing changed.
function commit(dir, rels, message, { name = 'Bambu Studio Glass', email = 'profile@bambu-studio-glass.invalid', when = Date.now() } = {}) {
  init(dir);
  const g = gitDirOf(dir);
  const files = [];
  for (const rel of rels) {
    const full = path.join(dir, ...rel.split('/'));
    let data, stat;
    try { data = fs.readFileSync(full); stat = fs.statSync(full); } catch { continue; }
    files.push({ rel, sha: writeObject(g, 'blob', data), stat });
  }
  const tree = writeTree(g, files);
  const parent = head(dir);
  let parentTree = null;
  if (parent) { try { parentTree = parseCommit(readObject(g, parent).body).tree; } catch { parentTree = null; } }
  writeIndex(dir, files);
  if (parentTree === tree) return null;
  if (typeof message === 'function') {
    let before = new Map();
    try { if (parentTree) before = flatten(g, parentTree); } catch { before = new Map(); }
    const now = new Map(files.map((f) => [f.rel, f.sha]));
    message = message({
      added: [...now.keys()].filter((p) => !before.has(p)),
      changed: [...now.keys()].filter((p) => before.has(p) && before.get(p) !== now.get(p)),
      removed: [...before.keys()].filter((p) => !now.has(p)),
    });
  }
  const stamp = `${Math.floor(when / 1000)} +0000`;
  const who = `${name} <${email}> ${stamp}`;
  const text = `tree ${tree}\n${parent ? `parent ${parent}\n` : ''}author ${who}\ncommitter ${who}\n\n${String(message).trim()}\n`;
  const sha = writeObject(g, 'commit', Buffer.from(text, 'utf8'));
  writeAtomic(path.join(g, BRANCH), `${sha}\n`);
  return sha;
}

// The newest commits first: { sha, message, when, files } where files counts the paths changed.
function log(dir, max = 50) {
  const g = gitDirOf(dir);
  const out = [];
  let sha = head(dir);
  let complete = true;
  while (sha && out.length < max) {
    let c;
    try { c = parseCommit(readObject(g, sha).body); } catch { complete = false; break; }
    let files = 0;
    try {
      const now = flatten(g, c.tree);
      const before = c.parents[0] ? flatten(g, parseCommit(readObject(g, c.parents[0]).body).tree) : new Map();
      for (const [p, s] of now) if (before.get(p) !== s) files++;
      for (const p of before.keys()) if (!now.has(p)) files++;
    } catch { files = 0; }
    out.push({ sha, message: c.message.split('\n')[0], when: c.when, files });
    sha = c.parents[0] || null;
  }
  return { commits: out, complete, more: !!sha && complete && out.length === max };
}

function count(dir) {
  let n = 0;
  let sha = head(dir);
  const g = gitDirOf(dir);
  while (sha && n < 100000) { try { sha = parseCommit(readObject(g, sha).body).parents[0] || null; n++; } catch { break; } }
  return n;
}

module.exports = { init, isRepo, head, commit, log, count, flatten, readObject };
