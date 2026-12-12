// The file converter of the Tools page: what a file is, which conversions fit it, and the conversions
// that need no page (tables, hex, STL models, ZIP listings). Pictures, GZIP and taking files out of a ZIP
// need the browser and are done by tools.js with the helpers here.
// Pure functions only: no page, no storage. The site's own script and the tests both use it.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BSG_CONVERT = api;
})(typeof window === 'object' ? window : globalThis, function () {
  'use strict';

  /** An error a person can act on. fix names the way out the page offers; offset is where, counted from 0. */
  class ConvertError extends Error {
    constructor(message, fix = '', offset = -1, line = 0) { super(message); this.name = 'ConvertError'; this.fix = fix; this.offset = offset; this.line = line; }
  }
  const utf8 = new TextDecoder('utf-8');
  const enc = new TextEncoder();

  // ---------------------------------------------------------------- what a file is
  const KIND_OF_MIME = {
    'image/png': 'picture', 'image/jpeg': 'picture', 'image/gif': 'picture', 'image/webp': 'picture', 'image/bmp': 'picture',
    'application/zip': 'zip', 'application/gzip': 'gzip', 'application/pdf': 'pdf', 'application/x-7z-compressed': '7z',
    'audio/wav': 'media', 'audio/mpeg': 'media', 'audio/ogg': 'media', 'video/mp4': 'media', 'font/woff': 'font', 'font/woff2': 'font',
  };
  const TEXT_KINDS = ['text', 'json', 'csv', 'tsv', 'svg', 'stl-text', 'hextext'];
  const looksBinary = (s) => /[\x00-\x08\x0E-\x1F]/.test(s) || (s.match(/�/g) || []).length > s.length / 50;

  /** How many columns a line splits into, honouring quotes. */
  function cellsIn(line, sep) {
    let n = 1, q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"') q = !q;
      else if (c === sep && !q) n++;
    }
    return n;
  }
  function tableShape(text, sep) {
    const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 20);
    if (lines.length < 2) return 0;
    const n = cellsIn(lines[0], sep);
    if (n < 2) return 0;
    return lines.every((l, i) => cellsIn(l, sep) === n || i === lines.length - 1) ? n : 0;
  }

  /**
   * Works out what a file is from its first bytes and its size. The name of the file is never used.
   * head: the first bytes (up to 64 KB is plenty); sniff: tools.js's reader of binary signatures.
   */
  function detect(head, size, sniff) {
    const s = sniff ? sniff(head) : null;
    if (s) {
      const kind = KIND_OF_MIME[s.mime] || 'binary';
      return { kind, label: s.label, mime: s.mime, ext: s.ext };
    }
    if (size >= 84 && head.length >= 84) {
      const count = new DataView(head.buffer, head.byteOffset + 80, 4).getUint32(0, true);
      if (count > 0 && size === 84 + 50 * count) return { kind: 'stl-bin', label: `STL model, binary, ${count.toLocaleString('en-GB')} triangle${count === 1 ? '' : 's'}`, mime: 'model/stl', ext: 'stl' };
    }
    const text = utf8.decode(head.subarray(0, 65536)).replace(/^﻿/, '');
    if (!size) return { kind: 'empty', label: 'An empty file', mime: 'application/octet-stream', ext: 'bin' };
    if (looksBinary(text)) return { kind: 'binary', label: 'Binary data of no type this converter knows', mime: 'application/octet-stream', ext: 'bin' };
    const t = text.trimStart();
    if (/^solid\b/i.test(t) && /\bfacet\s+normal\b/i.test(t)) return { kind: 'stl-text', label: 'STL model, text', mime: 'model/stl', ext: 'stl' };
    if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(t)) return { kind: 'svg', label: 'SVG picture', mime: 'image/svg+xml', ext: 'svg' };
    if (t.startsWith('{') || t.startsWith('[')) return { kind: 'json', label: 'JSON', mime: 'application/json', ext: 'json' };
    const tabs = tableShape(text, '\t');
    if (tabs) return { kind: 'tsv', label: `TSV table, ${tabs} columns`, mime: 'text/tab-separated-values', ext: 'tsv' };
    const commas = tableShape(text, ',');
    if (commas) return { kind: 'csv', label: `CSV table, ${commas} columns`, mime: 'text/csv', ext: 'csv' };
    const bare = t.replace(/0x/gi, '').replace(/[\s:,-]/g, '');
    if (bare.length >= 2 && bare.length % 2 === 0 && /^[0-9a-f]+$/i.test(bare) && /[0-9]/.test(bare)) return { kind: 'hextext', label: 'Hex text', mime: 'text/plain', ext: 'txt' };
    return { kind: 'text', label: 'Plain text', mime: 'text/plain', ext: 'txt' };
  }

  // ---------------------------------------------------------------- what can be converted here
  // needs: a browser feature the row depends on; missing: what is not bundled, said on the greyed row.
  const ADAPTERS = [
    { id: 'base64', name: 'Text to Base64 and back', icon: 'binary', fits: () => true },
    { id: 'picture', name: 'PNG, JPEG and WebP pictures', icon: 'image', fits: (k) => k === 'picture' || k === 'svg', needs: 'canvas' },
    { id: 'table', name: 'JSON, CSV and TSV tables', icon: 'grid', fits: (k) => k === 'json' || k === 'csv' || k === 'tsv' },
    { id: 'hex', name: 'Hex and binary text', icon: 'code', fits: (k) => k !== 'empty' },
    { id: 'stl', name: 'STL models, binary and text', icon: 'cube', fits: (k) => k === 'stl-bin' || k === 'stl-text' },
    { id: 'zip', name: 'ZIP and 3MF archives: see and take out the files', icon: 'folder', fits: (k) => k === 'zip', needs: 'deflate-raw' },
    { id: 'gzip', name: 'GZIP packing and unpacking', icon: 'stack', fits: (k) => k !== 'empty', needs: 'gzip' },
    { id: 'textenc', name: 'Text in UTF-8, UTF-16 or Latin-1', icon: 'translate', fits: (k) => TEXT_KINDS.includes(k) },
    { id: 'pdf', name: 'PDF split and merge', icon: 'article', fits: (k) => k === 'pdf', missing: 'Needs a PDF library that is not bundled' },
    { id: 'media', name: 'Audio and video', icon: 'play', fits: (k) => k === 'media', missing: 'Needs FFmpeg, which is not bundled' },
    { id: '7z', name: 'Archives (7z)', icon: 'folder', fits: (k) => k === '7z', missing: 'Needs a 7z library that is not bundled' },
    { id: 'font', name: 'WOFF and WOFF2 fonts', icon: 'text', fits: (k) => k === 'font', missing: 'Needs a font library that is not bundled' },
  ];
  const NEEDS_WORDS = { canvas: 'This browser cannot draw pictures for a script', 'deflate-raw': 'This browser cannot unpack ZIP data (DecompressionStream)', gzip: 'This browser cannot pack or unpack GZIP (CompressionStream)' };

  /** The rows for the list, each with ready and the reason when it is not. caps: { canvas, 'deflate-raw', gzip } as booleans. */
  function rows(caps = {}) {
    return ADAPTERS.map((a) => {
      if (a.missing) return { id: a.id, name: a.name, icon: a.icon, ready: false, state: a.missing };
      if (a.needs && caps[a.needs] === false) return { id: a.id, name: a.name, icon: a.icon, ready: false, state: NEEDS_WORDS[a.needs] };
      return { id: a.id, name: a.name, icon: a.icon, ready: true, state: 'Ready' };
    });
  }

  /** What one kind of file can become here, in the order the dropdown shows. */
  function targets(kind, caps = {}) {
    const out = [];
    const add = (id, label, icon, adapter) => {
      const a = ADAPTERS.find((x) => x.id === adapter);
      if (a.needs && caps[a.needs] === false) return;
      out.push({ id, label, icon, adapter });
    };
    if (kind === 'picture' || kind === 'svg') { add('png', 'PNG picture', 'image', 'picture'); add('jpeg', 'JPEG picture', 'image', 'picture'); add('webp', 'WebP picture', 'image', 'picture'); }
    if (kind === 'json') { add('csv', 'CSV table', 'grid', 'table'); add('tsv', 'TSV table', 'grid', 'table'); add('md', 'Markdown table', 'article', 'table'); add('jsontidy', 'JSON, tidied', 'code', 'table'); }
    if (kind === 'csv') { add('json', 'JSON list of records', 'code', 'table'); add('tsv', 'TSV table', 'grid', 'table'); add('md', 'Markdown table', 'article', 'table'); }
    if (kind === 'tsv') { add('json', 'JSON list of records', 'code', 'table'); add('csv', 'CSV table', 'grid', 'table'); add('md', 'Markdown table', 'article', 'table'); }
    if (kind === 'stl-bin') add('stltext', 'STL model, text', 'cube', 'stl');
    if (kind === 'stl-text') add('stlbin', 'STL model, binary (about a fifth of the size)', 'cube', 'stl');
    if (kind === 'zip') add('unzip', 'The files inside, one by one', 'folder', 'zip');
    if (kind === 'gzip') add('gunzip', 'The file inside, unpacked', 'stack', 'gzip');
    if (kind === 'hextext') add('fromhex', 'The bytes these hex digits spell', 'code', 'hex');
    if (kind === 'text' || kind === 'json' || kind === 'csv' || kind === 'tsv' || kind === 'svg' || kind === 'stl-text') { add('utf16', 'Text in UTF-16 LE', 'translate', 'textenc'); add('latin1', 'Text in Latin-1', 'translate', 'textenc'); }
    if (kind !== 'empty') {
      add('base64', 'Base64 text', 'binary', 'base64');
      add('hexdump', 'Hex dump', 'code', 'hex');
      add('bits', 'Binary digits (0 and 1)', 'code', 'hex');
      if (kind !== 'gzip') add('gzip', 'GZIP packed file', 'stack', 'gzip');
    }
    return out;
  }

  // ---------------------------------------------------------------- tables
  /** RFC 4180 CSV, or TSV with sep '\t'. Returns rows of strings. An unclosed quote names where it opened. */
  function parseDelimited(text, sep, lenient = false) {
    const rowsOut = [];
    let row = [], cell = '', i = 0, quoted = false, openedAt = -1;
    const t = text.replace(/^﻿/, '');
    while (i < t.length) {
      const c = t[i];
      if (quoted) {
        if (c === '"') {
          if (t[i + 1] === '"') { cell += '"'; i += 2; continue; }
          quoted = false; i++; continue;
        }
        cell += c; i++; continue;
      }
      if (c === '"' && cell === '' && !lenient) { quoted = true; openedAt = i; i++; continue; }
      if (c === sep) { row.push(cell); cell = ''; i++; continue; }
      if (c === '\r' && t[i + 1] === '\n') { i++; continue; }
      if (c === '\n') { row.push(cell); rowsOut.push(row); row = []; cell = ''; i++; continue; }
      cell += c; i++;
    }
    if (quoted) {
      const line = t.slice(0, openedAt).split('\n').length;
      throw new ConvertError(`A quoted value that starts on line ${line} is never closed, so the rest of the file would become one value.`, 'lenient', openedAt, line);
    }
    if (cell !== '' || row.length) { row.push(cell); rowsOut.push(row); }
    return rowsOut.filter((r) => !(r.length === 1 && r[0] === ''));
  }

  /** A table { cols: [names], rows: [[values]] } from JSON, CSV or TSV text. */
  function readTable(text, kind, { lenient = false, oneRow = false } = {}) {
    if (kind === 'json') {
      let d;
      try { d = JSON.parse(text.replace(/^﻿/, '')); } catch (e) {
        const m = /position (\d+)/.exec(e.message);
        const at = m ? Number(m[1]) : -1;
        const line = at >= 0 ? text.slice(0, at).split('\n').length : 0;
        throw new ConvertError(`This is not valid JSON${line ? ` (line ${line})` : ''}: ${e.message.replace(/^JSON\.parse: /, '').replace(/^Unexpected/, 'unexpected')}.`, 'editor', at, line);
      }
      if (d && typeof d === 'object' && !Array.isArray(d)) {
        const list = Object.values(d).find((v) => Array.isArray(v) && v.length && v.every((x) => x && typeof x === 'object' && !Array.isArray(x)));
        if (list && !oneRow) d = list;
        else if (oneRow) d = [d];
        else throw new ConvertError('This JSON is one record, not a table. A table is a list of records, like [{"name": "PLA"}, {"name": "PETG"}].', 'onerow');
      }
      if (!Array.isArray(d) || !d.length) throw new ConvertError('This JSON has no rows: a table needs a list with at least one record.', 'editor');
      if (d.every((r) => Array.isArray(r))) {
        const [head, ...body] = d;
        return { cols: head.map((h) => String(h)), rows: body.map((r) => head.map((_, i) => r[i])) };
      }
      if (!d.every((r) => r && typeof r === 'object' && !Array.isArray(r))) throw new ConvertError('Every row of a table must be a record ({ ... }). Some rows here are plain values.', 'onerow');
      const cols = [];
      for (const r of d) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k);
      return { cols, rows: d.map((r) => cols.map((c) => r[c])) };
    }
    const all = parseDelimited(text, kind === 'tsv' ? '\t' : ',', lenient);
    if (!all.length) throw new ConvertError('This table is empty.', 'another');
    const [head, ...body] = all;
    const cols = head.map((h, i) => h.trim() || `Column ${i + 1}`);
    const wide = Math.max(cols.length, ...body.map((r) => r.length));
    for (let i = cols.length; i < wide; i++) cols.push(`Column ${i + 1}`);
    return { cols, rows: body.map((r) => cols.map((_, i) => (r[i] === undefined ? '' : r[i]))) };
  }
  const cellText = (v) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  /** Numbers and true or false read from CSV become real values in JSON. */
  const typed = (v) => {
    if (typeof v !== 'string') return v === undefined ? null : v;
    if (v === '') return null;
    if (/^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/.test(v) && v.length < 16) return Number(v);
    if (v === 'true' || v === 'false') return v === 'true';
    return v;
  };
  function writeTable(table, fmt) {
    const { cols, rows: body } = table;
    if (fmt === 'json' || fmt === 'jsontidy') return JSON.stringify(body.map((r) => Object.fromEntries(cols.map((c, i) => [c, typed(r[i])]))), null, 2) + '\n';
    if (fmt === 'csv') {
      const q = (v) => { const s = cellText(v); return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
      return [cols, ...body].map((r) => r.map(q).join(',')).join('\r\n') + '\r\n';
    }
    if (fmt === 'tsv') {
      const q = (v) => cellText(v).replace(/\\/g, '\\\\').replace(/\t/g, '\\t').replace(/\r?\n/g, '\\n');
      return [cols, ...body].map((r) => r.map(q).join('\t')).join('\n') + '\n';
    }
    if (fmt === 'md') {
      const q = (v) => cellText(v).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
      return [`| ${cols.map(q).join(' | ')} |`, `| ${cols.map(() => '---').join(' | ')} |`, ...body.map((r) => `| ${r.map(q).join(' | ')} |`)].join('\n') + '\n';
    }
    throw new ConvertError(`Unknown table format: ${fmt}`);
  }

  // ---------------------------------------------------------------- hex and bits
  function hexDump(bytes, max = 65536) {
    const n = Math.min(bytes.length, max);
    const lines = [];
    for (let a = 0; a < n; a += 16) {
      const part = bytes.subarray(a, Math.min(n, a + 16));
      const hx = Array.from(part, (b) => b.toString(16).padStart(2, '0'));
      const left = hx.slice(0, 8).join(' '), right = hx.slice(8).join(' ');
      const shown = Array.from(part, (b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('');
      lines.push(`${a.toString(16).padStart(8, '0')}  ${left.padEnd(23)}  ${right.padEnd(23)}  |${shown}|`);
    }
    if (bytes.length > n) lines.push(`… ${(bytes.length - n).toLocaleString('en-GB')} more bytes are not shown in this dump`);
    return lines.join('\n') + '\n';
  }
  const bitsText = (bytes, max = 65536) => {
    const n = Math.min(bytes.length, max);
    const words = Array.from(bytes.subarray(0, n), (b) => b.toString(2).padStart(8, '0'));
    const lines = [];
    for (let i = 0; i < words.length; i += 8) lines.push(words.slice(i, i + 8).join(' '));
    return lines.join('\n') + (bytes.length > n ? `\n… ${(bytes.length - n).toLocaleString('en-GB')} more bytes are not shown` : '') + '\n';
  };
  /** Hex digits to bytes. Spaces, colons, commas, hyphens and 0x prefixes are fine. A dump made here reads back too. */
  function hexToBytes(text) {
    let src = text;
    if (/^[0-9a-f]{8} {2}/im.test(src)) src = src.split('\n').map((l) => (/^[0-9a-f]{8} {2}/i.test(l) ? l.slice(10, 59) : '')).join(' ');
    const digits = [];
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (c === '0' && (src[i + 1] === 'x' || src[i + 1] === 'X')) { i++; continue; }
      if (/[0-9a-f]/i.test(c)) { digits.push(c); continue; }
      if (/[\s:,-]/.test(c)) continue;
      throw new ConvertError(`${c === '"' ? 'A quote' : `The character ${c}`} at position ${i + 1} is not a hex digit (0 to 9 and a to f).`, 'astext', i);
    }
    if (digits.length % 2) throw new ConvertError(`There are ${digits.length} hex digits, an odd number, so the last byte is missing a digit.`, 'astext');
    const out = new Uint8Array(digits.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(digits[2 * i] + digits[2 * i + 1], 16);
    return out;
  }

  // ---------------------------------------------------------------- STL models
  /** Reads a binary or text STL into { name, count, tris } where tris holds 12 numbers a triangle: normal, then three corners. */
  function readStl(bytes) {
    if (bytes.length >= 84) {
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const count = dv.getUint32(80, true);
      if (bytes.length === 84 + 50 * count) {
        const tris = new Float32Array(count * 12);
        for (let t = 0; t < count; t++) for (let k = 0; k < 12; k++) tris[t * 12 + k] = dv.getFloat32(84 + t * 50 + k * 4, true);
        const name = utf8.decode(bytes.subarray(0, 80)).replace(/\0[\s\S]*$/, '').replace(/^solid\s*/i, '').trim();
        return { name, count, tris, binary: true };
      }
    }
    const text = utf8.decode(bytes);
    if (!/^\s*solid\b/i.test(text)) throw new ConvertError('This is not an STL model: a binary STL has a size that matches its triangle count, and a text STL starts with "solid".', 'another');
    const name = (/^\s*solid[ \t]*([^\r\n]*)/i.exec(text) || [])[1].trim();
    const nums = [];
    const re = /\b(facet\s+normal|vertex)\s+([^\r\n]+)/gi;
    let m, line = 1, last = 0;
    while ((m = re.exec(text))) {
      const parts = m[2].trim().split(/\s+/).map(Number);
      if (parts.length < 3 || parts.slice(0, 3).some((x) => !Number.isFinite(x))) {
        line += text.slice(last, m.index).split('\n').length - 1;
        throw new ConvertError(`Line ${line} has a "${m[1].toLowerCase().replace(/\s+/, ' ')}" without three numbers.`, 'another', m.index, line);
      }
      nums.push(parts[0], parts[1], parts[2]);
    }
    if (nums.length % 12) throw new ConvertError('A triangle in this STL has fewer than three corners.', 'another');
    return { name, count: nums.length / 12, tris: Float32Array.from(nums), binary: false };
  }
  function writeStlBinary(model) {
    const out = new Uint8Array(84 + 50 * model.count);
    const dv = new DataView(out.buffer);
    const head = enc.encode(`Converted by Bambu Studio Glass${model.name ? ': ' + model.name : ''}`).subarray(0, 80);
    out.set(head, 0);
    dv.setUint32(80, model.count, true);
    for (let t = 0; t < model.count; t++) for (let k = 0; k < 12; k++) dv.setFloat32(84 + t * 50 + k * 4, model.tris[t * 12 + k], true);
    return out;
  }
  function writeStlText(model) {
    const f = (x) => (Object.is(x, -0) ? 0 : x).toExponential(6);
    const name = (model.name || 'model').replace(/[\r\n]/g, ' ');
    const lines = [`solid ${name}`];
    for (let t = 0; t < model.count; t++) {
      const v = model.tris.subarray(t * 12, t * 12 + 12);
      lines.push(`  facet normal ${f(v[0])} ${f(v[1])} ${f(v[2])}`, '    outer loop');
      for (let c = 0; c < 3; c++) lines.push(`      vertex ${f(v[3 + c * 3])} ${f(v[4 + c * 3])} ${f(v[5 + c * 3])}`);
      lines.push('    endloop', '  endfacet');
    }
    lines.push(`endsolid ${name}`);
    return lines.join('\n') + '\n';
  }
  /** Width, depth and height of a model in its own units. */
  function stlSize(model) {
    if (!model.count) return [0, 0, 0];
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let t = 0; t < model.count; t++) for (let c = 0; c < 3; c++) for (let a = 0; a < 3; a++) {
      const x = model.tris[t * 12 + 3 + c * 3 + a];
      if (x < lo[a]) lo[a] = x;
      if (x > hi[a]) hi[a] = x;
    }
    return hi.map((h, a) => h - lo[a]);
  }

  // ---------------------------------------------------------------- ZIP (and 3MF, which is a ZIP)
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (bytes) => { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

  /** The files a ZIP holds, read from its central directory: { name, size, packed, method, offset, crc, folder, locked }. */
  function zipList(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { end = i; break; }
    if (end < 0) throw new ConvertError('The end of this ZIP is missing, so it was cut short while it was copied or downloaded.', 'another');
    const count = dv.getUint16(end + 10, true);
    let at = dv.getUint32(end + 16, true);
    if (at === 0xffffffff || count === 0xffff) throw new ConvertError('This is a ZIP64 archive (over 4 GB or over 65,535 files), which is not read here.', 'another');
    const out = [];
    for (let n = 0; n < count; n++) {
      if (at + 46 > bytes.length || dv.getUint32(at, true) !== 0x02014b50) throw new ConvertError('The list of files inside this ZIP is damaged.', 'another');
      const flags = dv.getUint16(at + 8, true), method = dv.getUint16(at + 10, true), crc = dv.getUint32(at + 16, true);
      const packed = dv.getUint32(at + 20, true), size = dv.getUint32(at + 24, true);
      const nlen = dv.getUint16(at + 28, true), xlen = dv.getUint16(at + 30, true), clen = dv.getUint16(at + 32, true);
      const offset = dv.getUint32(at + 42, true);
      const nameBytes = bytes.subarray(at + 46, at + 46 + nlen);
      const name = flags & 0x800 ? utf8.decode(nameBytes) : Array.from(nameBytes, (b) => String.fromCharCode(b)).join('');
      out.push({ name, size, packed, method, offset, crc, folder: name.endsWith('/'), locked: Boolean(flags & 1) });
      at += 46 + nlen + xlen + clen;
    }
    return out;
  }
  /** The bytes of one file in a ZIP. inflateRaw(bytes) unpacks method 8 and is given by the page. The check value is compared. */
  async function zipEntry(bytes, entry, inflateRaw) {
    if (entry.locked) throw new ConvertError(`${entry.name} is locked with a password, which is not supported here.`, 'another');
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (dv.getUint32(entry.offset, true) !== 0x04034b50) throw new ConvertError(`${entry.name} cannot be found where the archive says it is.`, 'another');
    const start = entry.offset + 30 + dv.getUint16(entry.offset + 26, true) + dv.getUint16(entry.offset + 28, true);
    const packed = bytes.subarray(start, start + entry.packed);
    let data;
    if (entry.method === 0) data = packed;
    else if (entry.method === 8) {
      if (!inflateRaw) throw new ConvertError('This browser cannot unpack ZIP data.', 'another');
      data = await inflateRaw(packed);
    } else throw new ConvertError(`${entry.name} is packed with method ${entry.method}, which is not supported here (only stored and deflate are).`, 'another');
    if (crc32(data) !== entry.crc) throw new ConvertError(`${entry.name} is damaged: its check value does not match.`, 'another');
    return data;
  }

  /** A new file name with the new extension: "model.stl" becomes "model.text.stl" when the extension stays. */
  function renamed(name, ext, tag = '') {
    const base = (name || 'converted').replace(/\.[A-Za-z0-9]{1,6}$/, '');
    return `${base}${tag ? '.' + tag : ''}.${ext}`;
  }

  return Object.freeze({ ConvertError, detect, ADAPTERS, rows, targets, parseDelimited, readTable, writeTable, hexDump, bitsText, hexToBytes, readStl, writeStlBinary, writeStlText, stlSize, zipList, zipEntry, crc32, renamed, TEXT_KINDS });
});
