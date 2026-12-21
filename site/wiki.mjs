// The project's wiki pages, made from the repository's own docs.
//
//   node wiki.mjs          writes docs/wiki/*.md
//   node wiki.mjs --check  exits 1 when docs/wiki is behind the files it is made from
//
// Each wiki page is one file of docs/ (or a README beside the code) with its links made to work
// in a GitHub wiki: a link to another page becomes that page's wiki link, a picture becomes its
// raw.githubusercontent.com address, and any other file becomes its address on github.com.
// The website build runs the same check, so a doc that changes without its wiki page stops the
// build, and the website offers the pages as a ZIP and lists them on the Docs page.
// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const DIR = 'docs/wiki';
const OWNER_REPO = 'Ding-Ding-Projects/bambu-studio-glass-desktop';
const RAW = `https://raw.githubusercontent.com/${OWNER_REPO}/main/`;
const BLOB = `https://github.com/${OWNER_REPO}/blob/main/`;
const TREE = `https://github.com/${OWNER_REPO}/tree/main/`;
const SITE = 'https://ding-ding-projects.github.io/bambu-studio-glass-desktop/';
const MARK = '<!-- Made from the repository by site/wiki.mjs. Change the file it is made from, then run the script. -->';
const PICTURE = /\.(png|jpe?g|gif|webp|svg)$/i;

// The pages, in sidebar order. name is the wiki page name (its file is name + .md).
export const PAGES = [
  { name: 'Building', title: 'Building', path: 'docs/building/README.md', cover: 'One command builds, the flags, the build assistant, releases' },
  { name: 'Slicing', title: 'Slicing', path: 'docs/slicing/README.md', cover: 'The full slicing engine, the small built-in one, and how the app picks' },
  { name: 'Slicing-elsewhere', title: 'Slicing elsewhere', path: 'docs/slicing/destinations.md', cover: 'Slicing on this computer or somewhere else, and fetching the result back' },
  { name: 'Interface', title: 'Interface', path: 'docs/interface/README.md', cover: 'Prepare, Preview, Send print, Device, Multi-device, Melodies and Project' },
  { name: 'Workspace-tabs', title: 'Workspace tabs', path: 'docs/interface/workspace-tabs.md', cover: 'Keep projects separate, dock workspaces and restore a layout' },
  { name: 'Discover', title: 'Discover', path: 'docs/interface/discover.md', cover: 'Browse models and MakerLab tools, then review an import' },
  { name: 'Hosted-Glass', title: 'Host Glass on your network', path: 'hosted/README.md', cover: 'Set up the owner, protect local data and review device access' },
  { name: 'Deploy-Glass', title: 'Deploy Glass', path: 'docs/building/deploy-glass.md', cover: 'Choose a destination, pair both services and manage your instances' },
  { name: 'Appliance', title: 'Bootable appliance media', path: 'docs/building/appliance.md', cover: 'Build x86-64 or Raspberry Pi media and check both endpoints' },
  { name: 'Printers-on-your-network', title: 'Printers on your network', path: 'docs/printers/README.md', cover: 'LAN mode: status, controls, sending a print' },
  { name: 'H2C-and-Quick-add', title: 'H2C and Quick add', path: 'docs/printers/h2c-and-quick-add.md', cover: 'Choose a nozzle and add a printer while reviewing a job' },
  { name: 'Plugin-send-route', title: 'Printing through the network plugin', path: 'docs/printers/plugin-send-route.md', cover: 'How Send print starts a job the way Bambu Studio does, and when it falls back' },
  { name: 'Plate-settings', title: 'Plate settings', path: 'docs/slicing/plate-settings.md', cover: 'Preserve placement, assign Ink and choose a supported preparation mode' },
  { name: 'Bambu-account', title: 'Bambu account', path: 'docs/bambu-account/README.md', cover: 'First-start terms, the network plugin, sign-in, tracking' },
  { name: 'Build-assistant', title: 'Build assistant', path: 'tools/build-assistant/README.md', cover: 'A window over the build scripts' },
  { name: 'Door-monitor', title: 'Door monitor', path: 'door-monitor/README.md', cover: 'A web app in Docker that watches the printer doors, and its deployment assistant' },
  { name: 'Move-map', title: 'Move map', path: 'docs/move-map.md', cover: 'What it takes to move Bambu Studio into this app' },
  { name: 'Operations-card', title: 'Operations card', path: 'docs/operations.md', cover: 'How to work in this repository, on one page' },
  { name: 'Agent-guide', title: 'Agent guide', path: 'AGENTS.md', cover: 'The rules for coding agents, with the locked wording rules' },
];

