// Structural checks for the narrow Device layout. Actual fit requires a browser layout pass.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (name) => fs.readFileSync(path.join(__dirname, '..', 'ui', name), 'utf8');
const css = read('mobile-devices.css');

test('Device keeps camera controls, temperature adjustment, Ink and the monitor in the vertical flow', () => {
  for (const selector of ['#card-camera .g-dv-hudrow', '#card-camera .g-dv-hud.is-br', '#device-detail .g-dv-step',
    '#dis-slots.g-ink-slots', '#device-panel .g-door-row', '#dv-fan', '#dv-speed-seg']) assert.ok(css.includes(selector), selector);
  assert.match(css, /#card-camera \.g-dv-hudrow\s*\{\s*position: static/);
  assert.match(css, /\.g-dv-light label\s*\{ display: inline-flex/);
  assert.match(css, /\.g-switch input\s*\{[^}]*height: 48px/);
  assert.match(css, /\.g-search-box input[^{}]*\{\s*min-height: 48px/);
  assert.doesNotMatch(css, /#(?:cam|dv|d|dis|dm|dc)-[\w-]+\s*\{[^}]*display:\s*none/);
});

test('the narrow farm preserves the table headers and has localized visual labels', () => {
  const farm = read('farm.js');
  const words = require('../ui/i18n/yue-HK.json').strings;
  const header = read('index.html').split('id="farm-table"')[1].split('</thead>')[0];
  for (const label of ['State', 'Job', 'Progress', 'Time left']) {
    assert.ok(header.includes('>' + label + '</th>'));
    assert.ok(farm.includes("field('" + label + "',"));
    assert.match(words[label], /[㐀-鿿]/);
  }
  assert.match(css, /#farm-rows tr\s*\{\s*display: grid/);
  assert.match(farm, /class: 'g-farm-field-label', 'aria-hidden': 'true'/);
  assert.doesNotMatch(farm, /class: 'g-farm-scene', 'aria-hidden': 'true'/);
  assert.match(css, /#farm-queue, #farm-q-list\s*\{[^}]*overflow: visible/);
});

test('Send keeps every Ink assignment, approval and Quick add control at narrow sizes', () => {
  assert.match(css, /grid-template-areas: 'swatch label status' 'arrow pick pick'/);
  assert.match(css, /\.g-sp-map \.g-combo\s*\{ grid-area: pick/);
  assert.match(css, /\.g-sp-opt\s*\{ height: auto/);
  assert.match(read('printer-form.css'), /#printer-form \.g-row\s*\{ grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(read('approved-devices.css'), /\.g-target-consent\s*\{[^}]*min-height: 48px/);
  assert.doesNotMatch(css, /\.g-sp-[\w-]+\s*\{[^}]*display:\s*none/);
});
