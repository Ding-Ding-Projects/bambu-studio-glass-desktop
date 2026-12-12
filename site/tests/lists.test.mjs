import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');
const built = existsSync(join(dist, 'lists.js'));
const unq = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

test('select many calls nothing outside', () => {
  const src = readFileSync(join(here, '..', 'src', 'lists.js'), 'utf8');
  assert.ok(!/\b(?:fetch|importScripts|XMLHttpRequest|WebSocket|EventSource|sendBeacon|import)\s*\(/.test(src));
  new vm.Script(src);
});

for (const [file, pick, min] of [['features.html', 'features', 138], ['screens.html', 'screens', 100], ['changes.html', 'releases', 1], ['roadmap.html', 'roadmap', 150]]) {
  test(`${file} offers Select and Export the list, and every row can be picked and exported`, { skip: !built }, () => {
    const html = readFileSync(join(dist, file), 'utf8');
    if (pick === 'releases' && !html.includes('data-pick=')) return; // no release yet: nothing to pick
    assert.match(html, new RegExp(`data-pick="${pick}"`));
    for (const hook of ['data-pick-toggle', 'data-pick-all', 'data-selbar', 'data-pick-list', 'data-pick-act="export"', 'data-pick-act="links"', 'data-pick-act="md"', 'data-sel="page"', 'data-sel="invert"', 'data-sel="none"']) assert.ok(html.includes(hook), hook);
    for (const s of ['exports-core.js', 'activity.js', 'lists.js']) assert.ok(html.includes(`src="${s}?`), s);
    assert.ok(html.indexOf('src="activity.js?') < html.indexOf('src="lists.js?'), 'activity.js gives the shared parts first');
    const rows = [...html.matchAll(/<(?:a|article|li) [^>]*data-item[^>]*>/g)].map((m) => [m[0], (m[0].match(/ data-id="([^"]+)"/) || [])[1], (m[0].match(/ data-x="([^"]*)"/) || [])[1]]);
    assert.ok(rows.length >= min, `${rows.length} rows`);
    for (const r of rows) assert.ok(r[1] && r[2] !== undefined, `every row has an id and its export data: ${r[0].slice(0, 80)}`);
    const ids = rows.map((r) => r[1]);
    assert.equal(new Set(ids).size, ids.length, 'ids are unique');
    for (const r of rows) { const x = JSON.parse(unq(r[2])); assert.ok(x.url, `${r[1]} has a link`); }
    // every [data-item] row on the page can be picked
    assert.equal((html.match(/data-item/g) || []).length, rows.length);
  });
}

test('Activity keeps its own select many: the shared part is only switched on by a list page', () => {
  const src = readFileSync(join(here, '..', 'src', 'activity.js'), 'utf8');
  assert.match(src, /active = \(\) => true/);
  assert.match(src, /if \(!active\(\) \|\| !li/);
});
