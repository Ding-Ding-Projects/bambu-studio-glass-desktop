// Tests for the file converter of the Tools page: telling what a file is from its bytes, the list of
// what can be converted, tables, hex, STL models and reading ZIP archives.
// Run with: node --test site/tests/*.test.mjs
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { deflateRawSync } from 'node:zlib';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const C = require('../src/convert-core.js');
const T = require('../src/tools.js');
const E = require('../src/exports-core.js');
const enc = new TextEncoder();
const kindOf = (bytes) => C.detect(bytes, bytes.length, T.sniff).kind;

test('a file is told by its bytes, never by its name', () => {
  assert.equal(kindOf(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])), 'picture');
  assert.equal(kindOf(Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 1, 2])), 'zip');
  assert.equal(kindOf(Uint8Array.from([0x1f, 0x8b, 0x08, 0])), 'gzip');
  assert.equal(kindOf(enc.encode('%PDF-1.7\n')), 'pdf');
  assert.equal(kindOf(enc.encode('[{"a":1}]')), 'json');
  assert.equal(kindOf(enc.encode('name,type\nPLA,Ink\nPETG,Ink\n')), 'csv');
  assert.equal(kindOf(enc.encode('name\ttype\nPLA\tInk\n')), 'tsv');
  assert.equal(kindOf(enc.encode('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"></svg>')), 'svg');
  assert.equal(kindOf(enc.encode('solid cube\n facet normal 0 0 1\n')), 'stl-text');
  assert.equal(kindOf(enc.encode('48 65 6c 6c 6f')), 'hextext');
  assert.equal(kindOf(enc.encode('Hello there, this is a note.')), 'text');
  assert.equal(kindOf(Uint8Array.from([1, 2, 3, 0, 5, 6])), 'binary');
  assert.equal(kindOf(new Uint8Array(0)), 'empty');
  // A binary STL whose header starts with "solid" is still binary, because its size matches its count.
  const model = { name: 'cube', count: 1, tris: Float32Array.from([0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0]) };
  const bin = C.writeStlBinary(model);
  bin.set(enc.encode('solid cube'), 0);
  assert.equal(kindOf(bin), 'stl-bin');
});

test('the list keeps every row and says what a greyed row is missing', () => {
  const all = C.rows({ canvas: true, 'deflate-raw': true, gzip: true });
  assert.ok(all.find((r) => r.name === 'Text to Base64 and back').ready);
  assert.ok(all.find((r) => r.name === 'PNG, JPEG and WebP pictures').ready);
  assert.ok(all.find((r) => r.name === 'JSON, CSV and TSV tables').ready);
  assert.ok(all.find((r) => r.name === 'Hex and binary text').ready);
  assert.equal(all.find((r) => r.id === 'pdf').state, 'Needs a PDF library that is not bundled');
  assert.equal(all.find((r) => r.id === 'media').state, 'Needs FFmpeg, which is not bundled');
  assert.equal(all.find((r) => r.id === '7z').state, 'Needs a 7z library that is not bundled');
  const old = C.rows({ canvas: true, 'deflate-raw': false, gzip: false });
  assert.equal(old.length, all.length, 'a missing browser feature greys a row, it never drops it');
  assert.match(old.find((r) => r.id === 'gzip').state, /CompressionStream/);
  assert.ok(!C.targets('zip', { 'deflate-raw': false }).some((t) => t.id === 'unzip'));
  assert.deepEqual(C.targets('csv').slice(0, 3).map((t) => t.id), ['json', 'tsv', 'md']);
  assert.ok(C.targets('picture').some((t) => t.id === 'webp'));
  assert.deepEqual(C.targets('empty'), []);
});

test('tables go between JSON, CSV, TSV and Markdown without losing a value', () => {
  const csv = 'name,price,note\nPLA,19.99,"say ""hi"", then go"\nPETG,24,"two\nlines"\n';
  const t = C.readTable(csv, 'csv');
  assert.deepEqual(t.cols, ['name', 'price', 'note']);
  assert.deepEqual(t.rows[0], ['PLA', '19.99', 'say "hi", then go']);
  assert.equal(t.rows[1][2], 'two\nlines');
  const json = JSON.parse(C.writeTable(t, 'json'));
  assert.deepEqual(json[0], { name: 'PLA', price: 19.99, note: 'say "hi", then go' });
  const back = C.readTable(C.writeTable(t, 'csv'), 'csv');
  assert.deepEqual(back, t);
  const tsv = C.writeTable(t, 'tsv');
  assert.ok(tsv.includes('two\\nlines'));
  assert.match(C.writeTable(t, 'md'), /^\| name \| price \| note \|\n\| --- \| --- \| --- \|/);
  // Records with different keys make one column for each key; numbers with a leading zero stay text.
  const mixed = C.readTable('[{"a":1},{"b":"007"}]', 'json');
  assert.deepEqual(mixed.cols, ['a', 'b']);
  assert.deepEqual(JSON.parse(C.writeTable(C.readTable(C.writeTable(mixed, 'csv'), 'csv'), 'json')), [{ a: 1, b: null }, { a: null, b: '007' }]);
  // A list under one key of an object is found.
  assert.equal(C.readTable('{"items":[{"x":1},{"x":2}]}', 'json').rows.length, 2);
});

