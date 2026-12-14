// The Virtual disks page in the main process: a list of VHD, VHDX, VHD Set and ISO files the person
// added or made, read from their own bytes; new empty disks; Quick pack, which turns files and folders
// into a new VHDX with a FAT32 volume and checks every file by SHA-256 by reading the disk back; and
// convert between VHDX and VHD by copying the used blocks. Attach, detach, compact, resize and merge
// run diskpart on Windows, which asks for administrator rights; elsewhere they say Windows is needed.
// A disk file is never replaced: new files get a free name beside the source.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');

require('./ui/lib/vdisk-core.js');
const VD = globalThis.BSG_VD;
const MB = VD.MB;
const SECTOR = 512;
const PACK_LIMIT = 256 * 1024 * MB; // FAT32 tables for larger packs would not fit in memory comfortably
const FILE_LIMIT = 4 * 1024 * MB - 1; // the largest file FAT32 can hold

const r16 = (b, at) => b[at] | (b[at + 1] << 8);
const r32 = (b, at) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;
const r64 = (b, at) => r32(b, at) + r32(b, at + 4) * 0x100000000;
const rb32 = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const rb64 = (b, at) => rb32(b, at) * 0x100000000 + rb32(b, at + 4);
const text = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
const same = (a, at, b) => b.every((v, i) => a[at + i] === v);

// ---------- Files ----------
// A synchronous reader over one open file: read(offset, length) gives bytes, zeros past the end.
function opener(file) {
  const fd = fs.openSync(file, 'r');
  const size = fs.fstatSync(fd).size;
  const read = (off, len) => {
    const out = new Uint8Array(len);
    if (off < size) fs.readSync(fd, out, 0, Math.min(len, size - off), off);
    return out;
  };
  return { size, read, close: () => fs.closeSync(fd) };
}

// A free name beside the source: "Name.vhdx", then "Name (2).vhdx" and on.
function freeName(dir, base, ext) {
  for (let n = 1; n < 10000; n++) {
    const p = path.join(dir, `${base}${n > 1 ? ` (${n})` : ''}.${ext}`);
    if (!fs.existsSync(p)) return p;
  }
  throw new Error('No free file name was found.');
}

// Writes the parts the core made, in order, to a new file. 'wx' refuses to replace anything.
async function writeParts(file, parts, onBytes) {
  const fh = await fsp.open(file, 'wx');
  let done = 0;
  try {
    for (const part of parts) {
      const bytes = part instanceof Uint8Array ? part : new Uint8Array(await part.arrayBuffer());
      let p = 0;
      while (p < bytes.length) { const { bytesWritten } = await fh.write(bytes, p, bytes.length - p); p += bytesWritten; }
      done += bytes.length;
      if (onBytes) onBytes(done);
    }
  } catch (e) {
    await fh.close().catch(() => {});
    await fsp.rm(file, { force: true });
    throw e;
  }
  await fh.close();
  return done;
}

