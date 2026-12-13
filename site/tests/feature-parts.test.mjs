// Every feature article has all five parts, and the app part comes from the app's own record.
// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PART_KEYS, appRecord, featureParts, repoAppRecord } from '../feature-docs.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const list = JSON.parse(readFileSync(join(here, '..', 'src', 'features.json'), 'utf8'));

test('the app record is read row by row, with its state and note', () => {
  const rows = appRecord([
    '| Feature | In the app | Note |', '| --- | --- | --- |',
    '| Dim sum (`dim-sum`) | Not yet |  |',
    '| Words file (`personal-vocabulary`) | Built | Kept in `app/ui/words.js`. |',
    '| Odd (`odd`) | Maybe | not a state |',
  ].join('\n'));
  assert.deepEqual([...rows.keys()], ['dim-sum', 'personal-vocabulary']);
  assert.deepEqual(rows.get('personal-vocabulary'), { state: 'Built', note: 'Kept in app/ui/words.js.' });
  assert.equal(rows.get('dim-sum').note, '');
});

test('every feature has a row in docs/app-features.md', () => {
  const rows = repoAppRecord(repo);
  assert.deepEqual(list.features.filter((f) => !rows.has(f.id)).map((f) => f.id), []);
});

test('a feature\'s own text wins; where it has none, the part says what is true for its state', () => {
  const row = { state: 'Part', note: 'Half of it.' };
  const own = featureParts({ state: 'here', app: 'A', set: 'B', wrong: 'C', privacy: 'D', checked: 'E' }, row);
  assert.deepEqual(own, { app: 'A', set: 'B', wrong: 'C', privacy: 'D', checked: 'E' });
  const described = featureParts({ state: 'article' }, row);
  assert.match(described.app, /Partly built in the app\. Half of it\./);
  for (const k of ['set', 'wrong', 'privacy', 'checked']) assert.match(described[k], /^Nothing of it runs on this website/);
  const working = featureParts({ state: 'here' }, { state: 'Website', note: '' });
  assert.match(working.app, /A feature of the website, not of the app\.$/);
  assert.match(working.privacy, /no analytics/);
});

test('every Markdown feature article has all five parts', () => {
  for (const f of list.features) {
    const md = readFileSync(join(repo, 'docs', 'features', `${f.id}.md`), 'utf8').replace(/\r\n/g, '\n');
    for (const [, t] of PART_KEYS) assert.ok(md.includes(`\n## ${t}\n`), `${f.id} lacks ${t}`);
  }
});

test('every feature page on the website has all five parts', { skip: !existsSync(join(here, '..', 'dist', 'features')) }, () => {
  for (const f of list.features) {
    const html = readFileSync(join(here, '..', 'dist', 'features', `${f.id}.html`), 'utf8');
    for (const id of ['app', 'settings', 'wrong', 'privacy', 'checked']) assert.ok(html.includes(`<h2 id="${id}">`), `${f.id} lacks ${id}`);
  }
});
