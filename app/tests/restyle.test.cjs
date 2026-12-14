// The appearance editor: a saved look can only ever write its own properties, a bad place or value
// is dropped, and the editor is wired into the right-click menu and Preferences.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const R = require('../ui/lib/restyle-core.js');
const Prefs = require('../ui/lib/prefs.js');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', '..', p), 'utf8');
const P = ['ws-prepare', ['div', 2], ['button', 1]];

test('a place is an id and then tags with their places, nothing else', () => {
  assert.ok(R.pathOk(P));
  assert.strictEqual(R.selector(P), '#ws-prepare > div:nth-of-type(2) > button:nth-of-type(1)');
  for (const bad of [[], ['1abc'], ['a b'], ['ok', ['div', 0]], ['ok', ['div', 1.5]], ['ok', ['di v', 1]], ['ok', ['div}', 1]], ['ok', 'div'],
    ['x;}body{', ['div', 1]], ['ok', ...Array.from({ length: 14 }, () => ['div', 1])]]) assert.ok(!R.pathOk(bad), JSON.stringify(bad));
});

test('each property takes only its own values', () => {
  assert.ok(R.valueOk('fill', 'accent'));
  assert.ok(R.valueOk('fill', '#a1b2c3'));
  assert.ok(!R.valueOk('fill', 'red; background: url(x)'));
  assert.ok(!R.valueOk('fill', '#A1B2C3'), 'colours are kept in small letters');
  assert.ok(R.valueOk('radius', 22));
  assert.ok(!R.valueOk('radius', 41));
  assert.ok(!R.valueOk('radius', '22'));
  assert.ok(R.valueOk('letterSpacing', 1.5));
  assert.ok(!R.valueOk('letterSpacing', 1.25));
  assert.ok(R.valueOk('easing', 'spring'));
  assert.ok(!R.valueOk('easing', 'cubic-bezier(0,0,0,0)'));
  assert.ok(!R.valueOk('position', 'fixed'), 'no property outside the list');
});

test('the style sheet is made from checked places and values only', () => {
  const looks = [
    { path: P, label: 'Slice plate button', states: { default: { fill: 'accent', radius: 22, size: 110 }, hover: { shadow: 'glow' } } },
    { path: ['bad id!'], label: 'x', states: { default: { fill: 'accent' } } },
    { path: ['ok'], label: 'y', states: { default: { fill: 'url(javascript:x)', zIndex: 9 } } },
  ];
  const css = R.css(looks);
  assert.match(css, /^#ws-prepare > div:nth-of-type\(2\) > button:nth-of-type\(1\) \{ background: var\(--acc\) !important; border-radius: 22px !important; zoom: 1\.1 !important; \}$/m);
  assert.match(css, /button:nth-of-type\(1\):hover \{ box-shadow: 0 0 0 3px var\(--sel\)/);
  assert.ok(!/bad id|javascript|z-index|#ok/.test(css));
  assert.strictEqual(css.split('\n').length, 2);
});

test('a damaged saved list keeps what is good, and the setting accepts only clean lists', () => {
  const good = [{ path: P, label: 'Slice plate button', states: { default: { fill: 'pink' } }, at: 5 }];
  assert.ok(R.looksOk(good));
  assert.ok(Prefs.validate('restyles', good).ok);
  const damaged = [...good, { path: P, label: 'twice', states: { default: { fill: 'blue' } } }, { path: ['a'], label: '<b>x</b>', states: { default: { fill: 'nope' }, hover: { radius: 4 }, weird: { radius: 4 } } }];
  assert.ok(!R.looksOk(damaged));
  assert.ok(!Prefs.validate('restyles', damaged).ok);
  const c = R.clean(damaged);
  assert.deepStrictEqual(c.map((l) => [l.label, l.states]), [['Slice plate button', { default: { fill: 'pink' } }], ['b x /b', { hover: { radius: 4 } }]]);
  assert.ok(R.looksOk(c));
  assert.deepStrictEqual(Prefs.defaults().restyles, []);
  assert.ok(!R.looksOk([{ path: P, label: 'x', states: {}, extra: 1 }]));
});

test('changes, putting back and pasting work on a copy of the list', () => {
  let l = R.setProp([], P, 'Slice plate button', 'default', 'fill', 'accent', 1);
  l = R.setProp(l, P, 'Slice plate button', 'hover', 'radius', 30, 2);
  assert.strictEqual(R.count(R.lookFor(l, P)), 2);
  assert.deepStrictEqual(R.setProp(l, P, 'x', 'default', 'fill', 'not a colour', 3), l, 'a bad value changes nothing');
  l = R.setProp(l, P, 'Slice plate button', 'hover', 'radius', undefined, 4);
  assert.deepStrictEqual(R.lookFor(l, P).states, { default: { fill: 'accent' } });
  const other = ['ws-home', ['h2', 1]];
  const pasted = R.paste(l, other, 'Home heading', R.lookFor(l, P).states, 5);
  assert.strictEqual(pasted.length, 2);
  assert.deepStrictEqual(R.putBack(pasted, P).map((x) => x.label), ['Home heading']);
  assert.deepStrictEqual(R.setProp(R.setProp([], P, 'a', 'default', 'fill', 'pink'), P, 'a', 'default', 'fill', undefined), [], 'a look with nothing left is dropped');
});

test('the editor is in the right-click menu, in Preferences and on the page', () => {
  const shell = read('app/ui/shell.js');
  assert.match(shell, /R \? R\.open\(e\.target\)/);
  assert.match(shell, /label: 'Paste style'/);
  assert.match(shell, /label: 'Appearance settings'/);
  const html = read('app/ui/index.html');
  assert.ok(html.indexOf('lib/restyle-core.js') < html.indexOf('lib/prefs.js'));
  assert.ok(html.indexOf('restyle.js"') > html.indexOf('shell.js"'));
  assert.match(read('app/ui/preferences.js'), /restyledParts\(\) \{ if \(ui\.restyle\) ui\.restyle\.manage\(\); \}/);
  const ui = read('app/ui/restyle.js');
  for (const t of ['Edit appearance', 'Live preview', 'Reset element', 'Copy style', 'Play the transition', 'With reduced motion this plays as a 150 ms crossfade.']) assert.ok(ui.includes(`'${t}'`), t);
  assert.match(ui, /Kit\.confirmTwoKey\(/, 'putting every part back takes two keys');
});
