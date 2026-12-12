// The wiki pages are made from the repository's docs and never fall behind them.
// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGES, staleWiki, wikiBody, wikiPages, wikiTarget } from '../wiki.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const byPath = new Map(PAGES.map((p) => [p.path, p.name]));
const RAW = 'https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/';
const GH = 'https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/';

test('a link to another page becomes its wiki link, keeping the part after #', () => {
  assert.equal(wikiTarget('../slicing/README.md', 'docs/building/README.md', byPath), 'Slicing');
  assert.equal(wikiTarget('destinations.md#where', 'docs/slicing/README.md', byPath), 'Slicing-elsewhere#where');
  assert.equal(wikiTarget('../../tools/build-assistant/README.md', 'docs/building/README.md', byPath), 'Build-assistant');
});

test('pictures point at the raw file, other files and folders at github.com', () => {
  assert.equal(wikiTarget('../screenshots/device.png', 'docs/printers/README.md', byPath), `${RAW}docs/screenshots/device.png`);
  assert.equal(wikiTarget('../NOTICE.md', 'door-monitor/README.md', byPath), `${GH}blob/main/NOTICE.md`);
  assert.equal(wikiTarget('../docs/screenshots/door-monitor', 'door-monitor/README.md', byPath, (p) => p === 'docs/screenshots/door-monitor'), `${GH}tree/main/docs/screenshots/door-monitor`);
  assert.equal(wikiTarget('../shots/a b.png', 'docs/x/README.md', byPath), `${RAW}docs/shots/a%20b.png`);
});

test('web addresses, anchors and paths outside the repository are left as they are', () => {
  for (const t of ['https://example.com/a', 'mailto:x@example.com', '#top', '//cdn.example/x']) assert.equal(wikiTarget(t, 'docs/a.md', byPath), t);
  assert.equal(wikiTarget('../../../../etc/passwd', 'docs/a.md', byPath), '../../../../etc/passwd');
});

test('links inside fenced code are not touched, links with code in their text are', () => {
  const md = 'See [`NOTICE.md`](../NOTICE.md).\n\n```\n[x](../NOTICE.md)\n```\n';
  const out = wikiBody(md, 'door-monitor/README.md', byPath);
  assert.match(out, /\[`NOTICE\.md`\]\(https:\/\/github\.com\/.+\/blob\/main\/NOTICE\.md\)/);
  assert.match(out, /```\n\[x\]\(\.\.\/NOTICE\.md\)\n```/);
});

test('a page whose file is missing is left out of the pages, Home and the sidebar', () => {
  const files = wikiPages((p) => (p === 'docs/building/README.md' ? '# Building\n' : null));
  assert.deepEqual([...files.keys()].sort(), ['Building.md', 'Home.md', 'README.md', '_Footer.md', '_Sidebar.md']);
  assert.ok(!files.get('_Sidebar.md').includes('Slicing'));
  assert.match(files.get('Home.md'), /\[\[Building\|Building\]\]/);
});

test('docs/wiki in the repository matches the files it is made from', () => {
  assert.deepEqual(staleWiki(repo), []);
});

test('the Docs page offers the wiki pages as a ZIP that holds every page', { skip: !existsSync(join(here, '..', 'dist', 'bambu-studio-glass-wiki.zip')) }, () => {
  const html = readFileSync(join(here, '..', 'dist', 'docs.html'), 'utf8');
  assert.match(html, /id="wiki"/);
  assert.match(html, /href="bambu-studio-glass-wiki\.zip" download/);
  const { unzip } = createRequire(import.meta.url)('../src/exports-core.js');
  const names = unzip(new Uint8Array(readFileSync(join(here, '..', 'dist', 'bambu-studio-glass-wiki.zip')))).map((f) => f.name).sort();
  assert.deepEqual(names, [...PAGES.map((p) => `wiki/${p.name}.md`), 'wiki/Home.md', 'wiki/_Footer.md', 'wiki/_Sidebar.md'].sort());
});
