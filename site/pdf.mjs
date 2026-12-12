// The phone-size PDF edition of this website: every docs article and every feature article, laid
// out on 360 x 780 point pages with a table of contents, bookmarks and links that work. Written
// here with no library: the standard PDF fonts need no embedding, and their widths are below.
// checkPdf reads a finished file back and reports what it found, so the Docs page and the tests
// show what the file really holds.
// SPDX-License-Identifier: AGPL-3.0-only
import { deflateSync, inflateSync } from 'node:zlib';

export const PAGE = { w: 360, h: 780 };
const M = { l: 24, r: 24, t: 40, b: 44 };
// Character widths of Helvetica and Helvetica-Bold in thousandths of the size, for codes 32 to 255
// in the Windows Latin 1 encoding (Adobe's standard metrics). Courier is 600 throughout.
const W_H = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,761,556,0,222,556,333,1000,556,556,333,1000,667,333,1000,0,611,0,0,222,222,333,333,350,556,1000,333,1000,500,333,944,0,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500];
const W_B = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,761,556,0,278,556,500,1000,556,556,333,1000,667,333,1000,0,611,0,0,278,278,500,500,350,556,1000,333,1000,556,333,944,0,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556];

// Windows Latin 1 places for the Unicode characters it keeps in 128 to 159.
const CP = { 0x20ac: 128, 0x201a: 130, 0x0192: 131, 0x201e: 132, 0x2026: 133, 0x2020: 134, 0x2021: 135, 0x02c6: 136, 0x2030: 137, 0x0160: 138, 0x2039: 139, 0x0152: 140, 0x017d: 142, 0x2018: 145, 0x2019: 146, 0x201c: 147, 0x201d: 148, 0x2022: 149, 0x2013: 150, 0x2014: 151, 0x02dc: 152, 0x2122: 153, 0x0161: 154, 0x203a: 155, 0x0153: 156, 0x017e: 158, 0x0178: 159 };
const SWAP = { '→': '->', '←': '<-', '↑': '^', '↓': 'v', '≥': '>=', '≤': '<=', '≈': '~', '−': '-', '‐': '-', '‑': '-', ' ': ' ', ' ': ' ', '​': '', '✓': 'v', '✔': 'v', '✕': 'x', '✗': 'x', '­': '' };
/** Text in the one-byte encoding the standard fonts use. Characters it lacks are dropped. */
export function encode(s) {
  let out = '';
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    if ((c >= 32 && c <= 126) || (c >= 160 && c <= 255)) out += ch;
    else if (CP[c]) out += String.fromCharCode(CP[c]);
    else if (ch in SWAP) out += SWAP[ch];
    else if (c === 9 || c === 10 || c === 13) out += ' ';
  }
  return out;
}
const FONTS = { H: 'Helvetica', B: 'Helvetica-Bold', I: 'Helvetica-Oblique', C: 'Courier' };
const FONT_ID = { H: 'F1', B: 'F2', I: 'F3', C: 'F4' };
/** Width in points of encoded text. */
export function width(t, font, size) {
  if (font === 'C') return t.length * 0.6 * size;
  const tab = font === 'B' ? W_B : W_H;
  let w = 0;
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); w += tab[c - 32] || 556; }
  return (w * size) / 1000;
}
const lit = (t) => '(' + t.replace(/[\\()]/g, (c) => '\\' + c).replace(/[\x80-\xff]/g, (c) => '\\' + c.charCodeAt(0).toString(8).padStart(3, '0')) + ')';
const num = (n) => (Math.round(n * 100) / 100).toString();
const rgb = (hex) => [1, 3, 5].map((i) => num(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');

const C = { ink: '#1b1c1a', soft: '#4a4f48', mute: '#72786f', acc: '#146c2e', accSoft: '#e3f2e4', line: '#d5dbd2', code: '#f1f4ef', band: '#0d3b1e' };
const S = { body: 10.5, lead: 14.6, h1: 19, h2: 13.5, h3: 11.5, code: 8.2, codeLead: 10.6, small: 8 };

// ------------------------------------------------------------------ reading the website's HTML
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };
const unent = (s) => s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, e) => (e[0] === '#' && e !== '#39' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e] ?? m));
/**
 * The blocks of a rendered article: headings, paragraphs, list items, code, tables and pictures.
 * link(href) turns a website link into { dest } for a place in the PDF or { uri } for the web.
 */
