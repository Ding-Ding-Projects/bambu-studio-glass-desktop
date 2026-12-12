// The hand-off record and the closeout prompt are articles on the Docs page, and every code block has a Copy button.
// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');

test('the build lists HANDOFF.md and CLOSEOUT_PROMPT.md as articles', () => {
  const src = readFileSync(join(here, '..', 'build.mjs'), 'utf8');
  assert.match(src, /slug: 'handoff', path: 'HANDOFF\.md'/);
  assert.match(src, /slug: 'closeout', path: 'CLOSEOUT_PROMPT\.md'/);
});

test('every code block in an article gets a Copy button with an icon and a name', () => {
  const js = readFileSync(join(here, '..', 'src', 'site.js'), 'utf8');
  assert.match(js, /\.reader pre/);
  assert.match(js, /precopy/);
  assert.match(js, /aria-label', 'Copy this block'|aria-label="Copy this block"|'Copy this block'/);
  const at = js.indexOf('precopy');
  assert.ok(js.slice(at, at + 200).includes("icon('copy'"), 'the Copy button carries an icon');
  if (existsSync(join(dist, 'icons.js'))) assert.match(readFileSync(join(dist, 'icons.js'), 'utf8'), /"copy":/, 'the copy icon is drawn');
});

test('both articles are built and linked from the Features pages', { skip: !existsSync(join(dist, 'docs', 'handoff.html')) }, () => {
  for (const name of ['handoff', 'closeout']) {
    const html = readFileSync(join(dist, 'docs', `${name}.html`), 'utf8');
    assert.match(html, /class="card reader"/);
  }
  assert.match(readFileSync(join(dist, 'docs', 'closeout.html'), 'utf8'), /<pre/);
  const feats = JSON.parse(readFileSync(join(here, '..', 'src', 'features.json'), 'utf8'));
  const list = Array.isArray(feats) ? feats : feats.features;
  for (const id of ['handoff-record', 'closeout-prompt']) {
    const f = list.find((x) => x.id === id);
    assert.equal(f.state, 'here', id);
    assert.ok(existsSync(join(dist, f.link)), f.link);
  }
});
