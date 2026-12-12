// One safe Markdown reader for Help articles and release notes. It turns the text into plain
// blocks (headings, paragraphs, lists, quotes, code, tables) whose words are drawn as text
// nodes, never as HTML. Raw HTML stays visible as text, only https links stay links, links to
// other Help articles stay inside Help, and pictures are named, not loaded. Everything that was
// not drawn as written is listed in `blocked`, so the page can say what it left out.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgMarkdown = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  const EMOJI = {
    tada: '🎉', rocket: '🚀', bug: '🐛', sparkles: '✨', warning: '⚠️', white_check_mark: '✅', x: '❌', memo: '📝',
    lock: '🔒', wrench: '🔧', hammer: '🔨', fire: '🔥', heart: '❤️', star: '⭐', zap: '⚡', art: '🎨', package: '📦',
    construction: '🚧', bell: '🔔', printer: '🖨️', dumpling: '🥟', '+1': '👍', eyes: '👀', recycle: '♻️',
  };

  const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'section';

  // Resolves a link inside an article at `from` (a path such as interface/README.md).
  function resolveDoc(from, href) {
    const [file, hash] = href.split('#');
    const parts = from.split('/').slice(0, -1);
    for (const p of file.split('/')) {
      if (!p || p === '.') continue;
      if (p === '..') { if (!parts.length) return null; parts.pop(); } else parts.push(p);
    }
    return { doc: parts.join('/'), anchor: hash ? slug(hash) : '' };
  }

  // Inline marks: code, bold, italic, links, pictures and emoji shortcodes.
  function inline(text, ctx) {
    const out = [];
    let s = String(text);
    const push = (t) => { if (t.t === 'text' && out.length && out[out.length - 1].t === 'text') out[out.length - 1].v += t.v; else out.push(t); };
    const re = /\\([\\`*_[\]<>|#+\-.!()])|`([^`]+)`|!\[([^\]]*)\]\(((?:[^()\s]|\([^()\s]*\))*)[^)]*\)|\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))*)[^)]*\)|\*\*([^*]+)\*\*|(?<![\w*])\*([^*\s][^*]*)\*(?![\w*])|(?<!\w)_([^_\s][^_]*)_(?!\w)|<\/?([a-zA-Z][\w-]*)[^>]*>|:([a-z0-9_+-]{1,30}):/g;
    let last = 0;
    let m;
    while ((m = re.exec(s))) {
      if (m.index > last) push({ t: 'text', v: s.slice(last, m.index) });
      last = re.lastIndex;
      if (m[1] !== undefined) push({ t: 'text', v: m[1] });
      else if (m[2] !== undefined) push({ t: 'code', v: m[2] });
      else if (m[3] !== undefined) {
        push({ t: 'pic', v: m[3] || 'a picture' });
        ctx.blocked.push({ kind: 'picture', text: `Picture "${m[3] || m[4]}" named, not loaded` });
      } else if (m[5] !== undefined) {
        const href = m[6];
        const kids = inline(m[5], ctx);
        if (/^https:\/\//i.test(href)) out.push({ t: 'link', kind: 'web', href, kids });
        else if (/^#/.test(href)) out.push({ t: 'link', kind: 'anchor', anchor: slug(href.slice(1)), kids });
        else if (ctx.from && /^[\w./-]+\.md(#[\w-]*)?$/i.test(href)) {
          const to = resolveDoc(ctx.from, href);
          if (to) out.push({ t: 'link', kind: 'doc', doc: to.doc, anchor: to.anchor, kids });
          else for (const k of kids) push(k);
        } else {
          for (const k of kids) push(k);
          if (/^[a-z][a-z0-9+.-]*:/i.test(href)) ctx.blocked.push({ kind: 'link', text: `A ${href.split(':')[0].toLowerCase()}: link shown as its words only` });
        }
      } else if (m[7] !== undefined) out.push({ t: 'b', kids: inline(m[7], ctx) });
      else if (m[8] !== undefined || m[9] !== undefined) out.push({ t: 'i', kids: inline(m[8] !== undefined ? m[8] : m[9], ctx) });
      else if (m[10] !== undefined) {
        push({ t: 'text', v: m[0] });
        ctx.blocked.push({ kind: 'html', text: `HTML tag <${m[10].toLowerCase()}> shown as text` });
      } else if (m[11] !== undefined) {
        const e = EMOJI[m[11]];
        if (e && ctx.emoji) push({ t: 'text', v: e });
        else push({ t: 'text', v: m[0] });
      }
    }
    if (last < s.length) push({ t: 'text', v: s.slice(last) });
    return out;
  }

  const cells = (row) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));

  /**
   * @param {string} source Markdown text.
   * @param {{from?: string, emoji?: boolean}} opts `from` is the article's path, for links to other articles.
   */
  function parse(source, opts = {}) {
    const ctx = { from: opts.from || '', emoji: opts.emoji !== false, blocked: [] };
    let text = String(source || '').replace(/\r\n?/g, '\n');
    // Notes left for whoever edits the file are not part of the article.
    text = text.replace(/<!--[\s\S]*?-->/g, '');
    const lines = text.split('\n');
    const blocks = [];
    const headings = [];
    const used = new Set();
    let title = '';
    let para = [];
    const flush = () => { if (para.length) { blocks.push({ t: 'p', kids: inline(para.join(' '), ctx) }); para = []; } };
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const t = line.trim();
      const fence = /^(```|~~~)\s*([\w+-]*)/.exec(t);
      if (fence) {
        flush();
        const body = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
        i++;
        blocks.push({ t: 'code', lang: fence[2] || '', v: body.join('\n') });
        continue;
      }
      if (!t) { flush(); i++; continue; }
      const h = /^(#{1,6})\s+(.+?)\s*#*$/.exec(t);
      if (h) {
        flush();
        const level = h[1].length;
        let id = slug(h[2]);
        while (used.has(id)) id += '-x';
        used.add(id);
        if (level === 1 && !title) title = h[2].replace(/[`*]/g, '');
        // Headings are made one step smaller in what is drawn, and never above level 2 after the title.
        blocks.push({ t: 'h', level: level === 1 && blocks.every((b) => b.t !== 'h') ? 1 : Math.max(2, level), id, kids: inline(h[2], ctx) });
        if (level >= 2 && level <= 3) headings.push({ id, text: h[2].replace(/[`*]/g, ''), level });
        i++;
        continue;
      }
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) { flush(); blocks.push({ t: 'hr' }); i++; continue; }
      if (/^\|/.test(t) && i + 1 < lines.length && /^\|?\s*:?-{2,}/.test(lines[i + 1].trim())) {
        flush();
        const head = cells(t).map((c) => inline(c, ctx));
        i += 2;
        const rows = [];
        while (i < lines.length && /^\|/.test(lines[i].trim())) rows.push(cells(lines[i++]).map((c) => inline(c, ctx)));
        blocks.push({ t: 'table', head, rows });
        continue;
      }
      if (/^>/.test(t)) {
        flush();
        const body = [];
        while (i < lines.length && /^>/.test(lines[i].trim())) body.push(lines[i++].trim().replace(/^>\s?/, ''));
        blocks.push({ t: 'quote', kids: inline(body.join(' '), ctx) });
        continue;
      }
      const li = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
      if (li) {
        flush();
        const ordered = /\d/.test(li[2]);
        const items = [];
        while (i < lines.length) {
          const m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]);
          if (m && /\d/.test(m[2]) === ordered) { items.push({ depth: Math.min(3, Math.floor(m[1].length / 2)), text: m[3] }); i++; continue; }
          // A line that carries on the item before it.
          if (items.length && lines[i].trim() && /^\s{2,}/.test(lines[i]) && !/^\s*([-*+]|\d+[.)])\s/.test(lines[i])) { items[items.length - 1].text += ` ${lines[i].trim()}`; i++; continue; }
          break;
        }
        blocks.push({ t: ordered ? 'ol' : 'ul', items: items.map((it) => ({ depth: it.depth, kids: inline(it.text, ctx) })) });
        continue;
      }
      para.push(t);
      i++;
    }
    flush();
    return { title, blocks, headings, blocked: ctx.blocked };
  }

  // The words of blocks, for the search.
  function textOf(kids) {
    return (kids || []).map((k) => (k.t === 'text' || k.t === 'code' || k.t === 'pic' ? k.v : textOf(k.kids))).join('');
  }

  return { parse, inline, slug, resolveDoc, textOf, EMOJI };
}));
