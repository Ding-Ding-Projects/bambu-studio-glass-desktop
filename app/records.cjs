// Discussion records: the main-process side. It reads a running record of the work from a repository
// folder on this computer with git: an announcement for each release tag with the commits it carried,
// a progress record for each roadmap section with the lines ticked in it, and one record for each
// feature with the commits that changed its article. Ideas are written in the app and kept in this
// computer's app profile. Nothing is posted anywhere, and git is only run on this computer.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { coverage, simulateBuild } = require('./ui/lib/records-core.js');

const DOCS = 'docs/features';
const MAX_IDEAS = 200;

/** Markdown inline marks taken out: links keep their words, code keeps its text. */
const plain = (s) => String(s || '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();

function gitOut(dir, args) {
  try {
    return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], timeout: 30000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  } catch { return ''; }
}

/** Roadmap sections ("## " headings) with their "- [x]" and "- [ ]" lines. */
function parseRoadmap(md) {
  const sections = [];
  for (const line of String(md || '').split(/\r?\n/)) {
    const h = /^##\s+(.*)$/.exec(line);
    if (h) { sections.push({ title: h[1].trim(), items: [] }); continue; }
    const it = /^- \[( |x|X)\]\s+(.*)$/.exec(line);
    if (it && sections.length) sections[sections.length - 1].items.push({ done: it[1] !== ' ', text: it[2].trim(), key: it[2].trim() });
    else if (sections.length && sections[sections.length - 1].items.length && /^\s{2,}\S/.test(line)) {
      const items = sections[sections.length - 1].items;
      items[items.length - 1].text += ` ${line.trim()}`;
    }
  }
  return sections.filter((s) => s.items.length);
}

/** When each roadmap line was first ticked, and by which commit, from git's history of ROADMAP.md. */
function roadmapTimes(log) {
  const added = new Map(); const ticked = new Map(); const proof = new Map(); let t = 0; let sha = '';
  for (const line of String(log).split(/\r?\n/)) {
    const c = /^\u0000(\d+)(?: ([0-9a-f]{40}))?$/.exec(line);
    if (c) { t = Number(c[1]); sha = c[2] || ''; continue; }
    const m = /^\+- \[( |x|X)\]\s+(.*)$/.exec(line);
    if (!m || !t) continue;
    const key = m[2].trim();
    if (!added.has(key)) added.set(key, t);
    if (m[1] !== ' ' && !ticked.has(key)) { ticked.set(key, t); if (sha) proof.set(key, sha); }
  }
  return { added, ticked, proof };
}

