// One Markdown article per feature, made from site/src/features.json.
//
//   node feature-docs.mjs          writes docs/features/*.md
//   node feature-docs.mjs --check  exits 1 when docs/features is behind features.json
//
// The website build runs the same check, so a feature list that changes without its
// articles stops the build instead of shipping a website that disagrees with the files.
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { STATES } from './states.mjs';

export const DIR = 'docs/features';
const SITE = 'https://ding-ding-projects.github.io/bambu-studio-glass-desktop/';
const COUNT_WORD = { here: 'work on the website', part: 'work there in part', article: 'are described only', todo: 'are not built yet' };
const MARK = '<!-- Made from site/src/features.json by site/feature-docs.mjs. Change the feature there, then run the script. -->';

// Markdown text from plain text: nothing in a sentence may turn into a heading, a list, a link or HTML.
export const mdText = (s) => String(s ?? '')
  .replace(/\\/g, '\\\\')
  .replace(/([*_`[\]<>|])/g, '\\$1')
  .replace(/^(\s*)([#>+-])(\s)/, '$1\\$2$3')
  .replace(/^(\s*\d+)([.)])(\s)/, '$1\\$2$3');

// docs/app-features.md: one table row per feature, `| Title (\`id\`) | In the app | Note |`.
export const APP_RECORD = 'docs/app-features.md';
const APP_STATES = {
  'Built': 'Built in the app.',
  'Part': 'Partly built in the app.',
  'Not yet': 'Not built in the app yet.',
  'Website': 'A feature of the website, not of the app.',
  'Not for this app': 'Nothing to build in the app.',
};
export function appRecord(md) {
  const rows = new Map();
  for (const line of String(md || '').split('\n')) {
    const m = /^\|\s*(.+?)\s*\(`([a-z0-9-]+)`\)\s*\|\s*([^|]+?)\s*\|\s*(.*?)\s*\|\s*$/.exec(line);
    if (m && APP_STATES[m[3]]) rows.set(m[2], { state: m[3], note: m[4].replace(/`([^`]*)`/g, '$1').trim() });
  }
  return rows;
}

// The five parts every feature article has. A feature's own text comes first; where it has none,
// the part says what is true for its state, and the app part comes from docs/app-features.md.
export const PART_KEYS = [['app', 'In the desktop app'], ['set', 'Settings'], ['wrong', 'When it goes wrong'], ['privacy', 'Privacy'], ['checked', 'How it was checked']];
export function featureParts(f, row) {
  const only = f.state === 'article' || f.state === 'todo';
  const app = f.app || (row ? `From the app's record, ${APP_RECORD}: ${APP_STATES[row.state]}${row.note ? ` ${row.note}` : ''}` : `The app's state for it is not recorded in ${APP_RECORD} yet.`);
  return {
    app,
    set: f.set || (only
      ? 'Nothing of it runs on this website, so there is nothing to set here. Anything the app offers for it is under In the desktop app.'
      : 'What can be set is named under On this website. The look, motion and text size on the Settings page apply here as on every page.'),
    wrong: f.wrong || (only
      ? 'Nothing of it runs on this website, so nothing of it can go wrong here.'
      : 'Nothing is recorded as going wrong with it on this website.'),
    privacy: f.privacy || (only
      ? 'Nothing of it runs on this website, so it keeps and sends nothing here.'
      : 'This website has no analytics and no sign-in, and loads no script, font or picture from another site. Anything it keeps for this stays in this browser.'),
    checked: f.checked || (only
      ? `Nothing of it runs on this website, so nothing of it was checked here. In ${APP_RECORD} a feature is marked Built only once it was tried in the app.`
      : 'Its check is not recorded yet.'),
  };
}

// states: { here: { label, long }, ... }; app: appRecord() of docs/app-features.md
export function featureDocs(list, states, app = new Map()) {
  const files = new Map();
  const byId = new Map(list.features.map((f) => [f.id, f]));
  const groupTitle = new Map(list.groups.map((g) => [g.id, g.title]));
  for (const f of list.features) {
    const st = states[f.state];
    if (!st) throw new Error(`${f.id}: unknown state ${f.state}`);
    const out = [MARK, '', `# ${mdText(f.title)}`, '',
      `${mdText(groupTitle.get(f.group) || f.group)} · **${st.label}**. ${mdText(st.long)}`, '',
      '## What it is', '', mdText(f.sum), '',
      '## On this website', '', mdText(f.site), ''];
    if (f.link) out.push(`[See it on the website](${SITE}${f.link})`, '');
    const parts = featureParts(f, app.get(f.id));
    for (const [k, t] of PART_KEYS) out.push(`## ${t}`, '', mdText(parts[k]), '');
    const rel = (f.rel || []).map((id) => byId.get(id)).filter(Boolean);
    if (rel.length) {
      out.push('## Related', '');
      for (const r of rel) out.push(`- [${mdText(r.title)}](${r.id}.md): ${mdText(r.sum)}`);
      out.push('');
    }
    out.push(`[This article on the website](${SITE}features/${f.id}.html) · [Every feature](README.md)`, '');
    files.set(`${f.id}.md`, out.join('\n'));
  }
  const tally = {};
  for (const f of list.features) tally[f.state] = (tally[f.state] || 0) + 1;
  const idx = [MARK, '', '# Features', '',
    `Every feature this project has to account for, one article each: ${list.features.length} in all. ` +
    Object.keys(states).filter((k) => tally[k]).map((k) => `${tally[k]} ${COUNT_WORD[k] || states[k].label.toLowerCase()}`).join(', ') + '.', ''];
  for (const g of list.groups) {
    const items = list.features.filter((f) => f.group === g.id);
    if (!items.length) continue;
    idx.push(`## ${mdText(g.title)}`, '', '| Feature | On the website | What it is |', '| --- | --- | --- |');
    for (const f of items) idx.push(`| [${mdText(f.title)}](${f.id}.md) | ${states[f.state].label} | ${mdText(f.sum)} |`);
    idx.push('');
  }
  files.set('README.md', idx.join('\n'));
  return files;
}

// Names of files that differ, are missing or are left over. Empty when in step.
export const repoAppRecord = (repo) => appRecord(existsSync(join(repo, APP_RECORD)) ? readFileSync(join(repo, APP_RECORD), 'utf8') : '');
export function staleFeatureDocs(repo, list, states) {
  const want = featureDocs(list, states, repoAppRecord(repo));
  const dir = join(repo, DIR);
  const have = existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.md')) : [];
  const stale = [];
  for (const [name, text] of want) {
    const p = join(dir, name);
    if (!existsSync(p) || readFileSync(p, 'utf8').replace(/\r\n/g, '\n') !== text) stale.push(name);
  }
  for (const n of have) if (!want.has(n)) stale.push(n);
  return stale;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const here = dirname(fileURLToPath(import.meta.url));
  const repo = join(here, '..');
  const list = JSON.parse(readFileSync(join(here, 'src/features.json'), 'utf8'));
  if (process.argv.includes('--check')) {
    const stale = staleFeatureDocs(repo, list, STATES);
    if (stale.length) { console.error(`${DIR} is behind features.json: ${stale.join(', ')}`); process.exit(1); }
    console.log(`${DIR} is in step: ${list.features.length} articles`);
  } else {
    const want = featureDocs(list, STATES, repoAppRecord(repo));
    const dir = join(repo, DIR);
    mkdirSync(dir, { recursive: true });
    for (const n of readdirSync(dir)) if (n.endsWith('.md') && !want.has(n)) rmSync(join(dir, n));
    for (const [name, text] of want) writeFileSync(join(dir, name), text);
    console.log(`wrote ${want.size} files to ${DIR}`);
  }
}