// ---------- Readers over the virtual disk ----------
// The used blocks of a VHDX or VHD file and a reader over its virtual bytes. Differencing disks and
// VHD Sets are refused: their bytes live partly in other files.
function blockMap(file) {
  const f = opener(file);
  try {
    const head = f.read(0, 512);
    if (text(head, 0, 8) === 'vhdxfile') return vhdxMap(f, file);
    const foot = f.size >= 512 ? f.read(f.size - 512, 512) : head;
    if (text(foot, 0, 8) === 'conectix') return vhdMap(f, foot, file);
  } catch (e) { f.close(); throw e; }
  f.close();
  throw new Error('This is not a VHDX or VHD file.');
}
const G = (s) => VD.guidBytes(s);
function vhdxMap(f, file) {
  if (/\.vhds$/i.test(file)) { throw new Error('A VHD Set points at other files, so it cannot be read here.'); }
  const rt = f.read(192 * 1024, 64 * 1024);
  if (text(rt, 0, 4) !== 'regi') { throw new Error('The region table is missing, so the file looks damaged.'); }
  let batOff = 0, mdOff = 0;
  for (let i = 0; i < r32(rt, 8) && i < 2047; i++) {
    const e = 16 + i * 32;
    if (same(rt, e, G('2DC27766-F623-4200-9D64-115E9BFD4A08'))) batOff = r64(rt, e + 16);
    if (same(rt, e, G('8B7CA206-4790-4B9A-B8FE-575F050F886E'))) mdOff = r64(rt, e + 16);
  }
  if (!batOff || !mdOff) { throw new Error('The disk has no block table or metadata.'); }
  const md = f.read(mdOff, 64 * 1024);
  let blockSize = 0, vsize = 0, flags = 0, logical = SECTOR;
  for (let i = 0; i < r16(md, 10) && i < 2047; i++) {
    const e = 32 + i * 32;
    const v = f.read(mdOff + r32(md, e + 16), 8);
    if (same(md, e, G('CAA16737-FA36-4D43-B3B6-33F0AA44E76B'))) { blockSize = r32(v, 0); flags = r32(v, 4); }
    if (same(md, e, G('2FA54224-CD1B-4876-B211-5DBED83BF4B8'))) vsize = r64(v, 0);
    if (same(md, e, G('8141BF1D-A96F-4709-BA47-F233A8FAAB5F'))) logical = r32(v, 0);
  }
  if (flags & 2) { throw new Error('This is a differencing disk. Merge it into its parent first.'); }
  if (!blockSize || !vsize) { throw new Error('The disk metadata could not be read.'); }
  const chunkRatio = (2 ** 23 * logical) / blockSize;
  const payload = Math.ceil(vsize / blockSize);
  const entries = payload + Math.floor((payload - 1) / chunkRatio);
  const bat = f.read(batOff, entries * 8);
  const blocks = [];
  for (let blk = 0; blk < payload; blk++) {
    const e = (blk + Math.floor(blk / chunkRatio)) * 8;
    const lo = r32(bat, e), hi = r32(bat, e + 4);
    const state = lo & 7;
    if (state === 6 || state === 7) blocks.push({ blk, fileOff: (Math.floor(lo / 0x100000) + hi * 4096) * MB });
  }
  return finish(f, { format: 'vhdx', virtualSize: vsize, blockSize, blocks });
}
function vhdMap(f, foot, file) {
  const vsize = rb64(foot, 48);
  const type = rb32(foot, 60);
  const block = 2 * MB;
  const blocks = [];
  if (type === 4) { throw new Error('This is a differencing disk. Merge it into its parent first.'); }
  if (type === 2) {
    // A fixed disk: the bytes sit in order. Blocks that are all zeros are left out.
    for (let blk = 0; blk * block < vsize; blk++) {
      const k = Math.min(block, vsize - blk * block);
      if (f.read(blk * block, k).some((x) => x)) blocks.push({ blk, fileOff: blk * block });
    }
  } else if (type === 3) {
    const hdr = f.read(rb64(foot, 16), 1024);
    if (text(hdr, 0, 8) !== 'cxsparse') { throw new Error('The dynamic disk header is missing.'); }
    const table = rb64(hdr, 16), count = rb32(hdr, 28), bs = rb32(hdr, 32);
    if (bs !== block) { throw new Error(`Blocks of ${bs} bytes are not supported here.`); }
    const bitmap = Math.ceil(bs / SECTOR / 8 / SECTOR) * SECTOR;
    const bat = f.read(table, count * 4);
    for (let blk = 0; blk < count; blk++) { const s = rb32(bat, blk * 4); if (s !== 0xffffffff) blocks.push({ blk, fileOff: s * SECTOR + bitmap }); }
  } else { throw new Error(`${path.basename(file)} has a VHD type this app does not read.`); }
  return finish(f, { format: 'vhd', virtualSize: vsize, blockSize: block, blocks });
}
function finish(f, m) {
  const where = new Map(m.blocks.map((b) => [b.blk, b.fileOff]));
  const readV = (off, len) => {
    const out = new Uint8Array(len);
    for (let p = 0; p < len;) {
      const v = off + p; const blk = Math.floor(v / m.blockSize); const inBlk = v % m.blockSize; const k = Math.min(len - p, m.blockSize - inBlk);
      const at = where.get(blk);
      if (at !== undefined) out.set(f.read(at + inBlk, k), p);
      p += k;
    }
    return out;
  };
  return { ...m, readV, close: f.close };
}

