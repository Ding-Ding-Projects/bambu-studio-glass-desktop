'use strict';
// Small, strict zip reader: stored and deflated entries, CRC-checked, no paths outside the target.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

function safeEntryPath(root, name) {
  const clean = name.replace(/\\/g, '/');
  if (clean.startsWith('/') || /^[a-zA-Z]:/.test(clean) || clean.split('/').includes('..')) throw new Error(`Unsafe path in archive: ${name}`);
  const full = path.resolve(root, clean);
  if (full !== root && !full.startsWith(root + path.sep)) throw new Error(`Unsafe path in archive: ${name}`);
  return full;
}

function extractZip(zipPath, targetDir, { maxBytes = 512 * 1024 * 1024, validateEntry } = {}) {
  const buf = fs.readFileSync(zipPath);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Not a zip archive');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || p === 0xffffffff) throw new Error('Zip64 archives are not supported');
  const root = path.resolve(targetDir);
  fs.mkdirSync(root, { recursive: true });
  const files = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Damaged zip directory');
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString('utf8');
    p += 46 + nlen + elen + clen;
    if (validateEntry) validateEntry(name);
    const out = safeEntryPath(root, name);
    if (name.endsWith('/')) { fs.mkdirSync(out, { recursive: true }); continue; }
    if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error('Damaged zip entry');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    total += usize;
    if (total > maxBytes) throw new Error('Archive is larger than expected');
    let data;
    if (method === 0) data = raw; else if (method === 8) data = zlib.inflateRawSync(raw); else throw new Error(`Unsupported zip method ${method}`);
    if (data.length !== usize || crc32(data) !== crc) throw new Error(`Archive entry failed its check: ${name}`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, data);
    files.push(path.relative(root, out));
  }
  return files;
}

// Opens an archive for reading single entries without unpacking it or loading the whole file.
// list() gives every entry's name and sizes; read(name, { maxBytes }) gives one entry's bytes, checked.
function openZip(zipPath, { maxEntries = 20000 } = {}) {
  const fd = fs.openSync(zipPath, 'r');
  const at = (pos, len) => {
    const b = Buffer.alloc(len);
    const got = fs.readSync(fd, b, 0, len, pos);
    if (got !== len) throw new Error('Damaged zip archive');
    return b;
  };
  let entries;
  try {
    const size = fs.fstatSync(fd).size;
    if (size < 22) throw new Error('Not a zip archive');
    const tailLen = Math.min(size, 65557);
    const tail = at(size - tailLen, tailLen);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('Not a zip archive');
    const count = tail.readUInt16LE(eocd + 10);
    const dirSize = tail.readUInt32LE(eocd + 12);
    const dirAt = tail.readUInt32LE(eocd + 16);
    if (count === 0xffff || dirAt === 0xffffffff || dirSize === 0xffffffff) throw new Error('Zip64 archives are not supported');
    if (count > maxEntries) throw new Error('The archive holds more entries than expected');
    if (dirAt + dirSize > size) throw new Error('Damaged zip directory');
    const dir = at(dirAt, dirSize);
    entries = new Map();
    let p = 0;
    for (let i = 0; i < count; i++) {
      if (p + 46 > dir.length || dir.readUInt32LE(p) !== 0x02014b50) throw new Error('Damaged zip directory');
      const nlen = dir.readUInt16LE(p + 28), elen = dir.readUInt16LE(p + 30), clen = dir.readUInt16LE(p + 32);
      const name = dir.subarray(p + 46, p + 46 + nlen).toString('utf8').replace(/\\/g, '/');
      const e = { name, method: dir.readUInt16LE(p + 10), crc: dir.readUInt32LE(p + 16), csize: dir.readUInt32LE(p + 20), size: dir.readUInt32LE(p + 24), local: dir.readUInt32LE(p + 42) };
      p += 46 + nlen + elen + clen;
      if (name.endsWith('/') || name.startsWith('/') || /^[a-zA-Z]:/.test(name) || name.split('/').includes('..')) continue;
      if (!entries.has(name)) entries.set(name, e);
    }
  } catch (e) { fs.closeSync(fd); throw e; }
  let open = true;
  return {
    list: () => [...entries.values()].map((e) => ({ name: e.name, size: e.size })),
    has: (name) => entries.has(name),
    read(name, { maxBytes = 16 * 1024 * 1024 } = {}) {
      if (!open) throw new Error('The archive is closed');
      const e = entries.get(name);
      if (!e) throw new Error(`Not in the archive: ${name}`);
      if (e.size > maxBytes) throw new Error(`Archive entry is larger than expected: ${name}`);
      const head = at(e.local, 30);
      if (head.readUInt32LE(0) !== 0x04034b50) throw new Error('Damaged zip entry');
      const raw = at(e.local + 30 + head.readUInt16LE(26) + head.readUInt16LE(28), e.csize);
      let data;
      if (e.method === 0) data = raw;
      else if (e.method === 8) data = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, e.size) });
      else throw new Error(`Unsupported zip method ${e.method}`);
      if (data.length !== e.size || crc32(data) !== e.crc) throw new Error(`Archive entry failed its check: ${name}`);
      return data;
    },
    // The start of an entry, for a file whose first lines are all that is wanted. It is not CRC-checked,
    // because the check needs the whole entry.
    readHead(name, { compressedBytes = 64 * 1024 } = {}) {
      if (!open) throw new Error('The archive is closed');
      const e = entries.get(name);
      if (!e) throw new Error(`Not in the archive: ${name}`);
      const head = at(e.local, 30);
      if (head.readUInt32LE(0) !== 0x04034b50) throw new Error('Damaged zip entry');
      const raw = at(e.local + 30 + head.readUInt16LE(26) + head.readUInt16LE(28), Math.min(e.csize, compressedBytes));
      if (e.method === 0) return raw;
      if (e.method !== 8) throw new Error(`Unsupported zip method ${e.method}`);
      return zlib.inflateRawSync(raw, { finishFlush: zlib.constants.Z_SYNC_FLUSH, maxOutputLength: 128 * 1024 * 1024 });
    },
    close() { if (open) { open = false; fs.closeSync(fd); } },
  };
}

module.exports = { extractZip, openZip, crc32, safeEntryPath };
