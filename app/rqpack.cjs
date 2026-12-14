'use strict';
// Quick pack on a hosted machine. Files are bundled and encrypted on this PC
// with a password made for one job, cut into parts of at most 1.5 GB with a
// SHA-256 recorded for each, and sent to a new temporary public repository on
// the person's own GitHub account. The password is only that repository's
// Actions secret. A hosted Windows runner checks the parts, decrypts, packs a
// VHDX with the same code as Quick pack on this PC, checks every file, then
// encrypts and splits the disk again. This PC downloads the parts, checks
// each one against its record, rejoins and decrypts them, checks every file in
// the disk against the originals, and deletes the repository.
//
// The stream format is the website's (site/src/rqpack-core.js): "BSQP",
// version 1, a 16-byte salt, an 8-byte nonce prefix and the chunk size, then
// AES-256-GCM chunks whose number and last-chunk mark are bound in, so a part
// that is changed, dropped, swapped or cut short fails instead of decrypting.
// The same file runs on the runner, so it needs nothing but Node.
// SPDX-License-Identifier: AGPL-3.0-only
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const MAGIC = Buffer.from('BSQP', 'latin1');
const VERSION = 1;
const HEAD = 4 + 1 + 16 + 8 + 4;
const ITER = 210000;
const CHUNK = 1024 * 1024;
const PART_MAX = 1.5 * 1024 * 1024 * 1024;
const TAG = 16;

const STAGES = [
  ['Encrypt', 'Each file is encrypted on this PC with the job password before anything leaves it.'],
  ['Split', 'The encrypted stream is cut into parts of at most 1.5 GB.'],
  ['Upload', 'Parts go to a new temporary public repository. The password is only its Actions secret.'],
  ['Pack on runner', 'A hosted Windows runner decrypts, packs a VHDX and checks every file hash.'],
  ['Encrypt again', 'The runner encrypts the VHDX and splits it into parts of at most 1.5 GB.'],
  ['Download', 'This PC downloads the parts and checks each one against its recorded hash.'],
  ['Rejoin and check', 'Parts are rejoined, decrypted and placed beside the source like a local Quick pack.'],
  ['Delete repository', 'The temporary repository is deleted and read back to confirm it is gone.'],
];

const makePassword = () => crypto.randomBytes(32).toString('base64url');
const keyFrom = (password, salt) => crypto.pbkdf2Sync(Buffer.from(String(password), 'utf8'), salt, ITER, 32, 'sha256');
const ivOf = (prefix, n) => { const iv = Buffer.alloc(12); prefix.copy(iv, 0); iv.writeUInt32BE(n, 8); return iv; };
const adOf = (n, last) => { const a = Buffer.alloc(5); a.writeUInt32BE(n, 0); a[4] = last ? 1 : 0; return a; };

