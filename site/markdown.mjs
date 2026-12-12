// A small Markdown renderer for the repository's own documents. It covers what those
// documents use: headings, paragraphs, lists, fenced code, tables, images, links,
// bold and inline code. Raw HTML in the source is shown as text, never run.
// SPDX-License-Identifier: AGPL-3.0-only

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const slug = (s) => String(s).toLowerCase().replace(/`/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'section';

/** Text with the Markdown marks removed, for summaries and the search index. */
export function plain(s) {
  const held = [];
  const hold = (t) => { held.push(t); return `\u0000${held.length - 1}\u0000`; };
  return String(s)
    .replace(/\\([\\`*_[\]<>|#+\-.!()])|`([^`]*)`/g, (_, c, code) => hold(c !== undefined ? c : code))
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\u0000(\d+)\u0000/g, (_, n) => held[Number(n)]);
}

/**
 * @param link (href) => {href, external} for links, and (src, true) => {href} for images
 */
export function inline(text, link) {
  const held = [];
  const hold = (html) => { held.push(html); return `\u0000${held.length - 1}\u0000`; };
  let s = String(text);
  // one pass, left to right: a backslash escape and a code span are read in the order they come,
  // so an escaped backtick starts no code, and a backslash inside code stays as written
  s = s.replace(/\\([\\`*_[\]<>|#+\-.!()])|`([^`]+)`/g, (_, c, code) => hold(c !== undefined ? esc(c) : `<code>${esc(code)}</code>`));
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => { const l = link(src, true); const img = `<img src="${esc(l.href)}" alt="${esc(alt)}" loading="lazy" decoding="async">`; return hold(l.full ? `<a class="pic-full" href="${esc(l.full)}">${img}</a>` : img); });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => {
    const to = link(href, false);
    return hold(`<a href="${esc(to.href)}"${to.external ? ' rel="noopener"' : ''}>`) + label + hold('</a>');
  });
  s = esc(s).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, n) => held[Number(n)]);
}

const cells = (row) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));

/**
 * @returns {{html:string, title:string, headings:{id:string,text:string}[], summary:string}}
 */
export function render(source, link = (href) => ({ href, external: /^https?:/.test(href) })) {
  const lines = String(source).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  const headings = [];
  const used = new Set();
  let title = '';
  let summary = '';
  let i = 0;
  const para = [];
  const flush = () => {
    if (!para.length) return;
    const text = para.join(' ');
    if (!summary) summary = plain(text);
    out.push(`<p>${inline(text, link)}</p>`);
    para.length = 0;
  };
  while (i < lines.length) {
    const raw = lines[i];
    const line = raw.trim();
    if (line.startsWith('```')) {
      flush();
      const body = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) body.push(lines[i++]);
      i++;
      out.push(`<pre><code>${esc(body.join('\n'))}</code></pre>`);
      continue;
    }
    if (!line) { flush(); i++; continue; }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      flush();
      const text = h[2].replace(/\s+#+$/, '');
      if (h[1].length === 1 && !title) { title = plain(text); i++; continue; }
      const level = Math.min(4, h[1].length);
      let id = slug(plain(text));
      for (let n = 2; used.has(id); n++) id = `${slug(plain(text))}-${n}`;
      used.add(id);
      if (level === 2) headings.push({ id, text: plain(text) });
      out.push(`<h${level} id="${id}">${inline(text, link)}</h${level}>`);
      i++;
      continue;
    }
    if (line.startsWith('|') && i + 1 < lines.length && /^\|?\s*:?-{3,}/.test(lines[i + 1].trim())) {
      flush();
      const head = cells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(cells(lines[i++]));
      out.push('<div class="tablewrap" tabindex="0" role="region" aria-label="Table"><table><thead><tr>' +
        head.map((c) => `<th scope="col">${inline(c, link)}</th>`).join('') + '</tr></thead><tbody>' +
        rows.map((r) => '<tr>' + head.map((_, k) => `<td>${inline(r[k] ?? '', link)}</td>`).join('') + '</tr>').join('') +
        '</tbody></table></div>');
      continue;
    }
    const li = /^([-*]|\d+\.)\s+(.*)$/.exec(line);
    if (li) {
      flush();
      const ordered = /\d/.test(li[1]);
      const items = [];
      while (i < lines.length) {
        const m = /^([-*]|\d+\.)\s+(.*)$/.exec(lines[i].trim());
        if (m && /\d/.test(m[1]) === ordered) { items.push(m[2]); i++; continue; }
        // a wrapped line that belongs to the item above
        if (items.length && lines[i].trim() && /^\s+/.test(lines[i]) && !lines[i].trim().startsWith('```')) { items[items.length - 1] += ' ' + lines[i].trim(); i++; continue; }
        break;
      }
      out.push(`<${ordered ? 'ol' : 'ul'}>` + items.map((t) => `<li>${inline(t, link)}</li>`).join('') + `</${ordered ? 'ol' : 'ul'}>`);
      continue;
    }
    para.push(line);
    i++;
  }
  flush();
  return { html: out.join('\n'), title, headings, summary };
}
