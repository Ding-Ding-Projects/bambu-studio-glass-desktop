'use strict';
// Guards the build assistant's window: every feature it had is still on the page, every button has an icon,
// the main button is the one that shines, and the page uses the same interface kit as the desktop app.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ui = path.join(__dirname, '..', 'ui');
const read = (f) => fs.readFileSync(path.join(ui, f), 'utf8');
const html = read('index.html');
const js = read('app.js');
const css = read('app.css');
const buttons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map((m) => ({ attrs: m[1], inner: m[2] }));

test('every control the window had before is still there', () => {
  for (const id of ['folder', 'browse', 'drop', 'use-bundle', 'source-note', 'tools', 'publish', 'job-title', 'status', 'bar', 'log', 'copy', 'open', 'stop', 'win-min', 'win-close']) {
    assert.match(html, new RegExp(`id="${id}"`), `#${id} is missing from the page`);
    assert.ok(js.includes(`$('${id}')`) || js.includes(`'${id}'`), `app.js no longer uses #${id}`);
  }
  for (const job of ['build', 'run', 'installer']) assert.match(html, new RegExp(`data-job="${job}"`), `the ${job} button is missing`);
  assert.match(html, /id="publish" checked/, 'publishing the installer stays on by default');
  for (const call of ['pickFolder', 'checkFolder', 'start', 'stop', 'openOutput', 'onLog', 'onDone']) assert.ok(js.includes(call), `app.js no longer calls ${call}`);
});

test('every button has an icon and a name', () => {
  assert.ok(buttons.length >= 11, `expected at least 11 buttons, found ${buttons.length}`);
  for (const b of buttons) {
    assert.match(b.inner, /data-icon="[a-z-]+"/, `a button has no icon: ${b.attrs}`);
    const text = b.inner.replace(/<[^>]+>/g, '').trim();
    assert.ok(text || /aria-label="[^"]+"/.test(b.attrs), `a button has no name: ${b.attrs}`);
  }
});

test('every icon on the page is one the kit draws', () => {
  const kit = read('kit/kit.js');
  const table = kit.slice(kit.indexOf('const ICONS = {'), kit.indexOf('};', kit.indexOf('const ICONS = {')));
  const names = new Set([...html.matchAll(/data-icon="([a-z-]+)"/g), ...js.matchAll(/icon\('([a-z-]+)'/g)].map((m) => m[1]));
  for (const m of js.matchAll(/THEME_ICON = \{([^}]*)\}/g)) for (const n of m[1].matchAll(/: '([a-z-]+)'/g)) names.add(n[1]);
  assert.ok(names.size >= 10);
  for (const n of names) assert.match(table, new RegExp(`(^|[\\s,{])'?${n}'?:`), `the kit has no "${n}" icon`);
});

test('Build is the one filled button, so it is the one that shines; Stop never does', () => {
  const filled = buttons.filter((b) => /\bis-filled\b/.test(b.attrs));
  assert.equal(filled.length, 1);
  assert.match(filled[0].attrs, /data-job="build"/);
  const stop = buttons.find((b) => /id="stop"/.test(b.attrs));
  assert.match(stop.attrs, /\bis-danger\b/);
  const kitCss = read('kit/kit.css');
  assert.match(kitCss, /\.bsg-anim \.g-btn\.is-filled:not\(\.is-danger\):not\(\.is-calm\):not\(:disabled\)\s*\{[^}]*g-glow/, 'filled buttons glow');
  assert.match(kitCss, /\.g-btn\.is-filled:not\(\.is-danger\):not\(\.is-calm\):not\(:disabled\)::after\s*\{[^}]*g-sheen/, 'filled buttons carry the sheen');
});

test('the page loads only its own files, under a strict policy', () => {
  assert.match(html, /content="default-src 'self'; script-src 'self'; style-src 'self'"/);
  assert.doesNotMatch(html, /\sstyle="/, 'no inline styles: the policy would drop them');
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/, 'no inline scripts');
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    assert.doesNotMatch(m[1], /^(?:[a-z]+:)?\/\//, `${m[1]} is not a local file`);
    assert.ok(fs.existsSync(path.join(ui, m[1])), `${m[1]} is not in the ui folder`);
  }
  assert.doesNotMatch(js, /\binnerHTML\b|\beval\(|new Function/);
});

test('the interface kit is the desktop app\'s, file for file', () => {
  const { stale } = require('../../../scripts/sync-kit.cjs');
  assert.deepEqual(stale(), [], 'run: node scripts/sync-kit.cjs');
});

test('the packaged app carries the whole ui folder', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('ui/**'));
});

test('the copy is plain: no long dashes, and the framework is never named', () => {
  for (const [name, text] of [['index.html', html], ['app.js', js], ['app.css', css], ['phases.js', read('phases.js')]]) {
    assert.doesNotMatch(text, /[\u2013\u2014]/, `${name} has a long dash`);
    assert.doesNotMatch(text, /electron/i, `${name} names the framework`);
  }
});

test('motion steps aside for people who ask for less of it', () => {
  assert.match(js, /prefers-reduced-motion/);
  assert.match(js, /bsg-anim/);
});