// ---------- Byte sources ----------
// A source has a size and gives its bytes in order as Buffers of any length.
async function* readFileChunks(file, from = 0) {
  const fh = await fsp.open(file, 'r');
  try {
    const buf = Buffer.alloc(4 * 1024 * 1024);
    let at = from;
    for (;;) {
      const { bytesRead } = await fh.read(buf, 0, buf.length, at);
      if (!bytesRead) break;
      at += bytesRead;
      yield Buffer.from(buf.subarray(0, bytesRead));
    }
  } finally { await fh.close(); }
}
// Several files one after another (the parts of a stream).
function filesSource(files) {
  const size = files.reduce((s, f) => s + fs.statSync(f).size, 0);
  return { size, async* chunks() { for (const f of files) yield* readFileChunks(f); } };
}
// Files become one stream: a count, then for each file its path length, path, size and bytes.
function bundleSource(files) {
  const names = files.map((f) => Buffer.from(f.path, 'utf8'));
  for (const n of names) if (n.length > 0xffff) throw new Error('A path in the pack is too long.');
  const size = 4 + files.reduce((s, f, i) => s + 2 + names[i].length + 8 + f.size, 0);
  return {
    size,
    async* chunks() {
      const c = Buffer.alloc(4); c.writeUInt32BE(files.length); yield c;
      for (let i = 0; i < files.length; i++) {
        const h = Buffer.alloc(2 + names[i].length + 8);
        h.writeUInt16BE(names[i].length, 0); names[i].copy(h, 2); h.writeBigUInt64BE(BigInt(files[i].size), 2 + names[i].length);
        yield h;
        let got = 0;
        if (files[i].size) for await (const b of readFileChunks(files[i].abs)) { got += b.length; yield b; }
        if (got !== files[i].size) throw new Error('A file changed size while it was packed. Nothing was sent.');
      }
    },
  };
}
// Reads exact lengths from a source.
function reader(source) {
  const it = source.chunks()[Symbol.asyncIterator]();
  let held = Buffer.alloc(0); let ended = false;
  const read = async function read(n) {
    while (held.length < n && !ended) {
      const r = await it.next();
      if (r.done) ended = true; else held = held.length ? Buffer.concat([held, r.value]) : r.value;
    }
    const out = held.subarray(0, Math.min(n, held.length));
    held = held.subarray(out.length);
    return out;
  };
  // Closes the files under the source, even when the stream was not read to its end.
  read.close = async () => { if (!ended) { ended = true; await it.return?.(); } };
  return read;
}

