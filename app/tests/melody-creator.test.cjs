'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
// Melody creator: the tune rules shared with the main process (kept to the source fork's
// MelodyModel.hpp), its file format, the kept draft, the printer handler and the page's wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const MM = require('../ui/lib/melody-model.js');
const { createDraftStore, readMelodyFile } = require('../melodies.cjs');

const UI = path.join(__dirname, '../ui');

test('note names and numbers read the way the source fork reads them', () => {
  assert.equal(MM.noteName(60), 'C4');
  assert.equal(MM.noteName(61), 'C#4');
  assert.equal(MM.noteName(0), '');
  assert.equal(MM.noteNumber('C4'), 60);
  assert.equal(MM.noteNumber('c#4'), 61);
  assert.equal(MM.noteNumber('Db4'), 61);
  assert.equal(MM.noteNumber('Cs4'), 61);
  assert.equal(MM.noteNumber(' r '), 0);
  assert.equal(MM.noteNumber('-'), 0);
  assert.equal(MM.noteNumber('H4'), -1);
  assert.equal(MM.noteNumber('C'), -1);
  assert.equal(MM.noteNumber('C4x'), -1);
  assert.equal(MM.noteNumber('G9'), 127);
  assert.equal(MM.noteNumber('G#9'), -1);
});

test('the stock X1 start tune reads into steps and writes back as the same M1006 lines', () => {
  const m = MM.fromPreset('x1_start');
  assert.equal(m.steps.length, 17);
  // A46 on the wire is MIDI 69 (A4).
  assert.deepEqual(m.steps[4].voices[0], { pitch: 69, ticks: 10, volume: 100 });
  const code = MM.toGcode(m);
  const lines = code.trimEnd().split('\n');
  assert.equal(lines[0], MM.START_MARKER);
  assert.equal(lines[1], '; melody name: Bambu Lab X1 start');
  assert.deepEqual(lines.slice(2, 5), ['M17', 'M400 S1', 'M1006 S1']);
  assert.deepEqual(lines.slice(-3), ['M1006 W', 'M18', MM.END_MARKER]);
  const preset = MM.PRESETS.find((p) => p.id === 'x1_start').notes.trimEnd().split('\n');
  assert.deepEqual(lines.slice(5, -3), preset);
  const again = MM.parseGcode(code);
  assert.equal(again.name, 'Bambu Lab X1 start');
  assert.deepEqual(again.steps, m.steps);
  // The printer gets the commands without the comment lines.
  const live = MM.toPrinterGcode(m);
  assert.ok(!live.includes(';'));
  assert.ok(live.startsWith('M17\nM400 S1\nM1006 S1\n'));
});

test('every starting tune is one the printer can play', () => {
  for (const p of MM.PRESETS) {
    const m = MM.fromPreset(p.id);
    assert.ok(m.steps.length > 0, p.id);
    assert.equal(MM.problem(m, true), '', p.id);
  }
  assert.equal(MM.fromPreset('nope'), null);
});

test('reading G-code skips bad lines, keeps rests and takes volumes from a master line', () => {
  const text = 'G28\nM1006 S1\nM1006 L40 M50 N60\nM1006 A37 B10 C0 D5\nM1006 A99 B10\nM1006 A10\nM1006 W ; done';
  const m = MM.parseGcode(text);
  assert.equal(m.steps.length, 1);
  assert.deepEqual(m.steps[0].voices[0], { pitch: 60, ticks: 10, volume: 40 });
  assert.deepEqual(m.steps[0].voices[1], { pitch: 0, ticks: 5, volume: 0 });
  assert.equal(MM.parseGcode('G1 X10'), null);
});

test('the checks follow the source fork, including the printer range of C1 to B6', () => {
  const m = MM.fromPreset('c_major_scale');
  assert.equal(MM.problem(m), '');
  assert.equal(MM.problem({ ...m, steps: [] }), 'no-steps');
  assert.equal(MM.problem({ ...m, tickMs: 4 }), 'tick-length');
  assert.equal(MM.problem({ ...m, name: 'x'.repeat(65) }), 'name-too-long');
  const high = { ...m, steps: [{ voices: [MM.voice(100, 10, 100), MM.voice(0, 10, 0), MM.voice(0, 10, 0)] }] };
  assert.equal(MM.problem(high), '');
  assert.equal(MM.problem(high, true), 'printer-pitch');
  assert.equal(MM.toGcode(high), '');
  assert.equal(MM.problem({ ...m, steps: [{ voices: [MM.voice(60, 256, 100), MM.voice(), MM.voice()] }] }), 'ticks');
  assert.equal(MM.problem({ ...m, steps: [{ voices: [MM.voice(60, 10, 101), MM.voice(), MM.voice()] }] }), 'volume');
  assert.equal(MM.problem({ ...m, steps: new Array(257).fill(m.steps[0]) }), 'too-many-steps');
  for (const code of ['no-steps', 'too-many-steps', 'name-too-long', 'tick-length', 'pitch', 'printer-pitch', 'ticks', 'volume']) assert.ok(MM.problemText(code), code);
});

