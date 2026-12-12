'use strict';
// The shiny highlight belongs to every important button, and to nothing that should not pull a person in.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ui = path.join(__dirname, '..', 'ui');
const css = fs.readFileSync(path.join(ui, 'kit.css'), 'utf8');
const html = fs.readFileSync(path.join(ui, 'index.html'), 'utf8');
const SHINES = '.g-btn.is-filled:not(.is-danger):not(.is-calm)';

test('every filled button glows and carries the sheen while motion is on', () => {
  assert.ok(css.includes(`.bsg-anim ${SHINES}:not(:disabled) { animation: g-glow`), 'filled buttons glow');
  assert.match(css, /\.bsg-anim \.g-btn\.is-filled:not\(\.is-danger\):not\(\.is-calm\):not\(:disabled\)::after\s*\{[^}]*animation: g-sheen/, 'filled buttons carry the sheen');
  assert.match(css, /@keyframes g-glow\b/);
  assert.match(css, /@keyframes g-sheen\b/);
  for (const line of css.split('\n')) {
    if (/animation:\s*g-(glow|sheen)/.test(line)) assert.match(line, /\.bsg-anim /, `the highlight runs with motion off: ${line.trim().slice(0, 80)}`);
  }
});

test('danger buttons and disabled buttons never shine', () => {
  for (const line of css.split('\n')) {
    if (!/animation:\s*g-(glow|sheen)/.test(line)) continue;
    for (const sel of line.slice(0, line.indexOf('{')).split(',')) {
      assert.match(sel, /:not\(:disabled\)/, `a disabled button would shine: ${sel.trim()}`);
      if (sel.includes('is-filled')) assert.match(sel, /:not\(\.is-danger\)/, `a danger button would shine: ${sel.trim()}`);
    }
  }
});

test('the button that agrees to Bambu Lab\'s terms stays calm', () => {
  const m = /<button\b[^>]*id="terms-accept"[^>]*>/.exec(html);
  assert.ok(m, '#terms-accept is on the page');
  assert.match(m[0], /\bis-calm\b/);
  assert.doesNotMatch(m[0], /data-g="cta"/);
});

test('Slice plate is still an important button', () => {
  const m = /<button\b[^>]*id="btn-slice"[^>]*>/.exec(html);
  assert.ok(m, '#btn-slice is on the page');
  assert.ok(/\bis-filled\b/.test(m[0]) || /data-g="cta"/.test(m[0]));
});

test('every text button in the page markup and the scripts carries an icon', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const ui = path.join(__dirname, '..', 'ui');
  const html = fs.readFileSync(path.join(ui, 'index.html'), 'utf8');
  for (const m of html.matchAll(/<button\b[^>]*class="g-btn[^>]*>(.*?)<\/button>/g)) assert.match(m[1], /data-icon=/, `no icon: ${m[0].slice(0, 100)}`);
  for (const f of fs.readdirSync(ui).filter((n) => n.endsWith('.js'))) {
    const js = fs.readFileSync(path.join(ui, f), 'utf8');
    // A button built in one line names its icon on that line; one whose label is a text property has none.
    for (const m of js.matchAll(/el\('button', \{[^\n]*class: [`'][^\n]*g-btn[^\n]*/g)) {
      assert.ok(!/\btext: /.test(m[0].split('onclick')[0]), `${f}: a button with only text: ${m[0].slice(0, 110)}`);
    }
  }
});
