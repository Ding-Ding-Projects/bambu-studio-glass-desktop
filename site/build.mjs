// Builds the project website into site/dist from the repository's own files:
// ROADMAP.md, docs/, docs/move-map.md, docs/screenshots/, README.md, app/package.json,
// site/src/features.json and the feature boards in design/screen-map.
// No package is needed. Nothing in the output loads from another site; the build
// fails if a page tries to.
//
//   node site/fetch-release.mjs   (optional; without it Download says "check failed")
//   node site/build.mjs
//
// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { esc, inline, plain, render } from './markdown.mjs';
import { thumbnail } from './thumbs.mjs';
import { blocksFromHtml, checkPdf, makePdf, PAGE as PDF_PAGE } from './pdf.mjs';
import { HTML_FILE as ED_HTML, makeEditions, MD_FILE as ED_MD } from './editions.mjs';
import { PHOTO, REPO, spell } from './release.mjs';
import { APP_RECORD, DIR as FEATURE_DOCS, featureParts, repoAppRecord, staleFeatureDocs } from './feature-docs.mjs';
import { DIR as WIKI_DIR, PAGES as WIKI_PAGES, staleWiki, wikiPages } from './wiki.mjs';
import { STATES } from './states.mjs';
import { appChangedSince, filmLength, readRecording } from './recording.mjs';
import { changedBetween, grouped, linesAt } from './lines.mjs';
import { humanTime, METHOD as ESTIMATE_METHOD, personHours } from './estimate.mjs';
import { forWebsite, splitReadme, tabRowStale } from './readme-tabs.mjs';
import { STATUS_FILE, statusReport } from './status.mjs';
import { checkLock, LOCK_FILE } from '../scripts/wording-lock.mjs';
import { ALL as API_REQUESTS, FILE as API_FILE, GROUPS as API_GROUPS, VARIABLES as API_VARIABLES, collectionText, curl as apiCurl } from '../door-monitor/api/collection.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const GH = `https://github.com/${REPO}`;
// Ways to open a file of the repository in an editor. Each is a plain link: the website starts nothing itself,
// and a desktop editor opens only if this computer has it and the browser asks first.
const encPath = (p) => p.split('/').map(encodeURIComponent).join('/');
const EDITORS = [
  { id: 'vscodedev', label: 'vscode.dev', note: 'VS Code in this browser, nothing to install', icon: 'code', url: (p) => `https://vscode.dev/github/${REPO}${p ? `/blob/main/${encPath(p)}` : ''}` },
  { id: 'githubdev', label: 'github.dev', note: 'GitHub\'s own editor in this browser', icon: 'globe', url: (p) => `https://github.dev/${REPO}${p ? `/blob/main/${encPath(p)}` : ''}` },
  { id: 'ghedit', label: 'Suggest a change on GitHub', note: 'Edits a copy and opens a pull request', icon: 'edit', url: (p) => (p ? `${GH}/edit/main/${encPath(p)}` : '') },
  { id: 'vscode', label: 'VS Code on this computer', note: 'Clones the project; the browser asks first', icon: 'download', url: () => `vscode://vscode.git/clone?url=${encodeURIComponent(`${GH}.git`)}` },
];
export const SITE_URL = 'https://ding-ding-projects.github.io/bambu-studio-glass-desktop/';
const NAME = 'Bambu Studio Glass';

const NAV = [
  { id: 'home', file: 'index.html', label: 'Home', icon: 'home' },
  { id: 'screens', file: 'screens.html', label: 'Screens', icon: 'eye' },
  { id: 'roadmap', file: 'roadmap.html', label: 'Roadmap', icon: 'checklist' },
  { id: 'features', file: 'features.html', label: 'Features', icon: 'grid' },
  { id: 'tools', file: 'tools.html', label: 'Tools', icon: 'tools' },
  { id: 'move-map', file: 'move-map.html', label: 'Move map', icon: 'branch' },
  { id: 'docs', file: 'docs.html', label: 'Docs', icon: 'book' },
  { id: 'download', file: 'download.html', label: 'Download', icon: 'download' },
  { id: 'changes', file: 'changes.html', label: 'Changes', icon: 'history' },
  { id: 'settings', file: 'settings.html', label: 'Settings', icon: 'gear' },
];

// The articles, in reading order. Each one ends by pointing to the next.
const ARTICLES = [
  { slug: 'building', path: 'docs/building/README.md', cover: 'One command builds, the flags, the build assistant, releases' },
  { slug: 'slicing', path: 'docs/slicing/README.md', cover: 'The full slicing engine, the small built-in one, and how the app picks' },
  { slug: 'slice-places', path: 'docs/slicing/destinations.md', cover: 'Slicing on this computer or somewhere else, and fetching the result back' },
  { slug: 'interface', path: 'docs/interface/README.md', cover: 'Prepare, Preview, Send print, Device, Multi-device, Melodies and Project' },
  { slug: 'printers', path: 'docs/printers/README.md', cover: 'LAN mode: status, controls, sending a print' },
  { slug: 'bambu-account', path: 'docs/bambu-account/README.md', cover: 'First-start terms, the network plugin, sign-in, tracking' },
  { slug: 'build-assistant', path: 'tools/build-assistant/README.md', cover: 'A window over the build scripts' },
  { slug: 'door-monitor', path: 'door-monitor/README.md', cover: 'A web app in Docker that watches the printer doors, and its deployment assistant' },
  { slug: 'move-map', path: 'docs/move-map.md', cover: 'What it takes to move Bambu Studio into this app' },
  { slug: 'operations', path: 'docs/operations.md', cover: 'How to work in this repository, on one page' },
  { slug: 'agents', path: 'AGENTS.md', cover: 'The rules for coding agents, with the locked wording rules' },
  // The web reader and the phone PDF include every additional wiki article.
  ...WIKI_PAGES.filter(w => ['Workspace-tabs', 'Discover', 'Hosted-Glass', 'Deploy-Glass', 'Appliance',
    'H2C-and-Quick-add', 'Plate-settings', 'Plugin-send-route'].includes(w.name))
    .map(w => ({ slug: w.name.toLowerCase(), path: w.path, cover: w.cover })),
  { slug: 'handoff', path: 'HANDOFF.md', cover: 'Where the work stands, for whoever picks it up next' },
  { slug: 'closeout', path: 'CLOSEOUT_PROMPT.md', cover: 'A ready prompt for carrying the work on in a new session' },
];

// What this website does about a feature. Never a claim about the app.
export { STATES };

const SIZE_WORD = { S: 'Small: days', M: 'Medium: a week or two', L: 'Large: several weeks', XL: 'Extra large: months' };

// ------------------------------------------------------------------ small helpers
const bytes = (n) => (n >= 1048576 ? `${Math.round(n / 1048576)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} bytes`);
// Every time the website shows is Eastern time (Toronto) on a 24-hour clock, with the zone named (EST or EDT).
export const stamp = (iso, how = 'sec') => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'short' }).formatToParts(d).map((x) => [x.type, x.value]));
  const hm = `${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
  return how === 'hm' ? `${p.year}-${p.month}-${p.day} ${hm} ${p.timeZoneName}` : `${p.year}-${p.month}-${p.day} ${hm}:${p.second} ${p.timeZoneName}`;
};
const pngSize = (buf) => (buf.length > 24 && buf.toString('latin1', 1, 4) === 'PNG' ? { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) } : { w: 0, h: 0 });

/** Finds every place the output would load something from another site. */
export function externalLoads(text, kind) {
  const found = [];
  const add = (m) => found.push(m[0].slice(0, 120));
  if (kind === 'html') {
    for (const m of text.matchAll(/<(?:script|img|source|video|audio|iframe|embed|object)\b[^>]*\b(?:src|data|srcset|poster)\s*=\s*["']?\s*(?:https?:)?\/\//gi)) add(m);
    for (const m of text.matchAll(/<link\b[^>]*\bhref\s*=\s*["']?\s*(?:https?:)?\/\/[^>]*>/gi)) if (!/\brel\s*=\s*["']?canonical/i.test(m[0])) add(m);
    for (const m of text.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi)) for (const u of m[0].matchAll(/url\(\s*["']?\s*(?:https?:)?\/\/|@import/gi)) add(u);
  } else if (kind === 'css') {
    for (const m of text.matchAll(/url\(\s*["']?\s*(?:https?:)?\/\/|@import/gi)) add(m);
  } else if (kind === 'js') {
    for (const m of text.matchAll(/\b(?:fetch|import|importScripts|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*\(/g)) add(m);
  }
  return found;
}

// ------------------------------------------------------------------ reading the repository
export function parseRoadmap(md) {
  const sections = [];
  for (const line of md.split(/\r?\n/)) {
    const h = /^##\s+(.*)$/.exec(line);
    if (h) { sections.push({ title: h[1].trim(), items: [] }); continue; }
    const it = /^- \[( |x|X)\]\s+(.*)$/.exec(line);
    if (it && sections.length) sections[sections.length - 1].items.push({ done: it[1] !== ' ', text: it[2].trim(), key: it[2].trim() });
    else if (sections.length && sections[sections.length - 1].items.length && /^\s{2,}\S/.test(line)) {
      const items = sections[sections.length - 1].items;
      items[items.length - 1].text += ' ' + line.trim();
    }
  }
  const all = sections.flatMap((s) => s.items);
  return { sections: sections.filter((s) => s.items.length), total: all.length, done: all.filter((i) => i.done).length };
}

/** When each roadmap line first showed up, and when it was first ticked, read from git's history of
 * ROADMAP.md: { added: Map(line -> seconds), ticked: Map(line -> seconds), last: seconds of the newest change }. */
export function roadmapTimes(log) {
  const added = new Map(); const ticked = new Map(); const proof = new Map(); let t = 0; let last = 0; let sha = '';
  for (const line of String(log).split(/\r?\n/)) {
    const c = /^\u0000(\d+)(?: ([0-9a-f]{40}))?$/.exec(line);
    if (c) { t = Number(c[1]); sha = c[2] || ''; last = Math.max(last, t); continue; }
    const m = /^\+- \[( |x|X)\]\s+(.*)$/.exec(line);
    if (!m || !t) continue;
    const key = m[2].trim();
    if (!added.has(key)) added.set(key, t);
    if (m[1] !== ' ' && !ticked.has(key)) { ticked.set(key, t); if (sha) proof.set(key, sha); }
  }
  return { added, ticked, proof, last };
}

export function parseStages(md) {
  const stages = [];
  for (const line of md.split('\n')) {
    const m = /^\|\s*(\d+)\s*\|(.*?)\|\s*(S|M|L|XL)\s*\|(.*?)\|\s*$/.exec(line);
    if (m) stages.push({ n: Number(m[1]), title: plain(m[2]), size: m[3], sizeWord: SIZE_WORD[m[3]], needs: plain(m[4]) });
  }
  return stages;
}

function section(md, heading) {
  const lines = md.split('\n');
  const at = lines.findIndex((l) => l.trim() === heading);
  if (at < 0) return '';
  const body = [];
  for (let i = at + 1; i < lines.length && !/^## /.test(lines[i]); i++) body.push(lines[i]);
  return body.join('\n').trim();
}

/** The board file name of a feature, FeatRegexSearch.dc.html, gives its id, regex-search. */
export const boardId = (file) => file.replace(/^Feat/, '').replace(/\.dc\.html$/, '').replace(/(?<!^)([A-Z])/g, '-$1').toLowerCase();

/**
 * The guard on the hand-written feature list. It throws, naming every problem, when the list
 * misses a feature that has a design board, names one that has none, or holds a broken entry.
 */
export function checkFeatures(list, boardIds) {
  const problems = [];
  const groups = new Set((list.groups || []).map((g) => g.id));
  const seen = new Set();
  for (const f of list.features || []) {
    const at = `features.json, ${f.id || 'an entry with no id'}`;
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(f.id || '')) { problems.push(`${at}: the id must be lower-case words joined by hyphens`); continue; }
    if (seen.has(f.id)) problems.push(`${at}: listed twice`);
    seen.add(f.id);
    if (!groups.has(f.group)) problems.push(`${at}: its group "${f.group}" is not in the groups list`);
    if (!STATES[f.state]) problems.push(`${at}: its state "${f.state}" is not one of ${Object.keys(STATES).join(', ')}`);
    for (const k of ['title', 'sum', 'site']) if (typeof f[k] !== 'string' || f[k].trim().length < 8) problems.push(`${at}: "${k}" is missing or too short`);
    if (f.state === 'here' && !(f.checked || '').trim()) problems.push(`${at}: a feature that works here must say how it was checked`);
  }
  for (const f of list.features || []) for (const r of f.rel || []) if (!seen.has(r)) problems.push(`features.json, ${f.id}: suggests "${r}", which is not in the list`);
  const boards = new Set(boardIds);
  for (const id of boards) if (!seen.has(id)) problems.push(`features.json misses "${id}", which has a board in design/screen-map`);
  // A feature added to the shared list after the boards were drawn may wait for its board, if it says why.
  const waiting = new Set((list.features || []).filter((f) => typeof f.noBoard === 'string' && f.noBoard.trim().length >= 8).map((f) => f.id));
  for (const id of seen) if (!boards.has(id) && !waiting.has(id)) problems.push(`features.json lists "${id}", which has no board in design/screen-map`);
  for (const id of waiting) if (boards.has(id)) problems.push(`features.json, ${id}: it has a board now, so take away its noBoard note`);
  if (!boards.size) problems.push('design/screen-map holds no feature board');
  if (problems.length) throw new Error('The feature list does not hold:\n' + problems.join('\n'));
}

// ------------------------------------------------------------------ the build
export async function build(opts = {}) {
  const repo = opts.repo || join(here, '..');
  const out = opts.out || join(here, 'dist');
  const read = async (p) => (await readFile(join(repo, p), 'utf8')).replace(/\r\n/g, '\n');
  const builtAt = opts.builtAt || process.env.SITE_BUILT_AT || new Date().toISOString();
  let commit = opts.commit || process.env.GITHUB_SHA || '';
  if (!commit) { try { commit = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { commit = ''; } }
  const version = JSON.parse(await read('app/package.json')).version;
  // Every build asks for its own copy of the style sheet and scripts, so a phone that kept an
  // older copy never mixes it with a newer page.
  const assetV = (commit.slice(0, 12) || builtAt).replace(/[^A-Za-z0-9]/g, '') || 'dev';
  // The build's own name: the commit and the time it was built. The offline keeper (sw.js) carries the
  // same name, so a page can tell when a newer build has been kept.
  const buildId = `${assetV}-${builtAt.replace(/[^0-9]/g, '').slice(0, 14)}`;
  let release = opts.release;
  if (!release) {
    const cache = join(here, '.cache', 'release.json');
    release = existsSync(cache) ? JSON.parse(await readFile(cache, 'utf8')) : { state: 'failed', reason: 'The release check did not run when this page was built.' };
  }
  const icons = JSON.parse(await readFile(join(here, 'src', 'icons.json'), 'utf8'));
  // The latest clipping check (site/clip-matrix.cjs). Shown on the "Nothing cut off at any size" article.
  const clipFile = join(here, 'src', 'clipping.json');
  const clipping = opts.clipping !== undefined ? opts.clipping : (existsSync(clipFile) ? JSON.parse(await readFile(clipFile, 'utf8')) : null);
  // icons the script draws by name at run time (search results, list options)
  const cut = (t) => (t.length > 110 ? t.slice(0, 107).trimEnd() + '…' : t);
  const JS_ICONS = ['a11y', 'zoom', 'glass', 'contrast', 'calm', 'link', 'underline', 'focusmode', 'gear', 'x', 'motion', 'device', 'text', 'plus', 'blur', 'off', 'target', 'sound', 'undo', 'note', 'edit', 'list', 'dockleft', 'dockright', 'dockbottom', 'tab', 'float', 'dash', 'okcircle', 'warn', 'webapp', 'eye', 'stack', 'plus', 'x', 'off', 'layers', 'tune', 'paste', 'paint', 'wrapin', 'redo', 'up', 'down', 'edit', 'trash', 'more', 'chev', 'drag', 'database', 'wsection', 'wheading', 'wbutton', 'wcards', 'wform', 'table', 'desktop', 'tablet', 'phone', 'docker', 'cloud', 'server', 'device', 'json', 'array', 'decimal', 'integer', 'off', 'schema', 'convert', 'cube', 'stack', 'translate', 'play', 'code', 'grid', 'article', 'folder', 'binary', 'text', 'undo', 'download', 'history', 'save', 'copy', 'blur', 'bolt', 'calc', 'clock', 'dialpad', 'lock', 'key', 'timer', 'shieldlock', 'qr', 'moon', 'motion', 'newtab', 'password', 'sound', 'sun', 'support', 'target', ...NAV.map((n) => n.icon), 'voice', 'tune', 'spark', 'file', 'book',
    // page tab menus name their icons in lists
    'dots', 'pinned', 'closeall', 'max', 'min', 'edit', 'tabgroup', 'unpin', 'dockleft', 'dockright', 'docktop', 'dockbottom', 'tab', 'tabs', 'up', 'down', 'left', 'right', 'x', 'gear',
    // the setup guide draws each step's icon by name
    'translate', 'palette', 'calm', 'label', 'okcircle', 'english', 'both', 'focusmode', 'wand', 'arrow', 'back', 'zoom', 'plus', 'device', 'sun', 'moon', 'motion', 'off', 'branch', 'check', 'eye', 'filter', 'layers', 'image', 'checklist', 'okcircle', 'circle',
    // the Activity page's kind and action chips name their icons in tables, not in icon() calls
    'doneall', 'info', 'warn', 'error', 'edit', 'plus', 'reset', 'undo', 'upload', 'trash', 'time',
    // and the export dialog's format cards name theirs in exports-core.js
    'code', 'grid', 'article', 'globe', 'text', 'folder', ...Object.values(STATES).map((v) => v.icon)];
  const icon = (name, cls = '') => {
    if (!icons[name]) throw new Error(`no icon named ${name}`);
    return `<svg class="i${cls ? ' ' + cls : ''}" viewBox="0 -960 960 960" aria-hidden="true">${icons[name]}</svg>`;
  };

  const roadmap = parseRoadmap(await read('ROADMAP.md'));
  // Each item's time comes from git: when it was ticked, or when an open item was added. A line that
  // is not committed yet takes the build time. The page shows them in Eastern time.
  {
    let log = '';
    try { log = execFileSync('git', ['-C', repo, 'log', '--reverse', '--format=%x00%ct %H', '-p', '--unified=0', '--', 'ROADMAP.md'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); } catch { log = ''; }
    const T = roadmapTimes(log);
    let dirty = false;
    try { dirty = execFileSync('git', ['-C', repo, 'status', '--porcelain', '--', 'ROADMAP.md'], { encoding: 'utf8' }).trim() !== ''; } catch { dirty = false; }
    const nowS = Math.floor(Date.parse(opts.builtAt || process.env.SITE_BUILT_AT || new Date().toISOString()) / 1000);
    for (const sec of roadmap.sections) for (const i of sec.items) {
      const at = i.done ? T.ticked.get(i.key) || T.added.get(i.key) : T.added.get(i.key);
      i.at = new Date((at || nowS) * 1000).toISOString();
      if (i.done) { i.proof = T.proof.get(i.key) || ''; if (T.added.has(i.key)) i.added = new Date(T.added.get(i.key) * 1000).toISOString(); } else i.added = i.at;
    }
    roadmap.updated = new Date((dirty || !T.last ? nowS : T.last) * 1000).toISOString();
  }
  const moveMapMd = await read('docs/move-map.md');
  const stages = parseStages(moveMapMd);
  if (!roadmap.total) throw new Error('ROADMAP.md has no items');
  if (!stages.length) throw new Error('docs/move-map.md has no stage table');
  const readme = await read('README.md');
  if (tabRowStale(readme)) throw new Error('README.md has no tab row, or it no longer matches its sections. Run: node site/readme-tabs.mjs');

  // features: the hand-written list, held against the feature boards
  const featureList = opts.features || JSON.parse(await readFile(join(here, 'src', 'features.json'), 'utf8'));
  const boardRoot = join(repo, 'design', 'screen-map');
  const boards = new Map();
  for (const dir of existsSync(boardRoot) ? (await readdir(boardRoot)).filter((d) => d.startsWith('features-')).sort() : []) {
    for (const file of (await readdir(join(boardRoot, dir))).filter((n) => /^Feat[A-Z0-9][A-Za-z0-9]*\.dc\.html$/.test(n))) boards.set(boardId(file), `design/screen-map/${dir}/${file}`);
  }
  checkFeatures(featureList, [...boards.keys()]);
  if (!opts.features) {
    const stale = staleFeatureDocs(repo, featureList, STATES);
    if (stale.length) throw new Error(`${FEATURE_DOCS} is behind src/features.json (${stale.slice(0, 5).join(', ')}${stale.length > 5 ? ` and ${stale.length - 5} more` : ''}). Run: node site/feature-docs.mjs`);
    const wikiStale = staleWiki(repo);
    if (wikiStale.length) throw new Error(`${WIKI_DIR} is behind the files it is made from (${wikiStale.slice(0, 5).join(', ')}). Run: node site/wiki.mjs`);
  }
  const appRows = repoAppRecord(repo);
  const missingApp = featureList.features.filter((f) => !appRows.has(f.id)).map((f) => f.id);
  if (missingApp.length) throw new Error(`${APP_RECORD} has no row for ${missingApp.slice(0, 5).join(', ')}${missingApp.length > 5 ? ` and ${missingApp.length - 5} more` : ''}`);
  const groups = featureList.groups.map((g) => ({ ...g, items: featureList.features.filter((f) => f.group === g.id) })).filter((g) => g.items.length);
  // What School mode leaves out of the website: Cantonese, both languages, the playful levels,
  // the words file and every dim sum part, with their pages, list rows, links and search results.
  const SCHOOL_OFF = new Set(['language', 'funny-emoji', 'personal-vocabulary', 'vocabulary-drop-apply', 'vocabulary-unlock-boundary', 'agents-md-vocabulary-block', 'vocabulary-hash-lock', 'dim-sum', 'dim-sum-photo-source', 'dim-sum-code-names', 'release-dim-sum-photo']);
  const schoolAttr = (id) => (SCHOOL_OFF.has(id) ? ' data-school-hide' : '');
  const feats = groups.flatMap((g) => g.items.map((f) => ({ ...f, groupTitle: g.title, groupIcon: g.icon, board: boards.get(f.id), file: `features/${f.id}.html` })));
  const featById = new Map(feats.map((f) => [f.id, f]));
  const tally = Object.fromEntries(Object.keys(STATES).map((k) => [k, feats.filter((f) => f.state === k).length]));

  // captures
  const shotsDir = join(repo, 'docs', 'screenshots');
  const listed = JSON.parse(await readFile(join(here, 'src', 'screens.json'), 'utf8'));
  // Top-level captures plus the door monitor and its deployment assistant, which keep their own folders.
  // docs/screenshots/website holds this website's own captures and is shown in the README, not here.
  const SHOT_DIRS = ['', 'door-monitor/', 'door-monitor/assistant/'];
  const onDisk = [];
  for (const d of SHOT_DIRS) {
    let names = [];
    try { names = await readdir(join(shotsDir, d)); } catch { continue; }
    onDisk.push(...names.filter((f) => f.endsWith('.png')).sort().map((f) => d + f));
  }
  // screens.json gives titles, alt text and order. A capture that it does not list is still shown, so a new
  // picture from another change never breaks the website build.
  const known = new Map(listed.captures.map((c) => [c.file, c]));
  const order = [...listed.captures.map((c) => c.file).filter((f) => onDisk.includes(f)), ...onDisk.filter((f) => !known.has(f))];
  if (!order.length) throw new Error('docs/screenshots holds no capture');
  const fromName = (file) => {
    const words = file.replace(/^.*\//, '').replace(/\.png$/, '').split(/[-_]+/).filter(Boolean);
    const theme = words.includes('light') ? 'light' : words.includes('dark') ? 'dark' : '';
    const title = words.join(' ').replace(/^./, (c) => c.toUpperCase());
    return { file, title, surface: file.startsWith('door-monitor/assistant/') ? 'Deployment assistant' : file.startsWith('door-monitor/') ? 'Door monitor' : file.startsWith('build-assistant') ? 'Build assistant' : 'Desktop app', theme, alt: `Screen capture of the app: ${title}` };
  };
  // Small copies are kept in site/.cache by the capture's hash, so a build only shrinks new captures.
  const smallCopy = async (bytes) => {
    const id = createHash('sha256').update(bytes).digest('hex');
    const at = join(here, '.cache', 'thumbs', `${id}-480.png`);
    try { const png = await readFile(at); const d = pngSize(png); if (d.w && d.h) return { w: d.w, h: d.h, png }; } catch { /* not made yet */ }
    const th = thumbnail(bytes, 480);
    if (th) { try { await mkdir(dirname(at), { recursive: true }); await writeFile(at, th.png); } catch { /* the cache is only a speed-up */ } }
    return th;
  };
  const shots = [];
  for (const file of order) {
    const c = { ...fromName(file), ...(known.get(file) || {}) };
    const bytes = await readFile(join(shotsDir, file));
    const { w, h } = pngSize(bytes);
    if (!w || !h) throw new Error(`docs/screenshots/${file} is not a PNG picture`);
    // The Screens grid shows a small copy, so a phone does not hold every full capture in memory at once.
    const th = await smallCopy(bytes);
    const small = th ? { thumb: `thumbs/${file}`, tw: th.w, th: th.h, tpng: th.png } : { thumb: file, tw: w, th: h };
    shots.push({ ...c, w, h, ...small, meta: `${w} x ${h}${c.theme ? `, ${c.theme} theme` : ''}` });
  }
  const lead = shots.find((s) => s.file === listed.lead) || shots[0];
  const surfaces = [...new Set(shots.map((s) => s.surface))];

  // links inside rendered documents
  const docPage = new Map(ARTICLES.map((a) => [a.path, `docs/${a.slug}.html`]));
  for (const entry of WIKI_PAGES) {
    if (!docPage.has(entry.path)) throw new Error(`Missing web and PDF article for ${entry.path}`);
  }
  docPage.set('docs/README.md', 'docs.html');
  docPage.set('ROADMAP.md', 'roadmap.html');
  const linker = (fromPath, root) => (href, isImage) => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) {
      if (isImage) throw new Error(`${fromPath} loads a picture from another site: ${href}`);
      return { href, external: true };
    }
    if (href.startsWith('#')) return { href };
    const [target, hash = ''] = href.split('#');
    const abs = posix.normalize(posix.join(posix.dirname(fromPath), target)).replace(/\/$/, '');
    const tail = hash ? '#' + hash : '';
    const shot = /^docs\/screenshots\/((?:door-monitor\/(?:assistant\/)?)?[^/]+\.png)$/.exec(abs);
    if (shot) {
      // A picture in a document shows the small copy and opens the full capture, as on the Screens page.
      const sm = isImage && shots.find((x) => x.file === shot[1] && x.tpng);
      return sm ? { href: `${root}img/${sm.thumb}`, full: `${root}img/${shot[1]}` } : { href: `${root}img/${shot[1]}` };
    }
    if (isImage) throw new Error(`${fromPath} shows a picture the website does not ship: ${href}`);
    if (docPage.has(abs)) return { href: root + docPage.get(abs) + tail };
    if (docPage.has(abs + '/README.md')) return { href: root + docPage.get(abs + '/README.md') + tail };
    const isFile = /\.[a-z0-9]+$/i.test(abs);
    return { href: `${GH}/${isFile ? 'blob' : 'tree'}/main/${abs}${tail}`, external: true };
  };

  // The wording rules in AGENTS.md are locked by their SHA-256 (scripts/wording-lock.mjs). A change
  // without a lock update stops the build, so it cannot reach the website quietly.
  const wordingLock = opts.wordingLock || checkLock(repo);
  if (!wordingLock.ok) throw new Error(`Wording rules lock: ${wordingLock.reason}. Run node scripts/wording-lock.mjs for the fix.`);
  const articles = [];
  for (const a of ARTICLES) {
    const r = render(await read(a.path), linker(a.path, '../'));
    if (!r.title) throw new Error(`${a.path} has no title`);
    articles.push({ ...a, ...r, file: `docs/${a.slug}.html` });
  }

  // ---------------------------------------------------------------- the phone-size PDF edition
  // Every docs article and every feature article, from the same rendered text as these pages.
  const PDF_FILE = 'bambu-studio-glass-docs-mobile.pdf';
  // The wiki pages, made from the same files as the articles (site/wiki.mjs), offered as one ZIP.
  const WIKI_FILE = 'bambu-studio-glass-wiki.zip';
  const wikiFiles = wikiPages((pth) => (existsSync(join(repo, pth)) ? readFileSync(join(repo, pth), 'utf8') : null),
    (pth) => { try { return statSync(join(repo, pth)).isDirectory(); } catch { return false; } });
  const wikiZip = createRequire(import.meta.url)('./src/exports-core.js').zip(
    [...wikiFiles].filter(([n]) => n !== 'README.md').map(([name, data]) => ({ name: `wiki/${name}`, data })), new Date(builtAt));
  const wikiMade = WIKI_PAGES.filter((w) => wikiFiles.has(`${w.name}.md`));
  const pdfLink = (self) => (href) => {
    if (!href) return null;
    if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return { uri: href };
    if (href.startsWith('#')) return { dest: `sec.${self}.${href.slice(1)}` };
    const [path, hash = ''] = href.replace(/^(\.\.\/)+/, '').split('#');
    const art = /^docs\/([a-z0-9-]+)\.html$/.exec(path);
    if (art && articles.some((a) => a.slug === art[1])) return { dest: hash ? `sec.${art[1]}.${hash}` : `art.${art[1]}` };
    const ft = /^features\/([a-z0-9-]+)\.html$/.exec(path) || /^([a-z0-9-]+)\.html$/.exec(path);
    if (ft && featById.has(ft[1])) return { dest: `feat.${ft[1]}` };
    return { uri: SITE_URL + path + (hash ? `#${hash}` : '') };
  };
  const pdfParts = [
    { title: 'Docs', items: articles.map((a, n) => ({ kind: 'art', slug: a.slug, title: a.title, note: `Article ${n + 1} of ${articles.length}`, blocks: blocksFromHtml(a.html, pdfLink(a.slug)), next: articles[n + 1] ? { title: articles[n + 1].title, dest: `art.${articles[n + 1].slug}` } : null })) },
    ...groups.map((g) => ({
      title: `Features: ${g.title}`,
      items: g.items.map((f) => ({
        kind: 'feat', slug: f.id, title: f.title, note: `${g.title} · ${STATES[f.state].label}`,
        blocks: [
          { t: 'p', runs: [{ text: f.sum, font: 'B' }] },
          { t: 'h2', runs: [{ text: 'On this website' }] },
          { t: 'p', runs: [{ text: f.site || STATES[f.state].long }] },
          ...((p) => [['app', 'In the desktop app'], ['set', 'Settings'], ['wrong', 'When it goes wrong'], ['privacy', 'Privacy'], ['checked', 'How it was checked']].flatMap(([k, t]) => [{ t: 'h2', runs: [{ text: t }] }, { t: 'p', runs: [{ text: p[k] }] }]))(featureParts(f, appRows.get(f.id))),
          ...((f.rel || []).filter((r) => featById.has(r)).length ? [{ t: 'h2', runs: [{ text: 'Related' }] }, ...f.rel.filter((r) => featById.has(r)).map((r) => ({ t: 'li', mark: '\u2022', runs: [{ text: featById.get(r).title, font: 'H', link: { dest: `feat.${r}` } }] }))] : []),
          { t: 'p', runs: [{ text: 'On the website: ', font: 'H' }, { text: `${f.title}`, font: 'H', link: { uri: `${SITE_URL}features/${f.id}.html` } }] },
        ],
      })),
    })),
  ];
  // ---------------------------------------------------------------- single-file editions
  // The same articles and feature articles as one Markdown file and one HTML file (editions.mjs).
  const edSources = [
    ...await Promise.all(articles.map(async (a) => ({ path: a.path, anchor: `art-${a.slug}`, md: await read(a.path) }))),
    ...groups.flatMap((g) => g.items).filter((f) => existsSync(join(repo, FEATURE_DOCS, `${f.id}.md`)))
      .map((f) => ({ path: `${FEATURE_DOCS}/${f.id}.md`, anchor: `feat-${f.id}`, md: readFileSync(join(repo, FEATURE_DOCS, `${f.id}.md`), 'utf8') })),
  ];
  const editions = makeEditions(edSources, {
    gh: GH, site: SITE_URL, title: `${NAME}: the docs in one file`,
    sub: `Every article and every feature article of the website, version ${version}.`,
    made: `Made ${stamp(builtAt, 'hm')}${commit ? ` from commit ${commit.slice(0, 7)}` : ''}.`,
    toc: [{ title: 'Docs', items: articles.map((a) => ({ anchor: `art-${a.slug}`, title: a.title })) },
      ...groups.map((g) => ({ title: `Features: ${g.title}`, items: g.items.filter((f) => edSources.some((x) => x.anchor === `feat-${f.id}`)).map((f) => ({ anchor: `feat-${f.id}`, title: f.title })) }))],
    picture: (abs) => { const m = /^docs\/screenshots\/(.+\.png)$/.exec(abs); return m ? `${SITE_URL}img/${m[1]}` : /\.(png|jpe?g|gif|svg|webp)$/i.test(abs) ? `https://raw.githubusercontent.com/${REPO}/main/${abs}` : null; },
  });
  if (!editions.checks.ok) throw new Error(`Single-file editions: ${editions.checks.rows.filter(([, ok]) => !ok).map(([t]) => t).join('; ')}${editions.checks.mdRelative.length ? ` (${editions.checks.mdRelative[0].slice(0, 120)})` : ''}`);
  const pdf = makePdf({ title: NAME, sub: 'Docs and features, sized for a phone', version, built: stamp(builtAt, 'hm'), url: SITE_URL, parts: pdfParts });
  const pdfCheck = { ...checkPdf(pdf.bytes), bytes: pdf.bytes.length, file: PDF_FILE, items: pdfParts.reduce((n, p) => n + p.items.length, 0), partCount: pdfParts.length };
  pdfCheck.rows = [
    ['Phone page size, 360 × 780 pt', pdfCheck.size === `0 0 ${PDF_PAGE.w} ${PDF_PAGE.h}`],
    ['Table of contents taps through', pdfCheck.contentsLinks === pdfCheck.items],
    [`Every one of its ${pdfCheck.internal} links inside the file lands on a page`, pdfCheck.landed === pdfCheck.internal],
    [`${articles.length} articles and ${feats.length} feature articles match the source`, pdfCheck.articles === articles.length && pdfCheck.features === feats.length],
    ['A bookmark for every part and article', pdfCheck.outline === pdfCheck.items + pdfCheck.partCount],
  ];
  pdfCheck.rows.push(['Every page opens, with nothing cut off the file', pdfCheck.ok]);
  if (!pdfCheck.rows.every((r) => r[1])) throw new Error('The PDF edition failed a check: ' + pdfCheck.rows.filter((r) => !r[1]).map((r) => r[0]).join('; '));

  // ---------------------------------------------------------------- shared page parts
  const shortCommit = commit ? commit.slice(0, 7) : '';
  const commitLink = (root) => (commit ? `<a href="${GH}/commit/${commit}" rel="noopener"><code>${shortCommit}</code></a>` : 'unknown');
  const provLine = () => `Version ${esc(version)} · Updated <time datetime="${esc(builtAt)}" data-local>${esc(stamp(builtAt))}</time> · Commit ${commitLink()}`;

  const searchBox = (label, placeholder, cls = '') => `<div class="search needs-js${cls ? ' ' + cls : ''}" role="search">
  <div class="filter"><label class="field">${icon('search', 's')}<span class="vh">${esc(label)}</span><input type="search" placeholder="${esc(placeholder)}" autocomplete="off" spellcheck="false"></label>
  <button type="button" class="rx" aria-pressed="false" aria-label="Search with a pattern (regular expression)" title="Search with a pattern">${icon('regex')}</button></div>
  <div class="rxhelp" hidden></div>
</div>`;
  const combo = (label, options) => `<div class="combo needs-js">
  <button type="button" class="combo-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(label)}">${icon(options[0].icon || 'filter', 's')}<span>${esc(options[0].label)}</span>${icon('chev')}</button>
  <div class="pop" hidden>
    ${searchBox(`Filter ${label.toLowerCase()} options`, 'Filter options')}
    <div class="opts" role="listbox" aria-label="${esc(label)}">${options.map((o, n) => `<button type="button" role="option" aria-selected="${n === 0}" data-value="${esc(o.value)}" data-label="${esc(o.label)}" data-icon="${o.icon || 'filter'}">${icon(o.icon || 'filter', 's')}<span>${esc(o.label)}</span>${icon('check', 's tick')}</button>`).join('')}</div>
    <p class="empty" hidden>No option matches.</p>
  </div>
</div>`;
  // Select many on a list page: a Select button and an Export button for the head, and the bar
  // that shows while rows are picked. lists.js runs them; the rows carry data-id and data-x.
  const pickTools = () => `<button type="button" class="btn text needs-js" data-pick-toggle aria-pressed="false">${icon('selectall', 's')}<span>Select</span></button><button type="button" class="btn text needs-js" data-pick-all>${icon('download', 's')}<span>Export the list</span></button>`;
  const pickBar = () => `<aside class="selbar pickbar" data-selbar aria-label="Selected rows" hidden><strong data-sel-line role="status">0 selected</strong>
  <span class="pickrow"><span class="selacts"><button type="button" class="btn tone" data-pick-act="export">${icon('download', 's')}<span>Export</span></button><button type="button" class="btn text" data-pick-act="links">${icon('link', 's')}<span>Copy links</span></button><button type="button" class="btn text" data-pick-act="md">${icon('copy', 's')}<span>Copy as Markdown</span></button></span><span class="selscope"><button type="button" class="btn text" data-sel="page">${icon('selectall', 's')}<span>Select every one shown</span></button><button type="button" class="btn text" data-sel="all" hidden>${icon('doneall', 's')}<span>Select every match</span></button><button type="button" class="btn text" data-sel="invert">${icon('swap', 's')}<span>Invert</span></button><button type="button" class="btn text" data-sel="none">${icon('x', 's')}<span>Select none</span></button></span></span></aside>`;
  const xdata = (o) => ` data-x="${esc(JSON.stringify(o))}"`;
  const head = (title, sub, tools = '', tag = 'h1') => `<header class="head"><div><${tag} class="ttl">${esc(title)}</${tag}><p>${sub}</p></div>${tools ? `<div class="tools">${tools}</div>` : ''}</header>`;

  // A page opened inside a preview window (an iframe marked data-preview, as on the Website as a
  // desktop app page) keeps every storage write in memory, so it never adds tabs, history or
  // settings to the visitor's own website.
  const INLINE_HEAD = "(function(){try{var fe=window.frameElement;if(fe&&fe.hasAttribute('data-preview')){var W=new WeakMap(),P=Storage.prototype,g=P.getItem,mm=function(o){var x=W.get(o);if(!x){x=new Map();W.set(o,x)}return x};P.setItem=function(k,v){mm(this).set(String(k),String(v))};P.removeItem=function(k){mm(this).set(String(k),null)};P.clear=function(){};P.getItem=function(k){var x=mm(this);k=String(k);return x.has(k)?x.get(k):g.call(this,k)};document.documentElement.dataset.preview='true'}}catch(e){}var d=document.documentElement,s={};try{s=JSON.parse(localStorage.getItem('bsg-site-settings')||'{}')||{}}catch(e){}var m=function(q){return window.matchMedia&&matchMedia(q).matches};var t=s.theme||'device';d.dataset.theme=t==='device'?(m('(prefers-color-scheme: light)')?'light':'dark'):t;d.dataset.accent=s.accent||'charge';var o=s.motion||'device';d.dataset.motion=o==='device'?(m('(prefers-reduced-motion: reduce)')?'reduced':'full'):o;d.dataset.glass=s.glass||'regular';d.dataset.text=s.text||'regular';d.dataset.links=s.links==='underline'?'underline':'auto';d.dataset.focus=s.focus==='strong'?'strong':'regular';var V=/^(--[a-z0-9-]+:(#[0-9a-f]{6}|[0-9]{1,3},[0-9]{1,3},[0-9]{1,3});?){4,12}$/;if(s.accent==='own'&&s.own&&typeof s.own[d.dataset.theme]==='string'&&V.test(s.own[d.dataset.theme]))d.style.cssText=s.own[d.dataset.theme];var f=function(){d.classList.add('nojs')};window.addEventListener('error',function(e){if(!e.filename||/\\/(site|tools|prefs|prefs-core|record|activity|exports-core|convert-core|controls|controls-core|qr-core|qr-read|types-core|draw-core|webapp-core|requests-core|installer-core|workspace-core|workspace|lists|offline|livechart)\\.js/.test(e.filename))f()});setTimeout(function(){if(!window.BSG||!window.BSG.ready)f()},3000)})()";

  const pages = [];
  const page = ({ file, title, desc, active, body, after = '', absolute = '', scripts = [], school = false }) => {
    const depth = file.split('/').length - 1;
    // The 404 page is served at any address, so its links start at the site's own path.
    const root = absolute || '../'.repeat(depth);
    const full = title === NAME ? `${NAME}: a Windows desktop app in the making` : `${title} · ${NAME}`;
    const nav = (cls) => NAV.map((n) => `<a class="${cls}" href="${root}${n.file}"${n.id === active ? ' aria-current="page"' : ''}>${icon(n.icon)}<span>${n.label}</span></a>`).join('\n      ');
    const bar = ['home', 'screens', 'roadmap', 'download'].map((id) => NAV.find((n) => n.id === id))
      .map((n) => `<a href="${root}${n.file}"${n.id === active ? ' aria-current="page"' : ''}>${icon(n.icon)}<span>${n.label}</span></a>`).join('');
    const html = `<!doctype html>
<html lang="en" data-theme="dark" data-accent="green" data-motion="full" data-glass="regular" data-text="regular" data-root="${root}" data-build="${buildId}" data-gh="${GH}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(full)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="color-scheme" content="dark light">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${NAME}">
<meta property="og:title" content="${esc(full)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${SITE_URL}${file === 'index.html' ? '' : file}">
<meta property="og:image" content="${SITE_URL}img/${esc(lead.file)}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="${lead.w}">
<meta property="og:image:height" content="${lead.h}">
<meta property="og:image:alt" content="${esc(lead.alt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(full)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${SITE_URL}img/${esc(lead.file)}">
<meta name="twitter:image:alt" content="${esc(lead.alt)}">
<meta name="theme-color" content="#090b11" media="(prefers-color-scheme: dark)">
<meta name="theme-color" content="#eef1f7" media="(prefers-color-scheme: light)">
<link rel="icon" href="${root}favicon.svg" type="image/svg+xml">
<link rel="preload" href="${root}fonts/inter-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${root}site.css?v=${assetV}">
<script>${INLINE_HEAD}</script>
<script src="${root}icons.js?v=${assetV}" defer></script>
<script src="${root}search-index.js?v=${assetV}" defer></script>
<script src="${root}record.js?v=${assetV}" defer></script>
<script src="${root}site.js?v=${assetV}" defer></script>
<script src="${root}words.js?v=${assetV}" defer></script>
<script src="${root}prefs-core.js?v=${assetV}" defer></script>
<script src="${root}prefs.js?v=${assetV}" defer></script>
<script src="${root}profile-core.js?v=${assetV}" defer></script>
<script src="${root}profile.js?v=${assetV}" defer></script>
<script src="${root}controls-core.js?v=${assetV}" defer></script>
<script src="${root}qr-core.js?v=${assetV}" defer></script>
<script src="${root}controls.js?v=${assetV}" defer></script>
${scripts.map((s) => `<script src="${root}${s}?v=${assetV}" defer></script>\n`).join('')}</head>
<body${school ? ' data-school-page' : ''}>
<a class="skip" href="#main">Skip to the page</a>
<div class="aurora" aria-hidden="true"><span class="o1"></span><span class="o2"></span><span class="o3"></span><span class="o4"></span><i class="speed"></i></div>
<div class="app">
  <nav class="rail glass" aria-label="Pages">
    <a class="brandrow" href="${root}index.html"><span class="logo" aria-hidden="true"></span><span class="brand">Bambu Studio<br>Glass</span></a>
      ${nav('tab')}
    <span class="grow"></span>
    <div class="prov">
      <span class="lbl">This website</span>
      <span class="cap">Version ${esc(version)}</span>
      <span class="cap">Updated <time datetime="${esc(builtAt)}" data-local>${esc(stamp(builtAt))}</time></span>
      <span class="cap">Commit ${commitLink()}</span>
    </div>
  </nav>
  <div class="col">
    <div class="top">
      <button type="button" class="pill glass needs-js" data-open-palette aria-haspopup="dialog">${icon('search', 's')}<span>Search this website</span><kbd class="hide-s">Ctrl+Shift+F</kbd></button>
      <span class="grow"></span>
      <a class="ibtn glass" href="${GH}" rel="noopener" aria-label="The repository on GitHub" title="The repository on GitHub">${icon('code')}</a>
      <button type="button" class="ibtn glass needs-js" data-a11y-open data-settings="${root}settings.html" aria-haspopup="dialog" aria-expanded="false" aria-controls="a11y" aria-label="Accessibility" title="Accessibility (Alt+Shift+U)">${icon('a11y')}</button>
      <a class="ibtn glass bell" data-bell href="${root}activity.html" aria-label="Activity: notifications and history" title="Activity"${active === 'activity' ? ' aria-current="page"' : ''}>${icon('bell')}<span class="badge" hidden></span></a>
      <a class="ibtn glass" href="${root}settings.html" aria-label="Settings" title="Settings">${icon('gear')}</a>
    </div>
    <main id="main" tabindex="-1">
${body}
    </main>
    <footer class="foot cap">
      <span>A website about the app. The app itself runs on Windows; nothing here is the app.</span>
      <span>${provLine()}</span>
      <span>${NAV.map((n) => `<a href="${root}${n.file}">${n.label}</a>`).join(' · ')} · <a href="${root}activity.html">Activity</a> · <a href="${root}workspace.html">Workspace</a> · <a href="${root}status.html">Status</a> · <a href="${GH}" rel="noopener">GitHub</a></span>
    </footer>
  </div>
</div>
<nav class="tabbar glass" aria-label="Pages">${bar}<button type="button" class="needs-js" data-open-more aria-haspopup="dialog">${icon('menu')}<span>More</span></button></nav>
<dialog id="more" aria-label="More pages">
  <div class="dhead"><strong tabindex="-1" autofocus>More</strong><button type="button" class="ibtn" data-close aria-label="Close">${icon('x')}</button></div>
  ${NAV.map((n) => `<a href="${root}${n.file}"${n.id === active ? ' aria-current="page"' : ''}>${icon(n.icon)}<span>${n.label}</span></a>`).join('\n  ')}
  <a href="${root}activity.html"${active === 'activity' ? ' aria-current="page"' : ''}>${icon('bell')}<span>Activity</span></a>
  <a href="${root}status.html"${active === 'status' ? ' aria-current="page"' : ''}>${icon('verified')}<span>Status</span></a>
  <a href="${GH}" rel="noopener">${icon('code')}<span>The repository on GitHub</span></a>
</dialog>
<dialog id="palette" aria-label="Search this website">
  <div class="dhead"><strong>Search this website</strong><kbd>Esc</kbd><button type="button" class="ibtn" data-close aria-label="Close">${icon('x')}</button></div>
  ${searchBox('Search pages, screens, articles, features, the roadmap and the move map', 'Search everything here')}
  <div class="results" role="listbox" aria-label="Results"></div>
  <div class="dfoot"><span class="count" role="status"></span><kbd>↑</kbd><kbd>↓</kbd><span class="cap">move</span><kbd>Enter</kbd><span class="cap">open</span></div>
</dialog>
${after}
</body>
</html>
`;
    pages.push({ file, html });
  };

  const sbar = () => `<span class="sbar" role="img" aria-label="${Object.keys(STATES).map((k) => `${tally[k]} ${STATES[k].label.toLowerCase()}`).join(', ')}">${Object.keys(STATES).map((k) => `<span class="b-${k}" style="width:${((tally[k] / feats.length) * 100).toFixed(2)}%"></span>`).join('')}</span>`;
  const stateChip = (k) => `<span class="chip ${STATES[k].chip}">${icon(STATES[k].icon, 's')}${STATES[k].label}</span>`;

  // ---------------------------------------------------------------- Home
  const pct = Math.round((roadmap.done / roadmap.total) * 100);
  const relChip = release.state === 'checked'
    ? `<span class="chip ok">${icon('check', 's')}Release ${esc(release.tag)} checked</span>`
    : release.state === 'none' ? `<span class="chip mute">${icon('info', 's')}No release to download yet</span>`
    : `<span class="chip warn">${icon('warn', 's')}The release check failed, so no download is offered</span>`;
  const comingChip = release.building ? ` <a class="chip acc coming-chip" href="download.html#coming">${icon('download', 's')}A newer build is being made<span class="cap">${release.building.left !== null ? `, about ${esc(spell(release.building.left))} left` : ''}</span></a>` : '';
  const tile = (href, ic, title, text, chip) => `<a class="card tile" href="${href}"><span class="ico">${icon(ic)}</span><strong>${title}</strong><span class="t">${text}</span><span class="chip acc">${chip}</span></a>`;
  // The Home page sells the app, but every claim beside a picture says how far it is proved.
  const byFile = (f) => shots.find((s) => s.file === f);
  const pic = (s, cls = '') => `<img${cls ? ` class="${cls}"` : ''} src="img/${esc(s.file)}" width="${s.w}" height="${s.h}" alt="${esc(s.alt)}" loading="lazy" decoding="async">`;
  const heroBack = byFile('preview-native-cube.png') || byFile('preview-sliced.png'), heroFront = byFile('prepare-h2c-overview.png') || lead;
  const SHOWCASE = [
    ['prepare-h2c-overview.png', 'Prepare', 'Work with every plate in one view', 'Keep separate project tabs, arrange up to 36 plates and see which parts fit each H2C nozzle. Use a pencil above the grid to rename a plate.', 'ok', 'Four plates shown', 'docs/workspace-tabs.html'],
    ['preview-native-cube.png', 'Preview', 'See every layer before it prints', 'Move through the slice by layer, inspect each line type and review the estimated time and Ink use.', 'ok', '100 layers shown', 'screens.html'],
    ['send-quick-add.png', 'Printers', 'Add a printer while reviewing a job', 'Open Quick add next to the printer list. Saving the new connection keeps the draft open so you can check the options before sending.', 'warn', 'No physical print required', 'docs/h2c-and-quick-add.html'],
    ['send-super-express.png', 'Print preparation', 'Choose the startup routine before slicing', 'The reviewed A1 0.4 mm preset supports Super Express. Check which routines the slice keeps or skips before sending it.', 'ok', 'Profile dependent', 'docs/plate-settings.html'],
  ].filter(([f]) => byFile(f));
  const docHref = (h) => (pages.some((p) => p.file === h) || ARTICLES.some((a) => `docs/${a.slug}.html` === h) ? h : 'docs.html');
  const show = ([f, kick, title, text, tone, chip, href], n) => `<section class="card show reveal${n % 2 ? ' flip' : ''}">
  <figure class="float"><a href="${docHref(href)}" tabindex="-1">${pic(byFile(f))}</a><span class="scan" aria-hidden="true"></span></figure>
  <div class="words"><span class="kick">${kick}</span><h2>${title}</h2><p>${text}</p><span class="chip ${tone}">${icon(tone === 'ok' ? 'check' : 'info', 's')}${chip}</span></div>
</section>`;
  const proof = (n, label, line) => `<div><strong data-count-to="${n}">${n}</strong><span class="pl">${label}</span><span class="cap">${line}</span></div>`;
  const why = (ic, title, text) => `<div class="card why reveal"><span class="ico halo" aria-hidden="true">${icon(ic)}</span><strong>${title}</strong><span class="t">${text}</span></div>`;
  const trust = (t) => `<li>${icon('check', 's')}${t}</li>`;
  const CTA2 = `<a class="btn tone" href="features.html">${icon('spark', 's')}<span>See what it does</span></a>`;
  page({
    file: 'index.html', title: NAME, active: 'home',
    desc: 'Slice, send and watch every print from one glass window: Bambu Studio rebuilt as a Windows desktop app. Work in progress, with real captures, the roadmap and what is left.',
    body: `<section class="card hero mk">
  <span class="mkglow" aria-hidden="true"></span>
  <div class="words">
    <div class="chips"><span class="chip acc">${icon('spark', 's')}Free and open source</span><span class="chip">${icon('windows', 's')}For Windows</span><span class="chip warn">${icon('info', 's')}Work in progress</span></div>
    <h1>Slice, send and watch every print from one glass window</h1>
    <p class="lead">Bambu Studio Glass is Bambu Studio rebuilt as a Windows desktop app: a modern glass interface, the real slicing engine, and your printers on your own network.</p>
    <div class="ctas">${release.state === 'checked' ? `<a class="btn fill" href="download.html">${icon('download', 's')}<span>Download for Windows</span></a>` : `<a class="btn fill" href="screens.html">${icon('eye', 's')}<span>See the screens</span></a>`}${CTA2}</div>
    <ul class="trust">${trust('No usage statistics')}${trust('Your printers, your network')}${trust('Every picture is a real capture')}</ul>
    <div>${relChip}${comingChip}</div>
    <p class="cap">${provLine()}</p>
  </div>
  <div class="stack" aria-label="Real captures of the app">
    <span class="ring" aria-hidden="true"></span>
    ${heroBack ? `<figure class="back tilt2">${pic(heroBack)}</figure>` : ''}
    <figure class="front tilt">${pic(heroFront)}<span class="scan" aria-hidden="true"></span></figure>
    <span class="chip bob f1">${icon('clock', 's')}Print time 28 min</span>
    <span class="chip bob f2 acc">${icon('printer', 's')}Workshop X1C at 42%</span>
  </div>
</section>
<section class="card proof reveal" aria-label="The project in numbers">
  ${proof(roadmap.done, 'roadmap items built', `Ticked only once built and checked, out of ${roadmap.total}.`)}
  ${proof(tally.here, 'features you can try here', `Of ${feats.length} listed. The Features page says which.`)}
  ${proof(shots.length, 'real captures', 'Taken from the running app. No mockups.')}
  ${proof(stages.length, 'stages to move', 'Bambu Studio moves in, smallest stage first.')}
</section>
${SHOWCASE.map(show).join('\n')}
<div class="whys">
  ${why('palette', 'Modern glass, everywhere', 'Material Design 3 with glass surfaces, light and dark themes, your own accent colour and motion you can turn down.')}
  ${why('shield', 'Private by default', 'No usage statistics. Bambu Lab\'s network plugin is fetched only if you choose it and agree to its terms.')}
  ${why('checklist', 'Honest about the state', 'Every roadmap tick means built and checked. Anything not proved yet says so, right next to it.')}
</div>
<h2 class="mkh reveal">Where it stands today</h2>
<div class="duo">
  <a class="card reveal" href="roadmap.html">
    <span class="lbl">Roadmap</span>
    <strong><span data-count-to="${roadmap.done}">${roadmap.done}</span> of ${roadmap.total} items built and checked</strong>
    <span class="bar flow" role="img" aria-label="${pct} percent of the roadmap is built"><span style="width:${pct}%"></span></span>
    <span class="cap">${roadmap.total - roadmap.done} items are not done or not proved yet. The roadmap says which.</span>
  </a>
  <a class="card reveal" href="move-map.html">
    <span class="lbl">Move map</span>
    <strong>${stages.length} stages, smallest first</strong>
    <span class="dots" aria-hidden="true">${stages.map((s, n) => `<span${n === 0 ? ' class="on halo"' : ''}>${s.n}</span>`).join('')}</span>
    <span class="cap">Stage 1: ${esc(stages[0].title)}</span>
  </a>
</div>
<a class="card reveal fband" href="features.html">
  <span class="lbl">Features</span>
  <strong><span data-count-to="${tally.here}">${tally.here}</span> of ${feats.length} listed features work on this website</strong>
  ${sbar()}
  <span class="cap">${tally.part} work in part, ${tally.todo} are not built here yet, and ${tally.article} are described only. The list says which, and never claims more than that.</span>
</a>
<section class="card cta-band reveal">
  <div class="words"><h2>Ready when you are</h2><p>${release.state === 'checked' ? 'Try the newest checked release, or build it yourself from the repository with one command.' : 'There is no checked release to download yet. You can build it yourself from the repository with one command.'}</p></div>
  <div class="ctas">${release.state === 'checked' ? `<a class="btn fill" href="download.html">${icon('download', 's')}<span>Download for Windows</span></a>` : ''}<a class="btn tone" href="${docHref('docs/building.html')}">${icon('build', 's')}<span>Build it yourself</span></a></div>
</section>`,
  });

  // ---------------------------------------------------------------- Screens
  // One capture per page: the list holds only words, so a phone never decodes more than the one
  // picture it is looking at. Each screen page has previous, next and the same searchable list.
  const shotPage = (s) => `screens/${s.file.replace(/\.png$/, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase()}.html`;
  shots.forEach((s) => { s.page = shotPage(s); });
  // Captures that have a design board to compare with (see Board and build below).
  const boardFor = new Map(JSON.parse(await readFile(join(here, 'src', 'parity.json'), 'utf8')).items.filter((it) => it.capture).map((it) => [it.capture, `boards/${it.picture.replace(/\.png$/, '')}.html`]));
  if (new Set(shots.map((s) => s.page)).size !== shots.length) throw new Error('two captures would share one screen page');
  const shotRow = (s, root, cur) => `<a class="frow" href="${root}${s.page}" data-id="${esc(s.page.replace(/^screens\//, '').replace(/\.html$/, ''))}"${xdata({ title: s.title, surface: s.surface, size: s.meta, url: root + s.page, picture: `${root}img/${s.file}` })} data-item data-group="${esc(s.surface)}" data-text="${esc(`${s.title} ${s.surface} ${s.meta}`)}"${cur ? ' aria-current="page"' : ''}>${icon('image')}<span class="w"><strong>${esc(s.title)}</strong><span>${esc(s.meta)}</span></span>${icon('right')}</a>`;
  const shotList = (root, cur) => surfaces.map((sf) => `    <section class="card fsec" data-hide-empty aria-labelledby="sf-${esc(sf.replace(/\W+/g, '-').toLowerCase())}">
      <header><span class="ico" aria-hidden="true">${icon('image')}</span><h2 id="sf-${esc(sf.replace(/\W+/g, '-').toLowerCase())}">${esc(sf)}</h2><span class="chip mute">${shots.filter((s) => s.surface === sf).length} screens</span></header>
${shots.filter((s) => s.surface === sf).map((s) => `      ${shotRow(s, root, s === cur)}`).join('\n')}
    </section>`).join('\n');
  const surfaceCombo = () => combo('Surface', [{ value: '', label: 'Every surface', icon: 'layers' }, ...surfaces.map((sf) => ({ value: sf, label: sf, icon: 'image' }))]);
  // ---------------------------------------------------------------- Recording
  // A film of the built app at a known commit, made by tools/recording/record.mjs. The page says
  // how it was made and whether the app has changed since, so the film never stands for more than it is.
  const recording = opts.recording === undefined ? readRecording(repo) : opts.recording;
  if (recording) {
    const changed = recording.dirty ? true : (opts.recordingChanged !== undefined ? opts.recordingChanged : appChangedSince(repo, recording.commit));
    const short = recording.commit.slice(0, 7);
    const commitUrl = `https://github.com/${REPO}/commit/${recording.commit}`;
    const fresh = changed === false ? 'The app has not changed since that commit, so the film shows it as it is now.'
      : changed === true ? 'The app has changed since that commit, so parts of it may look different now. The captures on the Screens pages are newer.'
        : 'This build could not tell whether the app has changed since that commit.';
    const SHOWS = ['First start: region, terms, printers and network', 'Home and Preview before a project', 'A project with its plates, parts, files and versions', 'Prepare: settings, the full settings list and Process settings', 'Ink slots and Melodies', 'Slicing, the slice places and one place failing on purpose', 'Preview with line types and speeds', 'Device with a printer connected'];
    page({
      file: 'recording.html', title: 'Recording', active: 'screens',
      desc: `A ${filmLength(recording.seconds)} film of the built desktop app at commit ${short}, with how it was made.`,
      body: `${head('Recording', `A film of the built desktop app, made at commit <a href="${esc(commitUrl)}"><code>${short}</code></a> on ${esc(stamp(recording.recordedAt, 'hm'))}. Nothing in it is a mockup.`)}
<section class="card recfilm reveal" data-recording data-commit="${esc(recording.commit)}" data-changed="${changed === null ? 'unknown' : changed}">
  <video controls preload="none" playsinline width="${recording.width}" height="${recording.height}" poster="img/recording/${esc(recording.poster)}" src="img/recording/${esc(recording.file)}" aria-label="Film of the desktop app, ${esc(filmLength(recording.seconds))}, no sound"></video>
  <div class="recmeta">
    <span class="chip">${icon('timer', 's')}<span>${esc(filmLength(recording.seconds))}</span></span>
    <span class="chip">${icon('image', 's')}<span>${recording.width} by ${recording.height}</span></span>
    <span class="chip">${icon('download', 's')}<span>${esc(bytes(recording.bytes))}, WebM, no sound</span></span>
    <span class="chip ${changed === false ? 'ok' : 'mute'}">${icon(changed === false ? 'check' : 'info', 's')}<span>${changed === false ? 'Matches the app now' : changed === true ? 'App changed since' : 'Not compared'}</span></span>
  </div>
  <p class="cap">${esc(fresh)}</p>
  <div class="ctas"><a class="btn fill" href="img/recording/${esc(recording.file)}" download>${icon('download', 's')}<span>Download the film</span></a><a class="btn tone" href="screens.html">${icon('eye', 's')}<span>See the screens</span></a></div>
</section>
<div class="recgrid">
<section class="card reveal">
  <h2>What it shows</h2>
  <ol class="recshows">
${SHOWS.map((x) => `    <li>${esc(x)}</li>`).join('\n')}
  </ol>
</section>
<section class="card reveal">
  <h2>How it was made</h2>
  <p>The app was run from its source on Linux, inside a virtual screen with software drawing, by <code>tools/recording/record.mjs</code>. It clicks through the same steps that take the screen captures and films the screen at 15 frames a second.</p>
  <p>The printer, the cloud and GitHub are stand-ins that answer like the real ones, and slicing uses the small engine built from this repository. The Windows installer was not used, so the window frame and fonts can differ a little from Windows.</p>
  <p>Anyone can make it again with <code>node tools/recording/record.mjs</code> on Linux.</p>
</section>
</div>`,
    });
  }
  page({
    file: 'screens.html', title: 'Screens', active: 'screens', scripts: ['exports-core.js', 'activity.js', 'lists.js'],
    desc: `${shots.length} real screen captures of the desktop app, the build assistant, the door monitor and its deployment assistant, one per page. Nothing on these pages is a mockup.`,
    body: `<div data-scope data-noun="screens" data-pick="screens">
${head('Screens', 'Real captures of the built app, the build assistant, the door monitor and its deployment assistant, one screen per page. Pick a screen to see it. Nothing here is a mockup.',
      searchBox('Search screens', 'Search screens') + surfaceCombo() + pickTools())}
${pickBar()}
<div class="feat shotlist">
  <div class="fsecs" data-pick-list>
    <p class="count" data-count role="status">${shots.length} screens</p>
    <a class="btn fill" href="${lead.page}">${icon('eye', 's')}<span>Start with ${esc(lead.title)}</span></a>
    <a class="btn tone" href="boards.html">${icon('swap', 's')}<span>Compare with the design boards</span></a>
${recording ? `    <a class="btn tone" href="recording.html">${icon('play', 's')}<span>Watch the recording</span></a>\n` : ''}${shotList('', null)}
    <p class="empty" data-empty hidden>No screen matches. Clear the search or pick "Every surface".</p>
  </div>
</div>
</div>`,
  });
  shots.forEach((s, n) => {
    const prev = shots[(n - 1 + shots.length) % shots.length];
    const next = shots[(n + 1) % shots.length];
    page({
      file: s.page, title: s.title, active: 'screens',
      desc: `${s.alt}. ${s.surface}, ${s.meta}. Screen ${n + 1} of ${shots.length}.`.slice(0, 220),
      body: `${head('Screens', 'One real capture per page. Use previous and next, the arrow keys, or pick another screen from the list.', '', 'p')}
<div class="docs rev shotview" data-screen-nav>
  <article class="card reader">
    <span class="lbl">Screen ${n + 1} of ${shots.length} · ${esc(s.surface)}</span>
    <h1>${esc(s.title)}</h1>
    <div class="shotnav"><a class="btn tone" href="../${prev.page}" rel="prev" data-key-prev>${icon('left', 's')}<span>Previous</span></a><a class="btn text" href="../screens.html">${icon('list', 's')}<span>All screens</span></a><a class="btn fill" href="../${next.page}" rel="next" data-key-next><span>Next</span>${icon('right', 's')}</a></div>
    <figure class="oneshot">
      <a href="../img/${esc(s.file)}" title="Open the capture at full size"><img src="../img/${esc(s.file)}" width="${s.w}" height="${s.h}" alt="${esc(s.alt)}" decoding="async" fetchpriority="high"></a>
      <figcaption class="cap">${esc(s.meta)}. Press the picture to open it at full size.</figcaption>
    </figure>
${boardFor.has(s.file) ? `    <a class="btn tone" href="../${boardFor.get(s.file)}">${icon('swap', 's')}<span>Compare with its design board</span></a>\n` : ''}    <p class="cap">Next: <a href="../${next.page}">${esc(next.title)}</a></p>
  </article>
  <nav class="card alist" aria-label="Every screen" data-scope data-noun="screens">
    <div class="head" style="display:block">${searchBox('Search screens', 'Search screens')}</div>
    ${shots.map((x) => `<a href="../${x.page}" data-item data-text="${esc(`${x.title} ${x.surface} ${x.meta}`)}"${x === s ? ' aria-current="page"' : ''}><strong>${esc(x.title)}</strong><span>${esc(x.surface)}</span></a>`).join('\n    ')}
    <p class="empty" data-empty hidden>No screen matches this search.</p>
  </nav>
</div>`,
    });
  });

  // ---------------------------------------------------------------- Board and build
  // Each screen board of design/screen-map/screens, drawn by board-shots.cjs, beside the real
  // capture of the same screen. One board per page, so a phone holds at most two pictures.
  const parity = JSON.parse(await readFile(join(here, 'src', 'parity.json'), 'utf8'));
  for (const it of parity.items) {
    it.page = `boards/${it.picture.replace(/\.png$/, '')}.html`;
    it.shot = it.capture ? shots.find((s) => s.file === it.capture) : null;
    if (it.capture && !it.shot) throw new Error(`parity.json pairs ${it.board} with ${it.capture}, which is not on the Screens list`);
    if (!existsSync(join(repo, 'docs', 'boards', it.picture))) throw new Error(`docs/boards/${it.picture} is missing: run site/board-shots.cjs`);
  }
  const built = parity.items.filter((it) => it.shot);
  const screenBoards = parity.items.filter((it) => it.kind !== 'feature');
  const featureBoards = parity.items.filter((it) => it.kind === 'feature');
  const avg = (k) => Math.round(built.reduce((n, it) => n + it[k], 0) / (built.length || 1));
  const matchWord = (it) => !it.shot ? 'Not built yet' : `Colour ${it.colour}% · layout ${it.layout}%`;
  const meter = (label, v, note) => `<div class="pmeter"><span class="pml">${esc(label)}</span><strong>${v}%</strong><span class="bar flow" role="img" aria-label="${esc(label)} ${v} percent"><span style="width:${v}%"></span></span><span class="cap">${esc(note)}</span></div>`;
  const boardRow = (it, root, cur) => `<a class="frow" href="${root}${it.page}" data-item data-text="${esc(`${it.title} ${it.board} ${matchWord(it)}`)}"${cur ? ' aria-current="page"' : ''}>${icon(it.shot ? 'swap' : 'palette')}<span class="w"><strong>${esc(it.title)}</strong><span>${esc(matchWord(it))}</span></span>${icon('right')}</a>`;
  const BOARD_NOTE = 'The board is drawn from its file in the repository with motion off and the system font in place of its web fonts. Its sample data is invented, so the two never match word for word.';
  page({
    file: 'boards.html', title: 'Board and build', active: 'screens', scripts: ['lists.js'],
    desc: `${screenBoards.length} screen boards and ${featureBoards.length} feature boards beside the real captures of the built app: ${built.length} built, average colour match ${avg('colour')}%, layout match ${avg('layout')}%.`,
    body: `<div data-scope data-noun="screens">
${head('Board and build', `Each screen as it was designed, beside the same screen as it is built. Pick one to compare them with a slider. ${esc(BOARD_NOTE)}`, searchBox('Search boards', 'Search boards'))}
<section class="card pscore reveal">
  ${meter('Colour match, average', avg('colour'), 'How close the colours of the two pictures are, square by square.')}
  ${meter('Layout match, average', avg('layout'), 'How well the edges of panels, text and buttons line up.')}
  <span class="cap rupdated">${icon('history', 's')}<span>Measured <time datetime="${esc(parity.checked)}" data-local>${esc(stamp(parity.checked, 'hm'))}</time> by site/board-shots.cjs</span></span>
</section>
<div class="feat shotlist">
  <div class="fsecs">
    <p class="count" data-count role="status">${parity.items.length} boards</p>
    <section class="card fsec" data-hide-empty aria-labelledby="bb-all">
      <header><span class="ico" aria-hidden="true">${icon('palette')}</span><h2 id="bb-all">Screen boards</h2><span class="chip mute">${screenBoards.filter((it) => it.shot).length} of ${screenBoards.length} built</span></header>
${screenBoards.map((it) => `      ${boardRow(it, '', false)}`).join('\n')}
    </section>
    <section class="card fsec" data-hide-empty aria-labelledby="bb-feat">
      <header><span class="ico" aria-hidden="true">${icon('spark')}</span><h2 id="bb-feat">Feature boards</h2><span class="chip mute">${featureBoards.length} built in the desktop app</span></header>
      <p class="cap">Boards for one feature each, beside the desktop app screen that shows that feature now.</p>
${featureBoards.map((it) => `      ${boardRow(it, '', false)}`).join('\n')}
    </section>
    <p class="empty" data-empty hidden>No board matches this search.</p>
  </div>
</div>
</div>`,
  });
  parity.items.forEach((it, n) => {
    const prev = parity.items[(n - 1 + parity.items.length) % parity.items.length];
    const next = parity.items[(n + 1) % parity.items.length];
    const boardImg = `<img src="../img/boards/${esc(it.picture)}" width="1440" height="900" alt="The ${esc(it.title)} board as designed" decoding="async">`;
    const builtImg = it.shot ? `<img src="../img/${esc(it.shot.file)}" width="${it.shot.w}" height="${it.shot.h}" alt="${esc(it.shot.alt)}" decoding="async">` : '';
    page({
      file: it.page, title: `${it.title}: board and build`, active: 'screens',
      desc: `The ${it.title} board beside the built screen. ${matchWord(it)}. Board ${n + 1} of ${parity.items.length}.`,
      body: `${head('Board and build', 'The design on one side, the built app on the other. Drag the slider, or use the arrow keys on it, to wipe between them.', '', 'p')}
<div class="docs rev shotview" data-screen-nav>
  <article class="card reader">
    <span class="lbl">Board ${n + 1} of ${parity.items.length} · ${it.shot ? esc(matchWord(it)) : 'Not built yet'}</span>
    <h1>${esc(it.title)}</h1>
    <div class="shotnav"><a class="btn tone" href="../${prev.page}" rel="prev" data-key-prev>${icon('left', 's')}<span>Previous</span></a><a class="btn text" href="../boards.html">${icon('list', 's')}<span>All boards</span></a><a class="btn fill" href="../${next.page}" rel="next" data-key-next><span>Next</span>${icon('right', 's')}</a></div>
${it.shot ? `    <div class="wipe" data-wipe style="--at:50%">
      <div class="wbase">${builtImg}</div>
      <div class="wtop" aria-hidden="true">${boardImg.replace(/alt="[^"]*"/, 'alt=""')}</div>
      <span class="wline" aria-hidden="true"></span>
      <span class="wtag l" aria-hidden="true">${icon('palette', 's')}Board</span><span class="wtag r" aria-hidden="true">${icon('build', 's')}Built</span>
      <input class="needs-js" type="range" min="0" max="100" value="50" step="1" aria-label="Wipe between the board and the built screen: higher shows more of the board">
    </div>
    <div class="pscore">${meter('Colour match', it.colour, 'Square by square.')}${meter('Layout match', it.layout, 'Edges of panels, text and buttons.')}</div>
    <div class="pair">
      <figure><a href="../img/boards/${esc(it.picture)}" title="Open the board at full size">${boardImg}</a><figcaption class="cap">${icon('palette', 's')} Board, drawn from <a href="${GH}/blob/main/${esc(it.boardFile)}" rel="noopener">${esc(it.boardFile.split('/').pop())}</a> in the ${esc(it.theme)} theme</figcaption></figure>
      <figure><a href="../${it.shot.page}" title="Open this capture on its own page">${builtImg}</a><figcaption class="cap">${icon('build', 's')} Built: <a href="../${it.shot.page}">${esc(it.shot.title)}</a>, a real capture of the app</figcaption></figure>
    </div>` : `    <figure class="oneshot"><a href="../img/boards/${esc(it.picture)}" title="Open the board at full size">${boardImg}</a><figcaption class="cap">The app has no ${esc(it.title.toLowerCase())} screen yet, so there is nothing to compare. Board drawn from <a href="${GH}/blob/main/${esc(it.boardFile)}" rel="noopener">${esc(it.boardFile.split('/').pop())}</a>.</figcaption></figure>`}
    <p class="cap">${esc(BOARD_NOTE)} The two numbers are rough guides measured on small copies of the pictures.</p>
    <p class="cap">Next: <a href="../${next.page}">${esc(next.title)}</a></p>
  </article>
  <nav class="card alist" aria-label="Every board" data-scope data-noun="boards">
    <div class="head" style="display:block">${searchBox('Search boards', 'Search boards')}</div>
    ${parity.items.map((x) => `<a href="../${x.page}" data-item data-text="${esc(`${x.title} ${matchWord(x)}`)}"${x === it ? ' aria-current="page"' : ''}><strong>${esc(x.title)}</strong><span>${esc(matchWord(x))}</span></a>`).join('\n    ')}
    <p class="empty" data-empty hidden>No board matches this search.</p>
  </nav>
</div>`,
    });
  });

  // ---------------------------------------------------------------- Roadmap
  const rlink = linker('ROADMAP.md', '');
  page({
    file: 'roadmap.html', title: 'Roadmap', active: 'roadmap', scripts: ['exports-core.js', 'activity.js', 'lists.js'],
    desc: `${roadmap.done} of ${roadmap.total} roadmap items are built and checked. Ticked items are built and checked; the rest are not done or not proved yet.`,
    body: `<div data-scope data-noun="items" data-pick="roadmap">
${head('Roadmap', 'Ticked items are built and checked. Unticked items are not done, or not proved yet.',
      searchBox('Search the roadmap', 'Search the roadmap') + combo('Status', [{ value: '', label: 'Every item', icon: 'checklist' }, { value: 'done', label: 'Built and checked', icon: 'okcircle' }, { value: 'open', label: 'Not done yet', icon: 'circle' }]) + pickTools() + `<a class="btn tone" href="board.html">${icon('grid', 's')}<span>Board view</span></a><a class="btn tone" href="records.html">${icon('book', 's')}<span>Records</span></a>`)}
${pickBar()}
<section class="card" style="margin:.75rem 0;display:flex;flex-direction:column;gap:.5rem">
  <strong style="font-size:1.25rem;font-weight:800"><span data-count-to="${roadmap.done}">${roadmap.done}</span> of ${roadmap.total} items built and checked</strong>
  <span class="bar flow" role="img" aria-label="${pct} percent of the roadmap is built"><span style="width:${pct}%"></span></span>
  <span class="cap rupdated">${icon('history', 's')}<span>Last updated <time datetime="${esc(roadmap.updated)}" data-local>${esc(stamp(roadmap.updated, 'hm'))}</time>, Eastern time</span></span>
  <span class="count" data-count role="status">${roadmap.total} items</span>
</section>
<div class="rsecs" data-pick-list>
${roadmap.sections.map((s, sn) => {
      const d = s.items.filter((i) => i.done).length;
      return `  <section class="card rsec" data-hide-empty>
    <header><h2>${inline(s.title, rlink)}</h2><span class="chip ${d === s.items.length ? 'ok' : 'acc'}">${d} of ${s.items.length}</span></header>
    <span class="bar thin" aria-hidden="true"><span style="width:${Math.round((d / s.items.length) * 100)}%"></span></span>
    <ul>
${s.items.map((i, k) => `      <li class="${i.done ? 'done' : ''}" data-item id="ri-${sn + 1}-${k + 1}" data-id="ri-${sn + 1}-${k + 1}"${xdata({ item: plain(i.text), section: plain(s.title), state: i.done ? 'Built and checked' : 'Not done yet', when: i.at || null, url: `roadmap.html#ri-${sn + 1}-${k + 1}` })} data-group="${i.done ? 'done' : 'open'}" data-text="${esc(plain(i.text) + ' ' + plain(s.title))}"><i aria-hidden="true">${icon('check')}</i><span><span class="vh">${i.done ? 'Built: ' : 'Not done: '}</span>${inline(i.text, rlink)}<span class="rwhen">${icon(i.done ? 'check' : 'clock', 's')}${i.done ? 'Ticked' : 'Added'} <time datetime="${esc(i.at)}" data-local>${esc(stamp(i.at, 'hm'))}</time></span></span></li>`).join('\n')}
    </ul>
  </section>`;
    }).join('\n')}
</div>
<p class="empty" data-empty hidden>No roadmap item matches. Clear the search or pick "Every item".</p>
</div>`,
  });

  // ---------------------------------------------------------------- Project board
  // The roadmap as a board: To do, In progress and Done. Cards come from ROADMAP.md when the website
  // is built; a ticked line is Done with the commit that ticked it as proof. Starting a card is kept in
  // this browser only (src/board.js).
  {
    const keyOf = (t) => createHash('sha1').update(t).digest('hex').slice(0, 12);
    const short = (t) => plain(t).replace(/\s*\([^)]*\)\s*$/, '').trim();
    const cards = { todo: [], done: [] };
    roadmap.sections.forEach((sec, sn) => sec.items.forEach((i, k) => {
      const label = short(sec.title);
      const id = `ri-${sn + 1}-${k + 1}`;
      const text = `${plain(i.text)} ${label}`;
      const when = (iso) => `<time datetime="${esc(iso)}" data-local>${esc(stamp(iso, 'hm'))}</time>`;
      const top = `<header><p class="pbt">${inline(i.text, rlink)}</p>${i.done ? `<span class="pbok" aria-label="Done">${icon('check', 's')}</span>` : ''}</header>
      <div class="pbmeta"><span class="chip mute pblab">${icon('label', 's')}<span>${esc(label)}</span></span><span class="cap pbnote" data-pb-note>${i.added ? `Added ${when(i.added)}` : 'Added before the history was kept'}</span></div>`;
      const foot = i.done
        ? `<div class="pbproof"><span class="chip ok">${icon('check', 's')}<span>Completion ${when(i.at)}</span></span>${i.proof ? `<a class="chip pbsha" href="${GH}/commit/${i.proof}" rel="noopener" title="The commit that ticked this line">${icon('shield', 's')}<span>Remote proof <code>${i.proof.slice(0, 7)}</code></span></a>` : `<span class="chip mute">${icon('shield', 's')}<span>Ticked before the history was kept</span></span>`}<a class="btn text pbopen" href="roadmap.html#${id}" aria-label="Open this item on the Roadmap" title="Open on the Roadmap">${icon('arrow', 's')}</a></div>`
        : `<div class="pbgo"><span class="cap" data-pb-hint>Moves to In progress when the task starts</span><button type="button" class="btn tone needs-js" data-start>${icon('play', 's')}<span>Start</span></button><button type="button" class="btn text needs-js" data-back hidden>${icon('undo', 's')}<span>Back to To do</span></button></div>`;
      (i.done ? cards.done : cards.todo).push(`<article class="pbcard${i.done ? ' done' : ''}" data-item data-key="${keyOf(i.key)}" data-group="s${sn + 1}" data-text="${esc(text)}" style="--d:${Math.min(k, 10)}">
      ${top}
      ${foot}
    </article>`);
    }));
    const labels = [{ value: '', label: 'Every label', icon: 'label' }, ...roadmap.sections.map((sec, sn) => ({ value: `s${sn + 1}`, label: `${short(sec.title)} · ${sec.items.length}`, icon: 'tag' }))];
    const column = (id, title, ic, list, none) => `<section class="card pbcol" data-col="${id}" aria-labelledby="pbc-${id}">
    <header><span class="ico" aria-hidden="true">${icon(ic)}</span><h2 id="pbc-${id}">${title}</h2><span class="chip" data-n>${list.length}</span></header>
    <div class="pbcards" data-cards>
    ${list.join('\n    ')}
    </div>
    <p class="empty" data-col-empty hidden>No card here matches the search and label filter.</p>
    <p class="empty" data-col-none${list.length ? ' hidden' : ''}>${none}</p>
  </section>`;
    page({
      file: 'board.html', title: 'Project board', active: 'roadmap', scripts: ['board.js'],
      desc: `The roadmap as a project board linked to this repository: ${roadmap.total - roadmap.done} to do and ${roadmap.done} done, each done card with the commit that ticked it.`,
      body: `<div class="pboard" data-board data-scope data-noun="cards">
${head('Project board', 'The roadmap as a board linked to this repository. Cards come from ROADMAP.md each time the website is built, and ticking a line moves its card to Done with the commit as proof.',
        searchBox('Search the board', 'Search cards') + combo('Label', labels) + `<a class="btn text" href="roadmap.html">${icon('checklist', 's')}<span>List view</span></a>`)}
<section class="card pbrepo">
  <span class="pbic" aria-hidden="true">${icon('grid')}</span>
  <div><strong>Glass desktop roadmap</strong><span class="cap">Linked to <a href="${GH}" rel="noopener">${esc(REPO)}</a>, read from <a href="${GH}/blob/main/ROADMAP.md" rel="noopener">ROADMAP.md</a>${commit ? ` at commit <a href="${GH}/commit/${commit}" rel="noopener"><code>${shortCommit}</code></a>` : ''}. Last changed <time datetime="${esc(roadmap.updated)}" data-local>${esc(stamp(roadmap.updated, 'hm'))}</time>, Eastern time.</span></div>
  <span class="chip ok pblink" data-pb-link>${icon('link', 's')}<span>Linked</span></span>
  <span class="count" data-count role="status">${roadmap.total} cards</span>
</section>
<div class="pbwrap">
  <div class="pbcols">
  ${column('todo', 'To do', 'circle', cards.todo, 'Every roadmap line is ticked.')}
  ${column('doing', 'In progress', 'play', [], 'Nothing started. Press Start on a card in To do.')}
  ${column('done', 'Done', 'okcircle', cards.done, 'Nothing is ticked yet.')}
  </div>
  <aside class="pbside">
    <section class="card pbhow" aria-labelledby="pb-how"><h2 id="pb-how">${icon('info', 's')} How cards move</h2>
      <ol>
        <li><b>1</b><span>A new unticked line in ROADMAP.md is a card in To do the next time the website is built.</span></li>
        <li><b>2</b><span>Start moves it to In progress in this browser. Back to To do moves it back.</span></li>
        <li><b>3</b><span>Ticking the line moves the card to Done, with when it was ticked and the commit that did it.</span></li>
      </ol>
    </section>
    <section class="card pbsim" aria-labelledby="pb-sim">
      <div class="pbsimrow"><div><h2 id="pb-sim">Simulate a Projects limitation</h2><p class="cap">Default off. Shows what happens where GitHub Projects does not work for this repository.</p></div>
      <button type="button" class="switch needs-js" role="switch" aria-checked="false" aria-labelledby="pb-sim" data-pb-sim><span class="thumb">${icon('check', 's')}</span></button></div>
      <p class="pbrec warn" data-pb-limit hidden>${icon('warn', 's')}<span>Simulated: GitHub Projects is not available for this repository. In that case it is recorded once in HANDOFF.md, and the work carries on here from ROADMAP.md. Nothing was written.</span></p>
    </section>
  </aside>
</div>
<p class="empty" data-empty hidden>No card matches. Clear the search or pick "Every label".</p>
</div>`,
    });
  }

  // ---------------------------------------------------------------- Instruction mirror
  // The repository's working instructions in the copy that is safe to publish. An invented private
  // source shows how details are generalized; AGENTS.md and README.md are the real public files; the
  // leak scan runs in the browser over the mirror and, by choice, every published instruction file
  // or the latest commit messages (src/mirror-core.js, src/mirror.js).
  {
    await import('./src/mirror-core.js');
    const MR = globalThis.BSG_MIRROR;
    const PUBLISHED = ['AGENTS.md', 'README.md', 'docs/operations.md', 'CLOSEOUT_PROMPT.md', 'HANDOFF.md'];
    const files = {};
    for (const f of PUBLISHED) { try { files[f] = await read(f); } catch { /* a file that is not there is not scanned */ } }
    let commits = [];
    try {
      commits = execFileSync('git', ['-C', repo, 'log', '-50', '--format=%H%x01%B%x00'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
        .split('\0').map((s) => s.replace(/^\n/, '')).filter((s) => s.includes('\x01')).map((s) => { const [h, b] = s.split('\x01'); return { name: `commit ${h.slice(0, 7)}`, text: b.trim() }; });
    } catch { commits = []; }
    const san = MR.sanitize(MR.SAMPLE, MR.SAMPLE_WORDS);
    // The build's own leak scan of the same surfaces: a published file that holds a private detail stops it.
    const own = MR.scan(Object.entries(files).map(([name, text]) => ({ name, text })).concat(commits), []);
    if (own.state !== 'clear') throw new Error(`Instruction mirror: the leak scan found ${own.findings.length} detail(s), first ${own.findings[0].name} line ${own.findings[0].line} (${own.findings[0].kind})`);
    const data = { files, commits, lock: { file: wordingLock.lock.file, section: wordingLock.lock.section, sha256: wordingLock.lock.sha256, changes: wordingLock.lock.changes || [] } };
    const json = JSON.stringify(data).replace(/</g, '\\u003c');
    const targets = [['sample', 'eye', 'Sample'], ['AGENTS.md', 'file', 'AGENTS.md'], ['README.md', 'article', 'README.md']];
    const genN = (text) => MR.fileRows(text).filter((r) => r.rules.length).length;
    const kindsHtml = MR.KINDS.map((k) => `<li data-item data-kind="${k.id}" data-text="${esc(k.label)}"><i class="mrdot" aria-hidden="true"></i><span class="w"><strong>${esc(k.label)}</strong><span class="cap" data-kind-state>${k.id === 'words' ? (san.omitted ? 'Omitted' : 'None') : `${san.counts[k.id]} generalized`}</span></span></li>`).join('');
    page({
      file: 'mirror.html', title: 'Instruction mirror', active: 'docs', scripts: ['mirror-core.js', 'mirror.js'],
      desc: 'The repository\'s working instructions in the copy that is safe to publish: details generalized instead of deleted, the private word list left out, and a leak scan before every push.',
      body: `<div class="mirror" data-mirror>
${head('Instruction mirror', 'The repository keeps a copy of its working instructions that is safe to publish. Details are generalized, not deleted, and a private word list is left out entirely. Change the shared rules first, then refresh this mirror in the same task.',
        `<div class="seg mrtarget needs-js" role="group" aria-label="Mirror to show">${targets.map(([v, ic, l], n) => `<button type="button" data-value="${esc(v)}" aria-pressed="${n === 0}">${icon(ic, 's')}<span>${esc(l)}</span></button>`).join('')}</div>`)}
<section class="card mrbanner">
  <span class="mric" aria-hidden="true">${icon('shield')}</span>
  <div><strong>Sanitized mirror of the shared instructions</strong><span class="cap">The shared rules stay private. The mirror keeps every rule with each detail put in its place as a placeholder, and the website build stops when a published instruction file or a recent commit message holds a private detail.</span></div>
  <span class="chip mute mrlock" data-mr-lock>${icon('lock', 's')}<span>Wording lock: checking</span></span>
  <div class="mrhlrow"><span id="mr-hl">Highlight generalized</span><button type="button" class="switch needs-js" role="switch" aria-checked="true" aria-labelledby="mr-hl" data-mr-hl><span class="thumb">${icon('check', 's')}</span></button></div>
</section>
<div class="mrgrid mrhl" data-mr-grid>
  <section class="card mrpanel mrsrc" data-scope data-noun="lines" aria-labelledby="mr-src">
    <header class="mrph"><span class="mric s" aria-hidden="true">${icon('lock', 's')}</span><div><h2 id="mr-src">Shared rules, private source</h2><p class="cap">Never published. Invented sample values. What you type here stays in this tab and is never saved.</p></div></header>
    <div class="head mrq">${searchBox('Search the private source', 'Search the source')}</div>
    <ol class="mrlines" data-mr-src>${MR.linesHtml(MR.sourceRows(MR.SAMPLE, MR.SAMPLE_WORDS))}</ol>
    <label class="mredit" data-mr-editbox hidden><span class="vh">The private source</span><textarea rows="13" spellcheck="false" data-mr-text>${esc(MR.SAMPLE)}</textarea></label>
    <p class="empty" data-empty hidden>No line matches this search.</p>
    <div class="mrbtns"><button type="button" class="btn tone needs-js" data-mr-edit aria-pressed="false">${icon('edit', 's')}<span>Edit the sample</span></button><button type="button" class="btn text needs-js" data-mr-reset>${icon('reset', 's')}<span>Back to the invented sample</span></button></div>
  </section>
  <section class="card mrpanel mrmir" data-scope data-noun="lines" aria-labelledby="mr-mir">
    <header class="mrph"><span class="mric s" aria-hidden="true">${icon('globe', 's')}</span><div><h2 id="mr-mir" data-mr-name>Sample, sanitized mirror</h2><p class="cap" data-mr-sub>Made from the private source on the left as you type. Public repository: the label is kept at the top of the mirror.</p></div><span class="chip mute" data-mr-state role="status">Not scanned</span></header>
    <div class="head mrq">${searchBox('Search the mirror', 'Search the mirror')}</div>
    <ol class="mrlines" data-mr-mir>${MR.linesHtml(san.lines)}</ol>
    <p class="empty" data-empty hidden>No line matches this search.</p>
    <p class="note mrnote">${icon('eye', 's')}<span data-mr-foot>The private word list is omitted entirely from any mirror in a public repository: ${san.omitted} line${san.omitted === 1 ? '' : 's'} left out here.</span></p>
    <p class="cap" data-mr-files>AGENTS.md has ${genN(files['AGENTS.md'] || '')} lines that generalize on purpose; README.md has ${genN(files['README.md'] || '')}.</p>
  </section>
  <aside class="card mrscan" data-scope data-noun="detail kinds" aria-labelledby="mr-scan">
    <header><h2 id="mr-scan">${icon('bug', 's')} Leak scan</h2><p class="cap">Checks the mirror before it is pushed. It runs in this browser; nothing is sent.</p></header>
    <div class="combo needs-js mrscope" data-mr-scope>
      <button type="button" class="combo-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="What to scan">${icon('file', 's')}<span>This mirror only</span>${icon('chev')}</button>
      <div class="pop" hidden>
        ${searchBox('Filter what to scan', 'Filter options')}
        <div class="opts" role="listbox" aria-label="What to scan">${[['mirror', 'file', 'This mirror only'], ['files', 'folder', `This mirror and ${Object.keys(files).length} published instruction files`], ['commits', 'commit', `This mirror and the last ${commits.length} commit messages`]].map(([v, ic, l], n) => `<button type="button" role="option" aria-selected="${n === 0}" data-value="${v}" data-label="${esc(l)}" data-icon="${ic}">${icon(ic, 's')}<span>${esc(l)}</span>${icon('check', 's tick')}</button>`).join('')}</div>
        <p class="empty" hidden>No option matches.</p>
      </div>
    </div>
    <div class="head mrq">${searchBox('Filter detail kinds', 'Filter detail kinds')}</div>
    <ul class="mrkinds">${kindsHtml}</ul>
    <p class="empty" data-empty hidden>No detail kind matches this filter.</p>
    <label class="mrwords"><span class="lbl">Your own private words</span><input type="text" data-mr-words autocomplete="off" spellcheck="false" placeholder="Words, separated by commas"><span class="cap">Checked against what is scanned. Kept in this tab only, never saved.</span></label>
    <div class="mrres" data-mr-res role="status"><span class="mric s" aria-hidden="true" data-mr-resic>${icon('shield', 's')}</span><span data-mr-restext>Not scanned yet. Scope: this mirror only.</span></div>
    <ol class="mrfind" data-mr-find hidden></ol>
    <div class="mrbtns col"><button type="button" class="btn fill needs-js" data-mr-run>${icon('play', 's')}<span>Run leak scan</span></button><button type="button" class="btn tone needs-js" data-mr-sim>${icon('flag', 's')}<span>Simulate a missed detail</span></button></div>
  </aside>
</div>
<script type="application/json" id="mr-data">${json}</script>
</div>`,
    });
  }

  // ---------------------------------------------------------------- Virtual disk examples
  // The Virtual disk manager is a Windows tool in the app. This page shows its rules on sample disks
  // and writes real VHDX and VHD files in the browser: empty disks, and Quick pack disks holding a
  // FAT32 volume with the files a person drops (src/vdisk-core.js, src/vdisk.js).
  {
    const note = (text, chip) => `<section class="card mcscope" aria-label="What the website does"><span class="mcsi" aria-hidden="true">${icon('info', 's')}</span><div><span class="chip acc">${icon('desktop', 's')}<span>${chip}</span></span><p>${text}</p></div></section>`;
    const disks = [['Print archive 2026.vhdx', 'VHDX, dynamic'], ['Plate exports.vhd', 'VHD, fixed'], ['Calibration snapshots.vhds', 'VHD Set, 3 checkpoints'], ['Windows 11 test, child.vhdx', 'VHDX, differencing'], ['Windows 11 base.vhdx', 'VHDX, dynamic parent'], ['Bambu Studio Glass setup.iso', 'ISO, read only']];
    const sw = (attr, id, label, on) => `<div class="mcsw"><span id="${id}">${esc(label)}</span><button type="button" class="switch needs-js" role="switch" aria-checked="${on}" aria-labelledby="${id}" ${attr}><span class="thumb">${icon('check', 's')}</span></button></div>`;
    const packSteps = [['Size', 'Estimates the disk from the files, with room to spare'], ['Create', 'New VHDX in this tab, never replacing a file'], ['Copy', 'Copies the files into a FAT32 volume, growing the disk without asking if needed'], ['Verify', 'Reads the disk back and checks every file by SHA-256'], ['Leave', 'Your files are only read: never moved, changed or deleted']];
    page({
      file: 'vdisk.html', title: 'Virtual disk examples', active: 'tools', scripts: ['vdisk-core.js', 'vdisk.js', 'rqpack-core.js', 'rqpack.js'],
      desc: 'The Virtual disk manager and Quick pack, working on sample disks, with real VHDX and VHD files written in this browser.',
      body: `<div class="mcpage vdpage" data-vd>
${head('Virtual disk examples', 'The Virtual disk manager is a Windows tool in the app. Here it works on sample disks, and this browser writes real VHDX and VHD files: empty disks, and Quick pack disks that hold the files you drop.')}
<nav class="mctabs needs-js" aria-label="Tool">${[['disks', 'database', 'Virtual disks'], ['pack', 'upload', 'Quick pack'], ['hosted', 'cloud', 'On a hosted machine']].map(([v, ic, l], n) => `<a href="#${v}" data-vd-tab="${v}" aria-current="${n === 0 ? 'true' : 'false'}">${icon(ic, 's')}<span>${l}</span></a>`).join('')}</nav>
<section class="mcsec vdsec" id="disks" aria-labelledby="h-vd">
  <h2 id="h-vd" class="mch">${icon('database', 's')}Virtual disks</h2>
  ${note('A browser cannot attach, compact or resize a disk on this computer, so the list holds sample disks and each action shows the diskpart lines that do it on Windows. Creating a disk and opening a disk file of your own are real: the file is written or read in this tab and sent nowhere.', 'In the app on Windows')}
  <div class="mcgrid vdgrid">
    <section class="card vdlist" data-scope data-noun="disks" aria-labelledby="h-vdl">
      <div class="head"><div><h3 id="h-vdl">Disks</h3><p class="cap">VHD, VHDX, VHD Set and ISO files known to this page.</p></div>${searchBox('Search the disks', 'Search disks')}</div>
      <div class="seg needs-js vdfilt" role="group" aria-label="Show" data-vd-filter><button type="button" data-value="all" aria-pressed="true">${icon('list', 's')}<span>All</span></button><button type="button" data-value="attached" aria-pressed="false">${icon('link', 's')}<span>Attached</span></button><button type="button" data-value="sets" aria-pressed="false">${icon('history', 's')}<span>Checkpoints</span></button></div>
      <ul class="vditems" data-vd-items>${disks.map(([n, m], i) => `<li data-item data-text="${esc(`${n} ${m}`)}"><span>${esc(n)}</span></li>`).join('')}</ul>
      <p class="cap" data-empty hidden>No disk matches.</p>
      <label class="btn tone needs-js mcfile vdopen" data-no-info>${icon('upload', 's')}<span>Open a disk file of yours</span><input type="file" accept=".vhd,.vhdx,.vhds,.iso" data-vd-open></label>
      <p class="cap">Only the start and end of the file are read, in this tab, to name its kind and size.</p>
    </section>
    <section class="card vdsel" aria-labelledby="h-vds" aria-live="polite">
      <div class="vdselhead"><span class="vdicon" data-vd-icon aria-hidden="true">${icon('database', 's')}</span><div><h3 id="h-vds" data-vd-name>Print archive 2026.vhdx</h3><p class="cap" data-vd-meta></p></div></div>
      <div class="vdchips"><span class="chip ok">${icon('okcircle', 's')}<span>Works on Windows Home</span></span><span class="chip mute">${icon('link', 's')}<span>Route: Windows virtual disk API</span></span><span class="chip mute">${icon('check', 's')}<span>Hyper-V module not needed</span></span><span class="chip warn" data-vd-uac>${icon('shield', 's')}<span>Asks for administrator</span></span></div>
      <div class="vdtop">
        <svg class="vdring" viewBox="0 0 160 160" role="img" aria-label="Used space" data-vd-ring><circle cx="80" cy="80" r="70" class="vdrbg"/><circle cx="80" cy="80" r="70" class="vdrfg" data-vd-arc/><text x="80" y="76" text-anchor="middle" class="vdrt" data-vd-used>41 GB</text><text x="80" y="98" text-anchor="middle" class="vdrs" data-vd-of>of 64 GB</text></svg>
        <div class="vdchain"><span class="lbl" data-vd-chaint>Layout</span><ol data-vd-chain></ol></div>
      </div>
      <div class="mcbtns vdacts"><button type="button" class="btn fill needs-js" data-vd-attach>${icon('link', 's')}<span>Attach</span></button><button type="button" class="btn tone needs-js" data-vd-compact>${icon('download', 's')}<span>Compact</span></button><button type="button" class="btn tone needs-js" data-vd-merge hidden>${icon('branch', 's')}<span>Merge into its parent</span></button></div>
      <div class="vdrow"><div class="vdconv" data-vd-conv>${combo('Convert', [['vhdx', 'To VHDX'], ['vhd', 'To VHD'], ['vhds', 'To VHD Set']].map(([v, l]) => ({ value: v, label: l, icon: 'file' })))}</div><button type="button" class="btn tone needs-js" data-vd-convert>${icon('arrow', 's')}<span>Convert</span></button></div>
      <div class="vdsize"><label class="mclife"><span>Size</span><input class="needs-js" type="range" min="1" max="256" value="64" step="1" data-vd-gb aria-label="Disk size in GB"><output data-vd-gbout>64 GB</output></label><button type="button" class="btn tone needs-js" data-vd-resize>${icon('edit', 's')}<span>Resize</span></button></div>
      <p class="cap vdhint" data-vd-hint>Shrinking stops at the last used block.</p>
      <div class="vdscript"><div class="vdsh"><span class="lbl">Equivalent script, diskpart</span><button type="button" class="btn text needs-js" data-vd-copy>${icon('file', 's')}<span>Copy</span></button></div><pre class="mcpre"><code data-vd-script></code></pre></div>
      <p class="mcres" data-vd-res role="status" hidden></p>
    </section>
    <section class="card vdnew" aria-labelledby="h-vdn">
      <h3 id="h-vdn">Create a disk</h3><p class="cap">Writes a real, empty, expandable disk file in this tab. Windows asks to set it up the first time it is attached.</p>
      <label class="mcfield"><span class="lbl">File name</span><input class="tin" type="text" value="New disk" maxlength="80" data-vd-newname autocomplete="off" spellcheck="false"></label>
      <div class="seg needs-js" role="group" aria-label="Format" data-vd-fmt><button type="button" data-value="vhdx" aria-pressed="true">${icon('database', 's')}<span>VHDX</span></button><button type="button" data-value="vhd" aria-pressed="false">${icon('file', 's')}<span>VHD</span></button></div>
      <label class="mclife"><span>Maximum size</span><input class="needs-js" type="range" min="1" max="2040" value="64" step="1" data-vd-newgb aria-label="Maximum size in GB"><output data-vd-newgbout>64 GB</output></label>
      <p class="cap" data-vd-newcap>A 64 GB expandable VHDX file starts at 4 MB and grows as it is used.</p>
      <button type="button" class="btn fill needs-js shiny" data-vd-create>${icon('plus', 's')}<span>Create and download</span></button>
      <pre class="mcpre"><code data-vd-newscript></code></pre>
    </section>
  </div>
</section>
<section class="mcsec vdsec" id="pack" aria-labelledby="h-qp" hidden>
  <h2 id="h-qp" class="mch">${icon('upload', 's')}Quick pack</h2>
  ${note('Quick pack runs here for real, up to 200 MB of files: they become a VHDX disk with a FAT32 volume, made in this tab and checked by reading it back. The app on Windows packs folders of any size the same way.', 'Works in this browser')}
  <div class="mcgrid vdpack">
    <section class="card vddrop" aria-labelledby="h-qpd">
      <h3 id="h-qpd">Drop files or folders</h3><p class="cap">A new VHDX appears for you to download. Your files are only read.</p>
      <div class="vdzone" data-vd-zone data-no-info tabindex="-1"><span class="vdzi" aria-hidden="true">${icon('upload', 's')}</span><strong>Drop files or a folder here</strong><span class="cap">or pick them</span>
        <div class="mcbtns"><label class="btn tone needs-js mcfile">${icon('file', 's')}<span>Pick files</span><input type="file" multiple data-vd-files></label><label class="btn tone needs-js mcfile">${icon('folder', 's')}<span>Pick a folder</span><input type="file" webkitdirectory multiple data-vd-folder></label></div></div>
      ${sw('data-vd-express', 'vd-express', 'Express mode: create the disk the moment files are dropped', true)}
      <p class="cap">Default on, as in the Quick pack settings.</p>
      <label class="mcfield"><span class="lbl">Disk name</span><input class="tin" type="text" value="" placeholder="Named after the folder" maxlength="80" data-vd-packname autocomplete="off" spellcheck="false"></label>
      <div class="vdsrc" data-vd-src hidden><span class="vdicon" aria-hidden="true">${icon('folder', 's')}</span><div><strong data-vd-srcname></strong><span class="cap" data-vd-srcmeta></span></div></div>
      <div class="mcbtns"><button type="button" class="btn fill needs-js shiny" data-vd-pack disabled>${icon('play', 's')}<span>Pack them</span></button><button type="button" class="btn text needs-js" data-vd-sample>${icon('spark', 's')}<span>Use sample files</span></button></div>
    </section>
    <section class="card vdrun" aria-labelledby="h-qpr">
      <h3 id="h-qpr">Steps</h3>
      <ol class="mcsteps" data-vd-steps>${packSteps.map(([t, c], n) => `<li data-vd-step="${n}" style="--d:${n}"><span class="mcdot">${n + 1}</span><span class="w"><strong>${esc(t)}</strong><span class="cap">${esc(c)}</span></span><span class="chip mute" data-vd-st>Waiting</span></li>`).join('')}</ol>
      <div class="vddone" data-vd-done hidden>
        <div class="vddh"><span class="vdok" aria-hidden="true">${icon('verified', 's')}</span><div><strong data-vd-donet></strong><p class="cap" data-vd-donec></p></div></div>
        <dl class="vddl"><div><dt>Planned size</dt><dd data-vd-planned></dd></div><div><dt>Automatic growth</dt><dd data-vd-grew></dd></div><div><dt>Verified</dt><dd data-vd-verified></dd></div><div><dt>Your files</dt><dd>Nothing overwritten, moved or deleted</dd></div></dl>
        <button type="button" class="btn fill needs-js shiny" data-vd-dl>${icon('download', 's')}<span>Download the disk</span></button>
        <div class="mcconf" aria-hidden="true">${Array.from({ length: 18 }, (_, i) => `<i style="--x:${(i * 37) % 100}%;--d:${((i * 0.13) % 1.6).toFixed(2)}s;--c:var(${['--acc', '--acc2', '--ok', '--warn'][i % 4]})"></i>`).join('')}</div>
      </div>
      <p class="mcres" data-vd-packres role="status" hidden></p>
    </section>
  </div>
</section>
<section class="mcsec vdsec" id="hosted" aria-labelledby="h-rq" hidden>
  <h2 id="h-rq" class="mch">${icon('cloud', 's')}Quick pack on a hosted machine</h2>
  ${note('The app can pack on a hosted Windows build machine instead of this PC: files are encrypted here first, sent in parts, packed there and brought back. This page runs the parts that happen on your PC for real (encryption with a password made for the job, splitting, a SHA-256 for every part, the check before rejoining, decryption and the file check) and plays the hosted machine in this tab, so nothing leaves it. Signing in to GitHub and the temporary repository stay in the app.', 'Encryption and checks are real here')}
  <div class="mcgrid rqgrid">
    <section class="card rqjob" aria-labelledby="h-rqj">
      <h3 id="h-rqj">This job</h3><p class="cap" data-rq-src>No files yet. Pick some, or use the sample files.</p>
      <div class="mcbtns"><label class="btn tone needs-js mcfile">${icon('file', 's')}<span>Pick files</span><input type="file" multiple data-rq-files></label><button type="button" class="btn text needs-js" data-rq-sample>${icon('spark', 's')}<span>Use sample files</span></button></div>
      <ul class="rqparts" data-rq-parts></ul>
      <p class="cap rqpw">${icon('key', 's')}<span>A password is made for each job only. In the app its key stays in Windows Credential Manager and the hosted machine gets it only as the temporary repository's secret. Here it lives in this tab until you close it.</span></p>
      <p class="cap">Encrypted parts sit in a public repository while the job runs, then the repository is deleted.</p>
      <span class="lbl">Checked before starting</span>
      <ul class="rqchecks" data-rq-checks></ul>
      <div class="mcsw"><span id="rq-tamper">Simulate a tampered part</span><button type="button" class="switch needs-js" role="switch" aria-checked="false" aria-labelledby="rq-tamper" data-rq-tamper><span class="thumb">${icon('check', 's')}</span></button></div>
      <p class="cap">Changes one byte of part 2 on its way back, to show that nothing is decrypted or placed when a part fails its check.</p>
      <button type="button" class="btn fill needs-js shiny" data-rq-run disabled>${icon('play', 's')}<span>Run the job</span></button>
      <p class="mcres" data-rq-res role="status" hidden></p>
    </section>
    <section class="card rqpipe" aria-labelledby="h-rqp">
      <h3 id="h-rqp">Hosted machine pipeline, 8 stages</h3>
      <ol class="mcsteps rqstages" data-rq-stages>${[['Encrypt','On this PC'],['Split','On this PC'],['Upload','Temporary repository'],['Pack on runner','Hosted machine'],['Encrypt again','Hosted machine'],['Download','On this PC'],['Rejoin and check','On this PC'],['Delete repository','Temporary repository']].map(([t, w], n) => `<li data-rq-stage="${n}" style="--d:${n}"><span class="mcdot">${n + 1}</span><span class="w"><strong>${esc(t)}</strong><span class="cap" data-rq-stc>${esc(w)}</span></span><span class="chip mute" data-rq-st>Waiting</span></li>`).join('')}</ol>
      <div class="vddone rqdone" data-rq-done hidden>
        <div class="vddh"><span class="vdok" aria-hidden="true">${icon('verified', 's')}</span><div><strong data-rq-donet></strong><p class="cap" data-rq-donec></p></div></div>
        <dl class="vddl"><div><dt>Files</dt><dd data-rq-match></dd></div><div><dt>Parts back</dt><dd data-rq-back></dd></div><div><dt>Repository</dt><dd data-rq-gone></dd></div><div><dt>Public log</dt><dd data-rq-names></dd></div></dl>
        <button type="button" class="btn fill needs-js shiny" data-rq-dl>${icon('download', 's')}<span>Download the disk</span></button>
        <div class="mcconf" aria-hidden="true">${Array.from({ length: 18 }, (_, i) => `<i style="--x:${(i * 37) % 100}%;--d:${((i * 0.13) % 1.6).toFixed(2)}s;--c:var(${['--acc', '--acc2', '--ok', '--warn'][i % 4]})"></i>`).join('')}</div>
      </div>
      <div class="rqfail" data-rq-fail hidden role="alert">
        <div class="vddh"><span class="rqx" aria-hidden="true">${icon('error', 's')}</span><div><strong data-rq-failt></strong><p class="cap" data-rq-failc></p></div></div>
        <button type="button" class="btn tone needs-js" data-rq-again>${icon('reset', 's')}<span>Run the job again</span></button>
      </div>
    </section>
    <section class="card rqlog" data-scope data-noun="log lines" aria-labelledby="h-rql">
      <div class="head"><div><h3 id="h-rql">Public run log</h3><p class="cap">No file names, ever. Part numbers, counts and sizes only.</p></div>${searchBox('Search the log', 'Search the log')}</div>
      <ul class="rqlines" data-rq-log></ul>
      <p class="cap" data-empty hidden>No log line matches.</p>
    </section>
  </div>
</section>
<noscript><p class="cap">The examples on this page need JavaScript. Nothing here runs without it.</p></noscript>
</div>`,
    });
  }

  // ---------------------------------------------------------------- Game visual realism
  // A rule for video games: an object counts only after native captures of it are inspected check by check,
  // in order; block stand-ins and pictures on flat parts never count. The compare, the focus ring and the
  // inspection run here on drawn samples or on captures the visitor picks (src/rbxreal-core.js,
  // src/rbxreal.js). This slicer is not a game, so it has nothing of its own to inspect.
  {
    const standin = `<svg viewBox="0 0 400 240" role="img" aria-label="Block stand-in: a grey box labelled Sawmill"><rect class="rrground" x="0" y="200" width="400" height="40"/><rect class="rrblock" x="120" y="70" width="170" height="110" rx="4"/><text class="rrlbl" x="205" y="132" text-anchor="middle">SAWMILL</text><text class="rrfloat" x="290" y="52" text-anchor="middle">TIMER 0:42</text></svg>`;
    const model = `<svg viewBox="0 0 400 240" role="img" aria-label="Convincing model: a water-powered sawmill on posts, with a turning wheel, a saw blade cutting a log and a dial"><rect class="rrground" x="0" y="200" width="400" height="40"/><path class="rrwater" d="M0 214 Q50 206 100 214 T200 214 T300 214 T400 214 V240 H0Z"/><rect class="rrpost" x="118" y="120" width="12" height="82"/><rect class="rrpost" x="168" y="120" width="12" height="82"/><rect class="rrbeam" x="110" y="114" width="78" height="10" rx="2"/><g class="rrwheel"><circle cx="148" cy="150" r="44"/><path d="M148 106V194M104 150H192M117 119L179 181M179 119L117 181"/></g><rect class="rrwall" x="210" y="110" width="140" height="92"/><path class="rrroof" d="M200 112 L280 64 L360 112Z"/><rect class="rrcarriage" x="214" y="170" width="132" height="8"/><rect class="rrlog" x="232" y="154" width="84" height="16" rx="8"/><g class="rrblade"><circle cx="260" cy="148" r="16"/><path d="M260 132V164M244 148H276"/></g><circle class="rrdial" cx="288" cy="88" r="14"/><path class="rrhand" d="M288 88 L288 78 M288 88 L296 92"/></svg>`;
    const scope = `<section class="card mcscope" aria-label="Scope check"><span class="mcsi" aria-hidden="true">${icon('info', 's')}</span><div><span class="chip ok">${icon('okcircle', 's')}<span>Works here</span></span><p>For video games: an object counts as the real thing only after native captures of it are inspected, check by check and in order, for ground contact, structural connections, visible operation and an in-world timer. A grey block with a name, or a picture on a flat part, never counts.</p><p class="cap"><b>What runs here:</b> the compare and focus on the drawn sawmill or on two captures you pick, and the inspection on captures you attach, with its report. You judge each check; the page keeps the order and decides. This slicer is not a game, so it has nothing of its own to inspect.</p></div></section>`;
    page({
      file: 'game-realism.html', title: 'Game visual realism', active: 'tools', scripts: ['rbxreal-core.js', 'rbxreal.js'],
      desc: 'Compare a block stand-in with a convincing game model, and inspect native captures check by check before an object counts as the real thing.',
      body: `<div class="mcpage rrpage" data-rr>
${head('Game visual realism', 'A stand-in never counts. An object is accepted only after its native captures are inspected, one check at a time.')}
${scope}
<div class="mcgrid rrgrid">
  <section class="card rrcmpcard" aria-labelledby="h-rrc">
    <div class="rbhead"><div><span class="cap">Water-powered sawmill</span><h2 id="h-rrc">Stand-in and model</h2></div><div class="mcfield rrfocus" data-rr-focus><span class="cap">Look at</span><div class="pmcombo">${combo('What to look at', [{ value: 'ground', label: 'Ground contact', icon: 'arrow' }, { value: 'structure', label: 'Structural connections', icon: 'link' }, { value: 'operation', label: 'Working interaction', icon: 'play' }, { value: 'timer', label: 'In-world timer', icon: 'time' }])}</div></div></div>
    <div class="rrcmp" data-rr-cmp style="--wipe:34%">
      <div class="rrside rrb" data-rr-side="b">${model}</div>
      <div class="rrside rra" data-rr-side="a">${standin}</div>
      <span class="rrline" aria-hidden="true"></span>
      <span class="rrring" data-rr-ring aria-hidden="true"></span>
      <span class="chip mute rrtag rrtaga">Block stand-in</span><span class="chip ok rrtag rrtagb">Convincing model</span>
    </div>
    <p class="rrnote" data-rr-focusnote></p>
    <label class="rrslide"><span class="cap" data-rr-wipetxt>34% stand-in shown</span><input type="range" min="0" max="100" value="34" data-rr-wipe aria-label="Compare"></label>
    <div class="mcbtns"><label class="btn tone needs-js mcfile">${icon('upload', 's')}<span>Stand-in capture</span><input type="file" accept="image/png,image/jpeg,image/webp" data-rr-pick-a></label><label class="btn tone needs-js mcfile">${icon('upload', 's')}<span>Model capture</span><input type="file" accept="image/png,image/jpeg,image/webp" data-rr-pick-b></label></div>
  </section>
  <div class="rrsidecol">
    <section class="card rrinsp" aria-labelledby="h-rri">
      <div class="rbhead"><div><span class="cap">Accepted only after inspection</span><h2 id="h-rri">Native captures, checked one by one</h2></div></div>
      <label class="pmlab"><span class="cap">Object</span><input class="tin" type="text" maxlength="80" value="Sawmill" autocomplete="off" spellcheck="false" data-rr-name></label>
      <div class="mcbtns"><label class="btn tone needs-js mcfile">${icon('upload', 's')}<span>Attach captures</span><input type="file" multiple accept="image/png,image/jpeg,image/webp" data-rr-cap></label></div>
      <ul class="rrcaps" data-rr-caps></ul>
      <div class="rrprog"><progress max="5" value="0" data-rr-prog></progress><span class="cap" data-rr-progtxt></span></div>
      <ol class="mcsteps rrchecks" data-rr-checks></ol>
      <p class="rrres" data-rr-res role="status"></p>
      <div class="mcbtns"><button type="button" class="btn fill shine needs-js" data-rr-save>${icon('download', 's')}<span>Save the inspection</span></button><button type="button" class="btn text needs-js" data-rr-reset>${icon('reset', 's')}<span>Start over</span></button></div>
    </section>
    <section class="card rrnever" data-scope data-noun="stand-ins" aria-labelledby="h-rrn">
      <div class="head"><div><h2 id="h-rrn">Never counts as the real object</h2><p class="cap" data-count></p></div>${searchBox('Search the stand-ins', 'Search the stand-ins')}</div>
      <ul class="jlkl rrstand" data-rr-standins></ul>
      <p class="cap" data-empty hidden>Nothing matches.</p>
    </section>
  </div>
</div>
<noscript><p class="cap">The compare and the inspection need JavaScript.</p></noscript>
</div>`,
    });
  }

  // ---------------------------------------------------------------- Shared game model catalogue
  // A rule for video games built with a shared model catalogue: every model, nested ones included, needs a
  // native place, a working interaction and evidence, and its original in the manifest; a storage-only copy
  // never proves use. The ledger check runs on any ledger the visitor picks (src/rbxcat-core.js,
  // src/rbxcat.js). This slicer is not a game, so it has no ledger of its own.
  {
    const scope = `<section class="card mcscope" aria-label="Scope check"><span class="mcsi" aria-hidden="true">${icon('info', 's')}</span><div><span class="chip ok">${icon('okcircle', 's')}<span>Works here</span></span><p>For video games built with the shared model catalogue: every model, nested ones included, counts as used only with a native place in the game, a working interaction and evidence of it, and only while its original is in the manifest. A copy that only sits in storage never counts.</p><p class="cap"><b>What runs here:</b> the ledger check on the sample ledger or on a CSV or JSON ledger and a manifest of original hashes you pick, captures attached as evidence, and the refusal to count a storage-only copy. This slicer is not a game, so it has no ledger of its own; printing a model from a game is still an ordinary 3MF import.</p></div></section>`;
    page({
      file: 'game-models.html', title: 'Shared game model catalogue', active: 'tools', scripts: ['rbxcat-core.js', 'rbxcat.js'],
      desc: 'Check a shared game model ledger: every model and nested model needs a native place, a working interaction, evidence and its original, and a storage-only copy never counts.',
      body: `<div class="mcpage rcpage" data-rc>
${head('Every shared model, meaningfully used', 'Each model in the catalogue, nested ones included, needs a native place, a working interaction and evidence.')}
${scope}
<div class="mcgrid rcgrid">
  <section class="card rclist" data-scope data-noun="models" aria-labelledby="h-rcl">
    <div class="head"><div><h2 id="h-rcl">Model ledger</h2><p class="cap" data-count></p></div>${searchBox('Search the models', 'Search the models')}</div>
    <p class="cap pmsrc"><span>${icon('file', 's')}</span><span data-rc-src>The sample ledger</span></p>
    <p class="pmres" data-rc-sum role="status"></p>
    <div class="rccounts" data-rc-counts></div>
    <div class="mcfield" data-rc-show><span class="cap">Show</span><div class="pmcombo">${combo('Models to show', [{ value: 'all', label: 'Every model', icon: 'list' }, { value: 'integrated', label: 'Integrated', icon: 'okcircle' }, { value: 'pending', label: 'Pending', icon: 'time' }, { value: 'unavailable', label: 'Unavailable', icon: 'error' }])}</div></div>
    <ul class="pmdirs rcl" data-rc-list></ul>
    <p class="cap" data-empty hidden>No model matches this search and filter.</p>
    <div class="mcbtns"><label class="btn tone needs-js mcfile">${icon('file', 's')}<span>Pick a ledger</span><input type="file" accept=".csv,.json,text/csv,application/json" data-rc-ledger></label><label class="btn tone needs-js mcfile">${icon('key', 's')}<span>Pick a manifest</span><input type="file" accept=".txt,.csv,text/plain" data-rc-manifest></label><button type="button" class="btn text needs-js" data-rc-sample>${icon('reset', 's')}<span>Use the sample</span></button></div>
    <p class="cap">A ledger is CSV with name, parent, destination, interaction, evidence and hash columns, where parent names the model a nested one belongs to, or JSON with a models list. A manifest lists the original hashes, one per line.</p>
  </section>
  <div class="rcside">
    <section class="card rcdetail" aria-label="Selected model" data-rc-detail></section>
    <section class="card rcstore" aria-labelledby="h-rcs">
      <div class="mrhlrow"><span id="h-rcs">Count a storage-only copy as used</span><button type="button" class="switch needs-js" role="switch" aria-checked="false" aria-labelledby="h-rcs" data-rc-storage><span class="thumb">${icon('check', 's')}</span></button></div>
      <p class="rcstamp" aria-hidden="true">Not proof of use</p>
      <p class="cap rcref" data-rc-refused role="status" hidden></p>
      <p class="cap">A copy that only sits in server or replicated storage has no place a player meets it, so it never counts, whatever this switch says.</p>
      <div class="mcbtns"><button type="button" class="btn fill shine needs-js" data-rc-save>${icon('download', 's')}<span>Save the ledger</span></button></div>
    </section>
  </div>
</div>
<noscript><p class="cap">The ledger check needs JavaScript.</p></noscript>
</div>`,
    });
  }

  // ---------------------------------------------------------------- Employment resume label
  // In apps that handle job applications, owned labels say "employment resume"; file names and technical
  // names never change; a toggle brings the plain word back and is kept. The wording check runs on any
  // app's strings (src/joblabel-core.js, src/joblabel.js). This slicer has no job workflow: its workspaces
  // are scanned at build time, and every "Resume" in them is the verb, as in carrying on with something paused.
  {
    const JL = createRequire(import.meta.url)('./src/joblabel-core.js');
    const ui = join(here, '..', 'app', 'ui');
    const html = readFileSync(join(ui, 'index.html'), 'utf8');
    const part = (id) => { const a = html.indexOf(`<section id="ws-${id}"`); if (a < 0) return ''; const b = html.indexOf('<section id="ws-', a + 10); return html.slice(a, b < 0 ? undefined : b); };
    const file = (n) => { try { return { path: `app/ui/${n}`, text: readFileSync(join(ui, n), 'utf8') }; } catch { return null; } };
    const WS = [
      ['Home', 'Recent projects and the start page', 'home', ['home.js']],
      ['Prepare', 'Plates, models and slicing settings', 'prepare', ['preparepanel.js', 'editor.js', 'plate.js', 'plate-controls.js', 'slicequeue.js']],
      ['Preview', 'The sliced result, layer by layer', 'preview', ['preview.js', 'previewpage.js']],
      ['Device', 'One printer, its camera and print job', 'device', ['device.js', 'camera.js', 'doorcards.js', 'jobqueue.js']],
      ['Multi-device', 'Many printers at once', 'farm', ['farm.js']],
      ['Project', 'Project files, notes and history', 'project', ['project.js', 'projecttabs.js', 'notes.js']],
      ['Calibration', 'Printer and Ink calibration', 'calib', ['calibration.js']],
      ['Tools', 'Converters and helpers', 'tools', ['tools.js', 'convert.js']],
    ].map(([name, what, id, js]) => ({ name, what, files: [{ path: `app/ui/index.html#ws-${id}`, text: part(id) }, ...js.map(file).filter(Boolean)] }));
    const scan = JL.scan(WS);
    const shared = JL.scan([{ name: 'Shared window and first start', what: 'The window around the workspaces', files: ['firststart.js', 'shell.js', 'app.js', 'voice.js'].map(file).filter(Boolean) }]).rows[0];
    const rowHtml = (r, n) => `<li data-item data-text="${esc(`${r.name} ${r.what} ${r.job ? 'job wording' : 'no job wording'}`)}" style="--d:${(n * 0.05).toFixed(2)}s"><details class="jlws"><summary><span class="jlwi" aria-hidden="true">${icon(r.job ? 'warn' : 'okcircle', 's')}</span><span class="w"><strong>${esc(r.name)}</strong><span class="cap">${esc(r.what)}. ${r.files} file${r.files === 1 ? '' : 's'} scanned, ${r.verb} use${r.verb === 1 ? '' : 's'} of the verb resume.</span></span><span class="chip ${r.job ? 'warn' : 'ok'}">${r.job ? `${r.job} to look at` : 'No job wording'}</span></summary>${r.hits.length ? `<ul class="jlhits">${r.hits.slice(0, 8).map((h) => `<li><span class="chip ${h.kind === 'verb' ? 'mute' : 'warn'}">${h.kind === 'verb' ? 'Verb' : h.kind === 'job' ? 'Job document' : 'Unclear'}</span><code>${esc(h.ctx.trim())}</code><span class="cap">${esc(h.file)}</span></li>`).join('')}</ul>` : '<p class="cap">The word does not appear here.</p>'}</details></li>`;
    const scope = `<section class="card mcscope" aria-label="Scope check"><span class="mcsi" aria-hidden="true">${icon('info', 's')}</span><div><span class="chip ok">${icon('okcircle', 's')}<span>Works here</span></span><p>In apps that handle job applications, every owned label, action and screen-reader name says employment resume, on by default and kept across visits, with a toggle back to the plain word. The person's own file names and technical names are never renamed.</p><p class="cap"><b>What runs here:</b> the wording check and the toggle on the example job app and on any strings you paste. This slicer has no job workflow, so the rule does not touch it: the scan below reads its workspaces as they were when this website was built, and every Resume there means carrying on with something paused, such as a print.</p></div></section>`;
    page({
      file: 'job-label.html', title: 'Employment resume label', active: 'tools', scripts: ['joblabel-core.js', 'joblabel.js'],
      desc: 'Check job app wording for the employment resume label, with a kept toggle, file names never renamed, and a scan showing this slicer has no job wording.',
      body: `<div class="mcpage jlpage" data-jl>
${head('Employment resume label', 'A wording rule for job-related apps. Here it runs on an example job app and on any strings you paste.')}
${scope}
<div class="mcgrid jlgrid">
  <div class="jlmain">
    <section class="card jlapp" aria-labelledby="h-jla">
      <div class="rbhead"><div><span class="cap">Illustration, another kind of app</span><h2 id="h-jla">Example job app</h2></div><span class="chip mute">${icon('desktop', 's')}<span data-jl-wintitle></span></span></div>
      <div class="jlwin">
        <nav class="jlnav" aria-label="Example job app"><span>${icon('home', 's')}<span>Overview</span></span><span>${icon('search', 's')}<span>Openings</span></span><span>${icon('checklist', 's')}<span>Applications</span></span><span class="on">${icon('file', 's')}<span data-jl-nav></span></span></nav>
        <div class="jlbody">
          <h3 data-jl-head></h3>
          <p class="cap" data-jl-sub></p>
          <div class="jlfile"><span class="jlfi" aria-hidden="true">${icon('pdf', 's')}</span><span class="w"><strong data-jl-fname></strong><span class="cap">File name stays exactly as uploaded. PDF, 182 KB</span></span></div>
          <button type="button" class="btn fill shine needs-js" data-jl-upload>${icon('upload', 's')}<span data-jl-uplabel></span></button>
          <p class="cap">Screen reader name: <q data-jl-aria></q></p>
        </div>
      </div>
      <div class="mrhlrow jlsw"><span id="jl-on">Use employment resume wording</span><button type="button" class="switch needs-js" role="switch" aria-checked="true" aria-labelledby="jl-on" data-jl-on><span class="thumb">${icon('check', 's')}</span></button></div>
      <p class="cap" data-jl-kept>Default: on in every job-related app, kept on your next visit.</p>
    </section>
    <section class="card jlstrings" aria-labelledby="h-jls">
      <div class="rbhead"><h2 id="h-jls">Every string, before and after</h2><span class="chip mute" data-jl-changed></span></div>
      <div class="mcfield" data-jl-show><span class="cap">Show</span><div class="pmcombo">${combo('Strings to show', [{ value: 'all', label: 'All strings', icon: 'list' }, { value: 'changed', label: 'Changed wording', icon: 'edit' }, { value: 'kept', label: 'Never renamed', icon: 'lock' }])}</div></div>
      <ul class="jlrows" data-jl-rows></ul>
      <label class="pmlab"><span class="cap">Your app's strings, one per line, as kind: text. Kinds are label, action, aria, title, file and id.</span><textarea class="tin jlta" rows="7" spellcheck="false" maxlength="20000" aria-label="Your app's strings" data-jl-src></textarea></label>
      <div class="mcbtns"><button type="button" class="btn fill shine needs-js" data-jl-check>${icon('play', 's')}<span>Check these strings</span></button><button type="button" class="btn tone needs-js" data-jl-copy>${icon('copy', 's')}<span>Copy the result</span></button><button type="button" class="btn text needs-js" data-jl-reset>${icon('reset', 's')}<span>Back to the example</span></button></div>
    </section>
  </div>
  <div class="jlside">
    <section class="card jlkeep" aria-labelledby="h-jlk">
      <h2 id="h-jlk">Never renamed</h2>
      <ul class="jlkl"><li><span class="jlwi" aria-hidden="true">${icon('lock', 's')}</span><span class="w"><strong>File names</strong><span class="cap">The person's own documents keep the name they uploaded.</span></span></li><li><span class="jlwi" aria-hidden="true">${icon('lock', 's')}</span><span class="w"><strong>Technical interfaces</strong><span class="cap">Names such as resume_id in data and code stay as they are.</span></span></li></ul>
    </section>
    <section class="card jlscan" data-scope data-noun="workspaces" aria-labelledby="h-jlw">
      <div class="head"><div><h2 id="h-jlw">Workspaces in this slicer</h2><p class="cap" data-count></p></div>${searchBox('Search the workspaces', 'Search the workspaces')}</div>
      <p class="jlres" data-state="${scan.carrying ? 'warn' : 'ok'}">${scan.carrying} of ${scan.total} workspaces carry job wording</p>
      <p class="cap">Scanned when this website was built: ${scan.verbs} uses of resume, all the verb, as in carrying on with a paused print or queue. Renaming those would be wrong, which is why the rule stays with job apps.</p>
      <ul class="jlwsl" data-jl-ws>${scan.rows.map(rowHtml).join('')}</ul>
      <p class="cap" data-empty hidden>No workspace matches this search.</p>
      <p class="cap jlshared">Also scanned: ${esc(shared.name.toLowerCase())}, ${shared.verb} use${shared.verb === 1 ? '' : 's'} of the verb and ${shared.job} of the job document.</p>
    </section>
    <section class="card jlwhat" aria-labelledby="h-jlx">
      <h2 id="h-jlx">What would bring it in scope</h2>
      <ul class="jlkl"><li><span class="jlwi" aria-hidden="true">${icon('flag', 's')}</span><span class="w">A job-related workflow inside the app, such as applying for work or managing a CV.</span></li><li><span class="jlwi" aria-hidden="true">${icon('label', 's')}</span><span class="w">An owned label, button or screen-reader name that says Resume and means the document.</span></li><li><span class="jlwi" aria-hidden="true">${icon('checklist', 's')}</span><span class="w">Then the rule needs: default on, a visible toggle back, and the choice kept after restart.</span></li></ul>
    </section>
  </div>
</div>
<noscript><p class="cap">The wording check needs JavaScript. The scan above is complete without it.</p></noscript>
</div>`,
    });
  }

  // ---------------------------------------------------------------- Project memory folders
  // Each project keeps a scoped profile under memory/projects/<name>/: README.md (required),
  // lessons.md (optional) and private/ (optional, never mirrored). The layout check, the public mirror
  // and the new folder maker run here for real on a folder the visitor picks (src/projmem-core.js,
  // src/projmem.js). Nothing is sent anywhere.
  {
    const scope = `<section class="card mcscope" aria-label="Scope check"><span class="mcsi" aria-hidden="true">${icon('info', 's')}</span><div><span class="chip ok">${icon('okcircle', 's')}<span>Works here</span></span><p>Each project gets its own folder under memory/projects, with a scoped profile README, optional verified lessons, and an optional private snapshot that stays with the repository and never reaches the public mirror. Project folders never speak for every project: that belongs in the shared rules.</p><p class="cap"><b>What runs here:</b> pick a memory/projects folder from your computer, or use the samples. The layout check, the mirror view, saving the public mirror and making a new project's folder all run in this tab. This rule is for the shared rules repository, so this slicer has no folder of its own here.</p></div></section>`;
    page({
      file: 'project-memory.html', title: 'Project memory folders', active: 'tools', scripts: ['exports-core.js', 'projmem-core.js', 'projmem.js'],
      desc: 'Check a memory/projects folder layout for real: scoped profile READMEs, verified lessons, private snapshots kept out of the public mirror, and a maker for a new project folder.',
      body: `<div class="mcpage pmpage" data-pm>
${head('Project memory folders', 'One folder per project, a scoped profile in each, and private snapshots that never reach the mirror.')}
${scope}
<div class="mcgrid pmgrid">
  <section class="card pmlist" data-scope data-noun="folders" aria-labelledby="h-pml">
    <div class="head"><div><h2 id="h-pml">memory/projects</h2><p class="cap" data-count></p></div>${searchBox('Search the project folders', 'Search the folders')}</div>
    <p class="cap pmsrc"><span>${icon('folder', 's')}</span><span data-pm-src>The samples</span></p>
    <div class="mcbtns"><label class="btn tone needs-js mcfile">${icon('folder', 's')}<span>Pick a folder</span><input type="file" webkitdirectory multiple data-pm-pickdir></label><button type="button" class="btn text needs-js" data-pm-sample>${icon('reset', 's')}<span>Use the samples</span></button></div>
    <ul class="pmdirs" data-pm-dirs></ul>
    <p class="cap" data-empty hidden>No folder matches.</p>
  </section>
  <div class="pmside">
    <section class="card pmfiles" aria-labelledby="h-pmf">
      <div class="rbhead"><div><span class="cap">Project folder</span><h2 id="h-pmf" data-pm-sel>garden-planner</h2></div><div class="seg needs-js" role="group" aria-label="View" data-pm-view><button type="button" aria-pressed="true">${icon('database', 's')}<span>Repository</span></button><button type="button" aria-pressed="false">${icon('globe', 's')}<span>Public mirror</span></button></div></div>
      <p class="cap" data-pm-viewnote>Repository view: everything the folders hold.</p>
      <div class="mcfield" data-pm-show><span class="cap">Show</span><div class="pmcombo">${combo('Files to show', [{ value: 'all', label: 'All files', icon: 'list' }, { value: 'req', label: 'Required only', icon: 'check' }, { value: 'opt', label: 'Optional only', icon: 'circle' }])}</div></div>
      <ul class="pmfl" data-pm-files></ul>
      <div class="pmscope"><span class="cap">Scope this profile states</span><p data-pm-scope></p></div>
    </section>
    <section class="card pmcheck" aria-labelledby="h-pmc">
      <div class="rbhead"><h2 id="h-pmc">Layout check</h2><button type="button" class="btn fill shine needs-js" data-pm-run>${icon('play', 's')}<span>Run the layout check</span></button></div>
      <p class="pmres" data-pm-res role="status"></p>
      <ol class="mcsteps pmsteps" data-pm-checks></ol>
      <div class="mcbtns"><button type="button" class="btn tone needs-js" data-pm-mirror>${icon('download', 's')}<span>Save the public mirror</span></button></div>
    </section>
    <section class="card pmnew" aria-labelledby="h-pmn">
      <h2 id="h-pmn">New project folder</h2>
      <p class="cap">Makes memory/projects/&lt;name&gt;/README.md with a Scope section, and lessons.md if you want it. A scope that speaks for every project is refused.</p>
      <label class="pmlab"><span class="cap">Folder name</span><input class="tin" type="text" maxlength="63" placeholder="label-maker" autocomplete="off" spellcheck="false" data-pm-name></label>
      <label class="pmlab"><span class="cap">Scope</span><textarea class="tin pmta" rows="3" maxlength="600" spellcheck="false" placeholder="What this one project covers." data-pm-scopein></textarea></label>
      <div class="mrhlrow"><span id="pm-ls">Add lessons.md for verified methods</span><button type="button" class="switch needs-js" role="switch" aria-checked="true" aria-labelledby="pm-ls" data-pm-lessons><span class="thumb">${icon('check', 's')}</span></button></div>
      <div class="mcbtns"><button type="button" class="btn fill shine needs-js" data-pm-make>${icon('plus', 's')}<span>Make the folder</span></button></div>
      <p class="pmmade" data-pm-made role="status"></p>
    </section>
  </div>
</div>
<noscript><p class="cap">The check and the folder maker need JavaScript.</p></noscript>
</div>`,
    });
  }

  // ---------------------------------------------------------------- README opens with the prompt banner
  // The shared rules' README must open with a banner linking the prompt edition, with the managed word
  // list block beneath it and nothing above it. The check and the apply step run here for real on any
  // README (src/banner-core.js, src/banner.js); this repository's own line 1 is embedded at build time.
  {
    const ownLine = readFileSync(join(here, '..', 'README.md'), 'utf8').split(/\r?\n/)[0];
    const scope = `<section class="card mcscope" aria-label="Scope check"><span class="mcsi" aria-hidden="true">${icon('info', 's')}</span><div><span class="chip ok">${icon('okcircle', 's')}<span>Works here</span></span><p>The README of the shared rules opens with a level one heading that links the prompt edition, so anyone pasting the rules into a prompt starts there. The apply step keeps the managed word list block right beneath that banner, and nothing is ever put above it.</p><p class="cap"><b>What runs here:</b> the first-line check, the apply step and the refusal, on any README you paste or write. This rule is for the shared rules, not for this slicer, whose own README is checked below and rightly has no banner.</p></div></section>`;
    page({
      file: 'readme-banner.html', title: 'README opens with the prompt banner', active: 'tools', scripts: ['banner-core.js', 'banner.js'],
      desc: 'Check that a README opens with the prompt banner, keep the managed word list block beneath it with the apply step, and see a line above the banner refused.',
      body: `<div class="mcpage rbpage" data-rb data-own="${esc(ownLine)}">
${head('README opens with the prompt banner', 'Line 1 links the prompt edition. The word list block sits beneath it. Nothing goes above it.')}
${scope}
<div class="mcgrid rbgrid">
  <section class="card rbedit" aria-labelledby="h-rbe">
    <div class="rbhead"><div><span class="cap">Shared rules repository, README.md</span><h2 id="h-rbe">README</h2></div><div class="seg needs-js" role="group" aria-label="View" data-rb-seg><button type="button" aria-pressed="true">${icon('eye', 's')}<span>Rendered</span></button><button type="button" aria-pressed="false">${icon('edit', 's')}<span>Source</span></button></div></div>
    <div class="rbl1"><span class="cap">Line 1, the only line the check reads</span><code data-rb-l1></code><p class="rbcheck" data-rb-check></p></div>
    <div class="rbview" data-rb-view></div>
    <textarea class="tin rbsrc" rows="18" spellcheck="false" maxlength="20000" aria-label="README source" data-rb-src hidden></textarea>
    <div class="mcbtns">
      <button type="button" class="btn fill shine needs-js" data-rb-apply>${icon('play', 's')}<span>Run the apply step</span></button>
      <button type="button" class="btn tone needs-js" data-rb-below>${icon('plus', 's')}<span>Insert a line below the cursor</span></button>
      <button type="button" class="btn text needs-js" data-rb-above>${icon('warn', 's')}<span>Try a line above the banner</span></button>
    </div>
    <div class="rbstatus" data-rb-status data-state="idle" role="status"><span data-rb-sti aria-hidden="true">${icon('info', 's')}</span><span data-rb-st>Line 1 is the banner. Edit the source, or try the buttons.</span></div>
    <div class="mcbtns">
      <button type="button" class="btn tone needs-js" data-rb-save>${icon('download', 's')}<span>Save README.md</span></button>
      <button type="button" class="btn text needs-js" data-rb-copy>${icon('copy', 's')}<span>Copy</span></button>
      <button type="button" class="btn text needs-js" data-rb-reset>${icon('reset', 's')}<span>Back to the sample</span></button>
    </div>
  </section>
  <div class="rbside">
    <section class="card rbwords" aria-labelledby="h-rbw">
      <div class="rbhead"><h2 id="h-rbw">Managed word list block</h2><span class="chip mute" data-rb-block></span></div>
      <p class="cap">The apply step writes these words into the block, right beneath the banner, and replaces any old block wherever it was.</p>
      <ul class="rbwlist" data-rb-words></ul>
      <div class="rbadd"><input class="tin" type="text" maxlength="60" placeholder="Add a word" aria-label="Add a word" autocomplete="off" spellcheck="false" data-rb-add><button type="button" class="btn tone needs-js" data-rb-addbtn>${icon('plus', 's')}<span>Add</span></button></div>
    </section>
    <section class="card rbout" data-scope data-noun="headings" aria-labelledby="h-rbo">
      <div class="head"><div><h2 id="h-rbo">README outline</h2><p class="cap" data-count></p></div>${searchBox('Search the headings', 'Search the headings')}</div>
      <ol class="rbolist" data-rb-outline></ol>
      <p class="cap" data-empty hidden>No heading matches.</p>
    </section>
    <section class="card rbown" aria-labelledby="h-rbn">
      <h2 id="h-rbn">This repository's README</h2>
      <p class="cap">Line 1 as it was when this website was built, checked the same way.</p>
      <code class="rbowncode" data-rb-own></code>
      <p data-rb-ownres></p>
    </section>
  </div>
</div>
<noscript><p class="cap">The check and the apply step need JavaScript.</p></noscript>
</div>`,
    });
  }

  // ---------------------------------------------------------------- Website as a desktop app
  // A private repository ships its website as a desktop app instead of hosting it. This repository is
  // public, so the rule is a what-if here; the checks and the wrapper are real (src/privapp-core.js,
  // src/privapp.js).
  {
    const scope = `<section class="card mcscope" aria-label="Scope check"><span class="mcsi" aria-hidden="true">${icon('info', 's')}</span><div><span class="chip warn">${icon('warn', 's')}<span>Works in part here</span></span><p>A private repository's website ships as a small desktop app that opens its pages from the files inside it, because hosting a private repository's pages needs a paid plan, and private pages are never put on a public host instead. This repository is public, so its website is hosted and the rule is a what-if.</p><p class="cap"><b>What runs here:</b> the rule checked against this website for real, its real list of pages, a window that opens three real pages and checks every file they loaded, and the desktop wrapper you can save. The wrapper was run against this website and opened all three pages with no network request, but it has not been packaged on Windows yet.</p></div></section>`;
    page({
      file: 'private-app.html', title: 'Website as a desktop app', active: 'tools', scripts: ['exports-core.js', 'privapp-core.js', 'privapp.js'],
      desc: 'A private repository ships its website as a desktop app instead of hosting it. Check the rule against this website, open its pages in a window that checks every file, and save the desktop wrapper.',
      body: `<div class="mcpage papage" data-pa>
${head('Website as a desktop app', 'A private repository ships its website as a desktop app instead of hosting it.')}
${scope}
<div class="mcgrid pagrid">
  <section class="card pavis" aria-labelledby="h-pav">
    <div class="pahead"><span class="chip warn" data-pa-scopelbl>Out of scope for this website today</span><h2 id="h-pav">Repository visibility</h2></div>
    <div class="seg needs-js" role="group" aria-label="Repository visibility" data-pa-vis><button type="button" aria-pressed="true">${icon('globe', 's')}<span>Public, the real setting</span></button><button type="button" aria-pressed="false">${icon('lock', 's')}<span>Private, what-if</span></button></div>
    <p data-pa-scope>This repository is public, so its website is hosted on GitHub Pages.</p>
    <h3 class="pah" data-pa-head>Checking</h3>
    <ul class="parules" data-pa-rules></ul>
  </section>
  <section class="card painv" data-scope data-noun="pages" aria-labelledby="h-pai">
    <div class="head"><div><span class="cap">Read from this website now</span><h2 id="h-pai">Content the website carries</h2><p class="cap" data-count></p></div>${searchBox('Search the pages', 'Search the pages')}</div>
    <p class="cap" data-pa-invcap></p>
    <ul class="pafiles" data-pa-inv></ul>
    <p class="cap" data-empty hidden>No page matches this search.</p>
  </section>
  <section class="card paflow" aria-labelledby="h-paf">
    <h2 id="h-paf">How it ships</h2>
    <p class="cap" data-pa-flowcap>The route this public repository takes</p>
    <ol class="mcsteps pasteps" data-pa-steps></ol>
    <p class="panever">${icon('shield', 's')}<span>Private pages are never put on a public host to get around the paid plan.</span></p>
  </section>
  <section class="card pawin" aria-labelledby="h-paw">
    <h2 id="h-paw" data-pa-wintitle>Hosted site on GitHub Pages</h2>
    <p class="cap">Real pages of this website. Links inside them work in this window.</p>
    <div class="pachrome">
      <div class="pabar"><span class="padots" aria-hidden="true"><i></i><i></i><i></i></span><code data-pa-addr>index.html</code><span class="chip ok">${icon('cloud', 's')}<span>No remote file</span></span></div>
      <div class="seg needs-js" role="group" aria-label="Page to open" data-pa-route><button type="button" aria-pressed="true">${icon('home', 's')}<span>Home</span></button><button type="button" aria-pressed="false">${icon('book', 's')}<span>Docs article</span></button><button type="button" aria-pressed="false">${icon('article', 's')}<span>Feature article</span></button></div>
      <iframe class="paframe" data-pa-frame data-preview title="Website preview" loading="lazy"></iframe>
    </div>
    <div class="mcbtns"><button type="button" class="btn fill shine needs-js" data-pa-launch>${icon('play', 's')}<span>Open the hosted site's three pages</span></button></div>
    <div class="bnidres" data-pa-result data-state="idle" role="status"><span class="vdicon" aria-hidden="true">${icon('verified', 's')}</span><span class="w"><strong data-pa-rt>Not opened yet</strong><span class="cap" data-pa-rs>Opens home, a docs article and a feature article and checks every file each one loaded.</span></span></div>
  </section>
  <section class="card pasave" aria-labelledby="h-pas">
    <h2 id="h-pas">The desktop wrapper</h2>
    <p class="cap">For a private copy of this repository: a small Electron app that opens the built website from its own files, refuses every other request, an offline check and one build script. Put the folder next to <code>build.bat</code> and run <code>build-private-app.bat</code>.</p>
    <ul class="pafiles" data-pa-files></ul>
    <div class="mcbtns"><button type="button" class="btn tone needs-js" data-pa-save>${icon('download', 's')}<span>Save the wrapper as a zip</span></button></div>
  </section>
</div>
<noscript><p class="cap">The checks on this page need JavaScript. The list of pages is on the Docs and Features pages.</p></noscript>
</div>`,
    });
  }

  // ---------------------------------------------------------------- Everything bundled, works offline
  // The app's run-time tools ship inside the installer and are found by the app's own lookups, never
  // downloaded; the build tools are fetched once, checked and kept. This page checks the website's own
  // files for real and plays the app's lookups (src/bundle-core.js, src/bundle.js).
  {
    const scope = `<section class="card mcscope" aria-label="Scope check"><span class="mcsi" aria-hidden="true">${icon('info', 's')}</span><div><span class="chip warn">${icon('warn', 's')}<span>Works in part here</span></span><p>The installed app carries its engine, its slicing engine and its video decoder in its resources folder and finds them there, so slicing and the camera keep working with the network cable out. A build on a new PC fetches its tools once, checks each against the SHA-256 pinned in <code>build.manifest.json</code>, and keeps them.</p><p class="cap"><b>What runs here:</b> a real check of every file this page loaded, the app's own lookup order for each tool, the first build with the network on or off, and a SHA-256 check of a download you pick. The website cannot look inside your installed app, so the tool lookups are played with sample paths.</p></div></section>`;
    const sw = (attr, id, label, on) => `<div class="mcsw"><span id="${id}">${esc(label)}</span><button type="button" class="switch needs-js" role="switch" aria-checked="${on ? 'true' : 'false'}" aria-labelledby="${id}" ${attr}><span class="thumb">${icon('check', 's')}</span></button></div>`;
    page({
      file: 'bundled.html', title: 'Everything bundled, works offline', active: 'tools', scripts: ['bundle-core.js', 'bundle.js'],
      desc: 'The app carries every tool it needs and finds its own copy first. Check this website\'s own files, see how the app finds each tool offline, and check a download by its SHA-256.',
      body: `<div class="mcpage bnpage" data-bn>
${head('Everything bundled, works offline', 'The app finds its own copy of each tool first, so it keeps working with the network cable out.')}
${scope}
<div class="mcgrid bngrid">
  <section class="card bnsite" data-scope data-noun="files" aria-labelledby="h-bns">
    <div class="head"><div><span class="cap">Checked in your browser now</span><h2 id="h-bns">This website</h2><p class="cap" data-count></p></div>${searchBox('Search the files', 'Search the files')}</div>
    <div class="bnstat"><span class="chip" data-bn-online></span><strong data-bn-sitehead>Checking</strong></div>
    <ul class="bnfiles" data-bn-files></ul>
    <p class="cap" data-empty hidden>No file matches.</p>
    <button type="button" class="btn tone needs-js" data-bn-recheck>${icon('reset', 's')}<span>Check again</span></button>
  </section>
  <section class="card bntools" data-scope data-noun="tools" aria-labelledby="h-bnt">
    <div class="head"><div><span class="cap">Settings, About this install</span><h2 id="h-bnt">Bundled tools</h2><p class="cap" data-count></p></div>${searchBox('Search the tools', 'Search the tools')}</div>
    <div class="bnctl">
      ${sw('data-bn-net', 'bn-net', 'Network cable', true)}
      <div class="mcfield"><span class="lbl">Simulate a missing copy</span><div data-bn-miss>${combo('Missing copy', [{ value: '', label: 'Nothing missing', icon: 'okcircle' }, { value: 'engine', label: 'Engine', icon: 'desktop' }, { value: 'slicer', label: 'Slicing engine', icon: 'grid' }, { value: 'ffmpeg', label: 'Video decoder', icon: 'eye' }])}</div></div>
      <div class="mcfield"><span class="lbl">Set an override variable</span><div data-bn-env>${combo('Override', [{ value: '', label: 'No variable set', icon: 'text' }, { value: 'BSG_ENGINE', label: 'BSG_ENGINE', icon: 'text' }, { value: 'BSG_SLICER', label: 'BSG_SLICER', icon: 'text' }, { value: 'BSG_FFMPEG', label: 'BSG_FFMPEG', icon: 'text' }])}</div></div>
    </div>
    <div class="bnsum"><span class="bnpill" data-bn-pill></span><strong data-bn-resolved></strong><span class="cap">Required tools found right now (sample paths)</span></div>
    <ul class="bntlist" data-bn-tools></ul>
    <p class="cap" data-empty hidden>No tool matches this search.</p>
    <button type="button" class="btn text needs-js" data-bn-reset>${icon('reset', 's')}<span>Reset</span></button>
  </section>
  <section class="card bnbuild" aria-labelledby="h-bnb">
    <h2 id="h-bnb">First build on a new PC</h2>
    <p class="cap">What the build assistant does for each pinned download. The network cable switch above counts here too.</p>
    ${sw('data-bn-kept', 'bn-kept', 'Downloads already kept in the toolchain folder', false)}
    <ol class="mcsteps bnsteps" data-bn-build></ol>
  </section>
  <section class="card bnid" aria-labelledby="h-bni">
    <h2 id="h-bni">Check a download for an offline build</h2>
    <p class="cap">Downloaded a tool on another PC? Pick the zip. Its SHA-256 is worked out in this tab and compared with the pinned ones. Nothing leaves the tab.</p>
    <div class="mcbtns"><label class="btn tone needs-js mcfile">${icon('file', 's')}<span>Pick a file</span><input type="file" data-bn-pick></label></div>
    <div class="bnidres" data-bn-idres data-state="idle" role="status"><span class="vdicon" aria-hidden="true" data-bn-idi>${icon('verified', 's')}</span><span class="w"><strong data-bn-idt>No file picked</strong><code class="cap" data-bn-ids></code></span></div>
  </section>
</div>
<noscript><p class="cap">The examples on this page need JavaScript. Nothing here runs without it.</p></noscript>
</div>`,
    });
  }

  // ---------------------------------------------------------------- Publishing to a forge
  // Share a project's printer and ink profiles as a repository on GitHub, GitLab or Codeberg under an
  // account picked from several signed in at once; tokens stay in the system credential store. The
  // route (Fork, or Copy and push) is decided and reported with its reason (src/forge-core.js,
  // src/forge.js). Signing in and pushing need the app.
  {
    const scope = `<section class="card mcscope" aria-label="Scope check"><span class="mcsi" aria-hidden="true">${icon('info', 's')}</span><div><span class="chip warn">${icon('warn', 's')}<span>Works in part here</span></span><p>The app will publish a project's printer and ink profiles as a repository under any account you are signed in with, on GitHub, GitLab or Codeberg. Each account's token lives only in Windows Credential Manager. It forks the profile library when it can and pushes a copy when it cannot, and it always says which it did and why.</p><p class="cap"><b>What runs here:</b> the forge's own rules for names and visibility, the route decision with its reason, the exact API calls and git commands, and the real repository files, which you can save as a zip and push yourself. The accounts are samples: signing in and pushing need the app and your sign-in, so the website does neither.</p></div></section>`;
    const accts = [['gh-maker', 'maker-one on GitHub', 'globe'], ['gl-workshop', 'workshop-two on GitLab', 'globe'], ['cb-studio', 'studio-three on Codeberg', 'globe']].map(([value, label, ic]) => ({ value, label, icon: ic }));
    const ownersOf = { 'gh-maker': ['maker-one', 'print-lab', 'acme-fab'], 'gl-workshop': ['workshop-two', 'bench-group'], 'cb-studio': ['studio-three'] };
    const seg = (attr, label, items) => `<div class="seg needs-js" role="group" aria-label="${esc(label)}" ${attr}>${items.map(([v, l, ic], n) => `<button type="button" data-value="${v}" aria-pressed="${n === 0}">${icon(ic, 's')}<span>${esc(l)}</span></button>`).join('')}</div>`;
    page({
      file: 'forge.html', title: 'Publishing to a forge', active: 'tools', scripts: ['exports-core.js', 'forge-core.js', 'forge.js'],
      desc: 'Share a project\'s printer and ink profiles as a repository under the account you pick. See the route it takes and why, the exact calls, and save the repository to push yourself.',
      body: `<div class="mcpage fgpage" data-fg>
${head('Publishing to a forge', 'Share this project\'s printer and ink profiles as a repository, under any account you are signed in with.')}
${scope}
<div class="mcgrid fggrid">
  <section class="card fgaccts" data-scope data-noun="accounts" aria-labelledby="h-fga">
    <div class="head"><div><h2 id="h-fga">Accounts</h2><p class="cap">Several can be signed in at once. <span data-count></span></p></div>${searchBox('Search accounts', 'Search accounts')}</div>
    <ul class="fglist" data-fg-list></ul>
    <p class="cap" data-empty hidden>No account matches this search.</p>
    <div class="mcbtns"><button type="button" class="btn tone needs-js" data-fg-add>${icon('plus', 's')}<span>Add account</span></button><button type="button" class="btn text needs-js" data-fg-restore hidden>${icon('reset', 's')}<span>Bring back the sample accounts</span></button></div>
    <div class="fgaddp" data-fg-addp hidden>
      ${seg('data-fg-addprov', 'Forge', [['github', 'GitHub', 'globe'], ['gitlab', 'GitLab', 'globe'], ['forgejo', 'Codeberg', 'globe']])}
      <ol class="mcsteps fgsign" data-fg-sign></ol>
    </div>
    <p class="fgkey">${icon('lock', 's')}<span><b>Tokens live only in Windows Credential Manager</b>, under <code data-fg-key></code>. Never in settings, a database or an export.</span></p>
    <p class="mcres" data-fg-ares role="status" hidden></p>
  </section>
  <section class="card fgpub" aria-labelledby="h-fgp">
    <h2 id="h-fgp">Publish to a forge</h2>
    <p class="cap">Project <b>Hinge bracket set</b>: <span data-fg-size></span></p>
    <div class="fgform">
      <div class="mcfield"><span class="lbl">Account</span><div data-fg-acct>${combo('Account', accts)}</div></div>
      <div class="mcfield"><span class="lbl">Owner</span>${Object.entries(ownersOf).map(([id, list], n) => `<div data-fg-owner="${id}"${n ? ' hidden' : ''}>${combo('Owner', list.map((o, i) => ({ value: o, label: o, icon: i ? 'folder' : 'home' })))}</div>`).join('')}</div>
      <label class="mcfield"><span class="lbl">Repository name</span><input class="tin" type="text" value="hinge-bracket-profiles" spellcheck="false" autocomplete="off" data-fg-name></label>
      <p class="cap fgnamecap" data-fg-namecap role="status"></p>
      <div class="mcfield"><span class="lbl">Visibility</span>${seg('data-fg-vis', 'Visibility', [['public', 'Public', 'globe'], ['private', 'Private', 'lock'], ['internal', 'Internal', 'shield']])}</div>
      <div class="mcfield"><span class="lbl">Route</span>${seg('data-fg-route', 'Route', [['fork', 'Fork', 'branch'], ['copy', 'Copy and push', 'upload']])}</div>
      <p class="cap" data-fg-routecap></p>
    </div>
    <button type="button" class="btn fill needs-js shiny" data-fg-go>${icon('upload', 's')}<span>Publish</span></button>
    <div class="fgrep" data-fg-rep data-state="idle" role="status">
      <span class="vdicon" aria-hidden="true" data-fg-repi>${icon('branch', 's')}</span>
      <span class="w"><strong data-fg-rept>Not published yet</strong><span class="cap" data-fg-repc>The route taken is always reported.</span></span>
    </div>
  </section>
  <section class="card fgcalls" aria-labelledby="h-fgc">
    <div class="owfh"><div><h2 id="h-fgc">What it sends</h2><p class="cap">The forge's own calls, then git. The token goes in a header from the credential store and is never written here.</p></div><button type="button" class="btn text needs-js" data-fg-copy disabled>${icon('copy', 's')}<span>Copy</span></button></div>
    <pre class="rnyaml fgcode" data-fg-code tabindex="0">Press Publish to see the calls.</pre>
  </section>
  <section class="card fgfiles" data-scope data-noun="files" aria-labelledby="h-fgf">
    <div class="head"><div><h2 id="h-fgf">The repository</h2><p class="cap" data-count></p></div>${searchBox('Search the files', 'Search the files')}</div>
    <ul class="fgflist" data-fg-files></ul>
    <p class="cap" data-empty hidden>No file matches.</p>
    <div class="mcbtns"><button type="button" class="btn tone needs-js" data-fg-zip>${icon('download', 's')}<span>Save the repository as a zip</span></button></div>
  </section>
</div>
<noscript><p class="cap">The examples on this page need JavaScript. Nothing here runs without it.</p></noscript>
</div>`,
    });
  }

  // ---------------------------------------------------------------- Local installer release
  // build-installer.bat builds the Windows installer on the owner's PC and publishes it as a GitHub
  // release only when the source is clean and pushed, then reads the release back. This page runs the
  // script's gates, hashes, notes, command and read back check for real (src/localrel-core.js,
  // src/localrel.js); building on Windows and uploading stay with the script.
  {
    const scope = `<section class="card mcscope" aria-label="Scope check"><span class="mcsi" aria-hidden="true">${icon('info', 's')}</span><div><span class="chip warn">${icon('warn', 's')}<span>Works in part here</span></span><p><code>build-installer.bat</code> builds the installer on your Windows PC and publishes it as a GitHub release only when the source is committed, pushed and not released yet. It stops before anything is uploaded when a check fails, and a release only counts once it is read back and every file matches.</p><p class="cap"><b>What runs here:</b> the script's checks in its own order with its own messages, real SHA-256 hashes, <code>SHA256SUMS.txt</code>, <code>release-notes.md</code>, the exact publish command, and the read back check against a release answer you paste. Building on Windows and uploading to GitHub need your PC and your GitHub sign-in, so the website does neither.</p></div></section>`;
    const sw = (attr, id, label) => `<div class="mcsw"><span id="${id}">${esc(label)}</span><button type="button" class="switch needs-js" role="switch" aria-checked="false" aria-labelledby="${id}" ${attr}><span class="thumb">${icon('check', 's')}</span></button></div>`;
    const scen = [['ok', 'Clean and pushed', 'okcircle'], ['dirty', 'Uncommitted changes', 'edit'], ['unpushed', 'HEAD not pushed', 'upload'], ['tag', 'Release exists', 'tag'], ['signin', 'gh not signed in', 'key'], ['missing', 'Package missing', 'file'], ['changed', 'Source changed', 'history'], ['readback', 'Read back differs', 'error']].map(([value, label, ic]) => ({ value, label, icon: ic }));
    page({
      file: 'local-release.html', title: 'Local installer release', active: 'tools', scripts: ['localrel-core.js', 'localrel.js'],
      desc: 'Build the Windows installer on your PC and publish it only when the source is clean and pushed. Run the script\'s checks, hash the files, and verify a release by reading it back.',
      body: `<div class="mcpage lrpage" data-lr>
${head('Local installer release', 'One command on your Windows PC builds the installer and publishes it, and refuses when the source and the release would not match.')}
${scope}
<div class="mcgrid lrgrid">
  <section class="card lrrun" aria-labelledby="h-lrr">
    <h2 id="h-lrr">Run build-installer.bat</h2>
    <p class="cap">Pick how your PC looks when you run it. Version <code data-lr-ver>0.1.0</code>, commit <code>7f3c2a1</code>, sample.</p>
    <div class="lrcombos">${combo('Situation', scen)}</div>
    ${sw('data-lr-nopub', 'lr-nopub', 'Build only (--no-publish)')}
    <p class="cap">With --no-publish the installer is built and hashed, and git, gh and the release are not checked.</p>
    <button type="button" class="btn fill needs-js shiny" data-lr-run>${icon('play', 's')}<span>Run the script</span></button>
    <ol class="mcsteps lrsteps" data-lr-steps></ol>
    <p class="mcres" data-lr-res role="status" hidden></p>
  </section>
  <section class="card lrlogc" aria-labelledby="h-lrl">
    <div class="owfh"><div><h2 id="h-lrl">Console</h2><p class="cap">What the script prints, line by line.</p></div><button type="button" class="btn text needs-js" data-lr-copylog>${icon('copy', 's')}<span>Copy</span></button></div>
    <pre class="rnyaml lrlog" data-lr-log tabindex="0">Press Run the script.</pre>
  </section>
  <section class="card lrfiles" data-scope data-noun="files" aria-labelledby="h-lrf">
    <div class="head"><div><h2 id="h-lrf">app\\dist\\squirrel-windows</h2><p class="cap" data-count></p></div>${searchBox('Search the files', 'Search the files')}</div>
    <ul class="lrlist" data-lr-files></ul>
    <p class="cap" data-empty hidden>No file matches.</p>
    <div class="mcbtns"><button type="button" class="btn tone needs-js" data-lr-sums disabled>${icon('download', 's')}<span>Save SHA256SUMS.txt</span></button><button type="button" class="btn tone needs-js" data-lr-notes disabled>${icon('article', 's')}<span>Save release-notes.md</span></button><button type="button" class="btn text needs-js" data-lr-cmd disabled>${icon('copy', 's')}<span>Copy publish command</span></button></div>
  </section>
  <section class="card lrback" aria-labelledby="h-lrb">
    <div class="owfh"><div><span class="cap">Read back after publishing</span><h2 id="h-lrb">GitHub release</h2></div><span class="chip" data-lr-backchip>${icon('time', 's')}<span>Not read yet</span></span></div>
    <dl class="vddl lrdl"><div><dt>Tag</dt><dd data-lr-tag>None yet</dd></div><div><dt>Target commit</dt><dd data-lr-target>None yet</dd></div><div><dt>Assets</dt><dd data-lr-assets>None yet</dd></div><div><dt>Notes</dt><dd data-lr-notesd>None yet</dd></div></dl>
    <label class="mcfield"><span class="lbl">Check a real release</span><textarea class="tin lrpaste" rows="5" spellcheck="false" data-lr-paste placeholder="Paste what gh api repos/OWNER/REPO/releases/tags/TAG prints"></textarea></label>
    <div class="mcbtns"><button type="button" class="btn fill needs-js" data-lr-verify>${icon('verified', 's')}<span>Verify the release</span></button><button type="button" class="btn text needs-js" data-lr-readcmd>${icon('copy', 's')}<span>Copy the read command</span></button></div>
    <p class="cap">It is checked against the files from the last run: the tag, the commit, not a draft, and every file by name, size and SHA-256.</p>
    <p class="mcres" data-lr-vres role="status" hidden></p>
  </section>
  <section class="card lrown" aria-labelledby="h-lro">
    <h2 id="h-lro">Check my own installer folder</h2>
    <p class="cap">Pick the files in your <code>app\\dist\\squirrel-windows</code> folder. They are hashed in this tab and never leave it.</p>
    <div class="mcbtns"><label class="btn tone needs-js mcfile">${icon('folder', 's')}<span>Pick files</span><input type="file" multiple data-lr-pick></label></div>
    <ul class="lrwant" data-lr-want></ul>
    <p class="mcres" data-lr-ores role="status" hidden></p>
  </section>
</div>
<noscript><p class="cap">The examples on this page need JavaScript. Nothing here runs without it.</p></noscript>
</div>`,
    });
  }

  // ---------------------------------------------------------------- Sealed builds on a public builder
  // A private project can build on a public builder: the payload is sealed with AES-256-GCM on the
  // owner's side under an opaque id, the builder opens it with a key kept as a secret, seals its output
  // the same way and returns it to the private repository, and a scan checks that no public file names
  // the private side (src/encbuild-core.js, src/encbuild.js).
  {
    const scope = `<section class="card mcscope" aria-label="Scope check"><span class="mcsi" aria-hidden="true">${icon('info', 's')}</span><div><span class="chip warn">${icon('warn', 's')}<span>Not in the app's release yet</span></span><p>The app's own repository is public, so its builds do not need this. If a product's repository is private, it can still build on a public builder that sees only sealed payloads and an opaque id, and the release goes back to the private repository. If the builder is not there, the run stops and says so. It never builds an unsealed installer instead.</p><p class="cap"><b>What runs here:</b> a real AES-256-GCM payload key made in this tab, a real sealed payload under an opaque id, the builder's own script that opens it, and a scan of every public file for private names. Starting a run on a builder needs a GitHub sign-in, so the website does not start one.</p></div></section>`;
    const fileOpts = [{ value: 'all', label: 'All files', icon: 'list' }, { value: 'public', label: 'Public', icon: 'globe' }, { value: 'sealed', label: 'Sealed', icon: 'lock' }];
    const sw = (attr, id, label) => `<div class="mcsw"><span id="${id}">${esc(label)}</span><button type="button" class="switch needs-js" role="switch" aria-checked="false" aria-labelledby="${id}" ${attr}><span class="thumb">${icon('check', 's')}</span></button></div>`;
    page({
      file: 'sealed-builds.html', title: 'Sealed builds on a public builder', active: 'tools', scripts: ['exports-core.js', 'encbuild-core.js', 'encbuild.js'],
      desc: 'A private project builds on a public builder that sees only sealed payloads and an opaque id. Seal a real payload, open it the way the builder does, and scan the builder for private names.',
      body: `<div class="mcpage ebpage" data-eb data-view="owner">
${head('Sealed builds on a public builder', 'A private repository builds on a public builder that never sees its name, its source or where the release goes.')}
${scope}
<div class="ebview"><div class="seg needs-js" role="group" aria-label="View" data-eb-view><button type="button" data-value="owner" aria-pressed="true">${icon('key', 's')}<span>Owner view</span></button><button type="button" data-value="visitor" aria-pressed="false">${icon('eye', 's')}<span>Public visitor</span></button></div><p class="cap" data-eb-viewcap>Owner view: the private repository and its public builder, sample.</p></div>
<div class="mcgrid ebgrid">
  <section class="card ebpriv" data-eb-owner aria-labelledby="h-ebp">
    <div class="owfh"><div><span class="cap">If this product's repository is private, it builds this way</span><h2 id="h-ebp">Private repository</h2></div><span class="chip ok">${icon('lock', 's')}<span>Private</span></span></div>
    <ul class="mcsteps ebfacts">${['.github/workflows is absent|No workflow file lives in the private source', 'Payload sealed before upload|Sealed on the owner side, no names inside', 'Opaque id kept here|The id to repository mapping is kept only here', 'Release goes back to this repository|The builder never publishes anywhere public'].map((x) => { const [t, c] = x.split('|'); return `<li data-state="ok"><span class="vdicon acc" aria-hidden="true">${icon('okcircle', 's')}</span><span class="w"><strong>${esc(t)}</strong><span class="cap">${esc(c)}</span></span></li>`; }).join('')}</ul>
    <div class="ebland"><span class="lbl">Where the release lands</span><strong>v0.0.14-sample</strong><span class="cap">Releases of the private repository only. Nothing has been published: this tag is sample data.</span><span class="ebland-state" data-eb-land></span></div>
    <ol class="ebroute" data-eb-route></ol>
    <div class="mcbtns"><button type="button" class="btn text needs-js" data-eb-down>${icon('warn', 's')}<span>Simulate builder unavailable</span></button></div>
    <p class="ebnote"><span class="vdicon" aria-hidden="true">${icon('eye', 's')}</span><span><strong>Not visible to the public.</strong> A visitor sees no trace of this repository: not its name, products, build details or release target.</span></p>
  </section>
  <section class="card ebkey" data-eb-owner data-state="idle" aria-labelledby="h-ebk">
    <h2 id="h-ebk">Payload key and sealed payload</h2><p class="cap" data-eb-made>No key yet. The builder keeps the same key as a secret named PAYLOAD_KEY.</p>
    <div class="ssfp"><span class="lbl">Key print, SHA-256</span><code data-eb-print>None yet</code></div>
    <div class="mcbtns"><button type="button" class="btn fill needs-js shiny" data-eb-make>${icon('key', 's')}<span>Make a payload key</span></button><button type="button" class="btn text needs-js" data-eb-copykey data-eb-needkey disabled>${icon('copy', 's')}<span>Copy the secret value</span></button></div>
    <div class="mcbtns"><button type="button" class="btn tone needs-js" data-eb-seal data-eb-needkey disabled>${icon('lock', 's')}<span>Seal the sample payload</span></button><button type="button" class="btn text needs-js" data-eb-sealown data-eb-needkey disabled>${icon('folder', 's')}<span>Seal files of my own</span></button></div>
    <input type="file" multiple data-eb-file hidden>
    <p class="cap" data-eb-info>Make a payload key first.</p>
    ${sw('data-eb-flip', 'eb-flip', 'Change one byte of the sealed payload')}
    <div class="mcbtns"><button type="button" class="btn tone needs-js" data-eb-open data-eb-needseal disabled>${icon('verified', 's')}<span>Open it as the builder would</span></button><button type="button" class="btn text needs-js" data-eb-save data-eb-needseal disabled>${icon('download', 's')}<span>Save the .enc</span></button></div>
    <p class="mcres" data-eb-openres role="status" hidden></p>
    <p class="cap">Files you seal are read in this tab only. Nothing is uploaded.</p>
  </section>
  <section class="card ebpub" data-scope data-noun="files" aria-labelledby="h-ebb">
    <div class="head"><div><span class="cap">Public builder, seen the same by anyone</span><h2 id="h-ebb"><code>qelvo-tarn-8x</code></h2></div>${searchBox('Search public files', 'Search public files')}</div>
    <div class="ebshow" data-eb-show><span class="lbl">Show</span>${combo('Show', fileOpts)}</div>
    <ul class="mcsteps eblist" data-eb-files></ul>
    <p class="cap" data-empty hidden>No public file matches this search.</p>
    ${sw('data-eb-leak', 'eb-leak', 'Add a README line that names the project')}
    <label class="mcfield" data-eb-owner><span class="lbl">Private names to look for, one a line</span><textarea class="tin ebnames" data-eb-names rows="4" spellcheck="false" maxlength="4000"></textarea></label>
    <div class="mcbtns"><button type="button" class="btn fill needs-js" data-eb-scan>${icon('search', 's')}<span>Scan public files for private names</span></button></div>
    <div class="ebres" data-eb-res data-state="idle"><span class="vdicon" aria-hidden="true">${icon('shield', 's')}</span><span class="w"><strong data-eb-reshead>Leak scan not run yet</strong><span class="cap" data-eb-restext>Checks every public file of the builder for anything that names the private side.</span></span></div>
  </section>
  <section class="card ebfiles" aria-labelledby="h-ebf">
    <h2 id="h-ebf">The builder's own files</h2><p class="cap">The workflow takes one opaque id. The script opens the payload with PAYLOAD_KEY, seals the output the same way and stops on any blocker.</p>
    <div class="ebpick" data-eb-pick><span class="lbl">File</span>${combo('File', [{ value: 'wf', label: 'build.yml', icon: 'file' }, { value: 'script', label: 'payload.mjs', icon: 'text' }])}</div>
    <pre class="rnyaml" tabindex="0"><code data-eb-code></code></pre>
    <div class="mcbtns"><button type="button" class="btn tone needs-js" data-eb-copyfile>${icon('copy', 's')}<span>Copy this file</span></button><button type="button" class="btn text needs-js" data-eb-savefile>${icon('download', 's')}<span>Save this file</span></button></div>
  </section>
</div>
<noscript><p class="cap">The example on this page needs JavaScript. Nothing here runs without it.</p></noscript>
</div>`,
    });
  }
  // ---------------------------------------------------------------- Choosing a build machine
  // A job runs on a self-hosted runner that is online, idle and carries every label it asks for, and
  // otherwise on a pinned GitHub-hosted image; a pull_request on this public repository never runs
  // self-hosted. This page makes that choice live on a sample runner list or on the person's own
  // `gh api` output, and writes a real workflow file that makes it at run time (src/runners-core.js,
  // src/runners.js).
  {
    const scope = `<section class="card mcscope" aria-label="Scope check"><span class="mcsi" aria-hidden="true">${icon('info', 's')}</span><div><span class="chip warn">${icon('warn', 's')}<span>Not in the app's release yet</span></span><p>Today every build job asks for one fixed kind of machine in its workflow file. The choice below picks a free self-hosted runner when one has every label the job needs, and otherwise a pinned GitHub-hosted image, so no job waits on an offline label.</p><p class="cap"><b>What runs here:</b> the real choice on a sample runner list or on the list <code>gh api</code> prints for your repository, and a workflow file that makes the same choice in a real run. Reading a live runner list needs a token with admin read access, so the website does not read one by itself or start a run.</p></div></section>`;
    page({
      file: 'runners.html', title: 'Choosing a build machine', active: 'tools', scripts: ['runners-core.js', 'runners.js'],
      desc: 'Where a build job runs: a free self-hosted runner with every label it needs, or a pinned hosted image. Try it on a sample runner list or your own, and save the workflow file.',
      body: `<div class="mcpage rnpage" data-rn>
${head('Choosing a build machine', 'Each job runs on a self-hosted runner that is free and has every label it needs, and otherwise on a pinned hosted image.')}
${scope}
<div class="mcgrid rngrid">
  <section class="card rninv" data-scope data-noun="runners" aria-labelledby="h-rni">
    <div class="head"><div><h2 id="h-rni">Self-hosted runner inventory</h2><p class="cap" data-rn-src>Read with gh before dispatch. Switches simulate state.</p></div>${searchBox('Search runners', 'Search runners and labels')}</div>
    <div class="rnhead" aria-hidden="true"><span>Runner and labels</span><span>State</span><span>Capacity</span><span>Online</span></div>
    <ul class="rnlist" data-rn-list></ul>
    <p class="cap" data-empty hidden>No runner matches this search.</p>
    <div class="rncmd"><code data-rn-cmd>$ gh api repos/OWNER/bambu-studio-glass/actions/runners</code><button type="button" class="btn icon tone needs-js" data-rn-copycmd aria-label="Copy the command">${icon('copy', 's')}</button></div>
    <p class="cap" data-rn-read></p>
    <div class="mcbtns"><button type="button" class="btn tone needs-js" data-rn-own>${icon('upload', 's')}<span>Use my own runner list</span></button><button type="button" class="btn text needs-js" data-rn-sample>${icon('reset', 's')}<span>Sample runners</span></button></div>
    <div class="rnpaste" data-rn-paste hidden><label class="mcfield"><span class="lbl">Paste what the gh api command prints</span><textarea class="tin rnarea" data-rn-text rows="5" spellcheck="false" maxlength="400000"></textarea></label><div class="mcbtns"><button type="button" class="btn fill needs-js" data-rn-read-own>${icon('checklist', 's')}<span>Read this list</span></button></div><p class="mcres" data-rn-pasteres role="status" hidden></p><p class="cap">The list is read in this tab only and never sent anywhere.</p></div>
  </section>
  <section class="card rnpick" aria-labelledby="h-rnp">
    <h2 id="h-rnp">Where this job runs</h2><p class="cap">Decided from the inventory on the left.</p>
    <div class="rncombos"><div data-rn-trig><span class="lbl">Trigger</span>${combo('Trigger', [{ value: 'push', label: 'push', icon: 'commit' }, { value: 'workflow_dispatch', label: 'workflow_dispatch', icon: 'play' }, { value: 'pull_request', label: 'pull_request', icon: 'branch' }])}</div><div data-rn-job><span class="lbl">Job</span>${combo('Job', [{ value: 'build-installer', label: 'build-installer', icon: 'desktop' }, { value: 'package', label: 'package', icon: 'folder' }, { value: 'publish-release', label: 'publish-release', icon: 'upload' }])}</div></div>
    <div class="rnjob"><strong data-rn-jobname></strong><code data-rn-runson></code></div>
    <div class="rnroutes">
      <div class="rnroute" data-rn-self><span class="vdicon" aria-hidden="true">${icon('server', 's')}</span><span class="w"><span class="cap">Self-hosted</span><strong data-rn-selfname></strong><span class="cap" data-rn-selfcap></span></span></div>
      <div class="rnroute" data-rn-hosted><span class="vdicon" aria-hidden="true">${icon('cloud', 's')}</span><span class="w"><span class="cap">GitHub-hosted, pinned</span><strong>windows-2025</strong><span class="cap">Image 20261201.1, pinned, sample</span></span></div>
    </div>
    <p class="rnwhy" data-rn-why role="status"></p>
    <ul class="rnrules" data-rn-rules></ul>
    <p class="cap">Dispatching here is a design preview.</p>
    <div class="mcbtns"><button type="button" class="btn fill needs-js shiny" data-rn-send>${icon('play', 's')}<span>Dispatch sample job</span></button></div>
    <p class="mcres" data-rn-sent role="status" hidden></p>
  </section>
  <section class="card rnwf" aria-labelledby="h-rnw">
    <h2 id="h-rnw">Workflow file that makes this choice</h2><p class="cap">A small pick job reads the runner list at run time, then the job runs on what it chose. It needs a secret named RUNNER_READ_TOKEN that can read the repository's runners; without it the job runs on the hosted image.</p>
    <pre class="rnyaml" tabindex="0"><code data-rn-yaml></code></pre>
    <div class="mcbtns"><button type="button" class="btn tone needs-js" data-rn-copy>${icon('copy', 's')}<span>Copy the workflow</span></button><button type="button" class="btn text needs-js" data-rn-save>${icon('download', 's')}<span>Save runner-pick.yml</span></button></div>
  </section>
</div>
<noscript><p class="cap">The example on this page needs JavaScript. Nothing here runs without it.</p></noscript>
</div>`,
    });
  }
  // ---------------------------------------------------------------- Signing only where it is required
  // Outputs are signed only when their format or runtime refuses them unsigned, and then with a key the
  // project made itself. This page makes such a key in the tab, signs a real CRX3 package with it and
  // checks it the way a browser does, and scans files for private key material (src/selfsign-core.js,
  // src/selfsign.js).
  {
    const S_STORES = [{ value: 'tab', label: 'This tab only', note: 'The private key cannot be read out of this tab and is gone when it closes. This is where the website keeps it.' }, { value: 'secret', label: 'Release build secret' }, { value: 'cred', label: 'Windows Credential Manager' }];
    const sw = (attr, id, label) => `<div class="mcsw"><span id="${id}">${esc(label)}</span><button type="button" class="switch needs-js" role="switch" aria-checked="false" aria-labelledby="${id}" ${attr}><span class="thumb">${icon('check', 's')}</span></button></div>`;
    const scope = `<section class="card mcscope" aria-label="Scope check"><span class="mcsi" aria-hidden="true">${icon('info', 's')}</span><div><span class="chip warn">${icon('warn', 's')}<span>Not in the app's release yet</span></span><p>Nothing in today's release has a format that demands a signature, so nothing is signed. If an output that needs one is added, such as a browser extension package, it is signed with a key this project makes itself, never with a paid certificate or a signing service.</p><p class="cap"><b>What runs here:</b> a real RSA 4096 project key made in this tab, a real CRX3 package signed with it and checked the way a browser checks one, and a scan of files for private key material.</p></div></section>`;
    page({
      file: 'signing.html', title: 'Signing only where it is required', active: 'tools', scripts: ['exports-core.js', 'selfsign-core.js', 'selfsign.js'],
      desc: 'Outputs are signed only when their format demands it, with a project key made in the tab. Sign and check a real CRX3 package, and scan files for private keys.',
      body: `<div class="mcpage sspage" data-ss>
${head('Signing only where it is required', 'An output is signed only when its format or runtime refuses it unsigned, and then with a key this project owns.')}
${scope}
<div class="mcgrid ssgrid">
  <section class="card ssouts" data-scope data-noun="outputs" aria-labelledby="h-sso">
    <div class="head"><div><h2 id="h-sso">Signing status</h2><p class="cap" data-ss-outcount></p></div>${searchBox('Search outputs', 'Search outputs')}</div>
    <div class="ssshow" data-ss-show><span class="lbl">Show</span>${combo('Show', [{ value: 'all', label: 'All outputs', icon: 'list' }, { value: 'need', label: 'Must be signed', icon: 'lock' }, { value: 'none', label: 'Left unsigned', icon: 'circle' }, { value: 'example', label: 'Examples only', icon: 'info' }])}</div>
    <ul class="mcsteps sslist" data-ss-outs></ul>
    <p class="cap" data-empty hidden>No output matches this search and filter.</p>
    <p class="sssay"><span class="vdicon" aria-hidden="true">${icon('flag', 's')}</span><span data-ss-statement></span></p>
  </section>
  <section class="card sskey" data-ss-key data-state="idle" aria-labelledby="h-ssk">
    <h2 id="h-ssk">Project key</h2><p class="cap" data-ss-made>No key yet. Make one to sign with.</p>
    <div class="ssfp"><span class="lbl">Public key fingerprint, SHA-256</span><code data-ss-fp>None yet</code></div>
    <div class="mcbtns"><button type="button" class="btn fill needs-js shiny" data-ss-make>${icon('key', 's')}<span>Make a project key</span></button><button type="button" class="btn text needs-js" data-ss-copy data-ss-needkey disabled>${icon('copy', 's')}<span>Copy fingerprint</span></button><button type="button" class="btn text needs-js" data-ss-pub data-ss-needkey disabled>${icon('download', 's')}<span>Save public key</span></button></div>
    <div class="ssstore" data-ss-store><span class="lbl">Where the private key is kept</span>${combo('Where the private key is kept', S_STORES.map((s, n) => ({ value: s.value, label: s.label, icon: ['lock', 'cloud', 'desktop'][n] })))}<p class="cap" data-ss-storenote>${esc(S_STORES[0].note)}</p></div>
    <h3 class="mch">Never used for signing</h3>
    <ul class="ssnever">${['Public certificate authority', 'Paid certificate', 'Signing service', 'Timestamp service'].map((n) => `<li>${icon('x', 's')}<span>${n}</span></li>`).join('')}</ul>
  </section>
  <section class="card sscrx" aria-labelledby="h-ssc">
    <h2 id="h-ssc">Sign and check a CRX3 package</h2><p class="cap">A browser extension package must carry a signature. This one is real: a browser would read it the same way. Example only: applies if an extension package is added.</p>
    <div class="mcbtns"><button type="button" class="btn fill needs-js" data-ss-sign data-ss-needkey disabled>${icon('edit', 's')}<span>Sign the sample package</span></button><button type="button" class="btn tone needs-js" data-ss-verify data-ss-needcrx disabled>${icon('verified', 's')}<span>Check signature</span></button><button type="button" class="btn text needs-js" data-ss-savecrx data-ss-needcrx disabled>${icon('download', 's')}<span>Save the .crx</span></button></div>
    <p class="cap" data-ss-crxinfo>Make a project key first.</p>
    ${sw('data-ss-flip', 'ss-flip', 'Change one byte of the contents')}
    <ol class="mcsteps sscsteps">
      <li data-ss-cstep data-state="idle"><span class="mcdot" aria-hidden="true">1</span><span class="w"><strong>Starts with Cr24, version 3</strong></span></li>
      <li data-ss-cstep data-state="idle"><span class="mcdot" aria-hidden="true">2</span><span class="w"><strong>The key gives the extension id</strong></span></li>
      <li data-ss-cstep data-state="idle"><span class="mcdot" aria-hidden="true">3</span><span class="w"><strong>The signature matches the contents</strong></span></li>
    </ol>
    <p class="mcres" data-ss-crxres role="status" hidden></p>
    <div class="mcbtns"><button type="button" class="btn text needs-js" data-ss-own>${icon('upload', 's')}<span>Check a .crx of my own</span></button></div>
    <input type="file" accept=".crx,application/x-chrome-extension" data-ss-file hidden>
    <p class="mcres" data-ss-ownres role="status" hidden></p>
  </section>
  <section class="card ssscan" data-scope data-noun="files" aria-labelledby="h-sss">
    <div class="head"><div><h2 id="h-sss">Key material scan</h2><p class="cap" data-ss-scansrc>Sample project files.</p></div>${searchBox('Search scanned files', 'Search files')}</div>
    <span class="chip ok" data-ss-scanchip>${icon('verified', 's')}<span>No key material found</span></span>
    <ul class="mcsteps ssscanl" data-ss-scan></ul>
    <p class="cap" data-empty hidden>No scanned place matches this search.</p>
    ${sw('data-ss-leak', 'ss-leak', 'Add a file with a leaked key')}
    <div class="mcbtns"><button type="button" class="btn tone needs-js" data-ss-scanown>${icon('folder', 's')}<span>Scan a folder of my own</span></button><button type="button" class="btn text needs-js" data-ss-scanreset>${icon('reset', 's')}<span>Sample files</span></button></div>
    <input type="file" multiple webkitdirectory data-ss-scanfile hidden>
    <p class="cap">Files are read in this tab only. A finding names the file, the line and the kind of key, never the key itself.</p>
  </section>
</div>
<noscript><p class="cap">The example on this page needs JavaScript. Nothing here runs without it.</p></noscript>
</div>`,
    });
  }
  // ---------------------------------------------------------------- Windows installer release check
  // The release packages a Squirrel.Windows setup and is published only when its checks pass
  // (.github/workflows/release.yml, .github/scripts/publish-release.ps1). This page runs those checks
  // on a sample release, or on release files read in the tab, with real hashes, plus the updater's
  // SHA-256 check and Setup.exe's first run (src/sqrl-core.js, src/sqrl.js).
  {
    const scope = `<section class="card mcscope" aria-label="Scope check"><span class="mcsi" aria-hidden="true">${icon('info', 's')}</span><div><span class="chip ok">${icon('verified', 's')}<span>Built into every release</span></span><p>Each release packages a Squirrel.Windows Setup.exe with its RELEASES list and packages, and is published only when every required file is there and every package matches RELEASES. A failed check blocks the release; no other installer is offered in its place.</p><p class="cap"><b>What runs here:</b> the same checks with real SHA-1 and SHA-256 hashes, on a sample release made in this tab or on release files of your own. Building a real Setup.exe needs Windows, so the website does not build one.</p></div></section>`;
    page({
      file: 'squirrel.html', title: 'Windows installer release check', active: 'tools', scripts: ['sqrl-core.js', 'sqrl.js'],
      desc: 'The release check for the Squirrel.Windows installer: required files, the RELEASES list with real hashes, SHA256SUMS.txt, the updater check and Setup.exe first run.',
      body: `<div class="mcpage sqpage" data-sq data-version="${esc(version)}">
${head('Windows installer release check', 'A release ships a Squirrel installer only when its checks pass. Run them on a sample release, or on release files of your own.')}
${scope}
<div class="mcgrid sqgrid">
  <section class="card sqfiles" data-scope data-noun="files" aria-labelledby="h-sqf">
    <div class="head"><div><span class="cap">Release ${esc(version)}</span><h2 id="h-sqf">Release files</h2><p class="cap" data-sq-count></p></div>${searchBox('Search release files', 'Search files')}</div>
    <div class="sqscn" data-sq-scn><span class="lbl">Sample release</span>${combo('Sample release', [{ value: 'ok', label: 'Complete', icon: 'okcircle' }, { value: 'missing-delta', label: 'Delta missing', icon: 'warn' }, { value: 'missing-asset', label: 'Portable missing', icon: 'warn' }, { value: 'changed', label: 'Changed byte', icon: 'bug' }])}</div>
    <p class="cap" data-sq-source></p>
    <ul class="mcsteps sqlist" data-sq-list></ul>
    <p class="cap" data-empty hidden>No file matches this search.</p>
    <div class="mcbtns"><button type="button" class="btn tone needs-js" data-sq-own>${icon('upload', 's')}<span>Check my own files</span></button><button type="button" class="btn text needs-js" data-sq-sample>${icon('reset', 's')}<span>Sample release</span></button></div>
    <input type="file" multiple data-sq-file hidden>
    <p class="cap">Pick every file of a release, RELEASES included. They are read and hashed in this tab, never uploaded.</p>
  </section>
  <section class="card sqcheck" aria-labelledby="h-sqc">
    <h2 id="h-sqc">Release check</h2><p class="cap">The same order the release runs it. The first step that fails blocks the release.</p>
    <ol class="mcsteps sqsteps">
      <li data-sq-step data-state="idle"><span class="mcdot" aria-hidden="true">1</span><span class="w"><strong>Every required file is there</strong><span class="cap">Setup.exe, RELEASES, the full package, the portable app, Build Assistant, the deployment tool and the PDF</span></span></li>
      <li data-sq-step data-state="idle"><span class="mcdot" aria-hidden="true">2</span><span class="w"><strong>Every package matches RELEASES</strong><span class="cap">Each line's file is there, with the same size and SHA-1</span></span></li>
      <li data-sq-step data-state="idle"><span class="mcdot" aria-hidden="true">3</span><span class="w"><strong>SHA256SUMS.txt is written</strong><span class="cap">One SHA-256 for every file, for the updater and for you</span></span></li>
    </ol>
    <div class="mcbtns"><button type="button" class="btn fill needs-js shiny" data-sq-check>${icon('play', 's')}<span>Run the release check</span></button></div>
    <p class="mcres" data-sq-res role="status" hidden></p>
    <ul class="sqreasons" data-sq-reasons></ul>
    <div class="mcbtns" data-sq-dl hidden><button type="button" class="btn tone needs-js" data-sq-sums>${icon('download', 's')}<span>Save SHA256SUMS.txt</span></button></div>
    <label class="mcfield"><span class="lbl">RELEASES, one package a line: SHA-1, file, size</span><textarea class="tin sqrel" data-sq-rel rows="4" spellcheck="false" maxlength="20000"></textarea></label>
    <div class="mcbtns"><button type="button" class="btn text needs-js" data-sq-make>${icon('edit', 's')}<span>Write RELEASES from the packages</span></button><button type="button" class="btn text needs-js" data-sq-relsave>${icon('download', 's')}<span>Save RELEASES</span></button></div>
  </section>
  <section class="card squpd" aria-labelledby="h-squ">
    <h2 id="h-squ">The app's own updater</h2><p class="cap">It downloads Setup.exe and starts it only if the file matches SHA256SUMS.txt.</p>
    <span class="lbl">The downloaded Setup.exe</span>
    <div class="seg needs-js" role="group" aria-label="The downloaded Setup.exe" data-sq-transit><button type="button" data-value="same" aria-pressed="true">${icon('okcircle', 's')}<span>As released</span></button><button type="button" data-value="changed" aria-pressed="false">${icon('bug', 's')}<span>Changed</span></button><button type="button" data-value="missing" aria-pressed="false">${icon('warn', 's')}<span>Not listed</span></button></div>
    <p class="mcres" data-sq-upd role="status" hidden></p>
    <h3 class="mch">Who can install updates itself</h3>
    <ul class="mcsteps sqwho" data-sq-who></ul>
  </section>
  <section class="card sqrun" aria-labelledby="h-sqr">
    <h2 id="h-sqr">Setup.exe, first run</h2><p class="cap">Squirrel installs for the current user, with no administrator rights.</p>
    <div class="mcbtns"><button type="button" class="btn fill needs-js" data-sq-start>${icon('desktop', 's')}<span>Open Setup.exe</span></button></div>
    <div class="sqwarn" data-sq-warnbox hidden><span class="vdicon" aria-hidden="true">${icon('warn', 's')}</span><div><strong>Windows may warn before this runs</strong><p class="cap" data-sq-warntext></p><p class="cap">Same wording as the release notes.</p><div class="mcbtns"><button type="button" class="btn tone needs-js" data-sq-anyway>${icon('play', 's')}<span>Run anyway</span></button><button type="button" class="btn text needs-js" data-sq-cancel>${icon('x', 's')}<span>Don't run</span></button></div></div></div>
    <ol class="mcsteps sqrunl" data-sq-run></ol>
    <p class="mcres" data-sq-runres role="status" hidden></p>
    <div class="sqev" data-scope data-noun="events"><div class="head"><div><h3 class="mch">What the app does for each Squirrel event</h3></div>${searchBox('Search events', 'Search events')}</div><ul class="mcsteps sqevl" data-sq-events></ul><p class="cap" data-empty hidden>No event matches this search.</p></div>
  </section>
</div>
<noscript><p class="cap">The checks on this page need JavaScript. Nothing here runs without it.</p></noscript>
</div>`,
    });
  }
  // ---------------------------------------------------------------- Command on PATH example
  // Windows setup puts one bambu-studio-glass command on the user PATH (app/squirrel.cjs) and the
  // command reads its arguments with app/cli.cjs. This page runs those same rules on a sample user
  // PATH in the tab, with a terminal that splits a typed line the Windows way (src/pathcmd-core.js,
  // src/pathcmd.js). Nothing on the computer changes.
  {
    const scope = `<section class="card mcscope" aria-label="Scope check"><span class="mcsi" aria-hidden="true">${icon('info', 's')}</span><div><span class="chip ok">${icon('verified', 's')}<span>Built into the Windows installer</span></span><p>Setup.exe adds one folder to your user PATH and puts a small launcher in it, so <code>bambu-studio-glass</code> works in any new terminal. Uninstalling removes only that entry. Here the installer's own rules run on a sample PATH in this tab.</p><p class="cap"><b>What runs here:</b> the same add and remove rules, the same argument reading and help text, and the Windows rules for splitting a command line. A website cannot change the PATH on your computer, so nothing there is touched.</p></div></section>`;
    page({
      file: 'path.html', title: 'Command on PATH example', active: 'tools', scripts: ['pathcmd-core.js', 'pathcmd.js'],
      desc: 'Setup puts the bambu-studio-glass command on PATH: try install, update and uninstall on a sample PATH, then run the command in a sample terminal.',
      body: `<div class="mcpage pcpage" data-pc data-version="${esc(version)}">
${head('Command on PATH example', 'Setup puts one command on your PATH by itself. There is nothing to tick. Try it on a sample PATH, then run the command in a terminal.')}
${scope}
<div class="mcgrid pcgrid">
  <section class="card pcsetup" aria-labelledby="h-pcs">
    <div class="owfh"><div><span class="cap">Bambu Studio Glass Setup ${esc(version)}</span><h2 id="h-pcs">Your PATH</h2></div><span class="chip warn" data-pc-state>${icon('flag', 's')}<span>Not on PATH</span></span></div>
    <div class="pckind" data-pc-kind><span class="lbl">Install type</span>${combo('Install type', [{ value: 'user', label: 'Per-user setup', icon: 'download' }, { value: 'portable', label: 'Portable .exe', icon: 'folder' }])}<p class="cap" data-pc-kindcap>Setup.exe installs for you alone, with no administrator rights, and puts one command on your PATH.</p></div>
    <div class="pcbin"><span class="lbl">Folder setup adds</span><code data-pc-bin></code></div>
    <label class="mcfield"><span class="lbl">User PATH value, as Windows keeps it</span><textarea class="tin pcarea" data-pc-path rows="5" spellcheck="false" maxlength="40000"></textarea></label>
    <p class="cap">Edit it as you like. Variables such as %USERPROFILE% stay unexpanded, the way the registry keeps them.</p>
    <div class="mcbtns"><button type="button" class="btn fill needs-js shiny" data-pc-act="install">${icon('download', 's')}<span>Install</span></button><button type="button" class="btn tone needs-js" data-pc-act="update">${icon('history', 's')}<span>Update</span></button><button type="button" class="btn tone needs-js" data-pc-act="remove">${icon('trash', 's')}<span>Uninstall</span></button><button type="button" class="btn text needs-js" data-pc-reset>${icon('reset', 's')}<span>Sample PATH</span></button></div>
    <p class="mcres" data-pc-res role="status" hidden></p>
    <div class="pcentries" data-scope data-noun="entries">
      <div class="head"><div><h3>Entries</h3><p class="cap" data-pc-count></p></div>${searchBox('Search PATH entries', 'Search entries')}</div>
      <ol class="pclist" data-pc-entries></ol>
      <p class="cap" data-empty hidden>No PATH entry matches this search.</p>
    </div>
  </section>
  <section class="card pcterm" aria-labelledby="h-pct">
    <div class="owfh"><div><span class="cap">Sample terminal, in ${esc('C:\\Users\\you\\Prints')}</span><h2 id="h-pct">Run the command</h2></div><span class="chip" data-pc-win>${icon('circle', 's')}<span>App window closed</span></span></div>
    <ol class="pcout" data-pc-out aria-live="polite" aria-label="Terminal output"></ol>
    <div class="pcprompt" data-no-info><label class="field"><span class="pcps" aria-hidden="true">PS&gt;</span><span class="vh">Command line</span><input class="pcline" type="text" data-pc-line value="bambu-studio-glass --version" maxlength="2000" autocomplete="off" spellcheck="false"></label><button type="button" class="btn fill needs-js" data-pc-run>${icon('play', 's')}<span>Run</span></button></div>
    <div class="pcex"><span class="lbl">Try</span>${[['--version', 'bambu-studio-glass --version'], ['--help', 'bambu-studio-glass --help'], ['A project on plate 2', 'bambu-studio-glass "Cable clip x12.3mf" --plate 2 --printer "P1S, office"'], ['Two models', 'bambu-studio-glass bracket.stl ..\\Parts\\hinge.obj'], ['A wrong option', 'bambu-studio-glass --frobnicate']].map(([l, c]) => `<button type="button" class="btn text needs-js" data-pc-ex="${esc(c)}">${icon('arrow', 's')}<span>${esc(l)}</span></button>`).join('')}</div>
    <p class="cap" data-pc-termnote></p>
    <div class="mcbtns"><button type="button" class="btn tone needs-js" data-pc-newterm>${icon('plus', 's')}<span>Open a new terminal</span></button><button type="button" class="btn text needs-js" data-pc-close hidden>${icon('x', 's')}<span>Close the app window</span></button><button type="button" class="btn text needs-js" data-pc-clear>${icon('reset', 's')}<span>Clear</span></button></div>
    <div class="pcargsbox" data-pc-args></div>
  </section>
  <section class="card pclaunch" aria-labelledby="h-pcl">
    <h2 id="h-pcl">The launcher setup writes</h2><p class="cap">One small file in the folder above. It passes every argument to the app unchanged. Uninstall removes it only if it is still ours.</p>
    <pre class="pcpre" data-pc-launcher></pre>
    <div class="mcbtns"><button type="button" class="btn tone needs-js" data-pc-dl>${icon('download', 's')}<span>Save the launcher file</span></button></div>
  </section>
  <section class="card pchelp" aria-labelledby="h-pch">
    <h2 id="h-pch">What --help prints</h2><p class="cap">The app's own help text, word for word.</p>
    <pre class="pcpre" data-pc-help></pre>
  </section>
</div>
<noscript><p class="cap">The example on this page needs JavaScript. Nothing here runs without it.</p></noscript>
</div>`,
    });
  }
  // ---------------------------------------------------------------- First account owner example
  // A shared rule says that on a fresh install with accounts, the first account created becomes the
  // owner, with no setup code. This slicer has no accounts, so this page runs a sample print-farm
  // server in the tab: real checks, real password hashing and a real lock around the owner check
  // (src/owner-core.js, src/owner.js).
  {
    const scope = `<section class="card mcscope" aria-label="Scope check"><span class="mcsi" aria-hidden="true">${icon('info', 's')}</span><div><span class="chip warn">${icon('warn', 's')}<span>Out of scope for the desktop slicer today</span></span><p>Bambu Studio Glass has no sign-in accounts, so there is no first account to protect. This rule would apply if a hosted print-farm server with accounts were ever added. Here a sample server runs in this tab, so the rule can be tried for real.</p><p class="cap"><b>What runs here:</b> the checks, PBKDF2-SHA256 password hashing, and a browser lock around the owner check. Nothing is kept or sent, and reloading gives a fresh server.</p></div></section>`;
    const field = (k, label, type, value, auto) => `<label class="mcfield"><span class="lbl">${label}</span><input class="tin" type="${type}" value="${esc(value)}" maxlength="256" data-ow-${k} autocomplete="${auto}" spellcheck="false"></label>`;
    const lane = (k, who) => `<li class="owlane" data-ow-lane="${k}" data-state="idle"><span class="owav" aria-hidden="true">${k.toUpperCase()}</span><span class="w"><strong>${who}</strong><span class="cap" data-ow-at></span><span class="owbar" aria-hidden="true"><i></i></span><span data-ow-out></span></span></li>`;
    page({
      file: 'owner.html', title: 'First account owner example', active: 'tools', scripts: ['owner-core.js', 'owner.js'],
      desc: 'A sample print-farm server in the browser: the first account created becomes the owner, later ones are refused, and two at once race through one real lock.',
      body: `<div class="mcpage owpage" data-ow>
${head('First account owner example', 'On a fresh server with accounts, the first account created becomes the owner and nobody else can. There is no setup code to find or type.')}
${scope}
<div class="mcgrid owgrid">
  <section class="card owform" aria-labelledby="h-owf">
    <div class="owfh"><div><span class="cap">print-farm.local, first start</span><h2 id="h-owf">Create the owner account</h2></div><span class="chip warn" data-ow-state>${icon('flag', 's')}<span>No owner yet</span></span></div>
    <p class="cap">Print farm server for Bambu Studio Glass. The first account created becomes the owner. There is no setup code to find or type.</p>
    <div class="owfields" data-ow-form>
      ${field('name', 'Display name', 'text', 'Sam', 'off')}
      ${field('email', 'Email', 'email', 'sam@example.com', 'off')}
      ${field('pw', 'Password', 'password', '', 'new-password')}
      <p class="cap">At least 12 characters. It is kept only as a salted PBKDF2-SHA256 hash, in this tab.</p>
    </div>
    <p class="mcres" data-ow-res role="status" hidden></p>
    <div class="mcbtns"><button type="button" class="btn fill needs-js shiny" data-ow-create>${icon('verified', 's')}<span>Create owner account</span></button><button type="button" class="btn text needs-js" data-ow-reset>${icon('reset', 's')}<span>Fresh server</span></button></div>
    <div class="owdone vddone" data-ow-done hidden>
      <div class="vddh"><span class="vdok" aria-hidden="true">${icon('verified', 's')}</span><div><strong data-ow-donet></strong><p class="cap">This was the first registration, so it became the owner. Any later attempt is refused with a way to sign in. Sample result.</p></div></div>
      <p class="cap owhash" data-ow-hash></p>
      <div class="mcbtns"><button type="button" class="btn tone needs-js" data-ow-continue>${icon('arrow', 's')}<span>Continue</span></button></div>
      <div class="mcconf" aria-hidden="true">${Array.from({ length: 24 }, (_, i) => `<i style="--x:${(i * 37) % 100}%;--d:${((i * 0.21) % 2.6).toFixed(2)}s;--c:var(${['--acc', '--acc2', '--ok', '--warn'][i % 4]})"></i>`).join('')}</div>
    </div>
    <div class="owsignin" data-ow-signin hidden>
      <h3 class="mch">Sign in instead</h3>
      <label class="mcfield"><span class="lbl">Email</span><input class="tin" type="email" value="" maxlength="256" data-ow-siemail autocomplete="off" spellcheck="false"></label>
      <label class="mcfield"><span class="lbl">Password</span><input class="tin" type="password" value="" maxlength="256" data-ow-sipw autocomplete="current-password"></label>
      <p class="mcres" data-ow-sires role="status" hidden></p>
      <div class="mcbtns"><button type="button" class="btn tone needs-js" data-ow-sibtn>${icon('key', 's')}<span>Sign in</span></button></div>
    </div>
  </section>
  <section class="card owrace" aria-labelledby="h-owr">
    <h2 id="h-owr">Two people press Create at once</h2><p class="cap">Checked inside one lock, so only one can win. Both really run, with real hashing.</p>
    <span class="lbl">Arrives first</span>
    <div class="seg needs-js" role="group" aria-label="Arrives first" data-ow-first><button type="button" data-value="a" aria-pressed="true">${icon('desktop', 's')}<span>Browser A</span></button><button type="button" data-value="b" aria-pressed="false">${icon('desktop', 's')}<span>Browser B</span></button></div>
    <ul class="owlanes">${lane('a', 'Browser A, sam@example.com')}<li class="owlock" data-ow-lock><span class="vdicon acc" aria-hidden="true">${icon('lock', 's')}</span><span>One lock decides</span></li>${lane('b', 'Browser B, kit@example.com')}</ul>
    <div class="mcbtns"><button type="button" class="btn fill needs-js" data-ow-race>${icon('play', 's')}<span>Simulate two at once</span></button><button type="button" class="btn text needs-js" data-ow-racereset>${icon('reset', 's')}<span>Reset</span></button></div>
  </section>
  <section class="card owsaid" data-scope data-noun="places" aria-labelledby="h-ows">
    <div class="head"><div><h2 id="h-ows">Everywhere it is said</h2><p class="cap">The same words wherever a person sets the server up.</p></div>${searchBox('Search where it is said', 'Search places')}</div>
    <ol class="mcsteps owsaidl" data-ow-said></ol>
    <p class="cap" data-empty hidden>No surface matches this search.</p>
  </section>
  <section class="card owlogc" aria-labelledby="h-owl">
    <h2 id="h-owl">Startup log</h2><p class="cap">Setup-code files from older versions are removed when the server starts.</p>
    <div class="seg needs-js" role="group" aria-label="Host" data-ow-host><button type="button" data-value="docker" aria-pressed="true">${icon('database', 's')}<span>Docker</span></button><button type="button" data-value="appliance" aria-pressed="false">${icon('server', 's')}<span>Appliance</span></button><button type="button" data-value="other" aria-pressed="false">${icon('desktop', 's')}<span>Other host</span></button></div>
    <ol class="owlog" data-ow-log></ol>
  </section>
</div>
<noscript><p class="cap">The example on this page needs JavaScript. Nothing here runs without it.</p></noscript>
</div>`,
    });
  }

  // ---------------------------------------------------------------- Extension examples
  // The app runs extensions as separate programs that talk JSON-RPC over their standard input and
  // output, under permissions the person allows. A browser starts no programs, so this page runs the
  // six samples' own handlers in a locked-down worker, with the same permission, secret, time and
  // size rules, and checks a package picked from this computer without running it
  // (src/ext-core.js, src/ext.js).
  {
    const note = (text, chip) => `<section class="card mcscope" aria-label="What the website does"><span class="mcsi" aria-hidden="true">${icon('info', 's')}</span><div><span class="chip acc">${icon('desktop', 's')}<span>${chip}</span></span><p>${text}</p></div></section>`;
    page({
      file: 'extensions.html', title: 'Extension examples', active: 'tools', scripts: ['exports-core.js', 'ext-core.js', 'ext.js'],
      desc: 'Six sample extensions with their permissions, version review, manifest check, call limits and process log; Run now runs each one for real in a locked-down worker.',
      body: `<div class="mcpage expage" data-ex>
${head('Extension examples', 'The app runs extensions as separate programs that only get what you allow. Here six sample extensions run for real in a locked-down worker in this tab, under the same permissions, time limit and answer size limit.')}
${note('Run now starts the sample in a separate worker with no network, storage or page access, sends only what its allowed permissions cover with every secret removed, stops it at the time limit and refuses an answer over the size limit. A package you pick from this computer is checked and listed, but never run: only the app starts programs. Nothing is kept after you leave.', 'Programs run in the app')}
<div class="mcgrid exgrid">
  <section class="card exlist" data-scope data-noun="extensions" aria-labelledby="h-exl">
    <div class="head"><div><h2 id="h-exl">Extensions</h2><p class="cap" data-ex-count>6 extensions</p></div>${searchBox('Search the extensions', 'Search extensions')}</div>
    <div class="exshow" data-ex-show><span class="lbl">Show</span>${combo('Show', [['all', 'All extensions', 'list'], ['builtin', 'Built-in', 'verified'], ['added', 'Added by you', 'spark'], ['review', 'Needs your review', 'warn']].map(([value, label, ic]) => ({ value, label, icon: ic })))}<span class="cap" data-ex-showcount></span></div>
    <ul class="tvitems exitems" data-ex-items></ul>
    <p class="cap" data-empty hidden>No extension matches this search and filter.</p>
    <div class="mcbtns"><button type="button" class="btn tone needs-js" data-ex-install>${icon('upload', 's')}<span>Install from file</span></button><button type="button" class="btn text needs-js" data-ex-trybad>${icon('shield', 's')}<span>Try a refused package</span></button><input type="file" accept=".bsgx,.zip,.json,application/json,application/zip" data-ex-file hidden aria-label="Choose an extension package"></div>
    <div class="exown"><span class="vdicon acc2" aria-hidden="true">${icon('book', 's')}</span><div><strong>Write your own</strong><p class="cap">A manifest and a program that reads one JSON-RPC call per line. The author guide has Python, Node and C# samples.</p></div><button type="button" class="btn text needs-js" data-ex-sample>${icon('download', 's')}<span>Starter package</span></button></div>
  </section>
  <section class="card exdet" data-ex-det aria-labelledby="h-exd" aria-live="polite">
    <div class="exdh"><span class="vdicon acc" aria-hidden="true">${icon('spark', 's')}</span><div><h2 id="h-exd" data-ex-name>Spool inventory sync</h2><p class="cap" data-ex-ver></p></div></div>
    <p data-ex-desc></p><p class="cap" data-ex-by></p>
    <div class="mcbtns"><button type="button" class="btn fill needs-js shiny" data-ex-allow hidden>${icon('verified', 's')}<span>Allow 1.0.0</span></button><button type="button" class="btn tone needs-js" data-ex-run>${icon('play', 's')}<span>Run now</span></button><button type="button" class="btn text needs-js" data-ex-remove>${icon('trash', 's')}<span>Remove</span></button></div>
    <p class="mcres" data-ex-res role="status" hidden></p>
    <pre class="mcpre exout" data-ex-out hidden><code></code></pre>
    <div class="exsec"><h3 class="mch">Permissions</h3><span class="chip mute" data-ex-permcount></span></div>
    <p class="mcres warn exrev" data-ex-review hidden>${icon('warn', 's')}<span></span></p>
    <ul class="experms" data-ex-perms></ul>
    <div class="exnever"><span class="vdicon warn" aria-hidden="true">${icon('lock', 's')}</span><div><strong>Never sent to any extension</strong><p class="cap">Printer access codes, cloud sign-in tokens, Wi-Fi passwords and the serial numbers of your printers. A manifest that asks for one is refused.</p></div></div>
  </section>
  <section class="card exman" aria-labelledby="h-exm">
    <div class="exsec"><h2 id="h-exm">Manifest and limits</h2><span class="chip ok">${icon('okcircle', 's')}<span>Valid</span></span></div>
    <dl class="exkv" data-ex-manifest></dl>
    <label class="mclife"><span>Time limit per call</span><input class="needs-js" type="range" min="1" max="30" value="5" step="1" data-ex-tl aria-label="Time limit per call in seconds"><output data-ex-tlout>5 s</output></label>
    <p class="cap">Calls that run longer are stopped. Default from the app: 5 s.</p>
    <label class="mclife"><span>Answer size limit</span><input class="needs-js" type="range" min="0" max="8" value="4" step="1" data-ex-al aria-label="Answer size limit"><output data-ex-alout>256 KB</output></label>
    <p class="cap">Larger answers are refused, not cut. Default from the app: 256 KB.</p>
    <div class="exbeh" data-ex-beh><span class="lbl">Next calls behave</span>${combo('Next calls behave', [['normal', 'Normally', 'okcircle'], ['slow', 'Never answer', 'time'], ['huge', 'Answer with 600 KB', 'database'], ['error', 'Fail with an error', 'error']].map(([value, label, ic]) => ({ value, label, icon: ic })))}</div>
    <p class="cap">For trying the limits: the sample's own code is swapped for code that misbehaves.</p>
  </section>
  <section class="card exlog" data-scope data-noun="log lines" aria-labelledby="h-exlog">
    <div class="head"><div><h2 id="h-exlog">Process log</h2><span class="chip mute" data-ex-runstate>Idle</span></div>${searchBox('Search the log', 'Search the log')}</div>
    <ol class="exlines" data-ex-log aria-live="polite"></ol>
    <p class="cap" data-empty hidden>No log line matches this search.</p>
  </section>
</div>
<dialog class="card dlg exdlg" data-ex-refused aria-labelledby="h-exr">
  <div class="exdh"><span class="vdicon warn exshake" aria-hidden="true">${icon('shield', 's')}</span><div><h2 id="h-exr">Install refused</h2><p class="cap" data-ex-rname></p></div></div>
  <ul class="exrlist" data-ex-rlist></ul>
  <div class="mcbtns"><button type="button" class="btn fill needs-js" data-ex-rclose>${icon('x', 's')}<span>Close</span></button></div>
</dialog>
<noscript><p class="cap">The examples on this page need JavaScript. Nothing here runs without it.</p></noscript>
</div>`,
    });
  }

  // ---------------------------------------------------------------- Test machine examples
  // Throwaway test machines are made by the app on Windows with VirtualBox or VMware Workstation. A
  // browser cannot run a machine, so this page keeps sample machines in their groups and writes the
  // real scripts that make one, and the scripts that promote and check a lab domain controller
  // (src/testvm-core.js, src/testvm.js).
  {
    const note = (text, chip, kind = 'acc', ic = 'desktop') => `<section class="card mcscope" aria-label="What the website does"><span class="mcsi" aria-hidden="true">${icon('info', 's')}</span><div><span class="chip ${kind}">${icon(ic, 's')}<span>${chip}</span></span><p>${text}</p></div></section>`;
    const sw = (attr, id, label, on) => `<div class="mcsw"><span id="${id}">${esc(label)}</span><button type="button" class="switch needs-js" role="switch" aria-checked="${on}" aria-labelledby="${id}" ${attr}><span class="thumb">${icon('check', 's')}</span></button></div>`;
    const guests = [['win11', 'Windows 11 Pro 24H2'], ['srv2025', 'Windows Server 2025 Desktop'], ['srv2025core', 'Windows Server 2025 Core'], ['ubuntu', 'Ubuntu 24.04 Desktop'], ['ubuntusrv', 'Ubuntu 24.04 Server'], ['debian', 'Debian 12 Desktop'], ['debiansrv', 'Debian 12 Server']];
    const dcSteps = ['Create lab-dc01 from Server 2025', 'Install the AD DS role', 'Promote to domain controller', 'Point DNS at itself', 'Run health checks'];
    page({
      file: 'testvm.html', title: 'Test machine examples', active: 'tools', scripts: ['testvm-core.js', 'testvm.js'],
      desc: 'Throwaway test machines in named groups, with the real scripts that make one on VirtualBox or VMware Workstation and set up a lab domain controller.',
      body: `<div class="mcpage tvpage" data-tv>
${head('Test machine examples', 'The app makes throwaway Windows and Linux test machines on your PC. Here the list holds sample machines, and this browser writes the real scripts that make a new one and set up a lab domain controller.')}
${note('A browser cannot start a virtual machine, so the machines below are samples and Start, Stop and Revert change only this page. Create machine and the domain controller scripts are real: PowerShell files written in this tab, sent nowhere, for you to read and run on your own PC. Passwords are asked for when a script runs and are never written into it.', 'Machines run in the app on Windows')}
<div class="mcgrid tvgrid">
  <section class="card tvlist" data-scope data-noun="machines" aria-labelledby="h-tvl">
    <div class="head"><div><h2 id="h-tvl">Test machines</h2><p class="cap">Throwaway guests in named, colour-coded groups.</p></div>${searchBox('Search the machines', 'Search machines')}</div>
    <div class="tvgrp" data-tv-grp>${combo('Group', [['all', 'All groups', 'list'], ['release', 'Release checks', 'checklist'], ['domain', 'Domain lab', 'server'], ['linux', 'Linux targets', 'desktop'], ['pinned', 'Pinned only', 'pinned']].map(([value, label, ic]) => ({ value, label, icon: ic })))}</div>
    <ul class="tvitems" data-tv-items></ul>
    <p class="cap" data-empty hidden>No machine matches.</p>
    <div class="tvsel" data-tv-sel aria-live="polite">
      <div class="tvselh"><span class="vdicon" data-tv-icon aria-hidden="true">${icon('desktop', 's')}</span><div><strong data-tv-name></strong><span class="cap" data-tv-meta></span></div></div>
      <div class="mcbtns"><button type="button" class="btn fill needs-js" data-tv-power>${icon('play', 's')}<span>Start</span></button><button type="button" class="btn tone needs-js" data-tv-revert>${icon('reset', 's')}<span>Revert to clean</span></button><button type="button" class="btn text needs-js" data-tv-remove>${icon('trash', 's')}<span>Delete machine</span></button></div>
      <p class="mcres" data-tv-res role="status" hidden></p>
    </div>
  </section>
  <section class="card tvnew" aria-labelledby="h-tvn">
    <h2 id="h-tvn">New throwaway machine</h2><p class="cap">One click from nothing to a checked, snapshotted guest.</p>
    <span class="lbl">Windows host</span>
    <div class="seg needs-js tvprov" role="group" aria-label="Windows host" data-tv-prov><button type="button" data-value="vmware" aria-pressed="false">${icon('desktop', 's')}<span>VMware Workstation</span></button><button type="button" data-value="virtualbox" aria-pressed="true">${icon('server', 's')}<span>VirtualBox</span></button></div>
    <div class="tvguest" data-tv-guest><span class="lbl">Guest</span>${combo('Guest', guests.map(([value, label]) => ({ value, label, icon: value.startsWith('win') || value.startsWith('srv') ? 'desktop' : 'server' })))}</div>
    <label class="mcfield"><span class="lbl">Machine name</span><input class="tin" type="text" value="Win11 clean install 2" maxlength="64" data-tv-name-in autocomplete="off" spellcheck="false"></label>
    <div class="tvsizes">
      <label class="mclife"><span>Cores</span><input class="needs-js" type="range" min="1" max="16" value="4" step="1" data-tv-cpu aria-label="Cores"><output data-tv-cpuout>4</output></label>
      <label class="mclife"><span>Memory GB</span><input class="needs-js" type="range" min="2" max="64" value="8" step="2" data-tv-mem aria-label="Memory in GB"><output data-tv-memout>8</output></label>
      <label class="mclife"><span>Disk GB</span><input class="needs-js" type="range" min="16" max="512" value="64" step="8" data-tv-disk aria-label="Disk in GB"><output data-tv-diskout>64</output></label>
    </div>
    ${sw('data-tv-throw', 'tv-throw', 'Throw away on shut down', true)}
    <p class="cap">Reverts to the clean snapshot every time it stops. Default on, from the test machine settings.</p>
    ${sw('data-tv-open', 'tv-open', 'Open in VirtualBox', true)}
    <p class="cap" data-tv-opencap>Opens the new machine in VirtualBox once the script has taken its snapshot.</p>
    <div class="tvneeds"><span class="lbl">What this needs</span><ul data-tv-needs></ul><p class="cap">Missing pieces are downloaded from their publisher and checked first. Licences and consent stay yours.</p></div>
    <p class="mcres" data-tv-newres role="status" hidden></p>
    <button type="button" class="btn fill needs-js shiny" data-tv-create>${icon('plus', 's')}<span>Create machine</span></button>
    <div class="tvmade vddone" data-tv-made hidden>
      <div class="vddh"><span class="vdok" aria-hidden="true">${icon('verified', 's')}</span><div><strong data-tv-madet></strong><p class="cap" data-tv-madec></p></div></div>
      <ul class="tvchk"><li>${icon('globe', 's')}<span>The script checks the network once the guest is up</span></li><li>${icon('okcircle', 's')}<span>It waits for the guest tools to answer</span></li><li>${icon('history', 's')}<span>It takes the snapshot clean</span></li></ul>
      <div class="vdsh"><span class="lbl" data-tv-madef></span><button type="button" class="btn text needs-js" data-tv-copy>${icon('file', 's')}<span>Copy</span></button></div>
      <pre class="mcpre"><code data-tv-script></code></pre>
      <div class="mcbtns"><button type="button" class="btn tone needs-js" data-tv-dlagain>${icon('download', 's')}<span>Download again</span></button><button type="button" class="btn text needs-js" data-tv-back>${icon('arrow', 's')}<span>Back to the list</span></button></div>
      <div class="mcconf" aria-hidden="true">${Array.from({ length: 18 }, (_, i) => `<i style="--x:${(i * 37) % 100}%;--d:${((i * 0.13) % 1.6).toFixed(2)}s;--c:var(${['--acc', '--acc2', '--ok', '--warn'][i % 4]})"></i>`).join('')}</div>
    </div>
  </section>
  <section class="card tvdc" aria-labelledby="h-tvd">
    <h2 id="h-tvd">Domain controller setup</h2><p class="cap">One guided run for lab-dc01, from install to health checks.</p>
    <label class="mcfield"><span class="lbl">Domain name</span><input class="tin" type="text" value="lab.local" maxlength="253" data-tv-dom autocomplete="off" spellcheck="false"></label>
    <p class="mcres" data-tv-domres role="status" hidden></p>
    <ol class="mcsteps tvsteps">${dcSteps.map((t, n) => `<li style="--d:${n}"><span class="mcdot">${n + 1}</span><span class="w"><strong>${esc(t)}</strong></span><span class="chip mute">${n < 4 ? 'promote-dc.ps1' : 'dc-health.ps1'}</span></li>`).join('')}</ol>
    <span class="lbl">Health checks</span>
    <ul class="tvhealth" data-tv-health></ul>
    <div class="mcbtns"><button type="button" class="btn fill needs-js shiny" data-tv-dcdl>${icon('download', 's')}<span>Download the two scripts</span></button><button type="button" class="btn text needs-js" data-tv-dcshow aria-expanded="false">${icon('eye', 's')}<span>Show the scripts</span></button></div>
    <div class="tvdcpre" data-tv-dcpre hidden><pre class="mcpre"><code data-tv-dcscript></code></pre></div>
  </section>
</div>
<noscript><p class="cap">The examples on this page need JavaScript. Nothing here runs without it.</p></noscript>
</div>`,
    });
  }

  // ---------------------------------------------------------------- Minecraft rule examples
  // Two rules of the shared rule book are for apps that host Minecraft servers. This app hosts none,
  // so this page shows each rule working on samples and makes the real files a server reads
  // (whitelist.json and server.properties) without running anything (src/mc-core.js, src/mc.js).
  {
    const reqs = ['Real enable, configure and disable per server', 'Visitor page opens without management sign-in', 'One-time code inside the disconnect message', 'No link inside the disconnect message',
      'Expired, rate-limited and replayed codes refused', 'Wrong server or wrong profile refused', 'Bans and privileged identities preserved', 'Native readback, then an ordinary reconnect'];
    const servers = [['survival', 'Sample server: survival, 1.21.4'], ['creative', 'Sample server: creative, 1.21.1'], ['modded', 'Sample server: modded, 1.20.1']];
    const steps = [['Disconnect message shows a code', 'The code works once, for this server and this player, and holds no link'], ['Visitor opens the approval page', 'Its address is shared separately, with no management sign-in'],
      ['Native whitelist readback', 'The entry is read back from whitelist.json for this server and player'], ['Ordinary reconnect', 'The visitor joins like any listed player']];
    const sw = (attr, id, label, on) => `<div class="mcsw"><span id="${id}">${esc(label)}</span><button type="button" class="switch needs-js" role="switch" aria-checked="${on}" aria-labelledby="${id}" ${attr}><span class="thumb">${icon('check', 's')}</span></button></div>`;
    const scope = (what, bring) => `<section class="card mcscope" aria-label="Scope check"><span class="mcsi" aria-hidden="true">${icon('info', 's')}</span><div><span class="chip warn">${icon('warn', 's')}<span>Out of scope for this slicer</span></span><p>${what}</p><p class="cap"><b>What would bring it in scope:</b> ${bring}</p></div></section>`;
    const opts = [['structures', 'Generate structures', 'Villages, temples and other structures appear', 'switch'], ['difficulty', 'Difficulty', 'How hard the world is from the start', 'seg'], ['view', 'View distance', 'Chunks sent to each player in every direction', 'range'], ['motd', 'Server list message', 'The line shown in the server list', 'text']];
    page({
      file: 'minecraft.html', title: 'Minecraft rule examples', active: 'tools', scripts: ['mc-core.js', 'mc.js'],
      desc: 'Whitelist approval, world generation and a game server manager, as the shared rules describe them for apps that host Minecraft servers, working on samples and making the files a server reads.',
      body: `<div class="mcpage" data-mc>
${head('Minecraft rule examples', 'Three shared rules are for apps that host Minecraft servers. This app slices models and drives printers, so it hosts no game server. Here the rules work on samples, and the files a real server reads are made in this browser: whitelist.json and server.properties.')}
<nav class="mctabs needs-js" aria-label="Rule">${[['whitelist', 'lock', 'Whitelist approval'], ['worldgen', 'globe', 'World generator'], ['servers', 'server', 'Server manager']].map(([v, ic, l], n) => `<a href="#${v}" data-mc-tab="${v}" aria-current="${n === 0 ? 'true' : 'false'}">${icon(ic, 's')}<span>${l}</span></a>`).join('')}</nav>
<section class="mcsec" id="whitelist" aria-labelledby="h-wl">
  <h2 id="h-wl" class="mch">${icon('lock', 's')}Whitelist approval</h2>
  ${scope('This rule covers apps that host Minecraft servers. Bambu Studio Glass hosts no game server, so it has no whitelist to manage. The visitor flow below runs on a sample server in this tab.', 'a Minecraft server manager inside this app. Nothing in the design set plans one.')}
  <div class="mcgrid">
    <section class="card mcreq" data-scope data-noun="requirements" aria-labelledby="h-req">
      <div class="head"><div><h3 id="h-req">What the rule asks for</h3><p class="cap">${reqs.length} items</p></div>${searchBox('Search the requirements', 'Search requirements')}</div>
      <ul class="mclist">${reqs.map((r) => `<li data-item data-text="${esc(r)}">${icon('okcircle', 's')}<span>${esc(r)}</span><span class="chip ok" data-mc-req>Shown below</span></li>`).join('')}</ul>
      <p class="empty" data-empty hidden>No requirement matches this search.</p><span class="count vh" data-count role="status"></span>
    </section>
    <section class="card mcops" aria-labelledby="h-ops">
      <h3 id="h-ops">Operator controls</h3><p class="cap">Per server, on the server's own whitelist</p>
      <div data-mc-srv>${combo('Server', servers.map(([v, l]) => ({ value: v, label: l, icon: 'server' })))}</div>
      ${sw('data-mc-wl', 'mc-wl', 'Whitelist: only listed players can join', true)}
      ${sw('data-mc-va', 'mc-va', 'Visitor approval page: off until an operator turns it on', false)}
      <label class="mclife"><span>Code lifetime</span><input class="needs-js" type="range" min="1" max="15" value="5" step="1" data-mc-life aria-label="Code lifetime in minutes"><output data-mc-lifeout>5 min</output></label>
      <p class="cap">Short on purpose: a code works once, for one server and one player.</p>
      <div class="mcalways"><span class="lbl">Always protected</span><span class="chip ok">${icon('shield', 's')}<span>Bans stay in force</span></span><span class="chip ok">${icon('key', 's')}<span>Operators untouched</span></span></div>
      <label class="mcfield"><span class="lbl">Banned players on this server</span><input class="tin" type="text" value="Griefer_Sample" data-mc-bans autocomplete="off" spellcheck="false"></label>
      <p class="mcop" data-mc-op role="status">Whitelist on, visitor page off: only operators add players.</p>
    </section>
    <section class="card mcflow" aria-labelledby="h-flow">
      <h3 id="h-flow">Visitor flow</h3><p class="cap">An approval counts only after the whitelist reads back and the visitor reconnects normally.</p>
      <label class="mcfield"><span class="lbl">Player name</span><input class="tin" type="text" value="Steve_Sample" maxlength="16" data-mc-name autocomplete="off" spellcheck="false"></label>
      <ol class="mcsteps" data-mc-steps>${steps.map(([t, c], n) => `<li data-mc-step="${n}" style="--d:${n}"><span class="mcdot">${n + 1}</span><span class="w"><strong>${esc(t)}</strong><span class="cap">${esc(c)}</span></span><span class="chip mute" data-mc-st>Waiting</span></li>`).join('')}</ol>
      <div class="mcmsg" data-mc-msg hidden><span class="lbl">Disconnect message</span><p data-mc-msgtext></p></div>
      <label class="mcfield"><span class="lbl">Code on the visitor page</span><input class="tin mono" type="text" maxlength="7" placeholder="ABC-DEF" data-mc-code autocomplete="off" spellcheck="false"></label>
      <div class="mcbtns"><button type="button" class="btn tone needs-js" data-mc-join>${icon('server', 's')}<span>Join the server</span></button><button type="button" class="btn tone needs-js" data-mc-approve>${icon('key', 's')}<span>Approve with the code</span></button></div>
      <div class="mcbtns"><button type="button" class="btn fill needs-js" data-mc-play>${icon('play', 's')}<span>Play the visitor flow</span></button><button type="button" class="btn text needs-js" data-mc-reuse>${icon('undo', 's')}<span>Try a reused code</span></button><button type="button" class="btn text needs-js" data-mc-reset>${icon('reset', 's')}<span>Reset</span></button></div>
      <p class="mcres" data-mc-res role="status" hidden></p>
      <div class="mcconf" aria-hidden="true">${Array.from({ length: 18 }, (_, i) => `<i style="--x:${(i * 37) % 100}%;--d:${((i * 0.13) % 1.6).toFixed(2)}s;--c:var(${['--acc', '--acc2', '--ok', '--warn'][i % 4]})"></i>`).join('')}</div>
    </section>
    <section class="card mcwl" aria-labelledby="h-wlj">
      <h3 id="h-wlj">whitelist.json</h3><p class="cap" data-mc-wlcount>No players listed yet.</p>
      <pre class="mcpre"><code data-mc-wljson>[]</code></pre>
      <div class="mcbtns"><label class="btn tone needs-js mcfile">${icon('upload', 's')}<span>Import whitelist.json</span><input type="file" accept=".json,application/json" data-mc-import></label><button type="button" class="btn tone needs-js" data-mc-export>${icon('download', 's')}<span>Download whitelist.json</span></button></div>
      <p class="cap">Ids here are the ones an offline-mode server gives a name. An online-mode server lists each account's own id, which only Mojang can say, so add those players on the server itself.</p>
    </section>
  </div>
</section>
<section class="mcsec" id="worldgen" aria-labelledby="h-wg">
  <h2 id="h-wg" class="mch">${icon('globe', 's')}World generator</h2>
  ${scope('The rule asks every Minecraft server tab for a world generator. This slicer has no server tabs and runs no game server. The settings below make a real server.properties and a plan of the world, and the preview is drawn from the seed in this tab.', 'a Minecraft server manager in this app. None is planned.')}
  <div class="mcgrid mcwg">
    <section class="card mcprev" aria-labelledby="h-prev">
      <h3 id="h-prev">Preview</h3>
      <div class="mcchips"><span class="chip acc" data-mc-size>100 by 100 chunks</span><span class="chip mute" data-mc-blocks>1600 by 1600 blocks</span><span class="chip mute" data-mc-shapecap>Square, spawn at the centre</span></div>
      <canvas class="mccanvas" width="256" height="256" data-mc-canvas role="img" aria-label="A map of land and water drawn from the seed, with the world border">A map drawn from the seed.</canvas>
      <p class="cap">Drawn from the seed in this browser to show the size and shape. A real server draws its own land from the same seed.</p>
    </section>
    <section class="card mcset" aria-labelledby="h-set">
      <h3 id="h-set">Generator settings</h3>
      <div data-mc-ver>${combo('Server version', [['1.21.4', 'Server version 1.21.4'], ['1.21.1', 'Server version 1.21.1'], ['1.20.1', 'Server version 1.20.1']].map(([v, l]) => ({ value: v, label: l, icon: 'server' })))}</div>
      <label class="mclife"><span>Size in chunks</span><input class="needs-js" type="range" min="16" max="512" value="100" step="4" data-mc-chunks aria-label="Size in chunks, each side"><output data-mc-chunksout>100</output></label>
      <div class="seg needs-js mcshape" role="group" aria-label="Area" data-mc-shape><button type="button" data-value="square" aria-pressed="true">${icon('grid', 's')}<span>Square</span></button><button type="button" data-value="circle" aria-pressed="false">${icon('circle', 's')}<span>Circle</span></button></div>
      <div class="mcseed"><label class="mcfield"><span class="lbl">Seed</span><input class="tin mono" type="text" value="glass-sample-42" maxlength="64" data-mc-seed autocomplete="off" spellcheck="false"></label><button type="button" class="btn tone needs-js" data-mc-newseed>${icon('spark', 's')}<span>New seed</span></button></div>
      <div data-mc-type>${combo('Level type', [['minecraft:normal', 'Level type: normal'], ['minecraft:flat', 'Level type: flat'], ['minecraft:large_biomes', 'Level type: large biomes'], ['minecraft:amplified', 'Level type: amplified']].map(([v, l]) => ({ value: v, label: l, icon: 'globe' })))}</div>
      <div class="mcopts" data-scope data-noun="options">
        <div class="head"><div><span class="lbl">World options</span></div>${searchBox('Search the world options', 'Search options')}</div>
        ${opts.map(([k, t, c, kind]) => `<div class="mcopt" data-item data-text="${esc(`${t} ${c}`)}"><span class="w"><strong id="mco-${k}">${esc(t)}</strong><span class="cap">${esc(c)}</span></span>${kind === 'switch' ? `<button type="button" class="switch needs-js" role="switch" aria-checked="true" aria-labelledby="mco-${k}" data-mc-opt="${k}"><span class="thumb">${icon('check', 's')}</span></button>`
          : kind === 'seg' ? `<div class="seg needs-js" role="group" aria-labelledby="mco-${k}" data-mc-opt="${k}">${[['peaceful', 'okcircle'], ['easy', 'check'], ['normal', 'shield'], ['hard', 'warn']].map(([d, ic]) => `<button type="button" data-value="${d}" aria-pressed="${d === 'normal'}">${icon(ic, 's')}<span>${d[0].toUpperCase() + d.slice(1)}</span></button>`).join('')}</div>`
            : kind === 'range' ? `<label class="mcmini"><input type="range" min="2" max="32" value="10" data-mc-opt="${k}" aria-labelledby="mco-${k}"><output data-mc-viewout>10</output></label>`
              : `<input class="tin" type="text" maxlength="59" value="A world made with the generator example" data-mc-opt="${k}" aria-labelledby="mco-${k}">`}</div>`).join('')}
        <p class="empty" data-empty hidden>No option matches this search.</p><span class="count vh" data-count role="status"></span>
      </div>
      <label class="mceula"><input type="checkbox" data-mc-eula><span>I accept the server EULA<span class="cap">The server needs this before it runs. It stays off until you tick it here, and the example never writes eula.txt for you.</span></span></label>
      <button type="button" class="btn fill needs-js" data-mc-gen>${icon('spark', 's')}<span>Generate the world plan</span></button>
    </section>
    <section class="card mcout" data-mc-out aria-labelledby="h-out" hidden>
      <h3 id="h-out">World plan</h3>
      <div class="mcstats" data-mc-stats></div>
      <pre class="mcpre"><code data-mc-props></code></pre>
      <div class="mcbtns"><button type="button" class="btn tone needs-js" data-mc-dlprops>${icon('download', 's')}<span>Download server.properties</span></button></div>
      <p class="cap">Put the file beside the server jar. The server makes the world itself on its first start; pre-generating the chunks needs a server plugin or mod.</p>
    </section>
  </div>
</section>
<section class="mcsec" id="servers" aria-labelledby="h-sm">
  <h2 id="h-sm" class="mch">${icon('server', 's')}Server manager</h2>
  ${scope('The rule asks every app for a game server manager: local, Docker and SSH servers in one list. A web page cannot start a process, a container or an SSH session, so these servers are samples in this tab. The version checks are real, and each server you create gives you its real start files to download.', 'a Minecraft server manager in this app. None is planned.')}
  <div class="mcgrid mcsm">
    <section class="card mcsvl" data-scope data-noun="servers" aria-labelledby="h-svl">
      <div class="head"><div><h3 id="h-svl">Game servers</h3><p class="cap">Local, Docker and SSH servers in one list</p></div>${searchBox('Search the servers', 'Search servers')}</div>
      <ul class="mcsvlist" data-mc-svlist></ul>
      <p class="empty" data-empty hidden>No server matches.</p><span class="count vh" data-count role="status"></span>
    </section>
    <section class="card mcsel" aria-labelledby="h-sel" data-mc-sel>
      <div class="mcselhead"><span class="mcab" data-mc-selab>WS</span><div class="w"><h3 id="h-sel" data-mc-selname>Workshop survival</h3><p class="cap" data-mc-selwhere></p></div><span class="chip" data-mc-selst>Running</span></div>
      <div class="mcbtns"><button type="button" class="btn fill needs-js" data-mc-ss>${icon('play', 's')}<span>Start server</span></button><button type="button" class="btn tone needs-js" data-mc-backup>${icon('save', 's')}<span>Back up world</span></button><button type="button" class="btn tone needs-js" data-mc-files>${icon('download', 's')}<span>Download its start files</span></button></div>
      <div class="mcplayers"><span class="lbl" data-mc-pcap>Nobody online</span><ul data-mc-players></ul></div>
      <div class="mccon" data-scope data-noun="console lines">
        <div class="head"><div><span class="lbl">Console</span></div>${searchBox('Filter the console', 'Filter console')}</div>
        <ol class="mclog" data-mc-log aria-live="polite"></ol>
        <form class="mccmd needs-js" data-mc-cmdform><label class="vh" for="mc-cmd">Command</label><input class="tin mono" id="mc-cmd" type="text" value="say Plate 2 is done" autocomplete="off" spellcheck="false" data-mc-cmd><button type="button" class="btn fill" data-mc-send>${icon('arrow', 's')}<span>Send</span></button></form>
      </div>
      <div class="mcfx" data-mc-fx hidden><div class="mcfxin">${icon('okcircle')}<strong data-mc-fxtitle>Running</strong><p class="cap" data-mc-fxtext></p><button type="button" class="btn tone" data-mc-fxclose>${icon('x', 's')}<span>Back to the console</span></button></div><div class="mcconf" aria-hidden="true">${Array.from({ length: 22 }, (_, i) => `<i style="--x:${(i * 37) % 100}%;--d:${((i * 0.23) % 2.6).toFixed(2)}s;--c:var(${['--acc', '--acc2', '--ok', '--warn'][i % 4]})"></i>`).join('')}</div></div>
    </section>
    <section class="card mcnew" aria-labelledby="h-new">
      <h3 id="h-new">Create a server</h3><p class="cap">Every choice is checked against the version you pick.</p>
      <label class="mcfield"><span class="lbl">Name</span><input class="tin" type="text" value="New world" maxlength="40" data-mc-svname autocomplete="off"></label>
      <div class="mcrow"><div class="seg needs-js" role="group" aria-label="Edition" data-mc-ed><button type="button" data-value="java" aria-pressed="true">${icon('desktop', 's')}<span>Java</span></button><button type="button" data-value="bedrock" aria-pressed="false">${icon('grid', 's')}<span>Bedrock</span></button></div>
      <div class="seg needs-js" role="group" aria-label="Channel" data-mc-ch>${[['Release', 'verified'], ['Preview', 'spark'], ['Older', 'history']].map(([c, ic], n) => `<button type="button" data-value="${c}" aria-pressed="${n === 0}">${icon(ic, 's')}<span>${c}</span></button>`).join('')}</div></div>
      <div class="mcrow">${[['java', ['Release', ['1.21.4', '1.21.3', '1.21.1', '1.20.6', '1.20.4']], ['Preview', ['25w02a', '24w46a', '24w45a']], ['Older', ['1.16.5', '1.12.2', '1.8.9', '1.7.10', 'Beta 1.7.3']]], ['bedrock', ['Release', ['1.21.50', '1.21.44', '1.21.40']], ['Preview', ['Preview 1.21.60.24', 'Preview 1.21.60.21']], ['Older', ['1.20.81', '1.19.83', '1.18.33']]]]
        .flatMap(([ed, ...chs]) => chs.map(([ch, vs]) => `<div class="mccombo" data-mc-verfor="${ed} ${ch}"${ed === 'java' && ch === 'Release' ? '' : ' hidden'}>${combo(`${ed === 'java' ? 'Java' : 'Bedrock'} ${ch.toLowerCase()} version`, vs.map((v) => ({ value: v, label: `Version ${v}`, icon: 'tag' })))}</div>`)).join('')}
      ${[['java', ['Vanilla', 'Paper', 'Fabric', 'Forge', 'NeoForge', 'Purpur']], ['bedrock', ['Vanilla Bedrock server']]].map(([ed, fl]) => `<div class="mccombo" data-mc-flfor="${ed}"${ed === 'java' ? '' : ' hidden'}>${combo(`${ed === 'java' ? 'Java' : 'Bedrock'} server type`, fl.map((f) => ({ value: f, label: /server$/.test(f) ? f : `${f} server`, icon: 'server' })))}</div>`).join('')}</div>
      <p class="mcgap" data-mc-gap role="status"></p>
      <p class="cap" data-mc-runtime></p>
      <div class="seg needs-js mcplace" role="group" aria-label="Where it runs" data-mc-place>${[['This PC', 'desktop'], ['Docker', 'database'], ['SSH', 'key'], ['SSH Docker', 'cloud']].map(([c, ic], n) => `<button type="button" data-value="${c}" aria-pressed="${n === 1}">${icon(ic, 's')}<span>${c}</span></button>`).join('')}</div>
      <label class="mclife"><span>View distance</span><input class="needs-js" type="range" min="2" max="32" value="10" data-mc-svvd aria-label="View distance in chunks"><output data-mc-svvdout>10 chunks</output></label>
      <div class="seg needs-js" role="group" aria-label="Difficulty" data-mc-svdf>${[['peaceful', 'okcircle'], ['easy', 'check'], ['normal', 'shield'], ['hard', 'warn']].map(([d, ic]) => `<button type="button" data-value="${d}" aria-pressed="${d === 'normal'}">${icon(ic, 's')}<span>${d[0].toUpperCase() + d.slice(1)}</span></button>`).join('')}</div>
      <label class="mclife"><span>Most players</span><input class="needs-js" type="range" min="1" max="100" value="20" data-mc-mpr aria-label="Most players allowed at once"><output data-mc-mp>20 players</output></label>
      ${sw('data-mc-svwl', 'mc-svwl', 'Whitelist: only approved players can join', false)}
      <button type="button" class="btn fill needs-js" data-mc-create>${icon('plus', 's')}<span>Create server</span></button>
    </section>
  </div>
</section>
</div>`,
    });
  }

  // ---------------------------------------------------------------- Discussion records
  // A running record of the work, built from the repository's own history each time the website is
  // built: an announcement for each release tag with the commits it carried, a progress record for
  // each roadmap section with the lines ticked in it, and one record for each feature with the commits
  // that changed its article. Ideas are written here and kept in this browser (src/records.js). These
  // are not GitHub Discussions: the repository's settings were not changed to turn them on.
  {
    const gitOut = (args) => { try { return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); } catch { return ''; } };
    const recs = [];
    // Announcements: the newest 30 release tags, each with the commits since the tag before it.
    const tags = gitOut(['for-each-ref', '--sort=-creatordate', '--count=31', 'refs/tags', '--format=%(refname:short)%01%(creatordate:unix)%01%(objectname)'])
      .split('\n').filter(Boolean).map((l) => { const [name, at, sha] = l.split('\x01'); return { name, at: +at, sha }; }).filter((t) => /^v\d/.test(t.name));
    tags.slice(0, 30).forEach((t, n) => {
      const prev = tags[n + 1];
      const log = gitOut(['log', '--format=%ct%x01%H%x01%s', prev ? `${prev.sha}..${t.sha}` : '-1', t.sha]).split('\n').filter(Boolean)
        .map((l) => { const [at, sha, s] = l.split('\x01'); return { at: +at, sha, s }; });
      const m = log.slice(0, 12).reverse().map((c) => ['upload', `Pushed ${c.sha.slice(0, 7)}: ${c.s}`, c.at, `${GH}/commit/${c.sha}`]);
      m.push(['download', `Release ${t.name} published with its installer`, t.at, `${GH}/releases/tag/${t.name}`]);
      recs.push({ k: `rel-${t.name}`, c: 1, t: `Build ${t.name.replace(/^v/, '')} changelog`, u: t.at, p: n === 0 ? 'app' : '', h: `${GH}/releases/tag/${t.name}`, n: log.length, m });
    });
    recs.push({ k: 'welcome', c: 1, t: 'Welcome and how these records work', u: tags.length ? tags[tags.length - 1].at : Math.floor(Date.parse(builtAt) / 1000), p: 'owner', h: '', n: 1,
      m: [['pinned', 'Pinned by the project. Left alone by automation: a new build never unpins it.', tags.length ? tags[tags.length - 1].at : Math.floor(Date.parse(builtAt) / 1000), '']] });
    // Progress: one record for each roadmap section, with each ticked line as a milestone.
    roadmap.sections.forEach((sec, sn) => {
      const done = sec.items.filter((i) => i.done).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
      if (!done.length) return;
      const m = done.slice(-12).map((i) => ['edit', `Milestone: ${plain(i.text)}`, Math.floor(Date.parse(i.at) / 1000), i.proof ? `${GH}/commit/${i.proof}` : '']);
      recs.push({ k: `prog-${sn + 1}`, c: 2, t: `Progress: ${plain(sec.title).replace(/\s*\([^)]*\)\s*$/, '')}`, u: m[m.length - 1][2], p: '', h: 'roadmap.html', n: done.length, open: sec.items.length - done.length, m });
    });
    // Feature records: the commits that changed each feature's article.
    const byFile = new Map();
    let cur = null;
    for (const l of gitOut(['log', '--format=%x00%ct %H %s', '--name-only', '--', FEATURE_DOCS]).split('\n')) {
      if (l.startsWith('\0')) { const m = l.slice(1).match(/^(\d+) ([0-9a-f]{40}) (.*)$/); cur = m ? { at: +m[1], sha: m[2], s: m[3] } : null; continue; }
      const f = l.trim();
      if (cur && f.startsWith(`${FEATURE_DOCS}/`)) { if (!byFile.has(f)) byFile.set(f, []); byFile.get(f).push(cur); }
    }
    const nowS = Math.floor(Date.parse(builtAt) / 1000);
    for (const f of feats) {
      const path = `${FEATURE_DOCS}/${f.id}.md`;
      if (!existsSync(join(repo, path))) continue;
      const hist = byFile.get(path) || [];
      const m = hist.slice(0, 6).reverse().map((c) => ['book', `${c.s} (${c.sha.slice(0, 7)})`, c.at, `${GH}/commit/${c.sha}`]);
      if (!hist.length) m.push(['book', 'Listed from the feature catalogue. Not committed yet.', nowS, '']);
      m.push([f.state === 'here' ? 'check' : 'warn', `On this website: ${STATES[f.state].label}. Listing a feature does not mean the app has it.`, m.length ? m[m.length - 1][2] : nowS, f.file]);
      recs.push({ k: `feat-${f.id}`, id: f.id, c: 3, t: `Feature record: ${f.title}`, u: hist.length ? hist[0].at : nowS, p: '', h: `${GH}/blob/main/${path}`, n: hist.length, m });
    }
    const cats = ['Every record', 'Announcements', 'Progress', 'Feature records', 'Ideas'];
    const count = (c) => recs.filter((r) => !c || r.c === c).length;
    const sorted = recs.slice().sort((a, b) => (b.p === 'owner') - (a.p === 'owner') || (b.p === 'app') - (a.p === 'app') || b.u - a.u);
    const when = (s) => `<time datetime="${new Date(s * 1000).toISOString()}" data-local>${esc(stamp(new Date(s * 1000).toISOString(), 'hm'))}</time>`;
    const KIND = { 1: 'upload', 2: 'edit', 3: 'book', 4: 'spark' };
    const row = (r) => `<button type="button" class="drrow" data-item data-key="${esc(r.k)}" data-group="c${r.c}" data-u="${r.u}" data-n="${r.n}" data-text="${esc(`${r.t} ${cats[r.c]}`)}" aria-pressed="false"><span class="dric" aria-hidden="true">${icon(KIND[r.c], 's')}</span><span class="w"><strong>${esc(r.t)}</strong><span class="cap">${cats[r.c]}, ${r.n} ${r.c === 1 ? 'commit' : r.c === 2 ? (r.n === 1 ? 'line ticked' : 'lines ticked') : `change${r.n === 1 ? '' : 's'}`}${r.c === 1 && r.n !== 1 ? 's' : ''}, updated ${when(r.u)}</span></span>${r.p ? `<span class="chip ${r.p === 'owner' ? 'mute' : 'acc'} drpin">${icon('pinned', 's')}<span>${r.p === 'owner' ? 'Project' : 'Pinned'}</span></span>` : ''}</button>`;
    const data = { recs, features: feats.map((f) => f.id), head: commit, docs: FEATURE_DOCS };
    const json = JSON.stringify(data).replace(/</g, '\\u003c');
    const featN = recs.filter((r) => r.c === 3).length;
    page({
      file: 'records.html', title: 'Discussion records', active: 'roadmap', scripts: ['records.js'],
      desc: `A running record of the work from the repository's own history: ${count(1)} announcements, ${count(2)} progress records and ${featN} feature records.`,
      body: `<div class="drpage" data-records>
${head('Discussion records', 'A running record of the work, made from this repository\'s own history every time the website is built: one announcement per release, one progress record per roadmap section and one record per feature. They are not GitHub Discussions, which are not turned on for this repository.')}
<div class="drgrid">
  <aside class="drside">
    <nav class="card drcats" aria-label="Categories">${cats.map((c, n) => `<button type="button" data-cat="${n ? `c${n}` : ''}" aria-pressed="${n === 0}">${icon(n ? KIND[n] : 'list', 's')}<span>${c}</span><b data-cat-n="${n}">${count(n)}</b></button>`).join('')}</nav>
    <section class="card drcov" aria-labelledby="dr-cov">
      <span class="lbl" id="dr-cov">Feature records coverage</span>
      <strong class="big" data-dr-cov>${featN} of ${feats.length}</strong>
      <p class="cap" data-dr-covtext>Each feature has one record, found by its id before anything is added, so a later build amends it instead of adding it again.</p>
      <div class="drbtns"><button type="button" class="btn tone needs-js" data-dr-check>${icon('check', 's')}<span>Check coverage</span></button><button type="button" class="btn text needs-js" data-dr-build>${icon('play', 's')}<span>Simulate a new build</span></button></div>
    </section>
  </aside>
  <section class="card drlist" data-scope data-noun="records" aria-label="Records">
    <div class="head">${searchBox('Search the records', 'Search records')}${combo('Category', cats.map((c, n) => ({ value: n ? `c${n}` : '', label: c, icon: n ? KIND[n] : 'list' })))}</div>
    <div class="drtools"><div class="combo needs-js drsort" data-dr-sort>
      <button type="button" class="combo-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="Sort">${icon('sort', 's')}<span>Newest activity</span>${icon('chev')}</button>
      <div class="pop" hidden>${searchBox('Filter sort options', 'Filter options')}<div class="opts" role="listbox" aria-label="Sort">${[['new', 'Newest activity'], ['most', 'Most changes'], ['az', 'Title, A to Z']].map(([v, l], n) => `<button type="button" role="option" aria-selected="${n === 0}" data-value="${v}" data-label="${l}" data-icon="sort">${icon('sort', 's')}<span>${l}</span>${icon('check', 's tick')}</button>`).join('')}</div><p class="empty" hidden>No option matches.</p></div>
    </div><span class="count" data-count role="status">${recs.length} records</span></div>
    <div class="drrows" data-dr-rows>${sorted.map(row).join('\n')}</div>
    <p class="empty" data-empty hidden>No record matches this category and search.</p>
  </section>
  <section class="card drdetail" data-dr-detail aria-live="polite" aria-labelledby="dr-title">
    <div class="drdh"><span class="chip mute" data-dr-cat>${cats[sorted[0].c]}</span><span class="chip mute" data-dr-pin>${sorted[0].p === 'owner' ? 'Pinned by the project' : sorted[0].p ? 'Pinned by the app' : 'Not pinned'}</span></div>
    <h2 id="dr-title" data-dr-title>${esc(sorted[0].t)}</h2>
    <p class="cap" data-dr-about>Pick a record to read it.</p>
    <span class="lbl" data-dr-ctitle>Comments</span>
    <ol class="drcoms" data-dr-coms></ol>
    <p class="note drrule">${icon('shield', 's')}<span data-dr-rule>Only the newest build announcement is pinned. An older pin is removed only when it is the app's own; the project's own pin is never touched.</span></p>
    <form class="drnew needs-js" data-dr-idea>
      <span class="lbl">Write an idea</span>
      <label><span class="vh">Idea title</span><input class="tin" type="text" name="t" maxlength="120" placeholder="Idea title" autocomplete="off" required></label>
      <label><span class="vh">The idea</span><textarea class="tin drta" name="b" rows="3" maxlength="2000" placeholder="What would help, and where"></textarea></label>
      <div class="drbtns"><button type="submit" class="btn fill">${icon('plus', 's')}<span>Add the idea</span></button><span class="cap">Kept in this browser only, as written. Nothing is posted.</span></div>
    </form>
  </section>
</div>
<script type="application/json" id="dr-data">${json}</script>
</div>`,
    });
  }

  // ---------------------------------------------------------------- Features
  page({
    file: 'features.html', title: 'Features', active: 'features', scripts: ['exports-core.js', 'activity.js', 'lists.js'],
    desc: `Every feature this project has to account for, ${feats.length} in all, and what this website does about each one today: ${tally.here} work here.`,
    body: `<div data-scope data-noun="features" data-pick="features">
${head('Features', 'Every feature this project has to account for, and what this website does about each one today.',
      searchBox('Search features', 'Search features') + combo('State', [{ value: '', label: 'Everything', icon: 'grid' }, ...Object.entries(STATES).map(([k, v]) => ({ value: k, label: v.label, icon: v.icon }))]) + pickTools())}
${pickBar()}
<div class="feat">
  <div class="fsecs" data-pick-list>
    <p class="count" data-count role="status">${feats.length} features</p>
${groups.map((g) => `    <section class="card fsec" data-hide-empty aria-labelledby="g-${g.id}">
      <header><span class="ico" aria-hidden="true">${icon(g.icon)}</span><h2 id="g-${g.id}">${esc(g.title)}</h2><span class="chip ${g.items.some((f) => f.state === 'here') ? 'ok' : 'mute'}">${(() => { const n = (l) => `${l.filter((f) => f.state === 'here').length} of ${l.length} work here`; const kept = g.items.filter((f) => !SCHOOL_OFF.has(f.id)); return kept.length === g.items.length ? n(g.items) : `<span data-school-hide>${n(g.items)}</span><span data-school-only hidden>${n(kept)}</span>`; })()}</span></header>
${g.items.map((f) => `      <a class="frow" href="features/${f.id}.html"${schoolAttr(f.id)} data-item data-id="${f.id}"${xdata({ title: f.title, group: g.title, state: STATES[f.state].label, summary: f.sum, url: `features/${f.id}.html` })} data-group="${f.state}" data-text="${esc(`${f.title} ${f.sum} ${g.title} ${STATES[f.state].label} ${f.id.replace(/-/g, ' ')}`)}"><i class="dot s-${f.state}" aria-hidden="true"></i><span class="w"><strong>${esc(f.title)}</strong><span>${esc(f.sum)}</span></span>${stateChip(f.state)}${icon('right')}</a>`).join('\n')}
    </section>`).join('\n')}
    <p class="empty" data-empty hidden>No feature matches. Clear the search or pick "Everything".</p>
  </div>
  <aside class="card tally" aria-labelledby="stand">
    <span class="lbl" id="stand">Where things stand</span>
    <strong class="big"><span data-count-to="${tally.here}">${tally.here}</span> of ${feats.length} work on this website</strong>
    ${sbar()}
    <div class="trows">
${Object.entries(STATES).map(([k, v]) => `    <div class="trow"><span><i class="dot s-${k}" aria-hidden="true"></i>${v.label}</span><b>${tally[k]}</b><span class="bar thin b-${k}" aria-hidden="true"><span style="width:${((tally[k] / feats.length) * 100).toFixed(2)}%"></span></span></div>`).join('\n')}
    </div>
    <p class="note">${icon('info')}<span>"Works here" means it runs on this website and keeps its data in this browser. It does not say the app has it. The <a href="roadmap.html">roadmap</a> is the record of what the app has.</span></p>
    <p class="cap">The website build stops when this list and the <a href="${GH}/tree/main/design/screen-map" rel="noopener">feature boards</a> disagree, so no feature can drop off quietly.</p>
  </aside>
</div>
</div>`,
  });
  const PARTS = [['app', 'app', 'In the desktop app'], ['set', 'settings', 'Settings'], ['wrong', 'wrong', 'When it goes wrong'], ['privacy', 'privacy', 'Privacy'], ['checked', 'checked', 'How it was checked']];
  // One row per page, one cell per width: how many of its theme and text-size mixes came out clean.
  function clipMatrix(m) {
    const faulty = m.rows.filter((r) => r.faults);
    const per = m.themes.length * m.text.length;
    const cell = (page, w) => { const rs = m.rows.filter((r) => r.page === page && r.width === w); const ok = rs.filter((r) => !r.faults).length; return `<td class="${ok === rs.length && rs.length ? 'ok' : 'bad'}">${rs.length ? `${ok} of ${rs.length}` : 'not run'}</td>`; };
    return `      <h2 id="matrix">The latest check</h2>
      <p>${m.rows.length} mixes of page, width, theme and text size, checked ${esc(stamp(m.checkedAt, 'hm'))}. ${faulty.length ? `${faulty.length} had something cut off or spilling past the screen.` : 'Nothing was cut off and nothing spilled past the screen.'} Each cell counts the ${per} mixes of ${m.themes.join(' and ')} theme with ${m.text.join(', ')} text.</p>
      <div class="tablewrap"><table class="cliptable"><thead><tr><th scope="col">Page</th>${m.widths.map((w) => `<th scope="col">${w} px</th>`).join('')}</tr></thead><tbody>
${m.pages.map((p) => `        <tr><th scope="row"><code>${esc(p)}</code></th>${m.widths.map((w) => cell(p, w)).join('')}</tr>`).join('\n')}
      </tbody></table></div>
      <p>${m.method ? esc(m.method) + '. ' : ''}${/^[0-9a-f]{40}$/.test(m.revision) ? `Checked build <a href="${GH}/commit/${m.revision}" rel="noopener"><code>${m.revision.slice(0, 7)}</code></a>. ` : ''}<a href="${GH}/blob/main/site/clip-matrix.cjs" rel="noopener">Measurement rules</a> · <a href="${GH}/blob/main/site/src/clipping.json" rel="noopener">All recorded results</a>. A missing page or a layout fault fails the local coverage check.</p>`;
  }

  // A feature board that board-shots.cjs paired with the app screen that shows the feature built.
  const appBoard = (f) => f.board && parity.items.find((it) => it.kind === 'feature' && it.boardFile === f.board && it.shot);
  feats.forEach((f, n) => {
    const next = feats[(n + 1) % feats.length];
    const group = groups.find((g) => g.id === f.group);
    const parts = PARTS;
    const filled = featureParts(f, appRows.get(f.id));
    const matrix = f.id === 'clipping-matrix' && clipping ? clipMatrix(clipping) : '';
    const secs = [['what', 'What it is'], ['here', 'On this website'], ...(matrix ? [['matrix', 'The latest check']] : []), ...parts.map(([, id, t]) => [id, t]), ['board', 'Its design board']];
    const sugg = (f.rel || []).map((id) => featById.get(id));
    page({
      file: f.file, title: f.title, active: 'features', school: SCHOOL_OFF.has(f.id),
      desc: `${f.sum} ${STATES[f.state].long}`.slice(0, 220),
      body: `${head('Features', 'Every feature this project has to account for, and what this website does about each one today.', '', 'p')}
<div class="docs rev">
  <article class="card reader">
    <span class="lbl">Feature ${n + 1} of ${feats.length} · ${esc(f.groupTitle)}</span>
    <h1>${esc(f.title)}</h1>
    <div class="fstate">${stateChip(f.state)}<span class="cap">${STATES[f.state].long}</span></div>
    <nav class="secnav" aria-label="Sections of this article">${secs.map(([id, t]) => `<a class="chip acc" href="#${id}">${icon('down', 's')}${t}</a>`).join('')}</nav>
    <div class="prose">
      <h2 id="what">What it is</h2>
      <p>${esc(f.sum)}</p>
      <h2 id="here">On this website</h2>
      <p>${esc(f.site)}</p>
      ${f.link ? `<p><a class="btn tone" href="../${esc(f.link)}">${icon('open', 's')}<span>See it on this website</span></a></p>` : ''}
      ${f.state === 'todo' ? '<p>This article is short because the feature is not built here. It will grow when the feature lands.</p>' : ''}
${matrix}
${parts.map(([k, id, t]) => `      <h2 id="${id}">${t}</h2>\n      <p>${esc(filled[k])}</p>${k === 'app' && appBoard(f) ? `\n      <p><a class="btn tone" href="../${appBoard(f).page}">${icon('swap', 's')}<span>Compare its board with the app</span></a></p>` : ''}`).join('\n')}
      <h2 id="board">Its design board</h2>
      <p>${f.board ? `The board that draws this feature is in the repository: <a href="${GH}/blob/main/${f.board}" rel="noopener"><code>${esc(f.board.split('/').pop())}</code></a>. A board shows the design. It is not a capture of something built.` : `It has no board yet. ${esc(f.noBoard || '')}`}</p>
    </div>
    <p class="cap">This article is also a Markdown file in the repository: <a href="${GH}/blob/main/${FEATURE_DOCS}/${f.id}.md" rel="noopener"><code>${FEATURE_DOCS}/${f.id}.md</code></a>.</p>
    <p class="note">${icon('info')}<span>The state on this page says what this website does. Whether the app has the feature is recorded in the <a href="../roadmap.html">roadmap</a> and, feature by feature, in <a href="${GH}/blob/main/${APP_RECORD}" rel="noopener"><code>${APP_RECORD}</code></a>.</span></p>
    ${sugg.length ? `<section class="suggwrap" aria-label="Suggested articles"><span class="lbl">Suggested articles</span><div class="sugg">${sugg.map((s) => `<a href="${s.id}.html"${schoolAttr(s.id)}><span class="ico" aria-hidden="true">${icon(s.groupIcon)}</span><strong>${esc(s.title)}</strong><span class="t">${esc(s.sum)}</span><span class="st"><i class="dot s-${s.state}" aria-hidden="true"></i>${STATES[s.state].label}</span></a>`).join('')}</div></section>` : ''}
    <div class="next"><span class="lbl">Read next</span><a class="btn fill" href="${next.id}.html">${esc(next.title)}${icon('arrow', 's')}</a><a class="btn text" href="../features.html">${icon('list', 's')}All features</a></div>
  </article>
  <nav class="card alist tight" aria-label="${esc(group.title)}">
    <span class="lbl">${esc(group.title)}</span>
    ${group.items.map((x) => `<a href="${x.id}.html"${schoolAttr(x.id)}${x.id === f.id ? ' aria-current="page"' : ''}><i class="dot s-${x.state}" aria-hidden="true"></i><strong>${esc(x.title)}</strong><span class="vh">${STATES[x.state].label}</span></a>`).join('\n    ')}
  </nav>
</div>`,
    });
  });

  // ---------------------------------------------------------------- Move map
  const pts = stages.map((_, n) => {
    const x = 7 + (86 * n) / Math.max(1, stages.length - 1);
    const y = 50 + (n % 2 ? -1 : 1) * 26 - (n / stages.length) * 8;
    return { x, y };
  });
  const path = pts.map((p, n) => {
    if (!n) return `M${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    const q = pts[n - 1];
    const mx = (q.x + p.x) / 2;
    return `C${mx.toFixed(1)} ${q.y.toFixed(1)} ${mx.toFixed(1)} ${p.y.toFixed(1)} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  }).join(' ');
  page({
    file: 'move-map.html', title: 'Move map', active: 'move-map',
    desc: `What it takes to move Bambu Studio into this desktop app: ${stages.length} stages, smallest first.`,
    body: `${head('Move map', 'What it takes to move Bambu Studio into this app. The stages run smallest first.',
      `<a class="btn tone" href="docs/move-map.html">${icon('book', 's')}Read the whole move map</a>`)}
<div class="mm needs-js" data-stages="${esc(JSON.stringify(stages))}">
  <section class="card route" aria-label="The route through the stages">
    <span class="lbl">The route</span>
    <svg class="line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path d="${path}" pathLength="100" fill="none" stroke="var(--edge)" stroke-width="5" vector-effect="non-scaling-stroke" stroke-linecap="round"/>
      <path class="draw" d="${path}" pathLength="100" fill="none" stroke="var(--acc)" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linecap="round"/>
      <path class="march" d="${path}" fill="none" stroke="var(--acc2)" stroke-width="1.5" vector-effect="non-scaling-stroke" stroke-dasharray="4 12" stroke-linecap="round" opacity=".8"/>
    </svg>
    <div class="stops">
${stages.map((s, n) => `      <button type="button" class="stop" style="left:${pts[n].x.toFixed(1)}%;top:${pts[n].y.toFixed(1)}%" aria-pressed="${n === 0}" aria-label="Stage ${s.n}: ${esc(s.title)}">${s.n}</button>
      <span class="sz" style="left:${pts[n].x.toFixed(1)}%;top:${pts[n].y.toFixed(1)}%" aria-hidden="true">${esc(s.size)}</span>`).join('\n')}
    </div>
    <div class="legend"><span class="chip mute">S: days</span><span class="chip mute">M: a week or two</span><span class="chip mute">L: several weeks</span><span class="chip mute">XL: months</span></div>
  </section>
  <section class="card detail" aria-live="polite" data-at="0">
    <div class="swapbox" style="display:flex;flex-direction:column;gap:.75rem;flex:1">
      <span class="lbl" data-f="num">Stage 1 of ${stages.length}</span>
      <h2 data-f="title">${esc(stages[0].title)}</h2>
      <span class="chip acc" style="align-self:flex-start" data-f="size">${esc(stages[0].sizeWord)}</span>
      <div class="needs"><span class="lbl">Needs first</span><p data-f="needs">${esc(stages[0].needs || 'Nothing has to land before this stage.')}</p></div>
    </div>
    <div class="nav"><button type="button" class="btn tone" data-prev>${icon('back', 's')}<span>Previous</span></button><button type="button" class="btn fill" data-next><span>Next stage</span>${icon('arrow', 's')}</button></div>
  </section>
</div>
<h2 class="lbl" style="margin:.5rem .375rem 0">Every stage</h2>
<ol class="stages">
${stages.map((s) => `  <li class="card reveal"><span class="n" aria-hidden="true">${s.n}</span><span><strong>${esc(s.title)}</strong><span class="cap">${esc(s.sizeWord)}${s.needs ? '. Needs first: ' + esc(s.needs) : ''}</span></span></li>`).join('\n')}
</ol>
<p class="note">${icon('info')}<span>The move map does not record which stages are finished, so this page does not claim any. The <a href="roadmap.html">roadmap</a> is the record of what is built and checked.</span></p>`,
  });

  // ---------------------------------------------------------------- Docs
  // The start of a PDF page as the preview shows it: the same blocks, in order, until the page is full.
  const pdfFirst = (it) => {
    const txt = (x) => esc((x.runs || []).map((r) => r.text).join('').replace(/\s+/g, ' ').trim());
    let out = ''; let n = 0;
    for (const x of it.blocks) {
      if (n >= 7 || out.length > 900) break;
      if (x.t === 'h2') out += `<b class="ph">${txt(x)}</b>`;
      else if (x.t === 'p') out += `<span class="pp">${txt(x).slice(0, 220)}</span>`;
      else if (x.t === 'li') out += `<span class="pl">${esc(x.mark || '•')} ${txt(x).slice(0, 120)}</span>`;
      else if (x.t === 'code') out += `<code class="pc">${esc(String(x.text).split('\n').slice(0, 3).join('\n'))}</code>`;
      else continue;
      n += 1;
    }
    return out;
  };
  const pdfCard = () => {
    const pageOf = (d) => (pdf.dests[d] ? pdf.dests[d].page + 1 : 0);
    const art = pdfParts[0].items[1] || pdfParts[0].items[0];
    const ft = pdfParts[1]?.items[0];
    const mini = (n, kicker, title, body) => `<figure class="pdfpage" aria-label="Page ${n}"><span class="k">${esc(kicker)}</span><strong>${esc(title)}</strong>${body}<span class="pn">${n}</span></figure>`;
    return `<section class="card pdfed" id="pdf" aria-labelledby="h-pdf">
  <header class="pdfhead"><div><h2 id="h-pdf">${icon('pdf', 's')}Phone-size PDF edition</h2><p>Every article on this website and every feature article, on pages sized for a phone, with a table of contents, bookmarks and links that work. It is made each time the website is built, from the same text, and adds to the website without replacing it.</p></div>
    <a class="btn fill" href="${PDF_FILE}" download>${icon('download', 's')}<span>Download the PDF</span></a></header>
  <div class="pdfgrid">
    <div class="pdfprev">
      <div class="pdffile">${icon('file', 's')}<code>${PDF_FILE}</code><span class="grow"></span><span class="chip mute">${PDF_PAGE.w} × ${PDF_PAGE.h} pt</span><span class="chip mute">${pdf.pages} pages</span><span class="chip mute">${bytes(pdfCheck.bytes)}</span></div>
      <div class="pdfpages">
        ${mini(1, `${NAME}`, 'Contents', `<ol>${pdfParts.flatMap((p) => p.items).slice(0, 14).map((it) => `<li><span>${esc(it.title)}</span><b>${pageOf(`${it.kind}.${it.slug}`)}</b></li>`).join('')}</ol>`)}
        ${mini(pageOf(`art.${art.slug}`), art.note, art.title, `<div class="pbody">${pdfFirst(art)}</div><a href="${articles.find((a) => a.slug === art.slug)?.file || 'docs.html'}">${icon('arrow', 's')}<span>Next: ${esc(art.next?.title || 'the roadmap')}</span></a>`)}
        ${ft ? mini(pageOf(`feat.${ft.slug}`), ft.note, ft.title, `<div class="pbody">${pdfFirst(ft)}</div>`) : ''}
      </div>
      <p class="cap">These three are drawn here from the same text as pages ${[1, pageOf(`art.${art.slug}`), ft ? pageOf(`feat.${ft.slug}`) : ''].filter(Boolean).join(', ')} of the PDF. Made ${esc(stamp(builtAt, 'hm'))}, version ${esc(version)}.</p>
    </div>
    <div class="pdfchecks" aria-labelledby="h-pdfc">
      <h3 id="h-pdfc">Checks the build ran on the file</h3>
      <ul>${pdfCheck.rows.map(([t, ok]) => `<li>${icon(ok ? 'okcircle' : 'error', 's')}<span>${esc(t)}</span><span class="chip ${ok ? 'ok' : 'warn'}">${ok ? 'Passed' : 'Failed'}</span></li>`).join('')}</ul>
      <p class="cap">The build reads the finished file back: page sizes, every place a link points to, the bookmarks and the count of articles. A failed check stops the build, so this list only ever shows Passed.</p>
    </div>
  </div>
</section>`;
  };
  const editionsCard = () => {
    const files = [
      { file: ED_MD, href: `editions/${ED_MD}`, kind: 'Markdown', icon: 'text', size: Buffer.byteLength(editions.md), note: 'Reads anywhere Markdown does, such as GitHub, an editor or a notes app. Each article starts with its own anchor, so the contents link straight to it.' },
      { file: ED_HTML, href: `editions/${ED_HTML}`, kind: 'One web page', icon: 'globe', size: Buffer.byteLength(editions.html), note: 'Opens in any browser with no other files, light or dark to match the system, and prints one article to a page. It runs no script.' },
      { file: PDF_FILE, href: PDF_FILE, kind: 'Phone PDF', icon: 'pdf', size: pdfCheck.bytes, note: 'The phone-size edition above, with bookmarks.' },
    ];
    const preview = editions.md.split('\n').slice(0, 18).join('\n');
    return `<section class="card pdfed edcard" id="single-file" aria-labelledby="h-ed">
  <header class="pdfhead"><div><h2 id="h-ed">${icon('file', 's')}Single-file editions</h2><p>All ${edSources.length} articles in one file: the ${articles.length} docs articles and ${edSources.length - articles.length} feature articles, made from the same source files every time the website is built. Links between articles become links inside the file; links to anything else point at the repository or this website.</p></div>
    <a class="btn fill" href="editions/${ED_MD}" download>${icon('download', 's')}<span>Download the Markdown</span></a></header>
  <div class="edgrid">
    <ul class="edfiles">${files.map((f, n) => `<li style="--d:${n}"><span class="edic" aria-hidden="true">${icon(f.icon, 's')}</span><span class="w"><strong>${esc(f.kind)}</strong><code>${esc(f.file)}</code><span class="cap">${esc(f.note)}</span></span><span class="chip mute">${bytes(f.size)}</span><a class="btn tone" href="${f.href}" download aria-label="Download ${esc(f.kind)}, ${esc(f.file)}">${icon('download', 's')}<span>Download</span></a></li>`).join('')}</ul>
    <div class="edprev"><span class="lbl">The start of the Markdown file</span><pre class="edpre"><code>${esc(preview)}</code></pre><p class="row"><a class="btn text" href="editions/${ED_HTML}">${icon('eye', 's')}<span>Open the one-page edition</span></a></p></div>
    <div class="pdfchecks" aria-labelledby="h-edc">
      <h3 id="h-edc">Checks the build ran on both files</h3>
      <ul>${editions.checks.rows.map(([t, ok]) => `<li>${icon(ok ? 'okcircle' : 'error', 's')}<span>${esc(t)}</span><span class="chip ${ok ? 'ok' : 'warn'}">${ok ? 'Passed' : 'Failed'}</span></li>`).join('')}</ul>
      <p class="cap">The one-page edition loads nothing when it is opened: its ${editions.checks.pictures} pictures are links to this website. A failed check stops the build.</p>
    </div>
  </div>
</section>`;
  };
  const wikiCard = () => {
    const artOf = (w) => articles.find((a) => a.path === w.path);
    return `<section class="card wikied" id="wiki" aria-labelledby="h-wiki">
  <header class="pdfhead"><div><h2 id="h-wiki">${icon('book', 's')}Wiki pages</h2><p>The project's wiki is made from the same files as these articles, every time the website is built: one page for each article, with its links turned into wiki links and its pictures pointing at the repository. The build stops when the pages in <a href="${GH}/tree/main/${WIKI_DIR}" rel="noopener"><code>${WIKI_DIR}</code></a> fall behind those files, so the wiki, the articles and this website always say the same thing.</p></div>
    <a class="btn fill" href="${WIKI_FILE}" download>${icon('download', 's')}<span>Download the wiki pages</span></a></header>
  <ul class="wikilist">
    <li><span class="wkname">${icon('home', 's')}<strong>Home</strong></span><span class="cap">The list of pages</span><span class="chip mute">${bytes(Buffer.byteLength(wikiFiles.get('Home.md') || ''))}</span></li>
    ${wikiMade.map((w) => { const a = artOf(w); return `<li><span class="wkname">${icon('file', 's')}<strong>${esc(w.title)}</strong></span><span class="cap">Made from <code>${esc(w.path)}</code>${a ? `, also the article <a href="${a.file}">${esc(a.title)}</a>` : ''}</span><span class="chip mute">${bytes(Buffer.byteLength(wikiFiles.get(`${w.name}.md`)))}</span></li>`; }).join('\n    ')}
  </ul>
  <p class="cap">${wikiMade.length + 1} pages, a sidebar and a footer, ${bytes(wikiZip.length)} as a ZIP. GitHub's own Wiki tab is turned off for this repository, so the pages live in the repository and here; copying them into a GitHub wiki publishes them as they are.</p>
</section>`;
  };
  const lockCard = () => {
    const changes = (wordingLock.lock.changes || []).slice().reverse();
    return `<section class="card wordlock reveal" id="wording-lock" aria-labelledby="h-lock">
  <header class="pdfhead"><div><h2 id="h-lock">${icon('shieldlock', 's')}Wording rules lock</h2><p>The section of <a href="docs/agents.html">AGENTS.md</a> that says which words may appear in public files is locked by its SHA-256 in <a href="${GH}/blob/main/${LOCK_FILE}" rel="noopener"><code>${LOCK_FILE}</code></a>. This website's build, the Release workflow and an optional pre-push hook all stop when the section changes without a lock update, and every update keeps its reason. The <a href="mirror.html">Instruction mirror</a> works the same SHA-256 out in your browser.</p></div>
    <span class="chip ok lockstate">${icon('lock', 's')}<span>Lock holds</span></span></header>
  <div class="lockhash"><span class="lbl">Locked SHA-256 of "${esc(wordingLock.lock.section)}"</span><code>${esc(wordingLock.actual)}</code><button type="button" class="btn text needs-js" data-copy="${esc(wordingLock.actual)}" data-done="The SHA-256 is copied">${icon('copy', 's')}<span>Copy</span></button></div>
  <ol class="lockhist">${changes.map((c) => `<li><span class="chip mute">${icon('calendar', 's')}${esc(c.date)}</span><span>${esc(c.reason)}</span><code>${esc(c.sha256.slice(0, 12))}</code></li>`).join('')}</ol>
  <p class="cap">Check it with <code>node scripts/wording-lock.mjs</code>. Turn the hook on with <code>git config core.hooksPath scripts/hooks</code>. Change the rules on purpose with <code>node scripts/wording-lock.mjs --update --reason "why"</code>.</p>
</section>`;
  };
  const openIn = (path) => `<div class="openin" data-openin>
    <button type="button" class="btn tone" aria-haspopup="menu" aria-expanded="false" data-openin-btn>${icon('code', 's')}<span>${path ? 'Open in your editor' : 'Open the project in your editor'}</span>${icon('chev', 's')}</button>
    <div class="openinmenu" role="menu" aria-label="${esc(path ? `Open ${path} in` : 'Open the project in')}" hidden>
      ${EDITORS.filter((e) => e.url(path)).map((e) => `<a role="menuitem" href="${esc(e.url(path))}" data-ed="${e.id}"${e.id === 'vscode' ? '' : ' rel="noopener" target="_blank"'}>${icon(e.icon, 's')}<span class="w"><b>${esc(e.label)}</b><span class="cap">${esc(e.note)}</span></span></a>`).join('')}
      <button type="button" role="menuitem" data-ed="clone" data-copy="git clone ${GH}.git" data-done="The clone command is copied. Open the folder in any editor.">${icon('copy', 's')}<span class="w"><b>Copy the clone command</b><span class="cap">For any other editor</span></span></button>
    </div>
  </div>`;
  const alist = (root, cur) => `<nav class="card alist" aria-label="Articles" data-scope data-noun="articles">
    <div class="head" style="display:block">${searchBox('Search articles', 'Search articles')}</div>
    ${articles.map((a) => `<a href="${root}${a.file}" data-item data-text="${esc(`${a.title} ${a.cover} ${a.headings.map((h) => h.text).join(' ')}`)}"${a.slug === cur ? ' aria-current="page"' : ''}><strong>${esc(a.title)}</strong><span>${esc(a.cover)}</span></a>`).join('\n    ')}
    <p class="empty" data-empty hidden>No article matches this search.</p>
  </nav>`;
  page({
    file: 'docs.html', title: 'Docs', active: 'docs',
    desc: 'The repository\'s articles: building, slicing, where a slice runs, the interface, printers on your network, the Bambu account, the build assistant, the door monitor and the move map.',
    body: `${head('Docs', 'The repository\'s articles, rendered on this website. Each one ends by pointing to the next.')}
<div class="docs">
  ${alist('', '')}
  <section class="card reader">
    <h2 style="font-size:1.375rem;font-weight:800">Start here</h2>
    <div class="prose">
      <p>These articles are the same files that sit in the repository's <a href="${GH}/tree/main/docs" rel="noopener"><code>docs</code></a> folder. This website renders them when it is built, so they cannot drift apart.</p>
      <ol>${articles.map((a) => `<li><a href="${a.file}">${esc(a.title)}</a>: ${esc(a.cover.charAt(0).toLowerCase() + a.cover.slice(1))}.</li>`).join('')}</ol>
      <p>Every feature also has its own Markdown article in <a href="${GH}/tree/main/${FEATURE_DOCS}" rel="noopener"><code>${FEATURE_DOCS}</code></a>, made from the same list as the <a href="features.html">Features</a> pages; the build stops if the two disagree.</p>
      <p>The app has no HTTP API of its own. It talks to printers over MQTT and FTPS, and to Bambu Lab through Bambu Lab's plugin. The door monitor does have one, and every request it answers is on the <a href="api.html">Door monitor API</a> page.</p>
    </div>
    <p class="row"><a class="btn tone" href="readme.html">${icon('tabs', 's')}<span>Read the README in tabs</span></a><a class="btn tone" href="api.html">${icon('server', 's')}<span>Door monitor API</span></a><a class="btn tone" href="mirror.html">${icon('shield', 's')}<span>Instruction mirror</span></a><a class="btn tone" href="docs/operations.html">${icon('checklist', 's')}<span>Operations card</span></a></p>
    <div class="next"><span class="lbl">Read first</span><a class="btn fill" href="${articles[0].file}">${esc(articles[0].title)}${icon('arrow', 's')}</a></div>
    <div class="srcrow"><p class="cap">Read or change these files where you write code.</p>${openIn('')}</div>
  </section>
</div>
${pdfCard()}
${editionsCard()}
${wikiCard()}
${lockCard()}`,
  });

  // ---------------------------------------------------------------- Door monitor API
  // Every request of the door monitor's web API, from door-monitor/api/collection.mjs, the same
  // list that makes the request collection. A test there checks it against the server's routes.
  const API_ICON = { signin: 'key', state: 'chart', queue: 'list', history: 'history', settings: 'gear' };
  const apiSetup = 'BASE=http://localhost:8790\nread -rs -p "Monitor password: " MONITOR_PASSWORD; echo';
  page({
    file: 'api.html', title: 'Door monitor API', active: 'docs',
    desc: `All ${API_REQUESTS.length} requests the door monitor's web API answers, with a request collection to import and each request ready to copy for curl.`,
    body: `<div data-scope data-noun="requests">
${head('Door monitor API', `The door monitor in <a href="${GH}/tree/main/door-monitor" rel="noopener"><code>door-monitor</code></a> answers ${API_REQUESTS.length} requests. Import them as a collection, or copy any one of them for curl.`,
      searchBox('Search requests', 'Search requests') + combo('Show', [{ value: '', label: 'Every request', icon: 'layers' }, ...API_GROUPS.map((g) => ({ value: g.id, label: g.name, icon: API_ICON[g.id] }))]))}
<div class="apigrid">
  <section class="card apihow reveal" aria-labelledby="api-import">
    <h2 class="ttl2" id="api-import">${icon('download', 's')}Import the collection</h2>
    <p>One file holds every request in ${API_GROUPS.length} folders. It is a Postman collection (version 2.1), which Insomnia, Bruno and Hoppscotch import too. After importing, set <code>baseUrl</code> to the monitor's address and <code>monitorPassword</code> to its password.</p>
    <div class="ctas"><a class="btn fill" href="api/${API_FILE}" download>${icon('download', 's')}<span>Download the collection</span></a><a class="btn tone" href="${GH}/blob/main/door-monitor/api/${API_FILE}" rel="noopener">${icon('open', 's')}<span>See it on GitHub</span></a></div>
    <p class="cap">Made from <a href="${GH}/blob/main/door-monitor/api/collection.mjs" rel="noopener"><code>door-monitor/api/collection.mjs</code></a>. A test starts a real monitor and sends every request in it, and fails when the server has a route the collection lacks.</p>
  </section>
  <section class="card apivars reveal" aria-labelledby="api-vars">
    <h2 class="ttl2" id="api-vars">${icon('tune', 's')}Variables</h2>
    <dl class="apidl">${API_VARIABLES.map((v) => `<div><dt><code>${esc(v.key)}</code></dt><dd>${esc(v.description)}${v.value ? ` Starts as <code>${esc(v.value)}</code>.` : ' Starts empty.'}</dd></div>`).join('')}</dl>
    <p class="cap">Signed-in requests send the password in the <code>x-monitor-password</code> header. For curl, set two shell variables first; the password is read without showing it or keeping it in the shell history.</p>
    <pre class="apicurl" tabindex="0" aria-label="Shell setup"><code>${esc(apiSetup)}</code></pre>
    <div class="row"><button type="button" class="btn tone needs-js" data-copy="${esc(apiSetup)}" data-done="The shell setup is copied">${icon('copy', 's')}<span>Copy the shell setup</span></button></div>
  </section>
</div>
<p class="count" data-count role="status">${API_REQUESTS.length} requests</p>
${API_GROUPS.map((g) => `<section class="card apigroup reveal" data-hide-empty aria-labelledby="api-${g.id}">
  <h2 class="ttl2" id="api-${g.id}">${icon(API_ICON[g.id], 's')}${esc(g.name)}</h2>
  <ol class="apilist">${g.requests.map((r) => {
    const line = apiCurl(r);
    return `<li data-item data-group="${g.id}" data-text="${esc(`${r.name} ${r.method} ${r.path} ${r.doc}`)}">
    <div class="apitop"><span class="chip ${r.method === 'GET' ? 'ok' : 'acc'} apimeth">${r.method}</span><code class="apipath">${esc(r.path)}</code><span class="chip ${r.open ? 'mute' : ''}">${icon(r.open ? 'unlock' : 'lock', 's')}${r.open ? 'No sign-in' : 'Signed in'}</span></div>
    <h3 class="apiname">${esc(r.name)}</h3>
    <p class="cap">${esc(r.doc)}</p>
    <pre class="apicurl" tabindex="0" aria-label="${esc(r.name)} as a curl command"><code>${esc(line)}</code></pre>
    <div class="row"><button type="button" class="btn text needs-js" data-copy="${esc(line)}" data-done="${esc(r.name)} is copied as curl">${icon('copy', 's')}<span>Copy as curl</span></button></div>
  </li>`;
  }).join('')}</ol>
</section>`).join('\n')}
<div class="card empty" data-empty hidden>${icon('search', 'l')}<p>No request matches this search.</p></div>
</div>`,
  });
  // ---------------------------------------------------------------- README, as tabs
  // The README split into its opening part and one tab per section, the same split as the row of
  // links at the top of README.md. Without scripts every section shows, one under the other.
  const readmeLink = (href, isImage) => {
    const m = /^docs\/recording\/([^/#]+)$/.exec(href);
    if (m && recording && m[1] === recording.poster) return { href: `img/recording/${recording.poster}` };
    if (m && recording && m[1] === recording.file && !isImage) return { href: 'recording.html' };
    return linker('README.md', '')(href, isImage);
  };
  const readmeWeb = forWebsite(readme, `${GH}#website`);
  const readmeTabs = splitReadme(readmeWeb.md).map((sec, n) => {
    const body = sec.md.replace(n === 0 ? /^# .+\n/ : /^## .+\n/, '');
    const r = render(body, readmeLink);
    const words = plain(r.html.replace(/<[^>]+>/g, ' ')).split(/\s+/).filter(Boolean).length;
    return { ...sec, html: r.html, words, mins: Math.max(1, Math.round(words / 200)) };
  });
  const TAB_ICON = { overview: 'home', 'build-it': 'build', releases: 'download', website: 'globe', status: 'verified', license: 'article' };
  const tabIcon = (sec, n) => (n === 0 ? 'home' : TAB_ICON[sec.id] || 'article');
  page({
    file: 'readme.html', title: 'README', active: 'docs',
    desc: `The repository's README in ${readmeTabs.length} short tabs: ${readmeTabs.map((t) => t.title).join(', ')}.`,
    body: `${head('README', `The repository's <a href="${GH}#readme" rel="noopener">README</a> in ${readmeTabs.length} short tabs, one per section, made from the same file when this website is built.`)}
<div class="card rdtabs reveal" data-tabset>
  <div class="rdbar" role="tablist" aria-label="Sections of the README">
${readmeTabs.map((t, n) => `    <button type="button" role="tab" id="tab-${esc(t.id)}" aria-controls="${esc(t.id)}" aria-selected="${n === 0}" tabindex="${n === 0 ? 0 : -1}" data-tab="${esc(t.id)}">${icon(tabIcon(t, n), 's')}<span>${esc(t.title)}</span></button>`).join('\n')}
  </div>
${readmeTabs.map((t) => `  <section class="rdpanel prose" id="${esc(t.id)}" role="tabpanel" aria-labelledby="tab-${esc(t.id)}" tabindex="0" data-words="${t.words}">
    <header class="rdhead"><h2>${esc(t.title)}</h2><span class="chip mute">${icon('timer', 's')}<span>About ${t.mins} min to read</span></span></header>
${t.html}
  </section>`).join('\n')}
</div>`,
  });
  articles.forEach((a, n) => {
    const next = articles[n + 1];
    page({
      file: a.file, title: a.title, active: 'docs',
      desc: a.summary.slice(0, 200) || a.cover,
      body: `${head('Docs', 'The repository\'s articles, rendered on this website. Each one ends by pointing to the next.', '', 'p')}
<div class="docs">
  ${alist('../', a.slug)}
  <article class="card reader">
    <span class="lbl">Article ${n + 1} of ${articles.length}</span>
    <h1>${esc(a.title)}</h1>
    ${a.headings.length ? `<nav class="secnav" aria-label="Sections of this article">${a.headings.map((h) => `<a class="chip acc" href="#${h.id}">${icon('down', 's')}${esc(h.text)}</a>`).join('')}</nav>` : ''}
    <div class="prose">
${a.html}
    </div>
    <div class="srcrow"><p class="cap">Source: <a href="${GH}/blob/main/${a.path}" rel="noopener"><code>${esc(a.path)}</code></a></p>${openIn(a.path)}</div>
    <div class="next"><span class="lbl">Read next</span>${next
        ? `<a class="btn fill" href="../${next.file}">${esc(next.title)}${icon('arrow', 's')}</a>`
        : `<a class="btn fill" href="../roadmap.html">The roadmap${icon('arrow', 's')}</a>`}<a class="btn text" href="../docs.html">${icon('list', 's')}All articles</a></div>
  </article>
</div>`,
    });
  });

  // ---------------------------------------------------------------- Download
  const buildIt = `<section class="card" aria-labelledby="build-it">
      <h2 id="build-it" style="font-size:1.125rem;font-weight:800;margin-bottom:.5rem">Build it yourself</h2>
      <div class="prose" style="font-size:.875rem"><p>On Windows, from a fresh machine:</p><pre><code>.\\build.bat --run</code></pre><p>That installs what is missing, builds the engine and the app, and starts it. <a href="docs/building.html">Building</a> lists every flag.</p></div>
      <button type="button" class="btn tone needs-js" style="margin-top:.625rem" data-copy=".\\build.bat --run" data-done="The build command is copied">${icon('copy', 's')}Copy the command</button>
    </section>`;
  const history = Array.isArray(release.history) ? release.history : [];
  const changeList = (r) => (r.changes === null
    ? `<p class="cap">${icon('info', 's')} The commits of this release were not in the list read when this page was built. <a href="${GH}/releases/tag/${encodeURIComponent(r.tag)}" rel="noopener">The release on GitHub</a> has them.</p>`
    : r.changes.length
      ? `<ul class="clist">${r.changes.map((c) => `<li><a href="${GH}/commit/${esc(c.sha)}" rel="noopener"><code>${esc(c.sha.slice(0, 7))}</code></a> <span>${esc(c.subject)}</span></li>`).join('')}</ul>`
      : `<p class="cap">No new commits since the release before it.</p>`);
  // Release notes from GitHub, drawn by the same safe renderer as the articles: raw HTML stays text,
  // only https links stay links, and headings are made small and id-free so they cannot clash.
  const comingCard = (b) => {
    if (!b) return '';
    const own = b.steps.filter((s) => s.state !== 'skipped');
    const done = own.filter((s) => s.state === 'done').length;
    const word = { done: 'Done', running: 'Running', waiting: 'Waiting', failed: 'Failed' };
    const ic = { done: 'check', running: 'refresh', waiting: 'clock', failed: 'warn' };
    const time = (s) => s.state === 'done' ? spell(s.seconds ?? 0) : s.state === 'running' ? (s.percent ? `${s.percent}%` : spell(s.seconds ?? 0)) : s.state === 'failed' ? 'Failed' : s.usual ? `about ${spell(s.usual)}` : 'Waiting';
    const fill = (s) => s.state === 'done' ? 100 : s.state === 'running' ? (s.percent || 10) : 0;
    const brings = b.brings ? `<ul class="clist">${b.brings.map((c) => `<li><a href="${GH}/commit/${esc(c.sha)}" rel="noopener"><code>${esc(c.sha.slice(0, 7))}</code></a> <span>${esc(c.subject)}</span></li>`).join('')}</ul>${b.more ? `<p class="cap">And ${b.more} more on GitHub.</p>` : ''}` : `<p class="cap">The changes could not be listed when this page was built. <a href="${GH}/commits/main" rel="noopener">They are on GitHub</a>.</p>`;
    return `<section class="card coming" id="coming" aria-labelledby="coming-h" data-coming>
      <div class="cmhead"><span class="cmic" aria-hidden="true">${icon('download')}</span><div><h2 id="coming-h">Update coming soon</h2><span class="cap">From commit <a href="${GH}/commit/${esc(b.commit)}" rel="noopener"><code>${esc(b.commit.slice(0, 7))}</code></a></span></div><span class="chip ok cmchip">${b.queued ? 'Waiting for a machine' : 'Building'}</span></div>
      <div class="cmsegs" role="img" aria-label="${done} of ${own.length} stages done">${own.map((s) => `<i class="${s.state}"${s.state === 'running' ? ` style="--p:${fill(s)}%"` : ''}></i>`).join('')}</div>
      <p class="cap">${b.started ? `Started <time datetime="${esc(b.started)}" data-local>${esc(stamp(b.started, 'hm'))}</time>` : 'Waiting to start'}${b.soFar !== null ? `, ${esc(spell(b.soFar))} so far` : ''}${b.left !== null ? `, about ${esc(spell(b.left))} left (an estimate from the last build)` : ''}. As of <time datetime="${esc(b.read || release.checkedAt || builtAt)}" data-local>${esc(stamp(b.read || release.checkedAt || builtAt, 'hm'))}</time>, when this page was built; the page is built again when this build ends.</p>
      <div class="seg cmtabs" role="tablist" aria-label="Update coming soon">
        <button type="button" role="tab" aria-selected="true" aria-controls="cm-stages" id="cm-t1" data-cm="stages">${icon('check', 's')}Stages</button>
        <button type="button" role="tab" aria-selected="false" aria-controls="cm-brings" id="cm-t2" data-cm="brings">${icon('list', 's')}What it brings</button>
      </div>
      <ol class="cmsteps" id="cm-stages" role="tabpanel" aria-labelledby="cm-t1">${own.map((s) => `<li class="${s.state}"><span class="cmdot" aria-hidden="true">${icon(ic[s.state] || 'clock', 's')}</span><span class="cmname">${esc(s.name)}<span class="vh">: ${word[s.state] || s.state}</span></span><span class="tbar" aria-hidden="true"><i style="width:${fill(s)}%"></i></span><span class="tsec">${esc(time(s))}</span></li>`).join('')}</ol>
      <div class="cmbrings" id="cm-brings" role="tabpanel" aria-labelledby="cm-t2" hidden>${brings}</div>
      ${b.url ? `<a class="btn tone wide" href="${esc(b.url)}" rel="noopener">${icon('open', 's')}<span>Watch it on GitHub</span></a>` : ''}
    </section>`;
  };
  const relTiming = (r) => {
    const t = r.timing;
    if (!t || !Array.isArray(t.parts) || !t.parts.length) return '';
    const most = Math.max(1, ...t.parts.map((p) => p.seconds));
    const jobs = new Set(t.parts.map((p) => p.job)).size;
    const own = t.parts.filter((p) => !p.runner);
    const slow = own.length ? own.reduce((a, b) => (b.seconds > a.seconds ? b : a)) : null;
    return `<details class="reltime" data-timing>
      <summary>${icon('time', 's')}<span>How long each part took${t.total !== null ? `: ${esc(spell(t.total))} in all` : ''}</span>${slow ? `<span class="cap">Longest: ${esc(slow.name)}, ${esc(spell(slow.seconds))}</span>` : ''}</summary>
      <ol class="tbars">${t.parts.map((p) => `<li class="${p.runner ? 'runner' : ''}${p.state === 'failure' ? ' bad' : ''}${p.state === 'skipped' ? ' skip' : ''}"><span class="tname">${jobs > 1 ? `<span class="cap">${esc(p.job)}</span> ` : ''}${esc(p.name)}</span><span class="tsec">${esc(spell(p.seconds))}${p.state === 'skipped' ? ', skipped' : p.state === 'failure' ? ', failed' : ''}</span><span class="tbar" aria-hidden="true"><i style="width:${Math.max(1, Math.round((p.seconds / most) * 100))}%"></i></span></li>`).join('')}</ol>
      <p class="cap">Read from the GitHub Actions run that built this release.${t.left ? ` ${t.left} step${t.left === 1 ? '' : 's'} without a start and end time ${t.left === 1 ? 'is' : 'are'} left out.` : ''} Steps GitHub adds around the build are drawn quieter.${t.url ? ` <a href="${esc(t.url)}" rel="noopener">Open the run on GitHub</a>.` : ''}</p>
    </details>`;
  };
  // Lines of code at each release's commit, counted with git when this page is built
  // (site/lines.mjs). A commit never changes, so counts are kept in .cache/lines.json.
  const LINES_RELEASES = 12;
  const lineFile = join(here, '.cache', 'lines.json');
  const ownRepo = repo === join(here, '..');
  let lineMemo = {};
  if (!opts.lines && ownRepo) { try { lineMemo = JSON.parse(readFileSync(lineFile, 'utf8')) || {}; } catch { lineMemo = {}; } }
  const lineStart = Object.keys(lineMemo).length;
  const linesFor = (c) => {
    if (!c || typeof c !== 'string') return null;
    if (opts.lines) return opts.lines[c] || null;
    if (!(c in lineMemo)) lineMemo[c] = linesAt(repo, c);
    return lineMemo[c];
  };
  const counted = new Map();
  history.slice(0, LINES_RELEASES).forEach((r) => { const c = linesFor(r.commit); if (c) counted.set(r.tag, c); });
  // Code changed between a release and the one before it, for the estimate of a person's time.
  const changedFor = (from, to) => {
    if (!from || !to || typeof from !== 'string' || typeof to !== 'string') return null;
    const key = `${from}..${to}`;
    if (opts.lines) return opts.lines[key] || null;
    if (!(key in lineMemo)) lineMemo[key] = changedBetween(repo, from, to);
    return lineMemo[key];
  };
  const changedRel = new Map();
  history.slice(0, LINES_RELEASES).forEach((r, n) => { const p = history[n + 1]; const d = p && changedFor(p.commit, r.commit); if (d) changedRel.set(r.tag, d); });
  if (!opts.lines && ownRepo && Object.keys(lineMemo).length !== lineStart) {
    try { await mkdir(join(here, '.cache'), { recursive: true }); await writeFile(lineFile, JSON.stringify(lineMemo)); } catch { /* the counts are only kept for the next build */ }
  }
  const relLines = (r, prev) => {
    const c = counted.get(r.tag);
    if (!c) return '';
    const p = prev && counted.get(prev.tag);
    const diff = p ? c.code - p.code : null;
    const most = Math.max(1, ...c.langs.map((l) => l[1]));
    const change = diff === null ? '' : diff === 0 ? `the same as ${esc(prev.tag)}` : `${diff > 0 ? 'up' : 'down'} ${esc(grouped(Math.abs(diff)))} from ${esc(prev.tag)}`;
    const g = c.groups;
    return `<details class="reltime" data-lines data-code="${c.code}">
      <summary>${icon('code', 's')}<span>Lines of code: ${esc(grouped(c.code))}</span>${change ? `<span class="cap">${change}</span>` : ''}</summary>
      <ol class="tbars">${c.langs.map(([lang, n]) => `<li><span class="tname">${esc(lang)}</span><span class="tbar" aria-hidden="true"><i style="width:${Math.max(1, Math.round((n / most) * 100))}%"></i></span><span class="tsec">${esc(grouped(n))}</span></li>`).join('')}</ol>
      <p class="estimate" data-estimate data-hours="${Math.round(personHours(c.code))}">${icon('user', 's')}<span>A person would take ${esc(humanTime(personHours(c.code)))} to write this code from scratch${changedRel.has(r.tag) && prev ? `, and ${esc(humanTime(personHours(changedRel.get(r.tag).changed)))} for the ${esc(grouped(changedRel.get(r.tag).changed))} lines added or taken away since ${esc(prev.tag)}` : ''}.</span></p>
      <p class="cap">That is a rough guide from line counts (${esc(ESTIMATE_METHOD)}), not a measure of the work done here.</p>
      <p class="cap">Counted with git at commit <code>${esc(String(r.commit).slice(0, 7))}</code> when this page was built: ${esc(grouped(c.files))} files, code only. Counted apart and left out: design boards ${esc(grouped(g.design))} lines, docs ${esc(grouped(g.docs))}, data and settings ${esc(grouped(g.data))}${g.other ? `, other text ${esc(grouped(g.other))}` : ''}.</p>
    </details>`;
  };
  const relNotes = (r, open = false) => {
    if (!r.notes) return '';
    const html = render(r.notes, (href) => ({ href, external: true })).html
      .replace(/<h[1-4][^>]*>/g, '<h4>').replace(/<\/h[1-4]>/g, '</h4>');
    return `<details class="relnotes"${open ? ' open' : ''}><summary>${icon('article', 's')}<span>Release notes</span>${icon('down', 's')}</summary><div class="prose">${html}</div></details>`;
  };
  // GitHub Actions turned off for the account: a drumroll, then the account it was. Only
  // GitHub's own word that Actions is disabled shows it (actionsState in release.mjs).
  const acts = release.actions && typeof release.actions === 'object' ? release.actions : null;
  const drumAccount = acts && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(acts.account || '') ? acts.account : 'this account';
  const drum = acts && acts.state === 'off' ? `<section class="card drumroll" data-drumroll data-account="${esc(drumAccount)}" aria-labelledby="drum-h">
    <div class="dr-stage" aria-hidden="true">
      <span class="dr-glow"></span><span class="dr-flash"></span>
      <svg class="dr-drum" viewBox="0 0 160 120"><defs><linearGradient id="dr-body" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="var(--acc)"/><stop offset=".55" stop-color="var(--acc2)"/><stop offset="1" stop-color="var(--acc)"/></linearGradient><linearGradient id="dr-skin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#fff" stop-opacity=".55"/></linearGradient></defs>
        <path d="M22 46v36c0 12 26 22 58 22s58-10 58-22V46" fill="url(#dr-body)"/>
        <path d="M22 56c10 10 34 16 58 16s48-6 58-16M30 52l14 44M60 58l6 44M100 58l-6 44M130 52l-14 44" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="2.5" stroke-linecap="round"/>
        <ellipse cx="80" cy="46" rx="58" ry="20" fill="url(#dr-skin)"/><ellipse cx="80" cy="46" rx="58" ry="20" fill="none" stroke="rgba(255,255,255,.9)" stroke-width="3"/>
        <ellipse class="dr-ripple" cx="80" cy="46" rx="16" ry="5.5" fill="none" stroke="var(--acc)" stroke-width="2"/>
      </svg>
      <span class="dr-stick l"></span><span class="dr-stick r"></span>
      <span class="dr-burst"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span>
    </div>
    <div class="dr-text">
      <span class="lbl">Build service turned off</span>
      <h2 id="drum-h"><span class="dr-ask">Who turned off GitHub Actions?</span><span class="dr-name" data-dr-name>${esc(drumAccount)}</span></h2>
      <div class="dr-meter" aria-hidden="true"><span></span></div>
      <p class="dr-plain">GitHub says Actions is turned off for the account <b>${esc(drumAccount)}</b>, so no new release can be built until it is turned back on in that account's settings.</p>
      <p class="vh" role="status" aria-live="polite" data-dr-live></p>
      <div class="row">
        <button type="button" class="btn fill shine needs-js" data-dr-play>${icon('sound')}<span>Play the drumroll</span></button>
        <button type="button" class="btn tone needs-js" data-dr-again>${icon('refresh', 's')}<span>Roll it again, quietly</span></button>
        <a class="btn text" href="${GH}/settings/actions" rel="noopener">${icon('open', 's')}<span>Actions settings on GitHub</span></a>
      </div>
      <p class="cap">Read from GitHub when this page was built, <time datetime="${esc(release.checkedAt || builtAt)}" data-local>${esc(stamp(release.checkedAt || builtAt))}</time>. Only the account owner can turn it back on.</p>
    </div>
  </section>` : '';
  let dlMain;
  if (release.state === 'checked') {
    dlMain = `<section class="card main">
      <div class="okrow"><span class="okmark" aria-hidden="true"><span class="ring"></span><span class="ring" style="animation-delay:.7s"></span><b class="zoom">${icon('check', 'l')}</b></span>
        <div><span class="lbl">Checked release</span><h2>${esc(release.name)}</h2></div></div>
      <div class="getrow"><a class="btn fill big" href="${esc(release.setup.url)}" rel="noopener">${icon('download')}<span>Download the installer</span></a>
        <span class="cap">${esc(release.setup.name)}<br>${bytes(release.setup.size)}, for 64-bit Windows</span></div>
      <div class="checks"><span class="lbl">What was checked when this page was built</span>
        ${release.checks.map((c) => `<div><i aria-hidden="true">${icon('check')}</i><span>${esc(c)}</span></div>`).join('\n        ')}
      </div>
      <div><span class="lbl">SHA-256 of the installer</span>
        <div class="hash"><code>${esc(release.setup.sha256)}</code><button type="button" class="btn tone needs-js" data-copy="${esc(release.setup.sha256)}" data-done="The SHA-256 is copied">${icon('copy', 's')}Copy</button></div></div>
      <p class="note">${icon('warn')}<span>Nothing is signed, so Windows SmartScreen may warn about an unknown publisher. The release was built by GitHub Actions; the project's records do not show it being tried on a Windows machine yet.</span></p>
      <div class="also"><span class="lbl">Also in this release</span>
        ${release.others.map((o) => `<a class="chip acc filechip" href="${esc(o.url)}" rel="noopener">${icon('download', 's')}<span>${esc(o.name)}</span><span class="sz">${bytes(o.size)}</span></a>`).join('\n        ')}
        <a class="btn text" href="${esc(release.htmlUrl)}" rel="noopener">${icon('open', 's')}Open the release on GitHub</a></div>
      <p class="cap">Release ${esc(release.tag)}, published <time datetime="${esc(release.publishedAt)}" data-local>${esc(stamp(release.publishedAt))}</time>. Checked <time datetime="${esc(release.checkedAt || builtAt)}" data-local>${esc(stamp(release.checkedAt || builtAt))}</time>. A newer release may exist; <a href="${GH}/releases" rel="noopener">every release is on GitHub</a>.</p>
    </section>`;
  } else if (release.state === 'none') {
    dlMain = `<section class="card main">
      <span class="stateico" aria-hidden="true">${icon('info', 'l')}</span>
      <span class="lbl">No release yet</span><h2>There is nothing to download yet</h2>
      <p>No release has been published for this repository, so this page shows no download button. You can build the app yourself with one command.</p>
      <div class="getrow"><a class="btn tone" href="${GH}/releases" rel="noopener">${icon('open', 's')}Look at releases on GitHub</a></div>
    </section>`;
  } else {
    dlMain = `<section class="card main">
      <span class="stateico bad shake" aria-hidden="true">${icon('warn', 'l')}</span>
      <span class="lbl">Check failed</span><h2>The release could not be checked</h2>
      <p>${esc(release.reason || 'The release check did not pass.')} This page only offers a download after every check passes, so no download button is shown.</p>
      <p class="cap">${release.tag ? `Release looked at: ${esc(release.tag)}. ` : ''}Checked <time datetime="${esc(release.checkedAt || builtAt)}" data-local>${esc(stamp(release.checkedAt || builtAt))}</time>.</p>
      <div class="getrow"><a class="btn tone" href="${GH}/releases" rel="noopener">${icon('open', 's')}Look at releases on GitHub</a></div>
    </section>`;
  }
  page({
    file: 'download.html', title: 'Download', active: 'download', scripts: drum ? ['drumroll.js'] : [],
    desc: 'Download the Windows installer of Bambu Studio Glass. The button only appears after the newest release passes every check.',
    body: `${head('Download', 'The installer for Windows. The button only appears after the newest release passes every check.')}
${drum}<div class="dl">
    ${dlMain}
  <div class="side">
    ${comingCard(release.building)}
    ${buildIt}
    ${history[0] ? `<section class="card"><h2 style="font-size:1.125rem;font-weight:800;margin-bottom:.5rem">What changed in ${esc(history[0].tag)}</h2>${changeList(history[0])}${relTiming(history[0])}${relLines(history[0], history[1])}${relNotes(history[0])}<div class="row"><a class="btn text" href="changes.html">${icon('history', 's')}Every release and its changes</a></div></section>` : ''}
    <section class="card"><h2 style="font-size:1.125rem;font-weight:800;margin-bottom:.5rem">Good to know</h2>
      <div class="prose" style="font-size:.875rem"><ul><li>Every push builds a new release on GitHub Actions.</li><li>The installer adds a <code>bambu-studio-glass</code> command to your user PATH and removes it when uninstalled.</li><li>The app sends no usage statistics.</li><li>The <a href="roadmap.html">roadmap</a> says what works and what does not yet.</li></ul></div>
    </section>
  </div>
</div>`,
  });

  // ---------------------------------------------------------------- Status
  // What a shared status hub reads for this project, as on the FeatStatusHub board: the
  // registration, the release gates with their evidence and the completeness inventory. The
  // same report is published as status.json (site/status.mjs); nothing is sent anywhere.
  const status = statusReport({ repo: REPO, release, commit, builtAt, version, tally, roadmap: { done: roadmap.done, total: roadmap.total }, site: SITE_URL });
  const statusText = JSON.stringify(status, null, 2) + '\n';
  const gates = [];
  if (status.release) {
    for (const c of status.release.checks.passed) gates.push({ name: c, verdict: 'pass', ev: `GitHub release ${status.release.tag}, read when this page was built` });
    if (status.release.checks.result === 'failed') gates.push({ name: 'Newest release passes the download check', verdict: 'fail', ev: status.release.checks.reason });
  } else gates.push({ name: 'A release is published', verdict: 'wait', ev: 'No release of the app has been published yet.' });
  if (status.building) gates.push({ name: `Release build of ${status.building.commit ? status.building.commit.slice(0, 7) : 'a newer commit'}`, verdict: 'wait', ev: `${status.building.queued ? 'Queued' : `${status.building.stepsDone} of ${status.building.steps} steps done`} on GitHub Actions when this page was built` });
  const VERDICT = { pass: ['Passing', 'ok', 'okcircle'], wait: ['Waiting', 'acc', 'hourglass'], fail: ['Failing', 'warn', 'error'] };
  const gateN = (v) => gates.filter((g) => g.verdict === v).length;
  const STATUS_URL = SITE_URL + STATUS_FILE;
  const regRow = (label, value, copy) => `<div class="streg"><span class="lbl">${label}</span><span class="stval">${value}</span>${copy ? `<button type="button" class="btn text needs-js" data-copy="${esc(copy)}" data-done="${esc(label)} is copied">${icon('copy', 's')}<span>Copy</span></button>` : ''}</div>`;
  const inv = [
    ['Features that work on the website', tally.here, status.website.features.total, 'okcircle'],
    ['Features that work in part', tally.part, status.website.features.total, 'pending'],
    ['Roadmap items done', roadmap.done, roadmap.total, 'checklist'],
  ];
  const overallWord = { ok: ['Release checks pass', 'Every check on the newest release passed.'], failing: ['A release check fails', status.release && status.release.checks.reason], none: ['No release yet', 'Nothing is published, so no check has a verdict.'] }[status.overall];
  page({
    file: 'status.html', title: 'Status', active: 'status',
    desc: 'What a shared status hub sees for Bambu Studio Glass: its repository, its release channel, the result of each release check and how complete the project is. Also published as status.json.',
    body: `<div data-scope data-noun="gates">
${head('Status', 'What a shared status hub sees for this project. Every row is evidence read when this page was built, never intent.',
      searchBox('Search gates and evidence', 'Search gates and evidence') + combo('Show', [{ value: '', label: 'Every gate', icon: 'layers' }, { value: 'pass', label: 'Passing', icon: 'okcircle' }, { value: 'wait', label: 'Waiting', icon: 'hourglass' }, { value: 'fail', label: 'Failing', icon: 'error' }]))}
<div class="stgrid">
  <section class="card stover ${status.overall}" aria-labelledby="st-over">
    <span class="okmark" aria-hidden="true"><span class="ring"></span><span class="ring" style="animation-delay:.7s"></span><b class="zoom">${icon(status.overall === 'ok' ? 'check' : status.overall === 'none' ? 'info' : 'warn', 'l')}</b></span>
    <div><span class="lbl">Overall</span><h2 id="st-over">${esc(overallWord[0])}</h2><p class="cap">${esc(overallWord[1] || '')}</p></div>
    <div class="stcounts">${['pass', 'wait', 'fail'].map((v) => `<span class="chip ${VERDICT[v][1]}">${icon(VERDICT[v][2], 's')}${gateN(v)} ${VERDICT[v][0].toLowerCase()}</span>`).join('')}</div>
  </section>
  <section class="card stcard" aria-labelledby="st-reg">
    <h2 class="ttl2" id="st-reg">${icon('verified', 's')}Registration</h2>
    <p class="cap">What this project reports to a hub about itself.</p>
    ${regRow('Repository', `<a href="${GH}" rel="noopener"><code>${esc(REPO)}</code></a>`, GH)}
    ${regRow('Default branch', '<code>main</code>')}
    ${regRow('Release channel', status.channel ? `<span class="chip acc">${icon('tag', 's')}${esc(status.channel)}</span>` : '<span class="chip mute">None yet</span>')}
    ${regRow('Stable link', `<a href="${STATUS_FILE}"><code>${esc(STATUS_URL.replace(/^https:\/\//, ''))}</code></a>`, STATUS_URL)}
  </section>
  <section class="card stcard stgates" aria-labelledby="st-gates">
    <h2 class="ttl2" id="st-gates">${icon('shield', 's')}Release gates</h2>
    <p class="cap">Real verdicts only. A gate without one waits.</p>
    <p class="count" data-count role="status">${gates.length} gates</p>
    <ol class="stlist">${gates.map((g) => `<li data-item data-group="${g.verdict}" data-text="${esc(`${g.name} ${VERDICT[g.verdict][0]} ${g.ev}`)}"><span class="stdot ${g.verdict}" aria-hidden="true">${icon(VERDICT[g.verdict][2], 's')}</span><span class="stname">${esc(g.name)}<span class="cap">Evidence: ${esc(g.ev)}</span></span><span class="chip ${VERDICT[g.verdict][1]}">${VERDICT[g.verdict][0]}</span></li>`).join('')}</ol>
    <div class="empty" data-empty hidden>${icon('search', 'l')}<p>No gate matches this search.</p></div>
    ${status.release && status.release.url ? `<a class="btn text" href="${esc(status.release.url)}" rel="noopener">${icon('open', 's')}<span>Open ${esc(status.release.tag)} on GitHub</span></a>` : ''}
  </section>
  <section class="card stcard" aria-labelledby="st-inv">
    <h2 class="ttl2" id="st-inv">${icon('checklist', 's')}Completeness inventory</h2>
    <ol class="tbars stinv">${inv.map(([name, n, of, ic]) => `<li><span class="tname">${icon(ic, 's')} ${esc(name)}</span><span class="tbar" aria-hidden="true"><i style="width:${of ? Math.max(1, Math.round((n / of) * 100)) : 0}%"></i></span><span class="tsec">${n} of ${of}</span></li>`).join('')}</ol>
    <p class="cap">Website ${esc(version)} built <time datetime="${esc(builtAt)}" data-local>${esc(stamp(builtAt))}</time>${status.website.commit ? ` from <a href="${GH}/commit/${esc(status.website.commit)}" rel="noopener"><code>${esc(status.website.commit.slice(0, 7))}</code></a>` : ''}. <a href="features.html">Every feature</a> · <a href="roadmap.html">the roadmap</a>.</p>
  </section>
  <section class="card stcard stjson" aria-labelledby="st-json">
    <h2 class="ttl2" id="st-json">${icon('json', 's')}The report a hub reads</h2>
    <p class="cap">The hub fetches this file from the stable link on its own schedule. This website sends it nowhere and calls no hub. Schema <code>${esc(status.schema)}</code>.</p>
    <pre class="stpre" tabindex="0" aria-label="status.json"><code>${esc(statusText)}</code></pre>
    <div class="row"><button type="button" class="btn tone needs-js" data-copy="${esc(statusText)}" data-done="The status report is copied">${icon('copy', 's')}<span>Copy the report</span></button><a class="btn text" href="${STATUS_FILE}" download>${icon('download', 's')}<span>Download status.json</span></a></div>
  </section>
</div>
</div>`,
  });

  // ---------------------------------------------------------------- Changes
  // Every release of the app the release check read, newest first, with the commits each one added.
  // The dish each release is named after, from the dim sum cache that fetch-dimsum.mjs keeps.
  const dishByUrl = new Map();
  try {
    const dc = JSON.parse(await readFile(join(here, '.cache', 'dimsum.json'), 'utf8'));
    for (const d of dc.dishes || []) if (/^[A-Za-z0-9._-]+\.(?:jpe?g|png|webp)$/.test(d.file || '') && existsSync(join(here, '.cache', 'dimsum', d.file))) dishByUrl.set(d.url, d);
  } catch { /* no cache: the cards show the code name only */ }
  const relDish = (r) => {
    const d = r.photo && dishByUrl.get(r.photo);
    return d ? `<a class="reldish" data-school-hide href="img/dimsum/${esc(d.file)}" title="${esc(d.en)}: open the photo">${'<'}img src="img/dimsum/${esc(d.file)}" width="480" height="480" alt="${esc(d.alt)}" loading="lazy" decoding="async"></a>` : '';
  };
  const relCard = (r, n) => `<article class="card rel reveal" data-id="${esc(r.tag)}"${xdata({ name: r.name, published: r.publishedAt, commit: r.commit || null, changes: r.changes ? r.changes.map((c) => c.subject) : null, url: r.htmlUrl })} data-item data-group="${r.changes === null ? 'unlisted' : 'listed'}" data-text="${esc(`${r.tag} ${r.name} ${(r.changes || []).map((c) => c.subject).join(' ')}`)}">
    <header class="relhead"><span class="ic">${icon(n === 0 ? 'news' : 'tag', 's')}</span><div><h2>${r.codeName ? `<span data-school-hide>${esc(r.codeName)}</span><span data-school-only hidden>${esc(r.name)}</span>` : esc(r.name)}</h2>
      <p class="cap"><code>${esc(r.tag)}</code>, published <time datetime="${esc(r.publishedAt)}" data-local>${esc(stamp(r.publishedAt))}</time>${r.duration ? `, built in ${esc(r.duration)}` : ''}${r.commit ? `, from <a href="${GH}/commit/${esc(r.commit)}" rel="noopener"><code>${esc(r.commit.slice(0, 7))}</code></a>` : ''}.</p></div>
      ${n === 0 ? `<span class="chip ok">${icon('check', 's')}Newest</span>` : ''}${relDish(r)}</header>
    ${changeList(r)}
    ${relTiming(r)}
    ${relLines(r, history[n + 1])}
    ${relNotes(r)}
    <div class="row"><a class="btn text" href="${esc(r.htmlUrl)}" rel="noopener">${icon('open', 's')}Open on GitHub</a></div>
  </article>`;
  page({
    file: 'changes.html', title: 'Changes', active: 'changes', scripts: history.length ? ['exports-core.js', 'activity.js', 'lists.js'] : [],
    desc: 'Every release of Bambu Studio Glass with its date, its code name, the commit it was built from and the changes it brought.',
    body: `<div data-scope data-noun="releases"${history.length ? ' data-pick="releases"' : ''}>
${head('Changes', 'Every release with its date, the commit it was built from and the changes it brought. Read from GitHub when this page was built.',
      searchBox('Search releases and changes', 'Search releases and changes') + combo('Show', [{ value: '', label: 'Every release', icon: 'layers' }, { value: 'listed', label: 'Changes listed', icon: 'list' }, { value: 'unlisted', label: 'Changes only on GitHub', icon: 'open' }]) + (history.length ? pickTools() : ''))}
${history.length
    ? `${pickBar()}
<p class="count" data-count role="status" style="margin:.5rem 0">${history.length} releases</p>
<div class="rels" data-pick-list>
${history.map(relCard).join('\n')}
</div>
<div class="empty" data-empty hidden>${icon('search', 'l')}<p>No release matches.</p></div>`
    : `<div class="empty">${icon('history', 'l')}<p>${release.state === 'failed' ? esc(release.reason || 'The releases could not be read when this page was built.') : 'No release of the app has been published yet.'}</p></div>`}
<p class="cap" style="margin-top:1rem">Read <time datetime="${esc(release.checkedAt || builtAt)}" data-local>${esc(stamp(release.checkedAt || builtAt))}</time>. A newer release may exist; <a href="${GH}/releases" rel="noopener">every release is on GitHub</a>.</p>
</div>`,
  });

  // ---------------------------------------------------------------- Tools
  const sw = (key, label, on) => `<div class="orow"><span id="opt-${key}">${esc(label)}</span><button type="button" class="switch" role="switch" aria-checked="${on}" aria-labelledby="opt-${key}" data-opt="${key}"><span class="thumb">${icon('check', 's')}</span></button></div>`;
  const tbtn = (data, ic, label, cls = 'btn text', extra = '') => `<button type="button" class="${cls}" ${data}${extra}>${icon(ic, 's')}<span>${esc(label)}</span></button>`;
  const b64 = (k) => `data-b64="${k}"`;
  const otp = (k) => `data-otp="${k}"`;
  const cv = (k) => `data-cv="${k}"`;
  const ty = (k) => `data-ty="${k}"`;
  const dr = (k) => `data-dr="${k}"`;
  const wa = (k) => `data-wa="${k}"`;
  const rq = (k) => `data-rq="${k}"`;
  const ins = (k) => `data-ins="${k}"`;
  const mf = (k) => `data-mf="${k}"`;
  const bp = (k) => `data-bp="${k}"`;
  const dp = (k) => `data-dp="${k}"`;
  const ic = (k) => `data-ic="${k}"`;
  const al = (k) => `data-al="${k}"`;
  const dc = (k) => `data-dc="${k}"`;
  const dy = (k) => `data-dy="${k}"`;
  const wf = (k) => `data-wf="${k}"`;
  const waf = (key, part, on, inner) => `<div class="twaf" data-f="${key}" data-part="${part}" data-on="${on}" hidden>${inner}</div>`;
  const WEBAPP = createRequire(import.meta.url)('./src/webapp-core.js');
  const { METHODS: RQ_METHODS, FORMATS: RQ_FORMATS } = createRequire(import.meta.url)('./src/requests-core.js');
  const INS = createRequire(import.meta.url)('./src/installer-core.js');
  const MF = createRequire(import.meta.url)('./src/modelfile-core.js');
  const BP = createRequire(import.meta.url)('./src/buildplan-core.js');
  const DP = createRequire(import.meta.url)('./src/deps-core.js');
  // The pinned downloads come from the build's own manifest, so the checker and the build agree.
  const IC = createRequire(import.meta.url)('./src/icon-core.js');
  // The shipped icon, read frame by frame from app/ui/brand/glass.ico, and every line of the project that names it.
  const icIcoPath = join(repo, 'app', 'ui', 'brand', 'glass.ico');
  const icIco = existsSync(icIcoPath) ? IC.readIco(new Uint8Array(readFileSync(icIcoPath))) : { error: 'glass.ico is not in this checkout.' };
  const icFrames = icIco.frames || [];
  const icWireFiles = ['app/main.cjs', 'app/package.json', 'app/ui/app.css', 'app/ui/compact-shell.css', 'app/ui/glass.webmanifest', 'app/ui/index.html', 'hosted/ui/index.html', 'scripts/package-icons.ps1', 'tools/build-assistant/package.json', 'tools/deploy/main.cjs', 'tools/deploy/package.json', 'tools/deploy/scripts/preflight.cjs', 'tools/deploy/ui/index.html']
    .filter((f) => existsSync(join(repo, f))).map((f) => ({ path: f, text: readFileSync(join(repo, f), 'utf8') }));
  const icPlaces = IC.places(icWireFiles);
  const icGate = IC.gate(icFrames);
  const icBytes = existsSync(icIcoPath) ? statSync(icIcoPath).size : 0;
  const icKb = (n) => `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  const icHasArt = existsSync(join(repo, 'app', 'ui', 'brand', 'glass-512.png'));
  const icSheet = [128, 64, 48, 32, 24, 16].filter((n) => icFrames.some((f) => f.size === n));
  const SO = createRequire(import.meta.url)('./src/statusout-core.js');
  const DY = createRequire(import.meta.url)('./src/display-core.js');
  const WF = createRequire(import.meta.url)('./src/workflows-core.js');
  // The release machinery, read from the workflow files of this checkout with the site's own YAML reader.
  const wfDir = join(repo, '.github', 'workflows');
  const wfList = existsSync(wfDir) ? (await readdir(wfDir)).filter((f) => /\.ya?ml$/.test(f)).sort().map((f) => WF.fromWorkflow(f, WF.parseYaml(readFileSync(join(wfDir, f), 'utf8')))) : [];
  const wfDeps = existsSync(join(wfDir, 'DEPENDENCIES.md')) ? WF.dependencies(readFileSync(join(wfDir, 'DEPENDENCIES.md'), 'utf8')) : [];
  const wfJobs = wfList.reduce((n, w) => n + w.jobs.length, 0);
  const wfHand = wfList.filter((w) => w.on.dispatch);
  const wfAfter = [...new Set(wfList.flatMap((w) => (w.on.after ? w.on.after.workflows : [])))];
  const wfLabels = [...new Set(wfList.flatMap((w) => w.jobs.flatMap((j) => j.runsOn)))].sort();
  const dpData = DP.fromManifest(existsSync(join(repo, 'build.manifest.json')) ? JSON.parse(readFileSync(join(repo, 'build.manifest.json'), 'utf8')) : null);
  // The build steps come from the scripts themselves, so the planner says what they really print.
  const bpScript = (f) => { const at = join(repo, 'scripts', f); return existsSync(at) ? BP.readPhases(readFileSync(at, 'utf8')) : []; };
  const bpData = { repo: REPO, phases: { app: bpScript('build.ps1'), installer: bpScript('build-installer.ps1') } };
  // "Start from this app": the app's own name and version, and the portable exe of the newest checked
  // release as the one file to install (its name and size only; nothing is downloaded).
  const insPortable = release.state === 'checked' ? (release.others || []).find((o) => /-x64\.exe$/i.test(o.name)) : null;
  const insApp = { name: NAME, version, publisher: REPO.split('/')[0], url: GH, folder: NAME, output: `${NAME.replace(/[^A-Za-z0-9]+/g, '')}-Setup`, files: insPortable ? [{ path: insPortable.name, size: insPortable.size }] : [], from: insPortable ? release.tag : '' };
  // The script that each generated project runs as app.js. The website never runs it: it sits in tools.html as inert text.
  const WEBAPP_APP = readFileSync(new URL('./src/webapp-app.js', import.meta.url), 'utf8');
  if (/<\/script|<!--/i.test(WEBAPP_APP)) throw new Error('webapp-app.js must not hold </script or <!--');
  const DRAW = createRequire(import.meta.url)('./src/draw-core.js');
  const PEN_ICON = { ballpoint: 'pball', fountain: 'pfount', marker: 'pmarker', highlighter: 'phigh', pencil: 'ppencil', brush: 'pbrush', neon: 'pneon', line: 'pline', arrow: 'parrow', box: 'pbox', ring: 'pring', eraser: 'peraser' };
  const DRAW_PENS = DRAW.PENS.map((p) => [p.id, p.name, p.key, PEN_ICON[p.id]]);
  const DRAW_COLOURS = DRAW.COLOURS;
  page({
    file: 'tools.html', title: 'Tools', active: 'tools', scripts: ['exports-core.js', 'convert-core.js', 'qr-read.js', 'types-core.js', 'draw-core.js', 'webapp-core.js', 'requests-core.js', 'installer-core.js', 'modelfile-core.js', 'buildplan-core.js', 'deps-core.js', 'icon-core.js', 'statusout-core.js', 'display-core.js', 'queue-core.js', 'savedir-core.js', 'workflows-core.js', 'tools.js'],
    desc: 'Small tools that run in your browser: Base64 for text and files with a history, a file converter that tells a file by its bytes, one-time codes, a colour picker that translates any colour, a JSON editor that writes types in nine languages, pens for drawing on pictures, and a web app builder that makes a site to run in Docker. Nothing you type or drop here leaves this device.',
    body: `${head('Tools', 'Small tools that run in your browser. Nothing you type or drop here leaves this device.',
      `<div class="seg tabs needs-js" role="group" aria-label="Tool" data-tabs>${[['base64', 'Base64', 'binary'], ['converter', 'Converter', 'convert'], ['authenticator', 'Authenticator', 'shieldlock'], ['colour', 'Colours', 'palette'], ['types', 'Types', 'types'], ['draw', 'Draw', 'draw'], ['webapp', 'Web app', 'webapp'], ['requests', 'Requests', 'server'], ['installer', 'Installer', 'cube'], ['models', 'Models', 'spark'], ['build', 'Build', 'build'], ['deps', 'Downloads', 'stack'], ['icon', 'App icon', 'image'], ['alarms', 'Alarms', 'bell'], ['discord', 'Discord', 'send'], ['display', 'Pixel display', 'grid'], ['workflows', 'Workflows', 'rocket']].map(([v, l, i], n) => `<button type="button" data-value="${v}" aria-pressed="${n === 0}">${icon(i, 's')}<span>${l}</span></button>`).join('')}</div>`)}
<noscript><p class="note">${icon('info', 's')}<span>These tools run as JavaScript in your browser, and JavaScript is off. Nothing on this page works without it.</span></p></noscript>
<p class="tmore"><a class="btn text" href="minecraft.html">${icon('globe', 's')}<span>Minecraft rule examples</span></a><a class="btn text" href="vdisk.html">${icon('database', 's')}<span>Virtual disk examples</span></a><a class="btn text" href="testvm.html">${icon('desktop', 's')}<span>Test machine examples</span></a><a class="btn text" href="extensions.html">${icon('spark', 's')}<span>Extension examples</span></a><a class="btn text" href="owner.html">${icon('key', 's')}<span>First account owner example</span></a><a class="btn text" href="path.html">${icon('text', 's')}<span>Command on PATH example</span></a><a class="btn text" href="squirrel.html">${icon('verified', 's')}<span>Windows installer release check</span></a><a class="btn text" href="signing.html">${icon('key', 's')}<span>Signing only where required</span></a><a class="btn text" href="runners.html">${icon('server', 's')}<span>Choosing a build machine</span></a><a class="btn text" href="sealed-builds.html">${icon('lock', 's')}<span>Sealed builds on a public builder</span></a><a class="btn text" href="local-release.html">${icon('upload', 's')}<span>Local installer release</span></a><a class="btn text" href="forge.html">${icon('branch', 's')}<span>Publishing to a forge</span></a><a class="btn text" href="bundled.html">${icon('cloud', 's')}<span>Everything bundled, works offline</span></a><a class="btn text" href="private-app.html">${icon('desktop', 's')}<span>Website as a desktop app</span></a><a class="btn text" href="readme-banner.html">${icon('article', 's')}<span>README prompt banner</span></a><a class="btn text" href="project-memory.html">${icon('folder', 's')}<span>Project memory folders</span></a><a class="btn text" href="job-label.html">${icon('label', 's')}<span>Employment resume label</span></a><a class="btn text" href="game-models.html">${icon('database', 's')}<span>Shared game model catalogue</span></a><a class="btn text" href="game-realism.html">${icon('eye', 's')}<span>Game visual realism</span></a></p>
<div class="tsaveto needs-js" data-saveto>
  <span class="tdpic">${icon('folder', 's')}</span>
  <div class="tsavetxt"><strong>Files save to <span data-saveto-name>your Downloads folder</span></strong><span class="cap" data-saveto-note>Every Save on this page goes to the browser's Downloads folder. Choose a folder to save there instead.</span></div>
  <div class="trow">${tbtn('data-saveto-pick', 'folder', 'Choose a folder', 'btn tone')}${tbtn('data-saveto-reset hidden', 'undo', 'Use Downloads')}</div>
</div>
<div class="tpage needs-js" data-tools>
<div class="tgrid" data-tool="base64">
  <section class="card tcard tsrc" data-drop aria-labelledby="b64-src">
    <div class="thead"><h2 id="b64-src" ${b64('srctitle')}>Plain text or a file</h2><span class="chip mute" ${b64('size')}>0 bytes</span></div>
    <div class="seg" role="group" aria-label="Direction" ${b64('dir')}>${tbtn('data-value="encode" aria-pressed="true"', 'binary', 'Encode', '')}${tbtn('data-value="decode" aria-pressed="false"', 'text', 'Decode', '')}</div>
    <label class="vh" for="b64-in" ${b64('inlabel')}>Text to encode</label>
    <textarea class="tin mono" id="b64-in" ${b64('in')} rows="7" spellcheck="false" autocomplete="off"></textarea>
    <div class="filerow" ${b64('filerow')} hidden>${icon('file')}<div><strong ${b64('fname')}></strong><span class="cap" ${b64('ftype')}></span></div>${tbtn(b64('unfile'), 'x', 'Use typed text')}</div>
    <p class="cap" ${b64('hint')}>Text is read in the encoding picked under Options. Drop a file anywhere on this card.</p>
    <div class="trow">${tbtn(b64('pick'), 'upload', 'Choose a file', 'btn tone')}${tbtn(b64('clear'), 'trash', 'Clear')}<input type="file" ${b64('file')} hidden aria-label="Choose a file"></div>
    <div class="dropveil" aria-hidden="true">${icon('upload')}<span>Drop the file to use it</span></div>
  </section>
  <section class="card tcard topts" aria-labelledby="b64-opts">
    <div class="thead"><h2 id="b64-opts">Options</h2></div>
    <div class="orow" ${b64('alphabet')}><span>Alphabet</span>${combo('Alphabet', [{ value: 'std', label: 'Standard (+ and /)', icon: 'binary' }, { value: 'url', label: 'URL-safe (- and _)', icon: 'link' }, { value: 'mime', label: 'MIME (lines of 76)', icon: 'send' }])}</div>
    <div class="orow" ${b64('encoding')}><span>Text encoding</span>${combo('Text encoding', [{ value: 'utf-8', label: 'UTF-8', icon: 'translate' }, { value: 'utf-16le', label: 'UTF-16 LE', icon: 'text' }, { value: 'latin1', label: 'Latin-1', icon: 'english' }])}</div>
    ${sw('pad', 'Padding with =', true)}
    ${sw('wrap', 'Break lines at 76', false)}
    ${sw('strict', 'Strict decoding', true)}
    <p class="note" ${b64('mimenote')} hidden>${icon('info', 's')}<span>MIME always pads and always breaks lines at 76 characters.</span></p>
    <p class="cap">Strict decoding stops at the first character that does not belong and tells you where it is. With it off, such characters are skipped and counted.</p>
  </section>
  <section class="card tcard tres" aria-labelledby="b64-res">
    <div class="thead"><h2 id="b64-res" ${b64('outtitle')}>Base64</h2><span class="chip mute" ${b64('status')} role="status">Waiting</span></div>
    <div class="job" ${b64('job')} hidden><div class="bar flow" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span></span></div><span class="cap" ${b64('jobtext')}></span>${tbtn(b64('pause'), 'pause', 'Pause')}${tbtn(b64('cancel'), 'cancel', 'Cancel', 'btn text danger')}</div>
    <div class="terr" ${b64('error')} role="alert" hidden>${icon('error')}<span ${b64('errtext')}></span>${tbtn(b64('showerr'), 'target', 'Show me')}${tbtn(b64('lenient') + ' hidden', 'tune', 'Skip what does not belong')}</div>
    <label class="vh" for="b64-out">Result</label>
    <textarea class="tin mono" id="b64-out" ${b64('out')} rows="7" readonly spellcheck="false"></textarea>
    <div class="tprev" ${b64('preview')} hidden></div>
    <p class="cap tmeta" ${b64('meta')}></p>
    <div class="trow">${tbtn(b64('copy') + ' disabled', 'copy', 'Copy', 'btn fill')}${tbtn(b64('save') + ' disabled', 'save', 'Save as a file', 'btn tone')}${tbtn(b64('dataurl') + ' disabled', 'link', 'Copy as a data: address', 'btn tone')}${tbtn(b64('swap') + ' disabled', 'swap', 'Swap sides')}</div>
  </section>
  <section class="card tcard thist" aria-labelledby="b64-hist">
    <div class="thead"><h2 id="b64-hist">History</h2><span class="chip mute" ${b64('histcount')}>Nothing yet</span><span class="grow"></span>${tbtn(b64('undo') + ' disabled', 'undo', 'Undo')}${tbtn(b64('histjson') + ' disabled', 'download', 'Save as JSON')}${tbtn(b64('histzip') + ' disabled', 'folder', 'Save as ZIP')}${tbtn(b64('histclear') + ' disabled', 'trash', 'Clear the history', 'btn text danger')}</div>
    <ul class="b64hist" ${b64('hist')} aria-label="Earlier results"></ul>
    <p class="cap" ${b64('undoline')} aria-live="polite">Each finished result is listed here, newest first. The list stays in this tab and is forgotten when the tab closes. Undo puts back what Clear, Swap sides or a removal changed.</p>
  </section>
</div>
<div class="tgrid tconv" data-tool="converter" hidden>
  <section class="card tcard tdrop" data-cv-drop aria-label="Convert a file">
    <div class="cvzone" ${cv('zone')}>
      <span class="cvicon" aria-hidden="true">${icon('upload', 'l')}</span>
      <strong>Drop a file to convert</strong>
      <span class="cap">The type is worked out from the first bytes of the file, not from its name.</span>
      ${tbtn(cv('pick'), 'upload', 'Choose a file', 'btn fill shine')}
    </div>
    <input type="file" ${cv('file')} hidden aria-label="Choose a file to convert">
    <div class="cvfile" ${cv('box')} hidden>
      <div class="filerow">${icon('file')}<div><strong ${cv('fname')}></strong><span class="cap" ${cv('ftype')}></span></div>${tbtn(cv('another'), 'swap', 'Another file')}</div>
      <div class="cvto" ${cv('to')}></div>
      <div class="cvextra" ${cv('extra')}></div>
      <div class="trow">${tbtn(cv('go'), 'convert', 'Convert', 'btn fill shine')}</div>
      <div class="job" ${cv('job')} hidden><div class="bar flow" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span></span></div><span class="cap" ${cv('jobtext')}></span>${tbtn(cv('cancel'), 'cancel', 'Cancel', 'btn text danger')}</div>
      <div class="cvfix" ${cv('fix')} role="alert" hidden><div class="cvfixhead">${icon('error')}<strong ${cv('fixtitle')}>This did not work</strong></div><p ${cv('fixtext')}></p><div class="trow" ${cv('fixes')}></div></div>
      <div class="cvout" ${cv('out')} hidden><div class="cvprev" ${cv('prev')}></div><p class="cap tmeta" ${cv('meta')}></p><div class="trow" ${cv('acts')}></div></div>
    </div>
    <div class="dropveil" aria-hidden="true">${icon('upload')}<span>Drop the file to convert it</span></div>
  </section>
  <section class="card tcard tlist" aria-labelledby="cv-list">
    <div class="thead"><h2 id="cv-list">What can be converted here</h2><span class="grow"></span><div class="cvfind" ${cv('find')}>${searchBox('Search formats', 'Search formats')}</div></div>
    <ul class="cvrows" ${cv('rows')} aria-label="Formats"></ul>
    <p class="empty" ${cv('norow')} hidden>No format matches the search.</p>
    <p class="cap">A greyed row stays listed with what it is missing. Nothing is sent to a server to be converted.</p>
  </section>
</div>
<div class="tgrid" data-tool="authenticator" hidden>
  <section class="card tcard tcodes" aria-labelledby="otp-list">
    <div class="thead"><h2 id="otp-list">One-time codes</h2><span class="chip mute" ${otp('count')}>No accounts</span><span class="grow"></span><div class="cvfind" ${otp('filterbox')} hidden>${searchBox('Search accounts', 'Search accounts')}</div></div>
    <ul class="otps" ${otp('list')} aria-label="Accounts"></ul>
    <p class="empty" ${otp('nomatch')} hidden>No account matches the search.</p>
    <div class="tempty" ${otp('empty')}>${icon('key')}<strong>No accounts yet</strong><p>Add one with the card beside this one, or try the test account from RFC 6238. Its secret is published in the standard and protects nothing.</p>${tbtn(otp('test'), 'spark', 'Add the test account', 'btn tone')}</div>
    <div class="okeep" ${otp('keep')} aria-live="polite"></div>
    <div class="trow">${tbtn(otp('export') + ' disabled', 'download', 'Save the list without secrets')}</div>
    <p class="cap" ${otp('clock')}></p>
    <p class="cap">Secrets are kept in this browser only and are left out of ordinary exports.</p>
  </section>
  <section class="card tcard tadd" aria-labelledby="otp-add">
    <div class="thead"><h2 id="otp-add">Add an account</h2></div>
    <div class="oqr" ${otp('qr')}><span class="oqrnone">${icon('qr', 'l')}<span>The QR code of the setup address appears here once a secret is typed.</span></span></div>
    <p class="cap ocenter" ${otp('qrline')}>Scan with a phone, or type the secret below.</p>
    <label class="tfield"><span>Secret in base32</span><input class="tin mono" type="text" ${otp('secret')} placeholder="Secret in base32, or an otpauth:// address" autocomplete="off" spellcheck="false"></label>
    <div class="trow oread">${tbtn(otp('pick'), 'qrscan', 'Read a QR picture', 'btn tone')}${tbtn(otp('camera'), 'camera', 'Use the camera', 'btn tone')}<input type="file" accept="image/*" ${otp('file')} hidden aria-label="Choose a picture of a QR code"></div>
    <div class="ocam" ${otp('cam')} hidden><div class="ocamview"><video ${otp('video')} playsinline muted aria-label="What the camera sees"></video><span class="ocamframe" aria-hidden="true"><i></i><i></i><i></i><i></i><b></b></span></div><p class="cap ocenter" ${otp('camline')} aria-live="polite">Hold the QR code inside the frame.</p><div class="trow ocenter">${tbtn(otp('camstop'), 'close', 'Stop the camera')}</div></div>
    <p class="cap" ${otp('readline')} aria-live="polite">Pictures and the camera are read on this device. Nothing is sent anywhere. You can also paste a picture or drop one on the QR box.</p>
    <p class="note" ${otp('fromaddr')} hidden></p>
    <label class="tfield"><span>Name</span><input class="tin" type="text" ${otp('name')} placeholder="Taken from the address when left empty" autocomplete="off"></label>
    <details class="omore"><summary>${icon('tune', 's')}<span>Algorithm, digits and seconds</span>${icon('chev', 's')}</summary>
    <div class="orow" ${otp('algorithm')}><span>Algorithm</span>${combo('Algorithm', [{ value: 'SHA1', label: 'SHA-1 (usual)', icon: 'shieldlock' }, { value: 'SHA256', label: 'SHA-256', icon: 'shieldlock' }, { value: 'SHA512', label: 'SHA-512', icon: 'shieldlock' }])}</div>
    <div class="orow" ${otp('digits')}><span>Digits</span>${combo('Digits', [{ value: '6', label: '6 digits', icon: 'dialpad' }, { value: '7', label: '7 digits', icon: 'dialpad' }, { value: '8', label: '8 digits', icon: 'dialpad' }])}</div>
    <label class="orow"><span>Seconds per code</span><input class="tin num" type="number" ${otp('period')} value="30" min="1" max="3600" step="1"></label>
    </details>
    <div class="ocheck" ${otp('checkstep')} hidden>
      <p class="ostep">${icon('verified', 's')}<span ${otp('checkfor')}></span></p>
      <label class="tfield"><span>The code it shows now</span><input class="tin mono ocodein" type="text" inputmode="numeric" ${otp('typed')} autocomplete="one-time-code" spellcheck="false"></label>
      <div class="trow">${tbtn(otp('confirm'), 'check', 'Check and add', 'btn fill shine')}${tbtn(otp('back'), 'undo', 'Back')}</div>
    </div>
    <div class="terr" ${otp('error')} role="alert" hidden>${icon('error')}<span ${otp('errtext')}></span></div>
    <div class="trow" ${otp('addrow')}>${tbtn(otp('add'), 'plus', 'Add and check one code', 'btn fill shine')}</div>
    <p class="cap">The account is saved only after you type back one current code.</p>
    <div class="trow">${tbtn(otp('test2'), 'spark', 'Add the test account', 'btn text')}${tbtn(otp('check'), 'verified', 'Check this browser', 'btn text')}</div>
    <p class="cap" ${otp('checked')} aria-live="polite">Check this browser runs the published test values of RFC 4226 and RFC 6238 here, so you can see the sums are right.</p>
  </section>
</div>
<div class="tgrid" data-tool="colour" hidden>
  <section class="card tcard tcolin" aria-labelledby="col-in">
    <div class="thead"><h2 id="col-in">Any colour</h2><span class="grow"></span><span class="colbig" data-col-big aria-hidden="true"></span></div>
    <label class="tfield"><span>Type a colour in any format</span><input class="tin mono" type="text" data-col-in placeholder="#1fa84f, rgb(31 168 79), hsl(141 69% 39%), oklch(64% 0.17 149), seagreen" autocomplete="off" spellcheck="false"></label>
    <p class="cap" data-col-msg role="status"></p>
    <div data-col-picker></div>
    <p class="cap">Drag in the square for brightness and colourfulness, then the strips for hue and how solid it is. The square takes arrow keys too.</p>
  </section>
  <section class="card tcard tcolout" aria-labelledby="col-out">
    <div class="thead"><h2 id="col-out">The same colour, every way</h2></div>
    <ul class="colout" data-col-out aria-label="Formats"></ul>
    <div class="thead"><h3>Readable on it?</h3></div>
    <div class="row" data-col-contrast></div>
    <div class="trow">${tbtn('data-col-accent', 'palette', 'Use it as the website accent', 'btn tone')}</div>
    <p class="note">${icon('info', 's')}<span>Hex, RGB, HSL, HWB, OKLCH, OKLab, CMYK and the 148 colour names of CSS are read and written. CMYK here is the plain device sum, not a print profile.</span></p>
  </section>
</div>
<div class="tgrid ttypes" data-tool="types" hidden>
  <section class="card tcard tysrc" data-ty-drop aria-labelledby="ty-src">
    <div class="thead"><h2 id="ty-src">Source</h2><span class="chip mute" ${ty('size')}>0 bytes</span><span class="grow"></span>${tbtn(ty('pick'), 'upload', 'Open a file', 'btn tone')}<input type="file" ${ty('file')} hidden accept=".json,.ts,.d.ts,.graphql,.gql,application/json,text/plain" aria-label="Open a file to read types from"></div>
    <div class="seg" role="group" aria-label="What the source is" ${ty('kind')}>${tbtn('data-value="json" aria-pressed="true"', 'json', 'JSON', '')}${tbtn('data-value="schema" aria-pressed="false"', 'schema', 'JSON Schema', '')}${tbtn('data-value="typescript" aria-pressed="false"', 'code', 'TypeScript', '')}${tbtn('data-value="graphql" aria-pressed="false"', 'graph', 'GraphQL', '')}</div>
    <p class="cap" ${ty('cap')}>print-job.json. Generates on this computer as you type, no network.</p>
    <div class="tybar" ${ty('jsonbar')}>
      <div class="seg" role="group" aria-label="View" ${ty('view')}>${tbtn('data-value="tree" aria-pressed="true"', 'tree', 'Tree', '')}${tbtn('data-value="code" aria-pressed="false"', 'code', 'Code', '')}${tbtn('data-value="split" aria-pressed="false"', 'split', 'Split', '')}${tbtn('data-value="table" aria-pressed="false"', 'table', 'Table', '')}</div>
      <div class="tyfind" ${ty('find')}>${searchBox('Filter by JSONPath', 'Filter by JSONPath, key or value, like plates[*].ink')}</div>
    </div>
    <div class="tylock" ${ty('lockrow')}>
      <div class="orow"><span id="opt-tylock">Lock the current shape<small class="cap">Edits that change a type are flagged.</small></span><button type="button" class="switch" role="switch" aria-checked="false" aria-labelledby="opt-tylock" ${ty('lock')}><span class="thumb">${icon('check', 's')}</span></button></div>
    </div>
    <div class="tysel" ${ty('selrow')}>
      <code class="typath" ${ty('path')}>$</code>
      <div ${ty('kindbox')}>${combo('Type of the selected value', [{ value: 'string', label: 'string', icon: 'text' }, { value: 'number', label: 'number', icon: 'decimal' }, { value: 'integer', label: 'integer', icon: 'integer' }, { value: 'boolean', label: 'boolean', icon: 'check' }, { value: 'null', label: 'null', icon: 'off' }])}</div>
      <label class="tyval"><span class="vh">Value of the selected node</span><input class="tin mono" type="text" ${ty('value')} autocomplete="off" spellcheck="false" placeholder="Value"></label>
    </div>
    <div class="terr tybad" ${ty('bad')} role="alert" hidden>${icon('lock')}<span ${ty('badtext')}></span>${tbtn(ty('fix'), 'undo', 'Change it back', 'btn tone')}</div>
    <div class="tyviews" ${ty('views')}>
      <div class="tytree" ${ty('tree')} role="tree" aria-label="The document as a tree"></div>
      <div class="tyedit" ${ty('editor')}>
        <pre class="tygut" ${ty('gutter')} aria-hidden="true">1</pre>
        <label class="vh" for="ty-text">Source text</label>
        <textarea class="tytext" id="ty-text" ${ty('text')} spellcheck="false" autocomplete="off" wrap="off"></textarea>
      </div>
      <div class="tytable" ${ty('table')} hidden></div>
    </div>
    <p class="empty tynone" ${ty('none')} hidden>No node matches this JSONPath.</p>
    <div class="terr" ${ty('error')} role="alert" hidden>${icon('error')}<span ${ty('errtext')}></span>${tbtn(ty('showerr'), 'target', 'Show me')}</div>
    <div class="tyhist">
      <div class="thead"><h3>History</h3><span class="chip mute" ${ty('histcount')}>Nothing yet</span><span class="grow"></span>${tbtn(ty('undo') + ' disabled', 'undo', 'Undo')}</div>
      <ol class="tyhlist" ${ty('hist')} aria-label="Edits, newest first"></ol>
    </div>
    <div class="dropveil" aria-hidden="true">${icon('upload')}<span>Drop the file to read its types</span></div>
  </section>
  <section class="card tcard tyout" aria-labelledby="ty-out">
    <div class="thead"><h2 id="ty-out">Generated types</h2><span class="chip mute" ${ty('status')} role="status">Waiting</span></div>
    <p class="cap" ${ty('gencap')}>From the whole document.</p>
    <div class="orow" ${ty('lang')}><span>Language</span>${combo('Language', [['typescript', 'TypeScript'], ['python', 'Python'], ['rust', 'Rust'], ['csharp', 'C#'], ['go', 'Go'], ['kotlin', 'Kotlin'], ['swift', 'Swift'], ['java', 'Java'], ['schema', 'JSON Schema']].map(([value, label]) => ({ value, label, icon: value === 'schema' ? 'schema' : 'code' })))}</div>
    ${sw('tyjust', 'Just types, no serializers', false)}
    ${sw('tynode', 'From the selected node', false)}
    <label class="tfield"><span>Name of the top type</span><input class="tin" type="text" ${ty('name')} value="PrintJob" autocomplete="off" spellcheck="false"></label>
    <div class="tycode" ${ty('code')} tabindex="0" aria-label="Generated code"></div>
    <p class="cap tmeta" ${ty('lines')}></p>
    <div class="tyinf">
      <div class="thead"><h3>Inferred types</h3><span class="cap">Matches the code above</span></div>
      <ul class="tyclasses" ${ty('classes')}></ul>
    </div>
    <div class="trow">${tbtn(ty('copy') + ' disabled', 'copy', 'Copy code', 'btn fill shine')}${tbtn(ty('save') + ' disabled', 'save', 'Save as file', 'btn tone')}</div>
    <p class="cap">Every option has its own control here, with its default shown. Nothing you type is sent anywhere.</p>
  </section>
</div>
<div class="tgrid tdraw" data-tool="draw" hidden>
  <section class="card tcard tdcanvas" data-dr-drop aria-labelledby="dr-on">
    <div class="thead"><h2 id="dr-on">Drawing on <span ${dr('on')}>a blank board</span></h2><span class="grow"></span>${tbtn(dr('pick'), 'addphoto', 'Open a picture', 'btn tone')}${tbtn(dr('blank'), 'blankpage', 'Blank board')}<input type="file" accept="image/*" ${dr('file')} hidden aria-label="Open a picture to draw on"></div>
    <div class="tdbar" ${dr('bar')} data-shape="palette">
      <div class="tdpens" role="group" aria-label="Pens and shapes" ${dr('pens')}>${DRAW_PENS.map(([id, name, key, ic], n) => `<button type="button" data-pen="${id}" aria-pressed="${n === 0}" title="${esc(name)} (${key})" style="--i:${n}">${icon(ic, 's')}<span>${esc(name)}</span><kbd>${key}</kbd></button>`).join('')}</div>
      <div class="tdrow">
        <div class="tdswatches" role="group" aria-label="Colour" ${dr('swatches')}>${DRAW_COLOURS.map(([name, hex], n) => `<button type="button" data-colour="${hex}" aria-pressed="${n === 3}" aria-label="${esc(name)}" title="${esc(name)}" style="--c:${hex}">${icon('check', 's')}</button>`).join('')}<label class="tdown" title="Any colour">${icon('picker', 's')}<span class="vh">Any colour</span><input type="color" ${dr('own')} value="#4fb3ff"></label></div>
        <label class="tdslide">${icon('linew', 's')}<span>Width</span><input type="range" min="1" max="40" value="6" ${dr('width')} aria-label="Width"><output ${dr('widthout')}>6</output></label>
        <label class="tdslide">${icon('opacity', 's')}<span>Opacity</span><input type="range" min="5" max="100" value="100" ${dr('opacity')} aria-label="Opacity"><output ${dr('opout')}>100%</output></label>
        <div class="tdundo">${tbtn(dr('undo') + ' disabled', 'undo', 'Undo')}${tbtn(dr('redo') + ' disabled', 'redo', 'Redo')}<span class="cap" ${dr('histcap')}>No strokes yet</span></div>
      </div>
      <p class="tdpen" ${dr('penline')} aria-live="polite"><kbd>1</kbd><strong>Ballpoint (1)</strong><span>Even width at any speed</span></p>
    </div>
    <div class="tdstage" ${dr('stage')}>
      <canvas ${dr('canvas')} width="1600" height="1000" role="img" aria-label="The drawing"></canvas>
      <i class="tdring" ${dr('ring')} aria-hidden="true"></i>
    </div>
    <p class="cap">Keys 1 to 7 pick a pen, L, A, B and O a shape, E the eraser. Ctrl+Z undoes and Ctrl+Y redoes. Hold Shift for a straight stroke. Paste or drop a picture to draw on it.</p>
    <div class="dropveil" aria-hidden="true">${icon('upload')}<span>Drop the picture to draw on it</span></div>
  </section>
  <section class="card tcard tdside" aria-labelledby="dr-strokes">
    <div class="thead"><h2 id="dr-strokes">Strokes</h2><span class="chip mute" ${dr('count')}>None</span></div>
    <div ${dr('find')}>${searchBox('Find a stroke', 'Find a stroke by name or pen')}</div>
    <ol class="tdlist" ${dr('list')} aria-label="Strokes, oldest first"></ol>
    <p class="empty tdnone" ${dr('none')}>No strokes yet. Draw on the board.</p>
    ${sw('drlock', 'Shift lock', false)}
    <p class="cap tdsub">Holds strokes straight, like holding Shift. Default: off.</p>
    <div class="orow"><span>Toolbar shape</span><div class="seg" role="group" aria-label="Toolbar shape" ${dr('shape')}>${tbtn('data-value="palette" aria-pressed="true"', 'palette', 'Palette', '')}${tbtn('data-value="sliders" aria-pressed="false"', 'tune', 'Sliders', '')}${tbtn('data-value="disc" aria-pressed="false"', 'circle', 'Disc', '')}</div></div>
    <div class="thead"><h3>Export what is shown</h3></div>
    <div class="trow"><div class="seg" role="group" aria-label="Format" ${dr('fmt')}>${tbtn('data-value="svg" aria-pressed="false"', 'code', 'SVG', '')}${tbtn('data-value="png" aria-pressed="true"', 'image', 'PNG', '')}</div><div class="seg" role="group" aria-label="Scale" ${dr('scale')}>${tbtn('data-value="1" aria-pressed="false"', 'size', '1x', '')}${tbtn('data-value="2" aria-pressed="true"', 'size', '2x', '')}${tbtn('data-value="3" aria-pressed="false"', 'size', '3x', '')}</div></div>
    <div class="trow">${tbtn(dr('export'), 'download', 'Export PNG at 2x', 'btn fill shine')}</div>
    <div class="thead"><h3>Clear every stroke</h3></div>
    <p class="cap">Two keys and a full slide. Undo brings the strokes back.</p>
    <div class="trow">${tbtn(dr('clear') + ' disabled', 'trash', 'Clear', 'btn text danger')}</div>
    <p class="cap">Strokes stay in this tab and are forgotten when it closes. Nothing you draw or open is sent anywhere.</p>
  </section>
</div>
<div class="tgrid twa" data-tool="webapp" hidden>
  <section class="card tcard twahead" aria-labelledby="wa-title">
    <div class="twatitle"><h2 id="wa-title">Web app builder</h2><p class="cap" ${wa('sub')}>Print farm status, a site that runs in Docker. Version 1, not saved yet.</p></div>
    <div class="seg twabp" role="group" aria-label="Size to preview" ${wa('bp')}>${WEBAPP.BREAKPOINTS.map((b, n) => `<button type="button" data-value="${b.id}" aria-pressed="${n === 0}">${icon(b.icon, 's')}<span>${esc(b.label)}</span></button>`).join('')}</div>
    <div class="twahist">${tbtn(wa('undo') + ' disabled', 'undo', 'Undo')}${tbtn(wa('redo') + ' disabled', 'redo', 'Redo')}<span class="cap" ${wa('histcap')}>No changes yet</span></div>
    <div class="twamenuwrap">${tbtn(wa('menubtn') + ' aria-haspopup="menu" aria-expanded="false"', 'more', 'Element menu', 'btn tone')}
      <div class="twamenu" ${wa('menu')} hidden>
        ${searchBox('Filter the menu', 'Filter')}
        <div class="twamenuitems" role="menu" aria-label="Element menu" ${wa('menuitems')}><button type="button" role="menuitem" data-act="edit">${icon('edit', 's')}<span>Edit text in place</span><kbd>F2</kbd></button><button type="button" role="menuitem" data-act="duplicate">${icon('copy', 's')}<span>Duplicate</span><kbd>Ctrl+D</kbd></button><button type="button" role="menuitem" data-act="wrap">${icon('wrapin', 's')}<span>Wrap in a section</span><kbd>Ctrl+G</kbd></button><button type="button" role="menuitem" data-act="up">${icon('up', 's')}<span>Move up</span><kbd>Alt+Up</kbd></button><button type="button" role="menuitem" data-act="down">${icon('down', 's')}<span>Move down</span><kbd>Alt+Down</kbd></button><button type="button" role="menuitem" data-act="copystyle">${icon('paint', 's')}<span>Copy style</span><kbd>Ctrl+Alt+C</kbd></button><button type="button" role="menuitem" data-act="pastestyle">${icon('paste', 's')}<span>Paste style</span><kbd>Ctrl+Alt+V</kbd></button><button type="button" role="menuitem" data-act="parent">${icon('layers', 's')}<span>Select the parent section</span></button><button type="button" role="menuitem" data-act="before">${icon('plus', 's')}<span>Add one before</span></button><button type="button" role="menuitem" data-act="after">${icon('plus', 's')}<span>Add one after</span></button><button type="button" role="menuitem" data-act="hide">${icon('off', 's')}<span>Hide or show it in the page</span></button><button type="button" role="menuitem" data-act="lock">${icon('lock', 's')}<span>Lock or unlock it</span></button><button type="button" role="menuitem" data-act="component">${icon('stack', 's')}<span>Save as a component</span></button><button type="button" role="menuitem" data-act="delete" class="danger">${icon('trash', 's')}<span>Delete element</span><kbd>Del</kbd></button></div>
        <p class="cap" ${wa('menucount')}></p>
      </div>
    </div>
  </section>
  <section class="card tcard twaleft" aria-labelledby="wa-el">
    <div class="thead"><h2 id="wa-el">Elements</h2></div>
    <div ${wa('elfind')}>${searchBox('Search elements', 'Search elements')}</div>
    <div class="twatiles" ${wa('tiles')}>${WEBAPP.ELEMENTS.map((e) => `<button type="button" draggable="true" data-add="${e.type}" title="Add ${esc(e.label.toLowerCase())} after the selected element, or drag it onto the page">${icon(e.icon, 's')}<span>${esc(e.label)}</span></button>`).join('')}</div>
    <p class="empty" ${wa('notiles')} hidden>No element matches.</p>
    <div class="thead"><h3>Your components</h3><span class="chip mute" ${wa('compcount')}>0 saved</span></div>
    <div class="twacomps" ${wa('comps')}></div>
    <p class="cap" ${wa('nocomps')}>Right-click an element and pick Save as a component to keep it here, for any page.</p>
    <div class="thead"><h3>Layers</h3><span class="chip mute" ${wa('count')}>6 elements</span></div>
    <ol class="twalayers" ${wa('layers')} aria-label="Layers, in page order"></ol>
    <p class="cap">Drag a layer to move it, or use Alt with the up and down arrows.</p>
  </section>
  <section class="card tcard twamid" aria-labelledby="wa-live">
    <div class="thead"><span class="chip ok" ${wa('bpchip')}>${icon('desktop', 's')}<span>Desktop, 1280 px</span></span><h2 id="wa-live" class="twalive">Live preview</h2><span class="grow"></span><span class="cap">Click a part to select it. Drop an element on the page to add it there.</span></div>
    <div class="twastage" ${wa('stage')}><div class="twaframe" ${wa('frame')}><div class="twahost" ${wa('host')}></div></div></div>
    <div class="twadeploy">
      <div class="twatarget" ${wa('target')}>${combo('Where it runs', WEBAPP.TARGETS.map((t, n) => ({ value: t.id, label: t.label, icon: n === 0 ? 'device' : n === 1 ? 'server' : n === 2 ? 'docker' : 'cloud' })))}</div>
      <span class="chip mute" ${wa('live')}>${icon('history', 's')}<span>No version yet</span></span>
      <span class="grow"></span>
      ${tbtn(wa('rollback') + ' disabled', 'history', 'Roll back')}
      ${tbtn(wa('make'), 'rocket', 'Make version 1', 'btn fill shine')}
    </div>
    <p class="cap" ${wa('targetcap')}></p>
    <div class="twapath">
      <label class="tf">${icon('folder', 's')}<span>Data folder on the host</span><input type="text" ${wa('datadir')} value="./data" spellcheck="false" autocomplete="off"></label>
      <button type="button" class="pathdrop" ${wa('pathdrop')}>${icon('upload')}<span><b>Drop a folder or file here</b><span class="cap">or press to choose a folder</span></span></button>
      <input type="file" webkitdirectory hidden ${wa('pathpick')}>
    </div>
  </section>
  <section class="card tcard twaright" aria-labelledby="wa-ins">
    <div class="thead"><h2 id="wa-ins">Inspector</h2></div>
    <p class="cap" ${wa('selcap')}>Nothing selected</p>
    <div class="seg" role="group" aria-label="Inspector part" ${wa('tab')}>${tbtn('data-value="content" aria-pressed="true"', 'text', 'Content', '')}${tbtn('data-value="style" aria-pressed="false"', 'palette', 'Style', '')}${tbtn('data-value="data" aria-pressed="false"', 'database', 'Data', '')}</div>
    <div class="twains" ${wa('ins')}>
      ${waf('name', 'content', 'page', `<label class="twafield"><span>Page name</span><input type="text" maxlength="80" ${wa('name')} spellcheck="false"></label>`)}
      ${waf('title', 'content', 'section', `<label class="twafield"><span>Section title</span><input type="text" maxlength="200" ${wa('title')}></label>`)}
      ${waf('text', 'content', 'heading button form', `<label class="twafield"><span ${wa('textlabel')}>Heading text</span><input type="text" maxlength="300" ${wa('text')}></label>`)}
      ${waf('level', 'content', 'heading', `<div class="orow"><span>Level</span><div class="seg" role="group" aria-label="Heading level" ${wa('level')}>${[1, 2, 3].map((n) => `<button type="button" data-value="${n}" aria-pressed="${n === 2}">${icon('wheading', 's')}<span>H${n}</span></button>`).join('')}</div></div>`)}
      ${waf('body', 'content', 'text', `<label class="twafield"><span>Text</span><textarea rows="4" maxlength="2000" ${wa('body')}></textarea></label>`)}
      ${waf('alt', 'content', 'image', `<label class="twafield"><span>Describe the picture</span><input type="text" maxlength="300" ${wa('alt')}></label><div class="trow">${tbtn(wa('pic'), 'addphoto', 'Choose a picture', 'btn tone')}${tbtn(wa('nopic'), 'trash', 'Remove the picture')}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" ${wa('picfile')} hidden aria-label="Choose a picture for this element"></div>`)}
      ${waf('href', 'content', 'button', `<label class="twafield"><span>Link</span><input type="text" maxlength="500" ${wa('href')} spellcheck="false" placeholder="#request or https://"></label><p class="cap" ${wa('hrefcap')}>Web, mail and page links only; anything else becomes #.</p>`)}
      ${waf('fields', 'content', 'form', `<label class="twafield"><span>Fields, with commas between</span><input type="text" maxlength="500" ${wa('fields')}></label><label class="twafield"><span>Button label</span><input type="text" maxlength="100" ${wa('submit')}></label>`)}
      ${waf('aria', 'content', 'cards table', `<label class="twafield"><span>Accessible name</span><input type="text" maxlength="200" ${wa('aria')}></label>`)}
      ${waf('phone', 'content', 'section heading text image button cards form table', `<div class="orow"><span id="opt-waphone">Show on phones</span><button type="button" class="switch" role="switch" aria-checked="true" aria-labelledby="opt-waphone" data-opt="waphone"><span class="thumb">${icon('check', 's')}</span></button></div><p class="cap">Off hides this element below 600 px wide. Default: on, shown everywhere.</p>`)}
      ${waf('radius', 'style', 'image button cards', `<label class="tdslide twaslide">${icon('circle', 's')}<span ${wa('radiuslabel')}>Corner radius</span><input type="range" min="0" max="28" step="2" ${wa('radius')} aria-label="Corner radius"><output ${wa('radiusout')}>16 px</output></label>`)}
      ${waf('cols', 'style', 'cards', `<div class="orow twacols"><div><span ${wa('colslabel')}>Columns at desktop size</span><p class="cap">Changes this size only.</p></div><div class="twastep">${tbtn(wa('colsdn'), 'minus', 'Fewer columns', 'btn text icon')}<output ${wa('colsout')}>3</output>${tbtn(wa('colsup'), 'plus', 'More columns', 'btn text icon')}</div></div>`)}
      ${waf('tone', 'style', 'button cards', `<div class="orow"><span ${wa('tonelabel')}>Colour</span><div class="tdswatches" role="group" aria-label="Colour" ${wa('tone')}>${WEBAPP.TONES.map((t) => `<button type="button" data-value="${t.id}" aria-pressed="${t.id === 'accent'}" aria-label="${esc(t.label)}" title="${esc(t.label)}" style="--c:${t.hex}">${icon('check', 's')}</button>`).join('')}</div></div>`)}
      ${waf('nostyle', 'style', 'page section heading text form table', `<p class="empty">${icon('palette', 's')}<span>This has no style of its own. The page keeps one look so it reads well on every screen.</span></p>`)}
      ${waf('bind', 'data', 'cards table', `<div class="orow twabind" ${wa('bind')}><span>Bound to</span>${combo('Bound to', WEBAPP.BINDINGS.map((b) => ({ value: b.id, label: b.label, icon: b.id === 'none' ? 'off' : 'database' })))}</div>`)}
      ${waf('refresh', 'data', 'cards table', `<div class="orow"><span>Refresh</span><div class="seg" role="group" aria-label="Refresh" ${wa('refresh')}>${WEBAPP.REFRESH.map((n) => `<button type="button" data-value="${n}" aria-pressed="${n === 10}">${icon('refresh', 's')}<span>${n} s</span></button>`).join('')}</div></div><p class="cap" ${wa('datacap')}></p>`)}
      ${waf('nodata', 'data', 'page section heading text image button form', `<p class="empty">${icon('database', 's')}<span>Only card grids and data tables read data. Select one to bind it.</span></p>`)}
    </div>
    <p class="cap twafoot">Make version puts the page into a project with its own Dockerfile and Compose file, ready for docker compose up. Open project reads a project.json back in.</p>
    <div class="trow">${tbtn(wa('open'), 'upload', 'Open project')}<input type="file" accept=".json,.zip,application/json,application/zip" ${wa('file')} hidden aria-label="Open a project made by the web app builder">${tbtn(wa('reset'), 'reset', 'Start from the sample')}</div>
  </section>
  <dialog class="twadone" ${wa('done')} aria-labelledby="wa-done-h">
    <div class="twaconfetti" aria-hidden="true">${Array.from({ length: 22 }, (_, i) => `<i style="--x:${(i * 37) % 100}%;--d:${((i * 0.23) % 2.6).toFixed(2)}s;--c:var(--${['acc', 'acc2', 'acc3', 'warn'][i % 4]})"></i>`).join('')}</div>
    <div class="twadoneicon">${icon('rocket')}</div>
    <h2 id="wa-done-h" ${wa('doneh')}>Version 1 is ready</h2>
    <p ${wa('donetext')}></p>
    <ul class="twadonelist" ${wa('donelist')}></ul>
    <div class="trow">${tbtn(wa('again'), 'download', 'Save the ZIP again')}<span class="grow"></span>${tbtn(wa('back'), 'back', 'Back to the builder', 'btn fill')}</div>
  </dialog>
  <script type="text/plain" id="wa-appjs">${WEBAPP_APP}</script>
</div>
<div class="tgrid trq" data-tool="requests" hidden>
  <section class="card tcard trqhead" aria-labelledby="rq-title">
    <div class="trqtitle"><h2 id="rq-title">Request workbench</h2><p class="cap" ${rq('sub')}>Read a request collection or a curl command, fill in the variables, and copy the request as a command. This website never sends it.</p></div>
    <div class="trow">
      ${tbtn(rq('door'), 'server', 'Use the door monitor collection', 'btn fill shine')}
      ${tbtn(rq('open'), 'upload', 'Open a collection', 'btn tone')}<input type="file" accept=".json,application/json" ${rq('file')} hidden aria-label="Open a request collection in the 2.0 or 2.1 format">
      ${tbtn(rq('curlbtn') + ' aria-expanded="false"', 'code', 'Read a curl command')}
      ${tbtn(rq('save'), 'download', 'Save the collection')}
      ${tbtn(rq('undo') + ' disabled', 'undo', 'Undo')}
    </div>
    <div class="trqcurl" ${rq('curlbox')} hidden>
      <label class="twafield"><span>curl command</span><textarea rows="4" spellcheck="false" ${rq('curl')} data-info="Paste a whole curl command, as copied from a browser's network panel or a guide. Its address, method, headers, body and user name are kept." placeholder="curl -X POST https://example.com/api -H 'Content-Type: application/json' --data-raw '{}'"></textarea></label>
      <div class="trow">${tbtn(rq('curlread'), 'plus', 'Add it as a request', 'btn fill')}<p class="cap" ${rq('curlcap')} role="status">Shell variables such as $BASE become {{BASE}}.</p></div>
    </div>
    <p class="cap trqdrop" ${rq('note')} role="status">Nothing open yet. Drop a collection file anywhere on this panel too.</p>
  </section>
  <section class="card tcard trqleft" aria-labelledby="rq-list">
    <div class="thead"><h2 id="rq-list">Requests</h2><span class="chip mute" ${rq('count')}>0 requests</span></div>
    <div ${rq('find')}>${searchBox('Search requests', 'Search requests')}</div>
    <div class="trqlist" ${rq('list')} role="listbox" aria-label="Requests"></div>
    <p class="empty" ${rq('none')} hidden>No request matches.</p>
    <div class="trow">${tbtn(rq('new'), 'plus', 'New request', 'btn tone')}</div>
  </section>
  <section class="card tcard trqmid" aria-labelledby="rq-edit">
    <div class="thead"><h2 id="rq-edit">Request</h2>${tbtn(rq('dup'), 'copy', 'Duplicate')}${tbtn(rq('del'), 'trash', 'Delete', 'btn text danger')}</div>
    <div class="trqedit" ${rq('editor')}>
      <label class="twafield"><span>Name</span><input type="text" maxlength="120" ${rq('name')} data-info="The name shown in the list on the left. It is never part of the request."></label>
      <div class="trqline"><div ${rq('method')} data-info="GET reads, POST sends something new, PUT and PATCH change it, DELETE removes it. HEAD and OPTIONS ask about it without the body.">${combo('Method', RQ_METHODS.map((m) => ({ value: m, label: m, icon: m === 'GET' ? 'download' : m === 'DELETE' ? 'trash' : m === 'HEAD' || m === 'OPTIONS' ? 'info' : 'upload' })))}</div><label class="twafield trqurl"><span>Address</span><input type="text" ${rq('url')} spellcheck="false" autocomplete="off" placeholder="{{baseUrl}}/api/state" data-info="The whole web address, starting with http:// or https://. A name in double braces, such as {{baseUrl}}, is filled in from the variables."></label></div>
      <div class="thead"><h3>Headers</h3><span class="chip mute" ${rq('hcount')}>0</span><span class="grow"></span>${tbtn(rq('addh'), 'plus', 'Add a header')}</div>
      <div class="trqheads" ${rq('heads')} data-no-info></div>
      <div class="thead"><h3>Body</h3></div>
      <div class="seg" role="group" aria-label="Body" ${rq('bodymode')} data-info="None sends no body. Text sends what you type below. File puts the name of a file in the command, which then reads that file from your disk.">${[['none', 'None', 'off'], ['raw', 'Text', 'text'], ['file', 'File', 'file']].map(([v, l, i], n) => `<button type="button" data-value="${v}" aria-pressed="${n === 0}">${icon(i, 's')}<span>${l}</span></button>`).join('')}</div>
      <label class="twafield" ${rq('rawwrap')} hidden><span>Body text</span><textarea rows="5" spellcheck="false" ${rq('raw')}></textarea></label>
      <label class="twafield" ${rq('filewrap')} hidden><span>File name to send</span><input type="text" ${rq('filename')} spellcheck="false" placeholder="model.3mf"></label>
      <div class="thead"><h3>Sign-in</h3></div>
      <div ${rq('auth')} data-info="Same as the collection uses the sign-in set for the whole collection, such as the door monitor password header. The other choices give this request its own.">${combo('Sign-in', [{ value: 'inherit', label: 'Same as the collection', icon: 'layers' }, { value: 'none', label: 'No sign-in', icon: 'unlock' }, { value: 'apikey', label: 'Key in a header', icon: 'key' }, { value: 'bearer', label: 'Bearer token', icon: 'shieldlock' }, { value: 'basic', label: 'User name and password', icon: 'user' }])}</div>
      <div class="trqauth" ${rq('authf')}></div>
      <p class="cap" ${rq('doc')}></p>
    </div>
    <p class="empty" ${rq('noreq')}>${icon('server', 's')}<span>Pick a request on the left, or start a new one.</span></p>
  </section>
  <section class="card tcard trqright" aria-labelledby="rq-vars">
    <div class="thead"><h2 id="rq-vars">Variables</h2><span class="grow"></span>${tbtn(rq('addv'), 'plus', 'Add a variable')}</div>
    <div class="trqvars" ${rq('vars')} data-no-info></div>
    <p class="cap">Values that look like passwords, keys or tokens are hidden here and left empty when you save the collection. Everything stays in this tab: nothing is kept after you close it.</p>
    <div class="thead"><h2>Command</h2></div>
    <div class="seg trqfmt" role="group" aria-label="Command format" ${rq('fmt')} data-info="curl runs on Linux, macOS and Windows. PowerShell is built into Windows. HTTPie is a friendlier command line tool. HTTP message is the raw request, for reading or for other tools.">${RQ_FORMATS.map((f, n) => `<button type="button" data-value="${f.id}" aria-pressed="${n === 0}">${icon(f.id === 'curl' ? 'code' : f.id === 'powershell' ? 'json' : f.id === 'httpie' ? 'swap' : 'list', 's')}<span>${esc(f.name)}</span></button>`).join('')}</div>
    <div class="orow"><span id="opt-rqhide">Hide secrets in the command</span><button type="button" class="switch" role="switch" aria-checked="true" aria-labelledby="opt-rqhide" ${rq('hide')}><span class="thumb">${icon('check', 's')}</span></button></div>
    <div class="trqmiss" ${rq('miss')} hidden></div>
    <p class="note trqprob" ${rq('prob')} role="alert" hidden></p>
    <pre class="apicurl trqout" ${rq('out')} tabindex="0" aria-label="The request as a command"></pre>
    <div class="trow">${tbtn(rq('copy'), 'copy', 'Copy the command', 'btn fill shine')}<span class="cap">Run it in a terminal on a computer that can reach the server.</span></div>
  </section>
  <script type="application/json" id="rq-door">${collectionText().replace(/</g, '\\u003c')}</script>
</div>
<div class="tgrid tins" data-tool="installer" hidden>
  <section class="card tcard tinshead" aria-labelledby="ins-title">
    <div class="trqtitle"><h2 id="ins-title">Installer studio</h2><p class="cap">Plan a Windows installer: its files, the pages of setup, shortcuts and PATH. The studio writes the script for Inno Setup, NSIS or WiX, and you build it with that tool on a Windows PC. Files you add are listed by name and size only; nothing is read or sent.</p></div>
    <div class="trow">
      ${tbtn(ins('app'), 'rocket', 'Start from this app', 'btn fill shine')}
      ${tbtn(ins('open'), 'upload', 'Open a project', 'btn tone')}<input type="file" accept=".json,application/json" ${ins('openfile')} hidden aria-label="Open an installer project saved by this tab">
      ${tbtn(ins('save'), 'download', 'Save the project')}
      ${tbtn(ins('new'), 'plus', 'New project')}
      ${tbtn(ins('undo') + ' disabled', 'undo', 'Undo')}
    </div>
    <div class="tinsgrid">
      <label class="twafield"><span>App name</span><input type="text" maxlength="120" ${ins('name')} data-info="Shown in setup, the Start menu and Installed apps."></label>
      <label class="twafield"><span>Version</span><input type="text" maxlength="23" ${ins('version')} spellcheck="false" inputmode="decimal" data-info="Numbers with dots, such as 1.2.0. An MSI keeps the first two numbers at 255 or less."></label>
      <label class="twafield"><span>Publisher</span><input type="text" maxlength="120" ${ins('publisher')} data-info="Who makes the app, shown in Installed apps. Leave it empty to use the app name."></label>
      <label class="twafield"><span>Web address</span><input type="url" maxlength="400" ${ins('url')} spellcheck="false" placeholder="https://" data-info="Shown as the support link in Installed apps. It starts with https://."></label>
      <label class="twafield"><span>Install folder</span><input type="text" maxlength="120" ${ins('folder')} data-info="The folder's name inside Program Files, or inside your own Programs folder when installing for one person."></label>
      <label class="twafield"><span>Setup file name</span><input type="text" maxlength="80" ${ins('output')} spellcheck="false" data-info="The name of the setup file the tool makes, without .exe or .msi. Letters, numbers, dots, dashes and underscores."></label>
      <div class="twafield tinsid"><span>App id</span><div class="trow"><input type="text" maxlength="36" ${ins('id')} spellcheck="false" aria-label="App id" data-info="A GUID that tells Windows this is the same app when you install a newer version. Keep it once you publish."><button type="button" class="btn icon text" ${ins('newid')} aria-label="Make a new random id" title="Make a new random id">${icon('swap', 's')}</button></div></div>
      <div class="twafield"><span>Install for</span><div class="seg" role="group" aria-label="Install for" ${ins('scope')} data-info="Just me installs without asking for an administrator. Everyone puts it in Program Files for every user.">${[['user', 'Just me', 'user'], ['machine', 'Everyone', 'windows']].map(([v, l, i], n) => `<button type="button" data-value="${v}" aria-pressed="${n === 0}">${icon(i, 's')}<span>${l}</span></button>`).join('')}</div></div>
    </div>
    <p class="cap trqdrop" ${ins('note')} role="status">Drop files or a folder anywhere on this panel to add them to the payload.</p>
  </section>
  <section class="card tcard tinsleft" aria-labelledby="ins-pay">
    <div class="thead"><h2 id="ins-pay">Payload</h2><span class="chip mute" ${ins('count')}>0 files</span></div>
    <p class="cap" ${ins('sum')}>What the installer puts on the PC.</p>
    <div ${ins('find')}>${searchBox('Search the payload', 'Search the payload')}</div>
    <div class="tinslist" ${ins('list')} role="list" aria-label="Payload files" data-no-info></div>
    <p class="empty" ${ins('none')} hidden>No payload file matches.</p>
    <div class="trow">
      ${tbtn(ins('addfiles'), 'plus', 'Add files', 'btn tone')}<input type="file" multiple ${ins('files')} hidden aria-label="Add files to the payload">
      ${tbtn(ins('adddir'), 'folder', 'Add a folder')}<input type="file" multiple webkitdirectory ${ins('dir')} hidden aria-label="Add a folder to the payload">
      ${tbtn(ins('clear'), 'trash', 'Clear', 'btn text danger')}
    </div>
    <div class="twafield"><span>Program to start</span><div ${ins('exe')} data-info="The program the shortcuts and Start after setup open."></div></div>
    <label class="twafield"><span>Folder of the files next to the script</span><input type="text" maxlength="120" ${ins('source')} spellcheck="false" data-info="Where the tool finds the files when it builds the installer, next to the script. Dist is the usual name."></label>
  </section>
  <section class="card tcard tinsmid" aria-labelledby="ins-flow">
    <div class="thead"><h2 id="ins-flow">Setup flow</h2><span class="chip mute" ${ins('pagecount')}>0 pages</span></div>
    <p class="cap">Press a page to see it and change its words.</p>
    <div class="tinspages" ${ins('pages')} role="tablist" aria-label="Setup pages" data-no-info></div>
    <div class="tinswin" ${ins('preview')} aria-live="polite">
      <div class="tinsbar"><span class="tinsdot"></span><span class="tinsdot"></span><span class="tinsdot"></span><b ${ins('pvtitle')}>Setup</b></div>
      <div class="tinsbody"><div class="tinsside">${icon('cube', 'l')}</div><div class="tinsmain"><h3 ${ins('pvhead')}></h3><p ${ins('pvtext')}></p><div class="tinsfield" ${ins('pvfield')} hidden></div></div></div>
      <div class="tinsfoot"><button type="button" class="btn text" ${ins('pvback')}>${icon('back', 's')}<span>Back</span></button><button type="button" class="btn fill" ${ins('pvnext')}>${icon('arrow', 's')}<span>Next</span></button></div>
    </div>
    <div class="tinsedit" data-no-info>
      <div class="orow"><span id="opt-insshow">Show this page</span><button type="button" class="switch" role="switch" aria-checked="true" aria-labelledby="opt-insshow" ${ins('show')}><span class="thumb">${icon('check', 's')}</span></button></div>
      <p class="cap" ${ins('showcap')}>Hidden pages keep their defaults and are skipped.</p>
      <label class="twafield"><span>Title</span><input type="text" maxlength="200" ${ins('phead')}></label>
      <label class="twafield"><span>Words</span><textarea rows="3" maxlength="2000" ${ins('ptext')}></textarea></label>
      <p class="cap">{name}, {version}, {publisher} and {dir} are filled in. <button type="button" class="btn text" ${ins('pdefault')}>${icon('undo', 's')}<span>Default words</span></button></p>
      <div ${ins('licwrap')} hidden><label class="twafield"><span>Licence text, saved as licence.txt next to the script</span><textarea rows="5" ${ins('licence')}></textarea></label><div class="trow">${tbtn(ins('licopen'), 'upload', 'Read a licence file')}<input type="file" accept=".txt,.md,text/plain" ${ins('licfile')} hidden aria-label="Read a licence text file"></div></div>
    </div>
    <div class="thead"><h3>Shortcuts and options</h3></div>
    <div class="tinsopts">
      ${[['desktop', 'Desktop shortcut'], ['startMenu', 'Start menu shortcut'], ['path', 'Add the install folder to PATH'], ['run', 'Start the app after setup']].map(([k, l]) => `<div class="orow"><span id="opt-ins-${k}">${l}</span><button type="button" class="switch" role="switch" aria-checked="false" aria-labelledby="opt-ins-${k}" data-ins-opt="${k}"><span class="thumb">${icon('check', 's')}</span></button></div>`).join('')}
    </div>
  </section>
  <section class="card tcard tinsright" aria-labelledby="ins-out">
    <div class="thead"><h2 id="ins-out">Output formats</h2></div>
    <p class="cap">The pinned version of each tool the scripts are written for.</p>
    <div ${ins('ffind')}>${searchBox('Search the formats', 'Search the formats')}</div>
    <div class="tinsfmts" ${ins('fmts')} role="radiogroup" aria-label="Output format" data-no-info>${INS.FORMATS.map((f, n) => `<button type="button" class="tinsfmt${f.ready ? '' : ' off'}" role="radio" aria-checked="${n === 0}" data-value="${f.id}"${f.ready ? '' : ' aria-disabled="true"'} data-x="${esc(f.name + ' ' + f.pin)}">${icon(f.ready ? f.icon : 'off', 's')}<span class="w"><b>${esc(f.name)}</b><span class="cap">${esc(f.ready ? f.pin : f.why)}</span></span>${f.ready ? `<span class="chip mute">${esc(f.ext)}</span>` : '<span class="chip mute">App only</span>'}</button>`).join('')}</div>
    <p class="empty" ${ins('fnone')} hidden>No format matches.</p>
    <div class="tinsprob" ${ins('probs')} role="status"></div>
    ${tbtn(ins('write'), 'rocket', 'Write the script', 'btn fill shine big')}
    <div class="tinsdone" ${ins('done')} hidden>
      <div class="thead"><h3 ${ins('outname')}>setup.iss</h3><span class="grow"></span>${tbtn(ins('copy'), 'copy', 'Copy')}${tbtn(ins('dl'), 'download', 'Save', 'btn tone')}</div>
      <pre class="apicurl tinsout" ${ins('out')} tabindex="0" aria-label="The installer script"></pre>
      <p class="cap" ${ins('how')}></p>
      <div class="trow">${tbtn(ins('dllic'), 'file', 'Save licence.txt')}</div>
    </div>
  </section>
  <div class="tinsburst" ${ins('burst')} aria-hidden="true" hidden><div class="tinsrocket">${icon('rocket', 'l')}</div><div class="tinsbars"><i></i><i></i><i></i><i></i></div></div>
  <script type="application/json" id="ins-app">${JSON.stringify(insApp).replace(/</g, '\\u003c')}</script>
</div>
<div class="tgrid tmf" data-tool="models" hidden>
  <section class="card tcard tmfhead" aria-labelledby="mf-title">
    <div class="trqtitle"><h2 id="mf-title">Model file studio</h2><p class="cap">Plan a model for Ollama on your own PC: the model it starts from, its settings, what it is told and an example conversation. The studio writes the Modelfile and the commands to make it. This website never talks to Ollama, so you run the commands yourself.</p></div>
    <div class="trow">
      ${tbtn(mf('example'), 'wand', 'Start from an example', 'btn fill shine')}
      ${tbtn(mf('open'), 'upload', 'Open a Modelfile', 'btn tone')}<input type="file" ${mf('openfile')} hidden aria-label="Open a Modelfile or a project saved by this tab">
      ${tbtn(mf('save'), 'download', 'Save the project')}
      ${tbtn(mf('new'), 'plus', 'New model')}
      ${tbtn(mf('undo') + ' disabled', 'undo', 'Undo')}
    </div>
    <div class="tinsgrid">
      <label class="twafield"><span>Model name</span><input type="text" maxlength="200" ${mf('name')} spellcheck="false" autocapitalize="off" data-info="The name you give the new model in ollama create, such as slicing-helper. Small letters, numbers, dots, dashes and underscores, with an optional owner/ in front and :tag after."></label>
      <label class="twafield"><span>Start from</span><input type="text" maxlength="2000" ${mf('from')} spellcheck="false" autocapitalize="off" list="mf-bases" placeholder="llama3.2" data-info="The model this one is built on: a name from the Ollama library, such as llama3.2 or mistral, or the path of a GGUF file or a model folder on your PC."></label>
      <label class="twafield"><span>Adapter (optional)</span><input type="text" maxlength="2000" ${mf('adapter')} spellcheck="false" autocapitalize="off" placeholder="./adapter.safetensors" data-info="A LoRA adapter to lay over the base model, as a path on your PC. It must be made for the same base model."></label>
      <datalist id="mf-bases">${['llama3.2', 'llama3.1', 'gemma3', 'qwen3', 'mistral', 'phi4', 'deepseek-r1'].map((b) => `<option value="${b}"></option>`).join('')}</datalist>
    </div>
    <p class="cap trqdrop" ${mf('note')} role="status">Drop a Modelfile anywhere on this panel to read it.</p>
  </section>
  <section class="card tcard tmfleft" aria-labelledby="mf-set">
    <div class="thead"><h2 id="mf-set">Settings</h2><span class="chip mute" ${mf('oncount')}>0 on</span></div>
    <p class="cap">Turn on only what you want to change. Everything left off keeps the base model's own setting.</p>
    <div ${mf('find')}>${searchBox('Search the settings', 'Search the settings')}</div>
    <div class="tmfparams" ${mf('params')} data-no-info>${(() => { let last = ''; return MF.PARAMS.map((p) => { const head = p.group !== last ? `<h3>${esc(p.group)}</h3>` : ''; last = p.group; return `${head}<div class="tmfp" data-mf-param="${p.key}" data-x="${esc(`${p.label} ${p.key} ${p.group} ${p.help}`)}">
      <div class="orow"><span id="mf-p-${p.key}"><b>${esc(p.label)}</b> <code>${p.key}</code></span><button type="button" class="switch" role="switch" aria-checked="false" aria-labelledby="mf-p-${p.key}" data-mf-on><span class="thumb">${icon('check', 's')}</span></button></div>
      <p class="cap">${esc(p.help)}${p.many ? '' : ` From ${p.min.toLocaleString('en-GB')} to ${p.max.toLocaleString('en-GB')}.`}</p>
      ${p.many ? `<label class="twafield" hidden><span>One per line</span><textarea rows="2" spellcheck="false" data-mf-val></textarea></label>` : `<div class="tmfval" hidden>${p.type === 'float' && p.max <= 5 ? `<input type="range" min="${p.min}" max="${p.max}" step="${p.max <= 1 ? 0.01 : 0.05}" aria-label="${esc(p.label)}" data-mf-range>` : ''}<input type="text" inputmode="decimal" spellcheck="false" aria-label="${esc(p.label)} value" data-mf-val></div>`}
    </div>`; }).join(''); })()}</div>
    <p class="empty" ${mf('pnone')} hidden>No setting matches.</p>
  </section>
  <section class="card tcard tmfmid" aria-labelledby="mf-say">
    <div class="thead"><h2 id="mf-say">What it is told</h2></div>
    <label class="twafield"><span>System message</span><textarea rows="4" maxlength="100000" ${mf('system')} data-info="Standing instructions the model reads before every conversation, such as who it is for and how it should answer."></textarea></label>
    <div class="thead"><h3>Example conversation</h3><span class="chip mute" ${mf('msgcount')}>0 messages</span></div>
    <p class="cap">Turns the model sees as if they had already happened, to show it how to answer.</p>
    <div class="tmfmsgs" ${mf('msgs')} role="list" aria-label="Example conversation" data-no-info></div>
    <div class="trow">
      ${tbtn(mf('adduser'), 'user', 'Add a question', 'btn tone')}
      ${tbtn(mf('addbot'), 'spark', 'Add an answer')}
    </div>
    <details class="tmfmore">
      <summary>${icon('code', 's')}<span>Template and licence</span>${icon('chev', 's')}</summary>
      <label class="twafield"><span>Template (leave empty to keep the base model's)</span><textarea rows="5" maxlength="100000" spellcheck="false" ${mf('template')} placeholder="{{ .System }} {{ .Prompt }}" data-info="How the system message, the question and the answer are laid out for this model, in Go template words such as {{ .System }} and {{ .Prompt }}. Most models bring their own, so leave it empty unless you know the layout."></textarea></label>
      <label class="twafield"><span>Licence (optional)</span><textarea rows="3" maxlength="200000" ${mf('licence')} data-info="The licence the model is shared under. Keep the base model's licence when you share a model built on it."></textarea></label>
    </details>
  </section>
  <section class="card tcard tmfright" aria-labelledby="mf-out">
    <div class="thead"><h2 id="mf-out">Modelfile</h2></div>
    <div class="tinsprob" ${mf('probs')} role="status"></div>
    ${tbtn(mf('write'), 'rocket', 'Write the Modelfile', 'btn fill shine big')}
    <div class="tinsdone" ${mf('done')} hidden>
      <div class="thead"><h3>Modelfile</h3><span class="grow"></span>${tbtn(mf('copy'), 'copy', 'Copy')}${tbtn(mf('dl'), 'download', 'Save', 'btn tone')}</div>
      <pre class="apicurl tinsout" ${mf('out')} tabindex="0" aria-label="The Modelfile"></pre>
    </div>
    <div class="thead"><h3>Then run these</h3></div>
    <p class="cap">In a terminal, in the folder where you saved the Modelfile, on a PC with Ollama installed.</p>
    <div class="tmfcmds" ${mf('cmds')} data-no-info></div>
  </section>
</div>
<div class="tgrid tbp" data-tool="build" hidden>
  <section class="card tcard tbphead" aria-labelledby="bp-title">
    <div class="trqtitle"><h2 id="bp-title">Build planner</h2><p class="cap">Answer a few questions and get the exact command to build Bambu Studio Glass on your Windows PC, with every step it will take, read from the build scripts themselves. The website runs nothing: you run the command.</p></div>
    <div class="trow">
      ${tbtn(bp('reset'), 'undo', 'Start again')}
      ${tbtn(bp('savebat'), 'download', 'Save as a .bat file', 'btn tone')}
    </div>
  </section>
  <section class="card tcard tbpleft" aria-labelledby="bp-ask">
    <div class="thead"><h2 id="bp-ask">Your build</h2></div>
    <ol class="tbpqs" data-no-info>
      <li class="tbpq" data-bpq="make"><span class="tbpn">1</span><div><h3 id="bp-q-make">What do you want to make?</h3>
        <div class="seg" role="group" aria-labelledby="bp-q-make" ${bp('make')}>${[['app', 'The app', 'desktop'], ['installer', 'The installer', 'cube'], ['both', 'Both', 'layers']].map(([v, l, i]) => `<button type="button" data-value="${v}" aria-pressed="${v === 'app'}">${icon(i, 's')}<span>${l}</span></button>`).join('')}</div></div></li>
      <li class="tbpq" data-bpq="source"><span class="tbpn">2</span><div><h3 id="bp-q-source">Where is the source?</h3>
        <div class="seg" role="group" aria-labelledby="bp-q-source" ${bp('source')}>${[['have', 'Already on my PC', 'folder'], ['clone', 'Copy it with git', 'code'], ['zip', 'A source zip', 'file']].map(([v, l, i]) => `<button type="button" data-value="${v}" aria-pressed="${v === 'have'}">${icon(i, 's')}<span>${l}</span></button>`).join('')}</div></div></li>
      <li class="tbpq" data-bpq="shell"><span class="tbpn">3</span><div><h3 id="bp-q-shell">Where will you type it?</h3>
        <div class="seg" role="group" aria-labelledby="bp-q-shell" ${bp('shell')}>${[['cmd', 'Command Prompt', 'terminal'], ['powershell', 'PowerShell', 'code']].map(([v, l, i]) => `<button type="button" data-value="${v}" aria-pressed="${v === 'cmd'}">${icon(i === 'terminal' ? 'windows' : i, 's')}<span>${l}</span></button>`).join('')}</div></div></li>
      <li class="tbpq" data-bpq="more"><span class="tbpn">4</span><div><h3>A few choices</h3>
        ${[['run', 'Start the app after a good build', 'app'], ['silent', 'No questions while it builds', 'all'], ['dirty', 'Build my uncommitted changes too', 'app'], ['publish', 'Publish a GitHub release', 'installer']].map(([k, l, f]) => `<div class="orow" data-bp-for="${f}"><span id="bp-o-${k}">${l}</span><button type="button" class="switch" role="switch" aria-checked="${k === 'run'}" aria-labelledby="bp-o-${k}" data-bp-opt="${k}"><span class="thumb">${icon('check', 's')}</span></button></div>`).join('')}
      </div></li>
    </ol>
  </section>
  <section class="card tcard tbpmid" aria-labelledby="bp-steps">
    <div class="thead"><h2 id="bp-steps">What it will do</h2><span class="chip mute" ${bp('stepcount')}>0 steps</span></div>
    <p class="cap">The steps the scripts print as they go, in order.</p>
    <ol class="tbpsteps" ${bp('steps')}></ol>
  </section>
  <section class="card tcard tbpright" aria-labelledby="bp-cmd">
    <div class="thead"><h2 id="bp-cmd">Your command</h2></div>
    <div class="tinsprob" ${bp('probs')} role="status"></div>
    <div class="tmfcmds tbpcmds" ${bp('cmds')} data-no-info></div>
    <div class="thead"><h3>Before you start</h3></div>
    <ul class="tbplist" ${bp('needs')}></ul>
    <div class="thead"><h3>Good to know</h3></div>
    <ul class="tbplist" ${bp('notes')}></ul>
    <p class="cap"><a href="docs/building.html">${icon('book', 's')}<span>Read the Building guide</span></a></p>
  </section>
  <script type="application/json" id="bp-data">${JSON.stringify(bpData).replace(/</g, '\\u003c')}</script>
</div>
<div class="tgrid tdp" data-tool="deps" hidden>
  <section class="card tcard tdphead" aria-labelledby="dp-title">
    <div class="trqtitle"><h2 id="dp-title">Download checker</h2><p class="cap">Every tool a Windows build downloads, pinned to one exact file and its SHA-256, read from build.manifest.json when this site was built. Drop a download or a tool folder's receipt here to check it. The file is read in this browser and never sent.</p></div>
    <div class="tdpstats">
      <div class="tdpstat"><strong>${dpData.list.length}</strong><span>pinned downloads</span></div>
      <div class="tdpstat"><strong>SHA-256</strong><span>checked on every run</span></div>
      <div class="tdpstat"><code>${esc(dpData.root)}</code><span>where they go</span></div>
    </div>
  </section>
  <section class="card tcard tdpleft" aria-labelledby="dp-list">
    <div class="thead"><h2 id="dp-list">Pinned downloads</h2></div>
    <ul class="tdplist" ${dp('list')} data-no-info>${dpData.list.map((t, n) => `
      <li class="tdptool" data-dp-tool="${esc(t.id)}" style="--i:${n}">
        <div class="tdptop"><span class="tdpic">${icon(t.id === 'slicer' ? 'cube' : t.id === 'gh' ? 'code' : t.id === 'cmake' ? 'build' : 'server', 's')}</span><div><h3>${esc(t.label)} <span class="chip mute">${esc(t.version)}</span></h3><p class="cap">${esc(t.why)}</p></div></div>
        <div class="tdprow"><span class="cap">File</span><code>${esc(t.file)}</code></div>
        <div class="tdprow"><span class="cap">SHA-256</span><code class="tdphex">${esc(t.sha256)}</code>${tbtn(`data-dp-copy="${esc(t.sha256)}" aria-label="Copy the SHA-256 of ${esc(t.label)}" title="Copy"`, 'copy', '', 'btn icon text')}</div>
        <div class="tdprow"><span class="cap">Folder</span><code>${esc(t.folder)}</code></div>
        <a class="btn text tdpget" href="${esc(t.url)}" rel="noopener">${icon('download', 's')}<span>Official download</span></a>
      </li>`).join('')}
    </ul>
  </section>
  <section class="card tcard tdpright" aria-labelledby="dp-check">
    <div class="thead"><h2 id="dp-check">Check a file</h2></div>
    <label class="tdpdrop" ${dp('drop')}>
      <input type="file" ${dp('file')} class="vh" multiple data-no-info>
      <span class="tdpdropic">${icon('upload')}</span>
      <strong>Drop a download or a .receipt.json</strong>
      <span class="cap">or press to choose one</span>
    </label>
    <div class="tdpwork" ${dp('work')} hidden>
      <p class="cap tdpworkname" ${dp('workname')}></p>
      <div class="tdpbar" role="progressbar" aria-label="Reading the file" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" ${dp('bar')}><span></span></div>
      <div class="trow"><span class="cap" ${dp('pct')}>0%</span>${tbtn(dp('stop'), 'x', 'Stop')}</div>
    </div>
    <div class="tdpqueue" ${dp('queue')} hidden>
      <div class="thead"><h3 id="dp-queue">Files waiting their turn</h3><span class="chip mute" ${dp('qcount')}>0 waiting</span></div>
      <ol aria-labelledby="dp-queue" aria-live="polite" data-no-info></ol>
      <div class="trow">${tbtn(dp('qclear'), 'x', 'Cancel every file', 'btn text danger')}</div>
      <p class="cap">One file is read at a time. A file you add while another is read waits for it, and says what it waits for.</p>
    </div>
    <div class="tdpresult" ${dp('result')} role="status" aria-live="polite" hidden></div>
    <div class="thead"><h3 id="dp-paste">Or paste a SHA-256</h3></div>
    <div class="tdppaste">
      <input type="text" ${dp('hex')} aria-labelledby="dp-paste" placeholder="64 letters and digits" spellcheck="false" autocomplete="off" data-info="Paste the SHA-256 your PC printed, for example from certutil -hashfile FILE SHA256 or Get-FileHash.">
      ${tbtn(dp('compare'), 'check', 'Compare', 'btn tone')}
    </div>
    <div class="thead"><h3>Checked this visit</h3>${tbtn(dp('clear'), 'trash', 'Clear')}</div>
    <ul class="tdphist" ${dp('hist')}></ul>
    <p class="cap tdpempty" ${dp('none')}>Nothing checked yet. Checks are kept only until you leave the page.</p>
    <p class="cap"><a href="docs/building.html">${icon('book', 's')}<span>Read the Building guide</span></a></p>
  </section>
</div>
<div class="tgrid tal" data-tool="alarms" hidden>
  <section class="card tcard talhead" aria-labelledby="al-title">
    <div class="trqtitle"><h2 id="al-title">Verified alarm dispatch</h2><p class="cap">How the Status Hub sends an alarm: one fixed message, checked against guards that fail closed, sent to each destination in order. Build the message and try your destinations here. This page sends nothing; sending is the Status Hub's job, a separate app.</p></div>
    <div class="chip warn talscope">${icon('info', 's')}<span>Separate app. Nothing here is sent.</span></div>
  </section>
  <section class="card tcard talleft" aria-labelledby="al-cond">
    <div class="thead"><h2 id="al-cond">Condition</h2></div>
    <div ${al('cond')}>${combo('Alarm condition', SO.CONDITIONS.map((c) => ({ value: c.id, label: c.label, icon: 'bell' })))}</div>
    <div class="thead"><h3 id="al-mode">How sure is it</h3></div>
    <div class="seg ctl" role="group" aria-labelledby="al-mode" ${al('mode')}>${[['verified', 'Verified', 'check'], ['suspected', 'Suspected only', 'eye']].map(([v, l, i], n) => `<button type="button" data-value="${v}" aria-pressed="${n === 0}">${icon(i, 's')}<span>${l}</span></button>`).join('')}</div>
    <p class="cap">Suspicion alone never sends. A suspected alarm is held until it is verified.</p>
    <div class="trow">${tbtn(al('run'), 'send', 'Simulate dispatch', 'btn fill shine')}</div>
    <div class="talsum" ${al('sum')} role="status" aria-live="polite" hidden></div>
    <div class="thead"><h3 id="al-msg">Fixed alarm message</h3><span class="chip mute" ${al('size')}>0 of ${SO.MAX_BYTES} bytes</span></div>
    <pre class="talpre" aria-labelledby="al-msg"><code ${al('json')}></code></pre>
    <div class="trow">${tbtn(al('copy'), 'copy', 'Copy the message')}${tbtn(al('key'), 'refresh', 'New key')}</div>
    <p class="cap">The same key goes to every destination and every retry, so a destination can drop repeats.</p>
  </section>
  <section class="card tcard talright" aria-labelledby="al-dests">
    <div class="thead"><h2 id="al-dests">Destinations, in dispatch order</h2><span class="chip mute" ${al('count')}>0</span></div>
    <div ${al('find')}>${searchBox('Filter the destinations', 'Filter by name or address')}</div>
    <ol class="talist" ${al('list')} data-no-info></ol>
    <p class="cap" ${al('none')} hidden>No destination matches this filter.</p>
    <div class="trow">${tbtn(al('add'), 'plus', 'Add a destination', 'btn tone')}${tbtn(al('sample'), 'undo', 'Use the sample list')}</div>
    <p class="cap">Home Assistant goes first, the Discord bridge next, then webhooks. One destination's problem never stops the next. Secrets stay in the Status Hub; this page never asks for them.</p>
  </section>
  <section class="card tcard talguard" aria-labelledby="al-guard">
    <div class="thead"><h2 id="al-guard">Fails closed on</h2><span class="chip mute">Always on</span></div>
    <ul class="ticgatelist" data-no-info>${[['Unsafe targets', 'Private, loopback and link-local addresses, and names inside your own network, are refused.'], ['Plain http and passwords in addresses', 'Only https, and never a user name or password in the address.'], ['Redirects', 'Never followed. The send stops.'], ['Oversized messages', `Anything past ${SO.MAX_BYTES} bytes is refused.`], ['DNS rebinding', 'The address is pinned between the check and the send.']].map(([a, b]) => `<li class="ok">${icon('shieldlock', 's')}<div><strong>${a}</strong><span class="cap">${b}</span></div></li>`).join('')}</ul>
  </section>
</div>
<div class="tgrid tdc" data-tool="discord" hidden>
  <section class="card tcard tdchead" aria-labelledby="dc-title">
    <div class="trqtitle"><h2 id="dc-title">Discord status bridge</h2><p class="cap">The message the Status Hub's bridge would post for this project, made from the status.json this site publishes. The bridge runs inside the Status Hub, a separate app; the slicer only publishes its status and never holds a Discord token. Nothing here is posted.</p></div>
    <div class="chip warn talscope">${icon('info', 's')}<span>Separate app. Nothing here is posted.</span></div>
  </section>
  <section class="card tcard tdcleft" aria-labelledby="dc-make">
    <div class="thead"><h2 id="dc-make">Message from status.json</h2></div>
    ${['release:Release and its checks', 'building:What is building now', 'website:Features and roadmap'].map((x) => { const [k, l] = x.split(':'); return `<div class="orow"><span id="opt-dc${k}">${l}</span><button type="button" class="switch" role="switch" aria-checked="true" aria-labelledby="opt-dc${k}" ${dc('opt')} data-k="${k}"><span class="thumb">${icon('check', 's')}</span></button></div>`; }).join('')}
    <div class="thead"><h3 id="dc-json">Webhook message</h3><span class="chip mute" ${dc('size')}>0 characters</span></div>
    <pre class="talpre" aria-labelledby="dc-json"><code ${dc('json')}></code></pre>
    <ul class="ticgatelist" ${dc('problems')} data-no-info></ul>
    <div class="trow">${tbtn(dc('copy'), 'copy', 'Copy the message')}${tbtn(dc('save'), 'download', 'Save as JSON')}${tbtn(dc('curl'), 'code', 'Copy as curl')}</div>
    <p class="cap">The curl command reads the webhook address from DISCORD_WEBHOOK_URL on your own computer, so the address never sits in this page.</p>
  </section>
  <section class="card tcard tdcright" aria-labelledby="dc-chan">
    <div class="thead"><h2 id="dc-chan">#print-status</h2><span class="chip mute">As the bridge would post</span></div>
    <div class="tdcchan" ${dc('chan')} aria-live="polite"></div>
    <div class="tdcreply">
      <input type="text" ${dc('reply')} aria-label="Reply in Discord" placeholder="Reply in this thread" autocomplete="off" data-info="A reply in the thread reaches the session inbox through the ordinary replies route. Here it is only shown, never sent.">
      ${tbtn(dc('send'), 'send', 'Reply', 'btn tone')}
    </div>
  </section>
  <section class="card tcard tdcrules" aria-labelledby="dc-rules">
    <div class="thead"><h2 id="dc-rules">What Discord cannot carry</h2><span class="chip mute" ${dc('rulecount')}>${SO.RULES.length} rules</span></div>
    <div ${dc('find')}>${searchBox('Filter the rules', 'Filter the rules')}</div>
    <ul class="ticgatelist" ${dc('rules')} data-no-info>${SO.RULES.map((r) => `<li class="ok" data-x="${esc(r.rule + ' ' + r.eq)}">${icon('swap', 's')}<div><strong>${esc(r.rule)}</strong><span class="cap">${esc(r.eq)}</span></div></li>`).join('')}</ul>
    <p class="cap" ${dc('rulenone')} hidden>No rule matches this filter.</p>
  </section>
  <script type="application/json" id="dc-data">${statusText.replace(/</g, '\\u003c').trim()}</script>
</div>
<div class="tgrid tdy" data-tool="display" hidden>
  <section class="card tcard tdyhead" aria-labelledby="dy-title">
    <div class="trqtitle"><h2 id="dy-title">Status on a pixel display</h2><p class="cap">The status frames the Status Hub would show on a small 64 by 32 pixel display, drawn here pixel for pixel. Frames would come from the Status Hub, a separate app, never from the slicer. Make a frame, play it and save it as an animated picture; nothing is sent.</p></div>
    <div class="chip warn talscope">${icon('info', 's')}<span>Suspended since ${DY.SUSPENDED}. Nothing is sent.</span></div>
  </section>
  <section class="card tcard tdyframe" aria-labelledby="dy-prev">
    <div class="thead"><h2 id="dy-prev">Display frame preview</h2><span class="chip mute" ${dy('chip')}>One event</span></div>
    <div class="tdyscreen"><canvas ${dy('canvas')} width="${DY.W * 10}" height="${DY.H * 10}" role="img" aria-label="Display frame"></canvas></div>
    <p class="cap">${DY.W} by ${DY.H} pixel display, drawn at 10 times size.</p>
    <div class="trow">${tbtn(dy('play'), 'pause', 'Pause')}${tbtn(dy('step'), 'arrow', 'Next frame')}${tbtn(dy('png'), 'image', 'Save this frame')}${tbtn(dy('gif'), 'download', 'Save animated WebP', 'btn fill shine')}</div>
  </section>
  <section class="card tcard tdymake" aria-labelledby="dy-make">
    <div class="thead"><h2 id="dy-make">Make a frame</h2></div>
    <div ${dy('ev')}>${combo('Event', [...DY.EVENTS.map((e) => ({ value: e.id, label: e.label, icon: 'bell' })), { value: 'status', label: 'Newest release, from status.json', icon: 'rocket' }])}</div>
    <div class="seg ctl" role="group" aria-label="Kind of frame" ${dy('mode')}>${[['event', 'Event frame', 'bell'], ['idle', 'Idle frame', 'moon']].map(([v, l, i], n) => `<button type="button" data-value="${v}" aria-pressed="${n === 0}">${icon(i, 's')}<span>${l}</span></button>`).join('')}</div>
    <div class="orow"><span id="opt-dybatch">Batch events</span><button type="button" class="switch" role="switch" aria-checked="false" aria-labelledby="opt-dybatch" ${dy('batch')} data-info="Up to three events share one frame, with a count of the rest."><span class="thumb">${icon('check', 's')}</span></button></div>
    <label class="tdypct"><span>Progress</span><input type="range" min="0" max="100" step="1" value="62" ${dy('pct')} aria-label="Progress" data-no-info><strong ${dy('pcttxt')}>62%</strong></label>
    <p class="cap">The idle frame stays animated at 100 percent; it is never a still picture. Progress is factual, never estimated.</p>
    <div class="seg ctl" role="group" aria-label="File type" ${dy('fmt')}>${[['webp', 'WebP', 'image'], ['gif', 'GIF', 'image']].map(([v, l, i], n) => `<button type="button" data-value="${v}" aria-pressed="${n === 0}">${icon(i, 's')}<span>${l}</span></button>`).join('')}</div>
    <p class="cap">The display takes WebP, written lossless here. GIF is for sharing the animation elsewhere.</p>
    <div class="thead"><h3 id="dy-size">Frame file</h3><span class="chip mute" ${dy('size')}>0 KiB of ${DY.LIMIT_BYTES / 1024} KiB</span></div>
    <div class="tdybar" aria-hidden="true"><span ${dy('bar')}></span></div>
    <ul class="ticgatelist" ${dy('gate')} data-no-info></ul>
  </section>
  <section class="card tcard tdydisp" aria-labelledby="dy-disp">
    <div class="thead"><h2 id="dy-disp">Registered displays</h2><span class="chip mute" ${dy('dispcount')}>${DY.DISPLAYS.length} displays</span></div>
    <div ${dy('find')}>${searchBox('Filter the displays', 'Filter by name or installation')}</div>
    <ul class="tdydlist" ${dy('disps')} data-no-info>${DY.DISPLAYS.map((d) => `<li data-x="${esc(d.name + ' ' + d.installation)}"><span class="tdpic">${icon('grid', 's')}</span><div><strong>${esc(d.name)}</strong><span class="cap">installation: ${esc(d.installation)}</span></div><span class="chip warn">Paused</span></li>`).join('')}</ul>
    <p class="cap" ${dy('dispnone')} hidden>No display matches this filter.</p>
    <p class="cap">Each frame would carry its installation ID, so a display only shows frames meant for it.</p>
  </section>
  <section class="card tcard tdyrecv" aria-labelledby="dy-recv">
    <div class="thead"><h2 id="dy-recv">Delivery receipts</h2></div>
    <div class="orow"><span id="opt-dyreach">Status Hub reachable</span><button type="button" class="switch" role="switch" aria-checked="true" aria-labelledby="opt-dyreach" ${dy('reach')} data-info="Switch off to see what happens when the Status Hub is offline."><span class="thumb">${icon('check', 's')}</span></button></div>
    <div class="trow">${tbtn(dy('send'), 'send', 'Try a send', 'btn tone')}</div>
    <p class="cap tdyres" ${dy('result')} role="status" aria-live="polite">Nothing tried yet. A receipt would be listed for each event once frames are reinstated.</p>
    <p class="cap">A missing frame never blocks anything else.</p>
  </section>
  <script type="application/json" id="dy-data">${statusText.replace(/</g, '\\u003c').trim()}</script>
</div>
<div class="tgrid twf" data-tool="workflows" hidden>
  <section class="card tcard twfhead" aria-labelledby="wf-title">
    <div class="trqtitle"><h2 id="wf-title">Release workflows</h2><p class="cap">What a push or a run by hand starts on the project's build machines, read from the workflow files in .github/workflows when this site was built. Pick what happens to see which workflows and jobs start, in which order, on which machine, with which time limit, and what each job installs first. Nothing here starts a run.</p></div>
    <div class="chip mute twfscope">${icon('rocket', 's')}<span>${wfList.length} workflows, ${wfJobs} jobs</span></div>
  </section>
  <section class="card tcard twfevent" aria-labelledby="wf-ev">
    <div class="thead"><h2 id="wf-ev">What happens</h2></div>
    <div class="seg ctl" role="group" aria-label="What happens" ${wf('kind')}>${[['push', 'A push', 'commit'], ['dispatch', 'By hand', 'play'], ['after', `After ${wfAfter[0] || 'a run'}`, 'doneall']].map(([v, l, i], n) => `<button type="button" data-value="${v}" aria-pressed="${n === 0}">${icon(i, 's')}<span>${esc(l)}</span></button>`).join('')}</div>
    <label class="tfield"><span>Branch</span><input class="tin mono" type="text" ${wf('branch')} value="main" autocomplete="off" spellcheck="false" data-info="The branch the push lands on, or the branch a run by hand uses."></label>
    <div class="twfpush" ${wf('pushbox')}>
      <label class="tfield"><span>Changed files, one a line</span><textarea class="tin mono" rows="4" ${wf('files')} spellcheck="false" autocomplete="off" placeholder="site/src/site.css" data-info="Some workflows start only when a file they watch changes.">site/src/site.css</textarea></label>
      <div class="trow twfsamples">${[['site/src/site.css', 'A website change', 'globe'], ['engine/slicer/fork.json', 'A slicer change', 'cube'], ['docs/README.md', 'A docs change', 'article']].map(([f, l, i]) => tbtn(`${wf('sample')} data-file="${esc(f)}"`, i, l, 'btn text')).join('')}</div>
    </div>
    <div class="twfhand" ${wf('handbox')} hidden>
      <div ${wf('which')}>${wfHand.length ? combo('Workflow', wfHand.map((w) => ({ value: w.name, label: w.name, icon: 'play' }))) : '<p class="cap">No workflow can be run by hand.</p>'}</div>
      <div class="twfinputs" ${wf('inputs')}></div>
    </div>
    <p class="cap twfafter" ${wf('afterbox')} hidden>${esc(wfAfter.join(', ') || 'No workflow')} has just finished on this branch. Some workflows start again after it.</p>
    <div class="thead twfsum"><h3>What starts</h3><span class="chip mute" ${wf('count')}>0 workflows</span></div>
    <div class="trow">${tbtn(wf('copy'), 'copy', 'Copy summary')}${tbtn(wf('json'), 'download', 'Save as JSON', 'btn fill shine')}</div>
  </section>
  <section class="card tcard twfplan" aria-labelledby="wf-plan">
    <div class="thead"><h2 id="wf-plan">Workflows and jobs</h2><div class="orow twfall"><span id="opt-wfall">Show the ones that do not start</span><button type="button" class="switch" role="switch" aria-checked="false" aria-labelledby="opt-wfall" ${wf('all')}><span class="thumb">${icon('check', 's')}</span></button></div></div>
    <div ${wf('find')}>${searchBox('Filter the workflows, jobs and steps', 'Filter jobs, steps or machines')}</div>
    <ol class="twflist" ${wf('list')} data-no-info aria-live="polite"></ol>
    <p class="cap" ${wf('none')} hidden>Nothing matches this filter.</p>
  </section>
  <section class="card tcard twfmach" aria-labelledby="wf-mach">
    <div class="thead"><h2 id="wf-mach">Machines</h2><span class="chip mute">${wfLabels.length} kinds</span></div>
    <p class="cap">Each job names the kind of machine it needs. GitHub hands it the next free machine of that kind, set up from scratch, and each job installs what it needs before it builds. A job that names a list runs once on each.</p>
    <ul class="ticgatelist twfmlist" ${wf('machines')} data-no-info>${wfLabels.map((l) => { const m = WF.machine(l); const users = wfList.flatMap((w) => w.jobs.filter((j) => j.runsOn.includes(l)).map((j) => `${w.name}: ${j.name}`)); return `<li class="ok"><span class="tdpic">${icon(m.family === 'windows' ? 'windows' : 'server', 's')}</span><div><strong>${esc(m.os)}${m.arch ? ', ' + m.arch : ''}</strong><span class="cap mono">${esc(l)}</span><span class="cap">${esc(users.join('; '))}</span></div><span class="chip mute">${users.length} ${users.length === 1 ? 'job' : 'jobs'}</span></li>`; }).join('')}</ul>
  </section>
  <script type="application/json" id="wf-data">${JSON.stringify({ workflows: wfList, deps: wfDeps }).replace(/</g, '\\u003c')}</script>
</div>
<div class="tgrid tic" data-tool="icon" hidden>
  <section class="card tcard tichead" aria-labelledby="ic-title">
    <div class="trqtitle"><h2 id="ic-title">Original logo and packaged icon</h2><p class="cap">The app's own mark, a glass printer, and the icon file Windows shows for it. Every frame below is read from the glass.ico that ships with the app. Pack your own picture into an icon the same way the packaging script does; it is drawn in this browser and never sent.</p></div>
    <div class="tdpstats">
      <div class="tdpstat"><strong>${icFrames.length}</strong><span>frames in glass.ico</span></div>
      <div class="tdpstat"><strong>${icFrames.length ? Math.max(...icFrames.map((f) => f.size)) : 0} px</strong><span>largest frame</span></div>
      <div class="tdpstat"><strong>${icKb(icBytes)}</strong><span>icon file size</span></div>
    </div>
  </section>
  <section class="card tcard ticmaster" aria-labelledby="ic-master">
    <div class="thead"><h2 id="ic-master">Master mark</h2></div>
    <div class="ticmark">${icHasArt ? '<img src="img/brand/glass-512.png" width="512" height="512" alt="The app\'s logo: a glass printer">' : icon('image')}</div>
    <p class="cap">An original mark for a slicer. The packaging script draws every size from one master picture, design/brand/glass.png, keeping its shape and centring it on a clear square.</p>
    <div class="tdprow"><span class="cap">Master</span><code>design/brand/glass.png</code></div>
    <div class="tdprow"><span class="cap">Script</span><code>scripts/package-icons.ps1</code></div>
  </section>
  <section class="card tcard ticsheetcard" aria-labelledby="ic-sheet">
    <div class="thead"><h2 id="ic-sheet">Icon sheet</h2></div>
    <p class="cap">Shown at real size on a sample desktop, so you see what Windows shows.</p>
    <div class="ticbg"><div class="seg ctl" role="group" aria-label="Desktop background" ${ic('bg')}>${[['light', 'Light', 'sun'], ['dark', 'Dark', 'moon'], ['wall', 'Wallpaper', 'palette']].map(([v, l, i], n) => `<button type="button" data-value="${v}" aria-pressed="${n === 0}">${icon(i, 's')}<span>${l}</span></button>`).join('')}</div></div>
    <div class="ticsheet" ${ic('sheet')} data-bg="light">${icSheet.map((n, k) => `<figure style="--i:${k}"><img src="img/brand/ico-${n}.png" width="${n}" height="${n}" alt="${n} pixel frame"><figcaption>${n} px</figcaption></figure>`).join('')}</div>
    <div class="thead"><h3 id="ic-pix">16 px, pixel check</h3><span class="chip mute" ${ic('zoomtxt')}>8 times larger</span></div>
    <div class="ticpix"><canvas ${ic('pix')} width="128" height="128" aria-labelledby="ic-pix" role="img"></canvas>
      <label class="ticzoom"><span class="cap">Zoom</span><input type="range" min="4" max="16" step="1" value="8" ${ic('zoom')} aria-label="Zoom of the 16 pixel frame" data-no-info></label>
    </div>
  </section>
  <section class="card tcard ticframes" aria-labelledby="ic-frames">
    <div class="thead"><h2 id="ic-frames">glass.ico frames</h2><span class="chip mute">${icFrames.length} frames, ${icKb(icBytes)}</span></div>
    <ul class="ticframelist" data-no-info>${icFrames.map((f, k) => `<li style="--i:${k}"><span class="ticfbox"><img src="img/brand/ico-${f.size}.png" width="${Math.min(f.size, 48)}" height="${Math.min(f.size, 48)}" alt=""></span><strong>${f.size}</strong><span class="cap">${icKb(f.bytes.length)}</span></li>`).join('')}</ul>
    <p class="cap">Every frame is a PNG, so its corners stay clear. Sizes 180, 192 and 512 are kept as separate PNG files for phones and the web app.</p>
  </section>
  <section class="card tcard ticwire" aria-labelledby="ic-wire">
    <div class="thead"><h2 id="ic-wire">Where the icon is wired</h2><span class="chip mute" ${ic('wirecount')}>${icPlaces.length} places</span></div>
    <div ${ic('find')}>${searchBox('Filter the places', 'Filter by file or size')}</div>
    <ul class="ticwirelist" ${ic('wire')} data-no-info>${icPlaces.map((p) => `<li data-x="${esc(`${p.path} ${p.what} ${p.text}`)}"><div class="ticwtop"><code>${esc(p.path)}:${p.line}</code><span class="chip">${esc(p.what)}</span></div><code class="ticwline">${esc(p.text)}</code></li>`).join('')}</ul>
    <p class="cap" ${ic('wirenone')} hidden>No place matches this filter.</p>
  </section>
  <section class="card tcard ticgate" aria-labelledby="ic-gate">
    <div class="thead"><h2 id="ic-gate">Release gate for the icon</h2><span class="chip ${icGate.every((g) => g.ok) ? 'ok' : 'warn'}">${icon(icGate.every((g) => g.ok) ? 'check' : 'warn', 's')}<span>${icGate.filter((g) => g.ok).length} of ${icGate.length} pass</span></span></div>
    <ul class="ticgatelist" ${ic('gate')} data-no-info>${icGate.map((g) => `<li class="${g.ok ? 'ok' : 'warn'}">${icon(g.ok ? 'check' : 'warn', 's')}<div><strong>${esc(g.label)}</strong><span class="cap">${esc(g.note)}</span></div></li>`).join('')}</ul>
  </section>
  <section class="card tcard ticpack" aria-labelledby="ic-pack">
    <div class="thead"><h2 id="ic-pack">Pack app.ico</h2></div>
    <label class="tdpdrop" ${ic('drop')}>
      <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" ${ic('file')} class="vh" data-no-info>
      <span class="tdpdropic">${icon('upload')}</span>
      <strong>Drop a picture to pack</strong>
      <span class="cap" ${ic('src')}>Using the app's own mark. PNG, JPEG, WebP or SVG.</span>
    </label>
    <div class="trow">${tbtn(ic('pack'), 'spark', 'Pack app.ico', 'btn fill shine')}${tbtn(ic('reset'), 'undo', 'Use the app’s mark')}</div>
    <div class="ticout" ${ic('out')} role="status" aria-live="polite" hidden></div>
    <div class="trow" ${ic('saves')} hidden>${tbtn(ic('saveico'), 'download', 'Save app.ico', 'btn tone')}${tbtn(ic('savezip'), 'folder', 'Save the PNG sizes')}</div>
    <p class="cap">Draws ${IC.ICO_SIZES.join(', ')} px into the icon and ${IC.PNG_SIZES.join(', ')} px as PNG files, the same lists as the packaging script. The browser's own scaling is used, so the pixels can differ slightly from a Windows build.</p>
  </section>
</div>
</div>`,
  });

  // ---------------------------------------------------------------- Settings
  const seg = (key, label, options) => `<div class="seg ctl" role="group" aria-label="${esc(label)}" data-set="${key}">${options.map(([v, l, i], n) => `<button type="button" data-value="${v}" aria-pressed="${n === 0}">${icon(i, 's')}<span>${esc(l)}</span></button>`).join('')}</div>`;
  const pseg = (key, label, options, attr = `data-pref="${key}"`) => `<div class="seg ctl" role="group" aria-label="${esc(label)}" ${attr}>${options.map(([v, l, i], n) => `<button type="button" data-value="${v}" aria-pressed="${n === 0}">${icon(i, 's')}<span>${esc(l)}</span></button>`).join('')}</div>`;
  const psw = (attr, label, on) => `<button type="button" class="switch" role="switch" aria-checked="${on}" aria-label="${esc(label)}" ${attr}><span class="thumb">${icon('check', 's')}</span></button>`;
  const srow = (title, text, control) => `<div class="srow"><div><strong>${esc(title)}</strong><p>${text}</p></div>${control}</div>`;
  page({
    file: 'settings.html', title: 'Settings', active: 'settings', scripts: ['offline.js', 'livechart.js', 'seckey-core.js', 'wordlock-core.js', 'public-words.js'],
    desc: 'Settings for this website: theme, accent colour, motion, glass, text size, language, playful levels, your own words, School mode, the narrator, schedules, focus modes, dim sum, reminders and reading offline. They are kept in this browser only.',
    body: `${head('Settings', 'For this website only. They are kept in this browser and never sent anywhere.')}
<noscript><p class="note">These settings need JavaScript. Without it the website follows its defaults: dark theme, green accent.</p></noscript>
<div class="set needs-js">
  <section class="card rows" aria-label="Settings">
    ${srow('Theme', 'Follow this device, or always light or dark.', seg('theme', 'Theme', [['device', 'Device', 'device'], ['light', 'Light', 'sun'], ['dark', 'Dark', 'moon']]))}
    ${srow('Accent colour', 'The colour of buttons, links and highlights.', `<div class="swatches ctl" role="group" aria-label="Accent colour" data-set="accent">${[['charge', 'Charge'], ['green', 'Green'], ['violet', 'Violet'], ['teal', 'Teal'], ['red', 'Red']].map(([v, l], n) => `<button type="button" class="sw-${v}" data-value="${v}" aria-pressed="${n === 0}" aria-label="${l}" title="${l}">${icon('check', 's')}</button>`).join('')}<button type="button" class="sw-rainbow" data-value="rainbow" data-rb-accent aria-expanded="false" aria-controls="rbbox" aria-pressed="false" aria-label="Rainbow" title="Rainbow">${icon('check', 's')}</button><button type="button" class="ownsw" data-value="own" data-own-accent aria-expanded="false" aria-controls="ownbox" aria-pressed="false" aria-label="Your own colour" title="Your own colour"><i></i>${icon('picker', 's')}</button></div>`)}
    <div class="rbbox" id="rbbox" data-rb-box hidden><div class="rbhead"><strong>Rainbow</strong><span class="cap" data-rb-line role="status">The accent walks round the colour wheel.</span><button type="button" class="btn text" data-rb-reset>${icon('reset', 's')}<span>Reset rainbow</span></button></div><i class="rbstrip" data-rb-strip aria-hidden="true"></i><div class="rbgrid"><label class="rbrow"><span>Speed</span><input type="range" min="1" max="13" step="1" value="7" data-rb-level aria-label="Rainbow speed, from one lap a minute to one every two seconds"><b data-rb-level-out></b></label><div class="rbrow"><span>Way</span><div class="seg" role="group" aria-label="Rainbow way" data-rb-dir><button type="button" data-value="forward" aria-pressed="true">${icon('arrow', 's')}<span>Forward</span></button><button type="button" data-value="backward" aria-pressed="false">${icon('back', 's')}<span>Backward</span></button><button type="button" data-value="bounce" aria-pressed="false">${icon('swap', 's')}<span>Bounce</span></button></div></div><div class="rbrow"><span>Colours</span><div class="seg" role="group" aria-label="Rainbow colours" data-rb-col><button type="button" data-value="full" aria-pressed="true">${icon('palette', 's')}<span>Full</span></button><button type="button" data-value="warm" aria-pressed="false">${icon('sun', 's')}<span>Warm</span></button><button type="button" data-value="cool" aria-pressed="false">${icon('moon', 's')}<span>Cool</span></button><button type="button" data-value="range" aria-pressed="false">${icon('tune', 's')}<span>Range</span></button></div></div><div class="rbrange" data-rb-range hidden><label class="rbrow"><span>From</span><input type="range" min="0" max="359" step="1" value="0" data-rb-from aria-label="Range starts at this hue"><b data-rb-from-out></b></label><label class="rbrow"><span>To</span><input type="range" min="0" max="360" step="1" value="360" data-rb-to aria-label="Range ends at this hue"><b data-rb-to-out></b></label></div><label class="rbrow"><span>Saturation</span><input type="range" min="40" max="150" step="1" value="100" data-rb-sat aria-label="Rainbow saturation in percent"><b data-rb-sat-out></b></label><label class="rbrow"><span>Brightness</span><input type="range" min="80" max="120" step="1" value="100" data-rb-bright aria-label="Rainbow brightness in percent"><b data-rb-bright-out></b></label><div class="rbrow"><span>Moves</span><div class="seg" role="group" aria-label="Rainbow moves" data-rb-step><button type="button" data-value="smooth" aria-pressed="true">${icon('motion', 's')}<span>Smooth</span></button><button type="button" data-value="stepped" aria-pressed="false">${icon('steps', 's')}<span>Stepped</span></button></div></div></div><p class="cap">With Motion set to Reduced or Off, the rainbow holds its first colour. It pauses while this tab is hidden.</p></div>
    <div class="ownbox" id="ownbox" data-own-box hidden><div data-own-picker></div><p class="cap" data-own-line role="status"></p><div class="row"><button type="button" class="btn fill" data-own-use>${icon('check', 's')}<span>Use this colour</span></button><button type="button" class="btn text" data-own-cancel>${icon('x', 's')}<span>Cancel</span></button></div><p class="cap">The website makes a lighter shade for the dark theme and a deeper one for the light theme, so text stays readable on both.</p></div>
    ${srow('Motion', 'Device follows the reduced-motion setting of this device. Reduced keeps short fades only. Off stops every animation.', seg('motion', 'Motion', [['device', 'Device', 'device'], ['full', 'Full', 'motion'], ['reduced', 'Reduced', 'calm'], ['off', 'Off', 'off']]))}
    ${srow('Glass', 'How see-through the panels are. Strong is the easiest to read.', seg('glass', 'Glass', [['regular', 'Regular', 'glass'], ['soft', 'Soft', 'blur'], ['strong', 'Strong', 'contrast']]))}
    ${srow('Text size', 'Makes every text on this website larger.', seg('text', 'Text size', [['regular', 'Regular', 'text'], ['large', 'Large', 'plus'], ['larger', 'Larger', 'zoom']]))}
    ${srow('Links', 'Underlined links are easy to tell from other text. Also in the accessibility menu, the figure in the top bar (Alt+Shift+U).', seg('links', 'Links', [['auto', 'Plain', 'link'], ['underline', 'Underlined', 'underline']]))}
    ${srow('Focus ring', 'A thick ring shows where the keyboard is.', seg('focus', 'Focus ring', [['regular', 'Regular', 'target'], ['strong', 'Strong', 'focusmode']]))}
    ${srow('Search', 'Opens from any page. Every search field has a pattern builder for regular expressions. Every key is listed under Parts you changed.', `<div class="ctl" style="display:flex;gap:.5rem;align-items:center;flex-wrap:wrap"><kbd>Ctrl+Shift+F</kbd><span class="cap">or</span><kbd>/</kbd><button type="button" class="btn tone" data-open-palette>${icon('search', 's')}Open search</button></div>`)}
    <div class="srow resetrow"><div><strong>Reset</strong><p>Puts every setting on this page back to its default.</p></div>
      <div class="ctl" style="display:flex;gap:.5rem;flex-wrap:wrap"><button type="button" class="btn tone" data-reset aria-expanded="false" aria-controls="twokey">${icon('reset', 's')}Reset every setting</button></div></div>
    <div class="twokey" id="twokey" data-twokey hidden>
      <p class="tk-ask"><strong>Reset every setting on this page?</strong> Theme, accent, motion, glass and text size go back to their defaults. Nothing is typed: turn both keys, then slide all the way.</p>
      <div class="tk-keys">${[1, 2].map((n) => `<button type="button" class="tk-key" data-tk-key="${n}" aria-pressed="false" aria-label="Turn key ${n}"><span class="tk-dial" aria-hidden="true"><i class="tk-ring"></i><span class="tk-face"><span class="tk-ic">${icon('key', 's')}</span></span><span class="tk-sparks"></span></span><span class="tk-txt"><b>Key ${n}</b><span class="cap">Press to turn</span><span class="tk-pins" aria-hidden="true"><i></i><i></i><i></i><i></i></span></span></button>`).join('<i class="tk-beam" aria-hidden="true"></i>')}<span class="tk-stamp" aria-hidden="true">Armed</span></div>
      <div class="tk-slide is-locked"><span class="tk-lock" aria-hidden="true">${icon('lock', 's shut')}${icon('unlock', 's open')}</span><div class="tk-track"><i class="tk-fill" aria-hidden="true"></i><i class="tk-stripes" aria-hidden="true"></i><span class="tk-sparks tk-trail" aria-hidden="true"></span><input type="range" min="0" max="100" step="1" value="0" class="tk-range" disabled aria-label="Slide all the way to reset every setting"></div><b class="tk-pct">0%</b></div>
      <p class="cap tk-state" aria-live="polite">Nothing happens until both keys are turned and the slide reaches the very end.</p>
      <div class="row"><button type="button" class="btn text" data-tk-cancel>${icon('undo', 's')}Keep them</button></div>
    </div>
  </section>
  <section class="card pv" aria-label="Preview">
    <span class="lbl">Live preview</span>
    <div class="pvbox"><span class="o" style="left:-10%;top:-20%;width:60%;height:70%;background:var(--orb1)"></span><span class="o" style="right:-15%;bottom:-25%;width:60%;height:70%;background:var(--orb2);animation-delay:-4s"></span>
      <div class="card"><span class="chip acc">Sample</span><strong>This is how a panel looks</strong><span class="cap">Panels, buttons and text follow your choices at once.</span><span class="btn fill">${icon('spark', 's')}A main button</span></div></div>
    <span class="cap">Changes apply at once and stay in this browser. Clearing the site data of this browser removes them.</span>
  </section>
</div>
<div class="prefs needs-js" data-prefs>
  <section class="card rows" id="setup" aria-labelledby="h-setup">
    <h2 class="ttl2" id="h-setup">${icon('wand', 's')}Setup guide</h2>
    ${srow('Language, look, comfort and a name', 'A few short steps that set the language, the look, comfort and a name of your own. Every choice applies at once and can be changed here later. It can be paused at any step and picked up again.', `<div class="ctl" style="display:flex;gap:.5rem;flex-wrap:wrap"><button type="button" class="btn fill shine" data-setup-run>${icon('wand', 's')}<span>Run setup</span></button><button type="button" class="btn text" data-setup-fresh hidden>${icon('reset', 's')}<span>Start from step 1</span></button></div>`)}
    <p class="cap wstat" role="status" data-setup-state>Not run yet in this browser.</p>
  </section>
  <section class="card rows" id="tabs" aria-labelledby="h-tabs">
    <h2 class="ttl2" id="h-tabs">${icon('tabs', 's')}Page tabs</h2>
    ${srow('Page tabs', 'Every page you open on this website gets a tab, like a browser. Pin a tab, drag it or move it with Alt+Shift and an arrow key, and put tabs in coloured groups that fold away. Right-click a tab, or press Shift+F10 on it, for its options.', psw('data-ptabs-on', 'Page tabs', true))}
    ${srow('Dock', 'Which edge of the window the tabs sit on. On a phone they always sit on top.', pseg('ptabs-dock', 'Dock page tabs', [['top', 'Top', 'docktop'], ['bottom', 'Bottom', 'dockbottom'], ['left', 'Left', 'dockleft'], ['right', 'Right', 'dockright']], 'data-ptabs-dock'))}
    <div class="row"><button type="button" class="btn tone" data-ptabs-close>${icon('closeall', 's')}<span>Close every tab that is not pinned</span></button></div>
    <p class="cap wstat" role="status" data-ptabs-state>One tab open.</p>
  </section>
  <section class="card rows" id="language" aria-labelledby="h-language" data-school-hide>
    <h2 class="ttl2" id="h-language">${icon('translate', 's')}Language and voice</h2>
    ${srow('Language', 'Which language this website speaks. Both shows the Cantonese under the English.', pseg('lang', 'Language', [['en', 'English', 'english'], ['yue', 'Cantonese', 'translate'], ['both', 'Both', 'both']]))}
    ${['En', 'Yue'].map((l) => srow(`Playful level, ${l === 'En' ? 'English' : 'Cantonese'}`, 'From 1, plain, to 5, the most playful. Only the wording changes; every fact stays the same.', `<div class="ctl fun"><input type="range" min="1" max="5" step="1" value="5" data-fun="${l}" aria-label="Playful level, ${l === 'En' ? 'English' : 'Cantonese'}"><b class="funv" data-fun-out="${l}">5</b><button type="button" class="btn text" data-fun-reset="${l}">${icon('reset', 's')}Back to 5</button></div>`)).join('')}
    ${srow('Emoji in messages', 'A small emoji beside the title of notices and messages. Never inside buttons.', psw('data-pref="emoji"', 'Emoji in messages', true))}
  </section>
  <section class="card rows" id="words" aria-labelledby="h-words" data-school-hide>
    <h2 class="ttl2" id="h-words">${icon('edit', 's')}Your own words</h2>
    ${srow('Words file', 'A JSON file shaped like {"schemaVersion": 1, "entries": {"ordinary words": "your words"}}, at most 256 KiB. It stays in this browser and is never sent anywhere.', `<div class="ctl" style="display:flex;gap:.5rem;flex-wrap:wrap"><button type="button" class="btn tone" data-words-pick>${icon('upload', 's')}<span>Choose a words file</span></button><button type="button" class="btn text" data-words-clear hidden>${icon('trash', 's')}Clear the words file</button><input type="file" accept=".json,application/json" data-words-file hidden></div>`)}
    <p class="cap wstat" role="status" data-words-status>No words file yet. The website shows its own wording.</p>
  </section>
  <section class="card wlock" id="words-lock" aria-labelledby="h-wlock" data-school-hide>
    <div class="wlhead"><h2 class="ttl2" id="h-wlock">${icon('shieldlock', 's')}Words behind a lock</h2><span class="chip wlstate" data-wl-chip>${icon('unlock', 's')}<span>No lock</span></span></div>
    <p class="cap">Pages that anyone can open keep ordinary words. With a lock, your words file shows only in a tab where you signed in to it; every other tab, and anyone else using this browser, sees the website's own wording.</p>
    <div class="wlgrid">
      <div class="wlcol">
        <div class="wlbox">
          <h3 class="ttl3">${icon('user', 's')}Who is looking</h3>
          <p class="cap">See this sample page as a signed-out visitor, or as you after signing in.</p>
          ${pseg('wl-view', 'Who is looking', [['out', 'Signed out', 'lock'], ['in', 'Signed in', 'unlock']], 'data-wl-view')}
          ${srow('Keep my words behind a lock', 'A PIN, a password or a security key. Signing in lasts until this tab closes or you sign out.', psw('data-wl-switch', 'Keep my words behind a lock', false))}
          <div class="row wlacts"><button type="button" class="btn fill shine" data-wl-signin hidden>${icon('unlock', 's')}<span>Sign in to my words</span></button><button type="button" class="btn tone" data-wl-signout hidden>${icon('lock', 's')}<span>Sign out of my words</span></button></div>
          <div class="sform" data-wl-form hidden>
            <p class="cap" data-wl-msg role="status"></p>
            ${pseg('wl-kind', 'Lock kind', [['pin', 'PIN', 'dialpad'], ['password', 'Password', 'password'], ['key', 'Security key', 'key']], 'data-wl-kind')}
            <label class="tf" data-wl-one>${icon('key', 's')}<span class="vh">PIN or password</span><input type="password" autocomplete="new-password" inputmode="numeric" data-wl-secret placeholder="PIN or password"></label>
            <label class="tf" data-wl-again>${icon('key', 's')}<span class="vh">Type it again</span><input type="password" autocomplete="new-password" data-wl-secret2 placeholder="Type it again"></label>
            <div class="row"><button type="button" class="btn fill" data-wl-go>${icon('check', 's')}<span>Set the lock</span></button><button type="button" class="btn text" data-wl-cancel>${icon('x', 's')}Cancel</button></div>
          </div>
          <p class="cap wstat" role="status" data-wl-status>No lock. Your words file, if you add one, shows in every tab of this browser.</p>
        </div>
        <div class="wlbox" data-scope data-noun="words">
          <div class="head"><h3 class="ttl3">${icon('list', 's')}Your word list</h3>${searchBox('Search your words', 'Search your words')}<span class="cap" data-count></span></div>
          <p class="cap" data-wl-source>Sample words, made up for this page. Add your own words file under Your own words.</p>
          <ul class="wllist" data-wl-list data-no-words></ul>
          <p class="cap" data-empty hidden>No word matches that search.</p>
        </div>
        <div class="wlbox wlgate" data-wl-gate>
          <div class="wlhead"><h3 class="ttl3">${icon('shield', 's')}Release gate</h3><span class="chip mute" data-wl-gatechip>${icon('time', 's')}<span>Not run yet</span></span></div>
          <p class="cap">Every page a signed-out visitor can open is checked for the words only you use, and so is this page as a signed-out visitor sees it right now.</p>
          <div class="row"><button type="button" class="btn fill shine" data-wl-scan>${icon('search', 's')}<span>Run leak scan</span></button><button type="button" class="btn tone" data-wl-leak>${icon('warn', 's')}<span>Simulate a leak</span></button><button type="button" class="btn text" data-wl-fix hidden>${icon('undo', 's')}Put it back</button></div>
          <p class="cap wstat" role="status" data-wl-gatemsg data-no-words>Press Run leak scan to check.</p>
        </div>
      </div>
      <div class="wlcol">
        <div class="wlframe" data-wl-frame data-no-words aria-label="Sample page as the chosen visitor sees it">
          <div class="wlbar"><span class="wldots" aria-hidden="true"><i></i><i></i><i></i></span><span class="wlurl">${icon('lock', 's')}<span>${esc(SITE_URL.replace(/^https:\/\//, ''))}docs/sending-a-print</span></span></div>
          <div class="wlnav"><b>Bambu Studio Glass</b><span>Docs</span><span class="chip wlwho" data-wl-who>${icon('lock', 's')}<span>Signed out</span></span></div>
          <div class="wlpage">
            <h4 data-wl-t>Sending a print to your printer</h4>
            <p data-wl-t>Before you send, check that the plate is clean and the right Ink is loaded. The app reads the Ink Dispenser slots and warns you when a colour on the plate has no matching spool.</p>
            <ol class="wlsteps">${[['Pick the printer', 'X1 Carbon, workshop'], ['Slice the plate', 'Textured PEI'], ['Confirm the Ink', 'PLA Basic, 4 slots'], ['Start the print', '2 h 14 min, 38 g']].map(([a, b], n) => `<li style="--d:${n}"><span class="cap">Step ${n + 1}</span><b data-wl-t>${a}</b><span class="cap">${b}</span></li>`).join('')}</ol>
            <span class="btn fill wlfake" aria-hidden="true">${icon('play', 's')}<span data-wl-t>Start the print</span></span>
            <p class="cap wlnote" data-wl-note>Signed out: the website's own words.</p>
          </div>
        </div>
        <div class="wlbox" data-scope data-noun="pages">
          <div class="head"><h3 class="ttl3">${icon('grid', 's')}Signed-out pages in the leak scan</h3>${searchBox('Search the pages', 'Search the pages')}<span class="cap" data-count></span></div>
          <ul class="wlpages" data-wl-pages data-no-words></ul>
          <p class="cap" data-empty hidden>No page matches that search.</p>
        </div>
      </div>
    </div>
  </section>
  <section class="card pfold" id="storage" aria-labelledby="h-storage">
    <div class="wlhead"><h2 class="ttl2" id="h-storage">${icon('folder', 's')}Where your data lives</h2><span class="chip" data-pf-chip>${icon('device', 's')}<span>This browser</span></span></div>
    <p class="cap">A folder you choose is checked first. Nothing moves until you confirm, and this browser keeps its own copy until the folder reads back the same.</p>
    <div class="pfgrid">
      <div class="pfcol">
        <div class="wlbox pfcard" data-pf>
          <div class="pfhead"><span class="pfic" aria-hidden="true">${icon('database')}</span><div><h3 class="ttl3">Profile folder</h3><p class="cap">Settings, layouts, notes, history and your words file</p></div><span class="chip mute" data-pf-badge>${icon('device', 's')}<span>This browser</span></span></div>
          <div class="pfpick"><span class="pfpath" data-pf-picked data-no-words>No folder chosen yet</span><div class="row"><button type="button" class="btn tone" data-pf-browse>${icon('folder', 's')}<span>Browse</span></button><button type="button" class="btn text" data-pf-default>${icon('reset', 's')}<span>Reset to default</span></button></div></div>
          <p class="cap" data-pf-where data-no-words>In use: this browser's own storage. Default: this browser's own storage.</p>
          <ul class="pfchecks" data-pf-checks aria-label="What the check found"></ul>
          ${pseg('pf-mode', 'What to do with your data', [['move', 'Move data', 'arrow'], ['copy', 'Copy data', 'copy'], ['fresh', 'Start fresh', 'spark']], 'data-pf-mode')}
          <p class="cap" data-pf-modenote>Moves your settings and their history into the folder. This browser keeps a working copy that follows the folder.</p>
          <p class="cap wstat" role="status" data-pf-msg data-no-words>Choose a folder with Browse.</p>
          <div class="row pfgo"><button type="button" class="btn text" data-pf-fail>${icon('warn', 's')}<span>Simulate a failed move</span></button><button type="button" class="btn fill shine" data-pf-go disabled>${icon('check', 's')}<span>Move profile folder</span></button></div>
          <div class="row pflive" data-pf-live hidden><button type="button" class="btn fill shine" data-pf-reconnect hidden>${icon('plug', 's')}<span>Reconnect the folder</span></button><button type="button" class="btn tone" data-pf-load hidden>${icon('download', 's')}<span>Load the folder's profile</span></button><button type="button" class="btn tone" data-pf-now>${icon('commit', 's')}<span>Save to the folder now</span></button></div>
        </div>
        <div class="wlbox pfcard" data-sf>
          <div class="pfhead"><span class="pfic" aria-hidden="true">${icon('save')}</span><div><h3 class="ttl3">Save folder</h3><p class="cap">Where every Save on the Tools pages goes: GIFs, icon packs, reports</p></div><span class="chip mute" data-sf-badge>${icon('download', 's')}<span>Downloads</span></span></div>
          <div class="pfpick"><span class="pfpath" data-sf-picked data-no-words>Your Downloads folder</span><div class="row"><button type="button" class="btn tone" data-sf-browse>${icon('folder', 's')}<span>Browse</span></button><button type="button" class="btn text" data-sf-default hidden>${icon('reset', 's')}<span>Reset to default</span></button></div></div>
          <p class="cap" data-sf-where data-no-words>In use: your Downloads folder. Default: your Downloads folder.</p>
          <p class="cap wstat" role="status" data-sf-msg data-no-words>The website keeps no project files, so nothing moves: only new saves go to the folder you choose.</p>
        </div>
      </div>
      <div class="pfcol">
        <div class="wlbox" data-scope data-noun="commits">
          <div class="wlhead"><h3 class="ttl3">${icon('history', 's')}Profile history</h3><span class="chip mute" data-pf-repo>${icon('time', 's')}<span>No history yet</span></span></div>
          <p class="cap">The profile folder is a Git repository. Settled changes are committed in the background; nothing waits for it. Restore puts an earlier revision back as a new commit on top.</p>
          <div class="head">${searchBox('Search the history', 'Search the history')}<span class="cap" data-count></span></div>
          <ol class="pfcommits" data-pf-log data-no-words></ol>
          <p class="cap" data-empty hidden>No commit matches this search.</p>
          <p class="cap wstat" role="status" data-pf-logmsg data-no-words>The history starts when you choose a profile folder.</p>
        </div>
        <div class="wlbox">
          <h3 class="ttl3">${icon('filter', 's')}Left out by .gitignore</h3>
          <ul class="pfignore" data-pf-ignore data-no-words></ul>
        </div>
        <div class="wlbox pfremote" data-pf-remotebox>
          ${srow('Back up to a private remote', 'The website cannot sign in or push, so it gives you the commands to run in a terminal opened in the profile folder.', psw('data-pf-remote', 'Back up to a private remote', false))}
          <div class="pfrem" data-pf-rem hidden>
            ${combo('Where the backup goes', [{ value: 'github', label: 'GitHub, private repository', icon: 'cloud' }, { value: 'gitlab', label: 'Local GitLab on this network', icon: 'device' }, { value: 'other', label: 'Other Git address', icon: 'link' }])}
            <label class="tf">${icon('link', 's')}<span class="vh">Address of the private repository</span><input type="text" autocomplete="off" spellcheck="false" data-pf-addr placeholder="Address of the private repository"></label>
            ${srow('Include secret files', 'Lock codes, the code vault and your words file. Off for every push unless the backup stays on your own network.', psw('data-pf-secrets', 'Include secret files', false))}
            <p class="pfrec" data-pf-rec role="status">History stays on this computer only.</p>
            <div class="pfcmd"><pre data-pf-cmds data-no-words></pre><button type="button" class="btn tone" data-pf-copy>${icon('copy', 's')}<span>Copy the commands</span></button></div>
          </div>
        </div>
      </div>
    </div>
    <dialog class="pfdlg" data-pf-dlg aria-labelledby="pf-dlg-title">
      <div class="pfdhead"><span class="pfdbadge" data-pf-dbadge aria-hidden="true">${icon('check', 'ok')}${icon('x', 'bad')}</span><div><h3 id="pf-dlg-title" data-pf-dtitle>Moving the profile folder</h3><p class="cap" data-pf-dpath data-no-words></p></div></div>
      <div class="pfbar" aria-hidden="true"><i data-pf-dbar></i></div>
      <ol class="pfsteps" data-pf-dsteps data-no-words></ol>
      <p class="cap" data-pf-dnote role="status" data-no-words></p>
      <div class="row pfdacts"><button type="button" class="btn text" data-pf-dsecond>${icon('undo', 's')}<span>Undo move</span></button><button type="button" class="btn fill" data-pf-dclose>${icon('check', 's')}<span>Done</span></button></div>
    </dialog>
  </section>
  <section class="card rows" id="name" aria-labelledby="h-name" data-school-hide>
    <h2 class="ttl2" id="h-name">${icon('label', 's')}A name of your own</h2>
    ${srow('Name this website shows', 'Every page, the side menu and the browser tab use it instead of <b data-no-words>Bambu Studio Glass</b>. It stays in this browser. The shipped name comes back in one step.', `<div class="ctl namectl"><label class="tf">${icon('label', 's')}<span class="vh">New name</span><input type="text" maxlength="40" autocomplete="off" spellcheck="false" data-name-new placeholder="New name"></label><button type="button" class="btn fill shine" data-name-save>${icon('check', 's')}Use this name</button><button type="button" class="btn text" data-name-ship disabled>${icon('undo', 's')}Put the shipped name back</button></div>`)}
    <p class="namenow"><span class="cap">Now called</span><strong data-name-now data-no-words>Bambu Studio Glass</strong></p>
    <p class="cap wstat" role="status" data-name-state>The shipped name is in use.</p>
    <div class="namerecent nameideas" data-name-ideas><span class="cap">Ideas:</span>${['Print Room', 'Ink Lab', 'My Printers', 'Layer by Layer'].map((x) => `<button type="button" class="chip btnchip" data-idea="${x}">${icon('spark', 's')}${x}</button>`).join('')}</div>
    <div class="namerecent" data-name-recent hidden></div>
  </section>
  <section class="card rows" id="sounds" aria-labelledby="h-sounds">
    <h2 class="ttl2" id="h-sounds">${icon('sound', 's')}Action sounds</h2>
    ${srow('Action sounds', 'A short sound when something is saved, when something goes wrong, when a two-key confirmation goes through and when a build is ready. Made in this browser; no sound file is downloaded.', psw('data-pref="sound"', 'Action sounds', true))}
    ${srow('Volume', 'How loud the sounds are, from 0 to 100%.', `<div class="ctl fun"><input type="range" min="0" max="100" step="5" value="50" data-sound-vol aria-label="Sound volume"><b class="funv" data-sound-vol-out>50%</b></div>`)}
    <div class="row soundtests" data-sound-tests>${[['saved', 'Saved', 'check'], ['problem', 'A problem', 'warn'], ['confirm', 'Two keys', 'key'], ['celebrate', 'Build ready', 'spark']].map(([k, l, i]) => `<button type="button" class="btn tone" data-sound-test="${k}">${icon(i, 's')}<span>${l}</span>${icon('play', 's')}</button>`).join('')}</div>
    <p class="cap wstat" role="status" data-sound-state>On.</p>
  </section>
  <section class="card rows live" id="live" aria-labelledby="h-live" data-live>
    <div class="thead"><h2 class="ttl2" id="h-live">${icon('speed', 's')}How smoothly this page draws</h2><span class="chip acc livechip" aria-hidden="true"><i class="livepip"></i>Live</span><span class="grow"></span><button type="button" class="btn text" data-live-pause aria-pressed="false"><span class="lwhen" data-when="run">${icon('pause', 's')}<span>Pause</span></span><span class="lwhen" data-when="paused" hidden>${icon('play', 's')}<span>Resume</span></span></button><button type="button" class="btn text" data-live-clear>${icon('reset', 's')}<span>Clear</span></button></div>
    <p class="cap">Frames per second this browser paints on this page, measured here and never sent anywhere. It only measures while this card is on screen and the tab is in front. Turn glass, motion or the rainbow up or down and watch the line move.</p>
    <div class="livestats">${[['now', 'Now', 'frames per second'], ['avg', 'Average', 'over 30 seconds'], ['low', 'Lowest', 'over 30 seconds'], ['slow', 'Slow frames', 'longer than 50 ms']].map(([k, l, u]) => `<div class="lstat"><span class="lbl">${l}</span><b data-live-out="${k}">-</b><span class="cap">${u}</span></div>`).join('')}</div>
    <div class="livebox">
      <svg viewBox="0 0 600 160" preserveAspectRatio="none" role="img" aria-label="Frames per second: no measurement yet." data-live-svg>
        <defs><linearGradient id="livefill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="lstop1"/><stop offset="1" class="lstop2"/></linearGradient><clipPath id="liveclip"><rect width="600" height="160"/></clipPath></defs>
        ${[100, 50].map((f) => `<line class="ltick" x1="0" x2="600" y1="${160 - f * 1.6}" y2="${160 - f * 1.6}"/>`).join('')}
        <g clip-path="url(#liveclip)"><g data-live-slide transform="translate(0 0)"><path class="larea" d="" data-live-area fill="url(#livefill)"/><path class="lline" d="" data-live-line/></g></g>
      </svg>
      <div class="liveov" aria-hidden="true">${[100, 50].map((f) => `<span class="ltl" data-live-tick="${f}" style="top:${100 - f}%">${f === 100 ? 60 : 30}</span>`).join('')}<span class="ldot" data-live-dot hidden><i class="lhalo"></i></span></div>
    </div>
    <p class="cap wstat" role="status" data-live-state>Waiting until this card is on screen.</p>
  </section>
  <section class="card rows" id="offline" aria-labelledby="h-offline" data-offline>
    <h2 class="ttl2" id="h-offline">${icon('cloud', 's')}Read offline</h2>
    ${srow('Keep for reading offline', `Keeps the articles, the feature pages, the main pages and the PDF in this browser (__OFFLINE_FILES__ files, about __OFFLINE_MB__ MB) so they open with no connection. Screen pages and pictures are not kept. Turning it off removes them.`, psw('data-offline-switch', 'Keep for reading offline', false))}
    <span class="bar thin offbar" role="progressbar" aria-label="Files kept so far" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" data-offline-bar hidden><span style="width:0%"></span></span>
    <p class="cap wstat" role="status" data-offline-state>Off. Nothing is kept; every page needs a connection.</p>
    ${srow('Tell me when a newer build is ready', 'While the pages are kept, the website keeps each new build by itself and shows a banner on the page you have open, with Reload to use it and Later. Without kept pages, every page you open is already the newest build.', psw('data-update-notify', 'Tell me when a newer build is ready', true))}
    <div class="row updrow"><button type="button" class="btn tone" data-update-check>${icon('refresh', 's')}Check for a newer build</button></div>
    <p class="cap wstat" role="status" data-update-state>This page is the build it was loaded as.</p>
  </section>
  <section class="card rows" id="school" aria-labelledby="h-school">
    <h2 class="ttl2" id="h-school">${icon('school', 's')}<span data-school-name>School mode</span></h2>
    ${srow('School mode', 'Keeps English only and leaves out Cantonese, the playful levels, your words file and every dim sum part until it is turned off with its PIN, password or security key.', psw('data-school-switch', 'School mode', false))}
    <p class="cap" role="status" data-school-state>Off.</p>
    <div class="sleft" data-scope data-noun="parts">
      <div class="head"><h3 class="ttl3">${icon('hide', 's')}What it leaves out</h3>${searchBox('Search what it leaves out', 'Search what it leaves out')}<span class="cap" data-count></span></div>
      <ul class="sllist">${[
        ['translate', 'Cantonese and both languages', 'Settings, Language and voice: every page shows English only.'],
        ['smile', 'Playful levels', 'Settings, Language and voice: messages use the plainest wording.'],
        ['book', 'Your words file', 'Settings, Your own words: the website shows its own wording; your file is kept.'],
        ['user', 'A name of your own', 'Settings, A name of your own: the shipped name shows; yours comes back after.'],
        ['voice', 'The narrator in Cantonese', 'Settings, Narrator: the narrator speaks English only.'],
        ['star', 'The dim sum surprise', 'Settings, Dim sum and reminders, and the dish photos on the Changes page.'],
        ['tag', 'Release code names', 'Changes: each release shows its plain name.'],
        ['grid', `${SCHOOL_OFF.size} feature pages about these extras`, 'Features: left out of the list, the search and the counts.'],
      ].map(([ic, t, d]) => `<li data-item data-text="${esc(t)} ${esc(d)}">${icon(ic, 's')}<div><b>${esc(t)}</b><span class="cap">${esc(d)}</span></div><span class="chip ok slin">${icon('okcircle', 's')}In use</span><span class="chip mute slout">${icon('hide', 's')}Left out now</span></li>`).join('')}</ul>
      <p class="cap" data-empty hidden>Nothing it leaves out matches that search.</p>
    </div>
    <div class="sform" data-school-form hidden>
      <p class="cap" data-sf-msg role="status"></p>
      ${pseg('sf-kind', 'Lock kind', [['pin', 'PIN', 'dialpad'], ['password', 'Password', 'password'], ['key', 'Security key', 'key']], 'data-sf-kind')}
      <label class="tf" data-sf-one>${icon('key', 's')}<span class="vh">PIN or password</span><input type="password" autocomplete="new-password" inputmode="numeric" data-sf-secret placeholder="PIN or password"></label>
      <label class="tf" data-sf-again>${icon('key', 's')}<span class="vh">Type it again</span><input type="password" autocomplete="new-password" data-sf-secret2 placeholder="Type it again"></label>
      <div class="row"><button type="button" class="btn fill" data-sf-go>${icon('check', 's')}<span>Turn on</span></button><button type="button" class="btn text" data-sf-cancel>${icon('x', 's')}Cancel</button></div>
    </div>
    ${srow('Rename it', 'Give the mode a name of your own. The shipped name comes back in one step.', `<div class="ctl" style="display:flex;gap:.5rem;flex-wrap:wrap"><label class="tf">${icon('label', 's')}<span class="vh">New name</span><input type="text" maxlength="40" data-school-newname placeholder="New name"></label><button type="button" class="btn tone" data-school-rename>${icon('edit', 's')}Rename</button><button type="button" class="btn text" data-school-unname>${icon('undo', 's')}Use the shipped name</button></div>`)}
    <p class="cap">School mode is not a security lock: clearing this browser's site data turns it off.</p>
  </section>
  <section class="card rows" id="narrator" aria-labelledby="h-narrator">
    <h2 class="ttl2" id="h-narrator">${icon('voice', 's')}Narrator</h2>
    ${srow('Narrator', 'Reads messages aloud as they appear. Off until you turn it on.', psw('data-pref="narr"', 'Narrator', false))}
    <div data-school-hide>${srow('Narrator language', 'English, Cantonese, or English then Cantonese.', pseg('narr-lang', 'Narrator language', [['en', 'English', 'english'], ['yue', 'Cantonese', 'translate'], ['both', 'Both', 'both']]))}</div>
    ${['en', 'yue'].map((l) => { const row = srow(l === 'en' ? 'English voice' : 'Cantonese voice', `<span data-voice-status="${l}" role="status">Looking for the voices on this device…</span>`, `<div class="ctl combo" data-voice="${l}"></div>`); return l === 'yue' ? `<div data-school-hide>${row}</div>` : row; }).join('')}
    ${['rate', 'pitch'].map((k) => srow(k === 'rate' ? 'Speed' : 'Pitch', k === 'rate' ? 'How fast the narrator speaks.' : 'How high the voice sounds.', `<div class="ctl fun"><input type="range" min="${k === 'rate' ? 0.5 : 0}" max="2" step="0.1" value="1" data-narr="${k}" aria-label="${k === 'rate' ? 'Speed' : 'Pitch'}"><b class="funv" data-narr-out="${k}">1.0</b></div>`)).join('')}
    <div class="row"><button type="button" class="btn tone" data-narr-test>${icon('play', 's')}Play a test line</button></div>
  </section>
  <section class="card rows" id="schedule" aria-labelledby="h-schedule">
    <h2 class="ttl2" id="h-schedule">${icon('calendar', 's')}On a schedule</h2>
    <p class="cap">Rules that change a setting by themselves between two times. Your own choices above are never changed; a rule only lays over them while it runs. Later rules win. Times follow this device's clock and time zone: <b data-tz data-no-words>this device</b>. Daylight saving moves with it.</p>
    <div class="rform" data-rule-form>
      <div class="rgrid">
        <div class="combo" data-rule-setting></div><div class="combo" data-rule-value></div>
        <label class="tf">${icon('time', 's')}<span>From</span><input type="time" value="22:00" data-rule-from></label>
        <label class="tf">${icon('time', 's')}<span>To</span><input type="time" value="07:00" data-rule-to></label>
      </div>
      <div class="rdays"><span class="cap">Every day</span>${psw('data-rule-every', 'Every day', true)}<div class="seg days" role="group" aria-label="Days" data-rule-days hidden>${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, n) => `<button type="button" data-day="${n}" aria-pressed="${n > 0 && n < 6}">${icon('calendar', 's')}<span>${d}</span></button>`).join('')}</div></div>
      <div class="rgrid">
        <label class="tf">${icon('calendar', 's')}<span>First date (optional)</span><input type="date" data-rule-start></label>
        <label class="tf">${icon('calendar', 's')}<span>Last date (optional)</span><input type="date" data-rule-end></label>
        <label class="tf">${icon('label', 's')}<span class="vh">Name (optional)</span><input type="text" maxlength="60" placeholder="Name (optional)" data-rule-label></label>
        <span class="rform-btns"><button type="button" class="btn fill" data-rule-add>${icon('plus', 's')}Add the rule</button><button type="button" class="btn text" data-rule-cancel hidden>${icon('close', 's')}Stop changing</button></span>
      </div>
      <p class="cap" role="status" data-rule-editing hidden></p>
      <p class="cap bad" role="status" data-rule-msg></p>
    </div>
    <div class="rweek" role="img" aria-label="The week" data-rule-week hidden></div>
    <p class="cap rforce" role="status" data-rule-force>No rule is in force now. Your saved settings are in use.</p>
    <ul class="rules" data-rules></ul>
    <div class="row"><button type="button" class="btn text" data-rule-undo hidden>${icon('undo', 's')}Put the rule back</button></div>
    <p class="cap">If a rule does not seem to work, check that its switch is on, that today is one of its days and inside its dates, and that a later rule does not set the same thing. The line for now in the week follows this device's clock.</p>
  </section>
  <section class="card rows" id="focus" aria-labelledby="h-focus">
    <h2 class="ttl2" id="h-focus">${icon('focusmode', 's')}Focus modes</h2>
    <p class="cap">Five separate switches. None of them hides anything for good, and none keeps a score.</p>
    <div data-focus-list>
    ${[['focus', 'Focus', 'Dims the side menu and every card you are not pointing at.'], ['low', 'Low stimulation', 'Calmer colours, no moving shapes, and no surprises.'], ['time', 'Time awareness', 'Shows the time and how long this page has been open.'], ['one', 'One thing at a time', 'Shows one part of the page at a time, with a button to move on.'], ['momentum', 'Momentum', 'Offers to take you back to where you were last time.']].map(([k, t, d]) => srow(t, d, psw(`data-focus="${k}"`, t, false))).join('')}
    </div>
  </section>
  <section class="card rows" id="surprises" aria-labelledby="h-surprises">
    <h2 class="ttl2" id="h-surprises">${icon('smile', 's')}Dim sum and reminders</h2>
    <div data-school-hide>${srow('Dim sum surprise, about one visit in ten', 'A dish with its English and Cantonese names and a photo from the public dim sum catalogue. It goes away by itself.', `<div class="ctl" style="display:flex;gap:.5rem;align-items:center;flex-wrap:wrap">${psw('data-dimsum-switch', 'Dim sum surprise', true)}<button type="button" class="btn tone" data-dimsum-now>${icon('spark', 's')}Show one now</button></div>`)}
    <p class="cap" role="status" data-dimsum-msg></p></div>
    ${srow('Clean-up reminder, at most every 3 hours', '<span data-mess-state role="status">On.</span>', `<div class="ctl" style="display:flex;gap:.5rem;align-items:center;flex-wrap:wrap">${psw('data-pref="mess"', 'Clean-up reminder', true)}<button type="button" class="btn tone" data-mess-now>${icon('bell', 's')}Show it now</button></div>`)}
    ${srow('Quiet hours', 'No reminder or surprise between these times.', `<div class="ctl" style="display:flex;gap:.5rem;align-items:center;flex-wrap:wrap">${psw('data-pref="quiet"', 'Quiet hours', false)}<label class="tf">${icon('time', 's')}<span>From</span><input type="time" value="22:00" data-quiet-from></label><label class="tf">${icon('time', 's')}<span>To</span><input type="time" value="07:00" data-quiet-to></label></div>`)}
  </section>
  <section class="card rows" id="parts" aria-labelledby="h-parts" data-parts>
    <h2 class="ttl2" id="h-parts">${icon('palette', 's')}Parts you changed</h2>
    <p class="cap">Right-click any part of any page, long-press it on a touch screen, or press Shift+F10 on it, to copy it, restyle it, fold its panel or lock it. Shift and right-click keeps this browser's own menu.</p>
    ${srow('Logo', 'The mark at the top of the side menu.', `<div class="ctl logorow"><span class="logo big" data-logo-preview aria-hidden="true"></span><div class="seg" role="group" aria-label="Logo" data-logo>${[['wheel', 'Wheel', 'palette'], ['ring', 'Ring', 'circle'], ['drop', 'Drop', 'opacity'], ['spark', 'Spark', 'spark'], ['letters', 'Letters', 'text'], ['own', 'Your picture', 'image']].map(([v, l, i], n) => `<button type="button" data-value="${v}" aria-pressed="${n === 0}">${icon(i, 's')}<span>${l}</span></button>`).join('')}</div><button type="button" class="btn text" data-logo-pick data-logo-own hidden>${icon('upload', 's')}<span>Choose another picture</span></button><input type="file" accept="image/*" data-logo-file hidden aria-label="Choose a picture for the logo"></div>`)}
    <div class="pblock"><div class="thead"><h3>${icon('palette', 's')}Restyled parts</h3><span class="grow"></span><button type="button" class="btn text danger" data-looks-all hidden>${icon('reset', 's')}<span>Put back every look</span></button></div><ul class="plist-ul" data-looks-list></ul></div>
    <div class="pblock"><div class="thead"><h3>${icon('lock', 's')}Locked parts</h3></div><ul class="plist-ul" data-locks-list></ul>
      <p class="cap">Locks are kept in this browser and never go into history or an export. They keep a part out of sight, but they are not security: clearing this browser's site data removes them.</p></div>
    <div class="pblock"><div class="thead"><h3>${icon('min', 's')}Folded panels</h3><span class="grow"></span><button type="button" class="btn text" data-folds-all hidden>${icon('max', 's')}<span>Unfold everything</span></button></div><p class="cap" data-folds-line role="status">Nothing is folded.</p><ul class="plist-ul" data-folds-list></ul></div>
    <div class="pblock"><div class="thead"><h3>${icon('keyboard', 's')}Keys</h3></div><ul class="keys" data-shortcuts aria-label="Keys"></ul></div>
  </section>
</div>`,
  });


  // ---------------------------------------------------------------- Activity
  const selbar = (acts) => `<div class="selbar" data-selbar hidden><strong data-sel-line role="status">0 selected</strong>
      <span class="selscope"><button type="button" class="btn text" data-sel="page">${icon('selectall', 's')}<span>Select the page</span></button><button type="button" class="btn text" data-sel="all">${icon('doneall', 's')}<span>Select every match</span></button><button type="button" class="btn text" data-sel="invert">${icon('swap', 's')}<span>Invert</span></button><button type="button" class="btn text" data-sel="none">${icon('x', 's')}<span>Select none</span></button></span>
      <span class="selacts">${acts}</span></div>`;
  const abtn = (attr, ic, label, cls = 'btn tone') => `<button type="button" class="${cls}" ${attr}>${icon(ic, 's')}<span>${esc(label)}</span></button>`;
  page({
    file: 'activity.html', title: 'Activity', active: 'activity', scripts: ['exports-core.js', 'activity.js'],
    desc: 'What this website told you and what you changed here: notifications, the history of your changes with restore, exports in every format and bulk actions. Kept in this browser only.',
    body: `${head('Activity', 'What this website told you and what you changed here. Kept in this browser only, never sent anywhere.', searchBox('Search activity', 'Search activity'))}
<noscript><p class="note">${icon('info', 's')}<span>Notifications and history are kept by JavaScript in your browser, and JavaScript is off, so there is nothing to show.</span></p></noscript>
<div class="actgrid needs-js" data-activity>
  <section class="card actcard" data-notes aria-labelledby="h-notes">
    <div class="thead"><h2 class="ttl2" id="h-notes">${icon('bell', 's')}Notifications</h2><span class="chip mute" data-n-count>0</span><span class="grow"></span>${abtn('data-sel-toggle', 'selectall', 'Select all', 'btn text')}</div>
    <div class="kinds" role="group" aria-label="Show which notifications" data-kinds></div>
    ${selbar(abtn('data-n-act="read"', 'doneall', 'Mark read', 'btn text') + abtn('data-n-act="unread"', 'bell', 'Mark unread', 'btn text') + abtn('data-n-act="export"', 'download', 'Export') + abtn('data-n-act="clear"', 'trash', 'Clear selected', 'btn danger'))}
    <ol class="nlist" data-list role="listbox" aria-multiselectable="true" aria-label="Notifications, newest first"></ol>
    <p class="empty" data-empty hidden></p>
    <div class="pager" data-pager hidden></div>
    <div class="row">${abtn('data-n-act="allread"', 'doneall', 'Mark every one read', 'btn text')}${abtn('data-n-act="exportall"', 'download', 'Export the list', 'btn text')}</div>
    <p class="cap">Done and info notifications go away by themselves; warnings and problems stay until you dismiss them. Every one is kept here, up to the newest 500.</p>
  </section>
  <section class="card actcard hist" data-hist aria-labelledby="h-hist">
    <div class="thead"><h2 class="ttl2" id="h-hist">${icon('history', 's')}History of your changes</h2><span class="chip mute" data-h-count>0</span><span class="grow"></span>${abtn('data-sel-toggle', 'selectall', 'Select all', 'btn text')}</div>
    ${searchBox('Search history', 'Search history only')}
    <div class="dates"><label class="tf">${icon('calendar', 's')}<span>From</span><input type="date" data-from></label><label class="tf">${icon('calendar', 's')}<span>To</span><input type="date" data-to></label>
      <span class="quick" role="group" aria-label="Quick dates" data-quick>${[['1', 'Today'], ['7', '7 days'], ['30', '30 days'], ['0', 'Any time']].map(([d, l]) => `<button type="button" class="chip pickchip" data-days="${d}" aria-pressed="${d === '0'}">${icon(d === '0' ? 'doneall' : 'calendar', 's')}${l}</button>`).join('')}</span></div>
    <div class="kinds" role="group" aria-label="Show which changes" data-acts></div>
    ${selbar(abtn('data-h-act="restoremany"', 'undo', 'Restore selected', 'btn text') + abtn('data-h-act="labelmany"', 'label', 'Label', 'btn text') + abtn('data-h-act="export"', 'download', 'Export'))}
    <ol class="nlist" data-list role="listbox" aria-multiselectable="true" aria-label="History, newest first"></ol>
    <p class="empty" data-empty hidden></p>
    <div class="pager" data-pager hidden></div>
    <div class="row">${abtn('data-h-act="exportall"', 'download', 'Export the history', 'btn text')}</div>
    <div class="prune"><label class="tf">${icon('calendar', 's')}<span>Remove entries before</span><input type="date" data-prune-date></label>${abtn('data-h-act="prune"', 'trash', 'Prune history', 'btn danger')}</div>
    <p class="cap">Restoring adds a new entry on top, so a restore can be restored too. Nothing is removed from the middle of the list; only Prune removes old entries, after two keys. Exports leave out the School mode PIN or password check value and say so.</p>
  </section>
  <section class="card actcard wide" aria-labelledby="h-io">
    <h2 class="ttl2" id="h-io">${icon('database', 's')}Your saved settings</h2>
    <p class="cap">Export what this website saved in this browser, or import an export back: settings, notifications or history, from JSON, CSV, TSV, YAML, XML or the ZIP.</p>
    <div class="row">${abtn('data-set-export', 'download', 'Export settings')}${abtn('data-import', 'upload', 'Import a file', 'btn text')}<input type="file" accept=".json,.csv,.tsv,.yaml,.yml,.xml,.zip,.7z" data-import-file hidden></div>
  </section>
</div>`,
  });

  // ---------------------------------------------------------------- Workspace
  const WS = createRequire(import.meta.url)('./src/workspace-core.js');
  // Notes in a bundled rich text editor, the printer preset's G-code editors with starting points
  // for an empty one, and panels that dock, split, float and close, with the layout saved.
  // The printer defaults come from the same preset files the app's tests read, so Reset to
  // defaults and the Printer default starting point always hold the same text.
  const machineDir = join(repo, 'app', 'tests', 'fixtures', 'slicer-resources', 'profiles', 'BBL', 'machine');
  const machineFiles = {};
  for (const f of existsSync(machineDir) ? (await readdir(machineDir)).filter((x) => x.endsWith('.json')).sort() : []) {
    const j = JSON.parse(await readFile(join(machineDir, f), 'utf8'));
    machineFiles[j.name || f.replace(/\.json$/, '')] = j;
  }
  const WS_FIELDS = WS.GCODE_FIELDS.map((f) => f.key);
  const wsPrinters = Object.keys(machineFiles).filter((n) => /^Bambu Lab /.test(n)).map((name) => {
    const r = WS.resolveProfile(name, machineFiles);
    const values = {}; const from = {};
    for (const k of WS_FIELDS) { const v = r.values[k]; values[k] = WS.shownGcode(Array.isArray(v) ? v.join('\n') : String(v ?? '')); if (r.from[k]) from[k] = r.from[k]; }
    return { id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), name, values, from };
  });
  if (wsPrinters.length < 2) throw new Error('The Workspace page needs the printer presets under app/tests/fixtures/slicer-resources/profiles/BBL/machine');
  const wsBtn = (attr, ic, label, cls = 'btn tone') => `<button type="button" class="${cls}" ${attr}>${icon(ic, 's')}<span>${esc(label)}</span></button>`;
  const wsIcon = (attr, ic, label, cls = 'btn icon text') => `<button type="button" class="${cls}" ${attr} aria-label="${esc(label)}" title="${esc(label)}">${icon(ic, 's')}</button>`;
  const wsPanel = (id, title, ic, body) => `<section class="wspanel" data-panel="${id}" data-title="${esc(title)}" data-icon="${ic}" id="panel-${id}" role="tabpanel" aria-label="${esc(title)}">${body}</section>`;
  const WS_WHERE = { left: 'Docked left', center: 'Docked in the centre', right: 'Docked right', bottom: 'Docked below the centre' };
  const wsGroup = (place, label) => `<section class="wsgroup" data-place="${place}" aria-label="${esc(label)}">
      <div class="wshead"><i class="dot" aria-hidden="true"></i><b data-g-name></b><span data-g-label>${esc(WS_WHERE[place])}</span><span class="grow"></span>${wsIcon('data-gmenu', 'more', `Move the open ${label.toLowerCase()} panel`, 'btn icon text sm')}</div>
      <div class="wsbar"><div class="wstabs" role="tablist" aria-label="${esc(label)} panels"></div></div>
      <div class="wsbody"></div>
      <p class="wsempty" data-grp-empty hidden>${icon('tab', 's')}<span>Drag a tab here, or pick ${place === 'center' ? 'Dock in the centre' : 'a place'} in a panel's ${icon('more', 's')} menu.</span></p>
    </section>`;
  const wsPanels = [
    wsPanel('notes', 'Notes', 'note', `<div class="pnhead"><strong>Notes</strong><span class="chip mute" data-note-count>0 notes</span><span class="grow"></span>${wsBtn('data-new-note', 'plus', 'New note', 'btn fill sm')}</div>
      <div data-note-search>${searchBox('Search notes', 'Search notes')}</div>
      <ul class="nlist" data-note-list aria-label="Notes"></ul><p class="pnempty" data-note-empty hidden></p>`),
    wsPanel('editors', 'G-code editors', 'code', `<div class="pnhead"><strong>G-code editors</strong><span class="grow"></span></div>
      <p class="pnsub" data-ed-sub></p>
      <div class="pfield" data-printer><span class="lbl">Printer preset</span>${combo('Printer preset', wsPrinters.map((p) => ({ value: p.id, label: p.name, icon: 'printer' })))}</div>
      <div data-ed-search>${searchBox('Search editors', 'Search editors')}</div>
      <ul class="elist" data-ed-list aria-label="G-code editors"></ul><p class="pnempty" data-ed-empty hidden>No editor matches this search.</p>`),
    wsPanel('note', 'Note', 'edit', `<div class="rte-none" data-rte-none hidden>${icon('note')}<strong>No note open</strong><p>Notes live in this browser only. A new note opens empty and offers starting points.</p>${wsBtn('data-new-note2', 'plus', 'New note', 'btn fill')}</div>
      <div class="rte-work" data-rte-work>
        <label class="rtitle"><span class="vh">Note title</span><input type="text" data-note-title maxlength="80" autocomplete="off" placeholder="Untitled note"></label>
        <p class="pnsub" data-title-count>The title is a plain text box: it never keeps formatting.</p>
        <div class="rtebar" data-rte-bar role="toolbar" aria-label="Formatting" data-bar="full">
          <div class="pfield" data-block>${combo('Paragraph style', [{ value: 'p', label: 'Paragraph', icon: 'para' }, { value: 'h1', label: 'Heading 1', icon: 'text' }, { value: 'h2', label: 'Heading 2', icon: 'text' }, { value: 'h3', label: 'Heading 3', icon: 'text' }, { value: 'blockquote', label: 'Quote', icon: 'quote' }])}</div>
          <span class="rsep" aria-hidden="true"></span>
          ${wsIcon('data-cmd="bold" aria-pressed="false"', 'bold', 'Bold (Ctrl+B)')}${wsIcon('data-cmd="italic" aria-pressed="false"', 'italic', 'Italic (Ctrl+I)')}${wsIcon('data-cmd="underline" aria-pressed="false"', 'underline', 'Underline (Ctrl+U)')}
          <span class="rsep" aria-hidden="true"></span>
          ${wsIcon('data-cmd="insertUnorderedList" aria-pressed="false"', 'bullets', 'Bulleted list')}${wsIcon('data-cmd="insertOrderedList" aria-pressed="false"', 'numlist', 'Numbered list')}${wsIcon('data-cmd="link"', 'link', 'Link (Ctrl+K)')}
          <span class="rsep full" aria-hidden="true"></span>
          <span class="full">${wsIcon('data-cmd="removeFormat"', 'clearfmt', 'Clear formatting')}${wsIcon('data-cmd="undo"', 'undo', 'Undo (Ctrl+Z)')}${wsIcon('data-cmd="redo"', 'redo', 'Redo (Ctrl+Y)')}</span>
        </div>
        <form class="linkbox" data-linkbox hidden><label class="field">${icon('link', 's')}<span class="vh">Link address</span><input type="text" inputmode="url" placeholder="https://" autocomplete="off" spellcheck="false"></label>${wsBtn('type="submit"', 'check', 'Add link', 'btn fill sm').replace('type="button" ', '')}${wsBtn('data-link-cancel', 'x', 'Cancel', 'btn text sm')}<p class="pnsub" data-link-msg></p></form>
        <div class="rte" data-rte contenteditable="true" role="textbox" aria-multiline="true" aria-label="Note text" spellcheck="true"></div>
        <div class="rte-starts" data-rte-starts hidden><p class="lbl">${icon('spark', 's')}This note is empty. Start from one of these, or just type.</p><div class="startgrid" data-starts></div></div>
        <footer class="rtefoot"><span data-rte-stats></span><span data-rte-path>Path: note</span><span class="chip ok" data-saved>Not saved yet</span></footer>
        <p class="bundled">${icon('lock', 's')}<span>Bundled editor, nothing loaded from another site. Pasted text keeps only headings, lists, bold, italic, underline, links, quotes, code and tables.</span></p>
      </div>`),
    wsPanel('gcode', 'G-code', 'code', `<div class="pnhead"><strong data-g-title>G-code</strong><span class="chip mute" data-g-chip>0 lines</span><span class="chip acc" data-g-changed hidden>Changed from the default</span><span class="grow"></span>${wsBtn('data-g-undo disabled', 'undo', 'Undo', 'btn text sm')}${wsBtn('data-g-reset', 'history', 'Reset to defaults', 'btn tone sm')}${wsBtn('data-g-clear', 'trash', 'Clear editor', 'btn text sm')}</div>
      <p class="pnsub" data-g-desc></p>
      <div class="gempty" data-g-empty hidden>${icon('info', 's')}<div><strong>This editor is empty</strong><p>The print runs nothing here until you add commands. Pick a starting point below: each one is built only from the printer presets and the pause template, and Undo takes it back.</p></div></div>
      <div class="startgrid" data-g-starts hidden></div>
      <label class="gwrap"><span class="vh">G-code</span><textarea class="gcode" data-gcode spellcheck="false" autocomplete="off" wrap="off" rows="10"></textarea></label>
      <div class="agree" data-g-agree></div>`),
    wsPanel('settings', 'Note settings', 'tune', `<div class="pnhead"><strong>Note settings</strong></div>
      <div class="orow"><span id="ws-save">Save as I type</span><button type="button" class="switch" role="switch" aria-checked="true" aria-labelledby="ws-save" data-save-type><span class="thumb">${icon('check', 's')}</span></button></div>
      <p class="pnsub">Saves two seconds after you stop typing. Ctrl+S saves at once.</p>
      <div class="pfield" data-spell><span class="lbl">Spelling</span>${combo('Spelling', [{ value: 'device', label: 'Your browser language', icon: 'translate' }, { value: 'en-US', label: 'English (United States)', icon: 'translate' }, { value: 'en-GB', label: 'English (United Kingdom)', icon: 'translate' }, { value: 'yue-HK', label: 'Cantonese (Hong Kong)', icon: 'translate' }, { value: 'off', label: 'Off', icon: 'off' }])}</div>
      <div class="pfield"><span class="lbl">Toolbar</span><div class="seg ctl" role="group" aria-label="Toolbar" data-bar><button type="button" data-value="full" aria-pressed="true">${icon('tune', 's')}<span>Full</span></button><button type="button" data-value="minimal" aria-pressed="false">${icon('min', 's')}<span>Minimal</span></button></div></div>
      <div class="pacts">${wsBtn('data-save-now', 'save', 'Save now')}${wsBtn('data-paste-web', 'paste', 'Paste from a web page')}${wsBtn('data-export-html', 'download', 'Export HTML')}${wsBtn('data-export-text', 'download', 'Export text')}${wsBtn('data-note-hist', 'history', 'This note in history', 'btn text')}${wsBtn('data-del-note', 'trash', 'Delete note', 'btn danger')}</div>`),
    wsPanel('history', 'Local history', 'history', `<div class="pnhead"><strong>Local history</strong><span class="grow"></span></div>
      <div data-hist-search>${searchBox('Search history', 'Search history')}</div>
      <ul class="hlist" data-hist-list aria-label="Local history"></ul><p class="pnempty" data-hist-empty hidden></p>`),
    wsPanel('outline', 'Outline', 'list', `<div class="pnhead"><strong>Outline</strong><span class="grow"></span></div>
      <p class="pnsub" data-o-stats></p><ol class="olist" data-outline aria-label="Headings in the note"></ol>`),
  ].join('\n');
  page({
    file: 'workspace.html', title: 'Workspace', active: 'workspace', scripts: ['workspace-core.js', 'workspace.js'],
    desc: 'Notes in a bundled rich text editor, the printer preset G-code editors with starting points for an empty one, and panels that dock, split, float and close. Everything stays in this browser.',
    body: `${head('Workspace', 'Notes, G-code editors and panels you can move anywhere. Everything here stays in this browser.')}
<noscript><p class="note">${icon('info', 's')}<span>The workspace is drawn by JavaScript in your browser, and JavaScript is off.</span></p></noscript>
<div class="wsroot needs-js" data-ws>
  <section class="card wstool" aria-label="Layout">
    <div class="pfield"><span class="lbl">Layout</span><div data-layouts></div></div>
    ${wsBtn('data-save-layout', 'save', 'Save layout', 'btn fill')}${wsBtn('data-del-layout hidden', 'trash', 'Delete layout', 'btn text')}${wsBtn('data-reset-layout', 'history', 'Reset layout', 'btn tone')}
    <div class="pfield grow" data-tab-search><span class="lbl">Find a panel</span>${searchBox('Find a panel. Enter opens the first match', 'Find a panel')}</div>
    <div class="pfield"><span class="lbl">Window</span><div class="seg ctl" role="group" aria-label="Window" data-wide><button type="button" data-value="wide" aria-pressed="true">${icon('desktop', 's')}<span>Wide</span></button><button type="button" data-value="narrow" aria-pressed="false">${icon('phone', 's')}<span>Narrow</span></button></div></div>
    <div class="orow"><span id="ws-targets">Dock targets</span><button type="button" class="switch" role="switch" aria-checked="true" aria-labelledby="ws-targets" data-targets><span class="thumb">${icon('check', 's')}</span></button></div>
    <div class="closed" data-closed hidden><span class="lbl">Closed panels</span><span data-closed-list></span></div>
  </section>
  <p class="vh" role="status" aria-live="polite" data-ws-live></p>
  <div class="ws" data-dock>
    ${wsGroup('left', 'Left')}
    <div class="wssplit" data-split="left" role="separator" aria-orientation="vertical" aria-label="Width of the left side" aria-valuemin="220" aria-valuemax="520" aria-valuenow="300" tabindex="0"></div>
    ${wsGroup('center', 'Centre')}
    <div class="wssplit" data-split="right" role="separator" aria-orientation="vertical" aria-label="Width of the right side" aria-valuemin="240" aria-valuemax="560" aria-valuenow="320" tabindex="0"></div>
    ${wsGroup('right', 'Right')}
    <div class="wssplit h" data-split="bottom" role="separator" aria-orientation="horizontal" aria-label="Height of the bottom" aria-valuemin="140" aria-valuemax="480" aria-valuenow="210" tabindex="0"></div>
    ${wsGroup('bottom', 'Bottom')}
    <div class="wsdrop" aria-hidden="true">
      <span data-drop="left">${icon('dockleft')}<b>Left</b></span><span data-drop="center">${icon('tab')}<b>Centre</b></span><span data-drop="right">${icon('dockright')}<b>Right</b></span><span data-drop="bottom">${icon('dockbottom')}<b>Below</b></span><span data-drop="float">${icon('float')}<b>Float</b></span>
      <p data-drop-say></p>
    </div>
  </div>
  <div class="wsstore" data-store hidden>${wsPanels}</div>
  <dialog class="card dlg" data-save-dlg aria-labelledby="h-save-layout"><form method="dialog">
    <h2 class="ttl2" id="h-save-layout">${icon('save', 's')}Save this layout</h2>
    <label class="field">${icon('dash', 's')}<span class="vh">Layout name</span><input type="text" maxlength="40" placeholder="Layout name" autocomplete="off"></label>
    <p class="pnsub" data-save-msg></p>
    <div class="pacts"><button type="submit" class="btn text" value="cancel">${icon('x', 's')}<span>Cancel</span></button><button type="submit" class="btn fill" value="save">${icon('save', 's')}<span>Save layout</span></button></div>
  </form></dialog>
  <script type="application/json" id="ws-printers">${JSON.stringify(wsPrinters).replace(/</g, '\\u003c')}</script>
</div>`,
  });

  // ---------------------------------------------------------------- 404
  page({
    file: '404.html', title: 'Page not found', active: '', absolute: new URL(SITE_URL).pathname,
    desc: 'This page does not exist on the Bambu Studio Glass website.',
    body: `<section class="card nf">
  <span class="ring" aria-hidden="true"></span><span class="ring" aria-hidden="true" style="animation-delay:.8s"></span>
  <span class="num shake" aria-hidden="true">404</span>
  <h1>This page is not here</h1>
  <p>The address may be mistyped, or the page may have moved. Nothing is broken on your side. Pick a page below, or search the whole website.</p>
  <div class="links">${NAV.map((n, k) => `<a class="btn ${k === 0 ? 'fill' : 'tone'}" href="${new URL(SITE_URL).pathname}${n.file}">${icon(n.icon, 's')}${n.label}</a>`).join('')}</div>
  <button type="button" class="btn text needs-js" data-open-palette>${icon('search', 's')}Search this website</button>
</section>`,
  });

  // ---------------------------------------------------------------- search index
  const index = [
    ...NAV.map((n) => ({ t: n.label, k: 'Page', u: n.file, i: n.icon })),
    { t: 'Activity: notifications and history of your changes', k: 'Page', u: 'activity.html', i: 'bell', x: 'notification centre history restore export import bulk select prune label' },
    { t: 'Workspace: notes, G-code editors and panels', k: 'Page', u: 'workspace.html', i: 'dash', x: 'rich text editor notes bold heading paste dock tabs split float layout panels gcode g-code start end layer change pause timelapse empty editor starting point reset defaults' },
    { t: 'PDF edition of the docs for phones', k: 'Download', u: 'docs.html#pdf', i: 'pdf', x: 'pdf offline phone mobile docs features print bookmarks contents' },
    { t: 'Language: English, Cantonese or both', k: 'Setting', u: 'settings.html#language', i: 'translate', x: 'cantonese both bilingual playful level emoji', s: 1 },
    { t: 'Your own words file', k: 'Setting', u: 'settings.html#words', i: 'edit', x: 'words file json vocabulary replace wording', s: 1 },
    { t: 'School mode', k: 'Setting', u: 'settings.html#school', i: 'school', x: 'english only pin password rename' },
    { t: 'Narrator: read messages aloud', k: 'Setting', u: 'settings.html#narrator', i: 'voice', x: 'speech voice speak rate pitch' },
    { t: 'Settings on a schedule', k: 'Setting', u: 'settings.html#schedule', i: 'calendar', x: 'rule time dark theme night days' },
    { t: 'Focus modes', k: 'Setting', u: 'settings.html#focus', i: 'focusmode', x: 'focus low stimulation time awareness one thing momentum adhd' },
    { t: 'Clean-up reminder and quiet hours', k: 'Setting', u: 'settings.html#surprises', i: 'bell', x: 'reminder mess quiet hours' },
    { t: 'Dim sum surprise', k: 'Setting', u: 'settings.html#surprises', i: 'spark', x: 'dim sum dish photo surprise', s: 1 },
    { t: 'Base64: encode and decode text and files', k: 'Tool', u: 'tools.html#base64', i: 'binary', x: 'base64 data url mime url-safe decode encode file' },
    { t: 'One-time codes (authenticator)', k: 'Tool', u: 'tools.html#authenticator', i: 'key', x: 'totp otp authenticator two-factor code otpauth' },
    { t: 'File converter: pictures, tables, STL models, ZIP, GZIP, hex', k: 'Tool', u: 'tools.html#converter', i: 'convert', x: 'convert converter png jpeg webp svg csv tsv json markdown stl zip 3mf gzip hex binary utf-16 latin-1' },
    { t: 'Base64 history: undo, save as JSON or ZIP', k: 'Tool', u: 'tools.html#base64', i: 'history', x: 'base64 history undo export json zip' },
    ...shots.map((s) => ({ t: s.title, k: 'Screen', u: s.page, i: 'eye', x: `${s.surface} ${s.meta}` })),
    ...articles.flatMap((a) => [{ t: a.title, k: 'Article', u: a.file, i: 'book', x: a.cover }, ...a.headings.map((h) => ({ t: `${a.title}: ${h.text}`, k: 'Article', u: `${a.file}#${h.id}`, i: 'book' }))]),
    ...feats.map((f) => ({ t: f.title, k: `Feature, ${STATES[f.state].label.toLowerCase()}`, u: f.file, i: STATES[f.state].icon, x: `${f.groupTitle} ${f.sum}`, ...(SCHOOL_OFF.has(f.id) ? { s: 1 } : {}) })),
    ...roadmap.sections.flatMap((s) => s.items.map((i) => ({ t: cut(plain(i.text)), k: i.done ? 'Roadmap, built' : 'Roadmap, not done', u: 'roadmap.html', i: i.done ? 'okcircle' : 'circle', x: plain(s.title) }))),
    ...stages.map((s) => ({ t: cut(`Stage ${s.n}: ${s.title}`), k: 'Move map', u: 'move-map.html', i: 'branch', x: s.sizeWord })),
  ];

  // ---------------------------------------------------------------- write
  await rm(out, { recursive: true, force: true });
  await mkdir(join(out, 'docs'), { recursive: true });
  await mkdir(join(out, 'features'), { recursive: true });
  await mkdir(join(out, 'screens'), { recursive: true });
  await mkdir(join(out, 'boards'), { recursive: true });
  await mkdir(join(out, 'img', 'boards'), { recursive: true });
  await mkdir(join(out, 'img'), { recursive: true });
  const css = await readFile(join(here, 'src', 'site.css'), 'utf8');
  const js = await readFile(join(here, 'src', 'site.js'), 'utf8');
  const toolsJs = await readFile(join(here, 'src', 'tools.js'), 'utf8');
  const prefsJs = await readFile(join(here, 'src', 'prefs.js'), 'utf8');
  const prefsCoreJs = await readFile(join(here, 'src', 'prefs-core.js'), 'utf8');
  const recordJs = await readFile(join(here, 'src', 'record.js'), 'utf8');
  const activityJs = await readFile(join(here, 'src', 'activity.js'), 'utf8');
  const exportsJs = await readFile(join(here, 'src', 'exports-core.js'), 'utf8');
  const convertJs = await readFile(join(here, 'src', 'convert-core.js'), 'utf8');
  const controlsJs = await readFile(join(here, 'src', 'controls.js'), 'utf8');
  const controlsCoreJs = await readFile(join(here, 'src', 'controls-core.js'), 'utf8');
  const qrCoreJs = await readFile(join(here, 'src', 'qr-core.js'), 'utf8');
  const qrReadJs = await readFile(join(here, 'src', 'qr-read.js'), 'utf8');
  const typesJs = await readFile(join(here, 'src', 'types-core.js'), 'utf8');
  const drawJs = await readFile(join(here, 'src', 'draw-core.js'), 'utf8');
  const webappJs = await readFile(join(here, 'src', 'webapp-core.js'), 'utf8');
  const requestsJs = await readFile(join(here, 'src', 'requests-core.js'), 'utf8');
  const installerJs = await readFile(join(here, 'src', 'installer-core.js'), 'utf8');
  const modelfileJs = await readFile(join(here, 'src', 'modelfile-core.js'), 'utf8');
  const buildplanJs = await readFile(join(here, 'src', 'buildplan-core.js'), 'utf8');
  const depsJs = await readFile(join(here, 'src', 'deps-core.js'), 'utf8');
  const iconCoreJs = await readFile(join(here, 'src', 'icon-core.js'), 'utf8');
  const statusOutJs = await readFile(join(here, 'src', 'statusout-core.js'), 'utf8');
  const displayJs = await readFile(join(here, 'src', 'display-core.js'), 'utf8');
  const queueJs = await readFile(join(here, 'src', 'queue-core.js'), 'utf8');
  const saveDirJs = await readFile(join(here, 'src', 'savedir-core.js'), 'utf8');
  const secKeyJs = await readFile(join(here, 'src', 'seckey-core.js'), 'utf8');
  const wordLockJs = await readFile(join(here, 'src', 'wordlock-core.js'), 'utf8');
  const boardJs = await readFile(join(here, 'src', 'board.js'), 'utf8');
  const mirrorCoreJs = await readFile(join(here, 'src', 'mirror-core.js'), 'utf8');
  const mirrorJs = await readFile(join(here, 'src', 'mirror.js'), 'utf8');
  const recordsJs = await readFile(join(here, 'src', 'records.js'), 'utf8');
  const mcCoreJs = await readFile(join(here, 'src', 'mc-core.js'), 'utf8');
  const mcJs = await readFile(join(here, 'src', 'mc.js'), 'utf8');
  const vdCoreJs = await readFile(join(here, 'src', 'vdisk-core.js'), 'utf8');
  const vdJs = await readFile(join(here, 'src', 'vdisk.js'), 'utf8');
  const tvCoreJs = await readFile(join(here, 'src', 'testvm-core.js'), 'utf8');
  const rqCoreJs = await readFile(join(here, 'src', 'rqpack-core.js'), 'utf8');
  const rqJs = await readFile(join(here, 'src', 'rqpack.js'), 'utf8');
  const exCoreJs = await readFile(join(here, 'src', 'ext-core.js'), 'utf8');
  const exJs = await readFile(join(here, 'src', 'ext.js'), 'utf8');
  const owCoreJs = await readFile(join(here, 'src', 'owner-core.js'), 'utf8');
  const owJs = await readFile(join(here, 'src', 'owner.js'), 'utf8');
  const pcCoreJs = await readFile(join(here, 'src', 'pathcmd-core.js'), 'utf8');
  const pcJs = await readFile(join(here, 'src', 'pathcmd.js'), 'utf8');
  const sqCoreJs = await readFile(join(here, 'src', 'sqrl-core.js'), 'utf8');
  const sqJs = await readFile(join(here, 'src', 'sqrl.js'), 'utf8');
  const ssCoreJs = await readFile(join(here, 'src', 'selfsign-core.js'), 'utf8');
  const ssJs = await readFile(join(here, 'src', 'selfsign.js'), 'utf8');
  const rnCoreJs = await readFile(join(here, 'src', 'runners-core.js'), 'utf8');
  const rnJs = await readFile(join(here, 'src', 'runners.js'), 'utf8');
  const ebCoreJs = await readFile(join(here, 'src', 'encbuild-core.js'), 'utf8');
  const ebJs = await readFile(join(here, 'src', 'encbuild.js'), 'utf8');
  const lrCoreJs = await readFile(join(here, 'src', 'localrel-core.js'), 'utf8');
  const lrJs = await readFile(join(here, 'src', 'localrel.js'), 'utf8');
  const fgCoreJs = await readFile(join(here, 'src', 'forge-core.js'), 'utf8');
  const fgJs = await readFile(join(here, 'src', 'forge.js'), 'utf8');
  const bnCoreJs = await readFile(join(here, 'src', 'bundle-core.js'), 'utf8');
  const bnJs = await readFile(join(here, 'src', 'bundle.js'), 'utf8');
  const paCoreJs = await readFile(join(here, 'src', 'privapp-core.js'), 'utf8');
  const paJs = await readFile(join(here, 'src', 'privapp.js'), 'utf8');
  const rbCoreJs = await readFile(join(here, 'src', 'banner-core.js'), 'utf8');
  const rbJs = await readFile(join(here, 'src', 'banner.js'), 'utf8');
  const pmCoreJs = await readFile(join(here, 'src', 'projmem-core.js'), 'utf8');
  const pmJs = await readFile(join(here, 'src', 'projmem.js'), 'utf8');
  const jlCoreJs = await readFile(join(here, 'src', 'joblabel-core.js'), 'utf8');
  const jlJs = await readFile(join(here, 'src', 'joblabel.js'), 'utf8');
  const rcCoreJs = await readFile(join(here, 'src', 'rbxcat-core.js'), 'utf8');
  const rcJs = await readFile(join(here, 'src', 'rbxcat.js'), 'utf8');
  const rrCoreJs = await readFile(join(here, 'src', 'rbxreal-core.js'), 'utf8');
  const rrJs = await readFile(join(here, 'src', 'rbxreal.js'), 'utf8');
  const tvJs = await readFile(join(here, 'src', 'testvm.js'), 'utf8');
  const profileCoreJs = await readFile(join(here, 'src', 'profile-core.js'), 'utf8');
  const profileJs = await readFile(join(here, 'src', 'profile.js'), 'utf8');
  const workflowsJs = await readFile(join(here, 'src', 'workflows-core.js'), 'utf8');
  const drumJs = await readFile(join(here, 'src', 'drumroll.js'), 'utf8');
  const wsCoreJs = await readFile(join(here, 'src', 'workspace-core.js'), 'utf8');
  const wsJs = await readFile(join(here, 'src', 'workspace.js'), 'utf8');
  const yue = JSON.parse(await readFile(join(here, 'src', 'yue.json'), 'utf8'));
  // Dim sum photos: fetched at build time from the public catalogue's own release assets into
  // site/.cache/dimsum (see fetch-dimsum.mjs). Never committed, never made up.
  const dimCache = join(here, '.cache', 'dimsum.json');
  let dimsum = { dishes: [], names: [], note: 'The dim sum fetch did not run for this build.' };
  if (existsSync(dimCache)) {
    try {
      const d = JSON.parse(await readFile(dimCache, 'utf8'));
      const dishes = [];
      await mkdir(join(out, 'img', 'dimsum'), { recursive: true });
      for (const x of d.dishes || []) {
        if (!/^[A-Za-z0-9._-]+\.(?:jpe?g|png|webp)$/.test(x.file || '') || !existsSync(join(here, '.cache', 'dimsum', x.file)) || !PHOTO.test(`([photo](${x.url}))`)) continue;
        await cp(join(here, '.cache', 'dimsum', x.file), join(out, 'img', 'dimsum', x.file));
        dishes.push({ en: String(x.en || ''), zh: String(x.zh || ''), file: x.file, url: x.url, alt: String(x.alt || x.en || ''), altYue: String(x.altYue || x.zh || '') });
      }
      dimsum = { dishes, names: (d.missing || []).map((m) => ({ en: String(m.en || ''), zh: String(m.zh || '') })), source: d.source || '', revision: d.revision || null, fetchedAt: d.fetchedAt || null };
    } catch (e) { dimsum.note = `The dim sum cache could not be read: ${e.message}`; }
  }
  for (const c of release.history || []) {
    if (!dimsum.dishes.some((d) => d.en === (c.codeName || '').split(' · ')[0]) && c.codeName && c.codeName.includes(' · ')) {
      const [en, zh] = c.codeName.split(' · ');
      if (!dimsum.names.some((n) => n.en === en)) dimsum.names.push({ en, zh });
    }
  }
  // Read offline: the files the website's keeper (sw.js) keeps once asked to in Settings. Pages
  // of single screens and every picture are left out; they are most of the website's weight.
  const offlineJs = await readFile(join(here, 'src', 'offline.js'), 'utf8');
  const listsJs = await readFile(join(here, 'src', 'lists.js'), 'utf8');
  const liveJs = await readFile(join(here, 'src', 'livechart.js'), 'utf8');
  const fontFiles = (await readdir(join(here, 'fonts'))).filter((f) => f.endsWith('.woff2')).map((f) => `fonts/${f}`);
  const assetTexts = { 'site.css': css, 'site.js': js, 'tools.js': toolsJs, 'prefs-core.js': prefsCoreJs, 'prefs.js': prefsJs, 'record.js': recordJs, 'activity.js': activityJs, 'exports-core.js': exportsJs, 'convert-core.js': convertJs, 'controls-core.js': controlsCoreJs, 'qr-core.js': qrCoreJs, 'qr-read.js': qrReadJs, 'types-core.js': typesJs, 'draw-core.js': drawJs, 'webapp-core.js': webappJs, 'requests-core.js': requestsJs, 'installer-core.js': installerJs, 'modelfile-core.js': modelfileJs, 'buildplan-core.js': buildplanJs, 'deps-core.js': depsJs, 'icon-core.js': iconCoreJs, 'statusout-core.js': statusOutJs, 'display-core.js': displayJs, 'queue-core.js': queueJs, 'savedir-core.js': saveDirJs, 'seckey-core.js': secKeyJs, 'wordlock-core.js': wordLockJs, 'board.js': boardJs, 'mirror-core.js': mirrorCoreJs, 'mirror.js': mirrorJs, 'records.js': recordsJs, 'mc-core.js': mcCoreJs, 'mc.js': mcJs, 'vdisk-core.js': vdCoreJs, 'vdisk.js': vdJs, 'testvm-core.js': tvCoreJs, 'testvm.js': tvJs, 'rqpack-core.js': rqCoreJs, 'rqpack.js': rqJs, 'ext-core.js': exCoreJs, 'ext.js': exJs, 'owner-core.js': owCoreJs, 'owner.js': owJs, 'pathcmd-core.js': pcCoreJs, 'pathcmd.js': pcJs, 'sqrl-core.js': sqCoreJs, 'sqrl.js': sqJs, 'selfsign-core.js': ssCoreJs, 'selfsign.js': ssJs, 'runners-core.js': rnCoreJs, 'runners.js': rnJs, 'encbuild-core.js': ebCoreJs, 'encbuild.js': ebJs, 'localrel-core.js': lrCoreJs, 'localrel.js': lrJs, 'forge-core.js': fgCoreJs, 'forge.js': fgJs, 'bundle-core.js': bnCoreJs, 'bundle.js': bnJs, 'privapp-core.js': paCoreJs, 'privapp.js': paJs, 'banner-core.js': rbCoreJs, 'banner.js': rbJs, 'projmem-core.js': pmCoreJs, 'projmem.js': pmJs, 'joblabel-core.js': jlCoreJs, 'joblabel.js': jlJs, 'rbxcat-core.js': rcCoreJs, 'rbxcat.js': rcJs, 'rbxreal-core.js': rrCoreJs, 'rbxreal.js': rrJs, 'profile-core.js': profileCoreJs, 'profile.js': profileJs, 'workflows-core.js': workflowsJs, 'controls.js': controlsJs, 'drumroll.js': drumJs, 'workspace-core.js': wsCoreJs, 'workspace.js': wsJs, 'offline.js': offlineJs, 'lists.js': listsJs, 'livechart.js': liveJs };
  // Words behind a lock: the words every signed-out page uses, so the browser can tell which of a
  // person's own words are only theirs (src/wordlock-core.js reads it). Visible text only.
  const wlBox = { btoa, atob, TextEncoder };
  vm.runInNewContext(wordLockJs, wlBox);
  const pageText = (html) => {
    const m = /<main[^>]*>([\s\S]*)<\/main>/.exec(html);
    return (m ? m[1] : html).replace(/<(script|style|svg|template)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ');
  };
  const publicPages = pages.filter((p) => p.file !== '404.html').map((p) => ({ file: p.file, title: (/<title>([^<]*)<\/title>/.exec(p.html) || [, p.file])[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'"), text: pageText(p.html) })).map((p) => Object.assign(p, { title: p.title.replace(/ · Bambu Studio Glass$/, '') }));
  publicPages.push({ file: 'words.js', title: 'Cantonese and playful wording', text: [...Object.values(yue.yue || {}), ...Object.values(yue.voice || {}).flatMap((v) => [...(v.en || []), ...(v.yue || [])])].join(' ') });
  const publicWords = wlBox.BSG_WORDLOCK.encodePublic(publicPages);
  const publicWordsJs = `window.BSG_PUBLIC=${JSON.stringify(publicWords)};\n`;
  const keptPages = pages.filter((p) => !p.file.startsWith('screens/') && !p.file.startsWith('boards/') && p.file !== '404.html');
  const OFFLINE_KEEP = [...keptPages.map((p) => p.file), ...Object.keys(assetTexts), 'public-words.js', 'words.js', 'icons.js', 'search-index.js', 'favicon.svg', ...fontFiles, PDF_FILE, `editions/${ED_MD}`, `editions/${ED_HTML}`];
  let OFFLINE_BYTES = pdf.bytes.length + keptPages.reduce((n, p) => n + Buffer.byteLength(p.html), 0) + Object.values(assetTexts).reduce((n, t) => n + Buffer.byteLength(t), 0) + 600000;
  for (const f of fontFiles) OFFLINE_BYTES += (await stat(join(here, f))).size;
  for (const p of pages) if (p.html.includes('__OFFLINE_FILES__')) p.html = p.html.replace('__OFFLINE_FILES__', String(OFFLINE_KEEP.length)).replace('__OFFLINE_MB__', (OFFLINE_BYTES / 1048576).toFixed(1));
  const swJs = (await readFile(join(here, 'src', 'offline-sw.js'), 'utf8')).replace("'__VERSION__'", JSON.stringify(buildId)).replace('__KEEP__', JSON.stringify(OFFLINE_KEEP));
  const files = [
    ['site.css', css, 'css'],
    ['site.js', js, 'js'],
    ['tools.js', toolsJs, 'js'],
    ['prefs-core.js', prefsCoreJs, 'js'],
    ['prefs.js', prefsJs, 'js'],
    ['record.js', recordJs, 'js'],
    ['activity.js', activityJs, 'js'],
    ['exports-core.js', exportsJs, 'js'],
    ['convert-core.js', convertJs, 'js'],
    ['controls-core.js', controlsCoreJs, 'js'],
    ['qr-core.js', qrCoreJs, 'js'],
    ['qr-read.js', qrReadJs, 'js'],
    ['types-core.js', typesJs, 'js'],
    ['draw-core.js', drawJs, 'js'],
    ['webapp-core.js', webappJs, 'js'],
    ['requests-core.js', requestsJs, 'js'],
    ['installer-core.js', installerJs, 'js'],
    ['modelfile-core.js', modelfileJs, 'js'],
    ['buildplan-core.js', buildplanJs, 'js'],
    ['deps-core.js', depsJs, 'js'],
    ['icon-core.js', iconCoreJs, 'js'],
    ['statusout-core.js', statusOutJs, 'js'],
    ['display-core.js', displayJs, 'js'],
    ['queue-core.js', queueJs, 'js'],
    ['savedir-core.js', saveDirJs, 'js'],
    ['seckey-core.js', secKeyJs, 'js'],
    ['wordlock-core.js', wordLockJs, 'js'],
    ['board.js', boardJs, 'js'],
    ['mirror-core.js', mirrorCoreJs, 'js'],
    ['mirror.js', mirrorJs, 'js'],
    ['records.js', recordsJs, 'js'],
    ['mc-core.js', mcCoreJs, 'js'],
    ['mc.js', mcJs, 'js'],
    ['vdisk-core.js', vdCoreJs, 'js'],
    ['vdisk.js', vdJs, 'js'],
    ['testvm-core.js', tvCoreJs, 'js'],
    ['testvm.js', tvJs, 'js'],
    ['rqpack-core.js', rqCoreJs, 'js'],
    ['rqpack.js', rqJs, 'js'],
    ['ext-core.js', exCoreJs, 'js'],
    ['ext.js', exJs, 'js'],
    ['owner-core.js', owCoreJs, 'js'],
    ['owner.js', owJs, 'js'],
    ['pathcmd-core.js', pcCoreJs, 'js'],
    ['pathcmd.js', pcJs, 'js'],
    ['sqrl-core.js', sqCoreJs, 'js'],
    ['sqrl.js', sqJs, 'js'],
    ['selfsign-core.js', ssCoreJs, 'js'],
    ['selfsign.js', ssJs, 'js'],
    ['runners-core.js', rnCoreJs, 'js'],
    ['runners.js', rnJs, 'js'],
    ['encbuild-core.js', ebCoreJs, 'js'],
    ['encbuild.js', ebJs, 'js'],
    ['localrel-core.js', lrCoreJs, 'js'],
    ['localrel.js', lrJs, 'js'],
    ['forge-core.js', fgCoreJs, 'js'],
    ['forge.js', fgJs, 'js'],
    ['bundle-core.js', bnCoreJs, 'js'],
    ['bundle.js', bnJs, 'js'],
    ['privapp-core.js', paCoreJs, 'js'],
    ['privapp.js', paJs, 'js'],
    ['banner-core.js', rbCoreJs, 'js'],
    ['banner.js', rbJs, 'js'],
    ['projmem-core.js', pmCoreJs, 'js'],
    ['projmem.js', pmJs, 'js'],
    ['joblabel-core.js', jlCoreJs, 'js'],
    ['joblabel.js', jlJs, 'js'],
    ['rbxcat-core.js', rcCoreJs, 'js'],
    ['rbxcat.js', rcJs, 'js'],
    ['rbxreal-core.js', rrCoreJs, 'js'],
    ['rbxreal.js', rrJs, 'js'],
    ['profile-core.js', profileCoreJs, 'js'],
    ['profile.js', profileJs, 'js'],
    ['public-words.js', publicWordsJs, 'js'],
    ['workflows-core.js', workflowsJs, 'js'],
    ['controls.js', controlsJs, 'js'],
    ['drumroll.js', drumJs, 'js'],
    ['workspace-core.js', wsCoreJs, 'js'],
    ['workspace.js', wsJs, 'js'],
    ['offline.js', offlineJs, 'js'],
    ['lists.js', listsJs, 'js'],
    ['livechart.js', liveJs, 'js'],
    ['sw.js', swJs, 'js'],
    ['words.js', `window.BSG_WORDS=${JSON.stringify(yue)};\nwindow.BSG_DIMSUM=${JSON.stringify(dimsum)};\n`, 'js'],
    ['icons.js', `window.BSG_ICONS=${JSON.stringify(Object.fromEntries([...new Set([...(js + toolsJs + prefsJs + activityJs + exportsJs + controlsJs + drumJs + wsJs + profileJs + boardJs + mirrorJs + recordsJs + mcJs + vdJs + tvJs + rqJs + exJs + owJs + pcJs + sqJs + ssJs + rnJs + ebJs + lrJs + fgJs + bnJs + paJs + rbJs + pmJs + jlJs + rcJs + rrJs).matchAll(/\bicon\('([a-z0-9]+)'/g)].map((m) => m[1]).concat(JS_ICONS))].map((k) => { if (!icons[k]) throw new Error(`site.js draws an icon that icons.json lacks: ${k}`); return [k, icons[k]]; })))};\n`, 'js'],
    ['search-index.js', `window.BSG_INDEX=${JSON.stringify(index)};\n`, 'js'],
    ['favicon.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1fa84f"/><stop offset="1" stop-color="#0aa6a6"/></linearGradient></defs><rect width="64" height="64" rx="18" fill="url(#g)"/><path d="M18 40l14 8 14-8M18 32l14 8 14-8M32 16l14 8-14 8-14-8z" fill="none" stroke="#fff" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/></svg>\n', 'svg'],
    ['.nojekyll', '', 'txt'],
    ['robots.txt', `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}sitemap.xml\n`, 'txt'],
    ['sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.filter((p) => p.file !== '404.html').map((p) => `  <url><loc>${SITE_URL}${p.file === 'index.html' ? '' : p.file}</loc></url>`).join('\n')}\n</urlset>\n`, 'txt'],
    [STATUS_FILE, statusText, 'txt'],
    ['build.json', JSON.stringify({ version, builtAt, commit, release: { state: release.state, tag: release.tag || null }, pages: pages.map((p) => p.file) }, null, 2) + '\n', 'txt'],
    ...pages.map((p) => [p.file, p.html, 'html']),
  ];
  const problems = [];
  for (const [name, text, kind] of files) {
    for (const hit of externalLoads(text, kind)) problems.push(`${name}: ${hit}`);
    await writeFile(join(out, name), text);
  }
  if (problems.length) throw new Error('The website would load from another site or call out:\n' + problems.join('\n'));
  await cp(join(here, 'fonts'), join(out, 'fonts'), { recursive: true });
  await cp(join(here, 'src', 'LICENSE-material-symbols.txt'), join(out, 'LICENSE-material-symbols.txt'));
  await writeFile(join(out, PDF_FILE), pdf.bytes);
  await writeFile(join(out, WIKI_FILE), wikiZip);
  await mkdir(join(out, 'editions'), { recursive: true });
  await writeFile(join(out, 'editions', ED_MD), editions.md);
  await writeFile(join(out, 'editions', ED_HTML), editions.html);
  await mkdir(join(out, 'api'), { recursive: true });
  await writeFile(join(out, 'api', API_FILE), collectionText());
  for (const s of shots) {
    await mkdir(dirname(join(out, 'img', s.file)), { recursive: true });
    await cp(join(shotsDir, s.file), join(out, 'img', s.file));
    if (s.tpng) {
      const destination = join(out, 'img', s.thumb);
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, s.tpng);
    }
  }
  // The app's icon: its PNG sizes, the icon file, and each frame of the icon file on its own.
  await mkdir(join(out, 'img', 'brand'), { recursive: true });
  for (const n of IC.PNG_SIZES) { const f = join(repo, 'app', 'ui', 'brand', `glass-${n}.png`); if (existsSync(f)) await cp(f, join(out, 'img', 'brand', `glass-${n}.png`)); }
  if (existsSync(icIcoPath)) await cp(icIcoPath, join(out, 'img', 'brand', 'glass.ico'));
  for (const f of icFrames) if (f.png) await writeFile(join(out, 'img', 'brand', `ico-${f.size}.png`), f.bytes);
  for (const it of parity.items) await cp(join(repo, 'docs', 'boards', it.picture), join(out, 'img', 'boards', it.picture));
  if (recording) {
    await mkdir(join(out, 'img', 'recording'), { recursive: true });
    for (const f of [recording.file, recording.poster]) await cp(join(recording.dir, f), join(out, 'img', 'recording', f));
  }
  // every local link and picture must point at a file that exists
  const missing = [];
  for (const p of pages) {
    const dir = posix.dirname(p.file);
    for (const m of p.html.matchAll(/\b(?:href|src)="([^"#]+)(?:#[^"]*)?"/g)) {
      const to = m[1].replace(/\?v=[A-Za-z0-9]+$/, '');
      if (/^[a-z][a-z0-9+.-]*:/i.test(to)) continue;
      const sitePath = new URL(SITE_URL).pathname;
      if (to.startsWith('/') && !to.startsWith(sitePath)) { missing.push(`${p.file} links to ${to}, which is outside the website`); continue; }
      const file = to.startsWith('/') ? to.slice(sitePath.length) : posix.normalize(posix.join(dir === '.' ? '' : dir, to));
      if (!existsSync(join(out, file))) missing.push(`${p.file} links to ${to}, which is not in the build`);
    }
  }
  if (missing.length) throw new Error(missing.join('\n'));
  let total = 0;
  const walk = async (d) => { for (const e of await readdir(d, { withFileTypes: true })) { if (e.isDirectory()) await walk(join(d, e.name)); else total += (await stat(join(d, e.name))).size; } };
  await walk(out);
  return { out, pages: pages.map((p) => p.file), roadmap, stages, features: { total: feats.length, ...tally }, articles: articles.map((a) => a.slug), shots: shots.length, release: release.state, version, commit, builtAt, bytes: total };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = await build();
  console.log(`website built: ${r.pages.length} pages, ${r.features.total} features (${r.features.here} work here), ${r.shots} captures, roadmap ${r.roadmap.done} of ${r.roadmap.total}, release ${r.release}, ${Math.round(r.bytes / 1024)} KB in ${r.out}`);
}
