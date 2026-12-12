// The Process settings page: wired in, one line of help for every setting, and its buttons named.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const P = require('../ui/lib/prepare.js');

const UI = path.join(__dirname, '../ui');

test('every process setting has one line of help in plain words', () => {
  for (const def of P.SETTINGS) {
    const help = P.HELP[def.key];
    assert.ok(help && help.length > 10, `${def.key} has help`);
    assert.ok(!/\bfilament\b|\bAMS\b/i.test(help), `${def.key} says Ink`);
  }
  assert.deepStrictEqual(Object.keys(P.HELP).sort(), P.SETTINGS.map((d) => d.key).sort());
});

test('All process settings opens the page, and the page reads and changes Prepare\'s own values', () => {
  const html = fs.readFileSync(path.join(UI, 'index.html'), 'utf8');
  assert.match(html, /<section id="ws-process"/);
  assert.ok(html.indexOf('preparepanel.js') < html.indexOf('processpage.js'));
  const shell = fs.readFileSync(path.join(UI, 'shell.js'), 'utf8');
  assert.match(shell, /'process'/);
  const panel = fs.readFileSync(path.join(UI, 'preparepanel.js'), 'utf8');
  // The button opens every setting in Prepare's dock; with no dock it opens the page.
  assert.match(panel, /\$\('btn-all-settings'\)\.addEventListener\('click', \(\) => \(ui\.processDock \? ui\.processDock\.open\(\) : ui\.showWorkspace\('process'\)\)\)/);
  assert.match(panel, /ui\.prepareSettings = \{/);
  const page = fs.readFileSync(path.join(UI, 'processpage.js'), 'utf8');
  for (const id of ['ps-preset', 'ps-sections', 'ps-grid', 'ps-compare', 'ps-diffs', 'ps-back', 'ps-tab-']) assert.ok(page.includes(id), id);
  assert.match(page, /S\(\)\.change\(def\.key/);
  assert.match(page, /S\(\)\.reset\(def\.key\)/);
  assert.ok(!/\bfilament\b|\bAMS\b/i.test(page));
  // Every round button says what it does.
  for (const m of page.matchAll(/roundBtn\(\{[^)]*?\}, '([a-z]+)', ([^)]+)\)/g)) assert.ok(m[2].trim().length > 2, m[0]);
});

test('All process settings also shows every setting in Prepare\'s dock beside the 3D view, and the full page stays', () => {
  const html = fs.readFileSync(path.join(UI, 'index.html'), 'utf8');
  assert.ok(html.indexOf('processpage.js') < html.indexOf('processdock.js'), 'the dock loads after the page whose cards it shows');
  assert.match(html, /id="btn-all-settings"[^>]*aria-controls="prep-all"[^>]*aria-expanded="false"/);
  const page = fs.readFileSync(path.join(UI, 'processpage.js'), 'utf8');
  assert.match(page, /ui\.processCards = \{/);
  assert.match(page, /card: \(def, i\) => settingCard\(def, info\(\), i\)/, 'an opened setting is the page\'s own card');
  assert.match(page, /openPage: \(g, query\) =>/);
  const dock = fs.readFileSync(path.join(UI, 'processdock.js'), 'utf8');
  assert.match(dock, /^\/\/ SPDX-License-Identifier: AGPL-3\.0-only$/m);
  assert.match(dock, /const dockRoot = \$\('prep-settings'\)/, 'it lives in Prepare\'s right dock');
  // As the Prepare board draws it: a Properties head, two views, a preset, a search, a match count, rows by section.
  for (const t of ["'Properties'", "'Docked beside the 3D view'", "'What the dock shows'", "'Quick settings'", "'All process settings'", "'Search process settings'", 'settings in ${groups.length} sections', 'settings match', "'Changed from the process preset'", "'Default from the process preset'", "'No process setting matches this search.'"]) assert.ok(dock.includes(t), t);
  for (const id of ['prep-all', 'pd-preset', 'pd-back', 'pd-full', 'pd-list', 'pd-count']) assert.ok(dock.includes(`'${id}'`), id);
  assert.match(dock, /dataset: \{ g: 'cta' \}/, 'the button to the full page shines');
  assert.match(dock, /C\(\)\.openPage\(null, q\)/, 'the full page opens on the same search');
  assert.match(dock, /S\(\)\.onChange\(\(\) => \{ if \(open\) render\(\); \}\)/, 'values changed elsewhere show at once');
  assert.match(dock, /S\(\)\.chooseProcess\(presetSel\.value\)/);
  assert.match(dock, /e\.key !== 'Escape'/);
  assert.match(dock, /ui\.processDock = \{/);
  assert.ok(!/\bfilament\b|\bAMS\b/i.test(dock));
  const css = fs.readFileSync(path.join(UI, 'app.css'), 'utf8');
  assert.match(css, /\.g-prep-settings\.is-all \{ width: clamp\(/, 'the dock widens and the 3D view narrows but stays');
  assert.match(css, /\.g-prep-settings\.is-all > \.g-card:not\(\.g-pd\) \{ display: none; \}/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.g-prep-settings \{ transition: none; \}/);
  const plan = fs.readFileSync(path.join(__dirname, '..', '..', 'tools', 'screenshots', 'plan.cjs'), 'utf8');
  for (const name of ['prepare-all-settings', 'prepare-all-settings-edit', 'prepare-all-settings-search', 'process-settings']) assert.ok(plan.includes(`name: '${name}'`), name);
});
