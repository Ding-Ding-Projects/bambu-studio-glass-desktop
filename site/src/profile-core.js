/* A profile folder for this website: its settings as files in a folder chosen with the browser's
   own folder picker, kept as a real Git repository (loose objects, a branch called main and an
   index, so git log, git status and git push work on it). Works on any handle shaped like the
   browser's FileSystemDirectoryHandle. Nothing here touches the network.
   SPDX-License-Identifier: AGPL-3.0-only */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(globalThis);
  else root.BSG_PROFILE_CORE = factory(root);
})(typeof self !== 'undefined' ? self : this, function (G) {
  'use strict';

  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const subtle = () => (G.crypto && G.crypto.subtle) || null;
  const BRANCH = 'main';
  const AUTHOR = { name: 'Bambu Studio Glass website', email: 'website@bambu-studio-glass.invalid' };

  // ------------------------------------------------------------ which settings go where
  /** Keys that hold a lock code, the code vault or the person's own words: kept out of history unless asked. */
  const SECRET = ['bsg-words', 'bsg-words-lock', 'bsg-school', 'bsg-otp-vault', 'bsg-locks', 'bsg-locked'];
  /** Never written: the folder's own record, which tab a page last showed, and the offline copy of pages (a cache). */
  const skipKey = (k) => typeof k !== 'string' || !k.startsWith('bsg-') || k === 'bsg-profile' || k === 'bsg-tabs' || k.startsWith('bsg-offline') || !/^bsg-[a-z0-9-]{1,60}$/.test(k);
  const IGNORE_ALWAYS = ['cache/', '*.lock', 'logs/'];

  const pretty = (v) => `${JSON.stringify(v, null, 2)}\n`;
  /** The files that hold these settings: [[key, value]] from this browser's storage. */
  function snapshot(entries, opts = {}) {
    const files = {};
    const keys = [];
    for (const [k, v] of [...entries].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
      if (skipKey(k) || typeof v !== 'string') continue;
      const dir = SECRET.includes(k) ? 'secrets' : 'settings';
      const name = k.slice(4);
      let parsed; let isJson = true;
      try { parsed = JSON.parse(v); } catch { isJson = false; }
      if (isJson) files[`${dir}/${name}.json`] = pretty(parsed);
      else files[`${dir}/${name}.txt`] = v;
      keys.push(k);
    }
    files['.gitignore'] = gitignore(!!opts.secrets);
    files['profile.json'] = pretty({ schemaVersion: 1, what: 'Settings of the Bambu Studio Glass website, kept in a folder of your choice', settings: keys.filter((k) => !SECRET.includes(k)).length, secrets: keys.filter((k) => SECRET.includes(k)).length });
    return files;
  }
  const gitignore = (secrets) => `# Left out of the history of this profile\n${[...IGNORE_ALWAYS, ...(secrets ? [] : ['secrets/'])].join('\n')}\n`;
  /** Which files a commit holds: everything the .gitignore of these files does not leave out. */
  function tracked(files) {
    const ign = (files['.gitignore'] || '').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    const out = (p) => ign.some((g) => (g.endsWith('/') ? p.startsWith(g) || p.includes(`/${g}`) : g.startsWith('*') ? p.endsWith(g.slice(1)) : p === g));
    return Object.fromEntries(Object.entries(files).filter(([p]) => !out(p)));
  }
  /** Back from files to [[key, value]] for this browser's storage. */
  function restore(files) {
    const out = [];
    for (const [p, text] of Object.entries(files)) {
      const m = /^(settings|secrets)\/([a-z0-9-]{1,60})\.(json|txt)$/.exec(p);
      if (!m) continue;
      const key = `bsg-${m[2]}`;
      if (skipKey(key)) continue;
      if (m[3] === 'txt') { out.push([key, text]); continue; }
      try { out.push([key, JSON.stringify(JSON.parse(text))]); } catch { /* a file that no longer reads as JSON is left out */ }
    }
    return out;
  }
  /** A short plain message for what changed. */
  function describe(changed, first) {
    const names = changed.filter((p) => /^(settings|secrets)\//.test(p)).map((p) => p.replace(/^(settings|secrets)\//, '').replace(/\.(json|txt)$/, ''));
    if (first) return `Profile created with .gitignore, ${changed.length} ${changed.length === 1 ? 'file' : 'files'}`;
    if (!names.length) return changed.includes('.gitignore') ? 'Change what is left out of the history' : 'Update the profile';
    const shown = names.slice(0, 3).join(', ');
    return `Change ${shown}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`;
  }

  // ------------------------------------------------------------ bytes
  const u8 = (x) => (x instanceof Uint8Array ? x : typeof x === 'string' ? enc.encode(x) : new Uint8Array(x));
  const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  const unhex = (h) => Uint8Array.from(h.match(/../g).map((x) => parseInt(x, 16)));
  const concat = (parts) => { const n = parts.reduce((a, p) => a + p.length, 0); const o = new Uint8Array(n); let at = 0; for (const p of parts) { o.set(p, at); at += p.length; } return o; };
  async function sha1(bytes) {
    const s = subtle();
    if (!s) throw new Error('This browser has no hashing (it needs a secure https page).');
    return new Uint8Array(await s.digest('SHA-1', bytes));
  }
  async function pipe(bytes, stream) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer()); }
  const deflate = (b) => pipe(b, new G.CompressionStream('deflate'));
  const inflate = (b) => pipe(b, new G.DecompressionStream('deflate'));
  const canGit = () => typeof G.CompressionStream === 'function' && typeof G.DecompressionStream === 'function' && !!subtle();

  // ------------------------------------------------------------ folder handles
  const notFound = (e) => e && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError' || e.code === 'ENOENT');
  async function dirAt(rootDir, parts, create) {
    let d = rootDir;
    for (const p of parts) d = await d.getDirectoryHandle(p, { create: !!create });
    return d;
  }
  async function readFile(rootDir, path) {
    const parts = path.split('/');
    const name = parts.pop();
    try {
      const d = await dirAt(rootDir, parts, false);
      const f = await (await d.getFileHandle(name)).getFile();
      return new Uint8Array(await f.arrayBuffer());
    } catch (e) { if (notFound(e)) return null; throw e; }
  }
  async function writeFile(rootDir, path, data) {
    const parts = path.split('/');
    const name = parts.pop();
    const d = await dirAt(rootDir, parts, true);
    const w = await (await d.getFileHandle(name, { create: true })).createWritable();
    try { await w.write(u8(data)); await w.close(); } catch (e) { try { await w.abort(); } catch { /* closed */ } throw e; }
  }
  async function removeFile(rootDir, path) {
    const parts = path.split('/');
    const name = parts.pop();
    try { await (await dirAt(rootDir, parts, false)).removeEntry(name); return true; } catch (e) { if (notFound(e)) return false; throw e; }
  }
  async function names(rootDir, path) {
    try {
      const d = await dirAt(rootDir, path ? path.split('/') : [], false);
      const out = [];
      for await (const [n, h] of d.entries()) out.push({ name: n, kind: h.kind });
      return out.sort((a, b) => (a.name < b.name ? -1 : 1));
    } catch (e) { if (notFound(e)) return []; throw e; }
  }
  /** What a chosen folder already holds: a profile of ours, a Git repository, other things, or nothing. */
  async function inspect(rootDir) {
    const top = await names(rootDir, '');
    const hasGit = top.some((x) => x.name === '.git' && x.kind === 'directory');
    const prof = await readFile(rootDir, 'profile.json');
    let profile = false;
    if (prof) { try { profile = JSON.parse(dec.decode(prof)).schemaVersion === 1; } catch { profile = false; } }
    const head = hasGit ? await headSha(rootDir) : null;
    return { empty: top.length === 0, count: top.length, hasGit, profile, head };
  }
  /** Can the folder be written? Writes a small file, reads it back and removes it. */
  async function canWrite(rootDir) {
    const path = '.bsg-write-check';
    const mark = `check ${Math.random().toString(36).slice(2)}`;
    try {
      await writeFile(rootDir, path, mark);
      const back = await readFile(rootDir, path);
      await removeFile(rootDir, path);
      return !!back && dec.decode(back) === mark;
    } catch { return false; }
  }

  // ------------------------------------------------------------ git objects
  async function objectBytes(type, body) {
    const b = u8(body);
    const raw = concat([enc.encode(`${type} ${b.length}\0`), b]);
    return { sha: hex(await sha1(raw)), raw };
  }
  async function hasObject(rootDir, sha) { return !!(await readFile(rootDir, `.git/objects/${sha.slice(0, 2)}/${sha.slice(2)}`)); }
  async function writeObject(rootDir, type, body) {
    const { sha, raw } = await objectBytes(type, body);
    if (!(await hasObject(rootDir, sha))) await writeFile(rootDir, `.git/objects/${sha.slice(0, 2)}/${sha.slice(2)}`, await deflate(raw));
    return sha;
  }
  /** A loose object, or null if it is not there as a loose object (Git may have packed it). */
  async function readObject(rootDir, sha) {
    if (!/^[0-9a-f]{40}$/.test(sha)) return null;
    const z = await readFile(rootDir, `.git/objects/${sha.slice(0, 2)}/${sha.slice(2)}`);
    if (!z) return null;
    const raw = await inflate(z);
    const nul = raw.indexOf(0);
    const [type, len] = dec.decode(raw.slice(0, nul)).split(' ');
    const body = raw.slice(nul + 1);
    if (Number(len) !== body.length) throw new Error(`Object ${sha.slice(0, 7)} is damaged.`);
    if (hex(await sha1(raw)) !== sha) throw new Error(`Object ${sha.slice(0, 7)} does not match its name.`);
    return { type, body };
  }
  // A tree's entries in Git's own order: by name, with a folder sorted as if its name ended in "/".
  const treeKey = (e) => (e.mode === '40000' ? `${e.name}/` : e.name);
  async function writeTree(rootDir, files) {
    const here = new Map();
    const subs = new Map();
    for (const [p, data] of Object.entries(files)) {
      const i = p.indexOf('/');
      if (i < 0) here.set(p, data);
      else { const d = p.slice(0, i); if (!subs.has(d)) subs.set(d, {}); subs.get(d)[p.slice(i + 1)] = data; }
    }
    const entries = [];
    for (const [name, data] of here) entries.push({ mode: '100644', name, sha: await writeObject(rootDir, 'blob', data) });
    for (const [name, sub] of subs) entries.push({ mode: '40000', name, sha: await writeTree(rootDir, sub) });
    entries.sort((a, b) => { const x = treeKey(a); const y = treeKey(b); return x < y ? -1 : x > y ? 1 : 0; });
    const body = concat(entries.flatMap((e) => [enc.encode(`${e.mode} ${e.name}\0`), unhex(e.sha)]));
    return writeObject(rootDir, 'tree', body);
  }
  /** Every file in a tree, as path to blob name. */
  async function readTree(rootDir, sha, prefix = '', out = {}) {
    const o = await readObject(rootDir, sha);
    if (!o || o.type !== 'tree') throw new Error(`Tree ${sha.slice(0, 7)} could not be read.`);
    const b = o.body;
    let at = 0;
    while (at < b.length) {
      const sp = b.indexOf(32, at);
      const nul = b.indexOf(0, sp);
      const mode = dec.decode(b.slice(at, sp));
      const name = dec.decode(b.slice(sp + 1, nul));
      const id = hex(b.slice(nul + 1, nul + 21));
      at = nul + 21;
      if (mode === '40000') await readTree(rootDir, id, `${prefix}${name}/`, out);
      else out[`${prefix}${name}`] = id;
    }
    return out;
  }
  function parseCommit(sha, text) {
    const end = text.indexOf('\n\n');
    const head = end < 0 ? text : text.slice(0, end);
    const message = end < 0 ? '' : text.slice(end + 2).replace(/\n$/, '');
    const c = { sha, tree: '', parents: [], time: 0, tz: '+0000', author: '', message };
    for (const line of head.split('\n')) {
      if (line.startsWith('tree ')) c.tree = line.slice(5);
      else if (line.startsWith('parent ')) c.parents.push(line.slice(7));
      else if (line.startsWith('committer ')) { const m = / (\d+) ([+-]\d{4})$/.exec(line); if (m) { c.time = Number(m[1]) * 1000; c.tz = m[2]; } }
      else if (line.startsWith('author ')) c.author = line.slice(7).replace(/ <[^>]*> \d+ [+-]\d{4}$/, '');
    }
    return c;
  }
  async function readCommit(rootDir, sha) {
    const o = await readObject(rootDir, sha);
    if (!o) return null;
    if (o.type !== 'commit') throw new Error(`${sha.slice(0, 7)} is not a commit.`);
    return parseCommit(sha, dec.decode(o.body));
  }
  const tzOf = (minutesWest) => { const m = -minutesWest; const s = m < 0 ? '-' : '+'; const a = Math.abs(m); return `${s}${String(Math.floor(a / 60)).padStart(2, '0')}${String(a % 60).padStart(2, '0')}`; };

  // ------------------------------------------------------------ refs and the index
  async function headSha(rootDir) {
    const head = await readFile(rootDir, '.git/HEAD');
    if (!head) return null;
    const h = dec.decode(head).trim();
    if (/^[0-9a-f]{40}$/.test(h)) return h;
    const ref = /^ref: (refs\/[A-Za-z0-9._/-]+)$/.exec(h);
    if (!ref) return null;
    const loose = await readFile(rootDir, `.git/${ref[1]}`);
    if (loose) return dec.decode(loose).trim() || null;
    const packed = await readFile(rootDir, '.git/packed-refs');
    if (packed) for (const line of dec.decode(packed).split('\n')) { const m = /^([0-9a-f]{40}) (.+)$/.exec(line.trim()); if (m && m[2] === ref[1]) return m[1]; }
    return null;
  }
  async function init(rootDir) {
    if (await readFile(rootDir, '.git/HEAD')) return false;
    await writeFile(rootDir, '.git/HEAD', `ref: refs/heads/${BRANCH}\n`);
    await writeFile(rootDir, '.git/config', '[core]\n\trepositoryformatversion = 0\n\tfilemode = false\n\tbare = false\n\tlogallrefupdates = true\n');
    await writeFile(rootDir, '.git/description', 'Profile of the Bambu Studio Glass website\n');
    await dirAt(rootDir, ['.git', 'objects'], true);
    await dirAt(rootDir, ['.git', 'refs', 'heads'], true);
    await dirAt(rootDir, ['.git', 'refs', 'tags'], true);
    return true;
  }
  /** Git's index (version 2), so git status shows the folder clean after a commit. */
  async function writeIndex(rootDir, files) {
    const paths = Object.keys(files).sort((a, b) => { const x = enc.encode(a); const y = enc.encode(b); for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i]; return x.length - y.length; });
    const parts = [];
    const headr = new Uint8Array(12); const hv = new DataView(headr.buffer);
    headr.set(enc.encode('DIRC')); hv.setUint32(4, 2); hv.setUint32(8, paths.length);
    parts.push(headr);
    for (const p of paths) {
      const data = u8(files[p]);
      const { sha } = await objectBytes('blob', data);
      const name = enc.encode(p);
      const len = 62 + name.length;
      const pad = 8 - (len % 8);
      const e = new Uint8Array(len + pad); const v = new DataView(e.buffer);
      v.setUint32(24, 0o100644); v.setUint32(36, data.length);
      e.set(unhex(sha), 40);
      v.setUint16(60, Math.min(name.length, 0xfff));
      e.set(name, 62);
      parts.push(e);
    }
    const body = concat(parts);
    await writeFile(rootDir, '.git/index', concat([body, await sha1(body)]));
  }

  // ------------------------------------------------------------ the profile itself
  /** Writes the files into the folder: changed ones only, and removes settings that are gone. */
  async function writeWorkTree(rootDir, files) {
    const wrote = [];
    for (const [p, text] of Object.entries(files)) {
      const now = await readFile(rootDir, p);
      if (now && dec.decode(now) === text) continue;
      await writeFile(rootDir, p, text);
      wrote.push(p);
    }
    for (const dir of ['settings', 'secrets']) {
      for (const n of await names(rootDir, dir)) {
        const p = `${dir}/${n.name}`;
        if (n.kind === 'file' && /\.(json|txt)$/.test(n.name) && !(p in files)) { await removeFile(rootDir, p); wrote.push(p); }
      }
    }
    return wrote;
  }
  /** Reads the profile's files back from the folder. */
  async function readWorkTree(rootDir) {
    const files = {};
    for (const p of ['.gitignore', 'profile.json']) { const b = await readFile(rootDir, p); if (b) files[p] = dec.decode(b); }
    for (const dir of ['settings', 'secrets']) {
      for (const n of await names(rootDir, dir)) {
        if (n.kind !== 'file' || !/^[a-z0-9-]{1,60}\.(json|txt)$/.test(n.name)) continue;
        const b = await readFile(rootDir, `${dir}/${n.name}`);
        if (b) files[`${dir}/${n.name}`] = dec.decode(b);
      }
    }
    return files;
  }
  /**
   * Records the files as a commit on main, if anything Git keeps changed. Gives back
   * { sha, changed, first } or { sha: null } when there was nothing to record.
   */
  async function commit(rootDir, files, opts = {}) {
    const first = await init(rootDir);
    const keep = tracked(files);
    const parent = await headSha(rootDir);
    const tree = await writeTree(rootDir, keep);
    let before = {};
    if (parent) {
      const pc = await readCommit(rootDir, parent);
      if (pc && pc.tree === tree && !opts.allowEmpty) { await writeIndex(rootDir, keep); return { sha: null, changed: [], first: false }; }
      if (pc) before = await readTree(rootDir, pc.tree);
    }
    const after = await readTree(rootDir, tree);
    const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((p) => before[p] !== after[p]).sort();
    const when = opts.time || Date.now();
    const tz = tzOf(opts.tzMinutesWest != null ? opts.tzMinutesWest : new Date(when).getTimezoneOffset());
    const who = `${AUTHOR.name} <${AUTHOR.email}> ${Math.floor(when / 1000)} ${tz}`;
    const message = (opts.message || describe(changed, !parent)).replace(/\r/g, '').trim();
    const text = `tree ${tree}\n${parent ? `parent ${parent}\n` : ''}author ${who}\ncommitter ${who}\n\n${message}\n`;
    const sha = await writeObject(rootDir, 'commit', text);
    await writeFile(rootDir, `.git/refs/heads/${BRANCH}`, `${sha}\n`);
    await writeIndex(rootDir, keep);
    return { sha, changed, first: !parent || first };
  }
  /** The newest commits first. packed is true when older history is packed by Git and not read here. */
  async function log(rootDir, limit = 50) {
    const out = [];
    let sha = await headSha(rootDir);
    let packed = false;
    while (sha && out.length < limit) {
      const c = await readCommit(rootDir, sha);
      if (!c) { packed = true; break; }
      out.push(c);
      sha = c.parents[0] || null;
    }
    for (let i = 0; i < out.length; i++) {
      const c = out[i];
      try {
        const now = await readTree(rootDir, c.tree);
        const prev = c.parents[0] ? await readCommit(rootDir, c.parents[0]) : null;
        const was = prev ? await readTree(rootDir, prev.tree) : {};
        c.files = [...new Set([...Object.keys(now), ...Object.keys(was)])].filter((p) => now[p] !== was[p]).length;
      } catch { c.files = null; }
    }
    return { commits: out, packed, more: !!sha && out.length >= limit };
  }
  /** The files a commit holds, as text. */
  async function filesAt(rootDir, sha) {
    const c = await readCommit(rootDir, sha);
    if (!c) throw new Error(`Commit ${sha.slice(0, 7)} is not in this folder as a loose object.`);
    const map = await readTree(rootDir, c.tree);
    const files = {};
    for (const [p, id] of Object.entries(map)) { const o = await readObject(rootDir, id); if (o) files[p] = dec.decode(o.body); }
    return files;
  }
  /** Do the folder's files say the same as these? Used to check a move before switching. */
  async function verify(rootDir, files) {
    const back = await readWorkTree(rootDir);
    const bad = Object.keys(files).filter((p) => back[p] !== files[p]);
    return { ok: bad.length === 0, bad };
  }
  /** The commands that back the folder up to a remote, for a terminal opened in the folder. */
  function remoteCommands(folder, address) {
    const q = (s) => `"${String(s).replace(/["`$\\]/g, '\\$&')}"`;
    const a = String(address || '').trim() || '<address of your private repository>';
    return [`cd ${q(folder || 'your profile folder')}`, `git remote add backup ${a}`, `git push -u backup ${BRANCH}`];
  }

  return Object.freeze({ SECRET, BRANCH, AUTHOR, skipKey, snapshot, gitignore, tracked, restore, describe, hex, sha1, deflate, inflate, canGit, readFile, writeFile, removeFile, names, inspect, canWrite, objectBytes, writeObject, readObject, writeTree, readTree, readCommit, parseCommit, headSha, init, writeIndex, writeWorkTree, readWorkTree, commit, log, filesAt, verify, remoteCommands, tzOf });
});
