// Single-file editions of the docs: every article and every feature article in one Markdown file and
// in one HTML file that needs nothing else, made from the same source files as the website each time
// it is built. Links between the files become links inside the one file; anything else points at the
// repository or the website. The phone PDF is the third single-file edition (pdf.mjs).
// SPDX-License-Identifier: AGPL-3.0-only
import { posix } from 'node:path';
import { esc, render } from './markdown.mjs';

export const MD_FILE = 'bambu-studio-glass-docs.md';
export const HTML_FILE = 'bambu-studio-glass-docs.html';

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const FENCE = /^\s{0,3}(```|~~~)/;

// The heading levels of a Markdown file pushed down by one, outside code blocks, so that the edition's
// own title is the only top heading.
export function demote(md) {
  let inFence = false;
  return md.split('\n').map((l) => {
    if (FENCE.test(l)) { inFence = !inFence; return l; }
    if (!inFence && /^#{1,5} /.test(l)) return `#${l}`;
    return l;
  }).join('\n');
}

// The generated note at the top of a feature article, and its last line of links back to the website,
// are about the separate file, so the edition leaves them out.
const trimFeature = (md) => md.replace(/^<!--[^\n]*-->\n+/, '').replace(/\n\[This article on the website\][^\n]*\n*$/, '\n');

/**
 * @param {{path: string, anchor: string, md: string}[]} sources in reading order
 * @param {{gh: string, site: string, title: string, sub: string, made: string, toc: {title: string, items: {anchor: string, title: string}[]}[], picture: (abs: string) => string | null}} o
 */
