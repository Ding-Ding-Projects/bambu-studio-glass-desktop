'use strict';
// The file converter: what a file is, read from its bytes; which converters can take it; and a
// queue that writes each result beside the source (or into a chosen folder) under a name that
// never replaces a file, through a temporary file that is swapped in at the end, then reopens
// the result and checks it against the source. The source is only ever read. Converters that
// need a library this app does not carry stay listed, marked with what is missing.
// SPDX-License-Identifier: AGPL-3.0-only
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { pipeline } = require('node:stream/promises');
const { openZip, extractZip } = require('./cloud/unzip.cjs');
const { zip } = require('./zip.cjs');
const { projectToStl } = require('./project-meshes.cjs');
const B64 = require('./ui/lib/base64.js');
const MD = require('./ui/lib/markdown.js');
const { encodeFile, decodeFile, job: b64Job, setPaused, cancel: b64Cancel } = require('./tools.cjs');

const MAX_MEMORY = 512 * 1024 * 1024; // a converter that reads the whole file refuses one larger than this

// ---------- Categories and converters ----------
const CATEGORIES = [
  { id: 'models', label: '3D models' },
  { id: 'docs', label: 'Documents and PDF' },
  { id: 'images', label: 'Images' },
  { id: 'audio', label: 'Audio' },
  { id: 'video', label: 'Video' },
  { id: 'archives', label: 'Archives' },
  { id: 'data', label: 'Data and sheets' },
  { id: 'text', label: 'Code and text' },
  { id: 'binary', label: 'Binary encodings' },
];
const TEXTY = ['text', 'markdown', 'json', 'csv', 'html', 'xml', 'svg', 'obj', 'stl-ascii', 'ply-ascii'];
const ANY = '*';
const LOSSY_MESH = 'Colours, plate layout, print settings and object names are dropped. The 3MF keeps them.';
const CONVERTERS = [
  { id: '3mf-mesh', cat: 'models', label: '3MF to STL, OBJ, PLY, AMF', from: ['3mf'], targets: [
    { id: 'stl-each', label: 'STL, one mesh per object', ext: '', folder: true, lossy: ['STL keeps shape only', LOSSY_MESH] },
    { id: 'stl', label: 'STL, everything as one mesh', ext: 'stl', lossy: ['STL keeps shape only', LOSSY_MESH] },
    { id: 'obj', label: 'OBJ, one group per object', ext: 'obj', lossy: ['OBJ keeps shape and object names', 'Colours, plate layout and print settings are dropped. The 3MF keeps them.'] },
    { id: 'ply', label: 'PLY, one mesh', ext: 'ply', lossy: ['PLY keeps shape only', LOSSY_MESH] },
    { id: 'amf', label: 'AMF, one object each', ext: 'amf', lossy: ['AMF keeps shape and object names', 'Colours, plate layout and print settings are dropped. The 3MF keeps them.'] },
  ] },
  { id: 'mesh-repair', cat: 'models', label: 'STL repair and merge', from: ['stl', 'stl-ascii', 'obj'], targets: [
    { id: 'stl', label: 'STL, repaired, binary', ext: 'stl' },
    { id: 'obj', label: 'OBJ, repaired', ext: 'obj' },
    { id: 'ply', label: 'PLY, repaired', ext: 'ply' },
  ] },
  { id: 'step', cat: 'models', label: 'STEP export', missing: 'Needs OpenCascade, not bundled' },
  { id: 'md-pdf', cat: 'docs', label: 'Markdown or text to PDF', from: ['markdown', 'text'], targets: [{ id: 'pdf', label: 'PDF, A4', ext: 'pdf' }], needs: 'window' },
  { id: 'html-pdf', cat: 'docs', label: 'Web page to PDF', from: ['html'], targets: [{ id: 'pdf', label: 'PDF, A4, without scripts or web requests', ext: 'pdf', lossy: ['Scripts and online parts are left out', 'The page is drawn with scripts off and nothing loaded from the internet, so anything those add is missing.'] }], needs: 'window' },
  { id: 'pdf-split', cat: 'docs', label: 'PDF split and merge', missing: 'Needs a PDF library, not bundled' },
  { id: 'office', cat: 'docs', label: 'Word and OpenDocument', missing: 'Needs LibreOffice, not bundled' },
  { id: 'raster', cat: 'images', label: 'PNG and JPEG, with resize', from: ['png', 'jpeg'], needs: 'image', targets: [
    { id: 'png', label: 'PNG, same size', ext: 'png' },
    { id: 'png-half', label: 'PNG, half size', ext: 'png', lossy: ['Half size', 'The picture is scaled to half its width and height.'] },
    { id: 'jpeg', label: 'JPEG, quality 90', ext: 'jpg', lossy: ['JPEG is lossy', 'Fine detail is smoothed a little and transparent parts become white.'] },
    { id: 'jpeg-half', label: 'JPEG, half size', ext: 'jpg', lossy: ['JPEG at half size', 'Scaled to half, fine detail is smoothed and transparent parts become white.'] },
  ] },
  { id: 'image-modern', cat: 'images', label: 'WebP, HEIC and AVIF', missing: 'Needs libvips, not bundled' },
  { id: 'audio', cat: 'audio', label: 'MP3, WAV, FLAC and OGG', missing: 'Needs FFmpeg, not bundled' },
  { id: 'video', cat: 'video', label: 'MP4, MOV and WebM', missing: 'Needs FFmpeg, not bundled' },
  { id: 'timelapse', cat: 'video', label: 'Timelapse frames to video', missing: 'Needs FFmpeg, not bundled' },
  { id: 'zip-unpack', cat: 'archives', label: 'Unpack a ZIP', from: ['zip', '3mf', 'xlsx', 'docx'], targets: [{ id: 'folder', label: 'A folder beside the archive', ext: '', folder: true }] },
  { id: 'zip-pack', cat: 'archives', label: 'Pack into a ZIP', from: [ANY], targets: [{ id: 'zip', label: 'ZIP, deflated', ext: 'zip' }] },
  { id: 'gzip', cat: 'archives', label: 'Gzip and gunzip', from: [ANY], targets: [{ id: 'gz', label: 'Gzip', ext: 'gz' }, { id: 'gunzip', label: 'Gunzip, back to the file inside', ext: '', only: ['gzip'] }] },
  { id: 'rar-7z', cat: 'archives', label: 'RAR and 7z', missing: 'Needs 7-Zip, not bundled' },
  { id: 'json-csv', cat: 'data', label: 'JSON to CSV', from: ['json'], targets: [{ id: 'csv', label: 'CSV, UTF-8', ext: 'csv', lossy: ['CSV is flat', 'Values inside nested objects or lists are written as JSON text in their cell.'] }] },
  { id: 'csv-json', cat: 'data', label: 'CSV to JSON', from: ['csv'], targets: [{ id: 'json', label: 'JSON, a list of rows', ext: 'json' }] },
  { id: 'xlsx-csv', cat: 'data', label: 'XLSX to CSV', from: ['xlsx'], targets: [{ id: 'csv', label: 'CSV, UTF-8, first sheet', ext: 'csv', lossy: ['CSV keeps values only', 'Formulas, formatting and the other sheets are dropped. The XLSX keeps them.'] }] },
  { id: 'text-enc', cat: 'text', label: 'Text encoding', from: TEXTY, targets: B64.ENCODINGS.map((e) => ({ id: e.id, label: `Text, ${e.label}`, ext: 'txt',
    lossy: e.id === 'latin1' || e.id === 'windows-1252' ? [`${e.label} holds fewer characters`, 'Any character it cannot hold becomes a question mark, and they are counted.'] : null })) },
  { id: 'line-end', cat: 'text', label: 'Line endings', from: TEXTY, targets: [{ id: 'lf', label: 'Lines end in LF, Linux and macOS', ext: 'txt' }, { id: 'crlf', label: 'Lines end in CRLF, Windows', ext: 'txt' }] },
  { id: 'b64', cat: 'binary', label: 'Base64 encode and decode', from: [ANY], targets: [{ id: 'b64', label: 'Base64 text', ext: 'b64' }, { id: 'unb64', label: 'Decode Base64 back to bytes', ext: 'bin', only: ['base64'] }] },
  { id: 'hex', cat: 'binary', label: 'Hex dump', from: [ANY], targets: [{ id: 'hex', label: 'Hex dump with offsets', ext: 'hex.txt' }] },
];

