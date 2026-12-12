// The Type generator and JSON editor: types inferred from JSON, code in every target language,
// sources read back from their own text, JSONPath, edits that never change the original, and the
// window wiring.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const G = require('../ui/lib/typegen.js');

const ui = (f) => fs.readFileSync(path.join(__dirname, '..', ui.dir, f), 'utf8');
ui.dir = 'ui';
const JOB = {
  project: 'Hinge bracket set.3mf', printer: 'X1 Carbon, workshop', layerHeight: 0.16, supports: false,
  plates: [{ index: 1, ink: 'PLA Basic', minutes: 134, grams: 38.6 }, { index: 2, ink: 'PETG HF', minutes: 96, grams: 27.4 }],
};
const fields = (m) => Object.fromEntries(G.summary(m).map((c) => [c.name, c.fields]));

test('types are inferred from the print job, the top type last', () => {
  const m = G.fromJson(JOB, 'PrintJob');
  assert.deepStrictEqual(m.classes.map((c) => c.name), ['Plate', 'PrintJob']);
  const f = fields(m);
  assert.match(f.Plate, /index integer/);
  assert.match(f.Plate, /grams number/);
  assert.match(f.PrintJob, /plates Plate\[\]/);
  assert.match(f.PrintJob, /supports boolean/);
});

test('a field some items leave out is optional, and options change the model', () => {
  const m = G.fromJson({ items: [{ a: 1, b: 'x' }, { a: 2 }] }, 'Box');
  const item = m.classes.find((c) => c.name !== 'Box');
  assert.strictEqual(item.fields.find((x) => x.key === 'b').optional, true);
  assert.strictEqual(item.fields.find((x) => x.key === 'a').optional, false);
  const plain = G.fromJson(JOB, 'PrintJob', { plainNumbers: true });
  assert.doesNotMatch(fields(plain).Plate, /integer/);
});

test('every target language generates code that names both types', () => {
  const m = G.fromJson(JOB, 'PrintJob');
  assert.strictEqual(G.LANGS.length, 10);
  for (const l of G.LANGS) {
    for (const justTypes of [true, false]) {
      const code = G.generate(l.id, m, { justTypes });
      assert.ok(code.includes('Plate') && code.includes('PrintJob'), `${l.id} names both types`);
      assert.ok(!/undefined/.test(code), `${l.id} has no undefined`);
    }
  }
  assert.match(G.generate('go', m), /^package printjob/);
  assert.match(G.generate('typescript', m, { justTypes: true }), /export interface PrintJob/);
  assert.match(G.generate('typescript', m, { justTypes: true, tsAlias: true }), /export type PrintJob =/);
  assert.match(G.generate('python', m, { justTypes: true, pyTyped: true }), /TypedDict/);
  assert.match(G.generate('typescript', m, { justTypes: true, indent: 'tab' }), /\n\tproject: string;/);
});

test('TypeScript, GraphQL and JSON Schema read back to the same model', () => {
  const m = G.fromJson(JOB, 'PrintJob');
  const want = fields(m);
  for (const kind of ['typescript', 'graphql', 'schema']) {
    const back = G.read(kind, G.generate(kind, m, { justTypes: true }), 'PrintJob');
    // TypeScript has one number type, so whole numbers read back as number there.
    const w = kind === 'typescript' ? Object.fromEntries(Object.entries(want).map(([k, v]) => [k, v.replace(/integer/g, 'number')])) : want;
    assert.deepStrictEqual(fields(back), w, kind);
  }
});

test('JSONPath finds keys, items, wildcards and deep keys', () => {
  assert.deepStrictEqual(G.query(JOB, '$.layerHeight'), ['$.layerHeight']);
  assert.deepStrictEqual(G.query(JOB, '$.plates[1].ink'), ['$.plates[1].ink']);
  assert.deepStrictEqual(G.query(JOB, '$.plates[*].ink'), ['$.plates[0].ink', '$.plates[1].ink']);
  assert.deepStrictEqual(G.query(JOB, '$..grams'), ['$.plates[0].grams', '$.plates[1].grams']);
  assert.deepStrictEqual(G.query(JOB, "$['printer']"), ['$.printer']);
  assert.deepStrictEqual(G.query(JOB, '$.nothing'), []);
});

test('edits return a new document and leave the original as it was', () => {
  const before = JSON.stringify(JOB);
  const a = G.setAt(JOB, '$.plates[0].ink', 'PLA Matte');
  assert.strictEqual(a.plates[0].ink, 'PLA Matte');
  const b = G.removeAt(a, '$.plates[1]');
  assert.strictEqual(b.plates.length, 1);
  assert.strictEqual(JSON.stringify(JOB), before);
  assert.strictEqual(G.getAt(b, '$.plates[0].minutes'), 134);
  assert.strictEqual(G.convert('0.16', 'number'), 0.16);
  assert.strictEqual(G.convert(0.16, 'string'), '0.16');
  assert.strictEqual(G.convert('yes', 'boolean'), true);
  assert.strictEqual(G.parseCell('12'), 12);
  assert.strictEqual(G.parseCell('PLA'), 'PLA');
});

test('the tree lists every node with its path, type and depth', () => {
  const nodes = G.flatten(JOB);
  const lh = nodes.find((n) => n.path === '$.layerHeight');
  assert.strictEqual(lh.type, 'number');
  assert.strictEqual(nodes.find((n) => n.path === '$.plates[0].index').type, 'integer');
  assert.strictEqual(nodes.find((n) => n.path === '$.plates').type, 'array');
  assert.strictEqual(nodes.find((n) => n.path === '$.plates[1]').depth, 2);
});

test('a JSON error names its line and column', () => {
  const e = G.jsonError('{\n  "a": 1,\n}');
  assert.ok(e && e.line === 3 && e.column === 1, JSON.stringify(e));
  assert.strictEqual(G.jsonError('{"a": 1}'), null);
  assert.strictEqual(G.rootFromFile('print-job.json'), 'PrintJob');
  assert.strictEqual(G.singular('plates'), 'plate');
});

test('the window wires the editor through the Kit, with no raw markup', () => {
  const js = ui('types.js');
  assert.match(js, /const Kit = window\.Kit;/);
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML/);
  assert.match(js, /dataset: \{ g: 'cta' \}/);
  for (const v of ['Tree', 'Code', 'Split', 'Table']) assert.ok(js.includes(`'${v}'`), v);
  assert.match(js, /Lock the current shape/);
  assert.match(js, /No node matches this JSONPath\./);
  const html = ui('index.html');
  assert.match(html, /id="ws-types"/);
  assert.ok(html.indexOf('lib/typegen.js') < html.indexOf('types.js"></script>'));
  assert.match(ui('shell.js'), /'tools', 'types'[,\]]/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'preload.cjs'), 'utf8'), /textOpen/);
});
