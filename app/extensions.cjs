// Extensions: small programs that add to the app. Each one ships a manifest that names its program
// and the permissions it asks for. The rules (manifest check, permission kinds, secrets that are
// never sent, version review, call limits) are shared with the website in ui/lib/ext-core.js.
// A program runs as its own process: it gets one JSON-RPC 2.0 call on standard input holding only
// what its allowed read permissions cover, with secrets removed, and answers on standard output.
// It is stopped at the time limit, and an answer over the size limit is refused whole.
// Nothing here can cut a program off from the network; the network permission is the author's word.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const zlib = require('node:zlib');
const { spawn, execFile } = require('node:child_process');
const E = require('./ui/lib/ext-core.js');

const PACKAGE_LIMIT = 64 * 1024 * 1024;   // unpacked bytes in one package
const FILE_COUNT_LIMIT = 2000;
const LOG_KEEP = 200;
const ANSWER_SIZES = [16, 32, 64, 128, 256, 512, 1024, 2048, 4096];

// ------------------------------------------------------------------ Built-in extensions
// Two extensions ship with the app. They run as their own process too (ext-builtin.cjs), under
// the same permissions and limits as any extension you add.
const BUILTIN = [
  { id: 'plate-label', name: 'Plate label stamper', version: '1.4.0', desc: 'Makes a label for each plate from its name and today\'s date.', permissions: ['read-project', 'add-label'] },
  { id: 'cost-estimate', name: 'Ink cost estimator', version: '2.1.0', desc: 'Totals the grams of Ink each slot used in the last slice, and prices them when spool prices are allowed.', permissions: ['read-ink-usage', 'read-spool-prices'] },
];
const builtinManifest = (b) => ({ manifest: 2, id: b.id, name: b.name, version: b.version, protocol: E.PROTOCOL, run: 'ext-builtin.cjs', limits: { callSeconds: 5, answerKB: 256 }, permissions: b.permissions.slice() });

// ------------------------------------------------------------------ Small helpers
const clock = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(d);
const cmpVer = (a, b) => {
  const x = String(a).split('.').map(Number);
  const y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
};

let crcTable = null;
function crc32(buf) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Writes a ZIP of stored entries: [{ name, data }]. */
function zipStore(files) {
  const parts = [];
  const central = [];
  let off = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(String(f.data), 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(name.length, 28);
    cen.writeUInt32LE(off, 42);
    parts.push(local, name, data);
    central.push(cen, name);
    off += 30 + name.length + data.length;
  }
  const cdir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cdir.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cdir, end]);
}

/**
 * Reads a ZIP through its central directory. Returns [{ name, data }] for files, or throws with a
 * plain reason. Stored and deflated entries only; no names that climb out of the folder.
 */
function unzip(buf) {
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('This file is not a package: it has no ZIP directory.');
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  if (count > FILE_COUNT_LIMIT) throw new Error(`The package holds ${count} files, over the ${FILE_COUNT_LIMIT} file limit.`);
  const out = [];
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) throw new Error('The package directory is damaged.');
    const flags = buf.readUInt16LE(at + 8);
    const method = buf.readUInt16LE(at + 10);
    const csize = buf.readUInt32LE(at + 20);
    const usize = buf.readUInt32LE(at + 24);
    const nlen = buf.readUInt16LE(at + 28);
    const xlen = buf.readUInt16LE(at + 30);
    const clen = buf.readUInt16LE(at + 32);
    const lho = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nlen).toString(flags & 0x800 ? 'utf8' : 'latin1');
    at += 46 + nlen + xlen + clen;
    if (name.endsWith('/')) continue;
    if (flags & 1) throw new Error('The package is encrypted, so it cannot be read.');
    if (name.includes('\\') || name.startsWith('/') || /^[a-zA-Z]:/.test(name) || name.split('/').some((p) => p === '..' || p === '')) throw new Error(`The package has a file outside its own folder: ${name.slice(0, 80)}.`);
    if (method !== 0 && method !== 8) throw new Error(`${name.slice(0, 80)} is packed in a way this app cannot read.`);
    total += usize;
    if (total > PACKAGE_LIMIT) throw new Error('The package unpacks to more than 64 MB.');
    if (buf.readUInt32LE(lho) !== 0x04034b50) throw new Error('The package is damaged.');
    const start = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28);
    const raw = buf.subarray(start, start + csize);
    const data = method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, usize) }) : Buffer.from(raw);
    if (data.length !== usize) throw new Error(`${name.slice(0, 80)} did not unpack to its stated size.`);
    out.push({ name, data });
  }
  return out;
}

