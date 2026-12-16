// Help: the articles carried in the app, the changelog made from the repository's history, the
// safe Markdown reader used by both and by release notes, and the window wiring.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const H = require('../help.cjs');
const MD = require('../ui/lib/markdown.js');

const docs = path.join(__dirname, '..', '..', 'docs');
const ui = (f) => fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8');
const line = (sha, date, subject, refs = '') => [sha.padEnd(40, '0'), date, subject, refs].join('\x1f');

test('Help lists the repository docs, each with a group, a title and its words', () => {
  const list = H.listArticles(docs);
  assert.ok(list.length > 50, `found ${list.length}`);
  assert.strictEqual(list[0].id, 'README.md');
  for (const a of list) {
    assert.ok(a.title && a.group, a.id);
    assert.ok(H.SOURCES.some((s) => s.group === a.group), a.group);
    assert.ok(!a.id.includes('..') && !path.isAbsolute(a.id), a.id);
  }
  const one = H.readArticle(docs, list[1].id);
  assert.ok(one.text.length > 0);
  assert.strictEqual(H.readArticle(docs, '../app/package.json'), null, 'only listed articles open');
  assert.strictEqual(H.readArticle(docs, 'screenshots/none.md'), null);
});

test('the packaged app carries exactly the folders Help lists', () => {
  const pkg = require('../package.json');
  const res = pkg.build.extraResources.find((r) => r.to === 'help');
  assert.ok(res, 'docs are packed as help');
  for (const s of H.SOURCES) {
    const want = s.path.endsWith('.md') ? s.path : `${s.path}/*.md`;
    assert.ok(res.filter.includes(want), `packed: ${want}`);
  }
  assert.strictEqual(res.filter.length, H.SOURCES.length);
  assert.ok(pkg.build.extraResources.some((r) => r.to === 'changelog.json'));
  assert.match(fs.readFileSync(path.join(__dirname, '..', '..', '.github', 'workflows', 'release.yml'), 'utf8'), /fetch-depth: 0/, 'the release build sees every tag');
});

test('the changelog groups commits by release tag, newest first, and sorts each change', () => {
  const log = [
    line('a1', '2026-12-01T10:00:00Z', 'Fix the slice button'),
    line('a2', '2026-12-01T11:00:00Z', 'Website: new home page', 'tag: v0.1.1-ci.1'),
    line('a3', '2026-12-02T10:00:00Z', 'Engine: full slicer'),
    line('a4', '2026-12-02T11:00:00Z', 'Add Help', 'HEAD -> main, tag: v0.1.2-ci.2, origin/main'),
    line('a5', '2026-12-03T09:00:00Z', 'Docs: HANDOFF'),
    'not a commit line',
  ].join('\n');
  const c = H.changelogFrom(log, { builtAt: '2026-12-03T10:00:00Z', commit: 'a5' });
  assert.deepStrictEqual(c.versions.map((v) => v.ver), ['Not released yet', '0.1.2', '0.1.1']);
  assert.strictEqual(c.versions[0].unreleased, true);
  assert.deepStrictEqual(c.versions[1].entries.map((e) => e.cat), ['App', 'Engine']);
  assert.deepStrictEqual(c.versions[2].entries.map((e) => e.text), ['Website: new home page', 'Fix the slice button']);
  assert.strictEqual(c.versions[2].entries[1].cat, 'Fix');
  assert.strictEqual(c.versions[1].entries[0].short, 'a400000');
  assert.strictEqual(c.builtAt, '2026-12-03T10:00:00Z');
  assert.strictEqual(H.kindOf('Door monitor: cards'), 'Door monitor');
  assert.strictEqual(H.kindOf('Boards: redraw'), 'Design');
  assert.strictEqual(H.kindOf('Release: sign'), 'Build');
  assert.strictEqual(H.kindOf('Comfort and focus'), 'App');
});

test('release notes are read from GitHub only when asked, and cut to size', async () => {
  let asked = '';
  const fake = async (url) => { asked = url; return { ok: true, json: async () => [{ id: 7, name: 'v1', tag_name: 'v1', body: 'x'.repeat(300000), author: { login: 'bot' }, published_at: '2026-12-01T00:00:00Z', prerelease: true }, { id: 8, tag_name: 'v0', body: null }] }; };
  const notes = await H.fetchNotes(fake);
  assert.match(asked, /^https:\/\/api\.github\.com\/repos\/Ding-Ding-Projects\/bambu-studio-glass-desktop\/releases/);
  assert.strictEqual(notes[0].kind, 'Pre-release notes');
  assert.ok(notes[0].body.length <= 200000);
  assert.strictEqual(notes[1].body, '', 'an empty note stays empty');
  await assert.rejects(H.fetchNotes(async () => ({ ok: false, status: 403, json: async () => ({}) })));
});

