// The type generator: the strict JSON reader, the shapes it infers from samples, the JSON Schema,
// TypeScript and GraphQL readers, every output language, and the JSON editing by path.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('../src/types-core.js');

const SAMPLE = `{
  "project": "Hinge bracket set.3mf",
  "printer": "X1 Carbon, workshop",
  "layerHeight": 0.16,
  "supports": false,
  "plates": [
    { "index": 1, "ink": "PLA Basic", "minutes": 134, "grams": 38.6 },
    { "index": 2, "ink": "PETG HF", "minutes": 52, "grams": 14.0, "note": null }
  ]
}`;

test('the JSON reader names the line and column of a mistake', () => {
  const cases = [
    ['{"a": 1,}', 'trailing comma', 1, 9],
    ['{\n  "a": 1\n  "b": 2\n}', 'A comma or } was expected', 3, 3],
    ["{'a': 1}", 'A key in double quotes', 1, 2],
    ['{"a": 1, "a": 2}', 'appears twice', 1, 10],
    ['[1, 2', 'A ] is missing', 1, 6],
    ['{"a": "x\ny"}', 'new line', 1, 9],
    ['', 'no JSON here', 1, 1],
    ['1 2', 'Only one value', 1, 3],
  ];
  for (const [text, words, line, column] of cases) {
    assert.throws(() => T.readJson(text), (e) => e.message.includes(words) && e.line === line && e.column === column, text);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(T.readJson(SAMPLE))), JSON.parse(SAMPLE));
});

test('a whole number written with a point stays a number, and is written back the same', () => {
  const v = T.readJson('{"grams": 14.0, "count": 14}');
  assert.ok(v.grams instanceof T.Float);
  const m = T.fromJson(v, 'Weight');
  assert.deepEqual(m.classes[0].fields.map((f) => f.type.k), ['number', 'integer']);
  assert.equal(T.writeJson(v), '{\n  "grams": 14.0,\n  "count": 14\n}');
});

test('a sample becomes named classes, with optional and nullable fields merged across items', () => {
  const m = T.fromJson(T.readJson(SAMPLE), 'print job');
  assert.deepEqual(m.classes.map((c) => c.name), ['PrintJob', 'Plate']);
  const plate = m.classes[1];
  const f = Object.fromEntries(plate.fields.map((x) => [x.json, x]));
  assert.equal(f.index.type.k, 'integer');
  assert.equal(f.grams.type.k, 'number');
  assert.equal(f.note.optional, true);
  assert.equal(f.note.type.k, 'null');
  assert.equal(m.classes[0].fields.find((x) => x.json === 'plates').type.of.cls, plate);
  // integers and decimals together make a number; a field null in one item is nullable
  const m2 = T.fromJson(T.readJson('[{"a": 1, "b": "x"}, {"a": 2.5, "b": null}]'), 'rows');
  const r = m2.classes[0];
  assert.equal(m2.top.k, 'array');
  assert.equal(r.name, 'Row');
  assert.equal(r.fields[0].type.k, 'number');
  assert.equal(r.fields[1].type.k, 'nullable');
  assert.equal(r.fields[1].type.of.k, 'string');
});

test('classes with the same fields become one class, and names never clash', () => {
  const m = T.fromJson(T.readJson('{"from": {"x": 1, "y": 2}, "to": {"x": 3, "y": 4}, "box": {"w": 1}, "boxes": [{"h": 2}]}'), 'Move');
  assert.deepEqual(m.classes.map((c) => c.name), ['Move', 'From', 'Box', 'Box2']);
  assert.equal(m.classes[0].fields[0].type.cls, m.classes[0].fields[1].type.cls);
  assert.equal(T.singular('entries'), 'entry');
  assert.equal(T.singular('boxes'), 'box');
  assert.equal(T.singular('status'), 'statusItem');
  assert.equal(T.pascal('layer_height'), 'LayerHeight');
  assert.equal(T.snake('layerHeight'), 'layer_height');
});

