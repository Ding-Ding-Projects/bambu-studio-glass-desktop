import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');
const built = existsSync(join(dist, 'sw.js'));

test('the keeper calls nothing outside and never fetches by itself', () => {
  for (const f of ['offline-sw.js', 'offline.js']) {
    const src = readFileSync(join(here, '..', 'src', f), 'utf8');
    assert.ok(!/\b(?:fetch|importScripts|XMLHttpRequest|WebSocket|EventSource|sendBeacon|import)\s*\(/.test(src), f);
    assert.ok(!/https?:\/\//.test(src.replace(/^\/\/.*$/gm, '')), `${f} names no address`);
  }
});

test('the keeper keeps articles, features and main pages, never screens, boards or pictures', { skip: !built }, () => {
  const sw = readFileSync(join(dist, 'sw.js'), 'utf8');
  assert.ok(!sw.includes('__VERSION__') && !sw.includes('__KEEP__'));
  const keep = JSON.parse(sw.match(/const KEEP = (\[.*\]);/)[1]);
  const build = JSON.parse(readFileSync(join(dist, 'build.json'), 'utf8'));
  for (const p of build.pages) {
    if (p.startsWith('screens/') || p.startsWith('boards/') || p === '404.html') assert.ok(!keep.includes(p), `${p} is not kept`);
    else assert.ok(keep.includes(p), `${p} is kept`);
  }
  assert.ok(!keep.some((f) => f.startsWith('img/')));
  for (const f of keep) assert.ok(existsSync(join(dist, f)), `${f} exists`);
  assert.equal(new Set(keep).size, keep.length);
  assert.ok(keep.includes('offline.js') && keep.includes('site.css') && keep.some((f) => f.endsWith('.pdf')));
  // it parses as a script
  new vm.Script(sw);
});

test('Settings offers Read offline, off until it is turned on', { skip: !built }, () => {
  const html = readFileSync(join(dist, 'settings.html'), 'utf8');
  assert.match(html, /id="offline"/);
  assert.match(html, /data-offline-switch[^>]*>|aria-checked="false"[^>]*data-offline-switch/);
  assert.ok(!html.includes('__OFFLINE_'));
  assert.match(html, /\(\d+ files, about \d+\.\d MB\)/);
  assert.match(html, /offline\.js\?v=/);
  for (const p of ['index.html', 'docs.html', 'features.html']) assert.ok(!readFileSync(join(dist, p), 'utf8').includes('offline.js'), `${p} does not load the switch`);
});