export function blocksFromHtml(html, link) {
  const blocks = [];
  const re = /<(\/?)([a-z0-9]+)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)/gi;
  let runs = null;
  let kind = null;
  let style = { b: 0, code: 0, link: [] };
  let list = [];
  let table = null;
  let row = null;
  let cell = null;
  let pre = null;
  let id = null;
  const flush = () => {
    if (runs && runs.some((r) => r.text.trim())) blocks.push({ t: kind, runs: trim(runs), id, ...(kind === 'li' ? { mark: list[list.length - 1], depth: list.length - 1 } : {}) });
    runs = null; kind = null; id = null;
  };
  const trim = (rs) => { const out = rs.map((r) => ({ ...r, text: r.text.replace(/\s+/g, ' ') })); if (out.length) { out[0].text = out[0].text.replace(/^ /, ''); out[out.length - 1].text = out[out.length - 1].text.replace(/ $/, ''); } return out.filter((r) => r.text); };
  const attr = (a, n) => { const m = new RegExp(`\\b${n}="([^"]*)"`).exec(a); return m ? unent(m[1]) : ''; };
  let m;
  while ((m = re.exec(html))) {
    if (m[4] !== undefined) {
      const text = unent(m[4]);
      if (pre !== null) { pre += text; continue; }
      if (cell) { cell.push(text); continue; }
      if (!runs) { if (!text.trim()) continue; runs = []; kind = list.length ? 'li' : 'p'; }
      runs.push({ text, font: style.code ? 'C' : style.b ? 'B' : 'H', link: style.link[style.link.length - 1] || null });
      continue;
    }
    const shut = m[1] === '/';
    const tag = m[2].toLowerCase();
    const a = m[3];
    if (pre !== null && tag !== 'pre') continue;
    if (/^h[1-4]$/.test(tag)) { if (!shut) { flush(); runs = []; kind = tag === 'h1' ? 'h1' : tag === 'h2' ? 'h2' : 'h3'; id = attr(a, 'id') || null; } else flush(); continue; }
    if (tag === 'p' || tag === 'blockquote') { flush(); continue; }
    if (tag === 'ul' || tag === 'ol') { flush(); if (!shut) list.push(tag === 'ol' ? 1 : 0); else list.pop(); continue; }
    if (tag === 'li') {
      flush();
      if (!shut) { runs = []; kind = 'li'; if (list.length && list[list.length - 1] > 0) { blocks.push({ t: 'n', n: list[list.length - 1] }); list[list.length - 1]++; } }
      continue;
    }
    if (tag === 'pre') { flush(); if (!shut) pre = ''; else { blocks.push({ t: 'code', text: pre.replace(/\n$/, '') }); pre = null; } continue; }
    if (tag === 'table') { flush(); if (!shut) table = []; else { if (table.length) blocks.push({ t: 'table', rows: table }); table = null; } continue; }
    if (tag === 'tr' && table) { if (!shut) { row = { cells: [], head: false }; table.push(row); } continue; }
    if ((tag === 'td' || tag === 'th') && row) { if (!shut) { cell = []; if (tag === 'th') row.head = true; } else { row.cells.push(cell.join('').replace(/\s+/g, ' ').trim()); cell = null; } continue; }
    if (tag === 'strong' || tag === 'b') { style.b += shut ? -1 : 1; continue; }
    if (tag === 'code') { style.code += shut ? -1 : 1; continue; }
    if (tag === 'a') { if (!shut) style.link.push(link(attr(a, 'href'))); else style.link.pop(); continue; }
    if (tag === 'img' && !cell) { flush(); blocks.push({ t: 'pic', alt: attr(a, 'alt') || 'A picture', link: style.link[style.link.length - 1] || link(attr(a, 'src')) }); continue; }
    if (tag === 'br' && runs) runs.push({ text: ' ', font: 'H', link: null });
  }
  flush();
  // a numbered item's number rides on the item that follows it
  const out = [];
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].t === 'n') { if (blocks[i + 1]?.t === 'li') blocks[i + 1].mark = `${blocks[i].n}.`; continue; }
    if (blocks[i].t === 'li' && typeof blocks[i].mark !== 'string') blocks[i].mark = '•';
    out.push(blocks[i]);
  }
  return out;
}

