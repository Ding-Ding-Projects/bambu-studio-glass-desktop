// Tests for the newer-build banner: the keeper (sw.js) says when it has kept a new build, and pages
// from an older build offer to reload. Run with: node --test site/tests/
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { test } from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const src = (f) => readFileSync(join(here, '..', 'src', f), 'utf8');
const dist = join(here, '..', 'dist');
const built = existsSync(join(dist, 'sw.js'));

// The keeper with a pretend browser: a store of named caches and the open pages it tells.
function keeper(version, stores) {
  const told = [];
  const on = {};
  const cache = (name) => ({
    addAll: async (list) => { stores.set(name, new Set([...(stores.get(name) || []), ...list])); },
    keys: async () => [...(stores.get(name) || [])].map((p) => ({ url: `https://x.test/site/${p}` })),
    match: async () => null,
  });
  const box = {
    URL,
    self: { registration: { scope: 'https://x.test/site/' }, clients: { matchAll: async () => [{ postMessage: (m) => told.push(m) }], claim: async () => {} }, skipWaiting: async () => {}, addEventListener: (k, f) => { on[k] = f; } },
    caches: { keys: async () => [...stores.keys()], open: async (n) => { if (!stores.has(n)) stores.set(n, new Set()); return cache(n); }, delete: async (n) => stores.delete(n), match: async () => null },
    location: { origin: 'https://x.test' },
    navigator: { onLine: true },
    Response: class {},
  };
  const code = src('offline-sw.js').replace("'__VERSION__'", JSON.stringify(version)).replace('__KEEP__', JSON.stringify(['index.html', 'site.css']));
  vm.runInNewContext(code, box);
  const activate = async () => { let p; on.activate({ waitUntil: (x) => { p = x; } }); await p; };
  const ask = async (what) => { const got = []; let p; on.message({ data: { bsgOffline: what }, source: { postMessage: (m) => got.push(m) }, waitUntil: (x) => { p = x; } }); await p; return got; };
  return { told, activate, ask };
}

test('a new build tells every open page once its files are kept', async () => {
  const stores = new Map([['bsg-offline-old1-20261201000000', new Set(['index.html'])]]);
  const k = keeper('new2-20261213000000', stores);
  await k.activate();
  assert.deepEqual([...stores.keys()], ['bsg-offline-new2-20261213000000']);
  const last = k.told.at(-1);
  assert.equal(last.state, 'updated');
  assert.equal(last.version, 'new2-20261213000000');
  assert.equal(last.bsgOffline, true);
});

test('nothing kept means no news, and the same build says nothing new', async () => {
  const none = keeper('new2-20261213000000', new Map());
  await none.activate();
  assert.equal(none.told.length, 0);
  const same = keeper('new2-20261213000000', new Map([['bsg-offline-new2-20261213000000', new Set(['index.html'])]]));
  await same.activate();
  assert.equal(same.told.length, 0);
});

test('a page can ask which build is kept without the keeper counting bytes', async () => {
  const k = keeper('new2-20261213000000', new Map([['bsg-offline-new2-20261213000000', new Set(['index.html'])]]));
  const [a] = await k.ask('version');
  assert.equal(a.state, 'version');
  assert.equal(a.version, 'new2-20261213000000');
  assert.equal(a.kept, true);
  assert.equal(a.bytes, undefined);
});

test('the banner asks nothing of the network and offers Reload and Later', () => {
  const s = src('site.js');
  const part = s.slice(s.indexOf('a newer build of this website'), s.indexOf('window.BSG = Object.freeze'));
  assert.ok(part.length > 500);
  assert.ok(!/\b(?:fetch|importScripts|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*\(/.test(part));
  assert.match(part, /Reload to use it/);
  assert.match(part, /data-upd="later"/);
  assert.match(part, /bsg-update-notify/);
  assert.match(part, /bsgOffline: 'version'/);
  // the Settings page still ignores the light answers in its own status line
  const o = src('offline.js');
  assert.match(o, /m\.state === 'version'\) return;/);
  assert.match(o, /m\.state === 'updated'\) \{ ask\('state'\)/);
  assert.match(o, /reg\.update\(\)/);
});

test('every page carries the same build name as the keeper', { skip: !built }, () => {
  const v = readFileSync(join(dist, 'sw.js'), 'utf8').match(/const VERSION = "([^"]+)"/)[1];
  assert.match(v, /^[A-Za-z0-9]+-\d{14}$/);
  for (const p of ['index.html', 'settings.html', 'docs.html']) assert.ok(readFileSync(join(dist, p), 'utf8').includes(`data-build="${v}"`), p);
  const s = readFileSync(join(dist, 'settings.html'), 'utf8');
  assert.match(s, /data-update-notify/);
  assert.match(s, /data-update-check/);
});
