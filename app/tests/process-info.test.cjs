// The info button above each process setting: every setting has an explanation and a playground,
// the playground's sums are right, and the button is wired into the setting cards and Prepare.
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../ui/lib/prepare.js');
const G = require('../ui/lib/process-guide.js');

const ui = (f) => fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8');
const all = [...P.SETTINGS, P.STARTUP];

test('every process setting has an explanation, an example, steps and a playground', () => {
  for (const d of all) {
    const g = G.guideFor(d.key);
    assert.ok(g, d.key);
    assert.ok(g.what.length > 40 && g.example.length > 10 && g.steps.length >= 1, d.key);
    const want = d.kind === 'choice' ? 'choice' : d.kind === 'switch' ? 'switch' : 'number';
    assert.strictEqual(g.play.kind, want, d.key);
    if (want === 'choice') for (const c of d.choices) assert.ok(g.play.lines[c.value], `${d.key} ${c.value}`);
    for (const text of [g.what, g.example, ...g.steps]) assert.ok(!/\bAMS\b|filament/i.test(text), d.key);
  }
  assert.strictEqual(G.guideFor('not_a_setting'), null);
});

test('the playground starts on the project value, kept inside the setting\'s range', () => {
  const lh = all.find((d) => d.key === 'layer_height');
  assert.strictEqual(G.start(lh, '0.2'), 0.2);
  assert.strictEqual(G.start(lh, '5'), G.range(lh).max);
  assert.ok(G.range(lh).min >= lh.min && G.range(lh).max <= lh.max);
  const sup = all.find((d) => d.key === 'enable_support');
  assert.strictEqual(G.start(sup, '1'), true);
  assert.strictEqual(G.start(sup, '0'), false);
  const seam = all.find((d) => d.key === 'seam_position');
  assert.strictEqual(G.start(seam, 'back'), 'back');
  assert.strictEqual(G.start(seam, 'nowhere'), seam.choices[0].value);
});

test('the playground sums', () => {
  const d = (k) => all.find((x) => x.key === k);
  assert.strictEqual(G.result(d('layer_height'), 0.2), '100 layers for a 20 mm tall part');
  assert.strictEqual(G.result(d('layer_height'), 0.12), '167 layers for a 20 mm tall part');
  assert.strictEqual(G.result(d('wall_loops'), 3, { lineWidth: 0.42 }), 'Walls 1.26 mm thick with 0.42 mm lines');
  assert.strictEqual(G.result(d('top_shell_layers'), 5, { layerHeight: 0.2 }), '1 mm of solid top at 0.2 mm layers');
  assert.match(G.result(d('outer_wall_speed'), 200), /^1 m of outer wall takes 5 s at 200 mm\/s/);
  assert.strictEqual(G.result(d('brim_width'), 5, { lineWidth: 0.5 }), 'About 10 brim lines with 0.5 mm lines');
  assert.strictEqual(G.result(d('enable_support'), true), G.GUIDE.enable_support.play.on);
  assert.strictEqual(G.share(d('sparse_infill_density'), 50), 0.5);
  assert.strictEqual(G.share(d('enable_support'), false), 0);
});

test('the info button is wired into setting cards and Prepare, and the playground never saves', () => {
  const html = ui('index.html');
  assert.ok(html.indexOf('lib/process-guide.js') > html.indexOf('lib/prepare.js'));
  assert.ok(html.indexOf('src="processinfo.js"') > html.indexOf('src="processpage.js"'));
  assert.match(ui('processpage.js'), /ui\.processInfo \? ui\.processInfo\.button\(def\)/);
  const src = ui('processinfo.js');
  for (const key of ['layer_height', 'sparse_infill_density', 'wall_loops', 'enable_support']) assert.ok(src.includes(`'${key}'`), key);
  assert.ok(!/\.change\(|setPref|\.reset\(/.test(src), 'the playground must not write settings');
  assert.match(src, /Playground values live only in this panel/);
  assert.match(src, /owner\.focus\(\)/);
});
