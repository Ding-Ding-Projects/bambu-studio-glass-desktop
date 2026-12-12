// The one-press accessibility menu: the button on every page, the five choices it draws,
// the key that opens it, and the two new looks (underlined links, a strong focus ring).
// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const src = (f) => readFileSync(join(here, '..', 'src', f), 'utf8');
const dist = join(here, '..', 'dist');
const built = existsSync(join(dist, 'index.html'));

test('the menu is drawn by site.js with its five choices, Read aloud and Put these back', () => {
  const js = src('site.js');
  new vm.Script(js);
  assert.match(js, /const DEFAULTS = \{[^}]*links: 'auto', focus: 'regular' \}/);
  for (const [key, values] of [['text', ['regular', 'large', 'larger']], ['glass', ['regular', 'soft', 'strong']], ['motion', ['device', 'full', 'reduced', 'off']], ['links', ['auto', 'underline']], ['focus', ['regular', 'strong']]]) {
    const m = js.match(new RegExp(`aseg\\('${key}', '[^']+', \\[(.*?)\\]\\)\\)`));
    assert.ok(m, key);
    assert.deepEqual([...m[1].matchAll(/\['([a-z]+)'/g)].map((x) => x[1]), values, key);
  }
  for (const hook of ['data-a11y-close', 'data-a11y-read', 'data-a11y-reset', "role', 'dialog'", 'aria-expanded']) assert.ok(js.includes(hook), hook);
  assert.ok(/e\.key === 'Escape'/.test(js) && /e\.key !== 'Tab'/.test(js), 'Escape closes it and Tab stays inside');
  assert.ok(js.includes("label: 'Undo'"), 'Put these back can be undone');
  assert.ok(/openA11y, set: save/.test(js), 'other scripts can open it');
});

test('Alt+Shift+U opens it, from the one list of keys', async () => {
  const sb = { window: {} };
  vm.runInNewContext(src('controls-core.js'), sb);
  const C = sb.window.BSG_CONTROLS_CORE || Object.values(sb.window).find((v) => v && v.SHORTCUTS);
  assert.ok(C, 'the core is loaded');
  assert.equal(C.keysOf('a11y'), 'Alt+Shift+U');
  assert.ok(C.matches({ key: 'U', code: 'KeyU', altKey: true, shiftKey: true }, 'a11y'));
  assert.ok(!C.matches({ key: 'u', code: 'KeyU', altKey: true }, 'a11y'));
  assert.ok(src('controls.js').includes("C.matches(e, 'a11y')"));
});

test('underlined links and the strong focus ring are styled, and the narrow top bar keeps every button', () => {
  const css = src('site.css');
  assert.match(css, /html\[data-links=underline\] [^{]*a:not\(\.btn\)[^{]*\{text-decoration:underline/);
  assert.match(css, /html\[data-focus=strong\] :focus-visible\{outline:3px solid/);
  assert.match(css, /@media \(max-width:26\.5rem\)\{\.top\{gap:6px\}\.top \.grow\{display:block\}\.top \.ibtn\{width:44px;height:44px\}\.top \.pill\{width:44px/, 'five 44 pixel buttons fit 320 pixels even with the largest text');
  const marker = css.indexOf('/* ---------- motion');
  assert.ok(css.indexOf('@keyframes a11yin') > marker && !/a11yin[^;}]*infinite/.test(css), 'its motion is one-shot and sits with the other motion');
});

test('every built page has the button, and the page head sets the two new looks before paint', { skip: !built }, () => {
  const pages = ['index.html', 'settings.html', 'changes.html', ...readdirSync(join(dist, 'docs')).filter((f) => f.endsWith('.html')).slice(0, 3).map((f) => `docs/${f}`)];
  for (const p of pages) {
    const html = readFileSync(join(dist, p), 'utf8');
    const b = html.match(/<button [^>]*data-a11y-open[^>]*>([\s\S]*?)<\/button>/);
    assert.ok(b, p);
    assert.ok(b[0].includes('aria-controls="a11y"') && b[0].includes('aria-label="Accessibility"') && b[1].includes('<svg'), p);
    assert.match(b[0], /data-settings="(\.\.\/)*settings\.html"/, p);
    assert.ok(html.includes("d.dataset.links=s.links==='underline'?'underline':'auto';d.dataset.focus=s.focus==='strong'?'strong':'regular';"), p);
    assert.ok(!html.includes('class="a11yp'), 'the menu itself is not in the page');
  }
});
