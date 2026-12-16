// SPDX-License-Identifier: AGPL-3.0-only
// Device and First start follow their boards on wide windows, without losing any part.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ui = (f) => fs.readFileSync(path.join(__dirname, '../ui', f), 'utf8');

test('Device: a ring card per temperature, both nozzles on a two-toolhead printer, and a Connection card', () => {
  const html = ui('index.html');
  for (const part of ['left', 'nozzle', 'bed', 'chamber']) {
    assert.ok(html.includes(`id="dv-${part}-ring"`), `${part} ring`);
    assert.ok(html.includes(`id="dv-${part}-spark"`), `${part} line of the last ten minutes stays`);
  }
  for (const id of ['dv-left-down', 'dv-left-up', 'dv-left-tgt', 'dv-nozzle-down', 'dv-bed-up', 'dv-conn-line', 'dv-conn-where']) assert.ok(html.includes(`id="${id}"`), id);
  const js = ui('device.js');
  assert.match(js, /\$\('dv-t-left'\)\.hidden = !dual/);
  assert.match(js, /'Right nozzle' : 'Nozzle'/);
  const css = ui('app.css');
  assert.match(css, /body\[data-shell2\] \.g-dv-temps\.is-dual \{ grid-template-columns: repeat\(4/);
  assert.match(css, /body\[data-shell2\] \.g-dv-top\.is-conn \.g-dv-connhead \{ display: flex/);
  assert.match(css, /\.g-dv-ring \{ display: none; \}/, 'narrow windows keep the rows');
  // The page head's Pause takes the card's place on wide windows, so it shows once.
  assert.match(ui('pagehead.js'), /\{ sel: '#d-pause', moves: true/);
});

test('First start: a page inside the app on wide windows, every step and control kept', () => {
  const js = ui('firststart.js');
  assert.match(js, /function placeInShell\(\)/);
  assert.match(js, /overlay\.classList\.toggle\('is-inshell', fits\)/);
  assert.match(js, /window\.removeEventListener\('resize', placeInShell\)/);
  for (const id of ['fs-next', 'fs-quit']) assert.ok(js.includes(`id: '${id}'`), id);
  const css = ui('app.css');
  assert.match(css, /grid-template-areas: "crumb quit back next" "head quit back next" "steps steps meter meter" "body body body body" "hint hint hint hint"/);
  assert.match(css, /body\.g-fs-open \.g-main > \* \{ visibility: hidden; \}/);
  // The terms box is never ticked by the app.
  assert.doesNotMatch(js, /fs-accept[^\n]*checked = true/);
});
