'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
// Print melodies: the catalogue from the source fork, the pick rules shared with the main
// process, the file format for import and export, the kept picks and the window's wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const M = require('../ui/lib/melodies.js');
const { createMelodyStore, readImport } = require('../melodies.cjs');

const C = M.catalog;

test('the catalogue holds every tune of the pinned fork, each with a stage, notes and a usual tune per stage', () => {
  const pin = JSON.parse(fs.readFileSync(path.join(__dirname, '../../engine/slicer/fork.json'), 'utf8')).commit;
  assert.equal(C.fork, pin);
  assert.equal(C.stages.length, 19);
  assert.equal(C.tunes.length, 312);
  assert.equal(C.tunes.filter((t) => t.children).length, 30);
  assert.equal(new Set(C.tunes.map((t) => t.id)).size, C.tunes.length);
  for (const s of C.stages) assert.ok(M.isPick(s.id, s.defaultTune), s.id);
  for (const t of C.tunes) assert.ok(t.notes.length && t.notes.every(([p, c]) => (p === 0 || (p >= 24 && p <= 95)) && c > 0 && c <= 255), t.id);
  assert.equal(M.stageName('filament'), 'Ink load and dispense');
  assert.ok(!C.tunes.some((t) => /filament|\bAMS\b/i.test(t.name + t.aliases.join(' '))));
});

test('a pick is a tune of that stage or Silent', () => {
  assert.ok(M.isPick('homing', 'westminster'));
  assert.ok(M.isPick('homing', 'silent'));
  assert.ok(!M.isPick('bed_heating', 'westminster'));
  assert.ok(!M.isPick('nope', 'silent'));
  assert.deepEqual(M.clean({ homing: 'westminster', bed_heating: 'westminster', x: 'silent', start: 7 }), { picks: { homing: 'westminster' }, dropped: 3 });
});

test('picks go to the engine as stage=tune pairs in stage order and read back the same', () => {
  const picks = { bed_heating: 'silent', homing: 'westminster', start: 'joy_to_the_world' };
  const text = M.serialize(picks);
  assert.equal(text, 'start=joy_to_the_world;homing=westminster;bed_heating=silent');
  assert.deepEqual(M.parse(text), picks);
  assert.deepEqual(M.parse('homing=jingle_bells;=x;homing'), {});
  assert.equal(M.serialize({}), '');
  const all = Object.fromEntries(C.stages.map((s) => [s.id, C.tunes.filter((t) => t.stage === s.id).sort((a, b) => b.id.length - a.id.length)[0].id]));
  assert.ok(M.serialize(all).length < 2000, 'fits the app\'s limit for one setting');
});

test('a stage plays its pick, else what the lubrication settings say, else its usual tune', () => {
  assert.equal(M.effective({ homing: 'silent' }, 'homing'), 'silent');
  assert.equal(M.effective({}, 'homing'), 'harbor_lights');
  assert.equal(M.effective({}, 'start'), 'silent', 'Lubricate mode is on by default and mutes the start');
  assert.equal(M.effective({}, 'start', { lubricateMode: false }), 'copper_sunrise');
  assert.equal(M.effective({}, 'homing', { lubricateMelody: 'silent' }), 'silent');
  assert.equal(M.effective({}, 'lubricate', { lubricateMelody: 'two_tone_siren' }), 'two_tone_siren');
  assert.equal(M.diff({}, { homing: 'westminster', bed_heating: 'amber_oven' }), 1);
});

test('a seasonal theme sets the recommended tune of that set for each stage', () => {
  const w = M.theme('winter');
  assert.equal(Object.keys(w).length, 19);
  for (const [stage, id] of Object.entries(w)) assert.ok(M.isPick(stage, id) && C.tunes.find((t) => t.id === id).season === 'winter');
});

