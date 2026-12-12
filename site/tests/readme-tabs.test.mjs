// The README as short tabs: the split, the row of links on GitHub, and the README page.
// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { anchor, CLOSE, forWebsite, OPEN, splitReadme, stripTabRow, tabRow, tabRowStale, withTabRow } from '../readme-tabs.mjs';

const here = dirname(fileURLToPath(import.meta.url));
test('a Windows checkout keeps its tab row when updated and checked', () => {
  const current = withTabRow('# Glass\n\n## Prepare\n\nBody\n');
  const windows = current.replace(/\n/g, '\r\n');
  assert.equal(tabRowStale(windows), false);
  assert.equal(withTabRow(windows), current);
  assert.equal(tabRowStale(windows.replace('## Prepare', '## Slice')), true);
});
const SAMPLE = '# My app\n\nIntro words.\n\n## Build it\n\nRun it.\n\n```\n## not a heading\n```\n\n## Licence & terms\n\nAGPL.\n';

test('GitHub anchors drop punctuation and join words with hyphens', () => {
  assert.equal(anchor('Build it'), 'build-it');
  assert.equal(anchor('Licence & terms'), 'licence--terms');
  assert.equal(anchor('My app'), 'my-app');
});

test('the README splits into the opening part and one tab per section, leaving code alone', () => {
  const s = splitReadme(SAMPLE);
  assert.deepEqual(s.map((x) => [x.title, x.id]), [['Overview', 'my-app'], ['Build it', 'build-it'], ['Licence & terms', 'licence--terms']]);
  assert.match(s[1].md, /## not a heading/);
});

test('the tab row is written under the title, rewritten in place and never doubled', () => {
  assert.ok(tabRowStale(SAMPLE));
  const once = withTabRow(SAMPLE);
  assert.equal(withTabRow(once), once, 'writing it again changes nothing');
  assert.ok(!tabRowStale(once));
  assert.ok(once.startsWith(`# My app\n\n${OPEN}\n**Overview** · [Build it](#build-it) · [Licence & terms](#licence--terms)\n${CLOSE}\n\nIntro words.`));
  assert.equal(stripTabRow(once), SAMPLE);
  const renamed = once.replace('## Build it', '## Build');
  assert.ok(tabRowStale(renamed), 'a renamed section makes the row stale');
  assert.equal(tabRow(renamed), '**Overview** · [Build](#build) · [Licence & terms](#licence--terms)');
});

test('the website leaves out the captures of itself and keeps other pictures and tables', () => {
  const md = '# A\n\n![app](docs/screenshots/home.png)\n\n| x | y |\n| --- | --- |\n| 1 | 2 |\n\n## Website\n\nSee <https://example.invalid/site/>.\n\n![w](docs/screenshots/website/home-dark.png)\n\n<details>\n<summary>Phone</summary>\n\n| | |\n| --- | --- |\n| ![a](docs/screenshots/website/a.png) | ![b](docs/screenshots/website/b.png) |\n\n</details>\n\nAfter.\n';
  const w = forWebsite(md, 'https://example.invalid/readme');
  assert.equal(w.dropped, 3);
  assert.ok(!w.md.includes('docs/screenshots/website'));
  assert.ok(!/<\/?details>|<summary>/.test(w.md));
  assert.ok(w.md.includes('![app](docs/screenshots/home.png)'));
  assert.ok(w.md.includes('| --- | --- |\n| 1 | 2 |'), 'an ordinary table keeps its rule line');
  assert.ok(w.md.includes('[https://example.invalid/site/](https://example.invalid/site/)'));
  assert.equal(w.md.match(/captures of this website/g).length, 1);
  assert.ok(w.md.indexOf('captures of this website') < w.md.indexOf('After.'));
});

test('the repository README carries an up-to-date tab row', () => {
  const md = readFileSync(join(here, '..', '..', 'README.md'), 'utf8');
  assert.ok(!tabRowStale(md), 'run node site/readme-tabs.mjs');
});

test('the README page shows each section as a tab with its panel', { skip: !existsSync(join(here, '..', 'dist', 'readme.html')) }, () => {
  const md = readFileSync(join(here, '..', '..', 'README.md'), 'utf8');
  const page = readFileSync(join(here, '..', 'dist', 'readme.html'), 'utf8');
  const secs = splitReadme(stripTabRow(md));
  assert.match(page, /role="tablist"/);
  for (const [n, s] of secs.entries()) {
    assert.ok(page.includes(`role="tab" id="tab-${s.id}" aria-controls="${s.id}" aria-selected="${n === 0}"`), s.title);
    assert.ok(page.includes(`<section class="rdpanel prose" id="${s.id}" role="tabpanel" aria-labelledby="tab-${s.id}"`), s.title);
  }
  assert.ok(!/<section class="rdpanel[^>]*hidden/.test(page), 'every section shows without scripts');
  assert.ok(!page.includes('screenshots/website'), 'no capture of the website itself');
  assert.ok(!/&lt;https?:/.test(page), 'bare addresses become links');
  assert.match(readFileSync(join(here, '..', 'dist', 'docs.html'), 'utf8'), /href="readme.html"/);
  assert.match(readFileSync(join(here, '..', 'src', 'site.js'), 'utf8'), /\[data-tabset\]/);
});