// Each file on the FAT32 volume of a disk, with its SHA-256, read cluster run by cluster run.
function fatFiles(readV) {
  const m = readV(0, SECTOR);
  if (m[510] !== 0x55 || m[511] !== 0xaa || m[450] !== 0x0c) throw new Error('The disk holds no FAT32 partition.');
  const base = r32(m, 454) * SECTOR;
  const bs = readV(base, SECTOR);
  const spc = bs[13], rsvd = r16(bs, 14), nf = bs[16], fatSz = r32(bs, 36), rootClus = r32(bs, 44);
  const cb = spc * SECTOR;
  const fat = readV(base + rsvd * SECTOR, fatSz * SECTOR);
  const data = base + (rsvd + nf * fatSz) * SECTOR;
  const chainOf = (c) => { const out = []; while (c >= 2 && c < 0x0ffffff8 && out.length < 1e8) { out.push(c); c = r32(fat, c * 4) & 0x0fffffff; } return out; };
  const runs = (chain) => { const out = []; for (const c of chain) { const last = out[out.length - 1]; if (last && last.c + last.n === c && last.n < 4096) last.n++; else out.push({ c, n: 1 }); } return out; };
  const files = [];
  (function walk(c, prefix, depth) {
    if (depth > 64) return;
    const chain = chainOf(c);
    const buf = new Uint8Array(chain.length * cb);
    chain.forEach((x, i) => buf.set(readV(data + (x - 2) * cb, cb), i * cb));
    let lfn = [];
    for (let p = 0; p < buf.length; p += 32) {
      if (buf[p] === 0) break;
      if (buf[p] === 0xe5) { lfn = []; continue; }
      const attr = buf[p + 11];
      if (attr === 0x0f) { lfn.unshift([1, 3, 5, 7, 9, 14, 16, 18, 20, 22, 24, 28, 30].map((o) => r16(buf, p + o))); continue; }
      if (attr & 0x08) { lfn = []; continue; }
      const short = text(buf, p, 11);
      const units = lfn.flat(); const end = units.indexOf(0);
      const name = lfn.length ? String.fromCharCode(...(end < 0 ? units : units.slice(0, end))) : short.trim();
      lfn = [];
      if (short.startsWith('.')) continue;
      const first = (r16(buf, p + 20) << 16) | r16(buf, p + 26);
      if (attr & 0x10) { walk(first, `${prefix}${name}/`, depth + 1); continue; }
      const size = r32(buf, p + 28);
      const h = crypto.createHash('sha256');
      let left = size;
      for (const run of runs(chainOf(first))) {
        if (left <= 0) break;
        const k = Math.min(left, run.n * cb);
        h.update(readV(data + (run.c - 2) * cb, k));
        left -= k;
      }
      files.push({ path: prefix + name, size, sha: h.digest('hex') });
    }
  })(rootClus, '', 0);
  return files;
}

// ---------- Inspect ----------
async function inspectFile(file) {
  let f;
  try { f = opener(file); } catch (e) { return { path: file, name: path.basename(file), missing: true, note: e.code === 'ENOENT' ? 'The file is not there any more.' : e.message }; }
  try {
    const info = await VD.inspect(f.read, f.size, path.basename(file));
    let used = f.size;
    if (info.format === 'vhdx' || info.format === 'vhd') {
      try { const m = blockMap(file); used = m.blocks.length * m.blockSize; m.close(); } catch { /* a differencing disk keeps the file size */ }
    }
    return { ...info, path: file, used: Math.min(used, info.virtualSize || used) };
  } finally { f.close(); }
}

// ---------- Create, pack and convert ----------
async function create({ folder, name, format = 'vhdx', gb }) {
  const fmt = format === 'vhd' ? 'vhd' : 'vhdx';
  const size = Math.round(Number(gb) * 1024) * MB;
  const err = VD.resizeCheck({ format: fmt, usedGb: 0, newGb: Number(gb) });
  if (err) throw new Error(err);
  if (size < 3 * MB) throw new Error('Pick at least 3 MB.');
  const base = String(name || 'New disk').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'New disk';
  const file = freeName(String(folder), base, fmt);
  const made = fmt === 'vhd' ? VD.vhd(size) : VD.vhdx(size);
  await writeParts(file, made.parts);
  return file;
}

