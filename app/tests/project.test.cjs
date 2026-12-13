// The Project screen: reading a 3MF project file, and the screen's own arithmetic.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readProject, readPicture, readAttachment, registerProjectIpc, parseXml, plainText } = require('../project.cjs');
const { openZip } = require('../cloud/unzip.cjs');
const { zip, makeProject, projectEntries, SAMPLE } = require('./make-3mf.cjs');
const P = require('../ui/lib/project.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-project-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const sample = makeProject(path.join(dir, 'hinge.3mf'));
const write = (name, entries) => { const f = path.join(dir, name); fs.writeFileSync(f, zip(entries)); return f; };
const without = (...names) => projectEntries().filter(([n]) => !names.includes(n));

test('reads the title, description, profile, plates and stored files of a project', () => {
  const p = readProject(sample);
  assert.strictEqual(p.ok, true);
  assert.strictEqual(p.title, SAMPLE.title);
  assert.strictEqual(p.titleFromFile, false);
  assert.strictEqual(p.designer, SAMPLE.designer);
  assert.strictEqual(p.license, SAMPLE.license);
  assert.strictEqual(p.printer, SAMPLE.printer);
  assert.strictEqual(p.process, SAMPLE.process);
  assert.strictEqual(p.fileName, 'hinge.3mf');
  assert.strictEqual(p.size, fs.statSync(sample).size);
  assert.deepStrictEqual(p.inks.map((i) => i.type), SAMPLE.inks.map((i) => i.type));
  assert.deepStrictEqual(p.inks.map((i) => i.slot), [1, 2, 3]);
  assert.strictEqual(p.plates.length, SAMPLE.plates.length);
  assert.deepStrictEqual(p.plates.map((x) => x.index), [1, 2, 3, 4]);
  for (const pl of p.plates) assert.match(pl.thumb, /^data:image\/png;base64,/);
  assert.ok(!/[<>]/.test(p.description), 'the description is plain text');
  assert.strictEqual(p.files.length, SAMPLE.files.length);
  assert.strictEqual(p.files.filter((f) => f.picture).length, 2);
  assert.deepStrictEqual(p.notes, []);
});

test('a plate that was not sliced has no time, and the totals leave it out', () => {
  const p = readProject(sample);
  const last = p.plates[3];
  assert.strictEqual(last.seconds, null);
  assert.strictEqual(last.sliced, false);
  assert.deepStrictEqual(last.inks, []);
  assert.strictEqual(p.totals.platesWithEstimate, 3);
  const t = P.totals(p, 1);
  assert.strictEqual(t.missing, 1);
  assert.strictEqual(t.seconds, SAMPLE.plates.reduce((a, x) => a + (x.seconds || 0), 0));
  assert.match(P.totalsText(p, 1), /1 plate has no estimate yet and is not counted\./);
});

test('counts how many of each part sit on a plate', () => {
  const p = readProject(sample);
  for (const [i, pl] of SAMPLE.plates.entries()) {
    const want = new Map();
    for (const o of pl.objects) want.set(SAMPLE.objects[o], (want.get(SAMPLE.objects[o]) || 0) + 1);
    assert.deepStrictEqual(p.plates[i].objects.map((o) => [o.name, o.count]).sort(), [...want].sort());
  }
});

test('a project with no title is named after its file', () => {
  const f = path.join(dir, 'No title here.3mf');
  makeProject(f, { ...SAMPLE, title: '' });
  const p = readProject(f);
  assert.strictEqual(p.title, 'No title here');
  assert.strictEqual(p.titleFromFile, true);
});

test('missing parts of a project become notes, not failures', () => {
  const p = readProject(write('bare.3mf', without('Metadata/slice_info.config', 'Metadata/project_settings.config')));
  assert.strictEqual(p.ok, true);
  assert.strictEqual(p.printer, '');
  assert.ok(p.plates.every((x) => x.seconds === null));
  assert.match(P.totalsText(p, 1), /None of them has been sliced/);
});

test('a damaged settings part is reported as a note and the rest still opens', () => {
  const entries = projectEntries().map(([n, d, o]) => (n === 'Metadata/project_settings.config' ? [n, '{ not json', o] : [n, d, o]));
  const p = readProject(write('badsettings.3mf', entries));
  assert.strictEqual(p.ok, true);
  assert.strictEqual(p.title, SAMPLE.title);
  assert.ok(p.notes.length >= 1);
  assert.ok(p.notes.every((n) => !/\u2013|\u2014/.test(n)));
});

test('refuses files that are not 3MF projects', () => {
  const txt = path.join(dir, 'plain.3mf');
  fs.writeFileSync(txt, 'this is not an archive at all, just some words in a file');
  assert.throws(() => readProject(txt), /Not a zip archive/);
  assert.throws(() => readProject(write('nomodel.3mf', [['readme.txt', 'hello']])), /not a 3MF project/);
  assert.throws(() => readProject(path.join(dir, 'missing.3mf')));
});

test('refuses a project whose model part fails its check', () => {
  const entries = projectEntries().map(([n, d, o]) => (n === 'Metadata/model_settings.config' ? [n, d, { ...o, badCrc: true }] : [n, d, o]));
  const p = readProject(write('badcrc.3mf', entries));
  assert.strictEqual(p.ok, true, 'the project still opens');
  assert.ok(p.notes.some((n) => /plate/i.test(n)), 'and says the plate list could not be read');
});

test('refuses Zip64 archives', () => {
  const buf = Buffer.from(zip([['3D/3dmodel.model', '<model/>']]));
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  buf.writeUInt16LE(0xffff, eocd + 10);
  const f = path.join(dir, 'zip64.3mf');
  fs.writeFileSync(f, buf);
  assert.throws(() => readProject(f), /Zip64/);
});

test('entries with unsafe names are left out of the archive listing', () => {
  const f = write('unsafe.zip', [['../escape.txt', 'x'], ['/abs.txt', 'x'], ['C:/drive.txt', 'x'], ['fine/ok.txt', 'x']]);
  const z = openZip(f);
  try { assert.deepStrictEqual(z.list().map((e) => e.name), ['fine/ok.txt']); } finally { z.close(); }
});

test('openZip checks every entry it reads and stops at its size limits', () => {
  const f = write('limits.zip', [['big.txt', 'a'.repeat(5000)], ['bad.txt', 'hello', { badCrc: true }], ['stored.txt', 'kept as is', { store: true }]]);
  const z = openZip(f);
  try {
    assert.strictEqual(z.read('stored.txt').toString(), 'kept as is');
    assert.strictEqual(z.read('big.txt').length, 5000);
    assert.throws(() => z.read('big.txt', { maxBytes: 100 }), /larger than expected/);
    assert.throws(() => z.read('bad.txt'), /failed its check/);
    assert.throws(() => z.read('nope.txt'), /Not in the archive/);
    assert.strictEqual(z.readHead('big.txt', { compressedBytes: 8 }).toString().replace(/a/g, ''), '');
  } finally { z.close(); }
  assert.throws(() => z.read('big.txt'), /closed/);
  assert.throws(() => openZip(f, { maxEntries: 2 }), /more entries than expected/);
});

test('only pictures stored with the project can be shown, only stored files saved', () => {
  const pic = readPicture(sample, 'Auxiliaries/Model Pictures/mounted-on-wall.png');
  assert.match(pic, /^data:image\/png;base64,/);
  assert.throws(() => readPicture(sample, 'Metadata/plate_1.png'), /not a picture stored with the project/);
  assert.throws(() => readPicture(sample, 'Auxiliaries/Others/hardware-list.csv'), /not a picture/);
  assert.throws(() => readPicture(sample, 'Auxiliaries/../3D/3dmodel.model'));
  assert.strictEqual(readAttachment(sample, 'Auxiliaries/Others/hardware-list.csv').toString(), 'Part,Count\nM4 x 30 screw,4\nWall plug,4\n');
  assert.throws(() => readAttachment(sample, '3D/3dmodel.model'), /not a file stored with the project/);
  assert.throws(() => readAttachment(sample, 'Auxiliaries/Others/none.csv'));
});

test('reading never changes the project file', () => {
  const before = fs.readFileSync(sample);
  readProject(sample); readPicture(sample, 'Auxiliaries/Model Pictures/mounted-on-wall.png'); readAttachment(sample, 'Auxiliaries/Others/hardware-list.csv');
  assert.ok(before.equals(fs.readFileSync(sample)));
});

test('the window can only read a project it was allowed to open', async () => {
  const handlers = new Map();
  const allowed = new Set();
  const saved = path.join(dir, 'copy.csv');
  let save = { canceled: false, filePath: saved };
  registerProjectIpc({
    ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [sample] }), showSaveDialog: async () => save },
    getWin: () => null,
    allow: (p) => { allowed.add(p); return p; },
    checked: (p) => { if (!allowed.has(p)) throw new Error('That file was not opened in this window.'); return p; },
    ext: new Set(['.3mf']),
  });
  assert.deepStrictEqual([...handlers.keys()].sort(), ['project:pick', 'project:picture', 'project:read', 'project:save-file', 'project:save-layout']);
  const refused = await handlers.get('project:read')(null, sample);
  assert.deepStrictEqual(refused, { ok: false, error: 'That file was not opened in this window.' });
  assert.strictEqual(await handlers.get('project:pick')(), sample);
  assert.strictEqual((await handlers.get('project:read')(null, sample)).title, SAMPLE.title);
  assert.strictEqual((await handlers.get('project:picture')(null, sample, 'Auxiliaries/Model Pictures/mounted-on-wall.png')).ok, true);
  assert.strictEqual((await handlers.get('project:picture')(null, sample, 'Metadata/plate_1.png')).ok, false);
  const r = await handlers.get('project:save-file')(null, sample, 'Auxiliaries/Others/hardware-list.csv');
  assert.deepStrictEqual(r, { ok: true, path: saved });
  assert.match(fs.readFileSync(saved, 'utf8'), /Wall plug,4/);
  save = { canceled: true };
  assert.deepStrictEqual(await handlers.get('project:save-file')(null, sample, 'Auxiliaries/Others/hardware-list.csv'), { ok: false, canceled: true });
  const bad = await handlers.get('project:save-file')(null, sample, '3D/3dmodel.model');
  assert.strictEqual(bad.ok, false);
});

