// Tests for "Words behind a lock": the public word list the website ships, the check of a person's
// words against it, and the release gate that stops a word only they use from reaching a signed-out page.
// Run with: node --test site/tests/
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { test } from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');
const box = { btoa, atob, TextEncoder, TextDecoder, Uint8Array, JSON, Map, Set };
box.globalThis = box;
vm.runInNewContext(readFileSync(join(here, '..', 'src', 'wordlock-core.js'), 'utf8'), box);
const W = box.BSG_WORDLOCK;

const PAGES = [
  { file: 'index.html', title: 'Home', text: 'Send a print to your printer. Slice the plate first.' },
  { file: 'docs.html', title: 'Docs', text: 'The Ink Dispenser holds four spools of Ink.' },
];

test('tokens are whole words, lowercased, keeping inner apostrophes and hyphens', () => {
  assert.deepEqual([...W.tokens("Don't over-dry the Ink, OK?")], ["don't", 'over-dry', 'the', 'ink', 'ok']);
});

test('the public list round-trips and finds words and phrases', () => {
  const pub = W.decodePublic(JSON.parse(JSON.stringify(W.encodePublic(PAGES))));
  assert.equal(pub.pages.length, 2);
  const one = W.findPublic(pub, 'Plate');
  assert.equal(one.on, true);
  assert.equal(pub.pages[one.page][0], 'index.html');
  assert.equal(W.findPublic(pub, 'Bertha').on, false);
  assert.equal(W.findPublic(pub, 'ink dispenser').on, true);
  assert.equal(W.findPublic(pub, 'dispenser ink').on, false, 'a phrase needs its words side by side');
});

test('the pair filter never misses a phrase that is there', () => {
  const words = Array.from({ length: 400 }, (_, i) => `w${i}`);
  const pub = W.decodePublic(W.encodePublic([{ file: 'a.html', title: 'A', text: words.join(' ') }]));
  for (let i = 0; i < words.length - 1; i += 1) assert.equal(W.findPublic(pub, `${words[i]} ${words[i + 1]}`).on, true);
});

test('classify marks words only you use, and the same word on both sides as on the website', () => {
  const pub = W.decodePublic(W.encodePublic(PAGES));
  const rows = [...W.classify(pub, { printer: 'Bertha', plate: 'plate', Slice: 'Cook' })].map((r) => ({ ...r }));
  const by = Object.fromEntries(rows.map((r) => [r.plain, r]));
  assert.equal(by.printer.onlyYours, true);
  assert.equal(by.plate.onlyYours, false);
  assert.equal(by.Slice.onlyYours, true);
});

test('the scan matches whole words only, any case', () => {
  const hits = [...W.scanText('Bertha and BERTHA, not Berthas or SuperBertha.', ['bertha'])];
  assert.equal(hits.length, 2);
  assert.equal(hits[0].word, 'Bertha');
});

test('the gate blocks a surface with a word only you use and clears the rest', () => {
  const blocked = W.gate([{ name: 'Home', text: 'Send to Bertha' }, { name: 'Docs', text: 'Send to the printer' }], ['Bertha']);
  assert.equal(blocked.state, 'blocked');
  assert.equal(blocked.bad, 1);
  assert.equal(blocked.rows[0].hits[0].word, 'Bertha');
  assert.equal(W.gate([{ name: 'Docs', text: 'Send to the printer' }], ['Bertha']).state, 'clear');
  assert.equal(W.gate([{ name: 'Docs', text: 'anything' }], []).state, 'clear');
});

test('the built website ships the public word list and the lock in Settings', { skip: !existsSync(join(dist, 'settings.html')) }, () => {
  const pubJs = readFileSync(join(dist, 'public-words.js'), 'utf8');
  assert.match(pubJs, /^window\.BSG_PUBLIC=/);
  const b2 = { window: {} };
  vm.runInNewContext(pubJs, b2);
  const pub = W.decodePublic(b2.window.BSG_PUBLIC);
  assert.ok(pub.pages.length > 100, 'every page is in the list');
  assert.equal(W.findPublic(pub, 'Ink Dispenser').on, true);
  const html = readFileSync(join(dist, 'settings.html'), 'utf8');
  assert.match(html, /id="words-lock"/);
  assert.match(html, /wordlock-core\.js/);
  assert.match(html, /public-words\.js/);
  for (const k of ['data-wl-scan', 'data-wl-leak', 'data-wl-frame', 'data-wl-kind']) assert.ok(html.includes(k), k);
});
