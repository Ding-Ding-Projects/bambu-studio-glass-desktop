// Project board: the main-process side. It reads ROADMAP.md from a repository folder on this computer
// and, with git, when each line was added and which commit ticked it. Every line is a card: To do,
// or Done with its completion time and the commit as proof. Starting a card moves it to In progress
// on this computer only, kept in the app profile. Nothing is sent anywhere.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { plain, parseRoadmap, roadmapTimes } = require('./records.cjs');

const short = (t) => plain(t).replace(/\s*\([^)]*\)\s*$/, '').trim();
const keyOf = (t) => crypto.createHash('sha1').update(t).digest('hex').slice(0, 12);

function gitOut(dir, args) {
  try {
    return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], timeout: 30000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  } catch { return ''; }
}

/** The board of a repository folder: { repo, head, updated, labels, cards }. `now` (seconds) stands in for uncommitted lines. */
function readBoard(dir, { now = Math.floor(Date.now() / 1000) } = {}) {
  let md;
  try { md = fs.readFileSync(path.join(dir, 'ROADMAP.md'), 'utf8'); } catch { throw new Error('That folder has no ROADMAP.md, so there is no board to show.'); }
  const sections = parseRoadmap(md);
  const inGit = !!gitOut(dir, ['rev-parse', '--is-inside-work-tree']).trim();
  const log = inGit ? gitOut(dir, ['log', '--reverse', '--format=%x00%ct %H', '-p', '--unified=0', '--', 'ROADMAP.md']) : '';
  const T = roadmapTimes(log);
  let last = 0;
  for (const m of log.matchAll(/^\u0000(\d+)/gm)) last = Math.max(last, +m[1]);
  const dirty = inGit && gitOut(dir, ['status', '--porcelain', '--', 'ROADMAP.md']).trim() !== '';
  const cards = [];
  sections.forEach((sec, sn) => sec.items.forEach((i, k) => {
    const at = i.done ? T.ticked.get(i.key) || T.added.get(i.key) || 0 : 0;
    cards.push({ key: keyOf(i.key), id: `ri-${sn + 1}-${k + 1}`, s: sn, label: short(sec.title), text: plain(i.text), done: i.done,
      added: T.added.get(i.key) || 0, at, proof: i.done ? T.proof.get(i.key) || '' : '' });
  }));
  return {
    repo: path.basename(dir), git: inGit, head: inGit ? gitOut(dir, ['rev-parse', 'HEAD']).trim() : '',
    updated: dirty || !last ? now : last,
    labels: sections.map((sec, sn) => ({ s: sn, label: short(sec.title), n: sec.items.length })),
    cards,
  };
}

/** Cards started on this computer: { schemaVersion: 1, started: { key: ms } }. Keys not in To do any more are dropped. */
function createStartStore(file) {
  const read = () => {
    try { const v = JSON.parse(fs.readFileSync(file, 'utf8')); return v && v.schemaVersion === 1 && v.started && typeof v.started === 'object' && !Array.isArray(v.started) ? v.started : {}; } catch { return {}; }
  };
  const write = (started) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify({ schemaVersion: 1, started }, null, 2)); return started; };
  return {
    list(todoKeys) {
      const all = read(); const keep = {}; let dropped = 0;
      for (const [k, at] of Object.entries(all)) { if (todoKeys && !todoKeys.has(k)) { dropped += 1; continue; } if (/^[0-9a-f]{12}$/.test(k) && Number.isFinite(at)) keep[k] = at; else dropped += 1; }
      if (dropped) write(keep);
      return keep;
    },
    start(key, at = Date.now()) { if (!/^[0-9a-f]{12}$/.test(String(key))) throw new Error('That card is not on the board.'); const all = read(); all[key] = at; return write(all); },
    back(key) { const all = read(); delete all[String(key)]; return write(all); },
  };
}

function registerBoardIpc({ ipcMain, app, dialog, getWin, env = process.env }) {
  const h = (name, fn) => ipcMain.handle(name, async (_e, ...a) => { try { return { ok: true, v: await fn(...a) }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } });
  const starts = createStartStore(path.join(app.getPath('userData'), 'board-started.json'));
  let dir = env.BSG_BOARD_REPO || env.BSG_RECORDS_REPO || '';
  h('board:read', async (pick) => {
    if (pick || !dir) {
      const r = await dialog.showOpenDialog(getWin(), { title: 'Pick the repository folder with ROADMAP.md', properties: ['openDirectory'] });
      if (r.canceled || !r.filePaths[0]) return null;
      dir = r.filePaths[0];
    }
    const b = readBoard(dir);
    b.started = starts.list(new Set(b.cards.filter((c) => !c.done).map((c) => c.key)));
    return b;
  });
  h('board:start', (key) => starts.start(String(key || '')));
  h('board:back', (key) => starts.back(String(key || '')));
}

module.exports = { readBoard, createStartStore, registerBoardIpc };
