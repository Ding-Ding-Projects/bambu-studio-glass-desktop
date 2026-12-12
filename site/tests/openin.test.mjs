// "Open in your editor": every document on the Docs page offers plain links that open its source in an editor,
// and the website itself starts nothing on this computer.
// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');
const built = existsSync(join(dist, 'docs', 'building.html'));
const menus = (html) => [...html.matchAll(/<div class="openin" data-openin>([\s\S]*?)<\/div>\s*<\/div>/g)].map((m) => m[1]);

test('every built document has one editor menu beside its source', { skip: !built }, () => {
  const files = readdirSync(join(dist, 'docs')).filter((f) => f.endsWith('.html'));
  assert.ok(files.length > 5);
  for (const f of files) {
    const html = readFileSync(join(dist, 'docs', f), 'utf8');
    const src = html.match(/Source: <a href="https:\/\/github\.com\/([^"]+)\/blob\/main\/([^"]+)"/);
    assert.ok(src, `${f} names its source`);
    const found = menus(html);
    assert.equal(found.length, 1, `${f} has one menu`);
    const [, repo, path] = src;
    const m = found[0];
    assert.ok(m.includes(`href="https://vscode.dev/github/${repo}/blob/main/${path}"`), `${f} opens in vscode.dev`);
    assert.ok(m.includes(`href="https://github.dev/${repo}/blob/main/${path}"`), `${f} opens in github.dev`);
    assert.ok(m.includes(`href="https://github.com/${repo}/edit/main/${path}"`), `${f} can be changed on GitHub`);
    assert.ok(m.includes(`data-copy="git clone https://github.com/${repo}.git"`), `${f} copies the clone command`);
  }
});

test('the Docs index opens the whole project, with no single-file edit', { skip: !built }, () => {
  const html = readFileSync(join(dist, 'docs.html'), 'utf8');
  const [m] = menus(html);
  assert.ok(m, 'the index has a menu');
  assert.match(m, /href="https:\/\/vscode\.dev\/github\/[^/"]+\/[^/"]+"/);
  assert.doesNotMatch(m, /\/edit\/main\//);
});

test('menu items are links to https or VS Code only, and every one carries an icon', { skip: !built }, () => {
  for (const f of ['docs.html', join('docs', 'building.html')]) {
    for (const m of menus(readFileSync(join(dist, f), 'utf8'))) {
      for (const [, href] of m.matchAll(/href="([^"]+)"/g)) assert.match(href, /^(https:\/\/|vscode:\/\/vscode\.git\/clone\?url=https%3A%2F%2Fgithub\.com%2F)/);
      for (const item of m.split('role="menuitem"').slice(1)) assert.ok(item.slice(0, 400).includes('<svg'), 'each item has an icon');
      assert.match(m, /<button type="button" class="btn tone" aria-haspopup="menu" aria-expanded="false" data-openin-btn><svg/);
    }
  }
});

test('the script opens, closes and remembers the menu without sending anything', () => {
  const js = readFileSync(join(here, '..', 'src', 'site.js'), 'utf8');
  const at = js.indexOf('[data-openin]');
  assert.ok(at > 0);
  const part = js.slice(at, at + 3500);
  for (const word of ["'Escape'", "'ArrowDown'", "'ArrowUp'", 'aria-expanded', "'bsg-editor'".slice(1, -1), 'Last used']) assert.ok(part.includes(word) || js.includes(word), word);
  assert.doesNotMatch(part, /fetch\(|XMLHttpRequest|sendBeacon|window\.open\(/);
});
