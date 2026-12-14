// Rules for the page "README opens with the prompt banner": the first-line check, the managed word
// list block that the apply step keeps beneath the banner, the refusal of any line above it, the
// outline and a small safe preview of a README.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BSG_BANNER = api;
})(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  const START = '<!-- managed word list block: start -->';
  const END = '<!-- managed word list block: end -->';
  const BANNER = /^# \[([^\]]+)\]\(([^)\s]*PROMPT\.md)\)\s*$/;

  const lines = (text) => String(text ?? '').replace(/\r\n?/g, '\n').split('\n');

  // The single-file test reads line 1 and nothing else
  const check = (text) => {
    const l1 = lines(text)[0] ?? '';
    if (!l1.trim()) return { ok: false, line: l1, reason: 'Line 1 is empty.' };
    if (BANNER.test(l1)) return { ok: true, line: l1, reason: 'Line 1 is a level one heading linking the prompt edition.' };
    if (!/^#\s/.test(l1)) {
      if (/^#{2,6}\s/.test(l1)) return { ok: false, line: l1, reason: 'Line 1 is a heading, but not level one.' };
      return { ok: false, line: l1, reason: 'Line 1 is not a heading.' };
    }
    if (!/\]\(/.test(l1)) return { ok: false, line: l1, reason: 'Line 1 is a level one heading with no link.' };
    return { ok: false, line: l1, reason: 'Line 1 links somewhere other than a PROMPT.md edition.' };
  };

  const blocks = (ls) => {
    const out = [];
    let s = -1;
    ls.forEach((l, i) => {
      if (l.trim() === START) s = i;
      else if (l.trim() === END && s >= 0) { out.push([s, i]); s = -1; }
    });
    return out;
  };

  const cleanWords = (words) => [...new Set((words || []).map((w) => String(w).trim()).filter(Boolean))];

  // The apply step: the banner goes to line 1, one fresh block right beneath it, everything else after
  const apply = (text, words) => {
    const ls = lines(text);
    const at = ls.findIndex((l) => BANNER.test(l));
    if (at < 0) return { ok: false, reason: 'No prompt banner anywhere in the README, so there is nothing to keep on line 1. Add the banner first.' };
    const found = blocks(ls);
    const drop = new Set([at]);
    for (const [s, e] of found) for (let i = s; i <= e; i += 1) drop.add(i);
    const rest = ls.filter((_, i) => !drop.has(i));
    while (rest.length && !rest[0].trim()) rest.shift();
    const w = cleanWords(words);
    const block = [START, ...w.map((x) => `- ${x}`), END];
    const out = [ls[at], '', ...block, '', ...rest].join('\n');
    return { ok: true, text: out, moved: at !== 0, replaced: found.length, words: w.length };
  };

  // Inserting above line 1 is always refused; anywhere else is a plain edit
  const insert = (text, index, line = '') => {
    const ls = lines(text);
    if (index <= 0) return { ok: false, reason: 'Refused: nothing is ever put above the banner. The first-line check would fail.' };
    const i = Math.min(index, ls.length);
    ls.splice(i, 0, line);
    return { ok: true, text: ls.join('\n') };
  };

  const outline = (text) => {
    const ls = lines(text);
    const inBlock = new Set();
    for (const [s, e] of blocks(ls)) for (let i = s; i <= e; i += 1) inBlock.add(i);
    const out = [];
    ls.forEach((l, i) => {
      if (i === 0 && BANNER.test(l)) out.push({ ln: 1, title: l.match(BANNER)[1], kind: 'Banner' });
      else if (l.trim() === START) out.push({ ln: i + 1, title: 'Managed word list block', kind: 'Generated' });
      else if (!inBlock.has(i)) {
        const m = l.match(/^(#{1,6})\s+(.*)$/);
        if (m) out.push({ ln: i + 1, title: m[2].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim(), kind: m[1].length === 1 ? 'Heading 1' : `Heading ${m[1].length}` });
      }
    });
    return out;
  };

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Links show as text with their target, never as live links: the preview never leaves the page
  const inline = (s) => esc(s)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<span class="rbl">$1</span> <code class="rbt">$2</code>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  const render = (text) => {
    const ls = lines(text);
    const html = [];
    let para = [];
    let list = [];
    let block = false;
    const flush = () => {
      if (para.length) html.push(`<p>${inline(para.join(' '))}</p>`);
      if (list.length) html.push(`<ul>${list.map((x) => `<li>${inline(x)}</li>`).join('')}</ul>`);
      para = []; list = [];
    };
    ls.forEach((l, i) => {
      const t = l.trim();
      if (t === START) { flush(); block = true; html.push('<div class="rbblock"><span class="cap">Managed word list block</span>'); return; }
      if (t === END) { flush(); if (block) html.push('</div>'); block = false; return; }
      if (/^<!--.*-->$/.test(t)) return;
      const h = l.match(/^(#{1,6})\s+(.*)$/);
      if (h) { flush(); const n = h[1].length; html.push(`<h${n}${i === 0 && BANNER.test(l) ? ' class="rbbanner"' : ''}>${inline(h[2])}</h${n}>`); return; }
      const li = l.match(/^\s*[-*]\s+(.*)$/);
      if (li) { if (para.length) { html.push(`<p>${inline(para.join(' '))}</p>`); para = []; } list.push(li[1]); return; }
      if (!t) { flush(); return; }
      if (list.length) { html.push(`<ul>${list.map((x) => `<li>${inline(x)}</li>`).join('')}</ul>`); list = []; }
      para.push(t);
    });
    flush();
    if (block) html.push('</div>');
    return html.join('');
  };

  const SAMPLE = [
    '# [Prompt edition: read this first](memory/RULES.PROMPT.md)',
    '',
    START,
    '- Ink',
    '- Ink Dispenser',
    END,
    '',
    '## About these rules',
    '',
    'Shared instructions that every project follows, with single-file editions for pasting into a prompt.',
    '',
    '## Editions',
    '',
    'The prompt edition, the capped full edition and the complete portable edition.',
    '',
    '## Project memory',
    '',
    'One folder per project with a scoped profile.',
    '',
  ].join('\n');
  const SAMPLE_WORDS = ['Ink', 'Ink Dispenser', 'Build plate', 'Print profile'];

  return { START, END, BANNER, lines, check, blocks, apply, insert, outline, render, cleanWords, SAMPLE, SAMPLE_WORDS };
});
