'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
// Melody creator: Add to start G-code and Add to end G-code. The tune is kept for each printer
// preset and put into its slices where the source fork's slicing library plays a creator block.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const PM = require('../ui/lib/printer-melodies.js');
const MM = require('../ui/lib/melody-model.js');
const { createPrinterMelodyStore, applyPrinterMelodies, cleanPrinterMelodies } = require('../melodies.cjs');

const UI = path.join(__dirname, '../ui');
const tune = () => ({ ...MM.fromPreset('c_major_scale'), name: 'Doorbell' });
const block = () => MM.toGcode(tune());

// The shape of a sliced file from the full engine: header, then the start tune the slicing
// library wrote, the start G-code, the layers and the end G-code with the printer's own finish tune.
const SLICED = [
  '; HEADER_BLOCK_START', '; total layer number: 2', '; HEADER_BLOCK_END', '',
  '; CONFIG_BLOCK_START', '; layer_height = 0.2', '; CONFIG_BLOCK_END', '',
  '; EXECUTABLE_BLOCK_START', 'M73 P0 R1',
  '; start melody: copper_sunrise', 'M17', 'M400 S1', 'M1006 S1', 'M1006 A37 B24 L100 C37 D24 M100 E37 F24 N100', 'M1006 W',
  ';===== machine: X1 =========================', 'G28', '; CHANGE_LAYER', 'G1 X10 Y10 E1',
  ';=====printer finish sound=========', 'M17', 'M400 S1', 'M1006 S1', 'M1006 A53 B10 L30 C53 D10 M30 E53 F10 N30 ', 'M1006 W',
  'M84', 'M73 P100 R0', '; EXECUTABLE_BLOCK_END', '',
].join('\n');

test('insertBlock replaces an earlier creator block or appends one, as the fork does', () => {
  const b = block();
  const first = PM.insertBlock('G28', b);
  assert.equal(first.replaced, false);
  assert.equal(first.text, `G28\n${b}`);
  const other = MM.toGcode({ ...tune(), name: 'Other' });
  const second = PM.insertBlock(`${first.text}M84\n`, other);
  assert.equal(second.replaced, true);
  assert.equal(second.text, `G28\n${other}M84\n`);
});

test('the start tune the slicing library wrote is swapped for the creator block', () => {
  const r = PM.apply(SLICED, { start: block() });
  assert.equal(r.start, 'replaced-tune');
  assert.equal(r.end, null);
  assert.ok(!r.text.includes('; start melody: copper_sunrise'));
  assert.ok(r.text.includes(`M73 P0 R1\n${block()};===== machine: X1`));
  // The finish tune is left alone when only the start has a tune.
  assert.ok(r.text.includes(';=====printer finish sound========='));
});

test('the printer\'s own finish tune is swapped for the creator block, its comment kept as the fork keeps it', () => {
  const r = PM.apply(SLICED, { end: block() });
  assert.equal(r.end, 'replaced-tune');
  assert.ok(!r.text.includes('M1006 A53 B10 L30'));
  assert.ok(r.text.includes(`;=====printer finish sound=========\nM17\nM400 S1\n${block()}M84`));
  assert.ok(r.text.includes('; start melody: copper_sunrise'));
});

test('a finish cue from the melody picks is swapped too, and with no tune at all the blocks still go in', () => {
  const cue = SLICED.replace(/;=====printer finish sound=========\nM17\nM400 S1\n/, 'M400\n; print melody: print_finish\n');
  const r = PM.apply(cue, { end: block() });
  assert.equal(r.end, 'replaced-tune');
  assert.ok(r.text.includes(`M400\n${block()}M84`));

  const bare = SLICED.replace(/; start melody: copper_sunrise\nM17\nM400 S1\nM1006 S1\n.*\nM1006 W\n/, '')
    .replace(/;=====printer finish sound=========\nM17\nM400 S1\nM1006 S1\n.*\nM1006 W\n/, '');
  const both = PM.apply(bare, { start: block(), end: block() });
  assert.equal(both.start, 'added');
  assert.equal(both.end, 'added');
  assert.ok(both.text.includes(`; EXECUTABLE_BLOCK_START\n${block()}M73 P0 R1`));
  assert.ok(both.text.includes(`M73 P100 R0\n${block()}; EXECUTABLE_BLOCK_END`));

  // The walls-only engine writes neither section: the start goes on top, the end at the bottom.
  const walls = PM.apply('G28\nG1 X1\n', { start: block(), end: block() });
  assert.equal(walls.text, `${block()}G28\nG1 X1\n${block()}`);
});