test('JSON Schema is read with references, required fields and null', () => {
  const schema = {
    title: 'Print job', type: 'object', required: ['project', 'plates'],
    properties: {
      project: { type: 'string' }, supports: { type: 'boolean' }, note: { type: ['string', 'null'] },
      plates: { type: 'array', items: { $ref: '#/$defs/plate' } }, mode: { enum: ['fast', 'fine'] },
    },
    $defs: { plate: { type: 'object', required: ['index'], properties: { index: { type: 'integer' }, next: { anyOf: [{ $ref: '#/$defs/plate' }, { type: 'null' }] } } } },
  };
  const m = T.fromSchema(schema);
  assert.deepEqual(m.classes.map((c) => c.name), ['PrintJob', 'Plate']);
  const f = Object.fromEntries(m.classes[0].fields.map((x) => [x.json, x]));
  assert.equal(f.project.optional, false);
  assert.equal(f.supports.optional, true);
  assert.equal(f.note.type.k, 'nullable');
  assert.equal(f.mode.type.k, 'string');
  const plate = m.classes[1];
  assert.equal(plate.fields[1].type.k, 'nullable');
  assert.equal(plate.fields[1].type.of.cls, plate, 'a class that refers to itself');
  assert.throws(() => T.fromSchema({ $ref: '#/$defs/missing' }), /points to nothing/);
});

test('TypeScript interfaces and types are read', () => {
  const m = T.fromTypeScript(`
    // a print job
    export interface PrintJob {
      project: string;
      plates: Plate[];
      note?: string | null;
      tags: Array<string>;
      size: { w: number; h: number };
    }
    export type Plate = { index: number; ink: "PLA" | "PETG"; done: boolean | undefined };
  `);
  assert.deepEqual(m.classes.map((c) => c.name), ['PrintJob', 'Plate', 'Size']);
  const f = Object.fromEntries(m.classes[0].fields.map((x) => [x.json, x]));
  assert.equal(f.plates.type.of.cls.name, 'Plate');
  assert.equal(f.note.optional, true);
  assert.equal(f.note.type.k, 'nullable');
  assert.equal(f.tags.type.of.k, 'string');
  assert.equal(m.classes[1].fields[2].optional, true);
  assert.throws(() => T.fromTypeScript('interface A { b: Missing }'), (e) => /Missing is used but not declared/.test(e.message) && e.line === 1);
  assert.throws(() => T.fromTypeScript('const a = 1;'), /Only interface and type/);
});

test('GraphQL types are read, with ! for required and lists', () => {
  const m = T.fromGraphQL(`
    "A print job"
    type PrintJob {
      id: ID!
      plates(first: Int = 10): [Plate!]!
      printer: Printer
      state: State!
    }
    type Plate { index: Int!, grams: Float }
    type Printer @key(fields: "id") { name: String! }
    enum State { QUEUED PRINTING DONE }
  `);
  assert.deepEqual(m.classes.map((c) => c.name), ['PrintJob', 'Plate', 'Printer']);
  const f = Object.fromEntries(m.classes[0].fields.map((x) => [x.json, x]));
  assert.equal(f.id.type.k, 'string');
  assert.equal(f.plates.type.k, 'array');
  assert.equal(f.plates.type.of.cls.name, 'Plate');
  assert.equal(f.printer.type.k, 'nullable');
  assert.equal(f.state.type.k, 'string');
  assert.equal(m.classes[1].fields[1].type.k, 'nullable');
});

test('every language writes the classes, its field names and its reading code', () => {
  const m = T.fromJson(T.readJson(SAMPLE), 'PrintJob');
  const expect = {
    typescript: ['export interface Plate {', '    layerHeight: number;', '    note?: null;', 'export function isPlate(value: unknown): value is Plate', 'export function toPrintJob(json: string): PrintJob'],
    python: ['@dataclass', 'class Plate:', '    layer_height: float', '    note: None = None', '    def from_dict(obj: Any) -> PrintJob:', 'plates=[Plate.from_dict(e) for e in obj["plates"]],'],
    rust: ['use serde::{Deserialize, Serialize};', 'pub struct PrintJob {', '    #[serde(rename = "layerHeight")]', '    pub layer_height: f64,', '    pub plates: Vec<Plate>,'],
    csharp: ['public partial class Plate', '    [JsonPropertyName("layerHeight")]', '    public double LayerHeight { get; set; }', 'public static class PrintJobJson'],
    go: ['package printjob', 'type PrintJob struct {', '`json:"layerHeight"`', '[]Plate', 'func UnmarshalPrintJob(data []byte) (PrintJob, error) {'],
    kotlin: ['@Serializable', 'data class Plate (', '    val layerHeight: Double,', '    val note: JsonElement? = null'],
    swift: ['struct Plate: Codable {', '    let layerHeight: Double', 'enum JSONValue: Codable {'],
    java: ['public record Plate(', '    @JsonProperty("layerHeight") double layerHeight,', '    @JsonProperty("plates") List<Plate> plates'],
    schema: ['"$schema": "https://json-schema.org/draft/2020-12/schema"', '"$ref": "#/$defs/PrintJob"', '"required": ['],
  };
  for (const l of T.LANGS) {
    const g = T.generate(m, { lang: l.id });
    for (const s of expect[l.id]) assert.ok(g.code.includes(s), `${l.label} should include ${s}\n${g.code}`);
    const just = T.generate(m, { lang: l.id, just: true });
    assert.ok(just.lines.length <= g.lines.length, `${l.label}: types only is no longer`);
  }
  const sch = JSON.parse(T.generate(m, { lang: 'schema' }).code);
  assert.deepEqual(sch.$defs.Plate.required, ['index', 'ink', 'minutes', 'grams']);
  assert.deepEqual(T.generate(m, { lang: 'typescript' }).classes[1].fields, ['index integer', 'ink string', 'minutes integer', 'grams number', 'note? null']);
});

