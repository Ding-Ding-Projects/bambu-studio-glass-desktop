// Writers and readers for every export format of this website, and a ZIP writer.
// Pure functions only: no page, no storage. The site's own script and the tests both use it.
// Every export says its schema, encoding (UTF-8, no byte order mark) and line endings (LF).
// SPDX-License-Identifier: AGPL-3.0-only
(function (root) {
  'use strict';
  const SCHEMA = 'bsg-export/1';
  const enc = new TextEncoder();

  // ---------------------------------------------------------------- CRC-32 for ZIP
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

  // ---------------------------------------------------------------- values
  // A column is { key, label, type } with type text, number, bool, json or textnull.
  const cell = (v) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  function coerce(v, type) {
    if (type === 'number') { const n = Number(v); return v === '' || v === null || !Number.isFinite(n) ? null : n; }
    if (type === 'bool') return v === true || v === 'true';
    if (type === 'json') { if (typeof v !== 'string') return v ?? null; if (v === '') return null; try { return JSON.parse(v); } catch { return v; } }
    if (type === 'textnull') return v === '' || v === null || v === undefined ? null : String(v);
    return v === null || v === undefined ? '' : String(v);
  }
  const fix = (rows, cols) => rows.map((r) => Object.fromEntries(cols.map((c) => [c.key, coerce(r[c.key], c.type)])));

  // ---------------------------------------------------------------- the formats
  // loss: what this format cannot carry, said before the export runs.
  const FORMATS = [
    { id: 'json', label: 'JSON', ext: 'json', mime: 'application/json', icon: 'code', back: true, loss: 'Nothing is lost. It can be imported back here.' },
    { id: 'csv', label: 'CSV', ext: 'csv', mime: 'text/csv', icon: 'grid', back: true, loss: 'Nested values are written as JSON text in one cell, and numbers become text until imported back. It can be imported back here.' },
    { id: 'tsv', label: 'TSV', ext: 'tsv', mime: 'text/tab-separated-values', icon: 'grid', back: true, loss: 'Tabs and line breaks inside a value are written as \\t and \\n. It can be imported back here.' },
    { id: 'yaml', label: 'YAML', ext: 'yaml', mime: 'application/yaml', icon: 'code', back: true, loss: 'Nothing is lost. Strings are quoted. It can be imported back here.' },
    { id: 'xml', label: 'XML', ext: 'xml', mime: 'application/xml', icon: 'code', back: true, loss: 'Nested values are written as JSON text inside an element. It can be imported back here.' },
    { id: 'md', label: 'Markdown table', ext: 'md', mime: 'text/markdown', icon: 'article', back: false, loss: 'For reading only: line breaks inside a value become spaces and it cannot be imported back.' },
    { id: 'html', label: 'HTML page', ext: 'html', mime: 'text/html', icon: 'globe', back: false, loss: 'For reading or printing only: it cannot be imported back.' },
    { id: 'txt', label: 'Plain text', ext: 'txt', mime: 'text/plain', icon: 'text', back: false, loss: 'For reading only: types are lost and it cannot be imported back.' },
    { id: 'zip', label: 'ZIP of every format', ext: 'zip', mime: 'application/zip', icon: 'folder', back: true, loss: 'Every format above in one archive with relative paths and a manifest. Not encrypted; file names are visible. The JSON inside can be imported back here.' },
  ];

  function head(doc) {
    return { schema: SCHEMA, encoding: 'UTF-8', lineEndings: 'LF', source: doc.source, title: doc.title, exportedAt: doc.at || new Date().toISOString(),
      count: doc.rows.length, filter: doc.filter || 'none', omitted: doc.omitted || [], columns: doc.columns.map((c) => ({ key: c.key, label: c.label, type: c.type || 'text' })) };
  }

  const csvCell = (s) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const tsvCell = (s) => s.replace(/\\/g, '\\\\').replace(/\t/g, '\\t').replace(/\r?\n/g, '\\n');
  const xmlEsc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  const mdCell = (s) => s.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');
  const yamlKey = (k) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) ? k : JSON.stringify(k));
  const yamlVal = (v, type) => {
    if (v === null || v === undefined) return 'null';
    if (type === 'number' || type === 'bool') return String(v);
    if (type === 'json') return JSON.stringify(v);
    return JSON.stringify(String(v));
  };

  function write(fmt, doc) {
    const h = head(doc); const cols = doc.columns; const rows = doc.rows;
    if (fmt === 'json') return JSON.stringify(Object.assign({}, h, { items: rows }), null, 2) + '\n';
    if (fmt === 'csv') return [cols.map((c) => csvCell(c.key)).join(','), ...rows.map((r) => cols.map((c) => csvCell(cell(r[c.key]))).join(','))].join('\n') + '\n';
    if (fmt === 'tsv') return [cols.map((c) => c.key).join('\t'), ...rows.map((r) => cols.map((c) => tsvCell(cell(r[c.key]))).join('\t'))].join('\n') + '\n';
    if (fmt === 'yaml') {
      const meta = Object.entries(h).filter(([k]) => k !== 'columns').map(([k, v]) => `# ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
      const body = rows.map((r) => cols.map((c, i) => `${i ? '  ' : '- '}${yamlKey(c.key)}: ${yamlVal(r[c.key], c.type)}`).join('\n'));
      return [...meta, `# columns: ${JSON.stringify(h.columns)}`, rows.length ? 'items:' : 'items: []', ...body.map((b) => b.replace(/^/gm, '  '))].join('\n') + '\n';
    }
    if (fmt === 'xml') {
      const attrs = `schema="${SCHEMA}" source="${xmlEsc(String(doc.source))}" exportedAt="${xmlEsc(h.exportedAt)}" count="${rows.length}"`;
      return `<?xml version="1.0" encoding="UTF-8"?>\n<export ${attrs}>\n  <meta>${xmlEsc(JSON.stringify(h))}</meta>\n${rows.map((r) => `  <item>\n${cols.map((c) => r[c.key] === null || r[c.key] === undefined ? `    <field name="${xmlEsc(c.key)}" null="true"/>` : `    <field name="${xmlEsc(c.key)}">${xmlEsc(cell(r[c.key]))}</field>`).join('\n')}\n  </item>`).join('\n')}${rows.length ? '\n' : ''}</export>\n`;
    }
    if (fmt === 'md') {
      return [`# ${mdCell(doc.title)}`, '', `${rows.length} rows. Exported ${h.exportedAt}. Filter: ${mdCell(h.filter)}. UTF-8, LF line endings, ${SCHEMA}.`, ...(h.omitted.length ? ['', `Left out: ${h.omitted.map(mdCell).join('; ')}.`] : []), '',
        `| ${cols.map((c) => mdCell(c.label)).join(' | ')} |`, `| ${cols.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${cols.map((c) => mdCell(cell(r[c.key]))).join(' | ')} |`)].join('\n') + '\n';
    }
    if (fmt === 'html') {
      const t = xmlEsc(doc.title);
      return `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${t}</title><style>body{font:15px/1.5 system-ui,sans-serif;margin:2rem;color:#111}table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:.375rem .5rem;text-align:left;vertical-align:top;word-break:break-word}th{background:#eee}dt{font-weight:700}</style></head><body>\n<h1>${t}</h1>\n<dl><dt>Rows</dt><dd>${rows.length}</dd><dt>Exported</dt><dd>${xmlEsc(h.exportedAt)}</dd><dt>Filter</dt><dd>${xmlEsc(h.filter)}</dd><dt>Format</dt><dd>${SCHEMA}, UTF-8, LF line endings</dd>${h.omitted.length ? `<dt>Left out</dt><dd>${h.omitted.map(xmlEsc).join('; ')}</dd>` : ''}</dl>\n<table><thead><tr>${cols.map((c) => `<th>${xmlEsc(c.label)}</th>`).join('')}</tr></thead><tbody>\n${rows.map((r) => `<tr>${cols.map((c) => `<td>${xmlEsc(cell(r[c.key]))}</td>`).join('')}</tr>`).join('\n')}\n</tbody></table>\n</body></html>\n`;
    }
    if (fmt === 'txt') {
      return [`${doc.title}`, `${rows.length} rows · exported ${h.exportedAt} · filter: ${h.filter} · UTF-8, LF line endings, ${SCHEMA}`, ...(h.omitted.length ? [`Left out: ${h.omitted.join('; ')}`] : []), '',
        ...rows.map((r) => cols.map((c) => `${c.label}: ${cell(r[c.key]).replace(/\r?\n/g, ' ')}`).join('\n') + '\n')].join('\n');
    }
    throw new Error(`Unknown format: ${fmt}`);
  }

  // ---------------------------------------------------------------- reading back
  function parseCSV(text, sep) {
    const out = []; let row = []; let f = ''; let q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; continue; }
      if (ch === '"' && f === '') q = true;
      else if (ch === sep) { row.push(f); f = ''; }
      else if (ch === '\n') { row.push(f); out.push(row); row = []; f = ''; }
      else if (ch !== '\r') f += ch;
    }
    if (f !== '' || row.length) { row.push(f); out.push(row); }
    return out;
  }
  const untsv = (s) => s.replace(/\\(\\|t|n)/g, (_, c) => (c === 't' ? '\t' : c === 'n' ? '\n' : '\\'));
  const unxml = (s) => s.replace(/&(lt|gt|quot|apos|amp);/g, (_, e) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[e]);
  const table = (grid, cols, map = (x) => x) => {
    const [hdr, ...body] = grid.filter((r) => r.length && !(r.length === 1 && r[0] === ''));
    if (!hdr) return [];
    return fix(body.map((r) => Object.fromEntries(hdr.map((k, i) => [map(k), map(r[i] ?? '')]))), cols);
  };

  /** Reads an export back. Returns { source, items, format } or throws with a plain reason. */
  function read(text, cols, hint = '') {
    const t = text.replace(/^﻿/, '');
    const ext = hint.toLowerCase();
    const trimmed = t.trimStart();
    if (ext === 'json' || trimmed.startsWith('{')) {
      const d = JSON.parse(t);
      if (!d || d.schema !== SCHEMA || !Array.isArray(d.items)) throw new Error('This JSON file is not an export from this website.');
      return { source: d.source, items: fix(d.items, cols), format: 'json' };
    }
    if (ext === 'xml' || trimmed.startsWith('<?xml') || trimmed.startsWith('<export')) {
      const top = /<export\b([^>]*)>/.exec(t);
      if (!top || !/schema="bsg-export\/1"/.test(top[1])) throw new Error('This XML file is not an export from this website.');
      const source = unxml((/source="([^"]*)"/.exec(top[1]) || [])[1] || '');
      const items = [...t.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => {
        const o = {};
        for (const f of m[1].matchAll(/<field name="([^"]*)"(?: null="true"\/>|>([\s\S]*?)<\/field>)/g)) o[unxml(f[1])] = f[2] === undefined ? null : unxml(f[2]);
        return o;
      });
      return { source, items: fix(items, cols), format: 'xml' };
    }
    if (ext === 'yaml' || ext === 'yml' || /^# schema: bsg-export\/1/m.test(t)) {
      const source = (/^# source: (.*)$/m.exec(t) || [])[1] || '';
      const items = []; let cur = null;
      for (const line of t.split('\n')) {
        const m = /^ {2}(- | {2})("(?:[^"\\]|\\.)*"|[A-Za-z_][A-Za-z0-9_]*): (.*)$/.exec(line);
        if (!m) continue;
        if (m[1] === '- ') { cur = {}; items.push(cur); }
        const key = m[2].startsWith('"') ? JSON.parse(m[2]) : m[2];
        cur[key] = JSON.parse(m[3]);
      }
      return { source, items: fix(items, cols), format: 'yaml' };
    }
    if (ext === 'tsv' || (!ext && t.split('\n')[0].includes('\t'))) return { source: '', items: table(parseCSV(t, '\t'), cols, untsv), format: 'tsv' };
    if (ext === 'csv' || !ext) return { source: '', items: table(parseCSV(t, ','), cols), format: 'csv' };
    throw new Error(`Files ending in .${ext} cannot be imported back; use JSON, CSV, TSV, YAML or XML.`);
  }

  // ---------------------------------------------------------------- ZIP (stored, UTF-8 names)
  function dosTime(d) {
    return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
  }
  function zip(files, when = new Date()) {
    const parts = []; const central = []; let off = 0;
    const { time, date } = dosTime(when);
    for (const f of files) {
      if (!/^[A-Za-z0-9._ -]+(?:\/[A-Za-z0-9._ -]+)*$/.test(f.name) || f.name.split('/').includes('..')) throw new Error(`Not a safe relative path: ${f.name}`);
      const name = enc.encode(f.name); const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data; const crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, time, true); lh.setUint16(12, date, true); lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
      lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), name, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
      ch.setUint16(12, time, true); ch.setUint16(14, date, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
      ch.setUint16(28, name.length, true); ch.setUint32(42, off, true);
      central.push(new Uint8Array(ch.buffer), name);
      off += 30 + name.length + data.length;
    }
    const csize = central.reduce((n, p) => n + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, csize, true); end.setUint32(16, off, true);
    const all = [...parts, ...central, new Uint8Array(end.buffer)];
    const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0)); let at = 0;
    for (const p of all) { out.set(p, at); at += p.length; }
    return out;
  }
  /** Reads back a stored ZIP made by zip(); returns [{ name, data }]. */
  function unzip(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); const out = []; let at = 0; const dec = new TextDecoder();
    while (at + 30 <= bytes.length && dv.getUint32(at, true) === 0x04034b50) {
      if (dv.getUint16(at + 8, true) !== 0) throw new Error('Only stored ZIP files can be read here.');
      const size = dv.getUint32(at + 18, true); const nlen = dv.getUint16(at + 26, true); const xlen = dv.getUint16(at + 28, true);
      const name = dec.decode(bytes.subarray(at + 30, at + 30 + nlen)); const data = bytes.subarray(at + 30 + nlen + xlen, at + 30 + nlen + xlen + size);
      if (crc32(data) !== dv.getUint32(at + 14, true)) throw new Error(`${name} is damaged: its check value does not match.`);
      out.push({ name, data }); at += 30 + nlen + xlen + size;
    }
    return out;
  }

  /** Builds one download: { name, bytes, mime }. */
  function build(fmt, doc) {
    const base = `${doc.file || doc.source}-${(doc.at || new Date().toISOString()).slice(0, 19).replace(/[:T]/g, '-')}`;
    if (fmt === 'zip') {
      const at = doc.at || new Date().toISOString();
      const files = FORMATS.filter((f) => f.id !== 'zip').map((f) => ({ name: `${doc.file || doc.source}/${doc.file || doc.source}.${f.ext}`, data: write(f.id, Object.assign({}, doc, { at })) }));
      files.push({ name: `${doc.file || doc.source}/manifest.json`, data: JSON.stringify({ schema: SCHEMA, encoding: 'UTF-8', lineEndings: 'LF', exportedAt: at, source: doc.source, count: doc.rows.length, filter: doc.filter || 'none', omitted: doc.omitted || [], files: files.map((f) => f.name) }, null, 2) + '\n' });
      return { name: `${base}.zip`, bytes: zip(files, new Date(at)), mime: 'application/zip' };
    }
    const f = FORMATS.find((x) => x.id === fmt);
    if (!f) throw new Error(`Unknown format: ${fmt}`);
    return { name: `${base}.${f.ext}`, bytes: enc.encode(write(fmt, doc)), mime: `${f.mime};charset=utf-8` };
  }

  const api = Object.freeze({ SCHEMA, FORMATS, write, read, build, zip, unzip, crc32, parseCSV, coerce });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BSG_EXPORT = api;
})(typeof window === 'object' ? window : globalThis);
