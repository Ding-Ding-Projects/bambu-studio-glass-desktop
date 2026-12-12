#!/usr/bin/env node
// Copies the interface kit from the desktop app into the build assistant, which is packaged by itself
// and cannot reach the app's folder. Run it after changing app/ui/kit.css, app/ui/kit.js, app/ui/lib/match.js
// or the fonts. With --check it changes nothing and exits with 1 when a copy is out of date.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const from = path.join(root, 'app', 'ui');
const to = path.join(root, 'tools', 'build-assistant', 'ui', 'kit');

function kitFiles() {
  const fonts = fs.readdirSync(path.join(from, 'fonts')).sort().map((f) => `fonts/${f}`);
  return ['kit.css', 'kit.js', 'lib/match.js', ...fonts];
}

// The copies that differ from the app's files, plus files in the copy that the app no longer has.
function stale() {
  const out = [];
  const files = kitFiles();
  for (const rel of files) {
    const a = fs.readFileSync(path.join(from, rel));
    let b = null;
    try { b = fs.readFileSync(path.join(to, rel)); } catch { /* missing */ }
    if (!b || !a.equals(b)) out.push(rel);
  }
  const walk = (dir, base = '') => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name), `${base}${e.name}/`) : [`${base}${e.name}`])) : []);
  for (const rel of walk(to)) if (!files.includes(rel)) out.push(`${rel} (not in the app)`);
  return out;
}

function sync() {
  for (const rel of kitFiles()) {
    const target = path.join(to, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(from, rel), target);
  }
}

module.exports = { kitFiles, stale, sync, from, to };

if (require.main === module) {
  if (process.argv.includes('--check')) {
    const bad = stale();
    if (bad.length) { console.error(`The build assistant's copy of the interface kit is out of date:\n  ${bad.join('\n  ')}\nRun: node scripts/sync-kit.cjs`); process.exit(1); }
    console.log('The build assistant has the current interface kit.');
  } else {
    sync();
    const bad = stale();
    if (bad.length) { console.error(`Could not bring these up to date:\n  ${bad.join('\n  ')}`); process.exit(1); }
    console.log(`Copied ${kitFiles().length} kit files to tools/build-assistant/ui/kit.`);
  }
}