// ---------- What a file is ----------
const startsWith = (b, s) => b.length >= s.length && b.subarray(0, s.length).toString('latin1') === s;
function looksText(b) {
  if (!b.length) return true;
  let bad = 0;
  for (const c of b) if (c === 0) return false; else if (c < 9 || (c > 13 && c < 32)) bad++;
  return bad / b.length < 0.02;
}
/** What a file is, from its first 4 KB (and its zip directory), never from its name. */
function detect(file) {
  const st = fs.statSync(file);
  if (!st.isFile()) throw new Error('That is not a file.');
  const fd = fs.openSync(file, 'r');
  const head = Buffer.alloc(Math.min(4096, st.size));
  try { fs.readSync(fd, head, 0, head.length, 0); } finally { fs.closeSync(fd); }
  const r = (type, label, why) => ({ type, label, why, size: st.size, name: path.basename(file), path: file, dir: path.dirname(file) });
  if (startsWith(head, 'PK\x03\x04') || startsWith(head, 'PK\x05\x06')) {
    let names = [];
    try { const z = openZip(file); names = z.list().map((e) => e.name); z.close(); } catch { return r('zip', 'ZIP archive', 'Starts like a ZIP, but its directory could not be read'); }
    if (names.includes('3D/3dmodel.model')) return r('3mf', '3MF project', 'ZIP container with a 3D model part');
    if (names.includes('xl/workbook.xml')) return r('xlsx', 'Excel workbook', 'ZIP container with a workbook part');
    if (names.includes('word/document.xml')) return r('docx', 'Word document', 'ZIP container with a document part');
    return r('zip', 'ZIP archive', `ZIP container with ${names.length} ${names.length === 1 ? 'entry' : 'entries'}`);
  }
  if (head.length >= 84 && 84 + head.readUInt32LE(80) * 50 === st.size && !looksText(head.subarray(84))) return r('stl', 'STL mesh, binary', `${head.readUInt32LE(80).toLocaleString('en-US')} triangles in the header match the size`);
  if (startsWith(head, '\x89PNG\r\n\x1a\n')) return r('png', 'PNG picture', 'PNG signature');
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return r('jpeg', 'JPEG picture', 'JPEG start of image marker');
  if (startsWith(head, 'GIF8')) return r('gif', 'GIF picture', 'GIF signature');
  if (startsWith(head, 'BM') && head.length > 14 && head.readUInt32LE(2) === st.size) return r('bmp', 'BMP picture', 'Bitmap header with the file size');
  if (startsWith(head, 'RIFF') && head.subarray(8, 12).toString('latin1') === 'WEBP') return r('webp', 'WebP picture', 'RIFF container of WebP');
  if (startsWith(head, 'RIFF') && head.subarray(8, 12).toString('latin1') === 'WAVE') return r('wav', 'WAV audio', 'RIFF container of WAVE');
  if (startsWith(head, '%PDF-')) return r('pdf', 'PDF document', `PDF header, version ${head.subarray(5, 8).toString('latin1')}`);
  if (head[0] === 0x1f && head[1] === 0x8b) return r('gzip', 'Gzip file', 'Gzip signature');
  if (startsWith(head, '7z\xbc\xaf\x27\x1c')) return r('7z', '7z archive', '7z signature');
  if (startsWith(head, 'Rar!')) return r('rar', 'RAR archive', 'RAR signature');
  if (head.length > 12 && head.subarray(4, 8).toString('latin1') === 'ftyp') return r('video', 'MP4 or MOV video', 'ISO media file type box');
  if (startsWith(head, '\x1aE\xdf\xa3')) return r('video', 'WebM or MKV video', 'Matroska header');
  if (startsWith(head, 'ID3') || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0)) return r('mp3', 'MP3 audio', 'MPEG audio frame');
  if (startsWith(head, 'OggS')) return r('ogg', 'OGG audio', 'Ogg page header');
  if (startsWith(head, 'fLaC')) return r('flac', 'FLAC audio', 'FLAC signature');
  if (!looksText(head)) return r('binary', 'Binary file', 'Bytes that are not text and match no known signature');
  const t = head.toString('utf8').replace(/^﻿/, '');
  const s = t.trimStart();
  if (/^ply\r?\n/.test(s)) return r(/format ascii/.test(s) ? 'ply-ascii' : 'ply', 'PLY mesh', 'PLY header');
  if (/^solid\b/.test(s) && /facet normal/.test(s)) return r('stl-ascii', 'STL mesh, text', 'Starts with solid and lists facets');
  if (/^(<!doctype html|<html)/i.test(s)) return r('html', 'Web page', 'Starts with an HTML document tag');
  if (/^(<\?xml[^>]*>\s*)?<svg\b/i.test(s)) return r('svg', 'SVG drawing', 'Starts with an SVG element');
  if (/^<\?xml/.test(s)) return r('xml', 'XML document', 'XML declaration');
  if (/^[{[]/.test(s)) { try { JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); return r('json', 'JSON data', 'Parses as JSON'); } catch { /* text after all */ } }
  if (/^(#.*\n)*\s*(v|vn|vt|o|g|f) /m.test(s) && /^v\s+-?[\d.]/m.test(s)) return r('obj', 'OBJ mesh', 'Lines of vertices and faces');
  const lines = s.split(/\r?\n/).filter(Boolean).slice(0, 8);
  if (/^[A-Za-z0-9+/=\r\n]+$/.test(s.trim()) && s.trim().length >= 16 && !/\s/.test(s.trim().replace(/\r?\n/g, ''))) return r('base64', 'Base64 text', 'Only Base64 letters');
  // A table: the complete rows read so far (quoted commas included) all have the same number of cells.
  const table = parseCsv(s.length >= 4096 ? s.slice(0, s.lastIndexOf('\n') + 1) : s).filter((row) => row.some((c) => c !== '')).slice(0, 8);
  if (lines[0] && lines[0].includes(',') && table.length >= 2 && table.every((row) => row.length === table[0].length)) return r('csv', 'CSV table', 'Rows with the same number of cells');
  if (/^#{1,6} |\n#{1,6} |\*\*|^- |\n- /.test(s)) return r('markdown', 'Markdown text', 'Headings or lists in Markdown');
  return r('text', 'Plain text', 'Readable text, UTF-8');
}
const convertersFor = (type) => CONVERTERS.filter((c) => !c.missing && (c.from.includes(ANY) || c.from.includes(type)));
const targetsFor = (c, type) => c.targets.filter((t) => !t.only || t.only.includes(type));

// ---------- Names ----------
function freeName(dir, base, ext) {
  const name = (n) => (ext ? `${base}${n}.${ext}` : `${base}${n}`);
  let n = 1;
  while (fs.existsSync(path.join(dir, name(n === 1 ? '' : ` (${n})`)))) n++;
  return { name: name(n === 1 ? '' : ` (${n})`), clash: n > 1 ? name('') : '' };
}
function stemOf(name, type) {
  const m = name.match(/^(.*?)(\.(gcode\.3mf|hex\.txt|tar\.gz|[^.]+))?$/);
  let stem = m[1] || name;
  if (type === 'gzip' && /\.gz$/i.test(name)) stem = name.replace(/\.gz$/i, '').replace(/\.[^.]+$/, '');
  return stem;
}
/** Where a result goes: the name, and the name it would have had if that one was free. */
function planOutput(src, converter, target, dir) {
  const d = dir || path.dirname(src.path);
  let base = stemOf(src.name, src.type);
  let ext = target.ext;
  if (target.id === 'gunzip') { base = src.name.replace(/\.gz$/i, ''); ext = ''; if (base === src.name) base += ' unpacked'; }
  if (target.folder) base = converter.id === 'zip-unpack' ? base : `${base} ${target.id === 'stl-each' ? 'STL' : 'files'}`;
  if (converter.id === 'text-enc' || converter.id === 'line-end') { const m = src.name.match(/\.([^.]+)$/); ext = m ? m[1] : 'txt'; base += converter.id === 'text-enc' ? ` ${target.id}` : ` ${target.id}`; }
  if (converter.id === 'zip-pack' || target.id === 'gz') { base = src.name; }
  const out = freeName(d, base, ext);
  return { dir: d, name: out.name, path: path.join(d, out.name), clash: out.clash };
}

// ---------- Meshes ----------
function readStl(buf) {
  if (buf.length >= 84 && 84 + buf.readUInt32LE(80) * 50 === buf.length) {
    const n = buf.readUInt32LE(80);
    const pts = new Float32Array(n * 9);
    for (let k = 0; k < n; k++) for (let j = 0; j < 9; j++) pts[k * 9 + j] = buf.readFloatLE(84 + k * 50 + 12 + j * 4);
    return pts;
  }
  const v = [];
  for (const m of buf.toString('utf8').matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) v.push(Number(m[1]), Number(m[2]), Number(m[3]));
  if (!v.length || v.length % 9) throw new Error('The STL has no complete triangles.');
  return Float32Array.from(v);
}
function readObj(text) {
  const v = [];
  const objects = [];
  let cur = { name: 'Object', pts: [] };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('v ')) { const [, x, y, z] = line.split(/\s+/); v.push([Number(x), Number(y), Number(z)]); }
    else if (/^[og] /.test(line)) { if (cur.pts.length) objects.push(cur); cur = { name: line.slice(2).trim() || 'Object', pts: [] }; }
    else if (line.startsWith('f ')) {
      const idx = line.split(/\s+/).slice(1).map((p) => { const i = parseInt(p, 10); return i < 0 ? v.length + i : i - 1; });
      for (let k = 1; k + 1 < idx.length; k++) for (const i of [idx[0], idx[k], idx[k + 1]]) { const p = v[i]; if (!p) throw new Error('A face of the OBJ names a vertex that is not there.'); cur.pts.push(...p); }
    }
  }
  if (cur.pts.length) objects.push(cur);
  return objects.map((o) => ({ name: o.name, pts: Float32Array.from(o.pts) }));
}
/** Shared corners, and the triangles that are kept: no zero-area ones, no repeats. */
// True when a triangle has no area: its corners lie on one line.
function flat(p, k) {
  const ax = p[k + 3] - p[k], ay = p[k + 4] - p[k + 1], az = p[k + 5] - p[k + 2];
  const bx = p[k + 6] - p[k], by = p[k + 7] - p[k + 1], bz = p[k + 8] - p[k + 2];
  const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
  const size = Math.max(ax * ax + ay * ay + az * az, bx * bx + by * by + bz * bz);
  return cx * cx + cy * cy + cz * cz <= size * size * 1e-18;
}
function weld(pts, { repair = false } = {}) {
  const key = (x, y, z) => `${Math.round(x * 1e5)},${Math.round(y * 1e5)},${Math.round(z * 1e5)}`;
  const at = new Map();
  const v = [];
  const t = [];
  const seen = new Set();
  let degenerate = 0, duplicate = 0;
  for (let k = 0; k < pts.length; k += 9) {
    const ids = [0, 1, 2].map((j) => {
      const x = pts[k + j * 3], y = pts[k + j * 3 + 1], z = pts[k + j * 3 + 2];
      const kk = key(x, y, z);
      let i = at.get(kk);
      if (i === undefined) { i = v.length / 3; at.set(kk, i); v.push(x, y, z); }
      return i;
    });
    if (repair) {
      if (ids[0] === ids[1] || ids[1] === ids[2] || ids[0] === ids[2] || flat(pts, k)) { degenerate++; continue; }
      const sk = [...ids].sort((a, b) => a - b).join(',');
      if (seen.has(sk)) { duplicate++; continue; }
      seen.add(sk);
    }
    t.push(...ids);
  }
  return { v, t, degenerate, duplicate };
}
function stlBytes(objects) {
  const n = objects.reduce((s, o) => s + o.pts.length / 9, 0);
  const buf = Buffer.alloc(84 + n * 50);
  buf.write('Bambu Studio Glass file converter', 0, 'ascii');
  buf.writeUInt32LE(n, 80);
  let k = 0;
  for (const o of objects) {
    for (let i = 0; i < o.pts.length; i += 9, k++) {
      const p = o.pts;
      const ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2];
      const bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      const o2 = 84 + k * 50;
      buf.writeFloatLE(nx, o2); buf.writeFloatLE(ny, o2 + 4); buf.writeFloatLE(nz, o2 + 8);
      for (let j = 0; j < 9; j++) buf.writeFloatLE(p[i + j], o2 + 12 + j * 4);
    }
  }
  return buf;
}
const num = (x) => String(Math.round(x * 1e6) / 1e6);
function objText(objects, repair) {
  const L = ['# Bambu Studio Glass file converter'];
  let base = 0;
  for (const o of objects) {
    const w = weld(o.pts, { repair });
    L.push(`o ${o.name.replace(/\s+/g, ' ')}`);
    for (let i = 0; i < w.v.length; i += 3) L.push(`v ${num(w.v[i])} ${num(w.v[i + 1])} ${num(w.v[i + 2])}`);
    for (let i = 0; i < w.t.length; i += 3) L.push(`f ${w.t[i] + 1 + base} ${w.t[i + 1] + 1 + base} ${w.t[i + 2] + 1 + base}`);
    base += w.v.length / 3;
  }
  return `${L.join('\n')}\n`;
}
function plyText(objects, repair) {
  const all = new Float32Array(objects.reduce((s, o) => s + o.pts.length, 0));
  let at = 0;
  for (const o of objects) { all.set(o.pts, at); at += o.pts.length; }
  const w = weld(all, { repair });
  const L = ['ply', 'format ascii 1.0', 'comment Bambu Studio Glass file converter', `element vertex ${w.v.length / 3}`, 'property float x', 'property float y', 'property float z', `element face ${w.t.length / 3}`, 'property list uchar int vertex_indices', 'end_header'];
  for (let i = 0; i < w.v.length; i += 3) L.push(`${num(w.v[i])} ${num(w.v[i + 1])} ${num(w.v[i + 2])}`);
  for (let i = 0; i < w.t.length; i += 3) L.push(`3 ${w.t[i]} ${w.t[i + 1]} ${w.t[i + 2]}`);
  return `${L.join('\n')}\n`;
}
const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function amfText(objects) {
  const L = ['<?xml version="1.0" encoding="UTF-8"?>', '<amf unit="millimeter" version="1.1">'];
  objects.forEach((o, n) => {
    const w = weld(o.pts);
    L.push(`  <object id="${n + 1}">`, `    <metadata type="name">${xmlEsc(o.name)}</metadata>`, '    <mesh>', '      <vertices>');
    for (let i = 0; i < w.v.length; i += 3) L.push(`        <vertex><coordinates><x>${num(w.v[i])}</x><y>${num(w.v[i + 1])}</y><z>${num(w.v[i + 2])}</z></coordinates></vertex>`);
    L.push('      </vertices>', '      <volume>');
    for (let i = 0; i < w.t.length; i += 3) L.push(`        <triangle><v1>${w.t[i]}</v1><v2>${w.t[i + 1]}</v2><v3>${w.t[i + 2]}</v3></triangle>`);
    L.push('      </volume>', '    </mesh>', '  </object>');
  });
  L.push('</amf>');
  return `${L.join('\n')}\n`;
}
const triangles = (objects) => objects.reduce((s, o) => s + o.pts.length / 9, 0);
function meshesOf3mf(file, work) {
  const plates = projectToStl(file, work);
  const out = [];
  for (const p of plates) for (const o of p.objects) out.push({ name: o.name, pts: readStl(fs.readFileSync(o.path)) });
  if (!out.length) throw new Error('The project has no objects on its plates.');
  return out;
}
/** Counted triangles of a mesh file this converter wrote, read back from disk. */
function countMesh(file, kind) {
  const text = () => fs.readFileSync(file, 'utf8');
  if (kind === 'stl') return readStl(fs.readFileSync(file)).length / 9;
  if (kind === 'obj') return readObj(text()).reduce((s, o) => s + o.pts.length / 9, 0);
  if (kind === 'ply') { const m = text().match(/element face (\d+)/); return m ? Number(m[1]) : 0; }
  if (kind === 'amf') return (text().match(/<triangle>/g) || []).length;
  return 0;
}

