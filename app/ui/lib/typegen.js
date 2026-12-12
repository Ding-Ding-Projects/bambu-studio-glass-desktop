// Type generator rules, shared by the window and the tests: a model of classes and fields is read
// from JSON values, a JSON Schema, TypeScript interfaces or GraphQL types, and written out as
// types in ten languages, with or without the code that reads and writes JSON. It also holds the
// small JSONPath reader the JSON editor uses. Everything runs on this computer.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgTypegen = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LANGS = [
    { id: 'typescript', label: 'TypeScript', ext: 'ts' },
    { id: 'python', label: 'Python', ext: 'py' },
    { id: 'rust', label: 'Rust', ext: 'rs' },
    { id: 'csharp', label: 'C#', ext: 'cs' },
    { id: 'go', label: 'Go', ext: 'go' },
    { id: 'kotlin', label: 'Kotlin', ext: 'kt' },
    { id: 'swift', label: 'Swift', ext: 'swift' },
    { id: 'java', label: 'Java', ext: 'java' },
    { id: 'schema', label: 'JSON Schema', ext: 'schema.json' },
    { id: 'graphql', label: 'GraphQL', ext: 'graphql' },
  ];
  const SOURCES = [
    { id: 'json', label: 'JSON' },
    { id: 'schema', label: 'JSON Schema' },
    { id: 'typescript', label: 'TypeScript' },
    { id: 'graphql', label: 'GraphQL' },
  ];
  const LEAF = ['string', 'number', 'integer', 'boolean', 'null'];
  // Options every language reads, with their defaults.
  const OPTIONS = [
    { id: 'rootName', label: 'Name of the top type', def: '', hint: 'Empty takes it from the file name.' },
    { id: 'allOptional', label: 'Every field optional', def: false, hint: 'Off: a field is optional only when some items leave it out.' },
    { id: 'plainNumbers', label: 'Whole numbers as plain numbers', def: false, hint: 'Off: values with no decimals become integers.' },
    { id: 'indent', label: 'Indent', def: '4', choices: [['4', '4 spaces'], ['2', '2 spaces'], ['tab', 'Tab']], hint: 'The board and most styles use 4 spaces.' },
    { id: 'tsAlias', label: 'TypeScript: type aliases instead of interfaces', def: false, hint: 'Off: interface.' },
    { id: 'pyTyped', label: 'Python: TypedDict instead of dataclasses', def: false, hint: 'Off: dataclasses.' },
  ];
  const defaults = () => Object.fromEntries(OPTIONS.map((o) => [o.id, o.def]));

  // ---------- Names ----------
  const words = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean);
  const pascal = (s) => words(s).map((w) => w[0].toUpperCase() + w.slice(1)).join('') || 'Item';
  const camel = (s) => { const p = pascal(s); return p[0].toLowerCase() + p.slice(1); };
  const snake = (s) => words(s).map((w) => w.toLowerCase()).join('_') || 'item';
  function singular(s) {
    if (/ies$/i.test(s)) return s.replace(/ies$/i, 'y');
    if (/(ss|sh|ch|x)es$/i.test(s)) return s.replace(/es$/i, '');
    if (/[^s]s$/i.test(s)) return s.slice(0, -1);
    return `${s}Item`;
  }
  const rootFromFile = (name) => pascal(String(name || 'root').replace(/\.(schema\.)?(json|ts|graphql|gql)$/i, '')) || 'Root';

  // ---------- Types ----------
  // A type: { k: 'string'|'number'|'integer'|'boolean'|'null'|'any'|'array'|'ref', of?, ref?, nullable? }
  const T = (k, more) => ({ k, ...more });
  function leafOf(v) {
    if (v === null) return 'null';
    if (typeof v === 'string') return 'string';
    if (typeof v === 'boolean') return 'boolean';
    if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number';
    return Array.isArray(v) ? 'array' : 'object';
  }
  function merge(a, b) {
    if (!a) return b;
    if (!b) return a;
    if (a.k === 'null') return { ...b, nullable: true };
    if (b.k === 'null') return { ...a, nullable: true };
    const nullable = a.nullable || b.nullable || undefined;
    if (a.k === b.k) {
      if (a.k === 'array') return T('array', { of: merge(a.of, b.of), nullable });
      return { ...a, nullable };
    }
    if ((a.k === 'integer' && b.k === 'number') || (a.k === 'number' && b.k === 'integer')) return T('number', { nullable });
    return T('any', { nullable });
  }

  // Reads a model from a JSON value. Arrays of objects become one class; a field missing from
  // some of its objects is optional.
  function fromJson(value, rootName = 'Root', opts = {}) {
    const classes = new Map();
    const unique = (base) => { let n = base, i = 2; while (classes.has(n) && classes.get(n).__busy !== base) n = `${base}${i++}`; return n; };
    function objectClass(objs, name) {
      const cname = unique(pascal(name));
      const cls = { name: cname, fields: [], __busy: pascal(name) };
      classes.set(cname, cls);
      const keys = [];
      for (const o of objs) for (const k of Object.keys(o)) if (!keys.includes(k)) keys.push(k);
      for (const k of keys) {
        const vals = objs.filter((o) => Object.prototype.hasOwnProperty.call(o, k)).map((o) => o[k]);
        cls.fields.push({ key: k, type: typeOfValues(vals, k), optional: opts.allOptional || vals.length < objs.length });
      }
      delete cls.__busy;
      return cname;
    }
    function typeOfValues(vals, key) {
      let t = null;
      const objs = vals.filter((v) => v && typeof v === 'object' && !Array.isArray(v));
      const arrs = vals.filter(Array.isArray);
      for (const v of vals) {
        const k = leafOf(v);
        if (k === 'object' || k === 'array') continue;
        t = merge(t, T(opts.plainNumbers && k === 'integer' ? 'number' : k));
      }
      if (objs.length) t = merge(t, T('ref', { ref: objectClass(objs, key) }));
      if (arrs.length) t = merge(t, T('array', { of: typeOfValues(arrs.flat(), singular(key)) || T('any') }));
      return t || T('any');
    }
    const top = typeOfValues([value], rootName);
    const out = [...classes.values()];
    // The top class goes last, as in most hand-written files, so every type is declared before use.
    return { classes: out.reverse(), top, root: top.k === 'ref' ? top.ref : null };
  }

  // ---------- Other sources ----------
  function fromSchema(text, rootName = 'Root') {
    const schema = typeof text === 'string' ? JSON.parse(text) : text;
    const defs = schema.definitions || schema.$defs || {};
    const classes = [];
    const seen = new Set();
    function typeOf(s, name) {
      if (!s || typeof s !== 'object') return T('any');
      if (s.$ref) { const n = String(s.$ref).split('/').pop(); if (!seen.has(n) && defs[n]) cls(defs[n], n); return T('ref', { ref: pascal(n) }); }
      let types = [].concat(s.type || (s.properties ? 'object' : s.items ? 'array' : []));
      const nullable = types.includes('null') || undefined;
      types = types.filter((x) => x !== 'null');
      const k = types.length === 1 ? types[0] : types.length ? 'any' : 'any';
      if (k === 'object') return s.properties ? T('ref', { ref: cls(s, s.title || name), nullable }) : T('any', { nullable });
      if (k === 'array') return T('array', { of: typeOf(s.items, singular(name)), nullable });
      return T(LEAF.includes(k) ? k : 'any', { nullable });
    }
    function cls(s, name) {
      const n = pascal(name);
      if (seen.has(n)) return n;
      seen.add(n);
      const c = { name: n, fields: [] };
      const req = new Set(s.required || []);
      for (const [k, v] of Object.entries(s.properties || {})) c.fields.push({ key: k, type: typeOf(v, k), optional: !req.has(k) });
      classes.push(c);
      return n;
    }
    const top = typeOf(schema, schema.title || rootName);
    for (const [n, d] of Object.entries(defs)) if (!seen.has(pascal(n))) cls(d, n);
    return { classes, top, root: top.k === 'ref' ? top.ref : null };
  }

  const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1').replace(/#.*$/gm, (m) => m);
  function tsType(src) {
    let s = src.trim().replace(/;$/, '');
    let nullable;
    const parts = s.split('|').map((x) => x.trim()).filter(Boolean);
    if (parts.some((p) => p === 'null' || p === 'undefined')) { nullable = true; s = parts.filter((p) => p !== 'null' && p !== 'undefined').join(' | '); }
    if (s.includes('|')) return T('any', { nullable });
    let m;
    if ((m = s.match(/^(.*)\[\]$/))) return T('array', { of: tsType(m[1]), nullable });
    if ((m = s.match(/^(?:Array|ReadonlyArray)<(.*)>$/))) return T('array', { of: tsType(m[1]), nullable });
    if (s === 'string' || /^'.*'$|^".*"$/.test(s)) return T('string', { nullable });
    if (s === 'number') return T('number', { nullable });
    if (s === 'bigint') return T('integer', { nullable });
    if (s === 'boolean' || s === 'true' || s === 'false') return T('boolean', { nullable });
    if (s === 'null') return T('null');
    if (/^[A-Z]\w*$/.test(s)) return T('ref', { ref: s, nullable });
    return T('any', { nullable });
  }
  function fromTypeScript(text) {
    const src = stripComments(text);
    const classes = [];
    const re = /(?:export\s+)?(?:interface\s+(\w+)(?:\s+extends\s+[\w\s,]+)?|type\s+(\w+)\s*=)\s*\{([\s\S]*?)\}/g;
    let m;
    while ((m = re.exec(src))) {
      const c = { name: m[1] || m[2], fields: [] };
      for (const line of m[3].split(/[;\n]/)) {
        const f = line.trim().match(/^(?:readonly\s+)?["']?([\w$-]+)["']?(\?)?\s*:\s*(.+?),?$/);
        if (f) c.fields.push({ key: f[1], type: tsType(f[3]), optional: !!f[2] });
      }
      classes.push(c);
    }
    if (!classes.length) throw new Error('No interface or object type was found. Write one like: interface Plate { index: number }');
    const root = classes[classes.length - 1].name;
    return { classes, top: T('ref', { ref: root }), root };
  }
  function gqlType(src) {
    const s = src.trim();
    const req = s.endsWith('!');
    const b = req ? s.slice(0, -1) : s;
    const nullable = req ? undefined : true;
    const m = b.match(/^\[(.*)\]$/);
    if (m) return T('array', { of: gqlType(m[1]), nullable });
    const map = { String: 'string', ID: 'string', Int: 'integer', Float: 'number', Boolean: 'boolean' };
    return map[b] ? T(map[b], { nullable }) : T('ref', { ref: b, nullable });
  }
  function fromGraphql(text) {
    const src = text.replace(/#.*$/gm, '').replace(/"""[\s\S]*?"""/g, '');
    const classes = [];
    const re = /(?:type|input|interface)\s+(\w+)(?:\s+implements\s+[\w\s&]+)?\s*\{([\s\S]*?)\}/g;
    let m;
    while ((m = re.exec(src))) {
      const c = { name: m[1], fields: [] };
      for (const line of m[2].split(/\n|,/)) {
        const f = line.trim().match(/^(\w+)\s*(?:\([^)]*\))?\s*:\s*([\w[\]!]+)/);
        if (f) { const t = gqlType(f[2]); c.fields.push({ key: f[1], type: { ...t, nullable: undefined }, optional: !!t.nullable }); }
      }
      classes.push(c);
    }
    if (!classes.length) throw new Error('No type was found. Write one like: type Plate { index: Int! }');
    const root = classes[classes.length - 1].name;
    return { classes, top: T('ref', { ref: root }), root };
  }
  function read(kind, text, rootName) {
    if (kind === 'schema') return fromSchema(text, rootName);
    if (kind === 'typescript') return fromTypeScript(text);
    if (kind === 'graphql') return fromGraphql(text);
    return fromJson(JSON.parse(text), rootName);
  }

  // ---------- Writers ----------
  function writer(lang, model, o) {
    const ind = o.indent === 'tab' ? '\t' : ' '.repeat(Number(o.indent) || 4);
    const just = !!o.justTypes;
    const L = [];
    const opt = (f) => f.optional || o.allOptional;
    const nul = (f) => f.type.nullable || opt(f);
    const map = {
      typescript: (t) => (t.k === 'array' ? `${wrapTs(map.typescript(t.of))}[]` : t.k === 'ref' ? t.ref : t.k === 'integer' ? 'number' : t.k === 'null' ? 'null' : t.k) + (t.nullable ? ' | null' : ''),
      python: (t) => { const b = t.k === 'array' ? `List[${map.python(t.of)}]` : t.k === 'ref' ? t.ref : { string: 'str', number: 'float', integer: 'int', boolean: 'bool', null: 'None', any: 'Any' }[t.k]; return t.nullable ? `Optional[${b}]` : b; },
      rust: (t) => { const b = t.k === 'array' ? `Vec<${map.rust(t.of)}>` : t.k === 'ref' ? t.ref : { string: 'String', number: 'f64', integer: 'i64', boolean: 'bool', null: 'Option<()>', any: 'serde_json::Value' }[t.k]; return t.nullable ? `Option<${b}>` : b; },
      csharp: (t) => { const b = t.k === 'array' ? `List<${map.csharp(t.of)}>` : t.k === 'ref' ? t.ref : { string: 'string', number: 'double', integer: 'long', boolean: 'bool', null: 'object', any: 'object' }[t.k]; return t.nullable && b !== 'object' ? `${b}?` : b; },
      go: (t) => { const b = t.k === 'array' ? `[]${map.go(t.of)}` : t.k === 'ref' ? t.ref : { string: 'string', number: 'float64', integer: 'int64', boolean: 'bool', null: 'interface{}', any: 'interface{}' }[t.k]; return t.nullable && t.k !== 'array' && b !== 'interface{}' ? `*${b}` : b; },
      kotlin: (t) => { const b = t.k === 'array' ? `List<${map.kotlin(t.of)}>` : t.k === 'ref' ? t.ref : { string: 'String', number: 'Double', integer: 'Long', boolean: 'Boolean', null: 'Unit', any: 'JsonElement' }[t.k]; return t.nullable ? `${b}?` : b; },
      swift: (t) => { const b = t.k === 'array' ? `[${map.swift(t.of)}]` : t.k === 'ref' ? t.ref : { string: 'String', number: 'Double', integer: 'Int', boolean: 'Bool', null: 'String?', any: 'JSONAny' }[t.k]; return t.nullable && !b.endsWith('?') ? `${b}?` : b; },
      java: (t) => (t.k === 'array' ? `List<${box(map.java(t.of))}>` : t.k === 'ref' ? t.ref : { string: 'String', number: t.nullable ? 'Double' : 'double', integer: t.nullable ? 'Long' : 'long', boolean: t.nullable ? 'Boolean' : 'boolean', null: 'Object', any: 'Object' }[t.k]),
      graphql: (t) => (t.k === 'array' ? `[${map.graphql(t.of)}]` : t.k === 'ref' ? t.ref : { string: 'String', number: 'Float', integer: 'Int', boolean: 'Boolean', null: 'String', any: 'String' }[t.k]) + (t.nullable ? '' : '!'),
    };
    const wrapTs = (s) => (s.includes('|') ? `(${s})` : s);
    const box = (s) => ({ double: 'Double', long: 'Long', boolean: 'Boolean' })[s] || s;
    const { classes, root } = model;
    const top = root || (classes[classes.length - 1] || {}).name || 'Root';
    const each = (fn) => classes.forEach((c, i) => { if (i) L.push(''); fn(c); });

    switch (lang) {
      case 'typescript':
        each((c) => {
          L.push(o.tsAlias ? `export type ${c.name} = {` : `export interface ${c.name} {`);
          c.fields.forEach((f) => L.push(`${ind}${/^[A-Za-z_$][\w$]*$/.test(f.key) ? f.key : JSON.stringify(f.key)}${opt(f) ? '?' : ''}: ${map.typescript(f.type)};`));
          L.push(o.tsAlias ? '};' : '}');
        });
        if (!just) {
          L.push('', '// Reads and writes the JSON. Throws when the text is not JSON.', 'export class Convert {');
          L.push(`${ind}public static to${top}(json: string): ${top} {`, `${ind}${ind}return JSON.parse(json) as ${top};`, `${ind}}`, '');
          L.push(`${ind}public static ${camel(top)}ToJson(value: ${top}): string {`, `${ind}${ind}return JSON.stringify(value);`, `${ind}}`, '}');
        }
        break;
      case 'python':
        if (o.pyTyped) {
          L.push('from typing import Any, List, Optional, TypedDict', '', '');
          each((c) => { L.push(`class ${c.name}(TypedDict${c.fields.some(opt) ? ', total=False' : ''}):`); (c.fields.length ? c.fields : [null]).forEach((f) => L.push(f ? `${ind}${f.key}: ${map.python(f.type)}` : `${ind}pass`)); L.push(''); });
          break;
        }
        L.push('from dataclasses import dataclass', 'from typing import Any, List, Optional', '', '');
        each((c) => {
          L.push('@dataclass', `class ${c.name}:`);
          const fs = [...c.fields].sort((a, b) => Number(nul(a)) - Number(nul(b)));
          if (!fs.length) L.push(`${ind}pass`);
          fs.forEach((f) => L.push(`${ind}${snake(f.key)}: ${nul(f) && !f.type.nullable ? `Optional[${map.python(f.type)}]` : map.python(f.type)}${nul(f) ? ' = None' : ''}`));
          if (!just) {
            L.push('', `${ind}@staticmethod`, `${ind}def from_dict(obj: Any) -> '${c.name}':`);
            L.push(`${ind}${ind}return ${c.name}(${c.fields.map((f) => `${snake(f.key)}=${pyRead(f)}`).join(', ')})`);
            L.push('', `${ind}def to_dict(self) -> dict:`);
            L.push(`${ind}${ind}return {${c.fields.map((f) => `"${f.key}": ${pyWrite(f)}`).join(', ')}}`);
          }
          L.push('');
        });
        while (L[L.length - 1] === '') L.pop();
        break;
      case 'rust':
        if (!just) L.push('use serde::{Deserialize, Serialize};', '');
        each((c) => {
          L.push(just ? '#[derive(Debug, Clone)]' : '#[derive(Serialize, Deserialize, Debug, Clone)]');
          L.push(`pub struct ${c.name} {`);
          c.fields.forEach((f) => {
            if (!just && snake(f.key) !== f.key) L.push(`${ind}#[serde(rename = "${f.key}")]`);
            const t = map.rust(f.type);
            L.push(`${ind}pub ${snake(f.key)}: ${opt(f) && !t.startsWith('Option<') ? `Option<${t}>` : t},`);
          });
          L.push('}');
        });
        break;
      case 'csharp':
        if (!just) L.push('using System.Collections.Generic;', 'using System.Text.Json;', 'using System.Text.Json.Serialization;', '');
        else L.push('using System.Collections.Generic;', '');
        each((c) => {
          L.push(`public partial class ${c.name}`, '{');
          c.fields.forEach((f) => {
            if (!just) L.push(`${ind}[JsonPropertyName("${f.key}")]`);
            const t = map.csharp(f.type);
            L.push(`${ind}public ${opt(f) && !t.endsWith('?') && t !== 'object' && !t.startsWith('List') && t !== 'string' && !classes.some((x) => x.name === t) ? `${t}?` : t} ${pascal(f.key)} { get; set; }`);
          });
          L.push('}');
        });
        if (!just) {
          L.push('', `public static class ${top}Json`, '{');
          L.push(`${ind}public static ${top} FromJson(string json) => JsonSerializer.Deserialize<${top}>(json);`);
          L.push(`${ind}public static string ToJson(this ${top} value) => JsonSerializer.Serialize(value);`, '}');
        }
        break;
      case 'go':
        L.push(`package ${String(top).toLowerCase().replace(/[^a-z0-9]/g, '') || 'types'}`, '');
        if (!just) L.push('import "encoding/json"', '');
        each((c) => {
          L.push(`type ${c.name} struct {`);
          c.fields.forEach((f) => {
            let t = map.go(f.type);
            if (opt(f) && !t.startsWith('*') && !t.startsWith('[]') && t !== 'interface{}') t = `*${t}`;
            L.push(`${ind}${pascal(f.key)} ${t}${just ? '' : ` \`json:"${f.key}${opt(f) ? ',omitempty' : ''}"\``}`);
          });
          L.push('}');
        });
        if (!just) {
          L.push('', `func Unmarshal${top}(data []byte) (${top}, error) {`, `${ind}var r ${top}`, `${ind}err := json.Unmarshal(data, &r)`, `${ind}return r, err`, '}');
          L.push('', `func (r *${top}) Marshal() ([]byte, error) {`, `${ind}return json.Marshal(r)`, '}');
        }
        break;
      case 'kotlin':
        if (!just) L.push('import kotlinx.serialization.*', 'import kotlinx.serialization.json.*', '');
        each((c) => {
          if (!just) L.push('@Serializable');
          L.push(`data class ${c.name} (`);
          c.fields.forEach((f, i) => {
            const t = map.kotlin(f.type);
            const nm = camel(f.key);
            L.push(`${ind}${!just && nm !== f.key ? `@SerialName("${f.key}") ` : ''}val ${nm}: ${opt(f) && !t.endsWith('?') ? `${t}? = null` : t}${i < c.fields.length - 1 ? ',' : ''}`);
          });
          L.push(')');
        });
        break;
      case 'swift':
        L.push('import Foundation', '');
        each((c) => {
          L.push(`struct ${c.name}${just ? '' : ': Codable'} {`);
          c.fields.forEach((f) => { const t = map.swift(f.type); L.push(`${ind}let ${camel(f.key)}: ${opt(f) && !t.endsWith('?') ? `${t}?` : t}`); });
          if (!just && c.fields.some((f) => camel(f.key) !== f.key)) {
            L.push('', `${ind}enum CodingKeys: String, CodingKey {`);
            c.fields.forEach((f) => L.push(`${ind}${ind}case ${camel(f.key)}${camel(f.key) !== f.key ? ` = "${f.key}"` : ''}`));
            L.push(`${ind}}`);
          }
          L.push('}');
        });
        break;
      case 'java':
        L.push('import java.util.List;', '');
        if (!just) L.push('import com.fasterxml.jackson.annotation.JsonProperty;', '');
        each((c) => {
          L.push(`public class ${c.name} {`);
          c.fields.forEach((f) => {
            if (!just) L.push(`${ind}@JsonProperty("${f.key}")`);
            const t = map.java(opt(f) ? { ...f.type, nullable: true } : f.type);
            L.push(`${ind}public ${t} ${camel(f.key)};`);
          });
          L.push('}');
        });
        break;
      case 'schema': {
        const js = (t) => {
          const add = (s) => (t.nullable ? { anyOf: [s, { type: 'null' }] } : s);
          if (t.k === 'array') return add({ type: 'array', items: js(t.of) });
          if (t.k === 'ref') return add({ $ref: `#/definitions/${t.ref}` });
          if (t.k === 'any') return t.nullable ? {} : {};
          return add({ type: t.k });
        };
        const defs = {};
        classes.forEach((c) => {
          defs[c.name] = { type: 'object', additionalProperties: !just, properties: Object.fromEntries(c.fields.map((f) => [f.key, js(f.type)])), required: c.fields.filter((f) => !opt(f)).map((f) => f.key), title: c.name };
        });
        const out = { $schema: 'http://json-schema.org/draft-07/schema#', $ref: `#/definitions/${top}`, definitions: defs };
        L.push(...JSON.stringify(out, null, o.indent === 'tab' ? '\t' : Number(o.indent) || 4).split('\n'));
        break;
      }
      case 'graphql':
        each((c) => {
          L.push(`type ${c.name} {`);
          c.fields.forEach((f) => { let t = map.graphql(f.type); if (opt(f)) t = t.replace(/!$/, ''); L.push(`${ind}${/^[_A-Za-z]\w*$/.test(f.key) ? f.key : camel(f.key)}: ${t}`); });
          L.push('}');
        });
        if (!just) L.push('', 'schema {', `${ind}query: Query`, '}', '', 'type Query {', `${ind}${camel(top)}: ${top}`, '}');
        break;
      default:
        throw new Error(`Unknown language: ${lang}`);
    }
    return L.join('\n');

    function pyRead(f) {
      const t = f.type;
      const g = `obj.get("${f.key}")`;
      if (t.k === 'ref') return `${t.ref}.from_dict(${g}) if ${g} is not None else None`;
      if (t.k === 'array' && t.of && t.of.k === 'ref') return `[${t.of.ref}.from_dict(x) for x in ${g} or []]`;
      return g;
    }
    function pyWrite(f) {
      const t = f.type;
      const v = `self.${snake(f.key)}`;
      if (t.k === 'ref') return `${v}.to_dict() if ${v} is not None else None`;
      if (t.k === 'array' && t.of && t.of.k === 'ref') return `[x.to_dict() for x in ${v} or []]`;
      return v;
    }
  }
  function generate(lang, model, opts = {}) { return writer(lang, model, { ...defaults(), ...opts }); }

  // A one-line summary of each class, as the Inferred types card shows it.
  function describe(t) {
    if (!t) return 'any';
    const b = t.k === 'array' ? `${describe(t.of)}[]` : t.k === 'ref' ? t.ref : t.k;
    return t.nullable ? `${b} or null` : b;
  }
  const summary = (model) => model.classes.map((c) => ({ name: c.name, fields: c.fields.map((f) => `${f.key}${f.optional ? '?' : ''} ${describe(f.type)}`).join(', ') }));

  // ---------- JSON tree and JSONPath ----------
  const keyPath = (parent, k) => (typeof k === 'number' ? `${parent}[${k}]` : /^[A-Za-z_$][\w$]*$/.test(k) ? `${parent}.${k}` : `${parent}[${JSON.stringify(k)}]`);
  // Every node of a value, depth first: { path, key, value, type, depth, parent, kids }.
  function flatten(value) {
    const out = [];
    (function walk(v, path, key, depth, parent) {
      const type = leafOf(v);
      const kids = type === 'array' ? v.length : type === 'object' ? Object.keys(v).length : 0;
      out.push({ path, key, value: v, type, depth, parent, kids });
      if (type === 'array') v.forEach((x, i) => walk(x, keyPath(path, i), i, depth + 1, path));
      else if (type === 'object') for (const k of Object.keys(v)) walk(v[k], keyPath(path, k), k, depth + 1, path);
    })(value, '$', '$', 0, null);
    return out;
  }
  function parsePath(path) {
    const out = [];
    const re = /\.\.([\w$*-]+)|\.([\w$*-]+)|\[(\d+|\*|"(?:[^"\\]|\\.)*"|'[^']*')\]/g;
    let s = String(path).trim();
    if (!s.startsWith('$')) throw new Error('A JSONPath starts with $');
    s = s.slice(1);
    let m, at = 0;
    while ((m = re.exec(s))) {
      if (m.index !== at) throw new Error(`JSONPath: cannot read "${s.slice(at, m.index)}" at ${at + 1}`);
      at = re.lastIndex;
      if (m[1]) out.push({ deep: true, key: m[1] });
      else if (m[2]) out.push({ key: m[2] });
      else { const x = m[3]; out.push(x === '*' ? { key: '*' } : /^\d+$/.test(x) ? { index: Number(x) } : { key: x[0] === '"' ? JSON.parse(x) : x.slice(1, -1) }); }
    }
    if (at !== s.length) throw new Error(`JSONPath: cannot read "${s.slice(at)}"`);
    return out;
  }
  // The paths a JSONPath selects in a value. Handles $, .key, ['key'], [n], [*], .* and ..key.
  function query(value, path) {
    let cur = [{ v: value, p: '$' }];
    for (const step of parsePath(path)) {
      const next = [];
      const kidsOf = (n) => (Array.isArray(n.v) ? n.v.map((x, i) => ({ v: x, p: keyPath(n.p, i) })) : n.v && typeof n.v === 'object' ? Object.keys(n.v).map((k) => ({ v: n.v[k], p: keyPath(n.p, k), k })) : []);
      for (const n of cur) {
        if (step.deep) {
          (function all(x) { for (const k of kidsOf(x)) { if (step.key === '*' || k.k === step.key) next.push(k); all(k); } })(n);
        } else if (step.index !== undefined) { if (Array.isArray(n.v) && step.index < n.v.length) next.push({ v: n.v[step.index], p: keyPath(n.p, step.index) }); } else if (step.key === '*') next.push(...kidsOf(n));
        else if (n.v && typeof n.v === 'object' && !Array.isArray(n.v) && Object.prototype.hasOwnProperty.call(n.v, step.key)) next.push({ v: n.v[step.key], p: keyPath(n.p, step.key) });
      }
      cur = next;
    }
    return cur.map((n) => n.p);
  }
  // Reads or writes the value at a path from flatten(). Paths are the ones this file makes.
  function steps(path) { return parsePath(path).map((s) => (s.index !== undefined ? s.index : s.key)); }
  function getAt(value, path) { let v = value; for (const k of steps(path)) v = v == null ? undefined : v[k]; return v; }
  function setAt(value, path, next) {
    const ks = steps(path);
    if (!ks.length) return next;
    const copy = structuredCloneish(value);
    let v = copy;
    for (const k of ks.slice(0, -1)) v = v[k];
    v[ks[ks.length - 1]] = next;
    return copy;
  }
  function removeAt(value, path) {
    const ks = steps(path);
    if (!ks.length) return value;
    const copy = structuredCloneish(value);
    let v = copy;
    for (const k of ks.slice(0, -1)) v = v[k];
    const last = ks[ks.length - 1];
    if (Array.isArray(v)) v.splice(last, 1); else delete v[last];
    return copy;
  }
  const structuredCloneish = (v) => JSON.parse(JSON.stringify(v));

  // Turns a value into another leaf type, as the type control does.
  function convert(v, to) {
    if (to === 'string') return v === null ? '' : typeof v === 'string' ? v : String(v);
    if (to === 'number') { const n = typeof v === 'boolean' ? Number(v) : parseFloat(v); return Number.isFinite(n) ? n : 0; }
    if (to === 'integer') { const n = typeof v === 'boolean' ? Number(v) : Math.round(parseFloat(v)); return Number.isFinite(n) ? n : 0; }
    if (to === 'boolean') return typeof v === 'string' ? /^(true|yes|on|1)$/i.test(v.trim()) : !!v;
    return null;
  }
  // Reads what a person typed into a value cell: JSON first, then plain text.
  function parseCell(text) {
    const s = String(text).trim();
    try { return JSON.parse(s); } catch { return String(text); }
  }
  // Where a JSON parse failed, as a line and column, for the Code view.
  function jsonError(text) {
    try { JSON.parse(text); return null; } catch (e) {
      const m = String(e.message).match(/position (\d+)/);
      const at = m ? Number(m[1]) : text.length;
      const before = text.slice(0, at).split('\n');
      return { message: String(e.message).replace(/^JSON\.parse: /, '').replace(/ in JSON at position \d+.*$/, ''), offset: at, line: before.length, column: before[before.length - 1].length + 1 };
    }
  }

  return { LANGS, SOURCES, LEAF, OPTIONS, defaults, read, fromJson, fromSchema, fromTypeScript, fromGraphql, generate, summary, describe, flatten, query, getAt, setAt, removeAt, convert, parseCell, jsonError, leafOf, rootFromFile, singular, pascal, camel, snake };
});