test('a table error says where and offers the way out', () => {
  assert.throws(() => C.readTable('a,b\n1,"open\n2,3\n', 'csv'), (e) => e.fix === 'lenient' && e.line === 2 && /never closed/.test(e.message));
  assert.equal(C.readTable('a,b\n1,"open\n2,3\n', 'csv', { lenient: true }).rows.length, 2);
  assert.throws(() => C.readTable('{"name":"PLA"}', 'json'), (e) => e.fix === 'onerow');
  assert.deepEqual(C.readTable('{"name":"PLA"}', 'json', { oneRow: true }).rows, [['PLA']]);
  assert.throws(() => C.readTable('[{"a":1},', 'json'), (e) => e.fix === 'editor' && /not valid JSON/.test(e.message));
  assert.throws(() => C.readTable('[1,2]', 'json'), (e) => e.fix === 'onerow');
});

test('hex and binary digits read and write', () => {
  const bytes = enc.encode('Hello, Ink!\n\x00\xff');
  const dump = C.hexDump(bytes);
  assert.match(dump, /^00000000  48 65 6c 6c 6f 2c 20 49  6e 6b 21 0a 00 c3 bf     \|Hello, Ink!\.\.\.\.\|/);
  assert.deepEqual(C.hexToBytes(dump), bytes, 'a dump made here reads back');
  assert.deepEqual(C.hexToBytes('0x48, 0x69'), enc.encode('Hi'));
  assert.deepEqual(C.hexToBytes('48:69'), enc.encode('Hi'));
  assert.throws(() => C.hexToBytes('48 6g'), (e) => e.offset === 4 && e.fix === 'astext');
  assert.throws(() => C.hexToBytes('486'), /odd number/);
  assert.equal(C.bitsText(enc.encode('Hi')), '01001000 01101001\n');
});

test('STL models go between binary and text and keep every number', () => {
  const model = { name: 'wedge', count: 2, tris: Float32Array.from([0, 0, -1, 0, 0, 0, 10, 0, 0, 0, 20, 0, 0, 0, 1, 0, 0, 5, 10, 0, 5, 0, 20, 5.5]) };
  const bin = C.writeStlBinary(model);
  assert.equal(bin.length, 84 + 100);
  const a = C.readStl(bin);
  assert.equal(a.count, 2);
  assert.ok(a.binary);
  assert.deepEqual(Array.from(a.tris), Array.from(model.tris));
  const text = C.writeStlText(a);
  assert.match(text, /^solid Converted by Bambu Studio Glass: wedge\n {2}facet normal/);
  const b = C.readStl(enc.encode(text));
  assert.ok(!b.binary);
  assert.deepEqual(Array.from(b.tris), Array.from(model.tris));
  assert.deepEqual(C.stlSize(b).map((x) => Math.round(x * 10) / 10), [10, 20, 5.5]);
  assert.throws(() => C.readStl(enc.encode('solid x\n facet normal 0 0\n')), (e) => e.line === 2);
  assert.throws(() => C.readStl(enc.encode('hello')), /not an STL/);
});

test('a ZIP lists its files and gives them back, stored or deflated, with the check value compared', async () => {
  const stored = E.zip([{ name: 'a/one.txt', data: 'one' }, { name: '3D/3dmodel.model', data: '<model/>' }]);
  const list = C.zipList(stored);
  assert.deepEqual(list.map((f) => [f.name, f.size, f.method]), [['a/one.txt', 3, 0], ['3D/3dmodel.model', 8, 0]]);
  assert.equal(new TextDecoder().decode(await C.zipEntry(stored, list[1])), '<model/>');
  // A deflated entry, the way most ZIP and 3MF files are packed.
  const body = enc.encode('Ink '.repeat(200));
  const packed = new Uint8Array(deflateRawSync(body));
  const zipped = deflatedZip('ink.txt', body, packed);
  const [entry] = C.zipList(zipped);
  assert.equal(entry.method, 8);
  assert.equal(entry.size, body.length);
  const got = await C.zipEntry(zipped, entry, async (p) => new Uint8Array(require('node:zlib').inflateRawSync(p)));
  assert.deepEqual(got, body);
  zipped[30 + 7 + 3] ^= 0xff;
  await assert.rejects(C.zipEntry(zipped, entry, async (p) => new Uint8Array(require('node:zlib').inflateRawSync(p))), /damaged|invalid|incorrect/i);
  assert.throws(() => C.zipList(enc.encode('PK\x03\x04 cut short')), /cut short/);
});

test('new names keep the old one', () => {
  assert.equal(C.renamed('cube.stl', 'stl', 'text'), 'cube.text.stl');
  assert.equal(C.renamed('photo.jpeg', 'webp'), 'photo.webp');
  assert.equal(C.renamed('', 'csv'), 'converted.csv');
});

/** One deflated file in a ZIP, written by hand the way most archivers write it. */
function deflatedZip(name, body, packed) {
  const n = enc.encode(name);
  const crc = C.crc32(body);
  const local = new Uint8Array(30 + n.length + packed.length);
  const lv = new DataView(local.buffer);
  lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(8, 8, true);
  lv.setUint32(14, crc, true); lv.setUint32(18, packed.length, true); lv.setUint32(22, body.length, true); lv.setUint16(26, n.length, true);
  local.set(n, 30); local.set(packed, 30 + n.length);
  const cen = new Uint8Array(46 + n.length);
  const cv = new DataView(cen.buffer);
  cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(10, 8, true);
  cv.setUint32(16, crc, true); cv.setUint32(20, packed.length, true); cv.setUint32(24, body.length, true); cv.setUint16(28, n.length, true); cv.setUint32(42, 0, true);
  cen.set(n, 46);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, 1, true); ev.setUint16(10, 1, true); ev.setUint32(12, cen.length, true); ev.setUint32(16, local.length, true);
  const out = new Uint8Array(local.length + cen.length + end.length);
  out.set(local, 0); out.set(cen, local.length); out.set(end, local.length + cen.length);
  return out;
}