/** The feature catalogue of the folder: site/src/features.json, or else the articles under docs/features. */
function featureList(dir) {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(dir, 'site/src/features.json'), 'utf8'));
    const list = (d && Array.isArray(d.features) ? d.features : []).filter((f) => f && /^[a-z0-9-]{1,80}$/.test(f.id)).map((f) => ({ id: f.id, title: plain(f.title || f.id) }));
    if (list.length) return list;
  } catch { /* fall back to the articles */ }
  let names = [];
  try { names = fs.readdirSync(path.join(dir, DOCS)).filter((n) => /^[a-z0-9-]{1,80}\.md$/.test(n) && n !== 'README.md').sort(); } catch { return []; }
  return names.map((n) => {
    let title = n.replace(/\.md$/, '');
    try { const m = fs.readFileSync(path.join(dir, DOCS, n), 'utf8').match(/^#\s+(.+)$/m); if (m) title = plain(m[1]); } catch { /* keep the id */ }
    return { id: n.replace(/\.md$/, ''), title };
  });
}

/** What the desktop app has of each feature, from docs/app-features.md: id -> Built, Part, Not yet and so on. */
function appStates(dir) {
  const out = new Map();
  let md = '';
  try { md = fs.readFileSync(path.join(dir, 'docs/app-features.md'), 'utf8'); } catch { return out; }
  for (const l of md.split(/\r?\n/)) {
    const m = l.match(/^\|[^|]*\(`([a-z0-9-]+)`\)\s*\|\s*([^|]+?)\s*\|/);
    if (m) out.set(m[1], m[2]);
  }
  return out;
}

/** Every record of a repository folder. `now` (seconds) stands in for records with no history yet. */
function buildRecords(dir, { now = Math.floor(Date.now() / 1000) } = {}) {
  if (!gitOut(dir, ['rev-parse', '--is-inside-work-tree']).trim()) throw new Error('That folder is not a git repository, or git is not installed here.');
  const head = gitOut(dir, ['rev-parse', 'HEAD']).trim();
  const recs = [];
  // Announcements: the newest 30 release tags, each with the commits since the tag before it.
  const tags = gitOut(dir, ['for-each-ref', '--sort=-creatordate', '--count=40', 'refs/tags', '--format=%(refname:short)%01%(creatordate:unix)%01%(objectname)'])
    .split('\n').filter(Boolean).map((l) => { const [name, at, sha] = l.split('\x01'); return { name, at: +at, sha }; }).filter((t) => /^v\d/.test(t.name))
    .sort((a, b) => b.at - a.at || b.name.localeCompare(a.name, 'en', { numeric: true }));
  tags.slice(0, 30).forEach((t, n) => {
    const prev = tags[n + 1];
    const log = gitOut(dir, ['log', '--format=%ct%x01%H%x01%s', ...(prev ? [`${prev.sha}..${t.sha}`] : ['-1', t.sha])]).split('\n').filter(Boolean)
      .map((l) => { const [at, sha, s] = l.split('\x01'); return { at: +at, sha, s: s || '' }; });
    const m = log.slice(0, 12).reverse().map((c) => ['upload', `Pushed ${c.sha.slice(0, 7)}: ${c.s}`, c.at, c.sha]);
    m.push(['download', `Release ${t.name} tagged`, t.at, '']);
    recs.push({ k: `rel-${t.name}`, c: 1, t: `Build ${t.name.replace(/^v/, '')} changelog`, u: t.at, p: n === 0 ? 'app' : '', n: log.length, m });
  });
  const first = tags.length ? tags[tags.length - 1].at : now;
  recs.push({ k: 'welcome', c: 1, t: 'Welcome and how these records work', u: first, p: 'owner', n: 1,
    m: [['pin', 'Pinned by the project. Left alone by automation: a new build never unpins it.', first, '']] });
  // Progress: one record for each roadmap section, with each ticked line as a milestone.
  let roadmap = '';
  try { roadmap = fs.readFileSync(path.join(dir, 'ROADMAP.md'), 'utf8'); } catch { /* no roadmap */ }
  const sections = parseRoadmap(roadmap);
  if (sections.length) {
    const T = roadmapTimes(gitOut(dir, ['log', '--reverse', '--format=%x00%ct %H', '-p', '--unified=0', '--', 'ROADMAP.md']));
    sections.forEach((sec, sn) => {
      const done = sec.items.filter((i) => i.done).map((i) => ({ ...i, at: T.ticked.get(i.key) || T.added.get(i.key) || now, proof: T.proof.get(i.key) || '' })).sort((a, b) => a.at - b.at);
      if (!done.length) return;
      const m = done.slice(-12).map((i) => ['edit', `Milestone: ${plain(i.text)}`, i.at, i.proof]);
      recs.push({ k: `prog-${sn + 1}`, c: 2, t: `Progress: ${plain(sec.title).replace(/\s*\([^)]*\)\s*$/, '')}`, u: m[m.length - 1][2], p: '', n: done.length, open: sec.items.length - done.length, m });
    });
  }
  // Feature records: the commits that changed each feature's article.
  const feats = featureList(dir);
  const states = appStates(dir);
  const byFile = new Map();
  let cur = null;
  for (const l of gitOut(dir, ['log', '--format=%x00%ct %H %s', '--name-only', '--', DOCS]).split('\n')) {
    if (l.startsWith('\0')) { const mm = l.slice(1).match(/^(\d+) ([0-9a-f]{40}) (.*)$/); cur = mm ? { at: +mm[1], sha: mm[2], s: mm[3] } : null; continue; }
    const f = l.trim();
    if (cur && f.startsWith(`${DOCS}/`)) { if (!byFile.has(f)) byFile.set(f, []); byFile.get(f).push(cur); }
  }
  for (const f of feats) {
    const file = `${DOCS}/${f.id}.md`;
    if (!fs.existsSync(path.join(dir, file))) continue;
    const hist = byFile.get(file) || [];
    const m = hist.slice(0, 6).reverse().map((c) => ['book', `${c.s} (${c.sha.slice(0, 7)})`, c.at, c.sha]);
    if (!hist.length) m.push(['book', 'Listed from the feature catalogue. Not committed yet.', now, '']);
    const state = states.get(f.id);
    if (state) m.push([state === 'Built' ? 'check' : 'warn', `In the desktop app: ${state}. Listing a feature does not mean the app has all of it.`, m[m.length - 1][2], '']);
    recs.push({ k: `feat-${f.id}`, id: f.id, c: 3, t: `Feature record: ${f.title}`, u: hist.length ? hist[0].at : now, p: '', n: hist.length, m });
  }
  return { repo: path.basename(dir), head, recs, features: feats.map((f) => f.id), docs: DOCS, tags: gitOut(dir, ['tag', '-l', 'v*']).split('\n').filter(Boolean).length };
}

/** Ideas kept in the app profile: { schemaVersion: 1, ideas: [{ id, t, b, at }] }. */
function createIdeaStore(file) {
  const read = () => {
    try { const v = JSON.parse(fs.readFileSync(file, 'utf8')); return v && v.schemaVersion === 1 && Array.isArray(v.ideas) ? v.ideas.filter((i) => i && typeof i.id === 'string' && typeof i.t === 'string') : []; } catch { return []; }
  };
  const write = (ideas) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify({ schemaVersion: 1, ideas }, null, 2)); return ideas; };
  const clean = (t, b) => ({ t: String(t || '').replace(/\s+/g, ' ').trim().slice(0, 120), b: String(b || '').trim().slice(0, 2000) });
  return {
    list: read,
    add(t, b, at = Math.floor(Date.now() / 1000)) {
      const c = clean(t, b);
      if (!c.t) throw new Error('Give the idea a title.');
      const idea = { id: `${at.toString(36)}${Math.random().toString(36).slice(2, 6)}`, t: c.t, b: c.b, at };
      write([idea, ...read()].slice(0, MAX_IDEAS));
      return idea;
    },
    remove(id) { const all = read(); const gone = all.find((i) => i.id === id) || null; write(all.filter((i) => i.id !== id)); return gone; },
    restore(idea) {
      if (!idea || typeof idea.id !== 'string') throw new Error('Nothing to put back.');
      const c = clean(idea.t, idea.b);
      const all = read().filter((i) => i.id !== idea.id);
      return write([{ id: idea.id.slice(0, 40), t: c.t, b: c.b, at: +idea.at || Math.floor(Date.now() / 1000) }, ...all].slice(0, MAX_IDEAS));
    },
  };
}

function registerRecordsIpc({ ipcMain, app, dialog, getWin, env = process.env }) {
  const h = (name, fn) => ipcMain.handle(name, async (_e, ...a) => { try { return { ok: true, v: await fn(...a) }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } });
  const ideas = createIdeaStore(path.join(app.getPath('userData'), 'records-ideas.json'));
  let dir = env.BSG_RECORDS_REPO || '';
  h('records:read', async (pick) => {
    if (pick || !dir) {
      const r = await dialog.showOpenDialog(getWin(), { title: 'Pick the repository folder to read the records from', properties: ['openDirectory'] });
      if (r.canceled || !r.filePaths[0]) return null;
      dir = r.filePaths[0];
    }
    return buildRecords(dir);
  });
  h('records:ideas', () => ideas.list());
  h('records:addIdea', (t, b) => ideas.add(t, b));
  h('records:removeIdea', (id) => ideas.remove(String(id || '')));
  h('records:restoreIdea', (idea) => ideas.restore(idea));
}

module.exports = { plain, parseRoadmap, roadmapTimes, featureList, appStates, buildRecords, coverage, simulateBuild, createIdeaStore, registerRecordsIpc };