/** The files of a package with manifest.json at the top, from a ZIP or from a folder's manifest. */
async function readPackage(file) {
  const st = await fsp.stat(file);
  const base = path.basename(file);
  if (/^manifest\.json$/i.test(base)) {
    const dir = path.dirname(file);
    const files = [];
    let total = 0;
    const walk = async (d, rel) => {
      for (const ent of await fsp.readdir(d, { withFileTypes: true })) {
        const full = path.join(d, ent.name);
        const r = rel ? `${rel}/${ent.name}` : ent.name;
        if (ent.isSymbolicLink()) throw new Error(`The folder has a link, ${r.slice(0, 80)}, which an extension cannot carry.`);
        if (ent.isDirectory()) await walk(full, r);
        else if (ent.isFile()) {
          const data = await fsp.readFile(full);
          total += data.length;
          if (total > PACKAGE_LIMIT) throw new Error('The folder holds more than 64 MB.');
          if (files.length >= FILE_COUNT_LIMIT) throw new Error(`The folder holds more than ${FILE_COUNT_LIMIT} files.`);
          files.push({ name: r, data });
        }
      }
    };
    await walk(dir, '');
    return { files, from: dir };
  }
  if (st.size > PACKAGE_LIMIT) throw new Error('The package is over 64 MB.');
  const buf = await fsp.readFile(file);
  if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) {
    // A bare manifest picked on its own, with no program beside it, is checked but has nothing to run.
    return { files: [{ name: 'manifest.json', data: buf }], from: file, bare: true };
  }
  let files = unzip(buf);
  // A package may keep everything in one top folder.
  if (!files.some((f) => f.name === 'manifest.json')) {
    const tops = new Set(files.map((f) => f.name.split('/')[0]));
    const top = [...tops][0];
    if (tops.size === 1 && files.some((f) => f.name === `${top}/manifest.json`)) files = files.map((f) => ({ name: f.name.slice(top.length + 1), data: f.data }));
  }
  return { files, from: file };
}

