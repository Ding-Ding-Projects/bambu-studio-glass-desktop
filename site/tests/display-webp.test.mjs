// The Pixel display's animated WebP: the lossless file the display takes, read back pixel for pixel
// by this page's own reader and, when this machine has Pillow with libwebp, by a separate decoder.
// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const D = require(join(here, '..', 'src', 'display-core.js'));
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const noise = () => {
  let s = 11;
  const fr = [];
  for (let k = 0; k < 8; k++) { const px = new Uint8Array(D.W * D.H); for (let i = 0; i < px.length; i++) { s = (s * 1103515245 + 12345) >>> 0; px[i] = (s >>> 16) & 7; } fr.push({ px, delay: 5 }); }
  return fr;
};
const SETS = () => [D.frames({ text: D.EVENTS[1].text, pct: 62 }), D.frames({ text: D.EVENTS[5].text, led: D.C.bad, batch: true }), D.frames({ idle: true }), noise()];

test('the WebP is an animated lossless RIFF file the size of the display, looping forever', () => {
  const wp = D.encodeWebp(D.frames({ idle: true }));
  const tag = (i) => String.fromCharCode(...wp.slice(i, i + 4));
  assert.equal(tag(0), 'RIFF');
  assert.equal(tag(8), 'WEBP');
  assert.equal(new DataView(wp.buffer).getUint32(4, true), wp.length - 8);
  assert.equal(tag(12), 'VP8X');
  assert.equal(wp[20] & 0x02, 0x02, 'the animation flag is on');
  assert.equal(wp[20] & 0x10, 0, 'no alpha');
  assert.ok(Buffer.from(wp).includes(Buffer.from('ANMF')));
  assert.ok(Buffer.from(wp).includes(Buffer.from('VP8L')));
  assert.equal(Buffer.from(wp).includes(Buffer.from('VP8 ')), false, 'no lossy frame');
});

test('every WebP reads back pixel for pixel, with its timing, and passes the gate', () => {
  for (const fr of SETS()) {
    const wp = D.encodeWebp(fr);
    const back = D.readWebp(wp);
    assert.equal(back.error, undefined);
    assert.equal(back.w, D.W);
    assert.equal(back.h, D.H);
    assert.equal(back.loops, true);
    assert.equal(back.frames.length, fr.length);
    assert.ok(back.frames.every((f, i) => same(f.px, fr[i].px)));
    assert.ok(back.frames.every((f, i) => f.delay === Math.max(2, fr[i].delay)));
    assert.ok(D.gate(wp).every((g) => g.ok), JSON.stringify(D.gate(wp)));
  }
});

test('the reader refuses what it cannot read, and a long message is past the display limit', () => {
  assert.match(D.readWebp(new Uint8Array([1, 2, 3])).error, /not a WebP/);
  const wp = D.encodeWebp(D.frames({ idle: true }));
  const cut = wp.slice(0, wp.length - 40);
  assert.ok(D.readWebp(cut).error);
  assert.equal(D.gate(D.encodeWebp(D.frames({ text: 'X'.repeat(400) })))[0].ok, false);
});

const pillow = (() => { try { return execFileSync('python3', ['-I', '-c', 'from PIL import features;print(features.check("webp"))'], { encoding: 'utf8' }).trim() === 'True'; } catch { return false; } })();
test('a separate WebP decoder (libwebp, through Pillow) reads every frame the same', { skip: !pillow && 'Pillow with WebP is not on this machine' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bsg-webp-'));
  try {
    const py = `import sys,json
from PIL import Image
pal=json.loads(sys.argv[1])
for n in sys.argv[2:]:
  im=Image.open(n+'.webp');exp=json.load(open(n+'.json'));bad=0
  for k in range(im.n_frames):
    im.seek(k);d=im.convert('RGB').tobytes()
    want=bytes(v for i in exp[k] for v in pal[i])
    if d!=want: bad+=1
  print(im.format,im.size[0],im.size[1],im.n_frames,bad,im.info.get('loop'))`;
    const names = [];
    for (const [i, fr] of SETS().entries()) {
      const n = join(dir, `set${i}`);
      await writeFile(n + '.webp', D.encodeWebp(fr));
      await writeFile(n + '.json', JSON.stringify(fr.map((f) => Array.from(f.px))));
      names.push([n, fr.length]);
    }
    const said = execFileSync('python3', ['-I', '-c', py, JSON.stringify(D.PALETTE), ...names.map((x) => x[0])], { encoding: 'utf8' }).trim().split('\n');
    assert.equal(said.length, names.length);
    said.forEach((line, i) => assert.equal(line, `WEBP ${D.W} ${D.H} ${names[i][1]} 0 0`));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('the tab offers WebP first and keeps GIF, and sends nothing', () => {
  const p = join(here, '..', 'dist', 'tools.html');
  if (!existsSync(p)) return;
  const html = readFileSync(p, 'utf8');
  const i = html.indexOf('data-tool="display"');
  const part = html.slice(i, html.indexOf('data-tool="', i + 12));
  assert.match(part, /data-dy="fmt"/);
  assert.match(part, /The display takes WebP/);
  assert.match(part, /Save animated WebP/);
  const core = readFileSync(join(here, '..', 'src', 'display-core.js'), 'utf8');
  for (const bad of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon(']) assert.equal(core.includes(bad), false, bad);
});