// ------------------------------------------------------------------ laying out pages
const W = PAGE.w - M.l - M.r;
class Pages {
  constructor(label) { this.pages = []; this.dests = {}; this.label = label; this.section = ''; this.newPage(); }
  newPage() {
    this.page = { ops: [], links: [], section: this.section };
    this.pages.push(this.page);
    this.y = PAGE.h - M.t;
  }
  need(h) { if (this.y - h < M.b) this.newPage(); }
  dest(name) { this.dests[name] = { page: this.pages.length - 1, y: Math.min(PAGE.h, this.y + 18) }; }
  fill(hex, x, y, w, h, r = 0) {
    if (!r) { this.page.ops.push(`${rgb(hex)} rg ${num(x)} ${num(y)} ${num(w)} ${num(h)} re f`); return; }
    const k = 0.5523 * r;
    this.page.ops.push(`${rgb(hex)} rg ${num(x + r)} ${num(y)} m ${num(x + w - r)} ${num(y)} l ${num(x + w - r + k)} ${num(y)} ${num(x + w)} ${num(y + r - k)} ${num(x + w)} ${num(y + r)} c ${num(x + w)} ${num(y + h - r)} l ${num(x + w)} ${num(y + h - r + k)} ${num(x + w - r + k)} ${num(y + h)} ${num(x + w - r)} ${num(y + h)} c ${num(x + r)} ${num(y + h)} l ${num(x + r - k)} ${num(y + h)} ${num(x)} ${num(y + h - r + k)} ${num(x)} ${num(y + h - r)} c ${num(x)} ${num(y + r)} l ${num(x)} ${num(y + r - k)} ${num(x + r - k)} ${num(y)} ${num(x + r)} ${num(y)} c f`);
  }
  rule(hex, x, y, w, t = 0.6) { this.page.ops.push(`${rgb(hex)} RG ${num(t)} w ${num(x)} ${num(y)} m ${num(x + w)} ${num(y)} l S`); }
  text(t, x, y, font, size, hex) { if (t) this.page.ops.push(`BT ${rgb(hex)} rg /${FONT_ID[font]} ${num(size)} Tf ${num(x)} ${num(y)} Td ${lit(t)} Tj ET`); }
  link(x, y, w, h, to) { if (to) this.page.links.push({ rect: [x, y, x + w, y + h], ...to }); }
  /** Lay runs of text into lines no wider than width, and draw them. Returns the height used. */
  runs(runs, { x = M.l, w = W, size = S.body, lead = S.lead, hex = C.ink, first = 0, keep = 0 } = {}) {
    const toks = [];
    for (const r of runs) {
      const t = encode(r.text);
      for (const piece of t.match(/\S+\s*|\s+/g) || []) toks.push({ t: piece, font: r.font || 'H', link: r.link || null, size: r.font === 'C' ? size * 0.88 : size });
    }
    const lines = [];
    let line = [];
    let lw = 0;
    const limit = () => w - (lines.length ? 0 : first);
    for (const tok of toks) {
      let tw = width(tok.t.replace(/\s+$/, ''), tok.font, tok.size);
      if (lw + tw > limit() && line.length) { lines.push(line); line = []; lw = 0; }
      if (!line.length && !tok.t.trim()) continue;
      // a word longer than the whole line is broken where it must be
      while (width(tok.t.replace(/\s+$/, ''), tok.font, tok.size) > limit() && !line.length) {
        let n = tok.t.length;
        while (n > 1 && width(tok.t.slice(0, n), tok.font, tok.size) > limit()) n--;
        lines.push([{ ...tok, t: tok.t.slice(0, n) }]);
        tok.t = tok.t.slice(n);
      }
      tw = width(tok.t, tok.font, tok.size);
      if (!tok.t) continue;
      line.push(tok); lw += tw;
    }
    if (line.length) lines.push(line);
    let used = 0;
    lines.forEach((ln, i) => {
      this.need(lead + (i === 0 ? keep : 0));
      this.y -= lead;
      used += lead;
      let cx = x + (i === 0 ? first : 0);
      // runs of the same look are drawn together
      const segs = [];
      for (const tok of ln) {
        const last = segs[segs.length - 1];
        if (last && last.font === tok.font && last.link === tok.link) last.t += tok.t; else segs.push({ ...tok });
      }
      for (const s of segs) {
        const t = s === segs[segs.length - 1] ? s.t.replace(/\s+$/, '') : s.t;
        const sw = width(t, s.font, s.size);
        if (s.font === 'C') this.fill(C.code, cx - 1.5, this.y - 2.5, sw + 3, s.size + 3.5, 2);
        this.text(t, cx, this.y, s.font, s.size, s.link ? C.acc : hex);
        if (s.link) { this.rule(C.acc, cx, this.y - 1.6, width(t.replace(/\s+$/, ''), s.font, s.size), 0.5); this.link(cx, this.y - 3, sw, size + 4, s.link); }
        cx += sw;
      }
    });
    return used;
  }
}