export function makeEditions(sources, o) {
  const byPath = new Map(sources.map((s) => [s.path, s.anchor]));
  const resolve = (from, href) => {
    const [target, hash = ''] = href.split('#');
    const abs = posix.normalize(posix.join(posix.dirname(from), target)).replace(/\/$/, '');
    const anchor = byPath.get(abs) || byPath.get(`${abs}/README.md`);
    return { abs, hash, anchor };
  };
  const outside = (abs, hash) => `${o.gh}/${/\.[a-z0-9]+$/i.test(abs) ? 'blob' : 'tree'}/main/${abs}${hash ? `#${hash}` : ''}`;

  // ---- Markdown: one file, links between included files become links to their anchors.
  const mdLink = (from) => (whole, bang, text, href) => {
    if (SCHEME.test(href) || href.startsWith('//')) return whole;
    if (href.startsWith('#')) {
      const src = sources.find((s) => s.path === from);
      return `${bang}[${text}](#${src.anchor})`;
    }
    const r = resolve(from, href);
    if (bang) { const p = o.picture(r.abs); return p ? `![${text}](${p})` : `[${text || 'picture'}](${outside(r.abs, '')})`; }
    return `[${text}](${r.anchor ? `#${r.anchor}` : outside(r.abs, r.hash)})`;
  };
  const relink = (from, md) => {
    let inFence = false;
    return md.split('\n').map((l) => {
      if (FENCE.test(l)) { inFence = !inFence; return l; }
      return inFence ? l : l.replace(/(!?)\[([^\]]*)\]\(([^)\s]+)\)/g, mdLink(from));
    }).join('\n');
  };
  const tocMd = o.toc.map((p) => `### ${p.title}\n\n${p.items.map((it) => `- [${it.title}](#${it.anchor})`).join('\n')}`).join('\n\n');
  const md = [`# ${o.title}`, '', `${o.sub} ${o.made}`, '', '## Contents', '', tocMd, '',
    ...sources.flatMap((s) => ['---', '', `<a id="${s.anchor}"></a>`, '', demote(relink(s.path, s.path.startsWith('docs/features/') ? trimFeature(s.md) : s.md)).trim(), ''])].join('\n');

  // ---- HTML: one page with its own styles, no scripts, every heading id kept apart by its article.
  const htmlLink = (from, anchor) => (href, isImage) => {
    if (SCHEME.test(href) || href.startsWith('//')) return { href, external: true };
    if (href.startsWith('#')) return { href: `#${anchor}-${href.slice(1)}` };
    const r = resolve(from, href);
    if (isImage) return { href: o.picture(r.abs) || outside(r.abs, '') };
    if (r.anchor) return { href: `#${r.anchor}${r.hash ? `-${r.hash}` : ''}` };
    return { href: outside(r.abs, r.hash), external: true };
  };
  const parts = sources.map((s) => {
    const r = render(s.path.startsWith('docs/features/') ? trimFeature(s.md) : s.md, htmlLink(s.path, s.anchor));
    const body = r.html
      .replace(/<(\/?)h([1-5])\b/g, (_, sl, n) => `<${sl}h${+n + 1}`)
      .replace(/(<h[2-6][^>]*?) id="([^"]+)"/g, (_, h, id) => `${h} id="${s.anchor}-${id}"`);
    // Pictures become links, so the file loads nothing from anywhere when it is opened.
    const linked = body.replace(/<img src="([^"]+)" alt="([^"]*)"[^>]*>/g, (_, src, alt) => `<a class="pic" href="${src}">Picture on the website: ${alt || 'untitled'}</a>`);
    return `<section class="art" id="${s.anchor}">${linked}<p class="up"><a href="#contents">Back to the contents</a></p></section>`;
  });
  const tocHtml = o.toc.map((p) => `<h3>${esc(p.title)}</h3><ol>${p.items.map((it) => `<li><a href="#${it.anchor}">${esc(it.title)}</a></li>`).join('')}</ol>`).join('');
  const css = `:root{color-scheme:light dark;--bg:#f6f8f7;--fg:#17211d;--muted:#56645e;--acc:#0b7a55;--card:#fff;--edge:#d6e0db;--code:#eef3f0}
@media (prefers-color-scheme:dark){:root{--bg:#0d1412;--fg:#e4ece8;--muted:#9aaba3;--acc:#5fd3a4;--card:#141e1b;--edge:#24342e;--code:#1a2623}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:52rem;margin:0 auto;padding:2rem 1.25rem 4rem}a{color:var(--acc)}h1{font-size:2rem;line-height:1.2;margin:0 0 .5rem}
h2{font-size:1.5rem;line-height:1.25;margin:2rem 0 .75rem}h3{font-size:1.15rem;margin:1.5rem 0 .5rem}h4,h5,h6{font-size:1rem;margin:1.25rem 0 .5rem}
.sub{color:var(--muted)}nav{background:var(--card);border:1px solid var(--edge);border-radius:1rem;padding:1rem 1.25rem;margin:1.5rem 0}
nav ol{columns:2 16rem;padding-left:1.25rem}.art{background:var(--card);border:1px solid var(--edge);border-radius:1rem;padding:.25rem 1.25rem 1rem;margin:1.25rem 0;overflow-wrap:anywhere}
.art>h2:first-child{margin-top:1rem}pre{background:var(--code);border-radius:.75rem;padding:.75rem 1rem;overflow:auto}code{background:var(--code);border-radius:.375rem;padding:.05rem .3rem;font-size:.9em}
pre code{background:none;padding:0}table{border-collapse:collapse;display:block;overflow:auto}th,td{border:1px solid var(--edge);padding:.375rem .625rem;text-align:left;vertical-align:top}
a.pic{display:inline-block;padding:.375rem .75rem;border:1px dashed var(--edge);border-radius:.625rem;font-size:.875rem}.up{font-size:.875rem;margin-top:1rem}blockquote{margin:1rem 0;padding:.25rem 1rem;border-left:3px solid var(--acc);color:var(--muted)}
@media print{body{background:#fff;color:#000}.art,nav{border:0;padding:0}.up{display:none}.art{break-before:page}}`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(o.title)}</title><style>${css}</style></head>
<body><main><h1>${esc(o.title)}</h1><p class="sub">${esc(o.sub)} ${esc(o.made)} <a href="${esc(o.site)}">${esc(o.site)}</a></p>
<nav id="contents" aria-label="Contents"><h2>Contents</h2>${tocHtml}</nav>
${parts.join('\n')}
</main></body></html>
`;
  return { md, html, checks: checkEditions(md, html, sources) };
}

// The build reads both files back before it ships them.
export function checkEditions(md, html, sources) {
  const mdAnchors = new Set([...md.matchAll(/<a id="([^"]+)"><\/a>/g)].map((m) => m[1]));
  const mdTargets = [...md.matchAll(/\]\(#([^)\s]+)\)/g)].map((m) => m[1]);
  let inFence = false;
  const mdRelative = md.split('\n').filter((l) => { if (FENCE.test(l)) { inFence = !inFence; return false; } return !inFence && /\]\((?![a-z][a-z0-9+.-]*:|#|\/\/)[^)\s]+\)/i.test(l); });
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  const hrefs = [...html.matchAll(/\shref="#([^"]*)"/g)].map((m) => m[1]);
  const srcs = [...html.matchAll(/\ssrc="([^"]+)"/g)].map((m) => m[1]);
  const rows = [
    [`All ${sources.length} articles in both files`, sources.every((s) => mdAnchors.has(s.anchor) && ids.has(s.anchor))],
    [`Every one of the Markdown file's ${mdTargets.length} links inside it lands`, mdTargets.every((t) => mdAnchors.has(t))],
    ['No link in the Markdown file points at a file it left behind', mdRelative.length === 0],
    [`Every one of the HTML file's ${hrefs.length} links inside it lands`, hrefs.every((h) => ids.has(h))],
    ['The HTML file runs no script and loads nothing, pictures included', !/<script\b/i.test(html) && srcs.length === 0 && !/<link\b[^>]*stylesheet/i.test(html) && !/url\(/i.test(html)],
  ];
  return { rows, ok: rows.every(([, ok]) => ok), pictures: (html.match(/<a class="pic"/g) || []).length, mdRelative };
}
