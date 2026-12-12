// Project notes: the rich text model keeps words, marks, lists, tables and safe links and nothing
// else; the store keeps notes per project with revisions, plain plate labels and settings, and never
// touches the project file; and the window wiring.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const R = require('../ui/lib/richdoc.js');
const { createNotes } = require('../notes.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-notes-test-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const DOC = { blocks: [
  { t: 'h1', runs: [{ text: 'Print notes' }] },
  { t: 'p', runs: [{ text: 'Use a ' }, { text: 'glue', b: true }, { text: ' stick', b: true }, { text: ' on the plate.' }] },
  { t: 'ul', items: [[{ text: 'Dry PETG HF first.' }], [{ text: 'Brim on plate 2.' }]] },
  { t: 'table', rows: [['Plate', 'Ink'], ['Plate 1', 'PLA Basic']] },
] };

test('only known blocks, marks and safe links are kept', () => {
  const d = R.normalize({ blocks: [
    { t: 'script', runs: [{ text: 'alert(1)' }] },
    { t: 'p', runs: [{ text: 'a', b: 1, style: 'x' }, { text: 'b', b: true }, { text: 'c', href: 'javascript:alert(1)' }, { text: 'd', href: 'https://example.com/x' }, { text: 'e', href: 'file:///etc/passwd' }] },
    { t: 'ol', items: [[], [{ text: 'one' }]] },
    { t: 'table', rows: [['A', 'B'], ['1']] },
  ] });
  assert.deepEqual(d.blocks.map((b) => b.t), ['p', 'ol', 'table']);
  assert.deepEqual(d.blocks[0].runs, [{ text: 'ab', b: true }, { text: 'c' }, { text: 'd', href: 'https://example.com/x' }, { text: 'e' }]);
  assert.equal(d.blocks[1].items.length, 1);
  assert.deepEqual(d.blocks[2].rows[1], ['1', '']);
  assert.equal(R.safeHref('mailto:ink@example.com'), 'mailto:ink@example.com');
  assert.equal(R.safeHref('http://example.com'), '');
});

test('plain text, words and the title come from the model', () => {
  assert.equal(R.title(DOC), 'Print notes');
  assert.match(R.plain(DOC), /^Print notes\nUse a glue stick on the plate\.\n- Dry PETG HF first\.\n- Brim on plate 2\.\nPlate\tInk\nPlate 1\tPLA Basic$/);
  assert.equal(R.words({ blocks: [{ t: 'p', runs: [{ text: 'Dry PETG HF at 65 °C for 6 hours.' }] }] }), 9);
  assert.equal(R.title({ blocks: [] }), '');
});

test('notes are kept per project, newest first, and the project file is never touched', () => {
  const project = path.join(dir, 'Hinge bracket set.3mf');
  fs.writeFileSync(project, 'project bytes');
  const before = fs.statSync(project).mtimeMs;
  const s = createNotes(path.join(dir, 'store'));
  const a = s.create(project, DOC);
  const b = s.create(project);
  assert.equal(a.title, 'Print notes');
  assert.equal(b.title, 'New note');
  const l = s.list(project);
  assert.equal(l.project.name, 'Hinge bracket set.3mf');
  assert.equal(l.notes.length, 2);
  assert.equal(s.list(path.join(dir, 'Other.3mf')).notes.length, 0);
  assert.equal(s.list('').project, null);
  assert.equal(fs.readFileSync(project, 'utf8'), 'project bytes');
  assert.equal(fs.statSync(project).mtimeMs, before);
  assert.ok(!fs.readdirSync(path.join(dir, 'store')).some((f) => f.endsWith('.tmp')));
});

test('a save keeps the earlier text, and putting it back keeps the replaced text too', () => {
  const project = path.join(dir, 'History.3mf');
  const s = createNotes(path.join(dir, 'store'));
  const n = s.create(project, DOC);
  assert.equal(s.save(project, n.id, DOC).changed, false);
  const r = s.save(project, n.id, { blocks: [{ t: 'h1', runs: [{ text: 'Second draft' }] }] });
  assert.ok(r.changed);
  const h = s.history(project, n.id);
  assert.equal(h.length, 1);
  assert.equal(h[0].title, 'Print notes');
  const back = s.restore(project, n.id, h[0].at);
  assert.equal(back.title, 'Print notes');
  assert.equal(s.history(project, n.id)[0].title, 'Second draft');
  assert.throws(() => s.restore(project, n.id, 1), /not there/);
  assert.ok(s.remove(project, n.id));
  assert.throws(() => s.get(project, n.id), /not there/);
});

test('a plate label is one plain line of at most 40 characters', () => {
  const project = path.join(dir, 'Labels.3mf');
  const s = createNotes(path.join(dir, 'store'));
  assert.equal(s.label(project, 2, 'Brackets\nPETG HF').label, 'Brackets PETG HF');
  assert.equal(s.label(project, 1, 'x'.repeat(60)).label.length, 40);
  assert.deepEqual(s.list(project).labels, { 1: 'x'.repeat(40), 2: 'Brackets PETG HF' });
  s.label(project, 1, '');
  assert.deepEqual(Object.keys(s.list(project).labels), ['2']);
  assert.throws(() => s.label(project, 0, 'x'), /no such plate/);
});

test('settings take only known values', () => {
  const s = createNotes(path.join(dir, 'settings'));
  assert.deepEqual(s.settings(), { autosave: true, spell: 'en-GB', toolbar: 'full' });
  assert.deepEqual(s.settings({ autosave: false, spell: 'fr-CA', toolbar: 'minimal' }), { autosave: false, spell: 'fr-CA', toolbar: 'minimal' });
  assert.deepEqual(s.settings({ spell: '../../x', toolbar: 'huge' }), { autosave: false, spell: 'fr-CA', toolbar: 'minimal' });
});

test('a note too long to keep is refused', () => {
  const s = createNotes(path.join(dir, 'big'));
  const big = { blocks: Array.from({ length: 1500 }, () => ({ t: 'p', runs: [{ text: 'x'.repeat(2000) }] })) };
  assert.throws(() => s.create('', big), /too long/);
});

test('the notes page is wired in and builds its text without HTML strings', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const page = read('ui/notes.js');
  assert.ok(!/innerHTML|insertHTML|outerHTML/.test(page));
  assert.match(page, /new DOMParser\(\)\.parseFromString/);
  assert.ok(!/innerHTML|insertAdjacentHTML/.test(read('ui/lib/richdoc.js')));
  assert.match(read('ui/index.html'), /id="ws-notes"[\s\S]*src="lib\/richdoc\.js"[\s\S]*src="notes\.js"/);
  assert.match(read('ui/shell.js'), /'notes'[,\]]/);
  assert.match(read('ui/project.js'), /btn-project-notes/);
  assert.match(read('main.cjs'), /registerNotesIpc\(/);
});