/** Lay one article's blocks. */
function article(P, blocks, { slug, kind }) {
  let prev = '';
  for (const b of blocks) {
    if (prev === 'li' && b.t !== 'li') P.y -= 6;
    prev = b.t;
    if (b.t === 'h1') {
      P.need(80);
      if (b.id || slug) P.dest(`${kind}.${slug}`);
      P.runs(b.runs, { size: S.h1, lead: S.h1 * 1.22, hex: C.ink, keep: 40 });
      P.y -= 6;
      P.rule(C.acc, M.l, P.y, 46, 2.2);
      P.y -= 8;
    } else if (b.t === 'h2' || b.t === 'h3') {
      const big = b.t === 'h2';
      P.need((big ? 34 : 26) + S.lead * 2);
      P.y -= big ? 10 : 6;
      if (b.id) P.dest(`sec.${slug}.${b.id}`);
      P.runs(b.runs.map((r) => ({ ...r, font: r.font === 'C' ? 'C' : 'B' })), { size: big ? S.h2 : S.h3, lead: (big ? S.h2 : S.h3) * 1.3, hex: big ? C.acc : C.ink });
      P.y -= 3;
    } else if (b.t === 'p') {
      P.runs(b.runs, {});
      P.y -= 5;
    } else if (b.t === 'li') {
      const ind = 14 + (b.depth || 0) * 12;
      P.need(S.lead);
      const top = P.y;
      const pg = P.page;
      const mark = encode(b.mark || '\u2022');
      P.runs(b.runs, { x: M.l + ind, w: W - ind });
      // the mark sits on the item's first line, on the page where that line landed
      const keep = P.page;
      P.page = pg;
      P.text(mark, M.l + ind - width(mark, 'H', S.body) - 5, top - S.lead, 'H', S.body, C.acc);
      P.page = keep;
      P.y -= 2;
    } else if (b.t === 'code') {
      const per = Math.floor((W - 16) / (0.6 * S.code));
      const raw = b.text.split('\n').flatMap((l) => { const e = encode(l.replace(/\t/g, '  ')); if (!e) return ['']; const out = []; for (let i = 0; i < e.length; i += per) out.push(e.slice(i, i + per)); return out; });
      let i = 0;
      P.y -= 2;
      while (i < raw.length) {
        P.need(S.codeLead + 12);
        const fit = Math.max(1, Math.min(raw.length - i, Math.floor((P.y - M.b - 12) / S.codeLead)));
        const h = fit * S.codeLead + 12;
        P.fill(C.code, M.l, P.y - h, W, h, 6);
        for (let k = 0; k < fit; k++) P.text(raw[i + k], M.l + 8, P.y - 6 - S.codeLead * (k + 1) + 2.5, 'C', S.code, C.ink);
        P.y -= h + 6;
        i += fit;
      }
    } else if (b.t === 'table') {
      const cols = Math.max(...b.rows.map((r) => r.cells.length));
      const cw = W / cols;
      for (const row of b.rows) {
        const size = 8.6;
        const wrapped = row.cells.map((c) => wrapText(encode(c), row.head ? 'B' : 'H', size, cw - 8));
        const h = Math.max(1, ...wrapped.map((w) => w.length)) * 11 + 8;
        P.need(h);
        if (row.head) P.fill(C.accSoft, M.l, P.y - h, W, h);
        wrapped.forEach((ls, ci) => ls.forEach((l, li) => P.text(l, M.l + ci * cw + 4, P.y - 12 - li * 11, row.head ? 'B' : 'H', size, C.ink)));
        P.y -= h;
        P.rule(C.line, M.l, P.y, W);
      }
      P.y -= 8;
    } else if (b.t === 'pic') {
      P.runs([{ text: `Picture: ${b.alt}`, font: 'I', link: b.link }], { size: 9, lead: 13, hex: C.mute });
      P.y -= 4;
    }
  }
}
function wrapText(t, font, size, w) {
  const out = [];
  let line = '';
  for (const word of t.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (width(next, font, size) > w && line) { out.push(line); line = word; } else line = next;
  }
  if (line) out.push(line);
  return out.length ? out : [''];
}