test('parseXml reads tags, attributes and entities, and refuses deep nesting', () => {
  const t = parseXml('<?xml version="1.0"?><config><!-- note --><plate a="1 &amp; 2"><metadata key="k" value="&lt;v&gt;"/></plate><plate/></config>');
  const config = t.children.find((c) => c.tag === 'config');
  const plates = config.children.filter((c) => c.tag === 'plate');
  assert.strictEqual(plates.length, 2);
  assert.strictEqual(plates[0].attrs.a, '1 & 2');
  assert.strictEqual(plates[0].children[0].attrs.value, '<v>');
  assert.throws(() => parseXml('<a>'.repeat(80)), /nested too deeply/);
});

test('plainText strips markup from a description', () => {
  const s = plainText('&lt;p&gt;Two &lt;b&gt;plates&lt;/b&gt;.&lt;/p&gt;&lt;script&gt;alert(1)&lt;/script&gt;');
  assert.ok(!/[<>]/.test(s));
  assert.match(s, /Two plates\./);
});

test('times, weights and sizes read the way a person says them', () => {
  assert.strictEqual(P.duration(null), 'Not sliced');
  assert.strictEqual(P.duration(''), 'Not sliced');
  assert.strictEqual(P.duration(-5), 'Not sliced');
  assert.strictEqual(P.duration(20), 'Under a minute');
  assert.strictEqual(P.duration(41 * 60), '41 min');
  assert.strictEqual(P.duration(6720), '1 h 52 min');
  assert.strictEqual(P.duration(3600 * 51), '2 d 3 h');
  assert.strictEqual(P.grams(9), '9 g');
  assert.strictEqual(P.grams(58.24), '58.2 g');
  assert.strictEqual(P.grams(1250), '1.25 kg');
  assert.strictEqual(P.grams('x'), '');
  assert.strictEqual(P.fileSize(900), '900 B');
  assert.strictEqual(P.fileSize(4 * 1024 * 1024), '4.0 MB');
  assert.strictEqual(P.plural(1, 'plate'), '1 plate');
  assert.strictEqual(P.plural(3, 'plate'), '3 plates');
  assert.strictEqual(P.plateName({ index: 4, name: '' }), 'Plate 4');
  assert.strictEqual(P.objectsText({ objects: [] }), 'Nothing on this plate');
  assert.strictEqual(P.objectsText({ objects: [{ name: 'a', count: 1 }, { name: 'b', count: 2 }, { name: 'c', count: 1 }, { name: 'd', count: 1 }, { name: 'e', count: 1 }] }), '1 x a, 2 x b, 1 x c and 2 more');
});

