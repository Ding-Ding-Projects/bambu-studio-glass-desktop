// The README as short tabs: one tab for the opening part and one for each "## " section.
// GitHub shows no real tabs, so the README itself starts with a row of links to its sections
// (kept between the two marker comments and rewritten by `node site/readme-tabs.mjs`), and the
// website shows the same sections as real tabs.
// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const OPEN = '<!-- tabs: written by node site/readme-tabs.mjs -->';
export const CLOSE = '<!-- /tabs -->';
export const FIRST_TAB = 'Overview';

/** GitHub's anchor for a heading: lower case, punctuation dropped, spaces to hyphens. */
export const anchor = (text) => text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');

/** Splits the README into its opening part and its "## " sections, leaving code blocks alone. */
export function splitReadme(md) {
  const lines = String(md).replace(/\r\n?/g, '\n').split('\n');
  const sections = [];
  let cur = { title: FIRST_TAB, heading: '', lines: [] };
  let fence = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) fence = !fence;
    const h = !fence && /^## +(.+?)\s*#*\s*$/.exec(line);
    if (h) { sections.push(cur); cur = { title: h[1], heading: h[1], lines: [line] }; } else cur.lines.push(line);
  }
  sections.push(cur);
  const top = /^# +(.+)$/m.exec(sections[0].lines.join('\n'));
  sections[0].heading = top ? top[1].trim() : '';
  return sections.map((s) => ({ title: s.title, id: anchor(s.heading || s.title), md: s.lines.join('\n').trim() + '\n' }));
}

/** The row of section links GitHub shows at the top of the README. */
export function tabRow(md) {
  const parts = splitReadme(stripTabRow(md));
  return parts.map((s, n) => (n === 0 ? `**${s.title}**` : `[${s.title}](#${s.id})`)).join(' · ');
}

export const stripTabRow = (md) => String(md).replace(new RegExp(`\\n?${esc(OPEN)}[\\s\\S]*?${esc(CLOSE)}\\n*`), '\n');
function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/** The README with its tab row written in, right under the first heading. */
export function withTabRow(md) {
  const body = stripTabRow(String(md).replace(/\r\n?/g, '\n'));
  const block = `${OPEN}\n${tabRow(body)}\n${CLOSE}`;
  return body.replace(/^(# .+\n)\n?/m, (m, h) => `${h}\n${block}\n\n`);
}

/** True when the README's tab row is missing or no longer matches its sections. */
export const tabRowStale = (md) => String(md).replace(/\r\n?/g, '\n') !== withTabRow(md);

/**
 * The README as the website shows it: the tab row and the folded HTML blocks left out, and the
 * captures of the website itself (which GitHub shows and the website does not ship) replaced by
 * one line that says how many there are.
 */
export function forWebsite(md, readmeUrl) {
  const SITE_PIC = /!\[[^\]]*\]\(docs\/screenshots\/website\/[^)]+\)/g;
  const onlySitePics = (t) => (t.match(SITE_PIC) || []).length > 0 && !t.replace(SITE_PIC, '').replace(/[|\s]/g, '');
  const lines = stripTabRow(md).split('\n').filter((l) => !/^<\/?details>$/.test(l.trim()) && !/^<summary>.*<\/summary>$/.test(l.trim()));
  const out = [];
  let dropped = 0;
  let noted = false;
  const note = () => { if (!noted && dropped) { noted = true; out.push('', `The README on GitHub also shows [captures of this website](${readmeUrl}) in each width and theme.`, ''); } };
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (t.startsWith('|')) {
      // a whole table: left out when it holds captures of this website and nothing else
      let j = i;
      while (j < lines.length && lines[j].trim().startsWith('|')) j++;
      const block = lines.slice(i, j);
      const pics = block.join(' ').match(SITE_PIC) || [];
      const words = block.join(' ').replace(SITE_PIC, '').replace(/[|\s:-]/g, '');
      if (pics.length && !words) { dropped += pics.length; i = j - 1; continue; }
      if (dropped) note();
      out.push(...block);
      i = j - 1;
      continue;
    }
    if (onlySitePics(t)) { dropped += t.match(SITE_PIC).length; continue; }
    if (dropped && t) note();
    // <https://...> is a link on GitHub; the website's renderer wants [text](address)
    out.push(lines[i].replace(/<(https:\/\/[^\s<>]+)>/g, '[$1]($1)'));
  }
  note();
  return { md: out.join('\n').replace(/\n{3,}/g, '\n\n'), dropped };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'README.md');
  const md = readFileSync(file, 'utf8');
  const next = withTabRow(md);
  if (!tabRowStale(md)) console.log('README tab row is up to date');
  else if (process.argv.includes('--check')) {
    console.error('README tab row is stale. Run node site/readme-tabs.mjs');
    process.exitCode = 1;
  } else {
    writeFileSync(file, md.includes('\r\n') ? next.replace(/\n/g, '\r\n') : next);
    console.log(`README tab row written: ${tabRow(next)}`);
  }
}