test('quick notation puts the notes on the first voice and names the first word it cannot read', () => {
  const r = MM.parseNotation('c4 e4/5 r/20 g#4');
  assert.equal(r.steps.length, 4);
  assert.deepEqual(r.steps[1].voices[0], { pitch: 64, ticks: 5, volume: 100 });
  assert.deepEqual(r.steps[2].voices[0], { pitch: 0, ticks: 20, volume: 0 });
  assert.deepEqual(r.steps[0].voices[1], { pitch: 0, ticks: 10, volume: 0 });
  assert.deepEqual(MM.parseNotation('c4 x9 e4'), { bad: 2 });
  assert.deepEqual(MM.parseNotation('c4/0'), { bad: 1 });
  assert.deepEqual(MM.parseNotation('c4/300'), { bad: 1 });
  assert.deepEqual(MM.parseNotation('   '), { steps: [] });
});

test('a tune saves in the source fork\'s format and opens again', () => {
  const m = { ...MM.fromPreset('h2d_finish'), name: 'Quote " and \\ back' };
  const text = MM.toJson(m);
  assert.ok(text.includes('"schema": "bambustudio-melody/1"'));
  assert.ok(text.includes('"tick_ms": 10'));
  assert.deepEqual(MM.fromJson(text), m);
  // Unknown keys are skipped, as the fork does.
  assert.deepEqual(MM.fromJson('{"steps":[[[60,10,100],[0,10,0],[0,10,0]]],"extra":{"a":[1]}}').steps[0].voices[0], { pitch: 60, ticks: 10, volume: 100 });
  for (const bad of ['', 'nope', '[]', '{"name":"x"}', '{"steps":[[[60,10]]]}', '{"steps":[[[60,10,100],[0,10,0],[0,10,0.5]]]}', '{"schema":"bambustudio-melody/2","steps":[]}']) {
    assert.throws(() => MM.fromJson(bad), bad);
  }
  assert.throws(() => MM.fromJson('{"steps":[[[60,10,100],[0,10,0],[0,10,0]]],"tick_ms":1}'), /tick length/);
  assert.throws(() => MM.fromJson(' '.repeat(MM.FILE_LIMIT + 1)), /too big/);
});

test('timing follows each voice\'s own clock, and the preview plays every sounding note', () => {
  const m = { name: '', tickMs: 10, steps: [
    { voices: [MM.voice(60, 10, 100), MM.voice(64, 30, 50), MM.voice(0, 10, 0)] },
    { voices: [MM.voice(62, 10, 100), MM.voice(0, 0, 0), MM.voice(0, 10, 0)] },
  ] };
  assert.equal(MM.totalMs(m), 300);
  assert.equal(MM.stepMs(m.steps[0], 10), 300);
  assert.deepEqual(MM.stepStarts(m), [0, 100]);
  const s = MM.schedule(m);
  assert.equal(s.length, 3);
  assert.deepEqual(s.map((n) => [n.voice, n.at, n.ms]), [[0, 0, 100], [1, 0, 300], [0, 100, 100]]);
  assert.equal(Math.round(MM.frequency(69)), 440);
  assert.equal(MM.lengthText(900), '900 ms');
  assert.equal(MM.lengthText(2000), '2.0 s');
});

test('clean copies a tune into plain numbers and refuses anything that is not one', () => {
  const m = MM.fromPreset('c_major_scale');
  assert.deepEqual(MM.clean(JSON.parse(JSON.stringify(m))), m);
  assert.deepEqual(MM.clean({ name: 'a', tickMs: 10, steps: [] }), { name: 'a', tickMs: 10, steps: [] });
  for (const bad of [null, 'x', {}, { steps: 'x' }, { tickMs: 10, steps: [{ voices: [] }] }, { tickMs: 10, steps: [{ voices: [{ pitch: '60', ticks: 10, volume: 100 }, {}, {}] }] }, { tickMs: 2, steps: [] }]) {
    assert.equal(MM.clean(bad), null, JSON.stringify(bad));
  }
});

