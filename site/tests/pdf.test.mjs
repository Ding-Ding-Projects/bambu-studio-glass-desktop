// Tests for the phone-size PDF edition of the docs: its pages, contents, links and bookmarks, and the
// card on the Docs page that offers it.
// Run with: node --test site/tests/
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from '../build.mjs';
import { blocksFromHtml, checkPdf, encode, makePdf, PAGE, width } from '../pdf.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const FILE = 'bambu-studio-glass-docs-mobile.pdf';
let out;
let bytes;

before(async () => {
  out = await mkdtemp(join(tmpdir(), 'bsg-pdf-'));
  await build({ repo, out, release: { state: 'none', reason: 'No release has been published yet.' }, commit: '0123456789abcdef0123456789abcdef01234567', builtAt: '2026-12-12T08:00:00Z' });
  bytes = await readFile(join(out, FILE));
});
after(async () => { await rm(out, { recursive: true, force: true }); });

test('text is written in the PDF font encoding and measured with its widths', () => {
  assert.deepEqual([...encode('A é – “x” € → ✓')].map((c) => c.charCodeAt(0)), [65, 32, 0xe9, 32, 0x96, 32, 0x93, 120, 0x94, 32, 0x80, 32, 45, 62, 32, 118]);
  assert.equal(encode('漢字 ok'), ' ok', 'characters the font lacks are dropped, not drawn as boxes');
  assert.equal(width('iiii', 'H', 10), width('i', 'H', 10) * 4);
  assert.ok(width('WWW', 'H', 10) > width('iii', 'H', 10));
  assert.ok(width('Bold', 'B', 10) >= width('Bold', 'H', 10));
  assert.equal(width('abc', 'C', 10), 18);
});

test('HTML becomes headings, paragraphs, list items, code and tables, with links kept', () => {
  const b = blocksFromHtml('<h2 id="a">Start</h2><p>See <a href="#x">here</a> and <code>G28</code>.</p><ul><li>one</li></ul><pre><code>M104 S200</code></pre><table><tr><th>A</th></tr><tr><td>1</td></tr></table>', (h) => ({ dest: h }));
  assert.deepEqual(b.map((x) => x.t), ['h2', 'p', 'li', 'code', 'table']);
  assert.deepEqual(b[1].runs.find((r) => r.text === 'here').link, { dest: '#x' });
  assert.equal(b[1].runs.find((r) => r.text === 'G28').font, 'C');
  assert.equal(b[2].mark, '•');
  assert.deepEqual(b[4].rows.map((r) => r.head), [true, false]);
});

test('a small book lays out, links its contents and checks itself', () => {
  const parts = [{ title: 'Docs', items: [
    { kind: 'art', slug: 'one', title: 'First article', blocks: blocksFromHtml('<p>Hello <a href="#two">two</a>.</p><h2 id="s">A section</h2><p>' + 'Words go on. '.repeat(400) + '</p>', (h) => (h === '#two' ? { dest: 'art.two' } : null)) },
    { kind: 'art', slug: 'two', title: 'Second article', blocks: blocksFromHtml('<p>Back to <a href="#one">one</a> and <a href="https://example.org/">the web</a>.</p>', (h) => (h === '#one' ? { dest: 'art.one' } : { uri: h })) },
  ] }];
  const pdf = makePdf({ title: 'Tiny book', sub: 'For a test', version: '0.0.1', built: '2026-12-12 03:00 EST', url: 'https://example.org/', parts });
  const c = checkPdf(pdf.bytes);
  assert.ok(c.ok);
  assert.equal(c.size, `0 0 ${PAGE.w} ${PAGE.h}`);
  assert.equal(c.articles, 2);
  assert.ok(c.pages >= 4, 'the long article runs over more than one page');
  assert.equal(c.landed, c.internal);
  assert.equal(c.contentsLinks, 2);
  assert.ok(c.web >= 1);
  assert.equal(c.outline, 3);
});

test('the built PDF edition holds every article and feature, and every link inside it lands', async () => {
  const c = checkPdf(bytes);
  assert.ok(c.ok);
  assert.equal(String(bytes.subarray(0, 8)), '%PDF-1.7');
  assert.equal(c.size, `0 0 ${PAGE.w} ${PAGE.h}`);
  const built = JSON.parse(await readFile(join(out, 'build.json'), 'utf8'));
  assert.equal(c.features, built.pages.filter((p) => p.startsWith('features/')).length);
  assert.equal(c.articles, built.pages.filter((p) => p.startsWith('docs/')).length);
  assert.ok(c.articles >= 9);
  assert.equal(c.landed, c.internal);
  assert.ok(c.internal > 500);
  assert.equal(c.contentsLinks, c.articles + c.features);
  assert.ok(c.pages > 100 && c.pages < 400);
  const text = bytes.toString('latin1');
  assert.ok(!/\bAMS\b/.test(text));
});

test('the Docs page offers the PDF with its real size, pages and passed checks', async () => {
  const html = await readFile(join(out, 'docs.html'), 'utf8');
  assert.ok(html.includes(`href="${FILE}"`) && html.includes(' download'));
  const c = checkPdf(bytes);
  assert.ok(html.includes(`${c.pages} pages`));
  assert.ok(html.includes(`${Math.round(bytes.length / 1024)} KB`));
  const card = html.slice(html.indexOf('id="pdf"'), html.indexOf('</section>', html.indexOf('id="pdf"')));
  assert.equal((card.match(/class="chip ok[^"]*">Passed/g) || []).length, 6);
});
