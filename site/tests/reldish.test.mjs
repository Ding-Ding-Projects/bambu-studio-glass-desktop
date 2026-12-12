// Each release on the Changes page shows the dish it is named after, from the dim sum cache.
// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');
const cache = join(here, '..', '.cache');

test('the dim sum fetch keeps a photo for every release the Changes page lists', () => {
  const src = readFileSync(join(here, '..', 'fetch-dimsum.mjs'), 'utf8');
  assert.match(src, /^const MAX = 30;/m);
});

test('every release with a cached dish shows it, hidden in School mode, loaded lazily from this website', { skip: !existsSync(join(dist, 'changes.html')) || !existsSync(join(cache, 'dimsum.json')) }, () => {
  const html = readFileSync(join(dist, 'changes.html'), 'utf8');
  const rel = JSON.parse(readFileSync(join(cache, 'release.json'), 'utf8'));
  const dishes = new Map(JSON.parse(readFileSync(join(cache, 'dimsum.json'), 'utf8')).dishes.map((d) => [d.url, d]));
  const want = (rel.history || []).filter((r) => r.photo && dishes.has(r.photo));
  const shown = html.match(/<a class="reldish" data-school-hide href="img\/dimsum\/[^"]+"[^>]*><img src="img\/dimsum\/[^"]+" width="480" height="480" alt="[^"]+" loading="lazy" decoding="async"><\/a>/g) || [];
  assert.equal(shown.length, want.length);
  for (const r of want) {
    const d = dishes.get(r.photo);
    assert.ok(html.includes(`img/dimsum/${d.file}`), d.file);
    assert.ok(existsSync(join(dist, 'img', 'dimsum', d.file)), d.file);
  }
  assert.ok(!/<img src="https?:/.test(html), 'no picture is loaded from another site');
});
