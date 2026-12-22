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
  assert.equal(C.tunes.length, 313);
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
  // Homing plays the whole Westminster chime once; the two-phrase one stays as a pick.
  assert.equal(M.effective({}, 'homing'), 'westminster');
  const bells = (id) => C.tunes.find((t) => t.id === id).notes.filter(([p]) => p).length;
  assert.equal(bells('westminster'), 16);
  assert.equal(bells('westminster_short'), 8);
  assert.ok(M.isPick('homing', 'westminster_short'));
  assert.equal(M.effective({}, 'start'), 'silent', 'Lubricate mode is on by default and mutes the start');
  assert.equal(M.effective({}, 'start', { lubricateMode: false }), 'copper_sunrise');
  assert.equal(M.effective({}, 'homing', { lubricateMelody: 'silent' }), 'silent');
  assert.equal(M.effective({}, 'lubricate', { lubricateMelody: 'two_tone_siren' }), 'two_tone_siren');
  assert.equal(M.diff({}, { homing: 'westminster_short', bed_heating: 'amber_oven' }), 1);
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
  assert.match(prep, /out\.phase_melodies = m/);
  assert.match(sp, /ui\.melodies\.open\(\)/);
  assert.match(main, /registerMelodyIpc\(/);
  for (const b of js.split("el('button'").slice(1)) assert.match(b.slice(0, 600), /Kit\.icon\(/, b.slice(0, 120));
  assert.match(js, /id: 'mel-slice', 'data-g': 'cta'/);
  assert.match(js, /Undo import/);
});

test('Random gives a stage a different tune at every slice, never the one it played last', () => {
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const stage = C.stages.find((s) => M.canRandom(s.id)).id;
  let r = M.setRandom(null, stage, true, rand);
  assert.deepEqual(r.stages, [stage]);
  assert.ok(M.isPick(stage, r.next[stage]));
  const played = [];
  for (let i = 0; i < 30; i++) {
    const picks = M.slicePicks({}, r);
    played.push(picks[stage]);
    assert.equal(picks[stage], r.next[stage], 'the slice plays the tune shown as next');
    r = M.afterSlice(r, rand);
    assert.equal(r.last[stage], played[played.length - 1]);
  }
  for (let i = 1; i < played.length; i++) assert.notEqual(played[i], played[i - 1], `slice ${i} repeated ${played[i]}`);
  assert.ok(new Set(played).size > 3);
  // Preview next slice picks a tune that is neither the one shown nor the last one played.
  const before = r.next[stage];
  const again = M.rerollRandom(r, rand);
  assert.ok(M.tunesOf(stage).length < 3 || (again.next[stage] !== before && again.next[stage] !== r.last[stage]));
  assert.deepEqual(M.setRandom(again, stage, false).stages, []);
});

test('a random state from disk keeps only real stages and their own tunes', () => {
  const stage = C.stages.find((s) => M.canRandom(s.id)).id;
  const other = C.stages.find((s) => s.id !== stage && M.canRandom(s.id)).id;
  const r = M.cleanRandom({ stages: [stage, 'nope', 7], next: { [stage]: M.tunesOf(other)[0] }, last: { [stage]: M.tunesOf(stage)[0] } });
  assert.deepEqual(r.stages, [stage]);
  assert.equal(r.next[stage], undefined, 'a tune of another stage is dropped');
  assert.equal(r.last[stage], M.tunesOf(stage)[0]);
  assert.deepEqual(M.cleanRandom('junk'), { stages: [], next: {}, last: {} });
  assert.ok(!M.canRandom('nope'));
});

