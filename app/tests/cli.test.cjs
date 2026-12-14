'use strict';
// The bambu-studio-glass command: what it reads from a command line, what a second start hands
// over, and the PATH list on the Command line page.
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Cli = require('../cli.cjs');

const exe = 'C:\\Users\\you\\AppData\\Local\\BambuStudioGlass\\app-0.4.2\\Bambu Studio Glass.exe';

test('files, plate and printer reach the app as typed', () => {
  const r = Cli.parseCommandLine([exe, 'Cable clip x12.3mf', '--plate', '2', '--printer', 'P1S, office']);
  assert.equal(r.action, 'open');
  assert.deepEqual(r.files, ['Cable clip x12.3mf']);
  assert.equal(r.plate, 2);
  assert.equal(r.printer, 'P1S, office');
  assert.deepEqual(r.problems, []);
  const eq = Cli.parseCommandLine([exe, '--plate=3', 'a.3mf', '--printer=X1C']);
  assert.equal(eq.plate, 3); assert.equal(eq.printer, 'X1C');
});

test('version and help print, and win over files', () => {
  assert.equal(Cli.parseCommandLine([exe, '--version']).action, 'version');
  assert.equal(Cli.parseCommandLine([exe, '-v', 'a.stl']).action, 'version');
  assert.equal(Cli.parseCommandLine([exe, 'a.stl', '--help']).action, 'help');
  assert.match(Cli.versionText('0.4.2'), /^Bambu Studio Glass 0\.4\.2$/);
  const help = Cli.helpText();
  for (const w of ['--plate', '--printer', '--version', '--help']) assert.ok(help.includes(w));
});

test('a start from source skips the app path, and Electron flags pass quietly', () => {
  const r = Cli.parseCommandLine(['electron', '.', '--no-sandbox', '--squirrel-firstrun', '--original-process-start-time=1', 'part.STL'], { defaultApp: true });
  assert.deepEqual(r.files, ['part.STL']);
  assert.deepEqual(r.problems, []);
  assert.equal(Cli.parseCommandLine(['electron', '../tools/screenshots/main.cjs', '/tmp/out'], { defaultApp: true }).action, null);
  assert.equal(Cli.parseCommandLine([exe]).action, null);
});

test('bad values become plain sentences, never a guess', () => {
  const r = Cli.parseCommandLine([exe, 'a.stl', '--plate', '0', '--printer', '--wat']);
  assert.equal(r.plate, null);
  assert.equal(r.printer, null);
  assert.equal(r.problems.length, 3);
  assert.ok(r.problems.some((p) => p.includes('--plate needs')));
  assert.ok(r.problems.some((p) => p.includes('--printer needs')));
  assert.ok(r.problems.some((p) => p.includes('--wat is not an option')));
  assert.ok(Cli.parseCommandLine([exe, 'a.stl', '--plate', '2']).problems[0].includes('only applies to a 3MF'));
  assert.equal(Cli.parseCommandLine([exe, '--plate', '37', 'a.3mf']).plate, null);
  assert.equal(Cli.parseCommandLine([exe, '--printer', 'x'.repeat(81)]).printer, null);
  const many = Cli.parseCommandLine([exe, ...Array.from({ length: 25 }, (_, i) => `m${i}.stl`)]);
  assert.equal(many.files.length, Cli.MAX_FILES);
  assert.ok(many.problems[0].includes('first 20'));
});

test('a second start hands over whole paths, and missing or refused files are named', () => {
  const [abs] = Cli.resolveFiles(['parts/a.3mf'], '/home/you');
  assert.equal(abs, path.resolve('/home/you', 'parts/a.3mf'));
  const seen = [];
  const r = Cli.prepare({ files: ['/x/a.3mf', '/x/b.stl', '/x/gone.obj', '/x/c.gcode', '/x/no.txt'], plate: 2, printer: 'P1S', problems: ['earlier'] }, {
    exts: { project: 'P', model: 'M', gcode: 'G' },
    exists: (f) => !f.includes('gone'),
    allow: (f, e) => { seen.push(e); return f.includes('c.gcode') ? null : f; },
  });
  assert.deepEqual(r.items.map((i) => [i.kind, i.name]), [['project', 'a.3mf'], ['model', 'b.stl']]);
  assert.deepEqual(seen, ['P', 'M', 'G']);
  assert.equal(r.plate, 2); assert.equal(r.printer, 'P1S');
  assert.deepEqual(r.problems, ['earlier', 'gone.obj was not found.', 'c.gcode cannot be opened.']);
  assert.deepEqual(Cli.prepare(null, { exts: {}, exists: () => true, allow: () => null }).items, []);
});

test('the PATH list marks only the entry setup added', () => {
  const bin = 'C:\\Users\\you\\AppData\\Local\\BambuStudioGlass\\bin';
  const list = Cli.pathEntries(`%USERPROFILE%\\.cargo\\bin;;${bin.toUpperCase()}\;C:\\Tools`, bin, { windows: true });
  assert.deepEqual(list.map((e) => e.ours), [false, true, false]);
  assert.deepEqual(Cli.pathEntries('/usr/bin:/bin', null, { windows: false }).map((e) => e.path), ['/usr/bin', '/bin']);
});

test('main, preload and the page are wired together', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8');
  assert.match(main, /requestSingleInstanceLock\(/);
  assert.match(main, /'second-instance'/);
  assert.match(main, /'cli:take'/);
  assert.match(main, /'cli:path'/);
  const pre = fs.readFileSync(path.join(__dirname, '..', 'preload.cjs'), 'utf8');
  assert.match(pre, /cli: \{/);
  const html = fs.readFileSync(path.join(__dirname, '..', 'ui', 'index.html'), 'utf8');
  assert.match(html, /<script src="commandline\.js"><\/script>/);
  const page = fs.readFileSync(path.join(__dirname, '..', 'ui', 'commandline.js'), 'utf8');
  assert.ok(!/setPath|runPs|write/.test(page.replace(/writeText/g, '')), 'the page never changes PATH');
});