// The files under each dropped path, with paths inside the pack. One folder packs as its own contents.
function collect(paths) {
  const list = paths.map((p) => path.resolve(String(p)));
  const one = list.length === 1 && fs.statSync(list[0]).isDirectory();
  const files = [];
  const walk = (abs, rel) => {
    const st = fs.statSync(abs);
    if (st.isDirectory()) {
      for (const e of fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        if (e.isSymbolicLink()) continue;
        walk(path.join(abs, e.name), rel ? `${rel}/${e.name}` : e.name);
      }
    } else if (st.isFile()) {
      if (st.size > FILE_LIMIT) throw new Error(`${rel} is ${VD.gbText(st.size)}. FAT32 holds files up to 4 GB.`);
      files.push({ abs, path: rel, size: st.size, when: st.mtime });
    }
  };
  if (one) walk(list[0], '');
  else for (const p of list) walk(p, path.basename(p));
  const first = list[0];
  const base = one ? path.basename(first) : list.length === 1 ? path.basename(first).replace(/\.[^.]+$/, '') : 'Quick pack';
  const dir = path.dirname(first);
  return { files, base, dir, total: files.reduce((s, f) => s + f.size, 0) };
}

function summary(paths) {
  const c = collect(paths);
  const plan = VD.packEstimate(c.total);
  return { files: c.files.length, total: c.total, base: c.base, dir: c.dir, target: path.basename(freeName(c.dir, c.base, 'vhdx')), planned: plan, tooBig: c.total > PACK_LIMIT };
}

async function quickPack(paths, onStep = () => {}) {
  onStep({ step: 'size' });
  const c = collect(paths);
  if (!c.files.length) throw new Error('There are no files to pack.');
  if (c.total > PACK_LIMIT) throw new Error(`The files come to ${VD.gbText(c.total)}. Quick pack in the app makes disks up to 256 GB.`);
  const files = await Promise.all(c.files.map(async (f) => ({ path: f.path, size: f.size, data: f.size ? await fs.openAsBlob(f.abs) : new Uint8Array(0) })));
  const label = c.base.replace(/[^A-Za-z0-9 _-]/g, '').slice(0, 11).trim() || 'PACK';
  const lay = VD.packLayout(files, { label, when: new Date(), serial: crypto.randomBytes(4).readUInt32LE(0) });
  const file = freeName(c.dir, c.base, 'vhdx');
  onStep({ step: 'create', file: path.basename(file), planned: lay.planned, disk: lay.disk });
  const made = VD.vhdx(lay.disk, lay.extents);
  onStep({ step: 'copy', done: 0, total: made.size });
  let last = 0;
  await writeParts(file, made.parts, (done) => { if (done - last > 32 * MB || done === made.size) { last = done; onStep({ step: 'copy', done, total: made.size }); } });
  onStep({ step: 'verify', done: 0, total: c.files.length });
  const want = new Map();
  for (const f of c.files) {
    const h = crypto.createHash('sha256');
    await new Promise((res, rej) => fs.createReadStream(f.abs).on('data', (d) => h.update(d)).on('error', rej).on('end', res));
    want.set(f.path, h.digest('hex'));
  }
  const m = blockMap(file);
  let found;
  try { found = fatFiles(m.readV); } finally { m.close(); }
  const bad = [];
  let matched = 0;
  for (const g of found) { if (want.get(g.path) === g.sha) matched++; else bad.push(g.path); }
  for (const p of want.keys()) if (!found.some((g) => g.path === p)) bad.push(p);
  onStep({ step: 'leave' });
  return { file, name: path.basename(file), planned: lay.planned, disk: lay.disk, grew: lay.grew, files: c.files.length, matched, bad, total: c.total, size: made.size };
}