test('the Melody creator checklist names every stage, what it plays, and the printer\'s own melody', () => {
  const stage = C.stages.find((s) => s.id !== 'start' && M.canRandom(s.id)).id;
  const r = M.setRandom(null, stage, true, () => 0.3);
  const rows = M.checklist({ print_finish: 'silent' }, r, { lubricateMode: false }, { start: { name: 'Fanfare' } });
  assert.equal(rows.length, C.stages.length);
  const by = Object.fromEntries(rows.map((x) => [x.id, x]));
  assert.equal(by.print_finish.on, false);
  assert.equal(by.print_finish.tune, 'No melody, silent');
  assert.ok(by.start.on);
  assert.match(by.start.tune, /your melody Fanfare$|^Your melody: Fanfare$/);
  assert.equal(by.start.side, 'start');
  assert.ok(by[stage].random && by[stage].on);
  assert.equal(by[stage].tune, `Next slice: ${M.tuneName(r.next[stage])}`);
  assert.equal(M.checklist({}, null, {}, {}).filter((x) => x.random).length, 0);
});

test('the store keeps the random stages with the picks', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-mel-rnd-'));
  const file = path.join(dir, 'melodies.json');
  const stage = C.stages.find((s) => M.canRandom(s.id)).id;
  const a = createMelodyStore(file);
  a.set({ [stage]: M.tunesOf(stage)[0] });
  a.setRandom({ stages: [stage, 'nope'] });
  const b = createMelodyStore(file);
  assert.deepEqual(b.getRandom().stages, [stage]);
  assert.equal(b.get()[stage], M.tunesOf(stage)[0]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Fill silent gives every silent stage a tune of the chosen theme and leaves the rest alone', () => {
  const ctx = { lubricateMode: false, lubricateMelody: 'truck_backup' };
  const picks = { homing: 'silent', bed_heating: 'silent', print_begin: 'kite_launch', vibration: 'silent' };
  const r = M.setRandom(M.cleanRandom(null), 'vibration', true, () => 0);
  const spring = M.fillSilent(picks, r, ctx, {}, 'spring');
  assert.deepEqual(Object.keys(spring).sort(), ['bed_heating', 'homing']);
  assert.equal(spring.homing, 'swallow_returns');
  assert.equal(spring.bed_heating, 'sunlit_greenhouse');
  for (const [stage, id] of Object.entries(spring)) assert.ok(M.isPick(stage, id));
  // Year-round is each stage's usual tune; a stage with no tune of the season keeps its usual one.
  assert.equal(M.fillSilent(picks, r, ctx, {}, 'classic').homing, 'westminster');
  for (const s of C.stages) for (const season of C.seasons.map((x) => x.id)) assert.ok(M.isPick(s.id, M.themeTune(s.id, season)), `${s.id} ${season}`);
  // The printer's own melody counts as a melody, so that stage is not filled.
  const own = { start: { name: 'Mine' } };
  assert.ok(!('start' in M.fillSilent({ start: 'silent' }, null, ctx, own, 'winter')));
  assert.equal(M.fillSilent({ start: 'silent' }, null, ctx, {}, 'winter').start, 'solstice_bells');
  // Nothing silent: nothing to fill.
  const all = {}; for (const s of C.stages) all[s.id] = s.defaultTune;
  assert.deepEqual(M.fillSilent(all, null, ctx, {}, 'summer'), {});
});

test('the Melody creator fills silent stages from a default theme that is kept', () => {
  const src = fs.readFileSync(path.join(__dirname, '../ui/melodycreator.js'), 'utf8');
  assert.match(src, /id: 'mc-st-fillsilent', dataset: \{ g: 'cta' \}/);
  assert.match(src, /MS\.fillSilent\(/);
  assert.match(src, /setPref\('melodyFillTheme'/);
  const P = require('../ui/lib/prefs.js');
  assert.equal(P.validate('melodyFillTheme', 'winter').ok, true);
  assert.notEqual(P.validate('melodyFillTheme', 'monsoon').ok, true);
  assert.equal(P.defaults().melodyFillTheme, 'classic');
});

test('a short tune is heard twice, as the printer plays it, and a long one once', () => {
  assert.equal(M.ms('westminster_short'), 12100);
  assert.equal(M.ms('westminster'), 13200);
});
