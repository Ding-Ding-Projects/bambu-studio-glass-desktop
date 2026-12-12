// The list of required features in the desktop app (docs/app-features.md) names every feature
// board in design/screen-map once, with a known state, and says what is missing where it is partial.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const STATES = new Set(['Built', 'Part', 'Not yet', 'Website', 'Not for this app']);

function rows() {
  const md = fs.readFileSync(path.join(ROOT, 'docs', 'app-features.md'), 'utf8');
  return [...md.matchAll(/^\| .*\(`([a-z0-9-]+)`\) \| ([^|]+) \| (.*) \|$/gm)].map((m) => ({ id: m[1], state: m[2].trim(), note: m[3].trim() }));
}
const kebab = (name) => name.replace(/(?<!^)([A-Z])/g, '-$1').toLowerCase();

test('every feature board is in the app list once, with a known state', () => {
  const list = rows();
  const ids = list.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length, 'a feature is listed twice');
  const dir = path.join(ROOT, 'design', 'screen-map');
  const boards = fs.readdirSync(dir).filter((d) => d.startsWith('features-'))
    .flatMap((d) => fs.readdirSync(path.join(dir, d)).filter((f) => /^Feat.*\.dc\.html$/.test(f)).map((f) => kebab(f.slice(4, -8))));
  assert.ok(boards.length >= 136, `found ${boards.length} boards`);
  for (const b of boards) assert.ok(ids.includes(b), `${b} has a board but is not in docs/app-features.md`);
  for (const r of list) assert.ok(STATES.has(r.state), `${r.id}: unknown state ${r.state}`);
});

test('a partial, a built or a skipped feature says why', () => {
  for (const r of rows()) {
    if (r.state === 'Part' || r.state === 'Built' || r.state === 'Not for this app') assert.ok(r.note.length > 10, `${r.id} (${r.state}) needs a note`);
  }
});

test('the counts at the top match the rows', () => {
  const md = fs.readFileSync(path.join(ROOT, 'docs', 'app-features.md'), 'utf8');
  const list = rows();
  for (const s of STATES) {
    const m = md.match(new RegExp(`${s} (\\d+)[,.]`));
    assert.ok(m, `no count for ${s}`);
    assert.equal(Number(m[1]), list.filter((r) => r.state === s).length, `count for ${s}`);
  }
});
