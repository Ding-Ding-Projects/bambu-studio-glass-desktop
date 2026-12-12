// Board and build: every screen board is drawn, paired with a real capture where one exists, and
// shown on its own page with the wipe slider. The pictures come from site/board-shots.cjs.
// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const parity = JSON.parse(readFileSync(join(here, '..', 'src', 'parity.json'), 'utf8'));
const boards = readdirSync(join(repo, 'design', 'screen-map', 'screens')).filter((f) => f.endsWith('.dc.html') && f !== 'Main.dc.html').map((f) => f.replace('.dc.html', ''));

test('every screen board is drawn and listed, the move map board aside', () => {
  assert.deepEqual(parity.items.filter((it) => it.kind !== 'feature').map((it) => it.board).sort(), boards.sort());
  for (const it of parity.items) {
    const png = readFileSync(join(repo, 'docs', 'boards', it.picture));
    assert.equal(png.readUInt32BE(16), 1440, `${it.picture} width`);
    assert.equal(png.readUInt32BE(20), 900, `${it.picture} height`);
  }
});

test('a feature board is a real feature board file, always paired with the capture that shows it built', () => {
  const feats = parity.items.filter((it) => it.kind === 'feature');
  assert.ok(feats.length >= 6);
  for (const it of feats) {
    assert.match(it.boardFile, /^design\/screen-map\/features-[a-z0-9-]+\/Feat[A-Za-z0-9]+\.dc\.html$/);
    assert.ok(existsSync(join(repo, it.boardFile)), it.boardFile);
    assert.ok(it.capture, `${it.board} is paired`);
  }
});

test('a paired board names a real capture and carries both numbers', () => {
  for (const it of parity.items) {
    if (!it.capture) { assert.equal(it.colour, undefined); continue; }
    assert.ok(existsSync(join(repo, 'docs', 'screenshots', it.capture)), it.capture);
    for (const k of ['colour', 'layout']) assert.ok(Number.isInteger(it[k]) && it[k] >= 0 && it[k] <= 100, `${it.board} ${k}`);
    assert.match(it.theme, /^(dark|light)$/);
  }
  assert.ok(!Number.isNaN(Date.parse(parity.checked)));
});

test('the built pages show one board each, with the slider, the numbers and both pictures', () => {
  const dist = join(here, '..', 'dist');
  if (!existsSync(dist)) return;
  const list = readFileSync(join(dist, 'boards.html'), 'utf8');
  for (const it of parity.items) assert.ok(list.includes(`href="boards/${it.picture.replace('.png', '')}.html"`), it.board);
  for (const it of parity.items) {
    const html = readFileSync(join(dist, 'boards', it.picture.replace('.png', '.html')), 'utf8');
    assert.ok(existsSync(join(dist, 'img', 'boards', it.picture)));
    assert.equal((html.match(/<img src="\.\.\/img\/boards\//g) || []).length, it.capture ? 2 : 1, `${it.board}: board picture count`);
    if (it.capture) {
      assert.match(html, /data-wipe/);
      assert.match(html, /type="range"[^>]*aria-label="Wipe between the board and the built screen/);
      assert.ok(html.includes(`Colour match`) && html.includes(`${it.colour}%`));
    } else assert.match(html, /has no .* screen yet/);
  }
  const shot = readFileSync(join(dist, 'screens', 'home.html'), 'utf8');
  assert.match(shot, /href="\.\.\/boards\/home\.html"[^>]*>.*Compare with its design board/);
});

test('the wipe slider moves the board edge, and the board pages stay out of Read offline', () => {
  const js = readFileSync(join(here, '..', 'src', 'site.js'), 'utf8');
  assert.match(js, /\$\$\('\[data-wipe\]'\)/);
  assert.match(js, /setProperty\('--at'/);
  const css = readFileSync(join(here, '..', 'src', 'site.css'), 'utf8');
  assert.match(css, /\.wipe \.wtop\{[^}]*clip-path:inset\(0 calc\(100% - var\(--at/);
  const build = readFileSync(join(here, '..', 'build.mjs'), 'utf8');
  assert.match(build, /!p\.file\.startsWith\('boards\/'\)/);
});