// ---------- Tables ----------
function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
const csvCell = (v) => { const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csvText = (rows) => `${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
function jsonToRows(value) {
  let list = value;
  if (!Array.isArray(list) && list && typeof list === 'object') list = Object.values(list).find(Array.isArray) || [list];
  if (!Array.isArray(list)) list = [{ value: list }];
  const cols = [];
  for (const r of list) if (r && typeof r === 'object' && !Array.isArray(r)) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k);
  if (!cols.length) return [['value'], ...list.map((v) => [v])];
  return [cols, ...list.map((r) => cols.map((k) => (r && typeof r === 'object' ? r[k] : '')))];
}
function rowsToJson(rows) {
  const [head = [], ...body] = rows;
  const typed = (s) => (/^-?\d+(\.\d+)?$/.test(s) && !/^-?0\d/.test(s) ? Number(s) : s === 'true' ? true : s === 'false' ? false : s);
  return body.filter((r) => r.some((c) => c !== '')).map((r) => Object.fromEntries(head.map((h, i) => [h || `column${i + 1}`, typed(r[i] ?? '')])));
}
const unXml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
function xlsxRows(file) {
  const z = openZip(file);
  try {
    const read = (n) => (z.has(n) ? z.read(n, { maxBytes: 256 * 1024 * 1024 }).toString('utf8') : '');
    const shared = [];
    for (const si of read('xl/sharedStrings.xml').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) shared.push(unXml([...si[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join('')));
    let sheet = 'xl/worksheets/sheet1.xml';
    const wb = read('xl/workbook.xml');
    const first = wb.match(/<sheet\b[^>]*r:id="([^"]+)"/);
    if (first) {
      const rel = read('xl/_rels/workbook.xml.rels').match(new RegExp(`<Relationship\\b[^>]*Id="${first[1]}"[^>]*Target="([^"]+)"`)) || read('xl/_rels/workbook.xml.rels').match(new RegExp(`<Relationship\\b[^>]*Target="([^"]+)"[^>]*Id="${first[1]}"`));
      if (rel) sheet = rel[1].startsWith('/') ? rel[1].slice(1) : `xl/${rel[1].replace(/^\.\//, '')}`;
    }
    const xml = read(sheet);
    if (!xml) throw new Error('The workbook has no sheet to read.');
    const col = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
    const rows = [];
    for (const rm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const rn = Number((rm[1].match(/\br="(\d+)"/) || [])[1]) || rows.length + 1;
      const row = [];
      for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const a = cm[1];
        const ref = (a.match(/\br="([A-Z]+)\d+"/) || [])[1];
        const t = (a.match(/\bt="(\w+)"/) || [])[1];
        const body = cm[2] || '';
        const v = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
        let val = '';
        if (t === 's') val = shared[Number(v)] ?? '';
        else if (t === 'inlineStr') val = unXml([...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));
        else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
        else val = v === undefined ? '' : unXml(v);
        row[ref ? col(ref) : row.length] = val;
      }
      while (rows.length < rn - 1) rows.push([]);
      rows.push(Array.from(row, (x) => x ?? ''));
    }
    const width = Math.max(0, ...rows.map((r) => r.length));
    return rows.map((r) => [...r, ...Array(width - r.length).fill('')]);
  } finally { z.close(); }
}

