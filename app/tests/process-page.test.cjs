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
  assert.match(panel, /\$\('btn-all-settings'\)\.addEventListener\('click', \(\) => ui\.showWorkspace\('process'\)\)/);
  assert.match(panel, /ui\.prepareSettings = \{/);
  const page = fs.readFileSync(path.join(UI, 'processpage.js'), 'utf8');
  for (const id of ['ps-preset', 'ps-sections', 'ps-grid', 'ps-compare', 'ps-diffs', 'ps-back', 'ps-tab-']) assert.ok(page.includes(id), id);
  assert.match(page, /S\(\)\.change\(def\.key/);
  assert.match(page, /S\(\)\.reset\(def\.key\)/);
  assert.ok(!/\bfilament\b|\bAMS\b/i.test(page));
  // Every round button says what it does.
  for (const m of page.matchAll(/roundBtn\(\{[^)]*?\}, '([a-z]+)', ([^)]+)\)/g)) assert.ok(m[2].trim().length > 2, m[0]);
});
