// Tests for the Virtual disk examples page: the VHDX and VHD files it writes are read back, the FAT32
// volume inside a Quick pack disk gives back every file byte for byte, and the page sends nothing.
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src');
const dist = join(here, '..', 'dist');
const box = { crypto: globalThis.crypto, Uint8Array, Uint32Array, Math, JSON, Date, Blob, Set, Map, String, Error, Promise };
runInNewContext(readFileSync(join(src, 'vdisk-core.js'), 'utf8'), box);
const V = box.BSG_VD;
const MB = V.MB;
const enc = new TextEncoder();
const bytesOf = async (parts) => new Uint8Array(await new Blob(parts).arrayBuffer());

test('CRC-32C and GUID byte order match the VHDX specification', () => {
  assert.equal(V.crc32c(enc.encode('123456789')), 0xe3069283);
  assert.equal(V.guidText(V.guidBytes('2FA54224-CD1B-4876-B211-5DBED83BF4B8')), '2FA54224-CD1B-4876-B211-5DBED83BF4B8');
  assert.deepEqual([...V.guidBytes('2DC27766-F623-4200-9D64-115E9BFD4A08').slice(0, 4)], [0x66, 0x77, 0xc2, 0x2d]);
});

test('an empty VHDX and VHD are small, valid and state their size', async () => {
  const x = V.vhdx(64 * 1024 * MB);
  const xb = await bytesOf(x.parts);
  assert.equal(xb.length, 4 * MB);
  const xi = await V.inspect((o, l) => xb.subarray(o, o + l), xb.length, 'New disk.vhdx');
  assert.equal(xi.kind, 'VHDX'); assert.equal(xi.type, 'dynamic'); assert.equal(xi.virtualSize, 64 * 1024 * MB); assert.equal(xi.note, '');
  const h = V.readVhdx(xb);
  assert.equal(h.blockSize, MB);
  assert.equal(h.read(0, 512).every((b) => b === 0), true, 'blocks with no data read as zeros');
  const d = V.vhd(8 * 1024 * MB, [], { when: new Date(Date.UTC(2026, 0, 1)), uuid: new Uint8Array(16).fill(7) });
  const db = await bytesOf(d.parts);
  const di = await V.inspect((o, l) => db.subarray(o, o + l), db.length, 'Plate exports.vhd');
  assert.equal(di.kind, 'VHD'); assert.equal(di.type, 'dynamic'); assert.equal(di.virtualSize, 8 * 1024 * MB); assert.equal(di.note, '');
  assert.deepEqual([...db.subarray(0, 512)], [...db.subarray(db.length - 512)], 'the footer copy at the start matches the footer');
  assert.deepEqual({ ...V.chs(8 * 1024 * MB) }, { cyl: 16644, heads: 16, spt: 63 });
});

test('a Quick pack disk gives back every file, folder and long name byte for byte', async () => {
  const big = new Uint8Array(3_000_000).map((_, i) => (i * 31) & 255);
  const files = [
    { path: 'Hinge bracket set/plate 1.3mf', size: big.length, data: new Blob([big]) },
    { path: 'Hinge bracket set/notes with a long name.txt', size: 5, data: enc.encode('hello') },
    { path: 'Hinge bracket set/sub/ünïcode 名前.gcode', size: 3, data: enc.encode('G28') },
    { path: 'exactly13char', size: 1, data: enc.encode('x') },
    { path: 'empty.txt', size: 0, data: new Uint8Array(0) },
  ];
  const lay = V.packLayout(files, { label: 'Hinge', when: new Date(Date.UTC(2026, 11, 13)) });
  assert.equal(lay.grew, false);
  const disk = V.vhdx(lay.disk, lay.extents);
  const back = V.readFat32Files(V.readVhdx(await bytesOf(disk.parts)).read);
  assert.equal(back.label, 'HINGE');
  const byPath = new Map(back.files.map((f) => [f.path, f]));
  for (const f of files) {
    const g = byPath.get(f.path);
    assert.ok(g, `${f.path} is on the disk`);
    assert.equal(g.size, f.size);
    assert.deepEqual(Buffer.from(g.bytes), Buffer.from(f.data instanceof Uint8Array ? f.data : big));
  }
  const small = V.packLayout(files, { planned: 64 * MB });
  assert.equal(small.disk, 64 * MB);
  const tooSmall = V.packLayout([{ path: 'a.bin', size: 70 * MB, data: new Uint8Array(70 * MB) }], { planned: 64 * MB });
  assert.ok(tooSmall.grew && tooSmall.disk > 64 * MB, 'the disk grows without asking when the files need more');
});

test('resize and diskpart lines follow the rules on the board', () => {
  assert.match(V.resizeCheck({ format: 'vhdx', usedGb: 41, newGb: 30 }), /Shrinking stops at the last used block/);
  assert.match(V.resizeCheck({ format: 'vhd', usedGb: 1, newGb: 3000 }), /2040 GB/);
  assert.equal(V.resizeCheck({ format: 'vhdx', usedGb: 41, newGb: 100 }), '');
  assert.deepEqual([...V.diskpart('resize', { file: 'D:\\a.vhdx', gb: 100 })], ['select vdisk file="D:\\a.vhdx"', 'expand vdisk maximum=102400']);
  assert.equal(V.diskpart('merge', { file: 'x' })[1], 'merge vdisk depth=1');
  assert.match(V.diskpart('convert', { file: 'D:\\a.vhdx', format: 'vhd' }).join('\n'), /no convert command/);
});

test('the page reads and writes only in the tab', { skip: !existsSync(join(dist, 'vdisk.html')) && 'the website is not built' }, () => {
  const html = readFileSync(join(dist, 'vdisk.html'), 'utf8');
  assert.ok(html.includes('id="disks"') && html.includes('id="pack"'));
  const js = readFileSync(join(src, 'vdisk.js'), 'utf8') + readFileSync(join(src, 'vdisk-core.js'), 'utf8');
  assert.ok(!/localStorage|fetch\(|XMLHttpRequest|WebSocket|sendBeacon/.test(js));
  assert.ok(!/\bAMS\b|filament/i.test(html));
});