async function convert(file, to) {
  const fmt = to === 'vhd' ? 'vhd' : 'vhdx';
  const m = blockMap(file);
  try {
    if (m.format === fmt) throw new Error(`This disk is already a ${fmt.toUpperCase()} file.`);
    if (fmt === 'vhd' && m.virtualSize > VD.FORMATS.vhd.max) throw new Error('A VHD file holds at most 2040 GB.');
    const blob = await fs.openAsBlob(file);
    const extents = m.blocks.map((b) => {
      const k = Math.min(m.blockSize, m.virtualSize - b.blk * m.blockSize);
      return { at: b.blk * m.blockSize, data: blob.slice(b.fileOff, b.fileOff + k) };
    });
    const made = fmt === 'vhd' ? VD.vhd(m.virtualSize, extents) : VD.vhdx(m.virtualSize, extents);
    const out = freeName(path.dirname(file), path.basename(file).replace(/\.[^.]+$/, ''), fmt);
    await writeParts(out, made.parts);
    // Read the new disk back and compare every used block with the source.
    const n = blockMap(out);
    try {
      for (const b of m.blocks) {
        const at = b.blk * m.blockSize; const k = Math.min(m.blockSize, m.virtualSize - at);
        if (!Buffer.from(m.readV(at, k)).equals(Buffer.from(n.readV(at, k)))) throw new Error(`The new file differs at ${VD.mbText(at)}; it was kept for a look.`);
      }
    } finally { n.close(); }
    return { file: out, name: path.basename(out), blocks: m.blocks.length };
  } finally { m.close(); }
}

// ---------- diskpart on Windows ----------
function runDiskpart(lines, { platform = process.platform, exec = execFile } = {}) {
  if (platform !== 'win32') return Promise.resolve({ ok: false, windowsOnly: true, error: 'This needs Microsoft Windows. On this computer the page shows the diskpart lines instead.' });
  if (lines.some((l) => /["\r\n]/.test(l.replace(/file="[^"]*"/, '')))) return Promise.resolve({ ok: false, error: 'That path cannot be passed to diskpart.' });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-diskpart-'));
  const script = path.join(dir, 'script.txt');
  const out = path.join(dir, 'out.txt');
  fs.writeFileSync(script, `${lines.join('\r\n')}\r\nexit\r\n`);
  const ps = `$p = Start-Process -FilePath $env:ComSpec -ArgumentList '/c','diskpart /s "${script}" > "${out}" 2>&1' -Verb RunAs -Wait -WindowStyle Hidden -PassThru; exit $p.ExitCode`;
  return new Promise((resolve) => {
    exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true }, (err) => {
      let said = '';
      try { said = fs.readFileSync(out, 'utf8'); } catch { /* no output: the prompt was refused */ }
      fs.rmSync(dir, { recursive: true, force: true });
      if (!said) return resolve({ ok: false, error: 'Windows did not get administrator rights, so nothing changed.' });
      const failed = /DiskPart has encountered an error|Virtual Disk Service error|The system cannot find/i.test(said) || (err && !/successfully/i.test(said));
      const lastLine = said.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).pop() || '';
      resolve(failed ? { ok: false, error: lastLine || 'diskpart reported an error.', output: said } : { ok: true, output: said });
    });
  });
}

// ---------- The list the person keeps ----------
function makeStore(file) {
  const read = () => { try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); return { disks: Array.isArray(j.disks) ? j.disks : [], express: j.express !== false }; } catch { return { disks: [], express: true }; } };
  let st = read();
  const save = () => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(st, null, 1)); };
  return {
    get: () => st,
    add(p) { if (!st.disks.some((d) => d.path === p)) { st.disks.push({ path: p, attached: false, readonly: false, last: null }); save(); } },
    remove(p) { st.disks = st.disks.filter((d) => d.path !== p); save(); },
    set(p, over) { const d = st.disks.find((x) => x.path === p); if (d) { Object.assign(d, over); save(); } return d; },
    express(on) { st.express = !!on; save(); },
    reload() { st = read(); },
  };
}

