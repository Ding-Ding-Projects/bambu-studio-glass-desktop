// Tests for the QR code maker the lock wizard and the Tools page use. It runs in the visitor's
// browser with no online service, so these checks hold it to the QR Code standard (ISO/IEC 18004).
// Run with: node --test site/tests/
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const plain = (x) => JSON.parse(JSON.stringify(x));
async function qr() {
  const box = { TextEncoder, Uint8Array, Math, Array, Number, String, Error };
  runInNewContext(await readFile(join(here, '..', 'src', 'qr-core.js'), 'utf8'), box);
  return box.BSG_QR;
}

test('the error correction words match the worked example of the standard', async () => {
  const Q = await qr();
  // ISO/IEC 18004, annex I: "01234567" at version 1-M gives these 16 data words and 10 error correction words.
  const data = [0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11];
  assert.deepEqual(plain(Q.ecc(data, 10)), [0xa5, 0x24, 0xd4, 0xc1, 0xed, 0x36, 0xc7, 0x87, 0x2c, 0x55]);
});

test('sizes, capacities and alignment positions follow the standard tables', async () => {
  const Q = await qr();
  assert.equal(Q.sizeOf(1), 21); assert.equal(Q.sizeOf(40), 177);
  // byte mode capacities from the standard's table 7
  const caps = { 'L1': 17, 'M1': 14, 'Q1': 11, 'H1': 7, 'M6': 106, 'L10': 271, 'M10': 213, 'L23': 1091, 'H40': 1273, 'L40': 2953 };
  for (const [k, v] of Object.entries(caps)) assert.equal(Q.capacity(Number(k.slice(1)), k[0]), v, `capacity ${k}`);
  // alignment centres from the standard's annex E
  const al = { 2: [6, 18], 7: [6, 22, 38], 23: [6, 30, 54, 78, 102], 32: [6, 34, 60, 86, 112, 138], 40: [6, 30, 58, 86, 114, 142, 170] };
  for (const [v, want] of Object.entries(al)) assert.deepEqual(plain(Q.alignPositions(Number(v))), want, `alignment of version ${v}`);
});

test('a code carries the finder, timing, format and version patterns', async () => {
  const Q = await qr();
  const c = Q.make('otpauth://totp/Bambu%20Studio%20Glass%20website%3ADownload?secret=JBSWY3DPEHPK3PXP&issuer=Bambu%20Studio%20Glass%20website&digits=6&period=30');
  const m = c.modules; const n = c.size;
  assert.equal(n, c.version * 4 + 17);
  const finder = (x0, y0) => { for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) { const d = Math.max(Math.abs(x - 3), Math.abs(y - 3)); assert.equal(m[y0 + y][x0 + x], d !== 2, `finder at ${x0},${y0}`); } };
  finder(0, 0); finder(n - 7, 0); finder(0, n - 7);
  for (let i = 8; i < n - 8; i++) { assert.equal(m[6][i], i % 2 === 0); assert.equal(m[i][6], i % 2 === 0); }
  assert.equal(m[n - 8][8], true, 'the dark module');
  // the two copies of the format bits agree and carry a valid BCH code with the right level and mask
  let a = 0; let b = 0;
  const A = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  A.forEach(([x, y], i) => { if (m[y][x]) a |= 1 << i; });
  for (let i = 0; i < 8; i++) if (m[8][n - 1 - i]) b |= 1 << i;
  for (let i = 8; i < 15; i++) if (m[n - 15 + i][8]) b |= 1 << i;
  assert.equal(a, b, 'both format copies match');
  const f = a ^ 0x5412; let r = f >>> 10; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
  assert.equal((f & 0x3ff), r & 0x3ff, 'format bits carry their BCH check');
  assert.equal((f >>> 10) & 7, c.mask);
  assert.equal((f >>> 13) & 3, { L: 1, M: 0, Q: 3, H: 2 }[c.level]);
  // version 7 and up carry the version in two blocks
  const big = Q.make('x'.repeat(200), { level: 'M' });
  assert.ok(big.version >= 7);
  let v = 0; for (let i = 0; i < 18; i++) if (big.modules[Math.floor(i / 3)][big.size - 11 + (i % 3)]) v |= 1 << i;
  assert.equal(v >>> 12, big.version, 'version block names the version');
});

test('levels, masks, text and limits behave', async () => {
  const Q = await qr();
  assert.equal(Q.make('HELLO', { level: 'L', boost: false }).level, 'L');
  assert.equal(Q.make('HELLO', { level: 'L' }).level, 'H', 'a short text is raised to the highest level that still fits');
  assert.equal(Q.make('HELLO', { mask: 5 }).mask, 5);
  const masks = new Set(); for (let i = 0; i < 40; i++) masks.add(Q.make(`text number ${i}`).mask);
  assert.ok(masks.size > 1, 'the mask is chosen by penalty, not fixed');
  assert.equal(Q.make('Grüße 你好').bytes, 14, 'text is sent as UTF-8');
  assert.throws(() => Q.make('x'.repeat(2954), { level: 'L' }), /2954 bytes.*at most 2953/);
  const svg = Q.svg(Q.make('hi'), { label: 'A "code" <here>' });
  assert.match(svg, /^<svg [^>]*viewBox="0 0 29 29"/);
  assert.ok(svg.includes('aria-label="A &quot;code&quot; &lt;here&gt;"'));
});
