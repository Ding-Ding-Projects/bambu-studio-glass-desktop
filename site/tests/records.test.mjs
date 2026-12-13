// Tests for the Discussion records page: records made from the repository's own history, one feature
// record per feature id, one pinned announcement, and a page that stores ideas only in the browser.
// Run with: node --test site/tests/
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');
const src = join(here, '..', 'src');
const built = existsSync(join(dist, 'records.html'));
const html = built ? readFileSync(join(dist, 'records.html'), 'utf8') : '';
const data = built ? JSON.parse(html.match(/<script type="application\/json" id="dr-data">([\s\S]*?)<\/script>/)[1]) : null;
const features = JSON.parse(readFileSync(join(src, 'features.json'), 'utf8')).features;

test('every feature in the catalogue has exactly one record, found by its id', { skip: !built && 'the website is not built' }, () => {
  const recs = data.recs.filter((r) => r.c === 3);
  assert.deepEqual(data.features.slice().sort(), features.map((f) => f.id).sort());
  assert.equal(recs.length, features.length);
  assert.equal(new Set(recs.map((r) => r.id)).size, recs.length, 'no feature is recorded twice');
  assert.equal(new Set(recs.map((r) => r.k)).size, recs.length, 'keys are unique');
  for (const r of recs) assert.ok(r.m.length >= 1 && r.h.includes(`${data.docs}/${r.id}.md`), r.id);
});

test('only the newest build announcement and the project welcome are pinned', { skip: !built && 'the website is not built' }, () => {
  const pins = data.recs.filter((r) => r.p);
  assert.deepEqual(pins.map((r) => r.p).sort(), ['app', 'owner']);
  const ann = data.recs.filter((r) => r.c === 1 && r.k.startsWith('rel-'));
  assert.ok(ann.length > 0 && ann.length <= 30);
  assert.equal(ann[0].p, 'app', 'the newest release carries the app pin');
  assert.ok(ann.every((r, n) => !n || r.u <= ann[n - 1].u), 'newest first');
  for (const r of ann) {
    assert.match(r.h, /\/releases\/tag\/v\d/);
    assert.ok(r.m.every((c) => /^https:\/\/github\.com\//.test(c[3])), 'every build comment links the exact commit or release');
  }
});

test('progress records follow the roadmap, one per section with something ticked', { skip: !built && 'the website is not built' }, () => {
  const prog = data.recs.filter((r) => r.c === 2);
  assert.ok(prog.length > 0);
  for (const r of prog) { assert.ok(r.m.length >= 1 && r.m.length <= 12); assert.ok(r.m.every((c) => c[1].startsWith('Milestone: '))); }
});

test('the page says plainly these are not GitHub Discussions, keeps ideas in the browser and calls nothing', { skip: !built && 'the website is not built' }, () => {
  assert.match(html, /They are not GitHub Discussions/);
  assert.match(html, /Kept in this browser only, as written\. Nothing is posted\./);
  assert.ok(!/<a [^>]*href="[^"]*\/discussions/.test(html), 'no link into a Discussions area');
  const js = readFileSync(join(src, 'records.js'), 'utf8');
  for (const bad of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'sendBeacon(', 'import(']) assert.ok(!js.includes(bad), bad);
  assert.equal((js.match(/localStorage\.setItem\(/g) || []).length, 1, 'one place writes the ideas');
  assert.match(js, /'bsg-ideas'/);
  for (const sel of ['data-dr-check', 'data-dr-build', 'data-dr-idea', 'data-dr-sort', 'data-cat="c4"']) assert.ok(html.includes(sel), sel);
});
