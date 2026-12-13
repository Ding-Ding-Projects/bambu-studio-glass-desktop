// Tests for the single-file editions of the docs: one Markdown file and one HTML file with every
// article, links between articles turned into links inside the file, and checks that stop the build.
// Run with: node --test site/tests/
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { checkEditions, demote, HTML_FILE, makeEditions, MD_FILE } from '../editions.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');
const O = { gh: 'https://github.com/o/r', site: 'https://o.github.io/r/', title: 'T', sub: 'S.', made: 'Made now.', picture: (p) => (p.endsWith('.png') ? `https://o.github.io/r/img/${p.split('/').pop()}` : null),
  toc: [{ title: 'Docs', items: [{ anchor: 'art-a', title: 'A' }, { anchor: 'art-b', title: 'B' }] }] };
const SRC = [
  { path: 'docs/a/README.md', anchor: 'art-a', md: '# A\n\nSee [B](../b.md#part-two), [code](../../src/x.js), [the web](https://example.org) and [below](#tail).\n\n![shot](../screenshots/one.png)\n\n```\n# not a heading [x](y.md)\n```\n\n## Tail\n' },
  { path: 'docs/b.md', anchor: 'art-b', md: '# B\n\n## Part two\n\nBack to [A](a/).\n' },
];

test('headings move down one level, but not inside code blocks', () => {
  assert.equal(demote('# A\n```\n# keep\n```\n## B'), '## A\n```\n# keep\n```\n### B');
});

test('links between included files become links inside the file, everything else points outside', () => {
  const e = makeEditions(SRC, O);
  assert.ok(e.checks.ok, JSON.stringify(e.checks.rows));
  assert.match(e.md, /\[B\]\(#art-b\)/);
  assert.match(e.md, /\[code\]\(https:\/\/github\.com\/o\/r\/blob\/main\/src\/x\.js\)/);
  assert.match(e.md, /\[A\]\(#art-a\)/, 'a folder link finds its README');
  assert.match(e.md, /!\[shot\]\(https:\/\/o\.github\.io\/r\/img\/one\.png\)/);
  assert.match(e.md, /# not a heading \[x\]\(y\.md\)/, 'code blocks are left as written');
  assert.match(e.html, /href="#art-b-part-two"/);
  assert.match(e.html, /<h3 id="art-b-part-two">/, 'heading ids are kept apart by their article and moved down');
  assert.match(e.html, /href="#art-a-tail"/);
  assert.ok(!/<script/i.test(e.html));
  assert.ok(!/<img /.test(e.html) && /<a class="pic" href="https:\/\/o\.github\.io\/r\/img\/one\.png">Picture on the website: shot<\/a>/.test(e.html), 'pictures become links');
});

test('the checks catch a link that lands nowhere and a relative link left behind', () => {
  const bad = checkEditions('<a id="x"></a>\n[a](#y)\n[b](z.md)', '<section id="x"><a href="#q">q</a><img src="pic.png"></section>', [{ anchor: 'x' }]);
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.rows.map(([, ok]) => ok), [true, false, false, false, false]);
});

const built = existsSync(join(dist, 'editions', MD_FILE));
test('the built editions hold every docs article and every feature article', { skip: !built && 'the website is not built' }, () => {
  const md = readFileSync(join(dist, 'editions', MD_FILE), 'utf8');
  const html = readFileSync(join(dist, 'editions', HTML_FILE), 'utf8');
  const feats = JSON.parse(readFileSync(join(here, '..', 'src', 'features.json'), 'utf8')).features;
  for (const f of feats) { assert.ok(md.includes(`<a id="feat-${f.id}"></a>`), f.id); assert.ok(html.includes(`id="feat-${f.id}"`), f.id); }
  assert.ok(md.includes('<a id="art-building"></a>') && md.includes('<a id="art-agents"></a>'));
  const c = checkEditions(md, html, [...md.matchAll(/<a id="([^"]+)"><\/a>/g)].map((m) => ({ anchor: m[1] })));
  assert.ok(c.ok, JSON.stringify(c.rows));
  const docs = readFileSync(join(dist, 'docs.html'), 'utf8');
  assert.match(docs, /id="single-file"/);
  assert.ok(docs.includes(`href="editions/${MD_FILE}" download`) && docs.includes(`href="editions/${HTML_FILE}"`));
});