// A link target in Markdown, resolved against the file it is written in. Returns the new target.
export function wikiTarget(target, from, byPath, isDir = () => false) {
  const t = String(target).trim();
  if (!t || /^[a-z][a-z0-9+.-]*:/i.test(t) || t.startsWith('#') || t.startsWith('//')) return t;
  const hashAt = t.indexOf('#');
  const file = hashAt >= 0 ? t.slice(0, hashAt) : t;
  const hash = hashAt >= 0 ? t.slice(hashAt) : '';
  const resolved = posix.normalize(posix.join(posix.dirname(from), decodeURI(file))).replace(/\/$/, '');
  if (resolved.startsWith('..')) return t;
  const enc = resolved.split('/').map(encodeURIComponent).join('/');
  if (byPath.has(resolved)) return byPath.get(resolved) + hash;
  if (PICTURE.test(resolved)) return RAW + enc;
  return (isDir(resolved) ? TREE : BLOB) + enc + hash;
}

// Rewrites every inline link and picture target in a Markdown text, leaving fenced code alone.
export function wikiBody(md, from, byPath, isDir) {
  const out = [];
  let fence = null;
  for (const line of String(md).replace(/\r\n?/g, '\n').split('\n')) {
    const f = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fence) { out.push(line); if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null; continue; }
    if (f) { fence = f[1]; out.push(line); continue; }
    out.push(line.replace(/(!?\[[^\]]*\]\()([^)\s]+)((?:\s+"[^"]*")?\))/g, (m, a, target, b) => a + wikiTarget(target, from, byPath, isDir) + b));
  }
  return out.join('\n').replace(/\n+$/, '') + '\n';
}

// read(path) gives a file's text or null; isDir(path) says whether a path is a folder.
export function wikiPages(read, isDir = () => false) {
  const byPath = new Map(PAGES.map((p) => [p.path, p.name]));
  const files = new Map();
  const made = [];
  for (const p of PAGES) {
    const md = read(p.path);
    if (md === null) continue;
    made.push(p);
    files.set(`${p.name}.md`, `${MARK}\n\n${wikiBody(md, p.path, byPath, isDir)}`);
  }
  files.set('Home.md', [MARK, '', '# Bambu Studio Glass', '',
    'A desktop port of Bambu Studio with a glass interface and a C++ engine, for Windows.', '',
    ...made.map((p) => `- [[${p.title}|${p.name}]]: ${p.cover}`), '',
    `Every page here is made from a file in the repository, so it says what that file says. The website at ${SITE} is made from the same files.`, '',
    'Licence: GNU AGPL 3.0.', ''].join('\n'));
  files.set('_Sidebar.md', [MARK, '', '- [[Home]]', ...made.map((p) => `- [[${p.title}|${p.name}]]`), ''].join('\n'));
  files.set('_Footer.md', [MARK, '', `Made from the repository by \`site/wiki.mjs\`. [The website](${SITE}) is made from the same files.`, ''].join('\n'));
  files.set('README.md', [MARK, '', '# Wiki pages', '',
    'These are the pages of this project\'s wiki, made from the repository by `site/wiki.mjs`. The website build checks that they match the files they are made from, and stops when they do not. The Docs page of the website offers them as one ZIP.', '',
    'GitHub\'s own Wiki tab is turned off for this repository, so these pages are kept here and on the website. To publish them in a GitHub wiki, copy every file except this README into the wiki\'s repository.', '',
    '| Wiki page | Made from |', '| --- | --- |',
    '| Home | the list below |',
    ...made.map((p) => `| ${p.title} | \`${p.path}\` |`), ''].join('\n'));
  return files;
}

const repoRead = (repo) => (p) => { const f = join(repo, p); return existsSync(f) ? readFileSync(f, 'utf8') : null; };
const repoIsDir = (repo) => (p) => { try { return statSync(join(repo, p)).isDirectory(); } catch { return false; } };

// Files of docs/wiki that are missing, different or left over.
export function staleWiki(repo) {
  const want = wikiPages(repoRead(repo), repoIsDir(repo));
  const dir = join(repo, DIR);
  const have = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.md')) : [];
  const bad = [];
  for (const [name, text] of want) if (!have.includes(name) || readFileSync(join(dir, name), 'utf8').replace(/\r\n/g, '\n') !== text) bad.push(name);
  for (const f of have) if (!want.has(f)) bad.push(f);
  if (existsSync(dir) && readdirSync(dir).some((f) => statSync(join(dir, f)).isDirectory())) bad.push('a folder');
  return bad;
}

export function writeWiki(repo) {
  const want = wikiPages(repoRead(repo), repoIsDir(repo));
  const dir = join(repo, DIR);
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) if (!want.has(f)) rmSync(join(dir, f), { recursive: true, force: true });
  for (const [name, text] of want) writeFileSync(join(dir, name), text);
  return want.size;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
  if (process.argv.includes('--check')) {
    const bad = staleWiki(repo);
    if (bad.length) { console.error(`${DIR} is behind: ${bad.join(', ')}. Run: node site/wiki.mjs`); process.exit(1); }
    console.log(`${DIR} is current`);
  } else console.log(`wrote ${writeWiki(repo)} files to ${DIR}`);
}
