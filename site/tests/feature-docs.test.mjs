import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { featureDocs, mdText, staleFeatureDocs } from '../feature-docs.mjs';
import { STATES } from '../states.mjs';
import { inline, plain, render } from '../markdown.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const list = JSON.parse(readFileSync(join(here, '..', 'src', 'features.json'), 'utf8'));

test('the repository holds one Markdown article per feature, in step with the list', () => {
  assert.deepEqual(staleFeatureDocs(repo, list, STATES), []);
  const files = featureDocs(list, STATES);
  assert.equal(files.size, list.features.length + 1);
  for (const f of list.features) {
    const md = files.get(`${f.id}.md`);
    assert.ok(md.includes(`# ${mdText(f.title)}`), f.id);
    assert.ok(md.includes('## What it is') && md.includes('## On this website'), f.id);
    for (const [k, t] of [['set', 'Settings'], ['wrong', 'When it goes wrong'], ['privacy', 'Privacy'], ['checked', 'How it was checked']]) {
      assert.ok(md.includes(`## ${t}`), `${f.id} ${k}: every article has every part`);
      if (f[k]) assert.ok(md.includes(mdText(f[k])), `${f.id} ${k}: its own text is used`);
    }
    for (const r of f.rel || []) assert.ok(md.includes(`](${r}.md)`), `${f.id} links ${r}`);
  }
  const idx = files.get('README.md');
  for (const f of list.features) assert.ok(idx.includes(`](${f.id}.md)`), `index lists ${f.id}`);
});

test('a changed feature makes the articles stale, and a left-over file is reported', () => {
  const changed = structuredClone(list);
  changed.features[0].sum += ' More.';
  assert.deepEqual(staleFeatureDocs(repo, changed, STATES), [`${changed.features[0].id}.md`, 'README.md']);
  const fewer = structuredClone(list);
  const gone = fewer.features.pop();
  for (const f of fewer.features) f.rel = (f.rel || []).filter((r) => r !== gone.id);
  assert.ok(staleFeatureDocs(repo, fewer, STATES).includes(`${gone.id}.md`));
});

test('plain text stays plain in the Markdown: no heading, list, link, table cell or HTML', () => {
  const s = '# Not a heading <b>x</b> [a](b) *c* _d_ `e` | f';
  const out = render(mdText(s));
  assert.doesNotMatch(out.html, /<h1|<b>|<a |<strong|<code/);
  assert.equal(plain(mdText(s)), s);
  assert.match(render(mdText('- not a list')).html, /^<p>- not a list<\/p>/);
  assert.match(render(mdText('1. not a list')).html, /^<p>1\. not a list<\/p>/);
  assert.equal(inline('a \\*b\\* `c\\*`', (h) => ({ href: h })), 'a *b* <code>c\\*</code>');
});
