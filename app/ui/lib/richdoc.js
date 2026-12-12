// Rich text for project notes, kept as a small document model rather than HTML: headings,
// paragraphs, quotes, lists and tables made of text runs that may be bold, italic, underlined or
// a link. Anything else (scripts, styles, pictures, frames, unknown tags) is never kept, so a note
// pasted from a web page brings its words and nothing that can run. The same rules run in the
// window (reading the editor and pasted pages) and in the main process (checking before saving).
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.BsgRichDoc = make();
}(typeof self !== 'undefined' ? self : this, () => {
  'use strict';
  const BLOCKS = ['p', 'h1', 'h2', 'quote', 'ul', 'ol', 'table'];
  const LIMITS = { blocks: 2000, runs: 400, text: 20000, rows: 200, cols: 20, cell: 2000, items: 500 };
  const MAX_JSON = 2 * 1024 * 1024;

  // Only web and mail links stay links. Anything else (scripts, files, app links) becomes plain text.
  const safeHref = (h) => {
    const s = String(h || '').trim();
    return /^https:\/\/[^\s<>"]+$/i.test(s) || /^mailto:[^\s<>"@]+@[^\s<>"]+$/i.test(s) ? s.slice(0, 2000) : '';
  };
  const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, max);

  function run(r) {
    if (!r || typeof r !== 'object') return null;
    const text = clean(r.text, LIMITS.text);
    if (!text) return null;
    const out = { text };
    if (r.b) out.b = true;
    if (r.i) out.i = true;
    if (r.u) out.u = true;
    const href = safeHref(r.href);
    if (href) out.href = href;
    return out;
  }
  // Neighbouring runs with the same marks become one, so the model stays small.
  function runs(list) {
    const out = [];
    for (const r of (Array.isArray(list) ? list : []).slice(0, LIMITS.runs)) {
      const n = run(r);
      if (!n) continue;
      const last = out[out.length - 1];
      if (last && !!last.b === !!n.b && !!last.i === !!n.i && !!last.u === !!n.u && (last.href || '') === (n.href || '')) last.text += n.text;
      else out.push(n);
    }
    return out;
  }
  /** Checks a document from anywhere (the window, a file) and returns a clean copy. */
  function normalize(doc) {
    const blocks = [];
    for (const b of (doc && Array.isArray(doc.blocks) ? doc.blocks : []).slice(0, LIMITS.blocks)) {
      if (!b || !BLOCKS.includes(b.t)) continue;
      if (b.t === 'ul' || b.t === 'ol') {
        const items = (Array.isArray(b.items) ? b.items : []).slice(0, LIMITS.items).map(runs).filter((x) => x.length);
        if (items.length) blocks.push({ t: b.t, items });
      } else if (b.t === 'table') {
        const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, LIMITS.rows).map((r) => (Array.isArray(r) ? r : []).slice(0, LIMITS.cols).map((c) => clean(c, LIMITS.cell)));
        const width = Math.max(0, ...rows.map((r) => r.length));
        if (rows.length && width) blocks.push({ t: 'table', head: b.head !== false, rows: rows.map((r) => [...r, ...Array(width - r.length).fill('')]) });
      } else {
        blocks.push({ t: b.t, runs: runs(b.runs) });
      }
    }
    return { blocks };
  }
  const runText = (rs) => rs.map((r) => r.text).join('');
  /** The whole note as plain text, one line per paragraph, list item or table row. */
  function plain(doc) {
    const L = [];
    for (const b of normalize(doc).blocks) {
      if (b.items) b.items.forEach((it, i) => L.push(`${b.t === 'ol' ? `${i + 1}.` : '-'} ${runText(it)}`));
      else if (b.rows) b.rows.forEach((r) => L.push(r.join('\t')));
      else L.push(runText(b.runs));
    }
    return L.join('\n');
  }
  const words = (doc) => (plain(doc).match(/[\p{L}\p{N}][\p{L}\p{N}'.,:/-]*/gu) || []).length;
  /** The first heading or line, for the list of notes. */
  function title(doc) {
    const b = normalize(doc).blocks.find((x) => x.runs && runText(x.runs).trim());
    return b ? runText(b.runs).trim().slice(0, 80) : '';
  }

  // ---------- Between the model and a page (window only) ----------
  const TAG = { p: 'p', h1: 'h1', h2: 'h2', quote: 'blockquote' };
  /** Page nodes for a document, made with createElement and text nodes only. */
  function toNodes(doc, d) {
    const make = (tag, kids) => { const n = d.createElement(tag); for (const k of kids) n.append(k); return n; };
    const inline = (rs) => rs.map((r) => {
      let n = d.createTextNode(r.text);
      if (r.u) n = make('u', [n]);
      if (r.i) n = make('em', [n]);
      if (r.b) n = make('strong', [n]);
      if (r.href) { const a = make('a', [n]); a.setAttribute('href', r.href); a.setAttribute('rel', 'noopener noreferrer'); n = a; }
      return n;
    });
    return normalize(doc).blocks.map((b) => {
      if (b.items) return make(b.t, b.items.map((it) => make('li', inline(it))));
      if (b.rows) {
        const t = d.createElement('table');
        b.rows.forEach((r, i) => {
          const tr = d.createElement('tr');
          for (const c of r) tr.append(make(b.head && i === 0 ? 'th' : 'td', [d.createTextNode(c)]));
          (b.head && i === 0 ? (t.tHead || t.createTHead()) : (t.tBodies[0] || t.createTBody())).append(tr);
        });
        return t;
      }
      const n = make(TAG[b.t], inline(b.runs));
      if (!b.runs.length) n.append(d.createElement('br'));
      return n;
    });
  }
  const SKIP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'HEAD', 'TITLE', 'META', 'LINK', 'BUTTON', 'SELECT', 'INPUT', 'TEXTAREA', 'CANVAS', 'VIDEO', 'AUDIO', 'IMG', 'PICTURE']);
  const BLOCKISH = /^(P|DIV|SECTION|ARTICLE|MAIN|HEADER|FOOTER|ASIDE|NAV|H[1-6]|BLOCKQUOTE|UL|OL|LI|TABLE|PRE|FIGURE|DL|DD|DT|ADDRESS|HR|BR)$/;
  /** A document from page nodes: the editor itself, or a pasted page parsed into an inert document. */
  function fromDom(rootNode) {
    const blocks = [];
    let cur = null; // the paragraph being filled with loose inline text
    let trim = null;
    const flush = () => { if (cur) { const rs = trim(cur.runs); if (rs.length) blocks.push({ t: cur.t, runs: rs }); } cur = null; };
    const marks = (n, m) => {
      const t = n.tagName;
      const st = n.getAttribute && (n.getAttribute('style') || '');
      return {
        b: m.b || t === 'B' || t === 'STRONG' || /font-weight:\s*(bold|[6-9]00)/i.test(st),
        i: m.i || t === 'I' || t === 'EM' || /font-style:\s*italic/i.test(st),
        u: m.u || t === 'U' || /text-decoration[^;]*underline/i.test(st),
        href: t === 'A' ? safeHref(n.getAttribute('href')) || m.href : m.href,
      };
    };
    const collect = (n, m, out) => {
      for (const k of n.childNodes) {
        if (k.nodeType === 3) { const text = k.nodeValue.replace(/\s+/g, ' '); if (text) out.push({ text, ...m }); continue; }
        if (k.nodeType !== 1 || SKIP.has(k.tagName)) continue;
        if (k.tagName === 'BR') { out.push({ text: '\n', ...m }); continue; }
        collect(k, marks(k, m), out);
      }
      return out;
    };
    trim = (rs) => {
      const out = runs(rs.map((r) => ({ ...r, text: r.text === '\n' ? ' ' : r.text })));
      if (out.length) { out[0].text = out[0].text.replace(/^\s+/, ''); out[out.length - 1].text = out[out.length - 1].text.replace(/\s+$/, ''); }
      return runs(out);
    };
    const walk = (n) => {
      for (const k of n.childNodes) {
        if (k.nodeType === 3) {
          if (!k.nodeValue.trim() && !cur) continue;
          cur = cur || { t: 'p', runs: [] };
          cur.runs.push({ text: k.nodeValue.replace(/\s+/g, ' ') });
          continue;
        }
        if (k.nodeType !== 1 || SKIP.has(k.tagName)) continue;
        const t = k.tagName;
        if (!BLOCKISH.test(t)) {
          cur = cur || { t: 'p', runs: [] };
          cur.runs.push(...collect({ childNodes: [k] }, {}, []));
          continue;
        }
        flush();
        if (t === 'BR' || t === 'HR') continue;
        if (/^H[1-6]$/.test(t)) blocks.push({ t: t === 'H1' ? 'h1' : 'h2', runs: trim(collect(k, {}, [])) });
        else if (t === 'BLOCKQUOTE') blocks.push({ t: 'quote', runs: trim(collect(k, {}, [])) });
        else if (t === 'UL' || t === 'OL') {
          const items = [...k.children].filter((c) => c.tagName === 'LI').map((li) => trim(collect(li, {}, [])));
          blocks.push({ t: t === 'OL' ? 'ol' : 'ul', items });
        } else if (t === 'TABLE') {
          const rows = [...k.querySelectorAll('tr')].map((tr) => [...tr.children].filter((c) => /^T[HD]$/.test(c.tagName)).map((c) => (c.textContent || '').replace(/\s+/g, ' ').trim()));
          const first = k.querySelector('tr');
          blocks.push({ t: 'table', head: !!(first && first.querySelector('th')), rows });
        } else if (t === 'PRE') blocks.push({ t: 'p', runs: runs([{ text: k.textContent || '' }]) });
        else if (t === 'P' && !k.querySelector('p,div,ul,ol,table,h1,h2,h3,h4,h5,h6,blockquote')) {
          const rs = trim(collect(k, {}, []));
          blocks.push({ t: 'p', runs: rs });
        } else walk(k);
      }
    };
    walk(rootNode);
    flush();
    // Empty paragraphs between blocks are kept, but not a run of them at the end.
    while (blocks.length && blocks[blocks.length - 1].t === 'p' && !blocks[blocks.length - 1].runs.length) blocks.pop();
    return normalize({ blocks });
  }

  /** Where the caret is, as a path such as "body > p > strong". */
  function pathOf(node, editor) {
    const names = [];
    for (let n = node; n && n !== editor; n = n.parentNode) if (n.nodeType === 1) names.unshift(n.tagName.toLowerCase().replace('blockquote', 'quote'));
    return ['body', ...names].join(' > ');
  }

  return { BLOCKS, LIMITS, MAX_JSON, safeHref, normalize, plain, words, title, toNodes, fromDom, pathOf };
}));
