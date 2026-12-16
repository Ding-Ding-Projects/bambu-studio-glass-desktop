// Static checks on the window's page: everything it names exists, and the house rules hold.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ui = path.join(__dirname, '..', 'ui');
const html = fs.readFileSync(path.join(ui, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
const styles = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
const read = (rel) => fs.readFileSync(path.join(ui, rel), 'utf8');
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');

test('every script and stylesheet the page names is in the package', () => {
  assert.ok(scripts.length >= 8 && styles.length >= 2);
  for (const rel of scripts.concat(styles)) assert.ok(fs.existsSync(path.join(ui, rel)), `${rel} exists`);
  const order = (name) => scripts.indexOf(name);
  assert.ok(order('kit.js') < order('shell.js') && order('shell.js') < order('app.js'), 'the kit and the shell load before the screens');
  for (const lib of ['lib/match.js', 'lib/prefs.js', 'lib/recents.js', 'lib/firststart.js']) assert.ok(order(lib) >= 0 && order(lib) < order('kit.js'), `${lib} loads first`);
});

test('the page keeps its strict content rules and loads nothing from the network', () => {
  assert.ok(html.includes(`content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:"`));
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(html), 'no inline scripts');
  assert.ok(!/\bon[a-z]+="/.test(html), 'no inline event handlers');
  for (const rel of styles) assert.ok(!/url\(\s*['"]?(https?:)?\/\//.test(read(rel)), `${rel} has no network addresses`);
  // Links a person can click (the terms pages) are fine; anything the page would load by itself is not.
  assert.ok(!/<(?:script|link|img|source|iframe|video|audio)\b[^>]*\b(?:src|href)="(?:https?:)?\/\//.test(html), 'the page loads nothing from the network');
});

test('every id the scripts look up is on the page or made by a script', () => {
  const onPage = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  const made = new Set();
  const used = new Map();
  for (const rel of scripts) {
    const src = stripComments(read(rel));
    for (const m of src.matchAll(/\bid:\s*'([^']+)'/g)) made.add(m[1]);
    // The Prepare toolbar passes the first argument through to el('button', { id, ... }).
    if (rel === 'plate.js') {
      assert.match(src, /function viewButton\(id,[^{]+\{\s+const button = el\('button',\s*\{\s*id,/);
      for (const m of src.matchAll(/\bviewButton\('([\w-]+)'/g)) made.add(m[1]);
    }
    for (const m of src.matchAll(/(?:\$|getElementById)\(\s*'([A-Za-z][\w-]*)'\s*\)/g)) used.set(m[1], rel);
    for (const m of src.matchAll(/querySelector(?:All)?\(\s*'#([A-Za-z][\w-]*)/g)) used.set(m[1], rel);
  }
  const missing = [...used].filter(([id]) => !onPage.has(id) && !made.has(id)).map(([id, rel]) => `${rel}: #${id}`);
  assert.deepStrictEqual(missing, []);
  assert.ok(used.size > 40, 'the scripts were read');
});

test('every plain select on the page becomes the house dropdown', () => {
  const selects = [...html.matchAll(/<select\b[^>]*>/g)];
  assert.ok(selects.length >= 2);
  assert.ok(/Kit\.enhance\(document\)/.test(read('shell.js')), 'the shell upgrades the selects on the page');
  const kit = read('kit.js');
  assert.ok(/function enhance\b/.test(kit) && /function dropdown\b/.test(kit));
  // A script that makes its own select has to hand it to the house dropdown itself.
  for (const rel of scripts.filter((s) => s !== 'kit.js')) {
    const src = stripComments(read(rel));
    if (/el\(\s*'select'|createElement\(\s*'select'\s*\)/.test(src)) assert.ok(/Kit\.(dropdown|enhance)\(|\bdropdown\(/.test(src), `${rel} upgrades the select it makes`);
  }
});

test('every search field comes from the kit, so it always has the regex builder', () => {
  assert.ok(!/<input[^>]*type="search"/.test(html), 'the page has no hand-made search field');
  for (const rel of scripts.filter((s) => s !== 'kit.js')) {
    assert.ok(!/type:\s*'search'/.test(stripComments(read(rel))), `${rel} does not make its own search field`);
  }
  const kit = read('kit.js');
  assert.ok(/function search\b/.test(kit) && /BLOCKS/.test(kit));
});

test('the right-click menu always ends with the two house entries', () => {
  const shell = read('shell.js');
  const a = shell.indexOf("'Edit appearance'");
  const b = shell.indexOf("'Lock this element'");
  assert.ok(a > 0 && b > a);
});

test('interface text names the product, not the toolkit under it, and uses no long dashes', () => {
  const texts = [html.replace(/<!--[\s\S]*?-->/g, '')].concat(scripts.map((s) => stripComments(read(s))));
  for (const t of texts) {
    assert.ok(!/electron/i.test(t), 'the toolkit is not named');
    assert.ok(!/[—–]/.test(t), 'no long dashes');
  }
});

test('the bundled fonts ship with their licence texts', () => {
  const fonts = fs.readdirSync(path.join(ui, 'fonts'));
  assert.ok(fonts.some((f) => /^inter-.*\.woff2$/.test(f)) && fonts.includes('Inter-LICENSE.txt'));
  assert.ok(fonts.some((f) => /^manrope-.*\.woff2$/.test(f)) && fonts.includes('Manrope-LICENSE.txt'));
  const css = read('kit.css');
  for (const m of css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) {
    if (m[1].startsWith('data:')) continue;
    assert.ok(fs.existsSync(path.join(ui, m[1])), `${m[1]} exists`);
  }
});

test('the two-key confirmation never asks for a typed word: turn both keys, then slide all the way', () => {
  const kit = read('kit.js');
  const start = kit.indexOf('function confirmTwoKey');
  const body = kit.slice(start, kit.indexOf('function celebrateDanger', start));
  assert.ok(start > 0 && body.length > 500);
  assert.doesNotMatch(body, /type: 'text'|g-field|word:|\.word/, 'no text box and no word to type');
  assert.match(body, /type: 'range'/, 'the slide is the last step');
  assert.match(body, /\[1, 2\]\.map/, 'there are two keys to turn');
  assert.match(body, /range\.disabled = !armed\(\)/, 'the slide stays locked until both keys are turned');
  assert.match(body, /v >= 100[\s\S]*done\(true\)/, 'only the slide reaching the end goes ahead');
  const css = read('kit.css');
  for (const cls of ['.g-2k-key', '.g-2k-ring', '.g-2k-beam', '.g-2k-stamp', '.g-2k-fill', '.g-2k-stripes', '.g-2k-range', '.g-2k-burst']) assert.ok(css.includes(cls), `${cls} is styled`);
  assert.match(css, /calc\(var\(--p, 0\) \* 90px\)/, 'the glow grows with the slide');
  for (const rel of ['preferences.js', 'device.js', 'destinations.js', 'problems.js']) assert.doesNotMatch(read(rel), /confirmTwoKey\(\{[^}]*word:/s, `${rel} passes no word`);
});

test('a notice and a print each have their own right-click menu, Delete and Ctrl+C', () => {
  for (const [rel, copy, remove] of [['notices.js', 'copyText', 'removeOne'], ['printhistory.js', 'copyName', 'removeEntry']]) {
    const src = stripComments(read(rel));
    assert.ok(/oncontextmenu: \(ev\) => \{ ev\.preventDefault\(\);/.test(src), `${rel}: a row's own menu replaces the general one`);
    assert.ok(src.includes("'aria-keyshortcuts'"), `${rel}: rows name their keys`);
    assert.ok(src.includes("ev.key === 'Delete'") && src.includes(remove), `${rel}: Delete removes the row`);
    assert.ok(src.includes(copy) && src.includes('navigator.clipboard'), `${rel}: Ctrl+C copies`);
    assert.ok(/rowMenu: \(id, x = \d+, y = \d+\)/.test(src), `${rel}: the menu can be opened for a row by its id`);
    assert.ok(src.includes('api.restore') || src.includes('N.restore'), `${rel}: a removed row can be put back`);
  }
});
