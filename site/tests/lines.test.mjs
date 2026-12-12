// Lines of code per release: counted with git at each release's commit when the website is built.
// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { countLines, grouped, kindOf, linesAt } from '../lines.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');

test('files are sorted into code languages, design boards, docs and data', () => {
  assert.deepEqual(kindOf('app/ui/app.js'), { group: 'code', lang: 'JavaScript' });
  assert.deepEqual(kindOf('site/build.mjs'), { group: 'code', lang: 'JavaScript' });
  assert.deepEqual(kindOf('engine/src/slice.cpp'), { group: 'code', lang: 'C and C++' });
  assert.deepEqual(kindOf('engine/include/a.hpp'), { group: 'code', lang: 'C and C++' });
  assert.deepEqual(kindOf('build.bat'), { group: 'code', lang: 'Scripts' });
  assert.deepEqual(kindOf('engine/CMakeLists.txt'), { group: 'code', lang: 'CMake' }, 'CMakeLists.txt is code, not a text doc');
  assert.equal(kindOf('design/screen-map/boards/home.js').group, 'design', 'board files are never counted as code');
  assert.equal(kindOf('docs/move-map.md').group, 'docs');
  assert.equal(kindOf('LICENSE').group, 'docs');
  assert.equal(kindOf('site/src/features.json').group, 'data');
  assert.equal(kindOf('.github/workflows/release.yml').group, 'data');
});

test('numstat text becomes totals, binary files are skipped and languages come largest first', () => {
  const c = countLines(['10\t0\tapp/a.js', '5\t0\tapp/a.css', '-\t-\tapp/logo.png', '7\t0\tsite/b.mjs', '100\t0\tdesign/x.js', '3\t0\tREADME.md', '2\t0\tp.json', 'junk line'].join('\n'));
  assert.equal(c.code, 22);
  assert.equal(c.files, 6);
  assert.deepEqual(c.groups, { code: 22, design: 100, docs: 3, data: 2, other: 0 });
  assert.deepEqual(c.langs, [['JavaScript', 17], ['CSS', 5]]);
  assert.deepEqual(countLines('').langs, []);
});

test('numbers are written with thousands separators', () => {
  assert.equal(grouped(70889), '70,889');
  assert.equal(grouped(999), '999');
  assert.equal(grouped(1234567), '1,234,567');
});

test('a commit git cannot read, or a value that is not a commit, gives no count', () => {
  assert.equal(linesAt(repo, 'not a commit; rm'), null);
  assert.equal(linesAt(repo, 'f'.repeat(40)), null);
  assert.equal(linesAt(repo, ''), null);
});

test('only a commit id is counted, and this repository at its own commit has code in it', () => {
  assert.equal(linesAt(repo, 'HEAD'), null, 'a ref name is refused');
  let head = '';
  try { head = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { return; }
  const c = linesAt(repo, head);
  assert.ok(c && c.code > 1000 && c.groups.design > 0, 'code and design boards are both found');
  assert.ok(c.langs.some(([lang]) => lang === 'JavaScript'));
});

test('the Changes and Download pages show each counted release with its languages and the change from the one before', { skip: !existsSync(join(here, '..', 'dist', 'changes.html')) || !existsSync(join(here, '..', '.cache', 'release.json')) }, () => {
  const rel = JSON.parse(readFileSync(join(here, '..', '.cache', 'release.json'), 'utf8'));
  const changes = readFileSync(join(here, '..', 'dist', 'changes.html'), 'utf8');
  const dl = readFileSync(join(here, '..', 'dist', 'download.html'), 'utf8');
  const shown = (changes.match(/data-lines data-code="\d+"/g) || []).length;
  assert.ok(shown <= 12, 'at most the twelve newest releases are counted');
  if (!shown) return;
  const newest = rel.history[0];
  const c = linesAt(repo, newest.commit);
  if (!c) return;
  assert.ok(changes.includes(`data-lines data-code="${c.code}"`));
  assert.ok(dl.includes(`data-lines data-code="${c.code}"`), 'the newest release on Download carries it too');
  assert.ok(changes.includes(`Lines of code: ${grouped(c.code)}`));
  for (const [lang] of c.langs) assert.ok(changes.includes(`<span class="tname">${lang.replace('&', '&amp;')}</span>`), lang);
  assert.match(changes, /(up|down) [\d,]+ from v|the same as v/);
});
