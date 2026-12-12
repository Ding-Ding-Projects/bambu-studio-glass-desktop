// Help, What is new and Notes: the articles in docs/ carried inside the app, the changelog of
// every release made from the repository's own history, and release notes read from the
// project's public GitHub releases when you ask for them.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const REPO = 'Ding-Ding-Projects/bambu-studio-glass-desktop';

// Which documents Help carries, and the group each goes under. The packaged app's
// extraResources filter in package.json lists the same paths; a test checks the two agree.
const SOURCES = [
  { path: 'README.md', group: 'Start here' },
  { path: 'app-features.md', group: 'In this app' },
  { path: 'interface', group: 'Screens' },
  { path: 'printers', group: 'Printers' },
  { path: 'slicing', group: 'Slicing' },
  { path: 'bambu-account', group: 'Bambu account' },
  { path: 'building', group: 'Building' },
  { path: 'features', group: 'Features' },
];
const MAX_BYTES = 400 * 1024;

// The words of a heading or a paragraph, without the Markdown marks.
const plain = (s) => String(s).replace(/`([^`]*)`/g, '$1').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\s+/g, ' ').trim();

function summaryOf(text) {
  const lines = text.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/);
  let title = '';
  for (const line of lines) {
    const t = line.trim();
    if (!title) { const m = /^#\s+(.+)/.exec(t); if (m) { title = plain(m[1]); continue; } }
    if (!t || /^(#|!\[|\||```|- |\* |\d+\.\s|>)/.test(t)) continue;
    const p = plain(t);
    if (p) return { title, sub: p.length > 140 ? `${p.slice(0, 137).replace(/\s+\S*$/, '')}...` : p };
  }
  return { title, sub: '' };
}

// Every Markdown file Help carries under one root (docs/ in a checkout, resources/help when packaged).
function listArticles(root) {
  const out = [];
  for (const s of SOURCES) {
    const full = path.join(root, s.path);
    let files = [];
    try {
      const st = fs.statSync(full);
      if (st.isFile()) files = [s.path];
      else files = fs.readdirSync(full).filter((f) => f.endsWith('.md')).sort().map((f) => `${s.path}/${f}`);
    } catch { continue; }
    for (const rel of files) {
      let text;
      try { const st = fs.statSync(path.join(root, rel)); if (!st.isFile() || st.size > MAX_BYTES) continue; text = fs.readFileSync(path.join(root, rel), 'utf8'); } catch { continue; }
      const { title, sub } = summaryOf(text);
      // A folder's README is that folder's first article.
      const readme = /\/README\.md$/.test(rel);
      out.push({ id: rel, group: s.group, title: title || rel, sub, first: readme, words: text.split(/\s+/).filter(Boolean).length });
    }
  }
  return out;
}

function readArticle(root, id) {
  const ok = listArticles(root).find((a) => a.id === id);
  if (!ok) return null;
  return { ...ok, text: fs.readFileSync(path.join(root, id), 'utf8') };
}

// ---------- The changelog, from the repository's history ----------
const KINDS = [
  ['Website', /^(Website|Site)\b/i],
  ['Engine', /^(Engine|Slicer|Full engine)\b/i],
  ['Door monitor', /^Door monitor\b/i],
  ['Design', /^(Boards?|Design|Draw|Map|Move map|Screen map)\b/i],
  ['Build', /^(Build|Release|Installer|CI|Workflow)\b/i],
  ['Records', /^(Docs?|HANDOFF|ROADMAP|README|Records?)\b/i],
  ['Fix', /^(Fix|Fixes|Fixed)\b/i],
];
const kindOf = (subject) => (KINDS.find(([, re]) => re.test(subject)) || ['App'])[0];
const verOf = (tag) => { const m = /^v?(\d+\.\d+\.\d+)/.exec(tag); return m ? m[1] : tag; };

