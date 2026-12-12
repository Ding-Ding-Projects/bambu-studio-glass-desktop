// The type generator behind the Types tab on the Tools page. It reads a JSON sample, a JSON
// Schema, TypeScript interfaces or GraphQL types into one small model of classes and fields,
// then writes that model as TypeScript, Python, Rust, C#, Go, Kotlin, Swift, Java or JSON Schema.
// Everything runs in the visitor's browser with no library and no online service; the tests load
// this same file in Node, so what is tested is what visitors run.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.BSG_TYPES = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** An error a person can act on: the message, and where it is (line and column from 1) when known. */
  class TypeError_ extends Error {
    constructor(message, at = -1, text = '') {
      super(message);
      this.name = 'TypesError';
      this.offset = at;
      if (at >= 0) {
        const before = text.slice(0, at);
        this.line = before.split('\n').length;
        this.column = at - before.lastIndexOf('\n');
      }
    }
  }

  // ------------------------------------------------------------------ a strict JSON reader with positions
  function readJson(text) {
    let i = 0;
    const n = text.length;
    const fail = (msg, at = i) => { throw new TypeError_(msg, at, text); };
    const ws = () => { while (i < n && (text[i] === ' ' || text[i] === '\t' || text[i] === '\n' || text[i] === '\r')) i++; };
    const value = (depth) => {
      if (depth > 512) fail('The JSON is nested more than 512 levels deep.');
      ws();
      const c = text[i];
      if (c === '{') {
        i++; const o = {}; ws();
        if (text[i] === '}') { i++; return o; }
        for (;;) {
          ws();
          if (text[i] !== '"') fail(text[i] === undefined ? 'The JSON ends inside an object. A } is missing.' : `A key in double quotes was expected, not ${show(text[i])}.`);
          const keyAt = i;
          const k = str();
          if (Object.prototype.hasOwnProperty.call(o, k)) fail(`The key "${k}" appears twice in one object.`, keyAt);
          ws();
          if (text[i] !== ':') fail(`A colon was expected after the key "${k}".`);
          i++;
          Object.defineProperty(o, k, { value: value(depth + 1), enumerable: true, writable: true, configurable: true });
          ws();
          if (text[i] === ',') { i++; ws(); if (text[i] === '}') fail('A comma comes before the closing }. JSON allows no trailing comma.'); continue; }
          if (text[i] === '}') { i++; return o; }
          fail(text[i] === undefined ? 'The JSON ends inside an object. A } is missing.' : `A comma or } was expected, not ${show(text[i])}.`);
        }
      }
      if (c === '[') {
        i++; const a = []; ws();
        if (text[i] === ']') { i++; return a; }
        for (;;) {
          a.push(value(depth + 1)); ws();
          if (text[i] === ',') { i++; ws(); if (text[i] === ']') fail('A comma comes before the closing ]. JSON allows no trailing comma.'); continue; }
          if (text[i] === ']') { i++; return a; }
          fail(text[i] === undefined ? 'The JSON ends inside a list. A ] is missing.' : `A comma or ] was expected, not ${show(text[i])}.`);
        }
      }
      if (c === '"') return str();
      if (c === '-' || (c >= '0' && c <= '9')) {
        const m = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(i, i + 400));
        if (!m) fail('This number is not written the JSON way.');
        i += m[0].length;
        const v = Number(m[0]);
        return /[.eE]/.test(m[0]) && Number.isInteger(v) ? new Float(v) : v;
      }
      for (const [w, v] of [['true', true], ['false', false], ['null', null]]) if (text.startsWith(w, i)) { i += w.length; return v; }
      if (c === undefined) fail('The JSON ends where a value was expected.');
      if (c === "'") fail('JSON strings use double quotes, not single ones.');
      fail(`A value was expected, not ${show(c)}.`);
    };
    const str = () => {
      const start = i; i++;
      let out = '';
      for (;;) {
        const c = text[i];
        if (c === undefined) fail('A string has no closing double quote.', start);
        if (c === '"') { i++; return out; }
        if (c === '\n') fail('A string runs onto a new line. Write \\n for a line break.');
        if (c < ' ') fail('A string holds a control character. Write it with a backslash.');
        if (c === '\\') {
          const e = text[i + 1];
          const simple = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' }[e];
          if (simple !== undefined) { out += simple; i += 2; continue; }
          if (e === 'u' && /^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) { out += String.fromCharCode(parseInt(text.slice(i + 2, i + 6), 16)); i += 6; continue; }
          fail('This backslash does not start a JSON escape.');
        }
        out += c; i++;
      }
    };
    ws();
    if (i >= n) fail('There is no JSON here yet.', 0);
    const v = value(0);
    ws();
    if (i < n) fail(`The JSON ends before this ${show(text[i])}. Only one value is allowed.`);
    return v;
  }
  const show = (c) => (c === undefined ? 'the end' : c === '\n' ? 'a line break' : `"${c}"`);
  /** A number written with a point or an exponent that happens to be whole, such as 2.0. */
  class Float { constructor(v) { this.v = v; } valueOf() { return this.v; } toJSON() { return this.v; } }

  /** Writes a value read by readJson back as JSON, keeping 2.0 as 2.0. */
  function writeJson(v, indent = 2) {
    const pad = (d) => ' '.repeat(indent * d);
    const w = (x, d) => {
      if (x instanceof Float) return Number.isFinite(x.v) ? (String(x.v).includes('e') ? String(x.v) : x.v.toFixed(1)) : 'null';
      if (x === null || typeof x !== 'object') return JSON.stringify(x === undefined ? null : x);
      if (Array.isArray(x)) {
        if (!x.length) return '[]';
        const flat = x.every((e) => e === null || typeof e !== 'object' || e instanceof Float);
        if (flat) { const one = '[' + x.map((e) => w(e, d + 1)).join(', ') + ']'; if (one.length + pad(d).length < 80) return one; }
        return '[\n' + x.map((e) => pad(d + 1) + w(e, d + 1)).join(',\n') + '\n' + pad(d) + ']';
      }
      const ks = Object.keys(x);
      if (!ks.length) return '{}';
      return '{\n' + ks.map((k) => pad(d + 1) + JSON.stringify(k) + ': ' + w(x[k], d + 1)).join(',\n') + '\n' + pad(d) + '}';
    };
    return w(v, 0);
  }

  // ------------------------------------------------------------------ the model
  // A type is { k: 'string' | 'integer' | 'number' | 'boolean' | 'null' | 'any' } or
  // { k: 'array', of }, { k: 'nullable', of } or { k: 'class', cls }. A class is
  // { name, fields: [{ json, type, optional }] }.
  const P = (k) => ({ k });
  const nullable = (t) => (t.k === 'nullable' || t.k === 'any' || t.k === 'null' ? t : { k: 'nullable', of: t });
  const strip = (t) => (t.k === 'nullable' ? t.of : t);
  function merge(a, b) {
    if (!a) return b;
    if (!b) return a;
    if (a.k === 'null' && b.k === 'null') return a;
    if (a.k === 'null') return nullable(b);
    if (b.k === 'null') return nullable(a);
    if (a.k === 'nullable' || b.k === 'nullable') return nullable(merge(strip(a), strip(b)));
    if (a.k === 'any' || b.k === 'any') return P('any');
    if (a.k === b.k && a.k !== 'array' && a.k !== 'class') return a;
    if ((a.k === 'integer' && b.k === 'number') || (a.k === 'number' && b.k === 'integer')) return P('number');
    if (a.k === 'array' && b.k === 'array') return { k: 'array', of: a.of && b.of ? merge(a.of, b.of) : a.of || b.of };
    if (a.k === 'class' && b.k === 'class') {
      const fields = [];
      const bm = new Map(b.cls.fields.map((f) => [f.json, f]));
      for (const f of a.cls.fields) {
        const g = bm.get(f.json);
        fields.push(g ? { json: f.json, type: merge(f.type, g.type), optional: f.optional || g.optional } : { ...f, optional: true });
      }
      const am = new Set(a.cls.fields.map((f) => f.json));
      for (const g of b.cls.fields) if (!am.has(g.json)) fields.push({ ...g, optional: true });
      return { k: 'class', cls: { hint: a.cls.hint, name: a.cls.name, fields } };
    }
    return P('any');
  }

  /** The shape of a JSON value. hint names the classes it makes. */
  function shape(v, hint) {
    if (v === null) return P('null');
    if (v instanceof Float) return P('number');
    if (typeof v === 'boolean') return P('boolean');
    if (typeof v === 'number') return P(Number.isInteger(v) ? 'integer' : 'number');
    if (typeof v === 'string') return P('string');
    if (Array.isArray(v)) {
      let of = null;
      for (const e of v) of = merge(of, shape(e, singular(hint)));
      return { k: 'array', of };
    }
    return { k: 'class', cls: { hint, fields: Object.keys(v).map((k) => ({ json: k, type: shape(v[k], k), optional: false })) } };
  }

  // ------------------------------------------------------------------ names
  const words = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean);
  const pascal = (s) => { const w = words(s).map((x) => x[0].toUpperCase() + x.slice(1).toLowerCase()).join(''); return w ? (/^\d/.test(w) ? 'T' + w : w) : 'Type'; };
  const camel = (s) => { const p = pascal(s); return p[0].toLowerCase() + p.slice(1); };
  const snake = (s) => { const w = words(s).map((x) => x.toLowerCase()).join('_'); return w ? (/^\d/.test(w) ? '_' + w : w) : 'field'; };
  function singular(s) {
    const w = String(s || '');
    if (/ies$/i.test(w) && w.length > 4) return w.slice(0, -3) + 'y';
    if (/(ss|x|ch|sh)es$/i.test(w)) return w.slice(0, -2);
    if (/(us|is|ss)$/i.test(w)) return w + 'Item';
    if (/[^s]s$/i.test(w) && w.length > 3) return w.slice(0, -1);
    if (/^(people)$/i.test(w)) return 'person';
    if (/^(children)$/i.test(w)) return 'child';
    return w ? w + 'Item' : 'Item';
  }

  /** Gives every class a name and makes classes with the same fields one class. Returns { top, classes }. */
  function finish(top, topName) {
    const classes = [];
    const bySig = new Map();
    const used = new Set();
    const sig = (t, stack = []) => {
      if (t.k === 'class') {
        const at = stack.indexOf(t.cls);
        if (at >= 0) return '^' + (stack.length - at);
        const inner = stack.concat([t.cls]);
        return 'C(' + t.cls.fields.map((f) => f.json + (f.optional ? '?' : '') + ':' + sig(f.type, inner)).join(',') + ')';
      }
      return t.k === 'array' || t.k === 'nullable' ? t.k + '<' + sig(t.of, stack) + '>' : t.k;
    };
    const named = (base) => { let nm = base, n = 2; while (used.has(nm)) nm = base + n++; used.add(nm); return nm; };
    const walk = (t, hint) => {
      if (t.k === 'array' && !t.of) return { k: 'array', of: P('any') };
      if (t.k === 'array' || t.k === 'nullable') return { k: t.k, of: walk(t.of, t.k === 'array' ? singular(hint) : hint) };
      if (t.k !== 'class') return t;
      const s = sig(t);
      if (bySig.has(s)) return { k: 'class', cls: bySig.get(s) };
      const cls = { name: '', fields: [] };
      bySig.set(s, cls);
      cls.name = named(t.cls.name || pascal(t.cls.hint || hint));
      classes.push(cls);
      cls.fields = t.cls.fields.map((f) => ({ json: f.json, optional: f.optional, type: walk(f.type, f.json) }));
      return { k: 'class', cls };
    };
    if (top.k === 'class') top = { k: 'class', cls: { ...top.cls, name: pascal(topName) } };
    const t = walk(top, topName);
    return { top: t, topName: pascal(topName), classes };
  }

  /** Reads a JSON sample into the model. */
  function fromJson(value, topName = 'Root') { return finish(shape(value, topName), topName); }

  // ------------------------------------------------------------------ JSON Schema in
  function fromSchema(schema, topName = 'Root') {
    if (!schema || typeof schema !== 'object') throw new TypeError_('A JSON Schema is a JSON object.');
    const defs = { ...(schema.definitions || {}), ...(schema.$defs || {}) };
    const cache = new Map();
    const conv = (s, hint, depth) => {
      if (depth > 64) throw new TypeError_('The schema refers to itself more than 64 levels deep.');
      if (s === true || s === undefined) return P('any');
      if (s === false) return P('any');
      if (s.$ref) {
        const m = /^#\/(?:\$defs|definitions)\/(.+)$/.exec(s.$ref);
        if (!m || !defs[decodeURIComponent(m[1])]) throw new TypeError_(`The reference ${s.$ref} points to nothing in this schema. Only #/$defs/ and #/definitions/ are followed.`);
        const name = decodeURIComponent(m[1]);
        if (cache.has(name)) return cache.get(name);
        const holder = { k: 'class', cls: { name: pascal(name), hint: name, fields: [] } };
        cache.set(name, holder);
        const t = conv(defs[name], name, depth + 1);
        if (t.k === 'class') { holder.cls.fields = t.cls.fields; return holder; }
        cache.set(name, t);
        return t;
      }
      const alts = s.anyOf || s.oneOf;
      if (Array.isArray(alts)) return alts.map((x) => conv(x, hint, depth + 1)).reduce((a, b) => merge(a, b), null) || P('any');
      if (Array.isArray(s.allOf) && s.allOf.length === 1) return conv(s.allOf[0], hint, depth + 1);
      if (Array.isArray(s.type)) return s.type.map((ty) => conv({ ...s, type: ty }, hint, depth + 1)).reduce((a, b) => merge(a, b), null) || P('any');
      if (Array.isArray(s.enum)) return s.enum.every((x) => typeof x === 'string') ? P('string') : s.enum.every((x) => Number.isInteger(x)) ? P('integer') : P('any');
      if ('const' in s) return shape(s.const, hint);
      const ty = s.type || (s.properties ? 'object' : s.items ? 'array' : null);
      if (ty === 'object') {
        if (!s.properties) return P('any');
        const req = new Set(s.required || []);
        return { k: 'class', cls: { name: s.title ? pascal(s.title) : '', hint, fields: Object.keys(s.properties).map((k) => ({ json: k, optional: !req.has(k), type: conv(s.properties[k], k, depth + 1) })) } };
      }
      if (ty === 'array') return { k: 'array', of: conv(Array.isArray(s.items) ? s.items[0] : s.items, singular(hint), depth + 1) };
      if (['string', 'integer', 'number', 'boolean', 'null'].includes(ty)) return P(ty);
      return P('any');
    };
    return finish(conv(schema, schema.title || topName, 0), schema.title || topName);
  }

  // ------------------------------------------------------------------ TypeScript and GraphQL in
  function tokens(text, graphql) {
    const out = [];
    const re = graphql
      ? /\s+|#[^\n]*|"""[\s\S]*?"""|"(?:[^"\\\n]|\\.)*"|[A-Za-z_][A-Za-z0-9_]*|[{}()[\]:!=,|@&$]|\S/y
      : /\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|[A-Za-z_$][A-Za-z0-9_$]*|-?\d+(?:\.\d+)?|[{}()[\]<>:;?,|=&.]|\S/y;
    let m;
    re.lastIndex = 0;
    while (re.lastIndex < text.length && (m = re.exec(text))) {
      const v = m[0];
      if (/^\s/.test(v) || v.startsWith('//') || v.startsWith('/*') || (graphql && (v.startsWith('#') || v.startsWith('"')))) continue;
      out.push({ v, at: m.index });
    }
    out.push({ v: '', at: text.length });
    return out;
  }
  function fromTypeScript(text, topName = 'Root') {
    const t = tokens(text, false);
    let i = 0;
    const peek = () => t[i].v, next = () => t[i++];
    const fail = (msg) => { throw new TypeError_(msg, t[i].at, text); };
    const want = (v) => { if (peek() !== v) fail(`${JSON.stringify(v)} was expected here, not ${peek() ? JSON.stringify(peek()) : 'the end'}.`); return next(); };
    const decl = new Map();
    const order = [];
    const refs = [];
    const members = (hint) => {
      want('{');
      const fields = [];
      while (peek() !== '}') {
        if (!peek()) fail('A } is missing at the end of a type.');
        if (peek() === 'readonly') next();
        let key = next().v;
        if (/^["']/.test(key)) key = key.slice(1, -1);
        else if (!/^[A-Za-z_$][\w$]*$/.test(key)) { i--; fail(`A field name was expected, not ${JSON.stringify(key)}.`); }
        let optional = false;
        if (peek() === '?') { next(); optional = true; }
        want(':');
        let ty = union(key);
        if (ty.undef) { optional = true; ty = ty.t; } else ty = ty.t;
        fields.push({ json: key, type: ty, optional });
        if (peek() === ';' || peek() === ',') next();
      }
      want('}');
      return { k: 'class', cls: { name: '', hint, fields } };
    };
    const primary = (hint) => {
      const v = peek();
      if (v === '{') return members(hint);
      if (v === '(') { next(); const u = union(hint); want(')'); return u.undef ? nullable(u.t) : u.t; }
      if (/^["']/.test(v)) { next(); return P('string'); }
      if (/^-?\d/.test(v)) { next(); return P('number'); }
      next();
      if (v === 'string') return P('string');
      if (v === 'number' || v === 'bigint') return P('number');
      if (v === 'boolean' || v === 'true' || v === 'false') return P('boolean');
      if (v === 'null') return P('null');
      if (v === 'any' || v === 'unknown' || v === 'object' || v === 'undefined') return P(v === 'undefined' ? 'undefined' : 'any');
      if (v === 'Date') return P('string');
      if (v === 'Array' || v === 'ReadonlyArray') { want('<'); const u = union(hint); want('>'); return { k: 'array', of: u.undef ? nullable(u.t) : u.t }; }
      if (v === 'Record') { want('<'); union(hint); want(','); union(hint); want('>'); return P('any'); }
      if (/^[A-Za-z_$][\w$]*$/.test(v)) { const r = { k: 'ref', name: v, at: t[i - 1].at }; refs.push(r); return r; }
      i--; fail(`A type was expected, not ${v ? JSON.stringify(v) : 'the end'}.`);
    };
    const postfix = (hint) => { let ty = primary(hint); while (peek() === '[' && t[i + 1].v === ']') { next(); next(); ty = { k: 'array', of: ty }; } return ty; };
    const union = (hint) => {
      if (peek() === '|') next();
      let ty = null, undef = false;
      for (;;) {
        const p = postfix(hint);
        if (p.k === 'undefined') undef = true; else ty = ty && ty.k !== 'ref' && p.k !== 'ref' ? merge(ty, p) : ty ? (p.k === 'null' ? nullable(ty) : ty.k === 'null' ? nullable(p) : P('any')) : p;
        if (peek() !== '|') break;
        next();
      }
      return { t: ty || P('any'), undef };
    };
    while (peek()) {
      if (peek() === 'export' || peek() === 'declare') { next(); continue; }
      if (peek() === 'interface') {
        next(); const name = next().v;
        if (peek() === 'extends') { next(); while (peek() !== '{' && peek()) next(); }
        const c = members(name); c.cls.name = name;
        decl.set(name, c); order.push(name);
      } else if (peek() === 'type') {
        next(); const name = next().v; want('=');
        const u = union(name);
        const ty = u.undef ? nullable(u.t) : u.t;
        if (ty.k === 'class') ty.cls.name = name;
        decl.set(name, ty); order.push(name);
        if (peek() === ';') next();
      } else if (peek() === ';') next();
      else fail(`Only interface and type declarations are read here, not ${JSON.stringify(peek())}.`);
    }
    if (!order.length) throw new TypeError_('No interface or type declaration was found.');
    return resolve(decl, order, refs, text, topName);
  }
  function resolve(decl, order, refs, text, topName) {
    for (const r of refs) if (!decl.has(r.name)) throw new TypeError_(`The type ${r.name} is used but not declared here.`, r.at, text);
    const fix = (ty, seen) => {
      if (!ty) return P('any');
      if (ty.k === 'ref') { const d = decl.get(ty.name); return d.k === 'class' ? d : seen.has(ty.name) ? P('any') : fix(d, new Set([...seen, ty.name])); }
      if (ty.k === 'array' || ty.k === 'nullable') { ty.of = fix(ty.of, seen); return ty.k === 'nullable' ? nullable(ty.of) : ty; }
      if (ty.k === 'class' && !ty.fixed) { ty.fixed = true; for (const f of ty.cls.fields) f.type = fix(f.type, seen); }
      return ty;
    };
    for (const n of order) decl.set(n, fix(decl.get(n), new Set([n])));
    // every declared class appears, in the order written; the first one is the top
    const classes = [];
    const seen = new Set();
    const used = new Set();
    const named = (base) => { let nm = pascal(base), k = 2; while (used.has(nm)) nm = pascal(base) + k++; used.add(nm); return nm; };
    const walk = (ty, hint) => {
      if (ty.k === 'array' || ty.k === 'nullable') return walk(ty.of, singular(hint));
      if (ty.k !== 'class' || seen.has(ty.cls)) return;
      seen.add(ty.cls);
      ty.cls.name = named(ty.cls.name || ty.cls.hint || hint);
      classes.push(ty.cls);
      for (const f of ty.cls.fields) walk(f.type, f.json);
    };
    for (const n of order) walk(decl.get(n), n);
    const top = decl.get(order[0]);
    return { top, topName: top.k === 'class' ? top.cls.name : pascal(order[0] || topName), classes };
  }
  function fromGraphQL(text, topName = 'Root') {
    const t = tokens(text, true);
    let i = 0;
    const peek = () => t[i].v, next = () => t[i++];
    const fail = (msg) => { throw new TypeError_(msg, t[i].at, text); };
    const want = (v) => { if (peek() !== v) fail(`${JSON.stringify(v)} was expected here, not ${peek() ? JSON.stringify(peek()) : 'the end'}.`); return next(); };
    const decl = new Map(), order = [], refs = [];
    const scalars = { Int: 'integer', Float: 'number', String: 'string', ID: 'string', Boolean: 'boolean' };
    const custom = new Set();
    const skipDirectives = () => { while (peek() === '@') { next(); next(); if (peek() === '(') { let d = 0; do { if (peek() === '(') d++; if (peek() === ')') d--; next(); } while (d > 0 && peek()); } } };
    const typeRef = () => {
      let ty;
      if (peek() === '[') { next(); ty = { k: 'array', of: typeRef() }; want(']'); }
      else {
        const tok = next();
        if (!/^[A-Za-z_]\w*$/.test(tok.v)) { i--; fail(`A type name was expected, not ${tok.v ? JSON.stringify(tok.v) : 'the end'}.`); }
        ty = scalars[tok.v] ? P(scalars[tok.v]) : (refs.push({ k: 'ref', name: tok.v, at: tok.at }), refs[refs.length - 1]);
      }
      if (peek() === '!') { next(); return ty; }
      return nullable(ty);
    };
    while (peek()) {
      const kw = next().v;
      if (kw === 'schema' || kw === 'directive') { while (peek() && peek() !== '}') next(); next(); continue; }
      if (kw === 'scalar') { const n = next().v; custom.add(n); decl.set(n, P('string')); skipDirectives(); continue; }
      if (kw === 'enum') { const n = next().v; decl.set(n, P('string')); skipDirectives(); want('{'); while (peek() !== '}') { if (!peek()) fail('A } is missing at the end of an enum.'); next(); } next(); continue; }
      if (kw === 'union') { const n = next().v; want('='); if (peek() === '|') next(); next(); while (peek() === '|') { next(); next(); } decl.set(n, P('any')); continue; }
      if (kw === 'extend') continue;
      if (kw !== 'type' && kw !== 'input' && kw !== 'interface') { i--; fail(`Only type, input, interface, enum, scalar and union are read here, not ${JSON.stringify(kw)}.`); }
      const name = next().v;
      if (peek() === 'implements') { next(); while (peek() !== '{' && peek() !== '@' && peek()) next(); }
      skipDirectives();
      want('{');
      const fields = [];
      while (peek() !== '}') {
        if (!peek()) fail('A } is missing at the end of a type.');
        const key = next().v;
        if (peek() === '(') { let d = 0; do { if (peek() === '(') d++; if (peek() === ')') d--; next(); } while (d > 0 && peek()); }
        want(':');
        const ty = typeRef();
        if (peek() === '=') { next(); next(); }
        skipDirectives();
        fields.push({ json: key, type: ty, optional: false });
        if (peek() === ',') next();
      }
      next();
      decl.set(name, { k: 'class', cls: { name, hint: name, fields } });
      order.push(name);
    }
    if (!order.length) throw new TypeError_('No type, input or interface was found.');
    return resolve(decl, order, refs, text, topName);
  }

  // ------------------------------------------------------------------ out
  const LANGS = [
    { id: 'typescript', label: 'TypeScript', ext: 'ts' }, { id: 'python', label: 'Python', ext: 'py' }, { id: 'rust', label: 'Rust', ext: 'rs' },
    { id: 'csharp', label: 'C#', ext: 'cs' }, { id: 'go', label: 'Go', ext: 'go' }, { id: 'kotlin', label: 'Kotlin', ext: 'kt' },
    { id: 'swift', label: 'Swift', ext: 'swift' }, { id: 'java', label: 'Java', ext: 'java' }, { id: 'schema', label: 'JSON Schema', ext: 'schema.json' },
  ];
  const RESERVED = {
    python: 'and as assert async await break class continue def del elif else except false finally for from global if import in is lambda none nonlocal not or pass raise return true try while with yield',
    rust: 'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self static struct super trait true type unsafe use where while',
    csharp: 'abstract as base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new null object operator out override params private protected public readonly ref return sbyte sealed short sizeof stackalloc static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using virtual void volatile while',
    go: 'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var',
    kotlin: 'as break class continue do else false for fun if in interface is null object package return super this throw true try typealias typeof val var when while',
    swift: 'associatedtype class deinit enum extension fileprivate func import init inout internal let open operator private protocol public rethrows static struct subscript typealias var break case continue default defer do else fallthrough for guard if in repeat return switch where while as catch false is nil super self throw throws true try',
    java: 'abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while true false null record',
    typescript: '',
  };
  const reserved = (lang, s) => (RESERVED[lang] || '').split(' ').includes(s.toLowerCase()) && (lang !== 'csharp' || s === s.toLowerCase());
  const ident = (lang, s, how) => { let x = how(s); if (reserved(lang, x)) x += '_'; return x; };
  const isClass = (t) => strip(t).k === 'class';
  /** True when a field's class leads back to the class that holds it without passing through a list,
   *  which value types (Rust and Go structs, Swift structs) cannot hold directly. */
  function loops(holder, type) {
    const seen = new Set();
    const go = (t) => {
      t = strip(t);
      if (t.k !== 'class') return false;
      if (t.cls === holder) return true;
      if (seen.has(t.cls)) return false;
      seen.add(t.cls);
      return t.cls.fields.some((f) => go(f.type));
    };
    return go(type);
  }

  /**
   * Writes the model as code. opts: { lang, just (types only, no reading and writing code), top (name) }.
   * Returns { code, lines, classes: [{ name, fields }] }.
   */
  function generate(model, opts = {}) {
    const lang = LANGS.some((l) => l.id === opts.lang) ? opts.lang : 'typescript';
    const just = Boolean(opts.just);
    const { classes, top } = model;
    const topName = model.topName;
    const order = classes.slice().reverse();
    const L = [];
    const out = (...xs) => L.push(...xs);
    const topIsClass = top.k === 'class';
    if (lang === 'typescript') {
      const ty = (t) => {
        switch (t.k) {
          case 'string': return 'string'; case 'integer': case 'number': return 'number'; case 'boolean': return 'boolean';
          case 'null': return 'null'; case 'any': return 'unknown'; case 'class': return t.cls.name;
          case 'array': { const s = ty(t.of); return /[| ]/.test(s) ? `(${s})[]` : `${s}[]`; }
          case 'nullable': return `${ty(t.of)} | null`;
        }
        return 'unknown';
      };
      const key = (k) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k));
      for (const c of order) {
        out(`export interface ${c.name} {`);
        for (const f of c.fields) out(`    ${key(f.json)}${f.optional ? '?' : ''}: ${ty(f.type)};`);
        out('}', '');
      }
      if (!topIsClass) out(`export type ${topName} = ${ty(top)};`, '');
      if (!just) {
        const chk = (t, x) => {
          switch (t.k) {
            case 'string': return `typeof ${x} === "string"`; case 'integer': return `Number.isInteger(${x})`; case 'number': return `typeof ${x} === "number"`;
            case 'boolean': return `typeof ${x} === "boolean"`; case 'null': return `${x} === null`; case 'any': return 'true';
            case 'class': return `is${t.cls.name}(${x})`;
            case 'array': return `Array.isArray(${x}) && ${x}.every((e) => ${chk(t.of, 'e')})`;
            case 'nullable': return `(${x} === null || ${chk(t.of, x)})`;
          }
          return 'true';
        };
        for (const c of order) {
          out(`export function is${c.name}(value: unknown): value is ${c.name} {`, '    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;', '    const o = value as Record<string, unknown>;');
          const parts = c.fields.map((f) => { const x = `o[${JSON.stringify(f.json)}]`; const p = chk(f.type, x); return f.optional ? `(${x} === undefined || ${p})` : p; });
          out(`    return ${parts.length ? parts.join('\n        && ') : 'true'};`, '}', '');
        }
        const topCheck = topIsClass ? `is${topName}(value)` : chk(top, 'value');
        out(`/** Reads ${topName} from JSON text, and throws when the text does not have its shape. */`, `export function to${topName}(json: string): ${topName} {`, '    const value: unknown = JSON.parse(json);', `    if (!(${topCheck})) throw new Error("The JSON does not have the shape of ${topName}.");`, `    return value as ${topName};`, '}', '');
        out(`export function ${camel(topName)}ToJson(value: ${topName}): string {`, '    return JSON.stringify(value);', '}');
      }
    } else if (lang === 'python') {
      const ty = (t) => {
        switch (t.k) {
          case 'string': return 'str'; case 'integer': return 'int'; case 'number': return 'float'; case 'boolean': return 'bool';
          case 'null': return 'None'; case 'any': return 'Any'; case 'class': return t.cls.name;
          case 'array': return `List[${ty(t.of)}]`; case 'nullable': return `Optional[${ty(t.of)}]`;
        }
        return 'Any';
      };
      const from = (t, x) => {
        if (t.k === 'class') return `${t.cls.name}.from_dict(${x})`;
        if (t.k === 'array') { const inner = from(t.of, 'e'); return inner === 'e' ? `list(${x})` : `[${inner} for e in ${x}]`; }
        if (t.k === 'nullable') { const inner = from(t.of, x); return inner === x ? x : `None if ${x} is None else ${inner}`; }
        if (t.k === 'number') return `float(${x})`;
        return x;
      };
      const to = (t, x) => {
        if (t.k === 'class') return `${x}.to_dict()`;
        if (t.k === 'array') { const inner = to(t.of, 'e'); return inner === 'e' ? `list(${x})` : `[${inner} for e in ${x}]`; }
        if (t.k === 'nullable') { const inner = to(t.of, x); return inner === x ? x : `None if ${x} is None else ${inner}`; }
        return x;
      };
      out('from __future__ import annotations', '', 'from dataclasses import dataclass', 'from typing import Any, List, Optional', '');
      for (const c of order) {
        const fs = c.fields.map((f) => ({ ...f, py: ident('python', f.json, snake) }));
        const req = fs.filter((f) => !f.optional), opt = fs.filter((f) => f.optional);
        out('', '@dataclass', `class ${c.name}:`);
        if (!fs.length) out('    pass');
        for (const f of req) out(`    ${f.py}: ${ty(f.type)}`);
        for (const f of opt) out(`    ${f.py}: ${f.type.k === 'nullable' || f.type.k === 'null' ? ty(f.type) : `Optional[${ty(f.type)}]`} = None`);
        if (!just) {
          out('', '    @staticmethod', `    def from_dict(obj: Any) -> ${c.name}:`, '        if not isinstance(obj, dict):', `            raise TypeError("${c.name} is read from a JSON object")`);
          out(`        return ${c.name}(`);
          for (const f of [...req, ...opt]) {
            const x = f.optional ? `obj.get(${JSON.stringify(f.json)})` : `obj[${JSON.stringify(f.json)}]`;
            let e = from(f.type, x);
            if (f.optional && e !== x) e = `None if ${x} is None else ${from(strip(f.type), x)}`;
            out(`            ${f.py}=${e},`);
          }
          out('        )', '', '    def to_dict(self) -> dict:', '        out: dict = {}');
          for (const f of fs) {
            const e = to(f.type, `self.${f.py}`);
            if (f.optional) out(`        if self.${f.py} is not None:`, `            out[${JSON.stringify(f.json)}] = ${to(strip(f.type), `self.${f.py}`)}`);
            else out(`        out[${JSON.stringify(f.json)}] = ${e}`);
          }
          out('        return out');
        }
        out('');
      }
      if (!topIsClass) out('', `${topName} = ${ty(top)}`);
    } else if (lang === 'rust') {
      const ty = (t) => {
        switch (t.k) {
          case 'string': return 'String'; case 'integer': return 'i64'; case 'number': return 'f64'; case 'boolean': return 'bool';
          case 'null': return 'Option<serde_json::Value>'; case 'any': return 'serde_json::Value'; case 'class': return t.cls.name;
          case 'array': return `Vec<${ty(t.of)}>`; case 'nullable': return `Option<${ty(t.of)}>`;
        }
        return 'serde_json::Value';
      };
      if (!just) out('use serde::{Deserialize, Serialize};', '');
      for (const c of order) {
        out(just ? '#[derive(Debug, Clone, PartialEq)]' : '#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]', `pub struct ${c.name} {`);
        for (const f of c.fields) {
          let nm = snake(f.json);
          if (reserved('rust', nm)) nm = `r#${nm}`;
          let t = ty(f.type);
          if (loops(c, f.type)) t = t.startsWith('Option<') ? `Option<Box<${t.slice(7, -1)}>>` : `Box<${t}>`;
          if (f.optional && !t.startsWith('Option<')) t = `Option<${t}>`;
          if (!just && nm.replace(/^r#/, '') !== f.json) out(`    #[serde(rename = ${JSON.stringify(f.json)})]`);
          if (!just && f.optional) out('    #[serde(default, skip_serializing_if = "Option::is_none")]');
          out(`    pub ${nm}: ${t},`);
        }
        out('}', '');
      }
      if (!topIsClass) out(`pub type ${topName} = ${ty(top)};`, '');
      if (!just) out(`/// Reads ${topName} from JSON text.`, `pub fn from_json(text: &str) -> serde_json::Result<${topName}> {`, '    serde_json::from_str(text)', '}', '', `pub fn to_json(value: &${topName}) -> serde_json::Result<String> {`, '    serde_json::to_string(value)', '}');
    } else if (lang === 'csharp') {
      const ty = (t, opt) => {
        const q = opt ? '?' : '';
        switch (t.k) {
          case 'string': return 'string' + q; case 'integer': return 'long' + q; case 'number': return 'double' + q; case 'boolean': return 'bool' + q;
          case 'null': case 'any': return 'object?'; case 'class': return t.cls.name + q;
          case 'array': return `List<${ty(t.of, false)}>` + q; case 'nullable': return ty(t.of, true);
        }
        return 'object?';
      };
      out('using System.Collections.Generic;');
      if (!just) out('using System.Text.Json;', 'using System.Text.Json.Serialization;');
      out('');
      for (const c of order) {
        out(`public partial class ${c.name}`, '{');
        c.fields.forEach((f, n) => {
          if (n) out('');
          let nm = ident('csharp', f.json, pascal);
          if (nm === c.name) nm += 'Value';
          if (!just) { out(`    [JsonPropertyName(${JSON.stringify(f.json)})]`); if (f.optional) out('    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]'); }
          const t = ty(f.type, f.optional);
          out(`    public ${t} ${nm} { get; set; }${!f.optional && !t.endsWith('?') && /^(string|List<|[A-Z])/.test(t) ? ' = default!;' : ''}`);
        });
        out('}', '');
      }
      if (!just) {
        const t = topIsClass ? topName : ty(top, false);
        out(`public static class ${topName}Json`, '{', `    public static ${t}? FromJson(string json) => JsonSerializer.Deserialize<${t}>(json);`, '', `    public static string ToJson(${t} value) => JsonSerializer.Serialize(value);`, '}');
      }
    } else if (lang === 'go') {
      const ty = (t, ptr) => {
        switch (t.k) {
          case 'string': return (ptr ? '*' : '') + 'string'; case 'integer': return (ptr ? '*' : '') + 'int64'; case 'number': return (ptr ? '*' : '') + 'float64';
          case 'boolean': return (ptr ? '*' : '') + 'bool'; case 'null': case 'any': return 'interface{}'; case 'class': return (ptr ? '*' : '') + t.cls.name;
          case 'array': return `[]${ty(t.of, false)}`; case 'nullable': return ty(t.of, true);
        }
        return 'interface{}';
      };
      out(`package ${(words(topName).join('') || 'types').toLowerCase()}`, '');
      if (!just) out('import "encoding/json"', '');
      for (const c of order) {
        out(`type ${c.name} struct {`);
        const rows = c.fields.map((f) => { const nm = pascal(f.json); let gt = ty(f.type, f.optional); if (loops(c, f.type) && !gt.startsWith('*')) gt = '*' + gt; return [nm, gt, `\`json:"${f.json.replace(/[`"\\]/g, '')}${f.optional ? ',omitempty' : ''}"\``]; });
        const w0 = Math.max(0, ...rows.map((r) => r[0].length)), w1 = Math.max(0, ...rows.map((r) => r[1].length));
        for (const r of rows) out(just ? `\t${r[0].padEnd(w0)} ${r[1]}` : `\t${r[0].padEnd(w0)} ${r[1].padEnd(w1)} ${r[2]}`);
        out('}', '');
      }
      if (!topIsClass) out(`type ${topName} ${ty(top, false)}`, '');
      if (!just) out(`func Unmarshal${topName}(data []byte) (${topName}, error) {`, `\tvar r ${topName}`, '\terr := json.Unmarshal(data, &r)', '\treturn r, err', '}', '', `func (r *${topName}) Marshal() ([]byte, error) {`, '\treturn json.Marshal(r)', '}');
    } else if (lang === 'kotlin') {
      const ty = (t) => {
        switch (t.k) {
          case 'string': return 'String'; case 'integer': return 'Long'; case 'number': return 'Double'; case 'boolean': return 'Boolean';
          case 'null': return 'JsonElement?'; case 'any': return 'JsonElement'; case 'class': return t.cls.name;
          case 'array': return `List<${ty(t.of)}>`; case 'nullable': { const s = ty(t.of); return s.endsWith('?') ? s : s + '?'; }
        }
        return 'JsonElement';
      };
      if (!just) out('import kotlinx.serialization.*', 'import kotlinx.serialization.json.*', '');
      else out('import kotlinx.serialization.json.JsonElement', '');
      for (const c of order) {
        if (!just) out('@Serializable');
        out(`data class ${c.name} (`);
        c.fields.forEach((f, n) => {
          let nm = camel(f.json); if (reserved('kotlin', nm)) nm = '`' + nm + '`';
          let t = ty(f.type); if (f.optional && !t.endsWith('?')) t += '?';
          const ann = !just && nm !== f.json ? `@SerialName(${JSON.stringify(f.json)}) ` : '';
          out(`    ${ann}val ${nm}: ${t}${f.optional || t.endsWith('?') ? ' = null' : ''}${n < c.fields.length - 1 ? ',' : ''}`);
        });
        out(')', '');
      }
      if (!topIsClass) out(`typealias ${topName} = ${ty(top)}`, '');
      if (!just) out('private val json = Json { ignoreUnknownKeys = false }', '', `fun ${camel(topName)}FromJson(text: String): ${topName} = json.decodeFromString(text)`, '', `fun ${camel(topName)}ToJson(value: ${topName}): String = json.encodeToString(value)`);
    } else if (lang === 'swift') {
      let needsAny = false;
      const ty = (t) => {
        switch (t.k) {
          case 'string': return 'String'; case 'integer': return 'Int'; case 'number': return 'Double'; case 'boolean': return 'Bool';
          case 'null': case 'any': needsAny = true; return just ? 'Any?' : 'JSONValue?'; case 'class': return t.cls.name;
          case 'array': return `[${ty(t.of)}]`; case 'nullable': { const s = ty(t.of); return s.endsWith('?') ? s : s + '?'; }
        }
        needsAny = true; return just ? 'Any' : 'JSONValue';
      };
      out('import Foundation', '');
      for (const c of order) {
        const selfLoop = c.fields.some((f) => loops(c, f.type));
        out(`${selfLoop ? 'final class' : 'struct'} ${c.name}${just ? '' : ': Codable'} {`);
        const names = c.fields.map((f) => { let nm = camel(f.json); if (reserved('swift', nm)) nm = '`' + nm + '`'; return nm; });
        const types = c.fields.map((f) => { let t = ty(f.type); if (f.optional && !t.endsWith('?')) t += '?'; return t; });
        c.fields.forEach((f, n) => out(`    let ${names[n]}: ${types[n]}`));
        if (selfLoop) {
          // A class holds itself by reference; classes get no memberwise init, so write one.
          out('', `    init(${names.map((nm, n) => `${nm.replace(/`/g, '')}: ${types[n]}`).join(', ')}) {`);
          names.forEach((nm) => out(`        self.${nm.replace(/`/g, '')} = ${nm}`));
          out('    }');
        }
        if (!just && c.fields.some((f, n) => names[n].replace(/`/g, '') !== f.json)) {
          out('', '    enum CodingKeys: String, CodingKey {');
          c.fields.forEach((f, n) => out(names[n].replace(/`/g, '') === f.json ? `        case ${names[n]}` : `        case ${names[n]} = ${JSON.stringify(f.json)}`));
          out('    }');
        }
        out('}', '');
      }
      if (!topIsClass) out(`typealias ${topName} = ${ty(top)}`, '');
      if (!just) {
        out(`func decode${topName}(from data: Data) throws -> ${topName} {`, `    try JSONDecoder().decode(${topName}.self, from: data)`, '}');
        if (needsAny) out('', '/// Any JSON value, for fields whose type the sample does not settle.', 'enum JSONValue: Codable {', '    case string(String), number(Double), bool(Bool), array([JSONValue]), object([String: JSONValue]), null', '', '    init(from decoder: Decoder) throws {', '        let c = try decoder.singleValueContainer()', '        if c.decodeNil() { self = .null }', '        else if let v = try? c.decode(Bool.self) { self = .bool(v) }', '        else if let v = try? c.decode(Double.self) { self = .number(v) }', '        else if let v = try? c.decode(String.self) { self = .string(v) }', '        else if let v = try? c.decode([JSONValue].self) { self = .array(v) }', '        else { self = .object(try c.decode([String: JSONValue].self)) }', '    }', '', '    func encode(to encoder: Encoder) throws {', '        var c = encoder.singleValueContainer()', '        switch self {', '        case .string(let v): try c.encode(v)', '        case .number(let v): try c.encode(v)', '        case .bool(let v): try c.encode(v)', '        case .array(let v): try c.encode(v)', '        case .object(let v): try c.encode(v)', '        case .null: try c.encodeNil()', '        }', '    }', '}');
      }
    } else if (lang === 'java') {
      const ty = (t, boxed) => {
        switch (t.k) {
          case 'string': return 'String'; case 'integer': return boxed ? 'Long' : 'long'; case 'number': return boxed ? 'Double' : 'double';
          case 'boolean': return boxed ? 'Boolean' : 'boolean'; case 'null': case 'any': return 'Object'; case 'class': return t.cls.name;
          case 'array': return `List<${ty(t.of, true)}>`; case 'nullable': return ty(t.of, true);
        }
        return 'Object';
      };
      if (!just) out('import com.fasterxml.jackson.annotation.JsonProperty;');
      out('import java.util.List;', '');
      for (const c of order) {
        out(`public record ${c.name}(`);
        c.fields.forEach((f, n) => {
          let nm = camel(f.json); if (reserved('java', nm)) nm += '_';
          out(`    ${just ? '' : `@JsonProperty(${JSON.stringify(f.json)}) `}${ty(f.type, f.optional)} ${nm}${n < c.fields.length - 1 ? ',' : ''}`);
        });
        out(') {}', '');
      }
    } else if (lang === 'schema') {
      const sch = (t) => {
        switch (t.k) {
          case 'string': case 'integer': case 'number': case 'boolean': case 'null': return { type: t.k };
          case 'any': return {}; case 'class': return { $ref: `#/$defs/${t.cls.name}` };
          case 'array': return { type: 'array', items: sch(t.of) };
          case 'nullable': { const s = sch(t.of); return s.type && typeof s.type === 'string' && !s.items ? { type: [s.type, 'null'] } : { anyOf: [s, { type: 'null' }] }; }
        }
        return {};
      };
      const defs = {};
      for (const c of classes) {
        const d = { type: 'object', properties: {}, additionalProperties: false };
        for (const f of c.fields) d.properties[f.json] = sch(f.type);
        const req = c.fields.filter((f) => !f.optional).map((f) => f.json);
        if (req.length) d.required = req;
        if (!just) d.title = c.name;
        defs[c.name] = d;
      }
      const doc = { $schema: 'https://json-schema.org/draft/2020-12/schema', ...(just ? {} : { title: topName }), ...sch(top), $defs: defs };
      if (!classes.length) delete doc.$defs;
      L.push(...JSON.stringify(doc, null, 2).split('\n'));
    }
    while (L.length && L[L.length - 1] === '') L.pop();
    const fieldLine = (t) => (t.k === 'class' ? t.cls.name : t.k === 'array' ? fieldLine(t.of) + '[]' : t.k === 'nullable' ? fieldLine(t.of) + ' or null' : t.k);
    return {
      code: L.join('\n') + '\n', lines: L,
      classes: classes.map((c) => ({ name: c.name, fields: c.fields.map((f) => `${f.json}${f.optional ? '?' : ''} ${fieldLine(f.type)}`) })),
    };
  }

  /** Reads source text of a kind (json, schema, typescript, graphql) into the model. */
  function read(text, kind, topName) {
    if (kind === 'schema') return fromSchema(readJson(text), topName);
    if (kind === 'typescript') return fromTypeScript(text, topName);
    if (kind === 'graphql') return fromGraphQL(text, topName);
    return fromJson(readJson(text), topName);
  }

  // ------------------------------------------------------------------ editing a JSON document by path
  /** Every node of a document, in order: { path, key, depth, kind, value, kids, parent }. */
  function nodes(doc) {
    const out = [];
    const kindOf = (v) => (v === null ? 'null' : v instanceof Float ? 'number' : Array.isArray(v) ? 'array' : typeof v === 'number' ? (Number.isInteger(v) ? 'integer' : 'number') : typeof v === 'object' ? 'object' : typeof v);
    const seg = (k) => (/^[A-Za-z_$][\w$]*$/.test(k) ? '.' + k : `[${JSON.stringify(k)}]`);
    const walk = (v, path, key, depth, parent) => {
      const kind = kindOf(v);
      const kids = kind === 'array' ? v.length : kind === 'object' ? Object.keys(v).length : 0;
      out.push({ path, key, depth, kind, value: v, kids, parent });
      if (kind === 'array') v.forEach((e, i) => walk(e, `${path}[${i}]`, `[${i}]`, depth + 1, path));
      else if (kind === 'object') for (const k of Object.keys(v)) walk(v[k], path + seg(k), k, depth + 1, path);
    };
    walk(doc, '$', '$', 0, null);
    return out;
  }
  /** The path with every index made a star, as the shape lock compares them: $.plates[*].ink. */
  const pattern = (path) => path.replace(/\[\d+\]/g, '[*]');
  /** { pattern: kind } for every leaf, the shape the lock keeps. */
  function shapeMap(doc) {
    const m = {};
    for (const n of nodes(doc)) {
      const p = pattern(n.path);
      const k = n.kind === 'integer' ? 'number' : n.kind;
      if (!(p in m)) m[p] = k; else if (m[p] !== k) m[p] = m[p] === 'null' ? k : k === 'null' ? m[p] : 'mixed';
    }
    return m;
  }
  /** The leaves whose kind differs from a kept shape: [{ path, was, now }]. */
  function shapeChanges(kept, doc) {
    const out = [];
    for (const n of nodes(doc)) {
      const p = pattern(n.path);
      const was = kept[p];
      const now = n.kind === 'integer' ? 'number' : n.kind;
      if (was !== undefined && was !== 'mixed' && was !== now && !(was === 'null' || now === 'null')) out.push({ path: n.path, was, now });
    }
    return out;
  }
  function parsePath(path) {
    const parts = [];
    const re = /\.([A-Za-z_$][\w$]*)|\[(\d+)\]|\[("(?:[^"\\]|\\.)*")\]/y;
    re.lastIndex = 1;
    let m;
    while (re.lastIndex < path.length && (m = re.exec(path))) parts.push(m[1] !== undefined ? m[1] : m[2] !== undefined ? Number(m[2]) : JSON.parse(m[3]));
    return parts;
  }
  function getAt(doc, path) { return parsePath(path).reduce((v, k) => (v == null ? undefined : v[k]), doc); }
  /** A copy of doc with the value at path replaced. */
  function setAt(doc, path, value) {
    const parts = parsePath(path);
    if (!parts.length) return value;
    const copy = (v) => (Array.isArray(v) ? v.slice() : v && typeof v === 'object' && !(v instanceof Float) ? Object.assign({}, v) : v);
    const rootCopy = copy(doc);
    let cur = rootCopy;
    for (let i = 0; i < parts.length - 1; i++) { cur[parts[i]] = copy(cur[parts[i]]); cur = cur[parts[i]]; }
    cur[parts[parts.length - 1]] = value;
    return rootCopy;
  }
  /** A value turned into another kind, keeping what it can: "38.6" to 38.6, 38.6 to 39 as an integer. */
  function convert(v, kind) {
    const raw = v instanceof Float ? v.v : v;
    if (kind === 'string') return raw === null ? '' : typeof raw === 'object' ? JSON.stringify(raw) : String(raw);
    if (kind === 'null') return null;
    if (kind === 'boolean') return typeof raw === 'string' ? /^(true|yes|1|on)$/i.test(raw.trim()) : Boolean(raw);
    const n = typeof raw === 'boolean' ? Number(raw) : Number(String(raw).trim());
    const ok = Number.isFinite(n) ? n : 0;
    if (kind === 'integer') return Math.round(ok);
    if (kind === 'number') return Number.isInteger(ok) ? new Float(ok) : ok;
    return v;
  }
  /** Reads what a person typed into a value cell: JSON when it reads as JSON, otherwise text. */
  function typedValue(text, kind) {
    const s = String(text);
    if (kind === 'string') return s;
    try { return readJson(s); } catch { return s; }
  }

  return { readJson, writeJson, Float, TypesError: TypeError_, fromJson, fromSchema, fromTypeScript, fromGraphQL, read, generate, LANGS, nodes, pattern, shapeMap, shapeChanges, getAt, setAt, convert, typedValue, parsePath, singular, pascal, snake, camel };
});