test('the tune list filters by stage, collection, children\'s songs and the search', () => {
  assert.equal(M.filter({ stage: 'homing' }).every((t) => t.stage === 'homing'), true);
  assert.equal(M.filter({ children: true }).length, 30);
  assert.deepEqual(M.filter({ test: (s) => /Brother John/.test(s) }).map((t) => t.id), ['frere_jacques']);
  assert.ok(M.filter({ season: 'winter', stage: 'start' }).length >= 4);
  assert.equal(M.lengthText('twinkle'), '19 s');
});

test('export and import: the file is checked before it replaces anything', () => {
  const text = M.exportText({ homing: 'westminster', bed_heating: 'westminster' });
  assert.deepEqual(JSON.parse(text), { format: 'bambu-studio-glass-melodies', version: 1, picks: { homing: 'westminster' } });
  assert.deepEqual(M.importText(text), { ok: true, picks: { homing: 'westminster' }, count: 1, dropped: 0 });
  const mixed = JSON.stringify({ format: M.FORMAT, version: 1, picks: { homing: 'silent', start: 'gone_tune' } });
  assert.deepEqual(M.importText(mixed), { ok: true, picks: { homing: 'silent' }, count: 1, dropped: 1 });
  assert.match(M.importText('{').error, /not JSON/);
  assert.match(M.importText('{"picks":{}}').error, /not a melody file/);
  assert.match(M.importText(JSON.stringify({ format: M.FORMAT, version: 2, picks: {} })).error, /newer version/);
  assert.match(M.importText(JSON.stringify({ format: M.FORMAT, version: 1, picks: { start: 'gone' } })).error, /None of the tunes/);
  assert.match(M.importText(JSON.stringify({ format: M.FORMAT, version: 1, picks: {} })).error, /no picks/);
  assert.match(M.importText('x'.repeat(300 * 1024)).error, /too big/);
});

test('picks are kept in the settings folder, so the next project starts with them', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-mel-'));
  const file = path.join(dir, 'melody-picks.json');
  const a = createMelodyStore(file);
  assert.deepEqual(a.get(), {});
  assert.deepEqual(a.set({ homing: 'westminster', start: 'bad' }), { homing: 'westminster' });
  const b = createMelodyStore(file);
  assert.deepEqual(b.get(), { homing: 'westminster' });
  fs.writeFileSync(path.join(dir, 'in.json'), M.exportText({ bed_heating: 'silent' }));
  assert.deepEqual(await readImport(path.join(dir, 'in.json')), { ok: true, picks: { bed_heating: 'silent' }, count: 1, dropped: 0 });
  assert.equal((await readImport(path.join(dir, 'missing.json'))).ok, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the window is wired: the Prepare card, the scripts, the slice setting and icons on every button', () => {
  const html = fs.readFileSync(path.join(__dirname, '../ui/index.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '../ui/melodies.js'), 'utf8');
  const prep = fs.readFileSync(path.join(__dirname, '../ui/preparepanel.js'), 'utf8');
  const sp = fs.readFileSync(path.join(__dirname, '../ui/sendprint.js'), 'utf8');
  const main = fs.readFileSync(path.join(__dirname, '../main.cjs'), 'utf8');
  assert.match(html, /id="card-melodies"[\s\S]*?id="btn-melodies"[^>]*><span data-icon="music"/);
  const order = ['lib/melody-catalog.js', 'lib/melodies.js', 'melodies.js'].map((s) => html.indexOf(`src="${s}"`));
  assert.ok(order.every((i, n) => i > 0 && (n === 0 || i > order[n - 1])), order.join());
  assert.match(prep, /opts\.overrides\.phase_melodies = m/);
  assert.match(sp, /ui\.melodies\.open\(\)/);
  assert.match(main, /registerMelodyIpc\(/);
  for (const b of js.split("el('button'").slice(1)) assert.match(b.slice(0, 600), /Kit\.icon\(/, b.slice(0, 120));
  assert.match(js, /id: 'mel-slice', 'data-g': 'cta'/);
  assert.match(js, /Undo import/);
});
