// Personal words behind a lock: the checks for the Settings section "Words behind a lock".
// The build reads the text of every page a signed-out visitor can open and keeps, in
// public-words.js, the list of words those pages use (with the first page each is on) and a
// Bloom filter of the word pairs. In the browser, each of your own words is checked against it:
// a word the website already uses says nothing about you; a word only you use must never reach a
// signed-out page, and the live scan of the open page proves it. Nothing is sent anywhere.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const g = typeof window !== 'undefined' ? window : globalThis;
  const WORD = /[\p{L}\p{N}_]+(?:['’-][\p{L}\p{N}_]+)*/gu;
  const tokens = (s) => (String(s || '').toLowerCase().match(WORD) || []);

  // FNV-1a over UTF-16 code units, two seeds for double hashing.
  function fnv(s, seed) {
    let h = seed >>> 0;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  const spots = (key, m, k) => {
    const a = fnv(key, 2166136261); const b = fnv(key, 0x9747b28c) | 1;
    const out = [];
    for (let i = 0; i < k; i++) out.push(((a + Math.imul(i, b)) >>> 0) % m);
    return out;
  };
  function bloomMake(keys, rate = 0.01) {
    const n = Math.max(1, keys.length);
    const m = Math.max(64, Math.ceil((-n * Math.log(rate)) / (Math.LN2 * Math.LN2)));
    const k = Math.max(1, Math.round((m / n) * Math.LN2));
    const bits = new Uint8Array(Math.ceil(m / 8));
    for (const key of keys) for (const p of spots(key, m, k)) bits[p >> 3] |= 1 << (p & 7);
    return { m, k, bits };
  }
  const bloomHas = (bf, key) => spots(key, bf.m, bf.k).every((p) => (bf.bits[p >> 3] >> (p & 7)) & 1);
  const toB64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
  const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  // pages: [{ file, title, text }]. Answers the plain object the build writes into public-words.js.
  function encodePublic(pages) {
    const first = new Map();
    const pairs = new Set();
    pages.forEach((p, n) => {
      const t = tokens(`${p.title} ${p.text}`);
      t.forEach((w, i) => { if (!first.has(w)) first.set(w, n); if (i) pairs.add(`${t[i - 1]} ${w}`); });
    });
    const words = [...first.keys()].sort();
    const bf = bloomMake([...pairs]);
    return {
      v: 1,
      pages: pages.map((p) => [p.file, p.title]),
      words: words.join('\n'),
      first: words.map((w) => first.get(w).toString(36)).join(','),
      pairs: { n: pairs.size, m: bf.m, k: bf.k, b: toB64(bf.bits) },
    };
  }
  function decodePublic(o) {
    if (!o || o.v !== 1 || typeof o.words !== 'string') throw new Error('the list of public words could not be read');
    const words = o.words ? o.words.split('\n') : [];
    const first = o.first ? o.first.split(',').map((x) => parseInt(x, 36)) : [];
    const at = new Map(words.map((w, i) => [w, first[i]]));
    const bf = { m: o.pairs.m, k: o.pairs.k, bits: fromB64(o.pairs.b) };
    return { pages: o.pages, at, bf, count: words.length };
  }
  // Is a phrase already in the website's own text? A single word is exact; a longer phrase needs
  // every word and every pair next to each other (pairs from the filter, about 1 in 100 wrongly yes).
  function findPublic(pub, phrase) {
    const t = tokens(phrase);
    if (!t.length) return { on: false, page: null, how: 'none' };
    if (!t.every((w) => pub.at.has(w))) return { on: false, page: null, how: t.length > 1 ? 'phrase' : 'word' };
    if (t.length === 1) return { on: true, page: pub.at.get(t[0]), how: 'word' };
    for (let i = 1; i < t.length; i++) if (!bloomHas(pub.bf, `${t[i - 1]} ${t[i]}`)) return { on: false, page: null, how: 'phrase' };
    return { on: true, page: null, how: 'phrase' };
  }
  // Each entry of a words file, with whether its own word is only yours.
  const classify = (pub, entries) => Object.entries(entries || {}).map(([plain, mine]) => {
    const same = tokens(plain).join(' ') === tokens(mine).join(' ');
    const f = same ? { on: true, page: null, how: 'same' } : findPublic(pub, mine);
    return { plain, mine, pub: f, onlyYours: !f.on };
  });
  // Every place in a text where one of the given words appears as a whole word or phrase.
  function scanText(text, words) {
    const hits = [];
    const list = [...new Set(words.filter((w) => tokens(w).length))];
    if (!list.length) return hits;
    const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${list.sort((a, b) => b.length - a.length).map(esc).join('|')})(?![\\p{L}\\p{N}_])`, 'giu');
    let m;
    while ((m = re.exec(text)) && hits.length < 50) hits.push({ word: m[0], at: m.index, near: text.slice(Math.max(0, m.index - 30), m.index + m[0].length + 30).replace(/\s+/g, ' ').trim() });
    return hits;
  }
  // The gate's verdict on a set of surfaces: [{ name, text }] scanned for the words only you use.
  function gate(surfaces, onlyYours) {
    const rows = surfaces.map((s) => ({ name: s.name, hits: scanText(s.text, onlyYours) }));
    const bad = rows.filter((r) => r.hits.length);
    return { state: bad.length ? 'blocked' : 'clear', rows, bad: bad.length };
  }

  g.BSG_WORDLOCK = Object.freeze({ tokens, fnv, bloomMake, bloomHas, encodePublic, decodePublic, findPublic, classify, scanText, gate, toB64, fromB64 });
})();
