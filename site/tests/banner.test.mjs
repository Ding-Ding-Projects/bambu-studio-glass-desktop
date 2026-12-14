// README opens with the prompt banner: the first-line check, the apply step, the refusal above line 1,
// the outline and the safe preview.
// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const R = require('../src/banner-core.js');

test('the first-line check reads line 1 only', () => {
  assert.equal(R.check(R.SAMPLE).ok, true);
  assert.match(R.check('').reason, /empty/);
  assert.match(R.check('Hello\n# [Prompt edition](x.PROMPT.md)').reason, /not a heading/);
  assert.match(R.check('## [Prompt edition](x.PROMPT.md)').reason, /not level one/);
  assert.match(R.check('# Prompt edition').reason, /no link/);
  assert.match(R.check('# [Prompt edition](notes.md)').reason, /other than a PROMPT\.md/);
});

test("this project's own README carries no banner, as a slicer should", () => {
  const own = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
  const c = R.check(own);
  assert.equal(c.ok, false);
  assert.match(c.line, /^# Bambu Studio Glass/);
});

test('the apply step keeps the banner on line 1 and one fresh block right beneath it', () => {
  const moved = `Intro line\n${R.START}\n- old\n${R.END}\n\n# [Prompt edition: read this first](memory/RULES.PROMPT.md)\n\n## About\n`;
  const r = R.apply(moved, ['Ink', ' Ink ', '', 'Build plate']);
  assert.ok(r.ok && r.moved);
  assert.equal(r.replaced, 1);
  assert.equal(r.words, 2);
  const ls = R.lines(r.text);
  assert.ok(R.check(r.text).ok);
  assert.equal(ls[2], R.START);
  assert.deepEqual(ls.slice(3, 5), ['- Ink', '- Build plate']);
  assert.equal(ls[5], R.END);
  assert.equal(R.blocks(ls).length, 1);
  assert.ok(r.text.includes('Intro line'));
  assert.equal(R.apply(r.text, ['Ink', 'Build plate']).text, r.text, 'applying twice changes nothing');
  assert.equal(R.apply('# Plain\n', ['Ink']).ok, false);
});

test('nothing is ever put above the banner', () => {
  const r = R.insert(R.SAMPLE, 0, 'New notice for contributors');
  assert.equal(r.ok, false);
  assert.match(r.reason, /Refused/);
  const ok = R.insert(R.SAMPLE, 2, 'A note');
  assert.ok(ok.ok && R.check(ok.text).ok);
  assert.equal(R.lines(ok.text)[2], 'A note');
});

test('the outline and the preview', () => {
  const o = R.outline(R.SAMPLE);
  assert.deepEqual(o.map((x) => x.kind), ['Banner', 'Generated', 'Heading 2', 'Heading 2', 'Heading 2']);
  assert.equal(o[0].ln, 1);
  const html = R.render(`${R.SAMPLE}\n<script>alert(1)</script>\n[x](javascript:alert(1))`);
  assert.ok(!/<script|<a\b|href=/i.test(html));
  assert.match(html, /class="rbbanner"/);
  assert.match(html, /rbblock/);
});
