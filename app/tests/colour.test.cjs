// SPDX-License-Identifier: AGPL-3.0-only
// The colour picker's notations: every notation written reads back as the same colour,
// names and short hex read, bad input is refused, and contrast and nearest Ink are right.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const C = require('../ui/lib/colour.js');

const close = (a, b, tol = 1) => ['r', 'g', 'b'].every((k) => Math.abs(a[k] - b[k]) <= tol);

test('each notation written reads back as the same colour', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let i = 0; i < 4000; i++) {
    const c = { r: Math.floor(rnd() * 256), g: Math.floor(rnd() * 256), b: Math.floor(rnd() * 256), a: 1 };
    for (const f of C.formats(c)) {
      const back = C.parse(f.value);
      assert.ok(back, `${f.id} ${f.value} did not read`);
      assert.ok(close(back, c), `${f.value} read as ${C.hex(back)}, not ${C.hex(c)}`);
    }
  }
});

test('the formats for Bambu Green match the usual values', () => {
  const f = Object.fromEntries(C.formats(C.parse('#00AE42')).map((x) => [x.id, x.value]));
  assert.strictEqual(f.hex, '#00AE42');
  assert.strictEqual(f.hex8, '#00AE42FF');
  assert.strictEqual(f.rgb, 'rgb(0 174 66)');
  assert.match(f.hsl, /^hsl\(142\.8 100% 34\.1%\)$/);
  assert.match(f.cmyk, /^cmyk\(100% 0% 62\.1% 31\.8%\)$/);
});

test('names, short hex, alpha and older comma forms read', () => {
  assert.strictEqual(C.hex(C.parse('rebeccapurple')), '#663399');
  assert.strictEqual(C.parse('RebeccaPurple').from, 'name');
  assert.strictEqual(C.hex(C.parse('#abc')), '#AABBCC');
  assert.strictEqual(C.hex(C.parse('00ae42')), '#00AE42');
  assert.strictEqual(C.parse('#00ae4280').a, 0.502);
  assert.strictEqual(C.parse('rgb(0 174 66 / 50%)').a, 0.5);
  assert.strictEqual(C.hex(C.parse('rgba(0, 174, 66, 0.5)')), '#00AE42');
  assert.strictEqual(C.hex(C.parse('hsl(120deg 100% 25%)')), '#008000');
  assert.strictEqual(C.hex(C.parse('hsl(0.5turn, 100%, 50%)')), '#00FFFF');
  assert.strictEqual(C.hex(C.parse('device-cmyk(0 1 1 0)')), '#FF0000');
  assert.strictEqual(C.nameOf(C.parse('#ff0000')), 'red');
});

test('what is not a colour is refused', () => {
  for (const t of ['', 'nope', '#12', '#ggg', 'rgb(1 2)', 'hsl(1 2 3 4 5)', 'rgb(a b c)', 'url(x)', 'rgb(1 2 3 / x)']) assert.strictEqual(C.parse(t), null, t);
});

test('an OKLCH outside sRGB maps to the nearest colour inside and keeps what was asked', () => {
  const c = C.parse('oklch(72% 0.3 30)');
  assert.strictEqual(c.inside, false);
  assert.deepStrictEqual(c.lch, { L: 0.72, C: 0.3, h: 30 });
  const back = C.toOklch(c);
  assert.ok(Math.abs(back.L - 0.72) < 0.01 && Math.abs(back.h - 30) < 2 && back.C < 0.3);
  assert.strictEqual(C.fromOklch({ L: 0.5, C: 0.05, h: 200 }).inside, true);
});

test('contrast follows the WCAG formula and picks the readable label colour', () => {
  assert.ok(Math.abs(C.contrast({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 }) - 21) < 1e-4);
  const r = C.readability(C.parse('#00AE42'));
  assert.strictEqual(r.best, 'black');
  assert.strictEqual(r.white.toFixed(1), '2.9');
  assert.strictEqual(r.black.toFixed(1), '7.1');
  assert.strictEqual(C.readability(C.parse('#042F56')).best, 'white');
});

test('the nearest Ink is the same colour when it is in the list', () => {
  const near = C.nearestInks(C.parse('#00AE42'));
  assert.strictEqual(near[0].hex, '#00AE42');
  assert.ok(near[0].diff < 0.01);
  assert.ok(near[2].diff >= near[1].diff);
  assert.strictEqual(C.nearestInks(C.parse('#B9F23A'), C.INKS.filter((i) => /TPU/.test(i.kind)), 1)[0].name, 'Neon Green');
});

test('HSV, HSL and HWB agree with each other', () => {
  for (const hex of ['#00AE42', '#663399', '#808080', '#FFFFFF', '#000000']) {
    const c = C.parse(hex);
    assert.ok(close(C.fromHsv(C.toHsv(c)), c, 0.01));
    assert.ok(close(C.fromHsl(C.toHsl(c)), c, 0.01));
    assert.ok(close(C.fromHwb(C.toHwb(c)), c, 0.01));
    assert.ok(close(C.fromLab(C.toLab(c)), c, 0.05));
    assert.ok(close(C.fromCmyk(C.toCmyk(c)), c, 0.01));
  }
});

test('the colour picker page is wired in', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const page = read('ui/colour.js');
  assert.ok(!/innerHTML/.test(page));
  assert.match(page, /dataset: \{ g: 'cta' \}/);
  assert.match(read('ui/index.html'), /id="ws-colour"[\s\S]*src="lib\/colour\.js"[\s\S]*src="colour\.js"/);
  assert.match(read('ui/shell.js'), /'colour'[,\]]/);
  assert.match(read('ui/preparepanel.js'), /setColour\(i, hex\)/);
});
