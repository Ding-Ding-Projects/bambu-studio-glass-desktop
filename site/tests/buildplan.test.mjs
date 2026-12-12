// The Build tab on the Tools page: questions about a Windows build turned into the exact command for
// build.bat or build-installer.bat, with the steps read from the scripts. The page runs nothing.
// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const P = require(join(here, '..', 'src', 'buildplan-core.js'));
const root = join(here, '..', '..');
const dist = join(here, '..', 'dist');
const script = (f) => readFileSync(join(root, 'scripts', f), 'utf8');
const phases = { app: P.readPhases(script('build.ps1')), installer: P.readPhases(script('build-installer.ps1')) };
const REPO = 'owner/bambu-studio-glass-desktop';

test('the flags the planner knows are exactly the ones the scripts read', () => {
  const read = P.readFlags(script('common.ps1'));
  assert.deepEqual(read, [['/s', '--silent', '-s'], ['/run', '--run'], ['--allow-dirty'], ['--no-publish']]);
  for (const f of ['/s', '/run', '--allow-dirty', '--no-publish']) assert.ok(read.some((row) => row.includes(f)), f);
  for (const f of ['build.bat', 'build-installer.bat']) assert.ok(existsSync(join(root, f)), f);
});

test('the steps come from the scripts and both end with Done', () => {
  assert.ok(phases.app.length >= 6);
  assert.equal(phases.app.at(-1), 'Done');
  assert.ok(phases.installer.some((p) => /^Publishing/.test(p)));
});

test('the app plan is one command with the right flags', () => {
  const p = P.plan({}, phases, REPO);
  assert.deepEqual(p.commands.map((c) => c.text), ['build.bat /run']);
  assert.deepEqual(p.steps.map((s) => s.text), phases.app);
  assert.equal(p.problems.length, 0);
  const quiet = P.plan({ silent: true, run: false, dirty: true }, phases, REPO);
  assert.deepEqual(quiet.commands.map((c) => c.text), ['build.bat /s --allow-dirty']);
  assert.ok(quiet.notes.some((n) => /uncommitted/.test(n)));
});

test('the installer stops at its first Done unless it publishes', () => {
  const local = P.plan({ make: 'installer' }, phases, REPO);
  assert.deepEqual(local.commands.map((c) => c.text), ['build-installer.bat --no-publish']);
  assert.equal(local.steps.at(-1).text, 'Done');
  assert.ok(!local.steps.some((s) => /^Publishing/.test(s.text)));
  const pub = P.plan({ make: 'installer', publish: true, shell: 'powershell', source: 'clone' }, phases, REPO);
  assert.deepEqual(pub.commands.map((c) => c.text), [`git clone https://github.com/${REPO}.git`, 'cd bambu-studio-glass-desktop', '.\\build-installer.bat']);
  assert.equal(pub.steps.filter((s) => s.text === 'Done').length, 1);
  assert.match(pub.steps.at(-2).text, /^Publishing/);
  assert.ok(pub.needs.some((n) => /gh auth login/.test(n)));
});

test('answers the scripts would refuse show as problems', () => {
  const dirty = P.plan({ make: 'both', dirty: true }, phases, REPO);
  assert.ok(dirty.problems.some((x) => x.field === 'dirty'));
  const zip = P.plan({ make: 'installer', source: 'zip', publish: true }, phases, REPO);
  assert.ok(zip.problems.some((x) => x.field === 'publish'));
  assert.deepEqual(P.clean({ make: 'rocket', shell: 7, run: 'yes' }), { ...P.defaults(), run: false });
});

test('the saved .bat runs each command and stops at the first failure', () => {
  const bat = P.batch(P.plan({ make: 'both', source: 'clone', silent: true }, phases, REPO));
  const lines = bat.split('\r\n');
  assert.equal(lines[0], '@echo off');
  assert.ok(lines.includes('cd /d bambu-studio-glass-desktop'));
  assert.ok(lines.includes('call build.bat /s'));
  assert.ok(lines.includes('call build-installer.bat /s --no-publish'));
  assert.equal(lines.filter((l) => l === 'if errorlevel 1 exit /b 1').length, 4);
  assert.ok(!/\n(?<!\r)/.test(bat.replace(/\r\n/g, '')));
});

test('the tab is on the Tools page and nothing in it talks to a server', () => {
  const core = readFileSync(join(here, '..', 'src', 'buildplan-core.js'), 'utf8');
  const tools = readFileSync(join(here, '..', 'src', 'tools.js'), 'utf8');
  const start = tools.indexOf('function wireBuild');
  assert.ok(start > 0, 'wireBuild is in tools.js');
  const end = tools.indexOf('\n    // ====', start);
  const wire = tools.slice(start, end > 0 ? end : undefined);
  for (const text of [core, wire]) assert.doesNotMatch(text, /\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon\(|importScripts\(|\bimport\(/);
  if (existsSync(join(dist, 'tools.html'))) {
    const html = readFileSync(join(dist, 'tools.html'), 'utf8');
    assert.match(html, /data-tool="build"/);
    assert.match(html, /data-value="build"/);
    assert.match(html, /id="bp-data"/);
    const panel = html.slice(html.indexOf('data-tool="build"'));
    const stop = panel.search(/<\/main>|data-tool="(?!build)/);
    const part = panel.slice(0, stop > 0 ? stop : undefined);
    for (const k of ['make', 'source', 'shell', 'steps', 'cmds', 'needs', 'notes', 'savebat']) assert.match(part, new RegExp(`data-bp="${k}"`), k);
    const buttons = part.match(/<button\b[\s\S]*?<\/button>/g) || [];
    assert.ok(buttons.length > 8);
    for (const b of buttons) assert.match(b, /<svg/, b.slice(0, 120));
  }
});