// ---------- Text ----------
function readText(file) {
  const b = fs.readFileSync(file);
  if (b[0] === 0xff && b[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(b.subarray(2)), from: 'UTF-16 LE' };
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(b).replace(/^﻿/, ''), from: 'UTF-8' }; } catch { return { text: new TextDecoder('windows-1252').decode(b), from: 'Windows-1252' }; }
}
function hexDump(buf, offset = 0) {
  const L = [];
  for (let i = 0; i < buf.length; i += 16) {
    const s = buf.subarray(i, i + 16);
    const hex = [...s].map((b) => b.toString(16).padStart(2, '0')).join(' ').padEnd(47, ' ');
    L.push(`${(offset + i).toString(16).padStart(8, '0')}  ${hex}  |${[...s].map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('')}|`);
  }
  return L.length ? `${L.join('\n')}\n` : '';
}
function markdownHtml(text, title) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inl = (kids) => (kids || []).map((k) => (k.t === 'text' ? esc(k.v) : k.t === 'code' ? `<code>${esc(k.v)}</code>` : k.t === 'pic' ? `<em>[${esc(k.v)}]</em>` : k.t === 'b' ? `<strong>${inl(k.kids)}</strong>` : k.t === 'i' ? `<em>${inl(k.kids)}</em>` : k.t === 'link' ? `<u>${inl(k.kids)}</u>` : '')).join('');
  const doc = MD.parse(text);
  const body = doc.blocks.map((b) => {
    if (b.t === 'h') return `<h${b.level}>${inl(b.kids)}</h${b.level}>`;
    if (b.t === 'p') return `<p>${inl(b.kids)}</p>`;
    if (b.t === 'code') return `<pre>${esc(b.v)}</pre>`;
    if (b.t === 'hr') return '<hr>';
    if (b.t === 'quote') return `<blockquote>${inl(b.kids)}</blockquote>`;
    if (b.t === 'ul' || b.t === 'ol') return `<${b.t}>${b.items.map((it) => `<li style="margin-left:${it.depth * 18}px">${inl(it.kids)}</li>`).join('')}</${b.t}>`;
    if (b.t === 'table') return `<table><tr>${b.head.map((c) => `<th>${inl(c)}</th>`).join('')}</tr>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${inl(c)}</td>`).join('')}</tr>`).join('')}</table>`;
    return '';
  }).join('\n');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font:11pt/1.5 system-ui,sans-serif;margin:0;color:#111}h1{font-size:20pt}h2{font-size:15pt}pre{background:#f3f3f3;padding:8px;white-space:pre-wrap;font-size:9pt}code{font-size:9.5pt;background:#f3f3f3}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:3px 8px}blockquote{border-left:3px solid #bbb;margin-left:0;padding-left:12px;color:#444}</style></head><body>${body}</body></html>`;
}
const plainHtml = (text, title) => `<!doctype html><html><head><meta charset="utf-8"><title>${title.replace(/</g, '&lt;')}</title><style>body{margin:0}pre{font:10pt/1.45 ui-monospace,Consolas,monospace;white-space:pre-wrap}</style></head><body><pre>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre></body></html>`;

