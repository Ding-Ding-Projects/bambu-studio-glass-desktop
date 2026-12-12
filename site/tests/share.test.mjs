// Every built page carries a full sharing card: a real capture with its size and description.
// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');
const built = existsSync(join(dist, 'build.json'));
const meta = (html, attr, key) => { const m = html.match(new RegExp(`<meta ${attr}="${key.replace(/[.:]/g, '\\$&')}" content="([^"]*)"`)); return m && m[1]; };

test('every page names a real capture with its size, type and description', { skip: !built }, () => {
  const pages = JSON.parse(readFileSync(join(dist, 'build.json'), 'utf8')).pages;
  assert.ok(pages.length > 300);
  for (const p of pages) {
    const html = readFileSync(join(dist, p), 'utf8');
    const img = meta(html, 'property', 'og:image');
    assert.match(img, /^https:\/\/[^/]+\/[^"]+\.png$/, p);
    const file = img.split('/img/')[1];
    assert.ok(existsSync(join(dist, 'img', file)), `${p}: ${file}`);
    const png = readFileSync(join(dist, 'img', file));
    assert.equal(meta(html, 'property', 'og:image:width'), String(png.readUInt32BE(16)), p);
    assert.equal(meta(html, 'property', 'og:image:height'), String(png.readUInt32BE(20)), p);
    assert.equal(meta(html, 'property', 'og:image:type'), 'image/png', p);
    assert.ok(meta(html, 'property', 'og:image:alt').length > 20, p);
    assert.equal(meta(html, 'name', 'twitter:card'), 'summary_large_image', p);
    assert.equal(meta(html, 'name', 'twitter:image'), img, p);
    assert.equal(meta(html, 'name', 'twitter:title'), meta(html, 'property', 'og:title'), p);
    assert.equal(meta(html, 'name', 'twitter:description'), meta(html, 'property', 'og:description'), p);
    assert.ok(meta(html, 'property', 'og:description').length > 20, p);
  }
});