// ---------- Sinks ----------
// Parts of at most partMax bytes, each hashed as it is written.
function partWriter(dir, prefix = 'part', partMax = PART_MAX) {
  const parts = [];
  let fd = null; let cur = null;
  const open = () => {
    const name = `${prefix}-${String(parts.length + 1).padStart(2, '0')}.bin`;
    fd = fs.openSync(path.join(dir, name), 'wx');
    cur = { name, size: 0, h: crypto.createHash('sha256') };
    parts.push(cur);
  };
  return {
    write(buf) {
      let at = 0;
      while (at < buf.length) {
        if (!fd || cur.size >= partMax) { if (fd) fs.closeSync(fd); open(); }
        const k = Math.min(buf.length - at, partMax - cur.size);
        const slice = buf.subarray(at, at + k);
        fs.writeSync(fd, slice);
        cur.h.update(slice); cur.size += k; at += k;
      }
    },
    end() {
      if (!fd) open();
      fs.closeSync(fd);
      return parts.map((p) => ({ name: p.name, size: p.size, sha256: p.h.digest('hex') }));
    },
  };
}
function fileWriter(file) {
  const fd = fs.openSync(file, 'wx');
  const h = crypto.createHash('sha256'); let size = 0;
  return {
    write(buf) { fs.writeSync(fd, buf); h.update(buf); size += buf.length; },
    end() { fs.closeSync(fd); return { size, sha256: h.digest('hex') }; },
  };
}
// A path from a bundle may only name a file inside the target folder.
function safeRel(p) {
  const s = String(p);
  if (!s || s.length > 4096 || /[\\:*?"<>|\0]/.test(s) || s.startsWith('/')) return null;
  const bits = s.split('/');
  if (bits.some((b) => !b || b === '.' || b === '..' || /[. ]$/.test(b))) return null;
  return bits;
}
// Writes the files of a bundle stream into a folder, refusing any path that climbs out.
function unbundleWriter(dir) {
  let held = Buffer.alloc(0);
  let count = -1; let file = null; let left = 0;
  const files = []; const seen = new Set();
  const take = (n) => { if (held.length < n) return null; const b = held.subarray(0, n); held = held.subarray(n); return b; };
  function step() {
    for (;;) {
      if (count < 0) { const b = take(4); if (!b) return; count = b.readUInt32BE(0); continue; }
      if (file) {
        if (left === 0 || held.length) {
          const k = Math.min(left, held.length);
          if (k) { fs.writeSync(file.fd, held.subarray(0, k)); file.h.update(held.subarray(0, k)); held = held.subarray(k); left -= k; }
          if (left === 0) { fs.closeSync(file.fd); files.push({ path: file.path, size: file.size, sha256: file.h.digest('hex') }); file = null; continue; }
        }
        return;
      }
      if (files.length >= count) { if (held.length) throw new Error('The stream has bytes after its last file.'); return; }
      if (held.length < 2) return;
      const len = held.readUInt16BE(0);
      if (held.length < 2 + len + 8) return;
      const name = held.subarray(2, 2 + len).toString('utf8');
      const size = Number(held.readBigUInt64BE(2 + len));
      held = held.subarray(2 + len + 8);
      const bits = safeRel(name);
      if (!bits) throw new Error('A path in the stream would land outside the folder. Nothing more was written.');
      const key = bits.join('/').toLowerCase();
      if (seen.has(key)) throw new Error('The stream names the same file twice.');
      seen.add(key);
      const abs = path.join(dir, ...bits);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      file = { path: bits.join('/'), size, fd: fs.openSync(abs, 'wx'), h: crypto.createHash('sha256') };
      left = size;
    }
  }
  return {
    write(buf) { held = held.length ? Buffer.concat([held, buf]) : buf; step(); },
    end() {
      if (file || count < 0 || files.length !== count || held.length) throw new Error('The stream ended before its last file.');
      return files;
    },
  };
}

// ---------- Encrypt and decrypt ----------
async function encrypt(source, password, sink, { chunk = CHUNK, onStep } = {}) {
  const salt = crypto.randomBytes(16);
  const prefix = crypto.randomBytes(8);
  const key = keyFrom(password, salt);
  const count = Math.max(1, Math.ceil(source.size / chunk));
  const head = Buffer.alloc(HEAD);
  MAGIC.copy(head, 0); head[4] = VERSION; salt.copy(head, 5); prefix.copy(head, 21); head.writeUInt32BE(chunk, 29);
  sink.write(head);
  const read = reader(source);
  let total = 0;
  try {
    for (let n = 0; n < count; n++) {
      const plain = await read(chunk);
      total += plain.length;
      const c = crypto.createCipheriv('aes-256-gcm', key, ivOf(prefix, n));
      c.setAAD(adOf(n, n === count - 1));
      sink.write(Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]));
      if (onStep && (n % 64 === 63 || n === count - 1)) onStep((n + 1) / count);
    }
    if (total !== source.size || (await read(1)).length) throw new Error('The files changed while they were encrypted. Nothing was sent.');
  } finally { await read.close(); }
  return sink.end();
}
async function decrypt(source, password, sink, { onStep } = {}) {
  const read = reader(source);
  try {
    const head = await read(HEAD);
    if (head.length < HEAD || !head.subarray(0, 4).equals(MAGIC)) throw new Error('This is not a packed stream from Quick pack.');
    if (head[4] !== VERSION) throw new Error('This stream was made by a newer version.');
    const salt = head.subarray(5, 21); const prefix = Buffer.from(head.subarray(21, 29)); const chunk = head.readUInt32BE(29);
    const body = source.size - HEAD;
    const count = chunk ? Math.ceil(body / (chunk + TAG)) : 0;
    if (!chunk || chunk > 64 * 1024 * 1024 || count < 1 || body - (count - 1) * (chunk + TAG) < TAG) throw new Error('The stream was cut short: its last chunk is incomplete.');
    const key = keyFrom(password, salt);
    for (let n = 0; n < count; n++) {
      const blk = await read(n === count - 1 ? body - (count - 1) * (chunk + TAG) : chunk + TAG);
      let plain;
      try {
        const d = crypto.createDecipheriv('aes-256-gcm', key, ivOf(prefix, n));
        d.setAAD(adOf(n, n === count - 1));
        d.setAuthTag(blk.subarray(blk.length - TAG));
        plain = Buffer.concat([d.update(blk.subarray(0, blk.length - TAG)), d.final()]);
      } catch { throw new Error(`Chunk ${n + 1} of ${count} failed its check: the stream was changed, cut short or reordered, or the password is wrong.`); }
      sink.write(plain);
      if (onStep && (n % 64 === 63 || n === count - 1)) onStep((n + 1) / count);
    }
  } finally { await read.close(); }
  return sink.end();
}