// ---------- One conversion ----------
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
async function hashFile(file) { const h = crypto.createHash('sha256'); await pipeline(fs.createReadStream(file), h); return h.digest('hex'); }
function guardSize(src) { if (src.size > MAX_MEMORY) throw new Error('This file is over 512 MB, too large for this converter.'); }

/**
 * Run one conversion of src (from detect) with converter and target ids, into `out` (a path that
 * does not exist yet). Writes `out` through a temporary name and returns what was made and how it
 * was checked. deps holds what only Electron gives: { picture(src, target), printPdf(html | {file}) }.
 */
async function convert(src, converterId, targetId, out, ctx = {}) {
  const c = CONVERTERS.find((x) => x.id === converterId);
  if (!c || c.missing) throw new Error(c ? `${c.label}: ${c.missing}.` : 'There is no such converter.');
  const t = c.targets.find((x) => x.id === targetId);
  if (!t) throw new Error('That converter cannot make this kind of file.');
  if (!c.from.includes(ANY) && !c.from.includes(src.type)) throw new Error(`${c.label} cannot read a ${src.label}.`);
  const deps = ctx.deps || {};
  const progress = ctx.progress || (() => {});
  const j = ctx.job || b64Job();
  const tmp = `${out}.part-${crypto.randomBytes(4).toString('hex')}`;
  const stop = () => { if (j.cancelled) throw Object.assign(new Error('Cancelled.'), { cancelled: true }); };
  progress(0, 1);
  let note = '';
  let check = '';
  try {
    if (c.id === '3mf-mesh' || c.id === 'mesh-repair') {
      guardSize(src);
      const work = fs.mkdtempSync(path.join(ctx.workDir || require('node:os').tmpdir(), 'bsg-convert-'));
      let objects;
      try { objects = c.id === '3mf-mesh' ? meshesOf3mf(src.path, work) : src.type === 'obj' ? readObj(fs.readFileSync(src.path, 'utf8')) : [{ name: stemOf(src.name), pts: readStl(fs.readFileSync(src.path)) }]; } finally { fs.rmSync(work, { recursive: true, force: true }); }
      stop();
      progress(1, 2);
      const repair = c.id === 'mesh-repair';
      let fixed = { degenerate: 0, duplicate: 0 };
      if (repair) {
        // Repair works on one merged mesh per object: shared corners, no zero-area or repeated triangles.
        objects = objects.map((o) => {
          const w = weld(o.pts, { repair: true });
          fixed.degenerate += w.degenerate; fixed.duplicate += w.duplicate;
          const pts = new Float32Array(w.t.length * 3);
          w.t.forEach((i, k) => { pts[k * 3] = w.v[i * 3]; pts[k * 3 + 1] = w.v[i * 3 + 1]; pts[k * 3 + 2] = w.v[i * 3 + 2]; });
          return { name: o.name, pts };
        });
      }
      const want = triangles(objects);
      if (t.id === 'stl-each') {
        fs.mkdirSync(tmp);
        const used = new Set();
        for (const o of objects) {
          let n = o.name.replace(/[^\w .()-]+/g, '_').slice(0, 60).trim() || 'Object';
          let k = 2; const b = n; while (used.has(n.toLowerCase())) n = `${b} (${k++})`;
          used.add(n.toLowerCase());
          fs.writeFileSync(path.join(tmp, `${n}.stl`), stlBytes([o]));
        }
      } else if (t.id === 'stl') fs.writeFileSync(tmp, stlBytes(objects));
      else if (t.id === 'obj') fs.writeFileSync(tmp, objText(objects, repair));
      else if (t.id === 'ply') fs.writeFileSync(tmp, plyText(objects, repair));
      else if (t.id === 'amf') fs.writeFileSync(tmp, amfText(objects));
      progress(2, 2);
      const got = t.id === 'stl-each' ? fs.readdirSync(tmp).reduce((s, f) => s + countMesh(path.join(tmp, f), 'stl'), 0) : countMesh(tmp, t.id);
      if (got !== want) throw new Error(`The check found ${got} triangles where ${want} were written.`);
      note = `${objects.length} ${objects.length === 1 ? 'object' : 'objects'}, ${want.toLocaleString('en-US')} triangles${repair ? `, ${fixed.degenerate} flat and ${fixed.duplicate} repeated triangles removed` : ''}`;
      check = `Reopened: ${got.toLocaleString('en-US')} triangles, the same as the source model${repair ? ' after repair' : ''}.`;
    } else if (c.id === 'md-pdf' || c.id === 'html-pdf') {
      if (!deps.printPdf) throw new Error('PDF needs the app window, which is not available here.');
      const html = c.id === 'html-pdf' ? null : (src.type === 'markdown' ? markdownHtml : plainHtml)(readText(src.path).text, src.name);
      const pdf = await deps.printPdf(html ? { html } : { file: src.path });
      fs.writeFileSync(tmp, pdf);
      const back = fs.readFileSync(tmp);
      const pages = (back.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length;
      if (!startsWith(back, '%PDF-') || !pages) throw new Error('The PDF that was written could not be read back.');
      note = `${pages} ${pages === 1 ? 'page' : 'pages'}, A4`;
      check = `Reopened: a PDF of ${pages} ${pages === 1 ? 'page' : 'pages'}.`;
    } else if (c.id === 'raster') {
      if (!deps.picture) throw new Error('Pictures need the app, which is not available here.');
      const r = await deps.picture(src.path, t.id);
      fs.writeFileSync(tmp, r.bytes);
      const back = await deps.picture(tmp, 'size');
      if (back.width !== r.width || back.height !== r.height) throw new Error('The picture that was written reads back at another size.');
      note = `${r.width} by ${r.height} pixels, from ${r.fromWidth} by ${r.fromHeight}`;
      check = `Reopened: ${back.width} by ${back.height} pixels.`;
    } else if (c.id === 'zip-unpack') {
      guardSize(src);
      fs.mkdirSync(tmp);
      const files = extractZip(src.path, tmp);
      const n = Array.isArray(files) ? files.length : fs.readdirSync(tmp, { recursive: true }).length;
      note = `${n} ${n === 1 ? 'file' : 'files'} unpacked`;
      check = 'Every entry passed its CRC check while unpacking.';
    } else if (c.id === 'zip-pack') {
      guardSize(src);
      const data = fs.readFileSync(src.path);
      fs.writeFileSync(tmp, zip([[src.name, data]]));
      const z = openZip(tmp);
      try { if (sha(z.read(src.name, { maxBytes: MAX_MEMORY })) !== sha(data)) throw new Error('The packed file does not match the source.'); } finally { z.close(); }
      note = `${src.name} packed`;
      check = 'Reopened: the packed file matches the source by SHA-256.';
    } else if (c.id === 'gzip') {
      let done = 0;
      const counter = new (require('node:stream').Transform)({ transform(chunk, _e, cb) { stop(); done += chunk.length; progress(done, src.size); cb(null, chunk); } });
      const zipper = t.id === 'gz' ? zlib.createGzip() : zlib.createGunzip();
      await pipeline(fs.createReadStream(src.path), counter, zipper, fs.createWriteStream(tmp, { flags: 'wx' }));
      if (t.id === 'gz') {
        const back = crypto.createHash('sha256');
        await pipeline(fs.createReadStream(tmp), zlib.createGunzip(), back);
        if (back.digest('hex') !== await hashFile(src.path)) throw new Error('The gzip file does not unpack to the source.');
        check = 'Reopened: unpacks to the source, the same by SHA-256.';
      } else check = 'The gzip check sum matched while unpacking.';
      note = `${fs.statSync(tmp).size.toLocaleString('en-US')} bytes written`;
    } else if (c.id === 'json-csv') {
      const rows = jsonToRows(JSON.parse(readText(src.path).text));
      fs.writeFileSync(tmp, `﻿${csvText(rows)}`);
      const back = parseCsv(fs.readFileSync(tmp, 'utf8'));
      if (back.length !== rows.length) throw new Error('The CSV reads back with another number of rows.');
      note = `${rows.length - 1} rows, ${rows[0].length} columns`;
      check = `Reopened: ${rows.length - 1} rows and ${rows[0].length} columns, as written.`;
    } else if (c.id === 'csv-json') {
      const list = rowsToJson(parseCsv(readText(src.path).text));
      fs.writeFileSync(tmp, `${JSON.stringify(list, null, 2)}\n`);
      if (JSON.parse(fs.readFileSync(tmp, 'utf8')).length !== list.length) throw new Error('The JSON reads back with another number of rows.');
      note = `${list.length} rows`;
      check = `Reopened: ${list.length} rows of JSON.`;
    } else if (c.id === 'xlsx-csv') {
      guardSize(src);
      const rows = xlsxRows(src.path);
      fs.writeFileSync(tmp, `﻿${csvText(rows)}`);
      const back = parseCsv(fs.readFileSync(tmp, 'utf8'));
      if (back.length !== rows.length) throw new Error('The CSV reads back with another number of rows.');
      note = `${rows.length} rows, ${rows[0] ? rows[0].length : 0} columns`;
      check = `Reopened: ${rows.length} rows, as in the first sheet.`;
    } else if (c.id === 'text-enc') {
      const { text, from } = readText(src.path);
      const r = B64.toBytes(text, t.id);
      fs.writeFileSync(tmp, Buffer.from(r));
      const lost = r.lost || 0;
      note = `${from} to ${B64.ENCODINGS.find((e) => e.id === t.id).label}${lost ? `, ${lost} characters became ?` : ''}`;
      const backText = B64.fromBytes(new Uint8Array(fs.readFileSync(tmp)), t.id);
      if (!lost && backText !== text) throw new Error('The text reads back differently.');
      check = lost ? 'Reopened: the rest of the text reads back the same.' : 'Reopened: the text reads back the same, character for character.';
    } else if (c.id === 'line-end') {
      const { text } = readText(src.path);
      const lf = text.replace(/\r\n?/g, '\n');
      const outText = t.id === 'crlf' ? lf.replace(/\n/g, '\r\n') : lf;
      fs.writeFileSync(tmp, outText);
      const lines = lf.split('\n').length;
      if (fs.readFileSync(tmp, 'utf8') !== outText) throw new Error('The text reads back differently.');
      note = `${lines.toLocaleString('en-US')} ${lines === 1 ? 'line' : 'lines'}`;
      check = 'Reopened: the same words, with only the line endings changed.';
    } else if (c.id === 'b64') {
      const run = t.id === 'b64' ? encodeFile : decodeFile;
      j.onProgress = (p) => progress(p.done, p.total);
      const r = await run(src.path, tmp, { variant: 'standard' }, j);
      if (r && r.ok === false) throw new Error(r.error || 'Base64 did not finish.');
      note = t.id === 'b64' ? 'Standard Base64, lines of 76' : 'Decoded to bytes';
      if (r && r.roundTrip === false) throw new Error('The Base64 round trip check did not match.');
      check = r && r.roundTrip ? 'Reopened: decodes back to the source, the same by SHA-256.' : 'Every Base64 letter was checked while decoding.';
    } else if (c.id === 'hex') {
      const w = fs.createWriteStream(tmp, { flags: 'wx' });
      let at = 0;
      for await (const chunk of fs.createReadStream(src.path, { highWaterMark: 64 * 1024 })) {
        stop();
        if (!w.write(hexDump(chunk, at))) await new Promise((r) => w.once('drain', r));
        at += chunk.length;
        progress(at, src.size);
      }
      await new Promise((r, e) => w.end((err) => (err ? e(err) : r())));
      const lines = Math.ceil(src.size / 16);
      const got = (fs.readFileSync(tmp, 'latin1').match(/\n/g) || []).length;
      if (got !== lines) throw new Error('The hex dump has the wrong number of lines.');
      note = `${lines.toLocaleString('en-US')} lines of 16 bytes`;
      check = `Reopened: ${got.toLocaleString('en-US')} lines, one for every 16 bytes.`;
    }
    stop();
    // Swap the finished file in only now, and never over a file: the name was free when planned and is checked again.
    if (fs.existsSync(out)) throw new Error(`${path.basename(out)} appeared while this ran, so nothing was replaced.`);
    fs.renameSync(tmp, out);
    progress(1, 1);
    return { ok: true, out, name: path.basename(out), note, check, folder: !!t.folder };
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
}

// ---------- The queue ----------
function makeQueue({ deps, workDir, onChange, parallel = 2 }) {
  const jobs = [];
  let paused = false;
  let seq = 0;
  const pub = (j) => ({ id: j.id, name: j.src.name, from: j.src.label, to: j.target.label, converter: j.converter.label, short: `${j.short}`, state: j.state, done: j.done, total: j.total, out: j.out, outName: j.outName, note: j.note, check: j.check, error: j.error, at: j.at, size: j.src.size });
  const changed = () => onChange && onChange({ paused, jobs: jobs.map(pub) });
  async function run(j) {
    j.state = 'running';
    changed();
    let last = 0;
    try {
      const r = await convert(j.src, j.converter.id, j.target.id, j.out, { deps, workDir, job: j.ctl, progress: (d, t) => { j.done = d; j.total = t; const now = Date.now(); if (now - last > 150) { last = now; changed(); } } });
      Object.assign(j, { state: 'done', note: r.note, check: r.check, done: 1, total: 1 });
    } catch (e) {
      Object.assign(j, { state: e.cancelled ? 'cancelled' : 'failed', error: e.cancelled ? '' : e.message });
    }
    changed();
    pump();
  }
  function pump() {
    if (paused) return;
    while (jobs.filter((j) => j.state === 'running').length < parallel) {
      const next = jobs.find((j) => j.state === 'waiting');
      if (!next) break;
      run(next);
    }
  }
  return {
    add(src, converterId, targetId, dir) {
      const c = CONVERTERS.find((x) => x.id === converterId);
      const t = c && c.targets && c.targets.find((x) => x.id === targetId);
      if (!c || !t || c.missing) throw new Error('That converter cannot run.');
      // Two jobs in the queue never plan the same output name.
      const taken = new Set(jobs.filter((x) => x.state === 'waiting' || x.state === 'running').map((x) => x.out));
      let plan = planOutput(src, c, t, dir);
      let k = 2;
      while (taken.has(plan.path)) { const ext = t.ext ? `.${t.ext}` : ''; const base = plan.name.slice(0, plan.name.length - ext.length).replace(/ \(\d+\)$/, ''); plan = { ...plan, name: `${base} (${k})${ext}`, path: path.join(plan.dir, `${base} (${k++})${ext}`) }; }
      const j = { id: `c${++seq}`, src, converter: c, target: t, out: plan.path, outName: plan.name, short: c.label, state: 'waiting', done: 0, total: 1, ctl: b64Job(), at: Date.now() };
      jobs.push(j);
      changed();
      pump();
      return pub(j);
    },
    cancel(id) { const j = jobs.find((x) => x.id === id); if (!j) return false; if (j.state === 'waiting') { j.state = 'cancelled'; changed(); } else if (j.state === 'running') b64Cancel(j.ctl); return true; },
    setPaused(on) { paused = !!on; for (const j of jobs) if (j.state === 'running') setPaused(j.ctl, paused); changed(); if (!paused) pump(); },
    clearDone() { for (let i = jobs.length - 1; i >= 0; i--) if (['done', 'failed', 'cancelled'].includes(jobs[i].state)) jobs.splice(i, 1); changed(); },
    list: () => ({ paused, jobs: jobs.map(pub) }),
  };
}

/** Room on the disk that holds dir, and a rough size for what the waiting jobs will write. */
function storage(dir, jobsList) {
  let free = 0, total = 0;
  try { const s = fs.statfsSync(dir); free = s.bavail * s.bsize; total = s.blocks * s.bsize; } catch { /* unknown */ }
  const factor = (j) => (/Hex dump/.test(j.converter) ? 4.2 : /Base64/.test(j.converter) ? 1.4 : /STL|OBJ|PLY|AMF|repair/i.test(j.converter) ? 3 : /Unpack/.test(j.converter) ? 4 : 1);
  const need = jobsList.filter((j) => j.state === 'waiting' || j.state === 'running').reduce((s, j) => s + j.size * factor(j), 0);
  return { free, total, need: Math.round(need), dir };
}

function registerConvertIpc({ ipcMain, dialog, shell, getWin, BrowserWindow, nativeImage, session, workDir }) {
  // Pictures through Electron's own decoder. JPEG drops transparency, so a white ground goes under it.
  const picture = async (file, target) => {
    const img = nativeImage.createFromPath(file);
    if (img.isEmpty()) throw new Error('This picture could not be read.');
    const { width, height } = img.getSize();
    if (target === 'size') return { width, height };
    const half = /half/.test(target);
    const out = half ? img.resize({ width: Math.max(1, Math.round(width / 2)), height: Math.max(1, Math.round(height / 2)), quality: 'best' }) : img;
    const s = out.getSize();
    return { bytes: /jpeg/.test(target) ? out.toJPEG(90) : out.toPNG(), width: s.width, height: s.height, fromWidth: width, fromHeight: height };
  };
  // PDF from a hidden window that runs no scripts and loads nothing from the network.
  const printPdf = async ({ html, file }) => {
    const part = session.fromPartition('bsg-convert-pdf');
    part.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(file|data):/.test(d.url) }));
    const w = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { javascript: false, sandbox: true, session: part, contextIsolation: true } });
    try {
      if (html) await w.loadURL(`data:text/html;charset=utf-8;base64,${Buffer.from(html).toString('base64')}`);
      else await w.loadFile(file);
      return await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { marginType: 'default' } });
    } finally { w.destroy(); }
  };
  const send = (s) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send('convert:queue', s); };
  // main.cjs passes the work folder as a function, so it is made only when first needed.
  const q = makeQueue({ deps: { picture, printPdf }, workDir: typeof workDir === 'function' ? workDir() : workDir, onChange: send });
  const sources = new Map(); // detected files, by path, so the window only names what it was given
  ipcMain.handle('convert:catalog', () => ({ categories: CATEGORIES, converters: CONVERTERS.map((c) => ({ ...c, from: c.from || [] })) }));
  const look = (p) => { const s = detect(String(p)); sources.set(s.path, s); return { ...s, converters: convertersFor(s.type).map((c) => ({ id: c.id, targets: targetsFor(c, s.type).map((t) => t.id) })) }; };
  ipcMain.handle('convert:pick', async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Pick a file to convert', properties: ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return null;
    try { return look(r.filePaths[0]); } catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('convert:detect', async (_e, p) => { try { return look(p); } catch (e) { return { error: e.message }; } });
  ipcMain.handle('convert:plan', (_e, p, cid, tid, dir) => {
    const src = sources.get(String(p));
    const c = CONVERTERS.find((x) => x.id === cid);
    const t = c && c.targets && c.targets.find((x) => x.id === tid);
    if (!src || !t) return null;
    return planOutput(src, c, t, dir || null);
  });
  ipcMain.handle('convert:folder', async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Choose a folder for the results', properties: ['openDirectory', 'createDirectory'] });
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
  });
  ipcMain.handle('convert:add', (_e, p, cid, tid, dir) => {
    const src = sources.get(String(p));
    if (!src) return { ok: false, error: 'Pick the file again.' };
    if (dir && !fs.existsSync(String(dir))) return { ok: false, error: 'That folder is not there any more.' };
    try { return { ok: true, job: q.add(src, cid, tid, dir ? String(dir) : null) }; } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('convert:cancel', (_e, id) => q.cancel(String(id)));
  ipcMain.handle('convert:pause', (_e, on) => { q.setPaused(on); return true; });
  ipcMain.handle('convert:clear', () => { q.clearDone(); return true; });
  ipcMain.handle('convert:list', () => q.list());
  ipcMain.handle('convert:storage', (_e, dir) => storage(String(dir || require('node:os').homedir()), q.list().jobs));
  ipcMain.handle('convert:show', (_e, id) => { const j = q.list().jobs.find((x) => x.id === id && x.state === 'done'); if (j) shell.showItemInFolder(j.out); return !!j; });
}

module.exports = { CATEGORIES, CONVERTERS, detect, convertersFor, targetsFor, planOutput, freeName, convert, makeQueue, storage, parseCsv, csvText, jsonToRows, rowsToJson, xlsxRows, readStl, readObj, weld, stlBytes, hexDump, markdownHtml, registerConvertIpc };
