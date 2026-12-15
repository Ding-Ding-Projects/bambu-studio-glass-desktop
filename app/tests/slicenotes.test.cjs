// Tests for the notes the slicer leaves after a slice, and when they keep a plate from printing.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Notes = require('../ui/lib/slicenotes.js');
const Problems = require('../ui/lib/problems.js');

test('a clean slice has no notes and prints', () => {
  const clean = { ok: true, gcode_check: 0, toolpath_outside: false, conflict: null, slice_warnings: [], step_warnings: [], unprintable_filaments: [], warnings: [] };
  assert.deepEqual(Notes.notes(clean), []);
  assert.equal(Notes.blocks(clean), '');
  assert.equal(Notes.blocks({}), '');
});

test('a G-code path out of a hotend reach names the Inks and the hotend, and stops Print as Bambu Studio does', () => {
  const r = { gcode_check: 1, gcode_check_area: [{ extruder: 1, filaments: [1, 3] }] };
  const [note] = Notes.notes(r);
  assert.equal(note.level, 'error');
  assert.equal(note.text, 'Inks 2, 4 are on the right hotend, but the G-code path goes beyond what the right hotend can reach.');
  assert.match(Notes.blocks(r), /beyond what a hotend can reach/);
});

test('the per-hotend lists name a hotend only when Bambu Studio would (bit 0 or 1)', () => {
  const r = { gcode_check: 4, gcode_check_area: [{ extruder: 0, filaments: [0] }], toolpath_outside: true };
  const texts = Notes.notes(r).map((n) => n.text);
  assert.deepEqual(texts, ['A G-code path goes beyond the boundary of the plate.']);
  assert.match(Notes.blocks(r), /boundary of the plate/);
});

test('crossing paths warn but still print; a heavy print warns but still prints', () => {
  const crossing = { conflict: { object1: 'Cube', object2: 'Cube2', layer: 11, height: 2.4 } };
  assert.match(Notes.notes(crossing)[0].text, /^G-code paths cross at layer 12\. .*\(Cube and Cube2\)\.$/);
  assert.equal(Notes.blocks(crossing), '');
  const heavy = { gcode_check: 1 << 11 };
  assert.equal(Notes.notes(heavy)[0].level, 'warn');
  assert.equal(Notes.blocks(heavy), '');
});

test('an Ink that cannot go on the plate surface stops Print', () => {
  const r = { unprintable_filaments: [2] };
  assert.equal(Notes.notes(r)[0].text, "Ink 3 cannot be printed straight onto this plate's surface.");
  assert.ok(Notes.blocks(r));
});

test('the engine G-code warnings use Bambu Studio words, with Ink and hotend', () => {
  const r = { slice_warnings: [
    { msg: 'the_actual_nozzle_hrc_smaller_than_the_required_nozzle_hrc', level: 1, error_code: '1000C003' },
    { msg: 'not_generate_timelapse', level: 1 },
    { msg: 'smooth_timelapse_without_prime_tower', level: 1 },
  ] };
  const texts = Notes.notes(r).map((n) => n.text);
  assert.equal(texts.length, 2, 'Bambu Studio shows nothing for not_generate_timelapse');
  assert.match(texts[0], /hotend hardness an Ink needs/);
  assert.match(texts[1], /prime tower is off/);
});

test('step warnings say Ink and Ink Dispenser, never filament or AMS', () => {
  const r = { step_warnings: [{ text: 'Filament 2 in the AMS is too wet, filaments may break', critical: true }, { text: 'filament 2 in the AMS is too wet,  filaments may break', critical: false }] };
  const notes = Notes.notes(r);
  assert.equal(notes.length, 1, 'the same sentence is shown once');
  assert.equal(notes[0].text, 'Ink 2 in the Ink Dispenser is too wet, Inks may break');
  assert.equal(notes[0].level, 'warn');
});

test('errors come first and the headline counts them', () => {
  const notes = Notes.notes({ step_warnings: [{ text: 'Just a note', critical: false }], toolpath_outside: true });
  assert.deepEqual(notes.map((n) => n.level), ['error', 'info']);
  assert.equal(Notes.headline(notes), '1 problem to fix before printing');
  assert.equal(Notes.headline([{ level: 'warn' }, { level: 'warn' }]), '2 things to check before printing');
  assert.equal(Notes.headline([]), '');
});

test('the Problems entry needs the person only when the slice cannot be sent', () => {
  const notes = Notes.notes({ toolpath_outside: true });
  const blocked = Problems.make('slice-notes', { notes, block: Notes.blocks({ toolpath_outside: true }) });
  assert.equal(blocked.severity, 'needs');
  assert.equal(blocked.code, 'BSG-SLC-03');
  assert.match(blocked.kept, /Print plate and Export stay off/);
  const info = Problems.make('slice-notes', { notes: Notes.notes({ step_warnings: [{ text: 'Just a note' }] }), block: '' });
  assert.equal(info.severity, 'info');
});

test('the window loads the notes, shows them on the slice card and guards Send, Print and Export', () => {
  const ui = path.join(__dirname, '..', 'ui');
  const html = fs.readFileSync(path.join(ui, 'index.html'), 'utf8');
  assert.ok(html.indexOf('lib/slicenotes.js') > html.indexOf('lib/problems.js'));
  assert.match(html, /id="slice-notes"/);
  const app = fs.readFileSync(path.join(ui, 'app.js'), 'utf8');
  assert.match(app, /BsgSliceNotes\.notes\(res\)/);
  assert.match(fs.readFileSync(path.join(ui, 'sendprint.js'), 'utf8'), /ui\.printBlock\(path\)/);
  assert.match(fs.readFileSync(path.join(ui, 'previewpage.js'), 'utf8'), /btn-print-plate'\)\.disabled = !s \|\| !!block/);
});

test('plate checks from the slicer become warnings with Ink words and never block printing', () => {
  const result = { plate_checks: [
    { id: 'mix-pla-petg', params: {} },
    { id: 'brittle', params: { type: 'PPS-CF' } },
    { id: 'no-prime-tower' },
    { id: 'tpu-nozzle-many', params: { nozzle: 'TPU High Flow' } },
    { id: 'high-temp-wrapping', params: { types: ['PC', 'PA'] } },
    { id: 'flush-zero' },
    { id: 'not-a-check' },
  ] };
  const items = Notes.notes(result);
  assert.equal(items.length, 6);
  assert.ok(items.every((n) => n.level === 'warn'));
  assert.ok(items.every((n) => !/filament/i.test(n.text)));
  assert.match(items.find((n) => n.id === 'plate-brittle').text, /PPS-CF/);
  assert.match(items.find((n) => n.id === 'plate-high-temp-wrapping').text, /PC, PA/);
  assert.equal(Notes.blocks(result), '');
});
