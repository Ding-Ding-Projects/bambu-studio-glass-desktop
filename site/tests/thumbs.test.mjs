// The Screens page shows small copies so a phone does not run out of memory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng, shrink, thumbnail } from '../thumbs.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));

test('a small copy keeps the picture and its shape, at a ninth of the memory', async () => {
  const full = await readFile(at('../../docs/screenshots/prepare.png'));
  const img = decodePng(full);
  assert.ok(img && img.w === 1440 && img.h === 900);
  const th = thumbnail(full, 480);
  assert.equal(th.w, 480); assert.equal(th.h, 300);
  const back = decodePng(th.png);
  assert.equal(back.w, 480); assert.equal(back.h, 300);
  // Each small pixel is the average of a 3 by 3 box of the full picture.
  const small = shrink(img, 480);
  for (const [x, y] of [[10, 10], [240, 150], [470, 290]]) {
    for (let k = 0; k < 3; k += 1) assert.ok(Math.abs(back.rgba[(y * 480 + x) * 4 + k] - small.rgba[(y * 480 + x) * 4 + k]) <= 1);
  }
});

test('encode and decode agree, and a picture this file cannot read gives null', () => {
  const rgba = Buffer.alloc(5 * 4 * 4);
  for (let i = 0; i < 20; i += 1) { rgba[i * 4] = i * 12; rgba[i * 4 + 1] = 255 - i * 9; rgba[i * 4 + 2] = (i * 37) & 255; rgba[i * 4 + 3] = 255; }
  const d = decodePng(encodePng({ w: 5, h: 4, rgba }));
  assert.deepEqual([...d.rgba], [...rgba]);
  assert.equal(decodePng(Buffer.from('not a picture')), null);
  assert.equal(thumbnail(Buffer.from('nope')), null);
});

test('the Screens grid and the guides show small copies and open the full capture', async () => {
  const build = await readFile(at('../build.mjs'), 'utf8');
  assert.match(build, /<img src="img\/\$\{esc\(s\.thumb\)\}" width="\$\{s\.tw\}" height="\$\{s\.th\}"/);
  assert.match(build, /data-full="img\/\$\{esc\(s\.file\)\}"/);
  const md = await readFile(at('../markdown.mjs'), 'utf8');
  assert.match(md, /class="pic-full" href=/);
  const css = await readFile(at('../src/site.css'), 'utf8');
  assert.match(css, /\.shot\{[^}]*content-visibility:auto/);
});