// ------------------------------------------------------------------ the whole book
const nameOk = (n) => String(n).replace(/[^A-Za-z0-9._-]/g, '-');
/**
 * parts: [{ title, items: [{ kind: 'art' or 'feat', slug, title, note, blocks, kids: [{ id, title }] }] }]
 * Returns { bytes, pages, dests } where bytes is the finished PDF.
 */
export function makePdf({ title, sub, version, built, url, parts }) {
  // the contents, laid out once to count its pages and again with the real page numbers
  const items = parts.flatMap((p) => p.items);
  const contents = (pageOf) => {
    const P = new Pages('contents');
    P.section = 'Contents';
    P.page.section = '';
    P.fill(C.band, 0, PAGE.h - 168, PAGE.w, 168);
    P.fill(C.acc, M.l, PAGE.h - 62, 22, 22, 6);
    P.text(encode(title), M.l + 30, PAGE.h - 56, 'B', 13, '#ffffff');
    P.y = PAGE.h - 92;
    P.runs([{ text: sub, font: 'B' }], { size: 17, lead: 21, hex: '#ffffff' });
    P.runs([{ text: `Version ${version}, made ${built}` }], { size: 9, lead: 14, hex: '#cfe8d2' });
    P.y = PAGE.h - 168 - 26;
    P.dest('contents');
    P.text('CONTENTS', M.l, P.y, 'B', 9, C.mute);
    P.y -= 8;
    for (const part of parts) {
      P.need(52);
      P.y -= 24;
      P.text(encode(part.title), M.l, P.y, 'B', 10.5, C.acc);
      P.y -= 4;
      for (const it of part.items) {
        P.need(22);
        const n = String(pageOf(`${it.kind}.${it.slug}`));
        const t = encode(it.title);
        const room = W - 30;
        let shown = t;
        while (width(shown, 'H', 9.5) > room && shown.length > 4) shown = shown.slice(0, -2);
        if (shown !== t) shown = shown.replace(/\s*\S?$/, '') + '\u0085';
        P.y -= 17;
        P.text(shown, M.l + 8, P.y, 'H', 9.5, C.ink);
        P.text(n, PAGE.w - M.r - width(n, 'H', 9.5), P.y, 'H', 9.5, C.mute);
        P.rule(C.line, M.l, P.y - 5.5, W, 0.4);
        P.link(M.l, P.y - 5.5, W, 17, { dest: `${it.kind}.${it.slug}` });
      }
    }
    return P;
  };
  const count = contents(() => 999).pages.length;
  const body = new Pages('body');
  body.pages = [];
  for (const part of parts) {
    for (const it of part.items) {
      body.section = it.title;
      body.newPage();
      if (it.note) { body.text(encode(it.note.toUpperCase()), M.l, body.y - 4, 'B', 8, C.mute); body.y -= 14; }
      article(body, [{ t: 'h1', runs: [{ text: it.title, font: 'B' }] }, ...it.blocks.filter((b, i) => !(i === 0 && b.t === 'h1'))], it);
      if (it.next) {
        body.need(44);
        body.y -= 10;
        body.fill(C.accSoft, M.l, body.y - 26, W, 26, 13);
        body.y -= 8;
        body.runs([{ text: `Next: ${it.next.title}`, font: 'B', link: { dest: it.next.dest } }], { x: M.l + 12, w: W - 24, size: 9.5, lead: 11 });
        body.y -= 10;
      }
    }
  }
  const pageOf = (d) => (body.dests[d] ? body.dests[d].page + count + 1 : 0);
  const front = contents(pageOf);
  if (front.pages.length !== count) throw new Error('The contents changed length between its two layouts');
  const all = [...front.pages, ...body.pages];
  const dests = {};
  for (const [k, v] of Object.entries(front.dests)) dests[k] = { page: v.page, y: v.y };
  for (const [k, v] of Object.entries(body.dests)) dests[k] = { page: v.page + count, y: v.y };
  // every page but the cover gets its running head; every page gets its number
  all.forEach((pg, i) => {
    const P = { page: pg };
    const n = String(i + 1);
    Pages.prototype.text.call(P, n, (PAGE.w - width(n, 'H', S.small)) / 2, 20, 'H', S.small, C.mute);
    if (i > 0) {
      let sec = encode(pg.section || 'Contents');
      while (width(sec, 'H', S.small) > W - 90 && sec.length > 4) sec = sec.slice(0, -2);
      Pages.prototype.text.call(P, sec, M.l, PAGE.h - 22, 'H', S.small, C.mute);
      const brand = encode(title);
      Pages.prototype.text.call(P, brand, PAGE.w - M.r - width(brand, 'B', S.small), PAGE.h - 22, 'B', S.small, C.acc);
      Pages.prototype.rule.call(P, C.line, M.l, PAGE.h - 28, W, 0.5);
      // the head's brand goes back to the contents
      pg.links.push({ rect: [PAGE.w - M.r - 80, PAGE.h - 30, PAGE.w - M.r, PAGE.h - 14], dest: 'contents' });
    }
  });
  if (url) front.pages[0].links.push({ rect: [M.l, PAGE.h - 166, PAGE.w - M.r, PAGE.h - 138], uri: url });
  if (url) { const P = { page: front.pages[0] }; Pages.prototype.text.call(P, encode(url.replace(/^https:\/\//, '')), M.l, PAGE.h - 152, 'H', 8.5, '#9fd8a8'); }
  return { bytes: serialise({ title, all, dests, parts, version }), pages: all.length, dests, contentsPages: count };
}

function serialise({ title, all, dests, parts, version }) {
  const objs = [];
  const add = (body) => { objs.push(body); return objs.length; };
  const ref = (n) => `${n} 0 R`;
  const catalog = add(null);
  const pagesId = add(null);
  const fonts = Object.fromEntries(Object.entries(FONT_ID).map(([k, id]) => [id, add(`<< /Type /Font /Subtype /Type1 /BaseFont /${FONTS[k]}${k === 'C' ? '' : ' /Encoding /WinAnsiEncoding'} >>`)]));
  const pageIds = all.map(() => add(null));
  all.forEach((pg, i) => {
    const data = deflateSync(Buffer.from(pg.ops.join('\n'), 'latin1'));
    const content = add({ dict: `<< /Length ${data.length} /Filter /FlateDecode >>`, data });
    const annots = pg.links.map((l) => `<< /Type /Annot /Subtype /Link /Rect [${l.rect.map(num).join(' ')}] /Border [0 0 0] ${l.dest ? `/Dest /${nameOk(l.dest)}` : `/A << /S /URI /URI ${lit(encode(l.uri))} >>`} >>`);
    objs[pageIds[i] - 1] = `<< /Type /Page /Parent ${ref(pagesId)} /MediaBox [0 0 ${PAGE.w} ${PAGE.h}] /Resources << /Font << ${Object.entries(fonts).map(([k, v]) => `/${k} ${ref(v)}`).join(' ')} >> >> /Contents ${ref(content)}${annots.length ? ` /Annots [${annots.join(' ')}]` : ''} >>`;
  });
  objs[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map(ref).join(' ')}] /Count ${pageIds.length} >>`;
  const destsId = add(`<< ${Object.entries(dests).sort().map(([k, v]) => `/${nameOk(k)} [${ref(pageIds[v.page])} /XYZ 0 ${num(v.y)} null]`).join(' ')} >>`);
  // bookmarks: one per part, with its articles under it
  const outRoot = add(null);
  const partIds = parts.map(() => add(null));
  const items = parts.map((p) => p.items.map(() => add(null)));
  parts.forEach((p, i) => {
    const kids = items[i];
    const firstDest = `${p.items[0].kind}.${p.items[0].slug}`;
    objs[partIds[i] - 1] = `<< /Title ${lit(encode(p.title))} /Parent ${ref(outRoot)}${i ? ` /Prev ${ref(partIds[i - 1])}` : ''}${i < parts.length - 1 ? ` /Next ${ref(partIds[i + 1])}` : ''} /First ${ref(kids[0])} /Last ${ref(kids[kids.length - 1])} /Count -${kids.length} /Dest /${nameOk(firstDest)} >>`;
    p.items.forEach((it, k) => {
      objs[kids[k] - 1] = `<< /Title ${lit(encode(it.title))} /Parent ${ref(partIds[i])}${k ? ` /Prev ${ref(kids[k - 1])}` : ''}${k < kids.length - 1 ? ` /Next ${ref(kids[k + 1])}` : ''} /Dest /${nameOk(`${it.kind}.${it.slug}`)} >>`;
    });
  });
  objs[outRoot - 1] = `<< /Type /Outlines /First ${ref(partIds[0])} /Last ${ref(partIds[partIds.length - 1])} /Count ${parts.length} >>`;
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${ref(pagesId)} /Dests ${ref(destsId)} /Outlines ${ref(outRoot)} /PageMode /UseOutlines /Lang (en) /ViewerPreferences << /DisplayDocTitle true >> >>`;
  const info = add(`<< /Title ${lit(encode(title + ' docs for phones'))} /Subject ${lit(encode(`Version ${version}`))} /Producer (site/pdf.mjs) >>`);
  const chunks = [Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  let at = chunks[0].length;
  const offs = [];
  objs.forEach((o, i) => {
    offs.push(at);
    const head = Buffer.from(`${i + 1} 0 obj\n${typeof o === 'string' ? o : o.dict}\n`, 'latin1');
    const parts2 = typeof o === 'string' ? [head, Buffer.from('endobj\n')] : [head, Buffer.from('stream\n'), o.data, Buffer.from('\nendstream\nendobj\n')];
    for (const b of parts2) { chunks.push(b); at += b.length; }
  });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root ${ref(catalog)} /Info ${ref(info)} >>\nstartxref\n${at}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, 'latin1'));
  return Buffer.concat(chunks);
}

// ------------------------------------------------------------------ reading a finished file back
/** What a PDF made here holds: pages, their size, places, links and whether each link lands. */
export function checkPdf(bytes) {
  const all = Buffer.from(bytes).toString('latin1');
  const text = all.replace(/stream\n[\s\S]*?\nendstream/g, 'stream endstream');
  const objs = new Map();
  for (const m of text.matchAll(/(\d+) 0 obj\n([\s\S]*?)\nendobj/g)) objs.set(Number(m[1]), m[2]);
  const pages = [...objs.entries()].filter(([, o]) => o.startsWith('<< /Type /Page /'));
  const pageNo = new Map(pages.map(([n], i) => [n, i]));
  const sizes = new Set(pages.map(([, o]) => (/\/MediaBox \[([^\]]+)\]/.exec(o) || [])[1]));
  const destsObj = [...objs.values()].find((o) => /^<< \/[A-Za-z0-9._-]+ \[\d+ 0 R \/XYZ/.test(o)) || '';
  const dests = new Map([...destsObj.matchAll(/\/([A-Za-z0-9._-]+) \[(\d+) 0 R \/XYZ/g)].map((m) => [m[1], pageNo.get(Number(m[2]))]));
  const links = [];
  pages.forEach(([, o], i) => { for (const m of o.matchAll(/\/Subtype \/Link [^]*?(?:\/Dest \/([A-Za-z0-9._-]+)|\/URI \(((?:[^()\\]|\\.)*)\))/g)) links.push({ page: i, dest: m[1] || null, uri: m[2] || null }); });
  const internal = links.filter((l) => l.dest);
  const landed = internal.filter((l) => dests.has(l.dest));
  const startOf = Math.min(...[...dests.entries()].filter(([k]) => /^(art|feat)\./.test(k)).map(([, p]) => p));
  return {
    pages: pages.length,
    size: sizes.size === 1 ? [...sizes][0] : [...sizes].join(', '),
    dests: dests.size,
    articles: [...dests.keys()].filter((k) => k.startsWith('art.')).length,
    features: [...dests.keys()].filter((k) => k.startsWith('feat.')).length,
    links: links.length,
    internal: internal.length,
    landed: landed.length,
    web: links.filter((l) => l.uri).length,
    contentsLinks: internal.filter((l) => l.page < startOf && /^(art|feat)\./.test(l.dest)).length,
    outline: (text.match(/\/Title \(/g) || []).length - 1,
    ok: /^%PDF-1\.7/.test(all) && /%%EOF\n$/.test(all) && [...all.matchAll(/stream\n([\s\S]*?)\nendstream/g)].every((m) => { try { inflateSync(Buffer.from(m[1], 'latin1')); return true; } catch { return false; } }),
  };
}
