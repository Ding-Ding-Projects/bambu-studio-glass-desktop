// The page in the glass look: every file it loads is served, the interface kit is the same
// one the desktop app uses, the wording follows this repository's rules, and nothing the
// source page could do has been dropped.

import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.join(here, '..', 'public');
const read = (name) => readFileSync(path.join(pub, name), 'utf8');
const server = readFileSync(path.join(here, '..', 'src', 'server.mjs'), 'utf8');
const source = JSON.parse(readFileSync(path.join(here, 'fixtures', 'source-page.json'), 'utf8'));
const app = read('app.js');
const i18n = read('i18n.js');
const glass = read('glass.js');

test('the server serves every file the page loads', () => {
  const html = read('index.html');
  const wanted = [...html.matchAll(/(?:src|href)="(\/[^"#]+)"/g)].map((m) => m[1]).filter((p) => p !== '/');
  const css = read('kit/kit.css');
  for (const m of css.matchAll(/url\(["']?(fonts\/[^"')]+)/g)) wanted.push('/kit/' + m[1]);
  assert.ok(wanted.length >= 8, 'the page loads its styles, the kit and its scripts');
  for (const p of wanted) {
    assert.ok(server.includes(`'${p}'`), `${p} is in the server's list of files`);
    assert.ok(existsSync(path.join(pub, p)), `${p} exists`);
  }
});

test('the interface kit is the desktop app\'s own, unchanged', (t) => {
  const ui = path.join(here, '..', '..', '..', 'app', 'ui');
  if (!existsSync(ui)) { t.skip('the desktop app is not beside this folder'); return; }
  const pairs = [['kit/kit.css', 'kit.css'], ['kit/kit.js', 'kit.js'], ['kit/match.js', 'lib/match.js']];
  for (const f of readdirSync(path.join(pub, 'kit', 'fonts'))) pairs.push([`kit/fonts/${f}`, `fonts/${f}`]);
  for (const [ours, theirs] of pairs) {
    assert.ok(readFileSync(path.join(pub, ours)).equals(readFileSync(path.join(ui, theirs))), `${ours} matches app/ui/${theirs}`);
  }
});

test('the wording says Ink and Ink Dispenser', () => {
  for (const name of ['app.js', 'i18n.js', 'glass.js', 'index.html']) {
    // `meta.filament` is a field name in what the sending app posts, not wording on the page
    const text = read(name).replace(/\bm\.filament\b/g, '');
    assert.ok(!/\bAMS\b/.test(text), `${name} does not say AMS`);
    assert.ok(!/filament/i.test(text), `${name} does not say filament`);
    assert.ok(!text.includes('耗材'), `${name} does not use the old Cantonese word either`);
  }
});

test('nothing the source page had is missing', () => {
  const keys = new Set([...i18n.matchAll(/^  ([A-Za-z_][A-Za-z0-9_]*): \[/gm)].map((m) => m[1]));
  for (const k of source.i18nKeys) assert.ok(keys.has(k), `text "${k}" is still there`);
  for (const k of source.usedKeys) assert.ok(app.includes(`t('${k}'`), `the page still shows "${k}"`);
  for (const p of source.apiPaths) assert.ok(app.includes(`'${p}`), `the page still calls ${p}`);
  for (const id of source.ids) assert.ok(app.includes(`'${id}'`), `the page still has #${id}`);
  for (const tab of ['monitor', 'log', 'queue', 'history', 'settings']) assert.ok(app.includes(`['${tab}',`), `the ${tab} tab is still there`);
});

test('every text the glass layer shows has both languages', () => {
  const pairs = Object.fromEntries([...i18n.matchAll(/^  ([A-Za-z_][A-Za-z0-9_]*): \['((?:[^'\\]|\\.)*)', '((?:[^'\\]|\\.)*)'\]/gm)].map((m) => [m[1], [m[2], m[3]]]));
  const used = new Set([...glass.matchAll(/\bt\('([A-Za-z0-9_]+)'/g), ...glass.matchAll(/: '((?:kit|rx|cmd)[A-Za-z]+)'/g)].map((m) => m[1]));
  assert.ok(used.size >= 10);
  for (const k of used) {
    assert.ok(pairs[k], `"${k}" is in i18n.js`);
    assert.ok(pairs[k][0].length > 0 && pairs[k][1].length > 0, `"${k}" has English and Cantonese`);
  }
});

test('dropdowns, search and motion follow the house rules', () => {
  assert.ok(/Kit\.dropdown\(/.test(glass), 'every select becomes the house dropdown');
  assert.ok(/button\.rx/.test(glass) && /insertToken|rx-build/.test(glass), 'every regex search gets the builder');
  assert.ok(/Shift/.test(glass) && /KeyF|'f'|"f"/i.test(glass), 'command search opens with Ctrl+Shift+F');
  assert.ok(app.includes("prefs.motion"), 'animations can be switched off');
  const css = read('glass.css');
  assert.ok(css.includes('prefers-reduced-motion') || read('kit/kit.css').includes('prefers-reduced-motion'), 'motion stops when the system asks for less');
});
