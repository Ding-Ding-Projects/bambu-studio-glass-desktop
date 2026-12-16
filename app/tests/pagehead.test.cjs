// Page heads: each action names a button that the page really has, the script loads before the
// workspace tabs that use it, and the head shows on wide windows only.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', 'ui');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
const source = read('pagehead.js');
const everything = fs.readdirSync(dir).filter((f) => /\.(js|html)$/.test(f) && f !== 'pagehead.js').map(read).join('\n');

test('every page head action presses a button that exists, or calls the same thing a tile calls', () => {
  const actions = [...source.matchAll(/\{ (sel: '([^']+)'|label: '[^']+', icon: '[^']+',( primary: true,)? run:)/g)];
  assert.ok(actions.length >= 20, `found ${actions.length}`);
  for (const m of actions) {
    if (!m[2]) continue;
    const id = m[2].match(/#([a-z0-9-]+)/)[1];
    assert.ok(everything.includes(`id="${id}"`) || everything.includes(`id: '${id}'`) || everything.includes(`$('${id}')`) || everything.includes(`'${id}'`), `${id} is on a page`);
  }
  for (const words of ['Copy report', 'Change history']) assert.ok(everything.includes(words), words);
});

test('page heads cover the workspaces that have a design board, and load before the tabs', () => {
  for (const name of ['home', 'prepare', 'preview', 'device', 'farm', 'project', 'calib', 'process', 'melodies', 'melody', 'problems', 'preferences']) {
    assert.match(source, new RegExp(`\\n    ${name}: \\{ crumb:`), name);
  }
  const html = read('index.html');
  assert.ok(html.indexOf('src="pagehead.js"') > 0 && html.indexOf('src="pagehead.js"') < html.indexOf('src="workspacetabs.js"'));
  assert.match(read('workspacetabs.js'), /BsgPageHead\.make\(name, page\)/);
});

test('the head shows on wide, tall windows only, and a moved button hides only there', () => {
  const css = read('shell2.css');
  const at = css.indexOf('.g-phd { display: none; }');
  assert.ok(at > 0);
  const wide = css.slice(at, css.indexOf('@keyframes g2-rise'));
  assert.match(wide, /@media \(min-width: 1101px\) and \(min-height: 700px\)/);
  assert.match(wide, /:is\(\.is-phd-same, \.is-phd-moved\) \{ display: none; \}/);
  assert.match(wide, /prefers-reduced-motion/);
});
