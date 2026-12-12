// The file converter: what a file is from its bytes, output names that never overwrite, mesh,
// table, text and encoding converters that check what they wrote, the queue, and the window wiring.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const C = require('../convert.cjs');
const { makeProject } = require('./make-3mf.cjs');
const { zip } = require('../zip.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-convert-test-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const put = (name, data) => { const p = path.join(dir, name); fs.writeFileSync(p, data); return p; };
const tri = (a, b, c) => [...a, ...b, ...c];
// A cube of 12 triangles, then the same triangle twice and one with no area.
const CUBE = (() => {
  const v = [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0], [0, 0, 10], [10, 0, 10], [10, 10, 10], [0, 10, 10]];
  const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  return f.flatMap(([a, b, c]) => tri(v[a], v[b], v[c]));
})();
const run = (src, cid, tid, out) => C.convert(C.detect(src), cid, tid, out || path.join(dir, `out-${cid}-${tid}-${Math.random().toString(36).slice(2)}`), { workDir: dir });

test('the type comes from the bytes, not the name', () => {
  const p3 = makeProject(path.join(dir, 'Hinge bracket set.3mf'));
  assert.equal(C.detect(p3).type, '3mf');
  assert.equal(C.detect(put('looks like.txt', JSON.stringify({ a: 1 }))).type, 'json');
  assert.equal(C.detect(put('table.dat', 'name,grams\nPLA,38\nPETG,27\n')).type, 'csv');
  assert.equal(C.detect(put('cube.bin', C.stlBytes([{ name: 'Cube', pts: Float32Array.from(CUBE) }]))).type, 'stl');
  assert.equal(C.detect(put('packed', zlib.gzipSync(Buffer.from('hello')))).type, 'gzip');
  assert.equal(C.detect(put('pic.jpg', Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'))).type, 'png');
  const zipped = C.detect(put('notes.zip', zip([['a.txt', Buffer.from('a')]])));
  assert.equal(zipped.type, 'zip');
  assert.ok(zipped.why.length > 0);
});

test('a new name is used when the output name is taken, and nothing is overwritten', () => {
  const src = C.detect(put('Bracket.json', '[{"a":1}]'));
  const c = C.CONVERTERS.find((x) => x.id === 'json-csv');
  const first = C.planOutput(src, c, c.targets[0], null);
  assert.equal(first.name, 'Bracket.csv');
  assert.ok(!first.clash);
  fs.writeFileSync(first.path, 'kept');
  const second = C.planOutput(src, c, c.targets[0], null);
  assert.equal(second.name, 'Bracket (2).csv');
  assert.equal(second.clash, 'Bracket.csv');
  assert.equal(fs.readFileSync(first.path, 'utf8'), 'kept');
});

test('converters that need a library this app does not carry stay listed and cannot run', async () => {
  const step = C.CONVERTERS.find((x) => x.id === 'step');
  assert.match(step.missing, /OpenCascade/);
  assert.ok(!C.convertersFor('3mf').some((x) => x.id === 'step'));
  await assert.rejects(C.convert(C.detect(put('m.stl', C.stlBytes([{ name: 'C', pts: Float32Array.from(CUBE) }]))), 'step', 'step', path.join(dir, 'never.step')), /OpenCascade/);
  for (const cat of C.CATEGORIES) assert.ok(C.CONVERTERS.some((x) => x.cat === cat.id), cat.id);
});

test('a project becomes STL, OBJ and PLY with the same triangles', async () => {
  const src = makeProject(path.join(dir, 'Set.3mf'));
  const counts = [];
  for (const t of ['stl', 'obj', 'ply']) {
    const r = await run(src, '3mf-mesh', t, path.join(dir, `Set.${t}`));
    assert.ok(r.ok);
    assert.match(r.check, /triangle/);
    counts.push(Number(r.check.match(/([\d,]+) triangle/)[1].replace(/,/g, '')));
  }
  assert.ok(counts[0] > 0);
  assert.deepEqual(new Set(counts).size, 1, counts.join(' '));
  const each = await run(src, '3mf-mesh', 'stl-each', path.join(dir, 'Set objects'));
  assert.ok(each.folder);
  assert.ok(fs.readdirSync(each.out).every((f) => f.endsWith('.stl')));
});

test('repair drops repeated and flat triangles', async () => {
  const bad = [...CUBE, ...CUBE.slice(0, 9), ...tri([0, 0, 0], [5, 0, 0], [10, 0, 0])];
  const src = put('Bad.stl', C.stlBytes([{ name: 'Bad', pts: Float32Array.from(bad) }]));
  const r = await run(src, 'mesh-repair', 'stl', path.join(dir, 'Fixed.stl'));
  assert.equal(C.readStl(fs.readFileSync(r.out)).length / 9, 12);
  assert.match(r.note, /1/);
});

test('JSON and CSV go both ways, and an XLSX first sheet becomes CSV', async () => {
  const rows = [{ ink: 'PLA, Basic', grams: 38.6, ok: true }, { ink: 'PETG "HF"', grams: 27, ok: false }];
  const csv = await run(put('rows.json', JSON.stringify(rows)), 'json-csv', 'csv', path.join(dir, 'rows.csv'));
  const back = await run(csv.out, 'csv-json', 'json', path.join(dir, 'rows-back.json'));
  assert.deepEqual(JSON.parse(fs.readFileSync(back.out, 'utf8')), rows);
  const sheet = '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
    + '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>38.6</v></c></row></sheetData></worksheet>';
  const xlsx = put('book.xlsx', zip([
    ['[Content_Types].xml', Buffer.from('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>')],
    ['xl/workbook.xml', Buffer.from('<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Inks" sheetId="1" r:id="rId1"/></sheets></workbook>')],
    ['xl/_rels/workbook.xml.rels', Buffer.from('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>')],
    ['xl/sharedStrings.xml', Buffer.from('<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>ink</t></si><si><t>grams</t></si><si><t>PLA</t></si></sst>')],
    ['xl/worksheets/sheet1.xml', Buffer.from(sheet)],
  ]));
  assert.equal(C.detect(xlsx).type, 'xlsx');
  assert.deepEqual(C.xlsxRows(xlsx), [['ink', 'grams'], ['PLA', '38.6']]);
});

test('text encodings count what they lose, and line ends are changed', async () => {
  const src = put('note.txt', 'Ink 墨水 and café\r\nsecond line\r\n');
  const latin = await run(src, 'text-enc', 'latin1', path.join(dir, 'note-latin1.txt'));
  assert.match(latin.note, /2/);
  const lf = await run(src, 'line-end', 'lf', path.join(dir, 'note-lf.txt'));
  assert.ok(!fs.readFileSync(lf.out, 'utf8').includes('\r'));
});

test('gzip, Base64 and hex write files that read back the same', async () => {
  const data = Buffer.from('G1 X10 Y10\n'.repeat(500));
  const src = put('job.gcode', data);
  const gz = await run(src, 'gzip', 'gz', path.join(dir, 'job.gcode.gz'));
  assert.deepEqual(zlib.gunzipSync(fs.readFileSync(gz.out)), data);
  const b64 = await run(src, 'b64', 'b64', path.join(dir, 'job.b64'));
  assert.deepEqual(Buffer.from(fs.readFileSync(b64.out, 'utf8'), 'base64'), data);
  assert.match(C.hexDump(Buffer.from('ABC')), /41 42 43/);
});

test('the queue runs, cancels waiting jobs and can be paused', async () => {
  const src = C.detect(put('q.json', '[{"a":1},{"a":2}]'));
  const seen = [];
  const q = C.makeQueue({ deps: {}, workDir: dir, onChange: (s) => seen.push(s), parallel: 1 });
  q.setPaused(true);
  const a = q.add(src, 'json-csv', 'csv', null);
  const b = q.add(src, 'json-csv', 'csv', null);
  assert.notEqual(a.outName, b.outName);
  q.cancel(b.id);
  q.setPaused(false);
  for (let i = 0; i < 50 && q.list().jobs.find((j) => j.id === a.id).state !== 'done'; i++) await new Promise((r) => setTimeout(r, 20));
  const jobs = q.list().jobs;
  assert.equal(jobs.find((j) => j.id === a.id).state, 'done');
  assert.equal(jobs.find((j) => j.id === b.id).state, 'cancelled');
  assert.ok(seen.length > 2);
  q.clearDone();
  assert.equal(q.list().jobs.length, 0);
  const s = C.storage(dir, [{ state: 'waiting', size: 1000, converter: 'JSON to CSV' }]);
  assert.equal(s.need, 1000);
  assert.ok(s.free > 0);
});

test('the converter page is wired in', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const page = read('ui/convert.js');
  assert.ok(!/innerHTML/.test(page));
  assert.match(page, /const Kit = window\.Kit;/);
  assert.match(page, /data|dataset: \{ g: 'cta' \}/);
  assert.match(read('ui/index.html'), /id="ws-convert"[\s\S]*src="convert\.js"/);
  assert.match(read('ui/shell.js'), /'convert'[,\]]/);
  assert.match(read('preload.cjs'), /convert: \{/);
  assert.match(read('main.cjs'), /registerConvertIpc\(/);
});
