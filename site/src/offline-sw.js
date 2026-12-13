// Keeps this website's articles in the browser for reading with no connection.
// Nothing is kept until "Keep for reading offline" is turned on in Settings; until then this file
// is never even loaded. Only this website's own files are kept, never pictures of screens.
// The build fills in VERSION and KEEP. SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const VERSION = '__VERSION__';
const KEEP = __KEEP__;
const PREFIX = 'bsg-offline-';
const NAME = PREFIX + VERSION;
const SCOPE = new URL(self.registration.scope).pathname;
// paths that are kept, filled from the store when this worker starts
let kept = new Set();
const refresh = async () => {
  const names = (await caches.keys()).filter((n) => n.startsWith(PREFIX));
  const set = new Set();
  for (const n of names) for (const r of await (await caches.open(n)).keys()) set.add(new URL(r.url).pathname);
  kept = set;
  return names;
};
const ready = refresh();

const tell = async (msg) => { for (const c of await self.clients.matchAll({ includeUncontrolled: true })) c.postMessage(Object.assign({ bsgOffline: true }, msg)); };

// Puts every file in a new store, a few at a time, and says how far it got.
async function keepAll(name) {
  const c = await caches.open(name);
  const step = 12;
  for (let n = 0; n < KEEP.length; n += step) {
    await c.addAll(KEEP.slice(n, n + step));
    await tell({ state: 'keeping', done: Math.min(KEEP.length, n + step), of: KEEP.length });
  }
}

async function state() {
  const names = await refresh();
  const mine = names.includes(NAME);
  let bytes = 0;
  if (mine) {
    const c = await caches.open(NAME);
    for (const r of await c.keys()) { const res = await c.match(r); if (res) bytes += (await res.clone().arrayBuffer()).byteLength; }
  }
  return { state: names.length ? (mine ? 'kept' : 'old') : 'none', files: mine ? kept.size : 0, of: KEEP.length, bytes, version: VERSION };
}

self.addEventListener('install', (e) => { e.waitUntil(self.skipWaiting()); });

// A new build of the website: if the articles were kept, keep the new ones, then let the old go.
// If the new ones cannot be fetched now, the old ones stay.
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  const names = await ready;
  let fresh = false;
  if (names.length && !names.includes(NAME)) {
    try { await keepAll(NAME); for (const n of names) await caches.delete(n); fresh = true; } catch (err) { await caches.delete(NAME); }
  }
  await refresh();
  await self.clients.claim();
  // Every open page hears that this build is now kept; a page from an older build offers to reload.
  if (fresh) await tell({ state: 'updated', version: VERSION });
})()));

self.addEventListener('message', (e) => {
  const ask = e.data && e.data.bsgOffline;
  const answer = (msg) => e.source && e.source.postMessage(Object.assign({ bsgOffline: true }, msg));
  if (ask === 'keep') {
    e.waitUntil((async () => {
      try { await keepAll(NAME); for (const n of (await caches.keys())) if (n.startsWith(PREFIX) && n !== NAME) await caches.delete(n); answer(await state()); }
      catch (err) { await caches.delete(NAME); answer({ state: 'failed', reason: String(err && err.message || err) }); }
    })());
  } else if (ask === 'drop') {
    e.waitUntil((async () => { for (const n of (await caches.keys())) if (n.startsWith(PREFIX)) await caches.delete(n); answer(await state()); })());
  } else if (ask === 'version') {
    // a light answer for every page: which build is kept now, without counting bytes
    e.waitUntil((async () => { const names = await refresh(); answer({ state: 'version', version: VERSION, kept: names.includes(NAME) }); })());
  } else if (ask === 'state') {
    e.waitUntil((async () => answer(await state()))());
  }
});

const page = (path) => (path.endsWith('/') ? path + 'index.html' : path);
const NOTE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Not kept for reading offline</title><body style="font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;background:#111412;color:#e2e3dd"><h1 style="font-size:1.375rem">This page was not kept</h1><p>There is no connection, and this page is not among the ones kept for reading offline. Articles, features and the main pages are kept; screen pages and pictures are not.</p><p><a style="color:#7dd99a" href="${SCOPE}docs.html">Open the articles</a></p></body></html>`;

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || !url.pathname.startsWith(SCOPE)) return;
  const path = page(url.pathname);
  // With a connection, only kept files come from the store; everything else goes to the network as usual.
  if (navigator.onLine && !kept.has(path)) return;
  e.respondWith((async () => {
    await ready;
    const hit = await caches.match(url.origin + path, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') return new Response(NOTE, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    return new Response('', { status: 503, statusText: 'Not kept for reading offline' });
  })());
});