// Lines of `git log --reverse --format=%H%x1f%cI%x1f%s%x1f%D`, oldest first, made into releases:
// each tag closes a release holding the commits since the one before. Commits after the newest
// tag are listed as not released yet.
function changelogFrom(log, { builtAt = null, commit = null } = {}) {
  const versions = [];
  let open = [];
  for (const line of String(log).split('\n')) {
    if (!line.trim()) continue;
    const [sha, date, subject = '', refs = ''] = line.split('\x1f');
    if (!/^[0-9a-f]{40}$/.test(sha)) continue;
    open.push({ sha, short: sha.slice(0, 7), date, text: subject.slice(0, 300), cat: kindOf(subject) });
    const tags = refs.split(',').map((r) => r.trim()).filter((r) => r.startsWith('tag: ')).map((r) => r.slice(5)).filter((t) => /^v\d/.test(t));
    if (tags.length) {
      const tag = tags.sort().pop();
      versions.push({ ver: verOf(tag), tag, date, sha, entries: open.reverse() });
      open = [];
    }
  }
  if (open.length) versions.push({ ver: 'Not released yet', tag: null, date: open[open.length - 1].date, sha: open[open.length - 1].sha, entries: open.reverse(), unreleased: true });
  versions.reverse();
  return { builtAt, commit, repo: REPO, versions };
}

function gitLog(repoRoot) {
  return new Promise((resolve) => {
    execFile('git', ['-C', repoRoot, 'log', '--reverse', '--format=%H%x1f%cI%x1f%s%x1f%D', '-n', '3000'], { maxBuffer: 16 * 1024 * 1024, timeout: 15000 }, (err, stdout) => resolve(err ? null : stdout));
  });
}

// ---------- Release notes, read from GitHub only when asked ----------
async function fetchNotes(fetchFn, repo = REPO) {
  const res = await fetchFn(`https://api.github.com/repos/${repo}/releases?per_page=20`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'bambu-studio-glass' } });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const list = await res.json();
  if (!Array.isArray(list)) throw new Error('GitHub sent something other than a list of releases');
  return list.slice(0, 20).map((r) => ({
    id: String(r.tag_name || r.id).slice(0, 80),
    title: String(r.name || r.tag_name || 'Release').slice(0, 200),
    kind: r.prerelease ? 'Pre-release notes' : 'Release notes',
    by: r.author && r.author.login ? String(r.author.login).slice(0, 60) : 'GitHub',
    date: r.published_at || r.created_at || null,
    body: String(r.body || '').slice(0, 200000),
  }));
}

function registerHelpIpc({ ipcMain, app, net, pkg }) {
  const packagedRoot = () => path.join(process.resourcesPath || '', 'help');
  const repoRoot = path.join(__dirname, '..');
  const docsRoot = () => (app.isPackaged ? packagedRoot() : path.join(repoRoot, 'docs'));
  const notesFile = () => path.join(app.getPath('userData'), 'release-notes.json');
  let changelog = null;

  ipcMain.handle('help:list', () => listArticles(docsRoot()));
  ipcMain.handle('help:get', (_e, id) => (typeof id === 'string' && id.length < 300 ? readArticle(docsRoot(), id) : null));
  async function loadChangelog() {
    if (changelog) return changelog;
    if (app.isPackaged) {
      try { changelog = JSON.parse(fs.readFileSync(path.join(process.resourcesPath, 'changelog.json'), 'utf8')); } catch { changelog = { versions: [], error: 'This copy of the app carries no changelog.' }; }
    } else {
      const log = await gitLog(repoRoot);
      changelog = log ? changelogFrom(log) : { versions: [], error: 'The repository history could not be read.' };
    }
    return changelog;
  }
  ipcMain.handle('help:changelog', () => loadChangelog());
  // What this copy is: its version, and when it was built (packaged) or its newest commit (a checkout).
  ipcMain.handle('help:about', async () => {
    const c = await loadChangelog();
    const newest = (c.versions || [])[0] || null;
    return {
      version: pkg.version, run: Number(pkg.buildRun) || null, packaged: app.isPackaged,
      commit: pkg.buildCommit || c.commit || (newest && newest.sha) || null,
      builtAt: c.builtAt || null,
      commitAt: newest ? newest.date : null,
    };
  });
  ipcMain.handle('help:notes', async (_e, q) => {
    let saved = null;
    try { saved = JSON.parse(fs.readFileSync(notesFile(), 'utf8')); } catch { /* none kept yet */ }
    if (!q || !q.refresh) return saved || { notes: [], at: null };
    try {
      const notes = await fetchNotes(net.fetch.bind(net));
      const out = { notes, at: new Date().toISOString() };
      fs.mkdirSync(path.dirname(notesFile()), { recursive: true });
      fs.writeFileSync(notesFile(), JSON.stringify(out));
      return out;
    } catch (e) {
      return { ...(saved || { notes: [], at: null }), error: String(e && e.message || e) };
    }
  });
}

module.exports = { SOURCES, listArticles, readArticle, summaryOf, changelogFrom, kindOf, fetchNotes, gitLog, registerHelpIpc, REPO };
