// Tests for the project board: the roadmap in To do, In progress and Done, with the commit that
// ticked each done line as its proof.
// Run with: node --test site/tests/
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { parseRoadmap, roadmapTimes } from '../build.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');
const A = 'a'.repeat(40);
const C = 'c'.repeat(40);

test('the commit that ticked a line is its proof; a line ticked in an older format has none', () => {
  const log = `\u000010 ${A}\n+- [ ] Make the thing\n\u000020 ${C}\n-- [ ] Make the thing\n+- [x] Make the thing\n\u000030\n+- [x] Old style\n`;
  const T = roadmapTimes(log);
  assert.equal(T.ticked.get('Make the thing'), 20);
  assert.equal(T.proof.get('Make the thing'), C);
  assert.equal(T.added.get('Make the thing'), 10);
  assert.equal(T.proof.has('Old style'), false);
  assert.equal(T.last, 30);
});

test('the built board has every roadmap line once, in the right column, with proof on done cards', { skip: !existsSync(join(dist, 'board.html')) }, () => {
  const html = readFileSync(join(dist, 'board.html'), 'utf8');
  const road = parseRoadmap(readFileSync(join(here, '..', '..', 'ROADMAP.md'), 'utf8'));
  const col = (id) => {
    const s = html.indexOf(`data-col="${id}"`);
    const e = html.indexOf('</section>', s);
    return html.slice(s, e);
  };
  const n = (t, re) => (t.match(re) || []).length;
  assert.equal(n(col('todo'), /class="pbcard"/g), road.total - road.done);
  assert.equal(n(col('done'), /class="pbcard done"/g), road.done);
  assert.equal(n(col('doing'), /data-item/g), 0, 'In progress starts empty: starting is kept in the browser');
  assert.equal(n(col('todo'), /data-start/g), road.total - road.done, 'every To do card has Start');
  const proofs = [...col('done').matchAll(/href="https:\/\/github\.com\/[^"]+\/commit\/([0-9a-f]{40})"/g)];
  assert.ok(proofs.length > 0 && proofs.length <= road.done);
  const keys = [...html.matchAll(/data-key="([0-9a-f]{12})"/g)].map((m) => m[1]);
  assert.equal(new Set(keys).size, keys.length, 'each card has its own key');
  for (const k of ['data-pb-sim', 'data-pb-limit', 'How cards move', 'board.js']) assert.ok(html.includes(k), k);
  assert.match(readFileSync(join(dist, 'roadmap.html'), 'utf8'), /href="board\.html"/);
  const js = readFileSync(join(here, '..', 'src', 'board.js'), 'utf8');
  assert.doesNotMatch(js, /\b(fetch|import|XMLHttpRequest|WebSocket|sendBeacon)\s*\(/);
  assert.equal((js.match(/localStorage\.setItem\(/g) || []).length, 1);
});
