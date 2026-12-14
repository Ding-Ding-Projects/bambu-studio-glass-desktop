// The encrypted 7z export: its SHA-256, AES-256 and key rounds against Node's own crypto, the round trip
// with hidden names, a wrong password, and a separate 7z reader (libarchive, when this machine has it).
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { createHash, createCipheriv, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const X = createRequire(import.meta.url)('../src/exports-core.js');
const FILES = [{ name: 'notes/notes.json', data: '{"items":[1,2,3]}\n' }, { name: 'notes/notes é.csv', data: 'a,b\n1,"x, y"\n'.repeat(40) }];

test('SHA-256 and AES-256-CBC give the same bytes as Node\'s crypto', () => {
  for (const m of ['', 'abc', 'x'.repeat(55), 'y'.repeat(64), 'z'.repeat(1000)]) {
    const h = X.sha256(); h.update(Buffer.from(m));
    assert.equal(Buffer.from(h.digest()).toString('hex'), createHash('sha256').update(m).digest('hex'), `${m.length} bytes`);
  }
  const key = randomBytes(32), iv = randomBytes(16), data = randomBytes(100);
  const padded = Buffer.alloc(112); data.copy(padded);
  const c = createCipheriv('aes-256-cbc', key, iv); c.setAutoPadding(false);
  const mine = X.cbcEncrypt(key, iv, data);
  assert.deepEqual(Buffer.from(mine), Buffer.concat([c.update(padded), c.final()]));
  assert.deepEqual(Buffer.from(X.cbcDecrypt(key, iv, mine)).subarray(0, 100), data);
});

test('the key is one SHA-256 over the rounds of password and counter, as 7-Zip makes it', () => {
  const pw = 'pässwörd 🙂';
  const h = createHash('sha256'); const p = Buffer.from(pw, 'utf16le'); const t = Buffer.alloc(8);
  for (let r = 0; r < 2 ** 10; r++) { h.update(p); h.update(t); for (let i = 0; i < 8; i++) { t[i] = (t[i] + 1) & 255; if (t[i]) break; } }
  assert.deepEqual(Buffer.from(X.szKey(pw, 10)), h.digest());
});

test('an encrypted 7z reads back with its password, hides its names, and refuses a wrong one', () => {
  const z = X.sevenZip(FILES, { password: 'river stone 42', cycles: 8 });
  const back = X.unSevenZip(z, 'river stone 42');
  assert.deepEqual(back.map((f) => f.name), FILES.map((f) => f.name));
  assert.equal(new TextDecoder().decode(back[1].data), FILES[1].data);
  const raw = Buffer.from(z);
  assert.equal(raw.indexOf(Buffer.from('notes', 'utf16le')), -1, 'no name in UTF-16');
  assert.equal(raw.indexOf(Buffer.from('notes')), -1, 'no name in UTF-8');
  assert.equal(raw.indexOf(Buffer.from('"items"')), -1, 'no content in the clear');
  assert.throws(() => X.unSevenZip(z, 'river stone 43'), /password is wrong/);
  assert.throws(() => X.unSevenZip(z), (e) => e.needsPassword === true);
  const bad = Uint8Array.from(z); bad[40] ^= 1;
  assert.throws(() => X.unSevenZip(bad, 'river stone 42'), /damaged|wrong/);
});

test('the 7z export holds every readable format and a manifest, with 2^19 key rounds by default', () => {
  const doc = { title: 'T', source: 'test', file: 'test', columns: [{ key: 'id', label: 'Id' }], rows: [{ id: 'a' }, { id: 'b' }], at: '2026-12-14T05:00:00.000Z' };
  assert.throws(() => X.build('7z', doc), /password/);
  const out = X.build('7z', doc, { password: 'longer password here' });
  assert.match(out.name, /^test-2026-12-14-05-00-00\.7z$/);
  assert.equal(out.mime, 'application/x-7z-compressed');
  const names = X.unSevenZip(out.bytes, 'longer password here').map((f) => f.name);
  for (const f of X.FORMATS.filter((f) => !f.archive)) assert.ok(names.includes(`test/test.${f.ext}`), f.ext);
  assert.ok(names.includes('test/manifest.json'));
  const off = 32 + new DataView(out.bytes.buffer).getUint32(12, true);
  const at = Buffer.from(out.bytes.subarray(off)).indexOf(Buffer.from([0x24, 0x06, 0xf1, 0x07, 0x01, 0x12]));
  assert.ok(at > 0, 'the header names the AES coder with 18 bytes of settings');
  assert.equal(out.bytes[off + at + 6], 0x40 | 19, '2^19 rounds and an IV');
  assert.equal(out.bytes[off + at + 7], 0x0f, '16-byte IV, no salt');
});

const libarchive = ['/usr/lib/x86_64-linux-gnu/libarchive.so.13', '/usr/lib/aarch64-linux-gnu/libarchive.so.13'].some(existsSync);
test('a separate 7z reader opens the stored form and sees the encrypted header', { skip: !libarchive && 'libarchive is not on this machine' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bsg-7z-'));
  try {
    await writeFile(join(dir, 'plain.7z'), X.sevenZip(FILES));
    await writeFile(join(dir, 'enc.7z'), X.sevenZip(FILES, { password: 'pw', cycles: 4 }));
    const py = `import ctypes,sys
la=ctypes.CDLL('libarchive.so.13');la.archive_read_new.restype=ctypes.c_void_p;la.archive_error_string.restype=ctypes.c_char_p;la.archive_entry_pathname_utf8.restype=ctypes.c_char_p;la.archive_entry_size.restype=ctypes.c_int64
for p in sys.argv[1:]:
  a=ctypes.c_void_p(la.archive_read_new());la.archive_read_support_format_7zip(a);la.archive_read_open_filename(a,p.encode(),10240);e=ctypes.c_void_p()
  while True:
    r=la.archive_read_next_header(a,ctypes.byref(e))
    if r==1: break
    if r!=0: print('ERR',(la.archive_error_string(a) or b'').decode()); break
    n=la.archive_entry_size(e);b=ctypes.create_string_buffer(n+1);got=la.archive_read_data(a,b,n+1);print('FILE',la.archive_entry_pathname_utf8(e).decode(),n,got,b.raw[:n].hex())
  print('ENC',la.archive_read_has_encrypted_entries(a))`;
    const said = execFileSync('python3', ['-I', '-c', py, join(dir, 'plain.7z'), join(dir, 'enc.7z')], { encoding: 'utf8' }).trim().split('\n');
    const files = said.filter((l) => l.startsWith('FILE'));
    assert.equal(files.length, 2);
    FILES.forEach((f, i) => { const [, name, n, got, hex] = files[i].split(' ').length > 5 ? [null, files[i].split(' ').slice(1, -3).join(' '), ...files[i].split(' ').slice(-3)] : files[i].split(' '); assert.equal(name, f.name); assert.equal(Number(n), Buffer.byteLength(f.data)); assert.equal(Number(got), Buffer.byteLength(f.data)); assert.equal(Buffer.from(hex, 'hex').toString(), f.data); });
    assert.equal(said[2], 'ENC 0');
    assert.match(said[3], /^ERR .*encrypted/i);
    assert.equal(said[4], 'ENC 1');
  } finally { await rm(dir, { recursive: true, force: true }); }
});
