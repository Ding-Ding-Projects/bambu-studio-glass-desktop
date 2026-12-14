// Writers and readers for every export format of this website, a ZIP writer, and an encrypted 7z writer and reader.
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
    { id: 'zip', label: 'ZIP of every format', ext: 'zip', mime: 'application/zip', icon: 'folder', back: true, archive: true, loss: 'Every format above in one archive with relative paths and a manifest. Not encrypted; file names are visible. The JSON inside can be imported back here.' },
    { id: '7z', label: '7z, encrypted, names hidden', ext: '7z', mime: 'application/x-7z-compressed', icon: 'lock', back: true, archive: true, secret: true, loss: 'The same files as the ZIP, encrypted with AES-256 under your password, file names included; 7-Zip opens it. Stored, not compressed. Without the password nobody can open it, this website included. It can be imported back here.' },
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

  // ---------------------------------------------------------------- 7z, encrypted (AES-256 with SHA-256 key rounds)
  // The 7z container with one folder per stream: stored data encrypted with 7-Zip's own AES-256 method
  // (06F10701), and the header encrypted too, so file names are hidden. Data is stored, not compressed.
  // Reading takes the same kind of file: stored or AES-encrypted folders, one coder each.
  const SZ_SIG = [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c];
  const SZ_AES = [0x06, 0xf1, 0x07, 0x01];

  // SHA-256, kept running across many updates (7-Zip's key rounds feed one hash).
  const SHA_K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
  function sha256() {
    const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    const w = new Uint32Array(64); const buf = new Uint8Array(64); let fill = 0; let total = 0;
    const block = () => {
      for (let i = 0; i < 16; i++) w[i] = (buf[i * 4] << 24) | (buf[i * 4 + 1] << 16) | (buf[i * 4 + 2] << 8) | buf[i * 4 + 3];
      for (let i = 16; i < 64; i++) {
        const a = w[i - 15], b = w[i - 2];
        const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
        const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], k = h[7];
      for (let i = 0; i < 64; i++) {
        const t1 = (k + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + SHA_K[i] + w[i]) | 0;
        const t2 = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += k;
    };
    const update = (bytes) => { for (let i = 0; i < bytes.length; i++) { buf[fill++] = bytes[i]; if (fill === 64) { block(); fill = 0; } } total += bytes.length; };
    const digest = () => {
      const bits = total * 8; buf[fill++] = 0x80;
      if (fill > 56) { buf.fill(0, fill); block(); fill = 0; }
      buf.fill(0, fill, 56);
      const hi = Math.floor(bits / 0x100000000), lo = bits >>> 0;
      buf[56] = hi >>> 24; buf[57] = hi >>> 16; buf[58] = hi >>> 8; buf[59] = hi; buf[60] = lo >>> 24; buf[61] = lo >>> 16; buf[62] = lo >>> 8; buf[63] = lo;
      block();
      const out = new Uint8Array(32);
      for (let i = 0; i < 8; i++) { out[i * 4] = h[i] >>> 24; out[i * 4 + 1] = h[i] >>> 16; out[i * 4 + 2] = h[i] >>> 8; out[i * 4 + 3] = h[i]; }
      return out;
    };
    return { update, digest };
  }

  // AES-256 (FIPS 197), block by block; CBC is done around it.
  const SB = new Uint8Array(256); const ISB = new Uint8Array(256);
  (() => {
    let p = 1, q = 1;
    const rot = (x, s) => ((x << s) | (x >>> (8 - s))) & 0xff;
    do {
      p = (p ^ ((p << 1) & 0xff) ^ (p & 0x80 ? 0x1b : 0)) & 0xff;
      q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 0xff; if (q & 0x80) q ^= 0x09;
      SB[p] = (q ^ rot(q, 1) ^ rot(q, 2) ^ rot(q, 3) ^ rot(q, 4) ^ 0x63) & 0xff;
    } while (p !== 1);
    SB[0] = 0x63;
    for (let i = 0; i < 256; i++) ISB[SB[i]] = i;
  })();
  const xt = (a) => ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff;
  const gmul = (a, b) => { let r = 0; while (b) { if (b & 1) r ^= a; a = xt(a); b >>= 1; } return r; };
  const M9 = new Uint8Array(256), M11 = new Uint8Array(256), M13 = new Uint8Array(256), M14 = new Uint8Array(256);
  for (let i = 0; i < 256; i++) { M9[i] = gmul(i, 9); M11[i] = gmul(i, 11); M13[i] = gmul(i, 13); M14[i] = gmul(i, 14); }
  function aesKey(key) {
    if (key.length !== 32) throw new Error('AES-256 needs a 32-byte key.');
    const w = new Uint8Array(240); w.set(key); let rcon = 1;
    for (let i = 32; i < 240; i += 4) {
      let t0 = w[i - 4], t1 = w[i - 3], t2 = w[i - 2], t3 = w[i - 1];
      if (i % 32 === 0) { const x = t0; t0 = SB[t1] ^ rcon; t1 = SB[t2]; t2 = SB[t3]; t3 = SB[x]; rcon = xt(rcon); }
      else if (i % 32 === 16) { t0 = SB[t0]; t1 = SB[t1]; t2 = SB[t2]; t3 = SB[t3]; }
      w[i] = w[i - 32] ^ t0; w[i + 1] = w[i - 31] ^ t1; w[i + 2] = w[i - 30] ^ t2; w[i + 3] = w[i - 29] ^ t3;
    }
    return w;
  }
  const tmp = new Uint8Array(16);
  function aesEncBlock(w, s) {
    for (let i = 0; i < 16; i++) s[i] ^= w[i];
    for (let r = 1; r <= 14; r++) {
      for (let i = 0; i < 16; i++) tmp[i] = SB[s[i]];
      for (let c = 0; c < 4; c++) for (let row = 0; row < 4; row++) s[c * 4 + row] = tmp[((c + row) % 4) * 4 + row];
      if (r < 14) {
        for (let c = 0; c < 4; c++) {
          const a0 = s[c * 4], a1 = s[c * 4 + 1], a2 = s[c * 4 + 2], a3 = s[c * 4 + 3];
          s[c * 4] = xt(a0) ^ xt(a1) ^ a1 ^ a2 ^ a3; s[c * 4 + 1] = a0 ^ xt(a1) ^ xt(a2) ^ a2 ^ a3;
          s[c * 4 + 2] = a0 ^ a1 ^ xt(a2) ^ xt(a3) ^ a3; s[c * 4 + 3] = xt(a0) ^ a0 ^ a1 ^ a2 ^ xt(a3);
        }
      }
      for (let i = 0; i < 16; i++) s[i] ^= w[r * 16 + i];
    }
  }
  function aesDecBlock(w, s) {
    for (let i = 0; i < 16; i++) s[i] ^= w[224 + i];
    for (let r = 13; r >= 0; r--) {
      for (let i = 0; i < 16; i++) tmp[i] = s[i];
      for (let c = 0; c < 4; c++) for (let row = 0; row < 4; row++) s[((c + row) % 4) * 4 + row] = ISB[tmp[c * 4 + row]];
      for (let i = 0; i < 16; i++) s[i] ^= w[r * 16 + i];
      if (r > 0) {
        for (let c = 0; c < 4; c++) {
          const a0 = s[c * 4], a1 = s[c * 4 + 1], a2 = s[c * 4 + 2], a3 = s[c * 4 + 3];
          s[c * 4] = M14[a0] ^ M11[a1] ^ M13[a2] ^ M9[a3]; s[c * 4 + 1] = M9[a0] ^ M14[a1] ^ M11[a2] ^ M13[a3];
          s[c * 4 + 2] = M13[a0] ^ M9[a1] ^ M14[a2] ^ M11[a3]; s[c * 4 + 3] = M11[a0] ^ M13[a1] ^ M9[a2] ^ M14[a3];
        }
      }
    }
  }
  function cbcEncrypt(key, iv, data) {
    const w = aesKey(key); const n = Math.ceil(data.length / 16) * 16 || 16;
    const out = new Uint8Array(n); out.set(data); const prev = Uint8Array.from(iv); const s = new Uint8Array(16);
    for (let at = 0; at < n; at += 16) { for (let i = 0; i < 16; i++) s[i] = out[at + i] ^ prev[i]; aesEncBlock(w, s); out.set(s, at); prev.set(s); }
    return out;
  }
  function cbcDecrypt(key, iv, data) {
    if (data.length % 16) throw new Error('This encrypted part is not a whole number of AES blocks, so the file is damaged.');
    const w = aesKey(key); const out = new Uint8Array(data.length); const prev = Uint8Array.from(iv); const s = new Uint8Array(16);
    for (let at = 0; at < data.length; at += 16) { s.set(data.subarray(at, at + 16)); aesDecBlock(w, s); for (let i = 0; i < 16; i++) out[at + i] = s[i] ^ prev[i]; prev.set(data.subarray(at, at + 16)); }
    return out;
  }
  // 7-Zip's key: one SHA-256 over 2^cycles rounds of salt, the password as UTF-16LE, and a 64-bit round counter.
  function szKey(password, cycles = 19, salt = new Uint8Array(0)) {
    if (cycles === 0x3f) { const k = new Uint8Array(32); const pw = utf16(password); k.set(salt.subarray(0, 32)); k.set(pw.subarray(0, 32 - Math.min(32, salt.length)), Math.min(32, salt.length)); return k; }
    if (cycles > 24) throw new Error(`This file asks for 2^${cycles} key rounds, more than this website will run.`);
    const pw = utf16(password); const unit = new Uint8Array(salt.length + pw.length + 8); unit.set(salt); unit.set(pw, salt.length);
    const c = salt.length + pw.length; const h = sha256(); const rounds = 2 ** cycles;
    for (let r = 0; r < rounds; r++) { h.update(unit); for (let i = 0; i < 8; i++) { unit[c + i] = (unit[c + i] + 1) & 0xff; if (unit[c + i]) break; } }
    return h.digest();
  }
  function utf16(s) { const out = new Uint8Array(s.length * 2); for (let i = 0; i < s.length; i++) { const u = s.charCodeAt(i); out[i * 2] = u & 0xff; out[i * 2 + 1] = u >>> 8; } return out; }

  // The 7z number: a first byte whose leading ones say how many bytes follow.
  function szNum(out, v) {
    if (!Number.isSafeInteger(v) || v < 0) throw new Error('A 7z size must be a whole number.');
    let first = 0, mask = 0x80, i = 0;
    for (; i < 8; i++) { if (v < 2 ** (7 * (i + 1))) { first |= Math.floor(v / 2 ** (8 * i)); break; } first |= mask; mask >>= 1; }
    out.push(first & 0xff);
    for (let j = 0; j < i; j++) out.push(Math.floor(v / 2 ** (8 * j)) % 256);
  }
  const u32 = (out, v) => out.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
  const randomBytes = (n) => {
    const c = globalThis.crypto;
    if (!c || !c.getRandomValues) throw new Error('This browser has no secure random numbers, so it cannot encrypt.');
    return c.getRandomValues(new Uint8Array(n));
  };
  function szFolder(out, coder) {
    szNum(out, 1);
    if (coder.kind === 'aes') { out.push(0x24, ...SZ_AES); szNum(out, coder.props.length); out.push(...coder.props); }
    else out.push(0x01, 0x00);
  }
  function szPacked(plain, opts, key, iv) {
    if (!opts.password) return { bytes: plain, coder: { kind: 'copy' } };
    return { bytes: cbcEncrypt(key, iv, plain), coder: { kind: 'aes', props: [0x40 | opts.cycles, 0x0f, ...iv] } };
  }
  /** Writes a 7z. files: [{ name, data }]; opts: { password, cycles (default 19), when, rand }. */
  function sevenZip(files, opts = {}) {
    const o = Object.assign({ cycles: 19, when: new Date(), rand: randomBytes }, opts);
    if (o.password !== undefined && (typeof o.password !== 'string' || !o.password)) throw new Error('Type a password to encrypt the 7z.');
    if (!files.length) throw new Error('There is nothing to put in the 7z.');
    const items = files.map((f) => ({ name: f.name, data: typeof f.data === 'string' ? enc.encode(f.data) : f.data }));
    for (const it of items) if (!it.data.length) throw new Error(`${it.name} is empty, and this writer stores only files with content.`);
    const all = new Uint8Array(items.reduce((n, it) => n + it.data.length, 0)); let at = 0;
    for (const it of items) { all.set(it.data, at); at += it.data.length; }
    const key = o.password ? szKey(o.password, o.cycles) : null;
    const main = szPacked(all, o, key, o.password ? o.rand(16) : null);
    const ft = BigInt(o.when.getTime() + 11644473600000) * 10000n;
    const h = [0x01, 0x04, 0x06]; szNum(h, 0); szNum(h, 1); h.push(0x09); szNum(h, main.bytes.length); h.push(0x00);
    h.push(0x07, 0x0b); szNum(h, 1); h.push(0x00); szFolder(h, main.coder); h.push(0x0c); szNum(h, all.length); h.push(0x00);
    h.push(0x08, 0x0d); szNum(h, items.length); h.push(0x09); for (const it of items.slice(0, -1)) szNum(h, it.data.length);
    h.push(0x0a, 0x01); for (const it of items) u32(h, crc32(it.data)); h.push(0x00, 0x00);
    h.push(0x05); szNum(h, items.length);
    const names = []; for (const it of items) { for (let i = 0; i < it.name.length; i++) { const u = it.name.charCodeAt(i); names.push(u & 0xff, u >>> 8); } names.push(0, 0); }
    h.push(0x11); szNum(h, names.length + 1); h.push(0x00, ...names);
    h.push(0x14); szNum(h, 2 + items.length * 8); h.push(0x01, 0x00);
    for (let i = 0; i < items.length; i++) for (let b = 0n; b < 64n; b += 8n) h.push(Number((ft >> b) & 0xffn));
    h.push(0x00, 0x00);
    const plainHead = Uint8Array.from(h);
    let next = plainHead; let tail = new Uint8Array(0);
    if (o.password) {
      const head = szPacked(plainHead, o, key, o.rand(16));
      tail = head.bytes;
      const e = [0x17, 0x06]; szNum(e, main.bytes.length); szNum(e, 1); e.push(0x09); szNum(e, head.bytes.length); e.push(0x00);
      e.push(0x07, 0x0b); szNum(e, 1); e.push(0x00); szFolder(e, head.coder); e.push(0x0c); szNum(e, plainHead.length);
      e.push(0x0a, 0x01); u32(e, crc32(plainHead)); e.push(0x00, 0x00);
      next = Uint8Array.from(e);
    }
    const out = new Uint8Array(32 + main.bytes.length + tail.length + next.length);
    out.set(SZ_SIG); out[7] = 4; out.set(main.bytes, 32); out.set(tail, 32 + main.bytes.length); out.set(next, 32 + main.bytes.length + tail.length);
    const dv = new DataView(out.buffer);
    const offset = main.bytes.length + tail.length;
    dv.setUint32(12, offset % 0x100000000, true); dv.setUint32(16, Math.floor(offset / 0x100000000), true);
    dv.setUint32(20, next.length, true); dv.setUint32(24, 0, true); dv.setUint32(28, crc32(next), true);
    dv.setUint32(8, crc32(out.subarray(12, 32)), true);
    return out;
  }

  // ---- reading
  function szReader(b, p = 0) {
    const r = {
      get pos() { return p; },
      byte() { if (p >= b.length) throw new Error('The 7z header ends too early, so the file is damaged.'); return b[p++]; },
      num() { const first = r.byte(); let mask = 0x80, v = 0; for (let i = 0; i < 8; i++) { if (!(first & mask)) return v + (first & (mask - 1)) * 2 ** (8 * i); v += r.byte() * 2 ** (8 * i); mask >>= 1; } return v; },
      u32() { const v = (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0; if (p + 4 > b.length) throw new Error('The 7z header ends too early, so the file is damaged.'); p += 4; return v; },
      bytes(n) { if (p + n > b.length) throw new Error('The 7z header ends too early, so the file is damaged.'); const s = b.subarray(p, p + n); p += n; return s; },
      bits(n) { const out = []; let v = 0, mask = 0; for (let i = 0; i < n; i++) { if (!mask) { v = r.byte(); mask = 0x80; } out.push(!!(v & mask)); mask >>= 1; } return out; },
      digests(n) { const all = r.byte(); const def = all ? Array(n).fill(true) : r.bits(n); return def.map((d) => (d ? r.u32() : null)); },
    };
    return r;
  }
  function szStreams(r) {
    const s = { packPos: 0, packSizes: [], folders: [], sub: null };
    for (;;) {
      const id = r.num();
      if (id === 0x00) return s;
      if (id === 0x06) {
        s.packPos = r.num(); const n = r.num();
        for (let t = r.num(); t !== 0x00; t = r.num()) { if (t === 0x09) for (let i = 0; i < n; i++) s.packSizes.push(r.num()); else if (t === 0x0a) r.digests(n); else throw new Error('This 7z has a part this website cannot read.'); }
      } else if (id === 0x07) {
        if (r.num() !== 0x0b) throw new Error('This 7z has a part this website cannot read.');
        const nf = r.num(); if (r.byte()) throw new Error('This 7z keeps its folder list elsewhere, which this website cannot read.');
        for (let f = 0; f < nf; f++) {
          const nc = r.num(); const coders = [];
          for (let c = 0; c < nc; c++) {
            const flag = r.byte(); const coderId = Array.from(r.bytes(flag & 0x0f));
            if (flag & 0x10) { r.num(); r.num(); }
            const props = flag & 0x20 ? r.bytes(r.num()) : new Uint8Array(0);
            coders.push({ id: coderId, props });
          }
          s.folders.push({ coders, sizes: [], crc: null });
        }
        if (r.num() !== 0x0c) throw new Error('This 7z has a part this website cannot read.');
        for (const f of s.folders) f.sizes.push(r.num());
        for (let t = r.num(); t !== 0x00; t = r.num()) { if (t === 0x0a) r.digests(s.folders.length).forEach((d, i) => { s.folders[i].crc = d; }); else throw new Error('This 7z has a part this website cannot read.'); }
      } else if (id === 0x08) {
        const counts = s.folders.map(() => 1); const sizes = []; let crcs = null;
        for (let t = r.num(); t !== 0x00; t = r.num()) {
          if (t === 0x0d) for (let i = 0; i < counts.length; i++) counts[i] = r.num();
          else if (t === 0x09) s.folders.forEach((f, i) => { let left = f.sizes[0]; for (let k = 1; k < counts[i]; k++) { const v = r.num(); sizes.push(v); left -= v; } if (counts[i]) sizes.push(left); });
          else if (t === 0x0a) { const need = s.folders.reduce((n, f, i) => n + (counts[i] === 1 && f.crc !== null ? 0 : counts[i]), 0); crcs = r.digests(need); }
          else throw new Error('This 7z has a part this website cannot read.');
        }
        if (!sizes.length) s.folders.forEach((f, i) => { if (counts[i]) sizes.push(f.sizes[0]); });
        const list = []; let k = 0;
        s.folders.forEach((f, i) => { for (let j = 0; j < counts[i]; j++) list.push(counts[i] === 1 && f.crc !== null ? f.crc : crcs ? crcs[k++] : null); });
        s.sub = { counts, sizes, crcs: list };
      } else throw new Error('This 7z has a part this website cannot read.');
    }
  }
  function szDecode(bytes, s, password) {
    let at = 32 + s.packPos; const outs = [];
    s.folders.forEach((f, i) => {
      const packed = bytes.subarray(at, at + s.packSizes[i]); at += s.packSizes[i];
      if (packed.length !== s.packSizes[i]) throw new Error('The 7z is cut short, so the file is damaged.');
      if (f.coders.length !== 1) throw new Error('This 7z is compressed. This website reads 7z files that are stored and encrypted, like the ones it writes; open this one with 7-Zip.');
      const c = f.coders[0]; let plain;
      if (c.id.length === 1 && c.id[0] === 0x00) plain = packed;
      else if (c.id.join() === SZ_AES.join()) {
        if (!password) { const e = new Error('This 7z is encrypted. Type its password.'); e.needsPassword = true; throw e; }
        const b0 = c.props[0], b1 = c.props[1] || 0;
        const saltSize = ((b0 >> 7) & 1) + (b1 >> 4), ivSize = ((b0 >> 6) & 1) + (b1 & 0x0f);
        if (c.props.length !== ((b0 & 0xc0) ? 2 + saltSize + ivSize : 1)) throw new Error('The encryption settings in this 7z are damaged.');
        const salt = c.props.subarray(2, 2 + saltSize); const iv = new Uint8Array(16); iv.set(c.props.subarray(2 + saltSize, 2 + saltSize + ivSize));
        plain = cbcDecrypt(szKey(password, b0 & 0x3f, salt), iv, packed);
      } else throw new Error('This 7z is compressed. This website reads 7z files that are stored and encrypted, like the ones it writes; open this one with 7-Zip.');
      const out = plain.subarray(0, f.sizes[0]);
      if (f.crc !== null && crc32(out) !== f.crc) { const e = new Error(c.id.length === 4 ? 'The password is wrong, or the file is damaged.' : 'A part of this 7z is damaged: its check value does not match.'); e.wrongPassword = c.id.length === 4; throw e; }
      outs.push(out);
    });
    return outs;
  }
  /** Reads a 7z with stored or AES-encrypted folders; returns [{ name, data }]. */
  function unSevenZip(bytes, password) {
    if (bytes.length < 32 || SZ_SIG.some((v, i) => bytes[i] !== v)) throw new Error('This is not a 7z file.');
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (crc32(bytes.subarray(12, 32)) !== dv.getUint32(8, true)) throw new Error('The start of this 7z is damaged.');
    const off = dv.getUint32(12, true) + dv.getUint32(16, true) * 0x100000000; const size = dv.getUint32(20, true) + dv.getUint32(24, true) * 0x100000000;
    let head = bytes.subarray(32 + off, 32 + off + size);
    if (head.length !== size) throw new Error('The 7z is cut short, so the file is damaged.');
    if (crc32(head) !== dv.getUint32(28, true)) throw new Error('The 7z header is damaged.');
    let r = szReader(head); let id = r.num();
    if (id === 0x17) { const s = szStreams(r); head = szDecode(bytes, s, password)[0]; r = szReader(head); id = r.num(); }
    if (id !== 0x01) throw new Error('This 7z has a header this website cannot read.');
    let streams = { folders: [], sub: { sizes: [], crcs: [] } }; let names = []; let empty = [];
    for (let t = r.num(); t !== 0x00; t = r.num()) {
      if (t === 0x04) { streams = szStreams(r); if (!streams.sub) streams.sub = { sizes: streams.folders.map((f) => f.sizes[0]), crcs: streams.folders.map((f) => f.crc), counts: streams.folders.map(() => 1) }; }
      else if (t === 0x05) {
        const n = r.num(); empty = Array(n).fill(false);
        for (let p = r.num(); p !== 0x00; p = r.num()) {
          const len = r.num(); const body = r.bytes(len);
          if (p === 0x11) { if (body[0]) throw new Error('This 7z keeps its names elsewhere, which this website cannot read.'); let s = ''; for (let i = 1; i + 1 < body.length; i += 2) { const u = body[i] | (body[i + 1] << 8); if (u) s += String.fromCharCode(u); else { names.push(s); s = ''; } } }
          else if (p === 0x0e) { const rr = szReader(body); empty = rr.bits(n); }
        }
        if (names.length !== n) throw new Error('The file names in this 7z do not add up, so it is damaged.');
      } else if (t === 0x02 || t === 0x03) throw new Error('This 7z has a part this website cannot read.');
      else throw new Error('This 7z has a part this website cannot read.');
    }
    const folderData = streams.folders.length ? szDecode(bytes, streams, password) : [];
    const pieces = []; folderData.forEach((d, i) => { let at = 0; const count = streams.sub.counts ? streams.sub.counts[i] : 1; for (let k = 0; k < count; k++) { const n = streams.sub.sizes[pieces.length]; pieces.push(d.subarray(at, at + n)); at += n; } });
    let k = 0;
    return names.map((name, i) => {
      if (empty[i]) return { name, data: new Uint8Array(0) };
      const data = pieces[k]; const crc = streams.sub.crcs[k]; k++;
      if (!data) throw new Error('The files in this 7z do not add up, so it is damaged.');
      if (crc !== null && crc !== undefined && crc32(data) !== crc) throw new Error(`${name} is damaged: its check value does not match.`);
      return { name, data };
    });
  }

  /** Builds one download: { name, bytes, mime }. */
  function build(fmt, doc, opts = {}) {
    const base = `${doc.file || doc.source}-${(doc.at || new Date().toISOString()).slice(0, 19).replace(/[:T]/g, '-')}`;
    if (fmt === 'zip' || fmt === '7z') {
      const at = doc.at || new Date().toISOString();
      const files = FORMATS.filter((f) => !f.archive).map((f) => ({ name: `${doc.file || doc.source}/${doc.file || doc.source}.${f.ext}`, data: write(f.id, Object.assign({}, doc, { at })) }));
      files.push({ name: `${doc.file || doc.source}/manifest.json`, data: JSON.stringify({ schema: SCHEMA, encoding: 'UTF-8', lineEndings: 'LF', exportedAt: at, source: doc.source, count: doc.rows.length, filter: doc.filter || 'none', omitted: doc.omitted || [], files: files.map((f) => f.name) }, null, 2) + '\n' });
      if (fmt === '7z') {
        if (!opts.password) throw new Error('Type a password to encrypt the 7z.');
        return { name: `${base}.7z`, bytes: sevenZip(files, { password: opts.password, when: new Date(at), cycles: opts.cycles || 19 }), mime: 'application/x-7z-compressed' };
      }
      return { name: `${base}.zip`, bytes: zip(files, new Date(at)), mime: 'application/zip' };
    }
    const f = FORMATS.find((x) => x.id === fmt);
    if (!f) throw new Error(`Unknown format: ${fmt}`);
    return { name: `${base}.${f.ext}`, bytes: enc.encode(write(fmt, doc)), mime: `${f.mime};charset=utf-8` };
  }

  const api = Object.freeze({ SCHEMA, FORMATS, write, read, build, zip, unzip, sevenZip, unSevenZip, szKey, sha256, cbcEncrypt, cbcDecrypt, crc32, parseCSV, coerce });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BSG_EXPORT = api;
})(typeof window === 'object' ? window : globalThis);