test('the creator keeps its tune between runs and reads melody files with a size cap', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-mc-'));
  try {
    const store = createDraftStore(path.join(dir, 'melody-draft.json'));
    assert.equal(store.get(), null);
    const m = MM.fromPreset('a1_start');
    store.set(m);
    assert.deepEqual(createDraftStore(path.join(dir, 'melody-draft.json')).get(), m);
    store.set({ steps: 'bad' });
    assert.equal(store.get(), null);

    const good = path.join(dir, 'tune.json');
    fs.writeFileSync(good, MM.toJson(m));
    assert.deepEqual((await readMelodyFile(good)).melody, m);
    const big = path.join(dir, 'big.json');
    fs.writeFileSync(big, ' '.repeat(MM.FILE_LIMIT + 10));
    assert.match((await readMelodyFile(big)).error, /too big/);
    const junk = path.join(dir, 'junk.json');
    fs.writeFileSync(junk, '{');
    assert.equal((await readMelodyFile(junk)).ok, false);
    assert.equal((await readMelodyFile(path.join(dir, 'missing.json'))).ok, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the printer handler writes the G-code itself, checks the tune and plays only on an idle printer', () => {
  const src = fs.readFileSync(path.join(__dirname, '../printer/ipc.cjs'), 'utf8');
  const at = src.indexOf("'printer:melody-play'");
  assert.ok(at > 0);
  const body = src.slice(at, src.indexOf('});', at));
  assert.match(body, /MelodyModel\.clean\(raw\)/);
  assert.match(body, /MelodyModel\.problem\(m, true\)/);
  assert.match(body, /mayPlay\(pr\.status\.state\)/);
  assert.match(body, /toPrinterGcode\(m\)/);
  const preload = fs.readFileSync(path.join(__dirname, '../preload.cjs'), 'utf8');
  for (const k of ['playMelody', 'draftGet', 'draftSet', 'saveTune', 'openTune']) assert.ok(preload.includes(`${k}:`), k);
});

test('the page is wired in, reached from Melodies and the command search, and every text button has an icon', () => {
  const html = fs.readFileSync(path.join(UI, 'index.html'), 'utf8');
  assert.match(html, /<section id="ws-melody"/);
  assert.ok(html.indexOf('lib/melody-model.js') < html.indexOf('melodycreator.js'));
  assert.ok(html.indexOf('"melodies.js"') < html.indexOf('melodycreator.js'));
  const shell = fs.readFileSync(path.join(UI, 'shell.js'), 'utf8');
  assert.match(shell, /'melody'/);
  const page = fs.readFileSync(path.join(UI, 'melodycreator.js'), 'utf8');
  assert.match(page, /Open the Melody creator/);
  assert.match(page, /id: 'mc-play-printer', dataset: \{ g: 'cta' \} \}, 'printer'/);
  // Text buttons are built by btn(props, icon, label), which puts the icon first; each names a kit icon.
  const kit = fs.readFileSync(path.join(UI, 'kit.js'), 'utf8');
  const made = [...page.matchAll(/\bbtn\(\{ id: '([a-z-]+)'[^}]*\}, '([a-z]+)'/g)];
  assert.ok(made.length >= 10, `found ${made.length} text buttons`);
  for (const m of made) assert.match(kit, new RegExp(`\\n    ${m[2]}: '`), `${m[1]} uses the ${m[2]} icon`);
  const mel = fs.readFileSync(path.join(UI, 'melodies.js'), 'utf8');
  assert.match(mel, /id: 'mel-creator'.*Kit\.icon\('edit', 18\), 'Melody creator'/);
  assert.match(mel, /ui\.melodyCreator\.open\(\)/);
  assert.ok(!/\bfilament\b|\bAMS\b/i.test(page));
});

test('the five step actions are one named icon toolbar, and Stage melodies lists every stage with Set a melody and Random', () => {
  const page = fs.readFileSync(path.join(UI, 'melodycreator.js'), 'utf8');
  assert.match(page, /role: 'toolbar', 'aria-label': 'Step actions'/);
  for (const [id, label] of [['mc-add', 'Add step'], ['mc-dup', 'Duplicate step'], ['mc-up', 'Move step up'], ['mc-down', 'Move step down'], ['mc-remove', 'Remove step']]) {
    assert.match(page, new RegExp(`iconBtn\\(\\{ id: '${id}'[^}]*\\}, '[a-z]+', '${label}'\\)`), `${id} is an icon button named ${label}`);
  }
  assert.match(page, /'aria-label': 'Stage melodies'/);
  assert.match(page, /MS\.checklist\(ui\.melodies\.picks\(\), ui\.melodies\.random\(\), ui\.melodies\.ctx\(\)/);
  assert.match(page, /role: 'checkbox', 'aria-checked': String\(r\.on\)/);
  assert.match(page, /'Set a melody'/);
  assert.match(page, /'aria-pressed': String\(r\.random\)/);
  assert.match(page, /`\$\{on\} of \$\{all\.length\} set`/);
  assert.match(page, /id: 'mc-st-roll', dataset: \{ g: 'cta' \}/);
  assert.match(page, /ui\.melodies\.reroll\(\)/);
  // A slice moves every random stage on, so the next slice plays another tune.
  const prep = fs.readFileSync(path.join(UI, 'preparepanel.js'), 'utf8');
  assert.match(prep, /ui\.melodies\.afterSlice\(\)/);
  const kit = fs.readFileSync(path.join(UI, 'kit.js'), 'utf8');
  for (const name of ['dice', 'shuffle']) assert.match(kit, new RegExp(`\\n    ${name}: '`));
});
