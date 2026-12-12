'use strict';
// A small zip writer: deflated entries, or stored ones with { store: true }. Used to wrap a sliced
// plate into a .gcode.3mf for the door monitor's print queue, and by the tests to build projects.
// SPDX-License-Identifier: AGPL-3.0-only
const zlib = require('node:zlib');
const { crc32 } = require('./cloud/unzip.cjs');

function zip(entries) {
  const parts = [];
  const dir = [];
  let at = 0;
  for (const [name, data, opts = {}] of entries) {
    const raw = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
    const body = opts.store ? raw : zlib.deflateRawSync(raw);
    const n = Buffer.from(name, 'utf8');
    const crc = opts.badCrc ? 1 : crc32(raw);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(opts.store ? 0 : 8, 8);
    head.writeUInt32LE(crc, 14); head.writeUInt32LE(body.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(opts.store ? 0 : 8, 10);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(head, n, body); dir.push(c, n);
    at += 30 + n.length + body.length;
  }
  const d = Buffer.concat(dir);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(d.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, d, end]);
}

module.exports = { zip };