test('the TypeScript reading code accepts the sample and refuses a wrong shape', () => {
  const m = T.fromJson(T.readJson(SAMPLE), 'PrintJob');
  const ts = T.generate(m, { lang: 'typescript' }).code;
  // drop the type annotations so plain JavaScript can run the checks
  const js = ts.replace(/^export interface[\s\S]*?^}\n/gm, '').replace(/export /g, '')
    .replace(/\(value: unknown\): value is \w+/g, '(value)').replace(/\(json: string\): \w+/g, '(json)').replace(/\(value: \w+\): string/g, '(value)')
    .replace(/const value: unknown/g, 'const value').replace(/ as Record<string, unknown>/g, '').replace(/ as \w+;/g, ';');
  const api = new Function(`${js}\nreturn { toPrintJob, isPlate };`)();
  assert.equal(api.toPrintJob(SAMPLE).plates.length, 2);
  assert.throws(() => api.toPrintJob('{"project": 3}'), /does not have the shape of PrintJob/);
  assert.equal(api.isPlate({ index: 1.5, ink: 'x', minutes: 1, grams: 1 }), false, 'an index must be whole');
});

test('names that are words of the language are changed so the code still compiles', () => {
  const m = T.fromJson(T.readJson('{"type": "a", "class": 1, "default": true}'), 'Thing');
  assert.ok(T.generate(m, { lang: 'python' }).code.includes('    class_: int'));
  assert.ok(T.generate(m, { lang: 'rust' }).code.includes('    pub r#type: String,'));
  assert.ok(T.generate(m, { lang: 'java' }).code.includes(' default_'));
  assert.ok(T.generate(m, { lang: 'go' }).code.includes('\tType '));
});

test('documents are edited by path, and the shape lock finds changed types', () => {
  const doc = T.readJson(SAMPLE);
  const ns = T.nodes(doc);
  assert.equal(ns.length, 1 + 5 + 2 + 4 + 5);
  assert.deepEqual(ns.slice(0, 3).map((n) => n.path), ['$', '$.project', '$.printer']);
  assert.equal(T.getAt(doc, '$.plates[1].ink'), 'PETG HF');
  const kept = T.shapeMap(doc);
  const changed = T.setAt(doc, '$.plates[0].minutes', T.convert(134, 'string'));
  assert.equal(T.getAt(changed, '$.plates[0].minutes'), '134');
  assert.equal(T.getAt(doc, '$.plates[0].minutes'), 134, 'the old document is unchanged');
  assert.deepEqual(T.shapeChanges(kept, changed), [{ path: '$.plates[0].minutes', was: 'number', now: 'string' }]);
  const back = T.setAt(changed, '$.plates[0].minutes', T.convert('134', 'integer'));
  assert.deepEqual(T.shapeChanges(kept, back), []);
  assert.equal(T.convert('38.6', 'integer'), 39);
  assert.equal(T.convert(0, 'boolean'), false);
  assert.equal(T.convert('yes', 'boolean'), true);
  assert.ok(T.convert(2, 'number') instanceof T.Float);
  assert.equal(T.typedValue('42', 'integer'), 42);
  assert.equal(T.typedValue('PLA "silk"', 'string'), 'PLA "silk"');
  assert.equal(T.getAt(T.setAt({ 'odd key': [1] }, '$["odd key"][0]', 5), '$["odd key"][0]'), 5);
});