test('a file that already carries a creator block is not changed twice', () => {
  const once = PM.apply(SLICED, { start: block() }).text;
  const again = PM.apply(once, { start: block(), end: block() });
  assert.equal(again.text, once);
  assert.ok(again.skipped);
  assert.deepEqual(PM.apply(SLICED, {}), { text: SLICED, start: null, end: null });
});

test('the store keeps a tune per printer preset and side, and drops what it cannot use', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-pm-'));
  const store = createPrinterMelodyStore(path.join(dir, 'printer-melodies.json'));
  const printer = 'Bambu Lab X1 Carbon 0.4 nozzle';
  assert.equal(store.set('', 'start', tune()).ok, false);
  assert.equal(store.set(printer, 'middle', tune()).ok, false);
  assert.equal(store.set(printer, 'start', { name: 'x', tickMs: 10, steps: [] }).ok, false);
  const a = store.set(printer, 'start', tune());
  assert.deepEqual([a.ok, a.replaced], [true, false]);
  const b = store.set(printer, 'start', { ...tune(), name: 'Second' });
  assert.deepEqual([b.ok, b.replaced], [true, true]);
  assert.equal(store.get(printer).start.name, 'Second');
  store.set(printer, 'end', tune());
  // Read back from the file.
  const again = createPrinterMelodyStore(store.file);
  assert.deepEqual(Object.keys(again.get(printer)).sort(), ['end', 'start']);
  again.set(printer, 'start', null);
  again.set(printer, 'end', null);
  assert.deepEqual(again.all(), {});
  assert.deepEqual(cleanPrinterMelodies({ 'bad\u2028name': { start: tune() }, ok: { start: 'nope', end: tune() } }), { ok: { end: MM.clean(tune()) } });
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a sliced file for the printer gets its tunes; other printers are left as they are', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-pm-'));
  const store = createPrinterMelodyStore(path.join(dir, 'printer-melodies.json'));
  const file = path.join(dir, 'plate.gcode');
  fs.writeFileSync(file, SLICED);
  store.set('Bambu Lab P1S 0.4 nozzle', 'start', tune());
  assert.equal(await applyPrinterMelodies(file, 'Bambu Lab P1S 0.4 nozzle', store, 'express'), null);
  assert.equal(await applyPrinterMelodies(file, 'Bambu Lab P1S 0.4 nozzle', store, 'super-express'), null);
  assert.equal(fs.readFileSync(file, 'utf8'), SLICED);
  assert.equal(await applyPrinterMelodies(file, 'Bambu Lab X1 Carbon 0.4 nozzle', store), null);
  assert.equal(fs.readFileSync(file, 'utf8'), SLICED);
  const r = await applyPrinterMelodies(file, 'Bambu Lab P1S 0.4 nozzle', store);
  assert.deepEqual(r, { start: 'replaced-tune', end: null });
  assert.ok(fs.readFileSync(file, 'utf8').includes(MM.START_MARKER));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the page and the slice are wired to the kept tunes', () => {
  const page = fs.readFileSync(path.join(UI, 'melodycreator.js'), 'utf8');
  for (const id of ['mc-add-start', 'mc-add-end', 'mc-kept']) assert.ok(page.includes(`'${id}'`), id);
  assert.match(page, /'plus', 'Add to start G-code'/);
  assert.match(page, /'plus', 'Add to end G-code'/);
  assert.match(page, /api\.printerSet\(printer, side, tune\)/);
  const html = fs.readFileSync(path.join(UI, 'index.html'), 'utf8');
  assert.ok(html.indexOf('lib/printer-melodies.js') > html.indexOf('lib/melody-model.js'));
  const main = fs.readFileSync(path.join(__dirname, '../main.cjs'), 'utf8');
  assert.match(main, /printerMelodies\.applyToFile\(out, opts\.presets\.printer, res\.startup_mode\)/);
  assert.match(main, /res\.ok && !tag && opts\.presets/);
  const preload = fs.readFileSync(path.join(__dirname, '../preload.cjs'), 'utf8');
  assert.match(preload, /printer-melodies:set/);
});
