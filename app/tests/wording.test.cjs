// Wording guard: the interface shows the AMS as "Ink Dispenser" and filament as "Ink".
// Setting keys, file formats and code identifiers keep their real names, so only text a
// person can read is checked: HTML text and attributes, and string literals in the scripts.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const roots = [
  path.join(__dirname, '..', 'ui'),
  path.join(__dirname, '..', '..', 'tools', 'build-assistant', 'ui'),
];
const BANNED = [/\bAMS\b/, /\bfilaments?\b/i];
// A string that is only a key, a path or an identifier is not interface text.
const looksLikeKey = (s) => /^[A-Za-z0-9_.:\/#\[\]=-]*$/.test(s);

function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (/\.(html|js)$/.test(e.name)) out.push(p);
  }
  return out;
}

function htmlTexts(src) {
  const noScript = src.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  const texts = noScript.replace(/<[^>]+>/g, '\n').split('\n');
  const attrs = [...noScript.matchAll(/\b(?:title|aria-label|placeholder|alt|value)="([^"]*)"/g)].map((m) => m[1]);
  return texts.concat(attrs);
}

function jsTexts(src) {
  const out = [];
  const noComments = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
  for (const m of noComments.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)) {
    const raw = m[1] ?? m[2] ?? m[3] ?? '';
    out.push(raw.replace(/\$\{[^}]*\}/g, ' '));
  }
  return out;
}

function findings(file) {
  const src = fs.readFileSync(file, 'utf8');
  const texts = file.endsWith('.html') ? htmlTexts(src) : jsTexts(src);
  const bad = [];
  for (const t of texts) {
    const s = t.trim();
    if (!s || looksLikeKey(s)) continue;
    if (BANNED.some((rx) => rx.test(s))) bad.push(s.slice(0, 80));
  }
  return bad;
}

test('the interface never says AMS or filament', () => {
  const files = roots.flatMap(walk);
  assert.ok(files.length > 5, 'interface files were found');
  const bad = files.flatMap((f) => findings(f).map((s) => `${path.relative(path.join(__dirname, '..', '..'), f)}: ${s}`));
  assert.deepStrictEqual(bad, []);
});

test('the guard itself catches the two words and lets keys through', () => {
  assert.deepStrictEqual(jsTexts("x = 'Load filament'; y = res.filament_mm; z = `AMS slot ${a.filament}`").filter((s) => BANNED.some((rx) => rx.test(s))),
    ['Load filament', 'AMS slot  ']);
  assert.ok(looksLikeKey('filament_density'));
  assert.ok(!looksLikeKey('Ink Dispenser'));
  assert.deepStrictEqual(htmlTexts('<b title="AMS">Ink</b><script>var filament = 1;</script>').filter((s) => BANNED.some((rx) => rx.test(s))), ['AMS']);
});