// ------------------------------------------------------------------ Running one call
/** How to start an entry point: by its file type, with the program that runs that type. */
function commandFor(entry, { platform = process.platform, node = process.execPath } = {}) {
  const ext = path.extname(entry).toLowerCase();
  if (ext === '.py') return platform === 'win32' ? { cmd: 'py', args: ['-3', entry], needs: 'Python 3' } : { cmd: 'python3', args: [entry], needs: 'Python 3' };
  if (ext === '.js' || ext === '.cjs' || ext === '.mjs') return { cmd: node, args: [entry], node: true };
  if (ext === '.ps1') return platform === 'win32' ? { cmd: 'powershell.exe', args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', entry], needs: 'PowerShell' } : { cmd: 'pwsh', args: ['-NoProfile', '-File', entry], needs: 'PowerShell' };
  if (ext === '.sh') return platform === 'win32' ? null : { cmd: '/bin/sh', args: [entry] };
  if (ext === '.exe' || ext === '.bat' || ext === '.cmd') return platform === 'win32' ? { cmd: entry, args: [], shell: ext !== '.exe' } : null;
  return platform === 'win32' ? null : { cmd: entry, args: [] };
}

/** A short environment: no tokens, keys or settings of this app leak to the program. */
function childEnv(extra = {}) {
  const keep = ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'LANG', 'LC_ALL', 'PATHEXT', 'COMSPEC', 'LOCALAPPDATA', 'APPDATA'];
  const env = {};
  for (const k of keep) if (process.env[k] !== undefined) env[k] = process.env[k];
  return Object.assign(env, { PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' }, extra);
}

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32' && child.pid) execFile('taskkill', ['/T', '/F', '/PID', String(child.pid)], () => {});
  else try { child.kill('SIGKILL'); } catch { /* already gone */ }
}

/**
 * Runs one call: starts the program, writes the call as one line, and reads one answer line.
 * Resolves { ok, answer?, bytes, ms, reason?, stopped?, stderr }.
 */
function runCall({ dir, entry, msg, limits, builtin, platform }) {
  return new Promise((resolve) => {
    const how = builtin
      ? { cmd: process.execPath, args: [path.join(__dirname, 'ext-builtin.cjs'), builtin], node: true }
      : commandFor(path.join(dir, entry), { platform });
    if (!how) { resolve({ ok: false, reason: `This computer cannot start ${entry}. Extensions here run Python (.py), JavaScript (.js), PowerShell (.ps1)${(platform || process.platform) === 'win32' ? ' or .exe' : ' or shell'} programs.` }); return; }
    const cap = limits.answerKB * 1024;
    const started = Date.now();
    let child;
    try {
      child = spawn(how.cmd, how.args, { cwd: dir || __dirname, env: childEnv(how.node ? { ELECTRON_RUN_AS_NODE: '1' } : {}), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: !!how.shell });
    } catch (e) { resolve({ ok: false, reason: `The program could not start: ${e.message}` }); return; }
    let out = Buffer.alloc(0);
    let err = '';
    let done = false;
    const finish = (r) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      killTree(child);
      resolve(Object.assign({ ms: Date.now() - started, stderr: err.trim().slice(-600) }, r));
    };
    const timer = setTimeout(() => finish({ ok: false, stopped: true, reason: `No answer within ${limits.callSeconds} s, so the program was stopped. Nothing it was doing was kept.` }), limits.callSeconds * 1000);
    child.on('error', (e) => finish({ ok: false, reason: e.code === 'ENOENT' ? `${how.needs || 'The program'} was not found on this computer, so the extension could not start.` : `The program could not start: ${e.message}` }));
    child.stderr.on('data', (d) => { if (err.length < 8000) err += d.toString('utf8'); });
    const parse = (bytes) => {
      try { return { ok: true, answer: JSON.parse(bytes.toString('utf8')), bytes: bytes.length }; }
      catch { return { ok: false, bytes: bytes.length, reason: 'The answer is not JSON.' }; }
    };
    child.stdout.on('data', (d) => {
      out = Buffer.concat([out, d]);
      const nl = out.indexOf(0x0a);
      const line = nl >= 0 ? out.subarray(0, nl) : out;
      if (line.length > cap) { finish({ ok: false, bytes: line.length, reason: `The answer passed the ${E.size(cap)} limit, so it was refused whole. Nothing was cut.` }); return; }
      if (nl >= 0) finish(parse(line));
    });
    child.on('close', (code) => {
      if (done) return;
      if (out.length && out.length <= cap) finish(parse(out));
      else finish({ ok: false, reason: `The program ended with code ${code} without answering.` });
    });
    child.stdin.on('error', () => { /* the program may close its input early */ });
    child.stdin.end(`${JSON.stringify(msg)}\n`);
  });
}