function registerVdiskIpc({ ipcMain, dialog, shell, app, getWin }) {
  const store = makeStore(path.join(app.getPath('userData'), 'vdisks.json'));
  const send = (ch, v) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send(ch, v); };
  const known = (p) => store.get().disks.find((d) => d.path === String(p));
  const list = async () => ({
    platform: process.platform, express: store.get().express,
    disks: await Promise.all(store.get().disks.map(async (d) => ({ ...(await inspectFile(d.path)), attached: d.attached, readonly: d.readonly, last: d.last }))),
  });
  const stamp = (p, txt) => store.set(p, { last: { text: txt, at: Date.now() } });
  ipcMain.handle('vdisk:list', list);
  ipcMain.handle('vdisk:add', async (_e, paths) => {
    let files = Array.isArray(paths) ? paths.map(String) : null;
    if (!files) {
      const r = await dialog.showOpenDialog(getWin(), { title: 'Add disk files', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Disk files', extensions: ['vhdx', 'vhd', 'vhds', 'iso'] }, { name: 'All files', extensions: ['*'] }] });
      if (r.canceled) return null;
      files = r.filePaths;
    }
    const added = [];
    for (const f of files) { const info = await inspectFile(f); if (info.format) { store.add(f); added.push(f); } }
    return { added, skipped: files.length - added.length };
  });
  ipcMain.handle('vdisk:forget', (_e, p) => { store.remove(String(p)); return true; });
  ipcMain.handle('vdisk:show', (_e, p) => { if (known(p)) shell.showItemInFolder(String(p)); return !!known(p); });
  ipcMain.handle('vdisk:create', async (_e, opts) => {
    let folder = opts && opts.folder;
    if (!folder) {
      const r = await dialog.showOpenDialog(getWin(), { title: 'Choose a folder for the new disk', properties: ['openDirectory', 'createDirectory'] });
      if (r.canceled || !r.filePaths[0]) return null;
      folder = r.filePaths[0];
    }
    try { const file = await create({ ...opts, folder }); store.add(file); stamp(file, 'Created'); return { ok: true, file }; } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('vdisk:pick-pack', async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Pick files or a folder to pack', properties: ['openFile', 'openDirectory', 'multiSelections'] });
    return r.canceled ? null : r.filePaths;
  });
  ipcMain.handle('vdisk:summary', (_e, paths) => { try { return { ok: true, ...summary(paths.map(String)) }; } catch (e) { return { ok: false, error: e.message }; } });
  ipcMain.handle('vdisk:pack', async (_e, paths) => {
    try {
      const r = await quickPack(paths.map(String), (s) => send('vdisk:step', s));
      store.add(r.file); stamp(r.file, r.bad.length ? `Packed, ${r.bad.length} files differ` : 'Packed and checked');
      return { ok: true, ...r };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('vdisk:express', (_e, on) => { store.express(on); return true; });
  ipcMain.handle('vdisk:convert', async (_e, p, to) => {
    if (!known(p)) return { ok: false, error: 'Add the disk to the list first.' };
    try { const r = await convert(String(p), to); store.add(r.file); stamp(r.file, `Converted from ${path.basename(String(p))}`); stamp(String(p), `Converted to ${r.name}`); return { ok: true, ...r }; } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('vdisk:act', async (_e, p, action, opts = {}) => {
    const d = known(p);
    if (!d) return { ok: false, error: 'Add the disk to the list first.' };
    if (!['attach', 'detach', 'compact', 'resize', 'merge'].includes(action)) return { ok: false, error: 'Unknown action.' };
    const info = await inspectFile(d.path);
    if (action === 'resize') {
      const gb = Number(opts.gb);
      const now = info.virtualSize / (1024 * MB);
      const err = VD.resizeCheck({ format: info.format, usedGb: 0, newGb: gb }) || (gb <= now ? `diskpart only makes a disk bigger, and this one is already ${VD.gbText(info.virtualSize)}.` : '');
      if (err) return { ok: false, error: err };
      if (d.attached) return { ok: false, error: 'Detach the disk before resizing it.' };
    }
    const lines = VD.diskpart(action, { file: d.path, gb: Number(opts.gb), readonly: !!opts.readonly });
    const r = await runDiskpart(lines);
    if (!r.ok) return r;
    if (action === 'attach') store.set(d.path, { attached: true, readonly: !!opts.readonly });
    if (action === 'detach') store.set(d.path, { attached: false, readonly: false });
    if (action === 'merge') {
      store.remove(d.path);
      if (info.parent) stamp(info.parent, `Merged ${path.basename(d.path)}`);
      await shell.trashItem(d.path).catch(() => {});
      return { ok: true, merged: true };
    }
    stamp(d.path, { attach: opts.readonly ? 'Attached read-only' : 'Attached', detach: 'Detached', compact: 'Compacted', resize: `Resized to ${opts.gb} GB` }[action]);
    return { ok: true };
  });
  // For Quick pack on a hosted machine: a disk that came back joins the list.
  return { addDisk(file, text) { store.add(file); stamp(file, text); } };
}

module.exports = { VD, opener, freeName, writeParts, blockMap, fatFiles, inspectFile, create, collect, summary, quickPack, convert, runDiskpart, makeStore, registerVdiskIpc, PACK_LIMIT, FILE_LIMIT };
