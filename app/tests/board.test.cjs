// SPDX-License-Identifier: AGPL-3.0-only
// Project board: cards are read from ROADMAP.md with when each line was added and the commit that
// ticked it, a folder with no roadmap is refused, started cards are kept on this computer and dropped
// once their line is ticked, and the page sends nothing anywhere.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { readBoard, createStartStore } = require('../board.cjs');

const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' } });

test('cards come from ROADMAP.md, and a ticked line carries its commit as proof', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-pb-'));
  git(dir, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, 'ROADMAP.md'), '# Roadmap\n\n## Screens (stage 1)\n- [ ] Draw the **screens**\n- [ ] Build the screens\n\n## Engine\n- [ ] Pin the engine\n');
  git(dir, 'add', '.'); git(dir, 'commit', '-q', '-m', 'Roadmap');
  fs.writeFileSync(path.join(dir, 'ROADMAP.md'), '# Roadmap\n\n## Screens (stage 1)\n- [x] Draw the **screens**\n- [ ] Build the screens\n\n## Engine\n- [ ] Pin the engine\n');
  git(dir, 'commit', '-q', '-am', 'Tick the drawing');
  const sha = git(dir, 'rev-parse', 'HEAD').trim();
  const b = readBoard(dir);
  assert.deepStrictEqual(b.labels.map((l) => [l.label, l.n]), [['Screens', 2], ['Engine', 1]]);
  const drawn = b.cards.find((c) => c.text === 'Draw the screens');
  assert.strictEqual(drawn.done, true); assert.strictEqual(drawn.proof, sha);
  assert.ok(drawn.at > 0 && drawn.added > 0);
  assert.strictEqual(b.cards.filter((c) => !c.done).length, 2);
  assert.strictEqual(b.head, sha);
  assert.match(drawn.key, /^[0-9a-f]{12}$/);
  assert.throws(() => readBoard(fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-pb-none-'))), /no ROADMAP\.md/);
});

test('started cards are kept on this computer and dropped once they leave To do', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-pb-st-')), 'board-started.json');
  const s = createStartStore(file);
  assert.throws(() => s.start('not a key'), /not on the board/);
  s.start('aaaaaaaaaaaa', 1000); s.start('bbbbbbbbbbbb', 2000);
  assert.deepStrictEqual(s.list(new Set(['aaaaaaaaaaaa', 'bbbbbbbbbbbb'])), { aaaaaaaaaaaa: 1000, bbbbbbbbbbbb: 2000 });
  assert.deepStrictEqual(s.list(new Set(['bbbbbbbbbbbb'])), { bbbbbbbbbbbb: 2000 });
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { schemaVersion: 1, started: { bbbbbbbbbbbb: 2000 } });
  s.back('bbbbbbbbbbbb');
  assert.deepStrictEqual(s.list(), {});
});

test('the page sends nothing anywhere', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'ui', 'board.js'), 'utf8');
  assert.doesNotMatch(src, /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|https?:\/\//);
});