test('sets to make multiply the parts and the Ink, and stay between 1 and 999', () => {
  const p = readProject(sample);
  assert.strictEqual(P.clampSets(0), 1);
  assert.strictEqual(P.clampSets('abc'), 1);
  assert.strictEqual(P.clampSets(2.9), 2);
  assert.strictEqual(P.clampSets(5000), 999);
  const one = P.partRows(p, 1); const three = P.partRows(p, 3);
  assert.strictEqual(one.length, three.length);
  for (const [i, r] of one.entries()) assert.strictEqual(three[i].total, r.perSet * 3);
  const ink1 = P.inkRows(p, 1); const ink3 = P.inkRows(p, 3);
  assert.ok(ink1.length >= 1);
  for (const [i, r] of ink1.entries()) assert.ok(Math.abs(ink3[i].total - r.perSet * 3) < 0.11);
  assert.strictEqual(P.totals(p, 2).seconds, P.totals(p, 1).seconds * 2);
});

test('the CSV quotes what needs quoting and never lets a cell run as a formula', () => {
  assert.strictEqual(P.cell('plain'), 'plain');
  assert.strictEqual(P.cell('a,b'), '"a,b"');
  assert.strictEqual(P.cell('say "hi"'), '"say ""hi"""');
  assert.strictEqual(P.cell('=SUM(A1)'), "'=SUM(A1)");
  assert.strictEqual(P.cell('@cmd'), "'@cmd");
  assert.strictEqual(P.cell('-12.5'), '-12.5');
  assert.strictEqual(P.cell(null), '');
  const p = readProject(sample);
  const lines = P.csv(p, 2).trimEnd().split('\r\n');
  assert.strictEqual(lines[0], 'Kind,Name,Plate or Ink,Per set,Total for 2 sets,Unit');
  assert.strictEqual(lines.length, 1 + P.partRows(p, 2).length + P.inkRows(p, 2).length);
  assert.ok(lines.some((l) => l.startsWith('Ink,')));
  const evil = { plates: [{ index: 1, name: '=HYPERLINK("x")', objects: [{ name: '+1+1', count: 1 }], inks: [] }], inks: [] };
  const out = P.csv(evil, 1);
  assert.ok(!/(^|,)[=+@]/m.test(out));
});

