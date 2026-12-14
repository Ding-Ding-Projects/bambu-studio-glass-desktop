// Tests for the Command on PATH example (src/pathcmd-core.js): it must agree with the app's own
// installer (app/squirrel.cjs) and command (app/cli.cjs), and split command lines the Windows way.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../src/pathcmd-core.js');
const S = require('../../app/squirrel.cjs');
const C = require('../../app/cli.cjs');

test('adding and removing the PATH entry matches the installer', () => {
  const bin = P.binDir(P.LOCAL);
  const values = ['', 'C:\\a', 'C:\\a;', P.SAMPLE_PATH, `${P.SAMPLE_PATH};${bin}\\`, `C:\\a;;${bin.toUpperCase()};C:\\b`];
  for (const v of values) {
    assert.equal(P.addEntry(v, bin), S.addEntry(v, bin), `add to ${v}`);
    assert.equal(P.removeEntry(v, bin), S.removeEntry(v, bin), `remove from ${v}`);
  }
  assert.equal(P.launcherText('C:\\x\\BambuStudioGlass.exe'), S.launcherText('C:\\x\\BambuStudioGlass.exe'));
});

test('installing twice adds one entry and uninstalling leaves every other entry as written', () => {
  const bin = P.binDir(P.LOCAL);
  const once = P.addEntry(P.SAMPLE_PATH, bin);
  assert.equal(P.addEntry(once, bin), once);
  assert.equal(P.removeEntry(once, bin), P.SAMPLE_PATH);
  assert.ok(P.removeEntry(once, bin).includes('%USERPROFILE%\\bin'));
});

test('the command reads arguments exactly as the app does', () => {
  const cases = [
    ['--version'], ['--help'], ['/?'], ['Cable clip x12.3mf', '--plate', '2', '--printer', 'P1S, office'],
    ['a.stl', '--plate', '2'], ['--plate=40', 'b.3mf'], ['--frobnicate'], ['--printer'], ['x.gcode', 'notes.txt'],
    ['--squirrel-firstrun', 'part.obj'], Array.from({ length: 22 }, (_, i) => `m${i}.stl`),
  ];
  for (const args of cases) assert.deepEqual(P.parse(args), C.parseCommandLine(['exe', ...args]), args.join(' '));
  assert.equal(P.helpText(), C.helpText());
  assert.equal(P.versionText('1.2.3'), C.versionText('1.2.3'));
});

test('a command line is split by the Windows rules', () => {
  const split = (s) => P.splitLine(s).args;
  assert.deepEqual(split('x "Cable clip x12.3mf" --plate 2 --printer "P1S, office"'), ['Cable clip x12.3mf', '--plate', '2', '--printer', 'P1S, office']);
  assert.deepEqual(split('x a\\\\\\"b c'), ['a\\"b', 'c']);
  assert.deepEqual(split('x "a\\\\" b'), ['a\\', 'b']);
  assert.deepEqual(split('x "say ""hi"""'), ['say "hi"']);
  assert.deepEqual(split('x C:\\Prints\\one.3mf'), ['C:\\Prints\\one.3mf']);
  assert.deepEqual(split('x   '), []);
  assert.equal(P.splitLine('"C:\\Program Files\\x.exe" a').prog, 'C:\\Program Files\\x.exe');
});

test('a terminal finds the command only when its PATH has the entry', () => {
  const bin = P.binDir(P.LOCAL);
  const ctx = { bin, version: '0.1.0', cwd: 'C:\\Users\\you\\Prints', windowOpen: false };
  const before = P.run('bambu-studio-glass --version', { ...ctx, termPath: P.SAMPLE_PATH });
  assert.equal(before.kind, 'missing');
  const after = P.run('bambu-studio-glass --version', { ...ctx, termPath: P.addEntry(P.SAMPLE_PATH, bin) });
  assert.deepEqual(after.lines, ['Bambu Studio Glass 0.1.0']);
  const open = P.run('bambu-studio-glass "..\\Cable clip x12.3mf" --plate 2', { ...ctx, termPath: P.addEntry(P.SAMPLE_PATH, bin), windowOpen: true });
  assert.equal(open.opens[0].path, 'C:\\Users\\you\\Cable clip x12.3mf');
  assert.equal(open.handedOver, true);
  const bad = P.run('bambu-studio-glass --nope', { ...ctx, termPath: bin });
  assert.equal(bad.exit, 2);
});

test('the page script never edits a real PATH and has no network calls', () => {
  const src = readFileSync(new URL('../src/pathcmd.js', import.meta.url), 'utf8') + readFileSync(new URL('../src/pathcmd-core.js', import.meta.url), 'utf8');
  for (const bad of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon(', 'localStorage.setItem(']) assert.ok(!src.includes(bad), bad);
});