// ---------- Part records ----------
const okPartName = (n, prefix) => new RegExp(`^${prefix}-[0-9]{2,3}\\.bin$`).test(String(n));
function readRecord(file, prefix) {
  let rec;
  try { rec = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw new Error('The part record is missing or cannot be read.'); }
  if (!rec || rec.format !== 'bsqp-parts/1' || !Array.isArray(rec.parts) || !rec.parts.length || rec.parts.length > 400) throw new Error('The part record is not one this app wrote.');
  for (const p of rec.parts) {
    if (!okPartName(p.name, prefix) || !Number.isSafeInteger(p.size) || p.size < 0 || p.size > PART_MAX || !/^[0-9a-f]{64}$/.test(p.sha256)) throw new Error('The part record is not one this app wrote.');
  }
  return rec;
}
const writeRecord = (file, parts, extra = {}) => fs.writeFileSync(file, JSON.stringify({ format: 'bsqp-parts/1', ...extra, parts }, null, 1));
async function sha256File(file) {
  const h = crypto.createHash('sha256');
  for await (const b of readFileChunks(file)) h.update(b);
  return h.digest('hex');
}
// Checks every part in a folder against the record. Gives the parts that fail, in order.
async function checkParts(dir, record, prefix) {
  const bad = [];
  const here = fs.readdirSync(dir).filter((n) => okPartName(n, prefix)).sort();
  if (here.length !== record.parts.length) bad.push({ name: 'parts', why: `${here.length} parts came back, ${record.parts.length} were recorded` });
  for (const p of record.parts) {
    const f = path.join(dir, p.name);
    if (!fs.existsSync(f)) { bad.push({ name: p.name, why: 'is missing' }); continue; }
    if (fs.statSync(f).size !== p.size) { bad.push({ name: p.name, why: 'is not the recorded size' }); continue; }
    if ((await sha256File(f)) !== p.sha256) bad.push({ name: p.name, why: 'does not match its recorded hash' });
  }
  return bad;
}
const partFiles = (dir, record) => record.parts.map((p) => path.join(dir, p.name));

// The public log: times, part numbers, counts and sizes. Never a file name or a path.
const leaksNames = (lines, files) => files.some((f) => {
  const bits = String(f.path).split('/').filter((x) => x.length > 2);
  return lines.some((l) => bits.some((b) => l.includes(b)));
});
const gbText = (n) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(1)} GB` : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
// What the app checks before starting: room on the runner, the job time limit and the part size.
function preflight({ bytes, partMax = PART_MAX, freeGb = 14 }) {
  const gb = (n) => Math.round((n / 1073741824) * 10) / 10;
  const need = Math.max(0.1, gb(bytes * 2.2));
  const parts = Math.max(1, Math.ceil(bytes / partMax));
  return [
    { label: 'Runner disk space', val: `${freeGb} GB free, ${need} needed`, ok: need <= freeGb },
    { label: 'Job time limit', val: '6 h on a hosted runner', ok: true },
    { label: 'Largest part', val: `${((x) => (x < 0.1 ? 'under 0.1' : String(x)))(Math.min(parts === 1 ? gb(bytes) : gb(partMax), 1.5))} of 1.5 GB, ${parts} part${parts === 1 ? '' : 's'}`, ok: true },
  ];
}

module.exports = {
  MAGIC, VERSION, HEAD, ITER, CHUNK, PART_MAX, STAGES,
  makePassword, keyFrom, filesSource, bundleSource, partWriter, fileWriter, unbundleWriter, safeRel,
  encrypt, decrypt, readRecord, writeRecord, checkParts, partFiles, sha256File, leaksNames, gbText, preflight, okPartName,
};