test('the Project screen is wired into the window', () => {
  const ui = path.join(__dirname, '..', 'ui');
  const html = fs.readFileSync(path.join(ui, 'index.html'), 'utf8');
  assert.match(html, /id="tab-project"[^>]*aria-controls="ws-project"/);
  assert.match(html, /<section id="ws-project"[^>]*aria-labelledby="tab-project"[^>]*hidden>/);
  assert.ok(html.indexOf('lib/project.js') < html.indexOf('src="project.js"'), 'the logic loads before the page script');
  assert.ok(html.indexOf('src="app.js"') < html.indexOf('src="project.js"'), 'and the page script after the one it calls');
  const js = fs.readFileSync(path.join(ui, 'project.js'), 'utf8');
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(js), 'file contents only ever reach the page as text');
  const buttons = js.match(/el\('button', \{[^\n]*class: 'g-btn[^\n]*/g) || [];
  assert.ok(buttons.length >= 5);
  for (const b of buttons) assert.match(b, /Kit\.icon\(/, `a button without an icon: ${b.slice(0, 90)}`);
  for (const b of js.match(/el\('button', \{[^\n]*class: 'g-ibtn[^\n]*/g) || []) assert.match(b, /'aria-label'/);
  assert.ok(!/\u2013|\u2014/.test(js + fs.readFileSync(path.join(ui, 'lib', 'project.js'), 'utf8')));
  const preload = fs.readFileSync(path.join(__dirname, '..', 'preload.cjs'), 'utf8');
  for (const ch of ['project:pick', 'project:read', 'project:picture', 'project:save-file']) assert.ok(preload.includes(`'${ch}'`), ch);
});

test('a project file that cannot be read asks for a project, not a model', () => {
  const Problems = require('../ui/lib/problems.js');
  const kind = Problems.KINDS['file-unreadable'];
  const text = JSON.stringify({ r: kind.recover({ fileKind: 'project' }), a: kind.actions({ fileKind: 'project' }) });
  assert.match(JSON.stringify(kind.actions({ fileKind: 'gcode' })), /open-gcode/);
  assert.match(JSON.stringify(kind.actions({})), /open-model/);
  assert.match(text, /3MF project file/);
  assert.match(text, /open-project/);
});

test('plainText turns the HTML spaces and marks a model site leaves in a description into text', () => {
  // As a project from a model site stores it: escaped twice, with an empty paragraph of a no-break space.
  const s = plainText('&amp;lt;p&amp;gt;Grow&amp;lt;/p&amp;gt;&amp;lt;p&amp;gt;&amp;amp;nbsp;&amp;lt;/p&amp;gt;&amp;lt;p&amp;gt;Fold &amp;amp;amp; store&amp;amp;hellip; at 20&amp;amp;deg;C&amp;lt;/p&amp;gt;');
  assert.ok(!/&[a-z]+;/.test(s), s);
  assert.strictEqual(s, 'Grow\n\nFold & store... at 20°C');
});

test('plates without a saved picture can be drawn from their own models', () => {
  const os = require('node:os');
  const { makeProject } = require('./make-3mf.cjs');
  const { plateShapes } = require('../project-meshes.cjs');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-shapes-')), 'p.3mf');
  makeProject(file);
  const plates = plateShapes(file);
  assert.ok(plates.length >= 1);
  const drawn = plates.filter((p) => p.tris.length);
  assert.ok(drawn.length >= 1, 'at least one plate has triangles to draw');
  for (const p of drawn) {
    assert.equal(p.tris.length % 7, 0);
    assert.ok(p.box[2] > p.box[0] && p.box[3] > p.box[1]);
    for (let i = 6; i < p.tris.length; i += 7) assert.ok(p.tris[i] >= 0 && p.tris[i] <= 1);
  }
});
