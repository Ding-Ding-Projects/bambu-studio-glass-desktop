// Lines of code at a commit, counted from git when the website is built.
//
// git diff --numstat against the empty tree lists every tracked file with its line count
// (binary files show "-"). Files are sorted into code, design boards, docs and data by their
// path and extension, so the headline counts code only. Nothing here runs in the browser.
// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync } from 'node:child_process';

const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const LANG = [
  [/\.(js|mjs|cjs)$/i, 'JavaScript'], [/\.tsx?$/i, 'TypeScript'], [/\.(c|cc|cpp|cxx|h|hh|hpp|hxx)$/i, 'C and C++'],
  [/\.py$/i, 'Python'], [/\.html?$/i, 'HTML'], [/\.css$/i, 'CSS'], [/\.(bat|cmd|ps1|psm1|sh)$/i, 'Scripts'],
  [/(^|\/)CMakeLists\.txt$|\.cmake$/i, 'CMake'], [/(^|\/)Dockerfile$|\.dockerfile$/i, 'Docker'],
];
const DATA = /\.(json|ya?ml|toml|xml|csv|tsv|ini|nsi|iss)$/i;
const DOCS = /\.(md|markdown|txt)$/i;

// One file's kind: { group: 'code' | 'design' | 'docs' | 'data' | 'other', lang }
export function kindOf(path) {
  const p = String(path);
  if (/^design\//.test(p)) return { group: 'design', lang: 'Design boards' };
  for (const [re, lang] of LANG) if (re.test(p)) return { group: 'code', lang };
  if (DOCS.test(p) || /(^|\/)(LICENSE|NOTICE|COPYING)(\.[a-z]+)?$/i.test(p)) return { group: 'docs', lang: 'Docs' };
  if (DATA.test(p)) return { group: 'data', lang: 'Data and settings' };
  return { group: 'other', lang: 'Other text' };
}

// numstat: the text git prints. Returns { code, files, groups: {code,design,docs,data,other}, langs: [[lang, lines], ...] }.
export function countLines(numstat) {
  const groups = { code: 0, design: 0, docs: 0, data: 0, other: 0 };
  const langs = new Map();
  let files = 0;
  for (const line of String(numstat || '').split('\n')) {
    const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line);
    if (!m || m[1] === '-') continue;
    const n = Number(m[1]);
    const k = kindOf(m[3]);
    files += 1;
    groups[k.group] += n;
    if (k.group === 'code') langs.set(k.lang, (langs.get(k.lang) || 0) + n);
  }
  return { code: groups.code, files, groups, langs: [...langs].sort((a, b) => b[1] - a[1]) };
}

// The count at one commit of the repository, or null when git cannot read it.
export function linesAt(repo, commit) {
  if (!/^[0-9a-f]{7,40}$/.test(String(commit || ''))) return null;
  try {
    const out = execFileSync('git', ['-C', repo, 'diff', '--numstat', '--no-renames', EMPTY_TREE, commit], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    const c = countLines(out);
    return c.files ? c : null;
  } catch { return null; }
}

// 98765 -> "98,765"
export const grouped = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

// Code lines added plus code lines taken away between two commits, from git diff --numstat.
export function countChanged(numstat) {
  let changed = 0;
  let files = 0;
  for (const line of String(numstat || '').split('\n')) {
    const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line);
    if (!m || m[1] === '-' || kindOf(m[3]).group !== 'code') continue;
    changed += Number(m[1]) + Number(m[2]);
    files += 1;
  }
  return { changed, files };
}

// The code changed from one commit to another, or null when git cannot read it.
export function changedBetween(repo, from, to) {
  if (!/^[0-9a-f]{7,40}$/.test(String(from || '')) || !/^[0-9a-f]{7,40}$/.test(String(to || ''))) return null;
  try {
    const out = execFileSync('git', ['-C', repo, 'diff', '--numstat', '--no-renames', from, to], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    return countChanged(out);
  } catch { return null; }
}
