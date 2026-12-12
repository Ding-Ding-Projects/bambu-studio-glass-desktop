// The Base64 toolkit: the shared library against Node's own Base64, strict offsets, text
// encodings, output names that never replace a file, streamed files, pause and cancel, and the
// window wiring.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const B = require('../ui/lib/base64.js');
const T = require('../tools.cjs');

const ui = (f) => fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-b64-'));
const node = (buf, variant) => {
  const s = Buffer.from(buf).toString(variant === 'url' ? 'base64url' : 'base64');
  return variant === 'mime' ? s.replace(/.{76}(?=.)/g, '$&\r\n') : s;
};

test('encode and decode agree with Node in every variant, for many lengths', () => {
  for (let n = 0; n < 300; n++) {
    const bytes = new Uint8Array(crypto.randomBytes(n));
    for (const v of B.VARIANTS) {
      const text = B.encode(bytes, { variant: v.id });
      assert.strictEqual(text, node(bytes, v.id), `${v.id} ${n}`);
      const back = B.decode(text, { variant: v.id, strict: true });
      assert.strictEqual(back.error, '', `${v.id} ${n}: ${back.error}`);
      assert.deepStrictEqual(Buffer.from(back.bytes), Buffer.from(bytes));
    }
  }
});

test('padding and line length can be changed, and MIME wraps with CRLF', () => {
  const bytes = B.toBytes('Hinge bracket set, plate 1, PLA Basic', 'utf-8');
  assert.ok(B.encode(bytes, { variant: 'standard', pad: true }).endsWith('='));
  assert.ok(!B.encode(bytes, { variant: 'standard', pad: false }).endsWith('='));
  const wrapped = B.encode(bytes, { variant: 'standard', line: 16 });
  assert.ok(wrapped.split('\n').every((l) => l.length <= 16));
  const long = new Uint8Array(200).fill(65);
  assert.match(B.encode(long, { variant: 'mime' }), /^.{76}\r\n/);
});

test('strict decoding stops at the exact offset, lenient skips and counts', () => {
  const strict = B.decode('SGluZ2UgYnJhY2tldCBzZXQ!', { variant: 'standard', strict: true });
  assert.strictEqual(strict.offset, 23);
  assert.match(strict.error, /invalid character "!" at offset 23/);
  assert.strictEqual(strict.bytes.length, 0);
  const lenient = B.decode('SGluZ2UgYnJhY2tldCBzZXQ!', { variant: 'standard', strict: false });
  assert.strictEqual(lenient.error, '');
  assert.strictEqual(lenient.skipped, 1);
  assert.strictEqual(B.fromBytes(lenient.bytes, 'utf-8'), 'Hinge bracket set');
  assert.ok(B.decode('ab-_', { variant: 'standard', strict: true }).error, 'URL-safe letters are wrong in standard');
  assert.strictEqual(B.decode('ab-_', { variant: 'url', strict: true }).error, '');
});

test('text encodings: UTF-8, UTF-16 LE, Latin-1 and Windows-1252, with lost characters counted', () => {
  const s = 'Ink café €5';
  for (const e of B.ENCODINGS) {
    const bytes = B.toBytes(s, e.id);
    if (e.id === 'latin1') { assert.strictEqual(bytes.lost, 1); continue; }
    assert.strictEqual(B.fromBytes(bytes, e.id), s, e.id);
  }
  assert.deepStrictEqual([...B.toBytes('€', 'windows-1252')], [0x80]);
  assert.deepStrictEqual([...B.toBytes('A', 'utf-16le')], [65, 0]);
  assert.strictEqual(B.fromBytes(new Uint8Array([0xff, 0xfe, 0xfd]), 'utf-8'), null, 'not text is reported, not shown as junk');
});

test('a data: URL and output names that never replace a file', () => {
  assert.strictEqual(B.dataUrl('SGk='), 'data:text/plain;charset=utf-8;base64,SGk=');
  assert.strictEqual(B.dataUrl('SGk=', 'application/octet-stream'), 'data:application/octet-stream;base64,SGk=');
  assert.strictEqual(B.outputName('plate.3mf', 'encode', () => false), 'plate.3mf.base64.txt');
  assert.strictEqual(B.outputName('plate.3mf.base64.txt', 'decode', () => false), 'plate.3mf');
  const taken = new Set(['plate.3mf', 'plate (2).3mf']);
  assert.strictEqual(B.outputName('plate.3mf.base64.txt', 'decode', (n) => taken.has(n)), 'plate (3).3mf');
});