// ------------------------------------------------------------------ The store
function makeExtensions({ root, platform } = {}) {
  const dir = path.join(root, 'extensions');
  const pendingDir = path.join(dir, '.pending');
  const file = path.join(root, 'extensions.json');
  let st = null;
  const busy = new Set();

  function load() {
    if (st) return st;
    try { st = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { st = {}; }
    st.app = Object.assign({ callSeconds: E.LIMITS.callSeconds.def, answerKB: E.LIMITS.answerKB.def }, st.app || {});
    st.items = st.items || {};
    st.log = Array.isArray(st.log) ? st.log : [];
    for (const b of BUILTIN) {
      const it = st.items[b.id] || (st.items[b.id] = { on: true, perms: Object.fromEntries(b.permissions.map((p) => [p, true])), runs: 0 });
      it.builtin = true;
      it.manifest = builtinManifest(b);
      it.desc = b.desc;
      it.by = 'Built into the app';
    }
    return st;
  }
  function save() {
    fs.mkdirSync(root, { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(st, null, 1));
    fs.renameSync(tmp, file);
  }
  function log(text, kind = '') {
    load().log.unshift({ at: clock(), text: String(text).slice(0, 400), kind });
    st.log.length = Math.min(st.log.length, LOG_KEEP);
  }

  function view(id) {
    const it = load().items[id];
    const m = it.manifest;
    const pending = it.pending || null;
    const added = pending ? E.newPerms(m.permissions || [], pending.permissions || []) : [];
    return {
      id, name: m.name, version: m.version, desc: it.desc || '', by: it.by || '', builtin: !!it.builtin,
      on: !!it.on, review: !!pending, pending, added, manifest: m, perms: it.perms || {}, runs: it.runs || 0,
      bare: !!it.bare, from: it.from || '', installedAt: it.installedAt || 0,
      limits: E.limitsFor(pending || m, load().app),
      folder: it.builtin ? '' : path.join(dir, id),
    };
  }
  function list() {
    const s = load();
    return { items: Object.keys(s.items).map(view).sort((a, b) => (b.builtin - a.builtin) || a.name.localeCompare(b.name)), app: { ...s.app }, log: s.log.slice(), sizes: ANSWER_SIZES };
  }

  async function writeFiles(target, files) {
    await fsp.rm(target, { recursive: true, force: true });
    for (const f of files) {
      const to = path.join(target, ...f.name.split('/'));
      if (!to.startsWith(target + path.sep)) throw new Error(`The package has a file outside its own folder: ${f.name.slice(0, 80)}.`);
      await fsp.mkdir(path.dirname(to), { recursive: true });
      await fsp.writeFile(to, f.data);
    }
    if (process.platform !== 'win32') {
      const man = JSON.parse(files.find((f) => f.name === 'manifest.json').data.toString('utf8'));
      if (man.run) { try { await fsp.chmod(path.join(target, man.run), 0o755); } catch { /* not there */ } }
    }
  }

  /** Installs or updates from a picked file. Returns { ok, id, update?, review?, message } or { refused, name, problems }. */
  async function install(picked) {
    const name = path.basename(picked);
    let pkg;
    try { pkg = await readPackage(picked); } catch (e) { log(`${name} refused: ${e.message}`, 'bad'); save(); return { refused: true, name, problems: [e.message] }; }
    const manFile = pkg.files.find((f) => f.name === 'manifest.json');
    if (!manFile) { log(`${name} refused: no manifest.json.`, 'bad'); save(); return { refused: true, name, problems: ['The package has no manifest.json at its top.'] }; }
    const out = E.check(manFile.data.toString('utf8'));
    const problems = out.problems.slice();
    const m = out.manifest;
    if (m && !pkg.bare && !pkg.files.some((f) => f.name === m.run)) problems.push(`The program ${m.run} named in the manifest is not in the package.`);
    if (m && BUILTIN.some((b) => b.id === m.id)) problems.push(`${m.id} is the id of an extension built into the app.`);
    if (problems.length) { log(`${name} refused: ${problems.length} ${problems.length === 1 ? 'problem' : 'problems'}.`, 'bad'); save(); return { refused: true, name, problems }; }
    const s = load();
    const have = s.items[m.id];
    if (have) {
      if (cmpVer(m.version, have.manifest.version) <= 0) return { ok: false, id: m.id, message: `${m.name} ${have.manifest.version} is already installed, and this package is version ${m.version}.` };
      const added = E.newPerms(have.manifest.permissions || [], m.permissions || []);
      if (added.length) {
        await writeFiles(path.join(pendingDir, m.id), pkg.files);
        have.pending = m; have.pendingFrom = name;
        log(`${m.name} ${m.version} is ready to update from ${name}, and waits for you: it asks for ${added.length} new ${added.length === 1 ? 'permission' : 'permissions'}.`, 'warn');
        save();
        return { ok: true, id: m.id, update: true, review: true, message: `${m.name} ${m.version} asks for ${added.length} new ${added.length === 1 ? 'permission' : 'permissions'}. It will not run until you allow it.` };
      }
      await writeFiles(path.join(dir, m.id), pkg.files);
      have.manifest = m; have.bare = !!pkg.bare; have.pending = null; have.from = name; have.by = `Added by you, last updated from ${name}`;
      for (const p of m.permissions || []) if (!(p in have.perms)) have.perms[p] = false;
      log(`${m.name} updated to ${m.version} from ${name}, with no new permissions.`, 'ok');
      save();
      return { ok: true, id: m.id, update: true, message: `${m.name} is updated to ${m.version}. It asks for nothing new.` };
    }
    await writeFiles(path.join(dir, m.id), pkg.files);
    s.items[m.id] = { on: false, perms: Object.fromEntries((m.permissions || []).map((p) => [p, false])), manifest: m, runs: 0, from: name, installedAt: Date.now(), bare: !!pkg.bare,
      desc: pkg.bare ? 'Only its manifest was picked, so there is no program to run yet.' : `Runs ${m.run}.`, by: `Added by you from ${name}` };
    log(`${m.name} ${m.version} installed from ${name}: off, with ${out.perms.length} ${out.perms.length === 1 ? 'permission' : 'permissions'} to read and allow first.`, 'ok');
    save();
    return { ok: true, id: m.id, message: `${m.name} is installed and off. Read each permission, allow the ones you want, then turn it on.` };
  }

  async function allow(id) {
    const it = load().items[id];
    if (!it || !it.pending) return { ok: false, message: 'Nothing waits for review.' };
    const m = it.pending;
    const added = E.newPerms(it.manifest.permissions || [], m.permissions || []);
    const from = path.join(pendingDir, id);
    const to = path.join(dir, id);
    await fsp.rm(to, { recursive: true, force: true });
    await fsp.rename(from, to);
    it.manifest = m; it.pending = null; it.on = true;
    if (it.pendingFrom) { it.from = it.pendingFrom; it.by = `Added by you, last updated from ${it.pendingFrom}`; it.pendingFrom = null; }
    for (const p of m.permissions || []) if (!(p in it.perms) || added.includes(p)) it.perms[p] = true;
    const msg = `${m.name} ${m.version} allowed with ${m.permissions.length} ${m.permissions.length === 1 ? 'permission' : 'permissions'}.`;
    log(msg, 'ok');
    save();
    return { ok: true, message: msg };
  }
  async function decline(id) {
    const it = load().items[id];
    if (!it || !it.pending) return { ok: false };
    await fsp.rm(path.join(pendingDir, id), { recursive: true, force: true });
    log(`${it.manifest.name} update to ${it.pending.version} declined. Version ${it.manifest.version} stays.`);
    it.pending = null; it.pendingFrom = null;
    save();
    return { ok: true };
  }
  function setOn(id, on) {
    const it = load().items[id];
    if (!it) return { ok: false };
    if (on && it.pending) return { ok: false, message: `${it.manifest.name} has an update waiting for review. Allow or decline it first.` };
    it.on = !!on;
    log(`${it.manifest.name} turned ${on ? 'on' : 'off'}.`);
    save();
    return { ok: true };
  }
  function setPerm(id, perm, on) {
    const it = load().items[id];
    if (!it || !(it.manifest.permissions || []).includes(perm)) return { ok: false };
    it.perms[perm] = !!on;
    const d = E.describe(perm);
    log(`${it.manifest.name}: ${d.label || perm} ${on ? 'allowed' : 'taken away'}.`);
    save();
    return { ok: true };
  }
  function setLimits(app) {
    const s = load();
    const cs = Number(app.callSeconds);
    const kb = Number(app.answerKB);
    if (Number.isFinite(cs)) s.app.callSeconds = Math.min(E.LIMITS.callSeconds.max, Math.max(E.LIMITS.callSeconds.min, Math.round(cs)));
    if (ANSWER_SIZES.includes(kb)) s.app.answerKB = kb;
    save();
    return { ok: true, app: { ...s.app } };
  }
  async function remove(id) {
    const it = load().items[id];
    if (!it || it.builtin) return { ok: false, message: 'Extensions built into the app can be turned off, not removed.' };
    await fsp.rm(path.join(dir, id), { recursive: true, force: true });
    await fsp.rm(path.join(pendingDir, id), { recursive: true, force: true });
    delete st.items[id];
    log(`${it.manifest.name} removed. Its program and its settings are gone.`);
    save();
    return { ok: true };
  }

  /** One call to an extension. data is what the app knows; only the allowed parts are sent. */
  async function run(id, data = {}) {
    const it = load().items[id];
    if (!it) return { ok: false, reason: 'That extension is not installed.' };
    const name = it.manifest.name;
    if (it.pending) { log(`${name} not started: version ${it.pending.version} waits for review.`, 'bad'); save(); return { ok: false, reason: `${name} ${it.pending.version} will not run until you allow its new permissions or decline the update.` }; }
    if (!it.on) return { ok: false, reason: `${name} is off. Turn it on in the list to run it.` };
    if (it.bare) return { ok: false, reason: `Only the manifest of ${name} was picked, so there is no program to run. Install its whole package.` };
    if (busy.has(id)) return { ok: false, reason: `${name} is already running.` };
    busy.add(id);
    try {
      const allowed = (it.manifest.permissions || []).filter((p) => it.perms[p]);
      const limits = E.limitsFor(it.manifest, load().app);
      const { msg, sent } = E.request('run', allowed, data || {});
      log(`${name} started as its own process, in its own folder.`);
      log(sent.length ? `Sent: ${sent.join(', ')}${sent.includes('printer') ? ' (access codes, serials and passwords removed)' : ''}.` : 'Sent: nothing, because no read permission is allowed or the app had none of that data.');
      const r = await runCall({ dir: it.builtin ? '' : path.join(dir, id), entry: it.manifest.run, msg, limits, builtin: it.builtin ? id : '', platform });
      if (!r.ok) {
        log(`${name} ${r.stopped ? 'stopped' : 'answer refused'} after ${r.ms || 0} ms: ${r.reason}`, 'bad');
        if (r.stderr) log(`${name} wrote: ${r.stderr.split('\n').pop()}`, 'bad');
        save();
        return { ok: false, reason: r.reason, ms: r.ms, sent };
      }
      const out = E.checkAnswer(r.answer, allowed, limits);
      if (!out.ok) { log(`${name} answer refused after ${r.ms} ms: ${out.reason}`, 'bad'); save(); return { ok: false, reason: out.reason, ms: r.ms, sent }; }
      it.runs = (it.runs || 0) + 1;
      const res = out.result;
      log(`${name} answered in ${r.ms} ms, ${E.size(out.bytes)}: ${String(res.message || 'no message').slice(0, 200)}`, 'ok');
      if (out.applied.length) log(`Changes it may make: ${out.applied.join(', ')}. They are shown here and not yet written into the project.`);
      if (out.refused.length) log(`Refused changes it is not allowed to make: ${out.refused.join(', ')}.`, 'bad');
      if (res.wantsNetwork) log(`${name} says it reaches ${String(res.wantsNetwork).slice(0, 80)}.`);
      save();
      return { ok: true, ms: r.ms, bytes: out.bytes, sent, applied: out.applied, refused: out.refused, result: res };
    } finally {
      busy.delete(id);
    }
  }

  /** A starter package: a manifest and a Python program that answers one call. */
  function starter() {
    const manifest = { manifest: 2, id: 'my-first-extension', name: 'My first extension', version: '0.1.0', protocol: E.PROTOCOL, run: 'run.py', limits: { callSeconds: 5, answerKB: 256 }, permissions: ['read-project'] };
    const py = ['# Reads one JSON-RPC 2.0 call per line on standard input and answers on standard output.', 'import json, sys', '', 'for line in sys.stdin:', '    call = json.loads(line)', '    plates = call.get("params", {}).get("project", {}).get("plates", [])', '    answer = {"jsonrpc": "2.0", "id": call["id"], "result": {"message": f"This project has {len(plates)} plates."}}', '    print(json.dumps(answer), flush=True)', ''].join('\n');
    return zipStore([{ name: 'my-first-extension/manifest.json', data: `${JSON.stringify(manifest, null, 2)}\n` }, { name: 'my-first-extension/run.py', data: py }]);
  }

  return { list, view, install, allow, decline, setOn, setPerm, setLimits, remove, run, starter, log: (t, k) => { log(t, k); save(); }, dir };
}

function registerExtensionsIpc({ ipcMain, dialog, shell, app, getWin }) {
  const ext = makeExtensions({ root: app.getPath('userData') });
  ipcMain.handle('ext:list', () => ext.list());
  ipcMain.handle('ext:install', async (_e, file) => {
    let picked = typeof file === 'string' && file ? file : '';
    if (!picked) {
      const r = await dialog.showOpenDialog(getWin(), { title: 'Install an extension', properties: ['openFile'], filters: [{ name: 'Extension packages', extensions: ['bsgx', 'zip', 'json'] }] });
      if (r.canceled || !r.filePaths.length) return { cancelled: true };
      picked = r.filePaths[0];
    }
    return ext.install(picked);
  });
  ipcMain.handle('ext:allow', (_e, id) => ext.allow(String(id)));
  ipcMain.handle('ext:decline', (_e, id) => ext.decline(String(id)));
  ipcMain.handle('ext:on', (_e, id, on) => ext.setOn(String(id), !!on));
  ipcMain.handle('ext:perm', (_e, id, perm, on) => ext.setPerm(String(id), String(perm), !!on));
  ipcMain.handle('ext:limits', (_e, app2) => ext.setLimits(app2 || {}));
  ipcMain.handle('ext:remove', (_e, id) => ext.remove(String(id)));
  ipcMain.handle('ext:show', (_e, id) => {
    const v = ext.list().items.find((x) => x.id === String(id));
    if (v && v.folder && fs.existsSync(v.folder)) shell.openPath(v.folder);
  });
  ipcMain.handle('ext:run', (_e, id, data) => ext.run(String(id), data && typeof data === 'object' ? data : {}));
  ipcMain.handle('ext:starter', async () => {
    const r = await dialog.showSaveDialog(getWin(), { title: 'Save a starter extension', defaultPath: 'my-first-extension.bsgx', filters: [{ name: 'Extension package', extensions: ['bsgx'] }] });
    if (r.canceled || !r.filePath) return { cancelled: true };
    await fsp.writeFile(r.filePath, ext.starter());
    ext.log('Saved a starter package with a manifest and a Python program.', 'ok');
    return { ok: true, file: r.filePath };
  });
  return ext;
}

module.exports = { makeExtensions, registerExtensionsIpc, readPackage, unzip, zipStore, commandFor, runCall, BUILTIN, ANSWER_SIZES };