test('the Markdown reader never makes page code, and links stay safe', () => {
  const r = MD.parse([
    '# Title', '', 'Text with <script>alert(1)</script> and <b>bold</b>.', '',
    '[web](https://example.com) [bad](javascript:alert(1)) [file](file:///etc/passwd) [doc](printers/x1.md#wifi) [here](#title)', '',
    '![pic](https://example.com/a.png) :tada:', '', '<!-- a comment -->', '',
    '## Part two', '', '| a | b |', '|---|---|', '| 1 | **2** |', '', '```js', 'let x = 1 < 2;', '```', '', '- one', '  - two', '', '> quoted', '', '---',
  ].join('\n'), { from: 'README.md' });
  assert.strictEqual(r.title, 'Title');
  const text = JSON.stringify(r.blocks);
  assert.match(text, /<script>alert\(1\)<\/script>/, 'raw HTML stays as text');
  assert.ok(r.blocked.some((b) => b.kind === 'html'));
  assert.ok(r.blocked.some((b) => /javascript/.test(b.text)));
  assert.ok(r.blocked.some((b) => /file/.test(b.text)));
  assert.ok(r.blocked.some((b) => b.kind === 'picture'));
  const links = [];
  const walk = (x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') { if (x.t === 'link') links.push(x); Object.values(x).forEach(walk); } };
  walk(r.blocks);
  assert.deepStrictEqual(links.map((l) => l.kind), ['web', 'doc', 'anchor']);
  assert.strictEqual(links[0].href, 'https://example.com');
  assert.deepStrictEqual([links[1].doc, links[1].anchor], ['printers/x1.md', 'wifi']);
  assert.ok(!/comment/.test(text));
  assert.match(text, /🎉/);
  assert.doesNotMatch(JSON.stringify(MD.parse(':tada:', { emoji: false }).blocks), /🎉/);
  assert.deepStrictEqual(r.headings.map((h) => h.text), ['Part two']);
  assert.ok(r.blocks.some((b) => b.t === 'table' && b.rows.length === 1));
  assert.ok(r.blocks.some((b) => b.t === 'code' && b.lang === 'js' && b.v === 'let x = 1 < 2;'));
  assert.ok(r.blocks.some((b) => b.t === 'ul' && b.items[1].depth === 1));
  assert.ok(r.blocks.some((b) => b.t === 'quote') && r.blocks.some((b) => b.t === 'hr'));
});

test('every Help article reads without a fault', () => {
  for (const a of H.listArticles(docs)) {
    const r = MD.parse(H.readArticle(docs, a.id).text, { from: a.id });
    assert.ok(r.blocks.length > 0, a.id);
  }
});

test('the window wiring: workspace, scripts, commands and no page code from text', () => {
  const html = ui('index.html');
  assert.match(html, /<section id="ws-help" class="g-ws" role="tabpanel" aria-label="Help" hidden><\/section>/);
  assert.ok(html.indexOf('lib/markdown.js') < html.indexOf('"help.js"') && html.indexOf('"home.js"') < html.indexOf('"help.js"'));
  assert.match(ui('shell.js'), /'problems', 'help'[,\]]/);
  const js = ui('help.js');
  assert.match(js, /const Kit = window\.Kit;/, 'the house kit, as every page uses it');
  assert.doesNotMatch(js, /innerHTML|insertAdjacentHTML|outerHTML|document\.write|localStorage|console\.log/);
  for (const label of ['Open Help', 'What is new in this version', 'Release notes']) assert.ok(js.includes(`label: '${label}'`), label);
  assert.match(js, /No release in this range matches the search and change type\. Widen the dates or clear the search\./);
  assert.match(js, /No notes were provided with this release\./);
  const pre = fs.readFileSync(path.join(__dirname, '..', 'preload.cjs'), 'utf8');
  for (const ch of ['help:list', 'help:get', 'help:changelog', 'help:about', 'help:notes']) assert.ok(pre.includes(ch), ch);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8'), /registerHelpIpc\(/);
});

test('Home can hide the build commit: a General switch, on by default, and the line keeps it elsewhere', () => {
  const Prefs = require('../ui/lib/prefs.js');
  const row = Prefs.rowFor('homeCommit');
  assert.ok(row, 'the row is in Preferences');
  assert.strictEqual(row.type, 'switch');
  assert.strictEqual(row.default, true);
  assert.ok(Prefs.validate('homeCommit', false).ok);
  const src = ui('help.js');
  assert.match(src, /Hide the build commit/);
  assert.match(src, /Show the build commit/);
  assert.match(src, /Copy the version line/);
  assert.match(src, /ui\.settingToast\(on \?/, 'the change shows its own switch in a notice');
  assert.match(ui('app.css'), /\.g-prov > span\[hidden\] \{ display: none; \}/, 'the hidden chip really goes away');
});