test('files stream in pieces both ways, round trip by SHA-256, and never overwrite', async () => {
  const dir = tmp();
  for (const size of [0, 1, 2, 3, 1000, 700001]) {
    for (const v of B.VARIANTS) {
      const src = path.join(dir, `in-${size}-${v.id}.bin`);
      const data = crypto.randomBytes(size);
      fs.writeFileSync(src, data);
      const enc = await T.encodeFile(src, `${src}.b64`, { variant: v.id });
      assert.ok(enc.roundTrip, `${size} ${v.id}`);
      assert.strictEqual(fs.readFileSync(`${src}.b64`, 'latin1'), node(data, v.id));
      const dec = await T.decodeFile(`${src}.b64`, `${src}.out`, { variant: v.id, strict: true });
      assert.ok(dec.roundTrip, `${size} ${v.id} back`);
      assert.ok(fs.readFileSync(`${src}.out`).equals(data));
      await assert.rejects(T.encodeFile(src, `${src}.b64`, { variant: v.id }), /EEXIST/);
    }
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a strict file error names the offset and leaves no part file; cancel removes the part file', async () => {
  const dir = tmp();
  const bad = path.join(dir, 'bad.txt');
  fs.writeFileSync(bad, 'SGVsbG8!SGVsbG8=');
  await assert.rejects(T.decodeFile(bad, path.join(dir, 'bad.out'), { strict: true }), (e) => e.offset === 7);
  assert.ok(!fs.existsSync(path.join(dir, 'bad.out')));
  const ok = await T.decodeFile(bad, path.join(dir, 'lenient.out'), { strict: false });
  assert.strictEqual(ok.skipped, 1);
  const big = path.join(dir, 'big.bin');
  fs.writeFileSync(big, crypto.randomBytes(3 * 1024 * 1024));
  const j = T.job(() => T.cancel(j));
  await assert.rejects(T.encodeFile(big, `${big}.b64`, {}, j), (e) => e.cancelled);
  assert.ok(!fs.existsSync(`${big}.b64`));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('pause holds a file job and resume finishes it', async () => {
  const dir = tmp();
  const src = path.join(dir, 'p.bin');
  fs.writeFileSync(src, crypto.randomBytes(1024 * 1024));
  let seen = 0;
  const j = T.job(() => { seen++; if (seen === 1) { T.setPaused(j, true); setTimeout(() => T.setPaused(j, false), 50); } });
  const r = await T.encodeFile(src, `${src}.b64`, {}, j);
  assert.ok(r.ok && r.roundTrip);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the window wiring: workspace, scripts, menu, preload and no page code from text', () => {
  const html = ui('index.html');
  assert.match(html, /<section id="ws-tools" class="g-ws" role="tabpanel" aria-label="Tools" hidden><\/section>/);
  assert.ok(html.indexOf('lib/base64.js') < html.indexOf('"tools.js"'));
  const shell = ui('shell.js');
  assert.match(shell, /'help', 'tools'[,\]]/);
  assert.match(shell, /label: 'Base64 toolkit', icon: 'code', run: \(\) => showWorkspace\('tools'\)/);
  const js = ui('tools.js');
  assert.match(js, /const Kit = window\.Kit;/);
  assert.match(js, /Nothing leaves the device\./);
  assert.match(js, /Copied\. Nothing was sent anywhere\./);
  assert.match(js, /dataset: \{ g: 'cta' \}/, 'the important button keeps the shiny highlight');
  assert.doesNotMatch(js, /innerHTML|insertAdjacentHTML|outerHTML|document\.write|localStorage|console\.log|fetch\(/);
  const pre = fs.readFileSync(path.join(__dirname, '..', 'preload.cjs'), 'utf8');
  for (const ch of ['b64-pick', 'b64-stat', 'b64-file', 'b64-pause', 'b64-cancel', 'b64-undo', 'b64-save', 'b64-progress']) assert.ok(pre.includes(`tools:${ch}`), ch);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8'), /registerToolsIpc\(\{ ipcMain, dialog, shell, getWin/);
});
