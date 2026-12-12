// The full history: every printer state change, error, door movement, queue step, cool down
// step and connection change, kept forever in a Git repository inside the data directory.
//
// history/YYYY/MM/DD.jsonl holds one entry per line. Entries are written to the file at once and
// committed in batches (every minute by default), so the repository records when each batch
// arrived and nothing is ever pruned. Without a git command the files are still written and the
// repository status says so.

import { execFile } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { appendFile, mkdir, readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';

export const KINDS = ['printer', 'error', 'door', 'queue', 'cooldown', 'connection', 'temperature', 'system'];

function git(cwd, args, { input, maxBuffer = 64 * 1024 * 1024, encoding = 'utf8' } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile('git', ['-c', 'user.name=Printer Door Monitor', '-c', 'user.email=monitor@localhost', '-c', 'commit.gpgsign=false', ...args],
      { cwd, maxBuffer, encoding }, (err, stdout, stderr) => (err ? reject(Object.assign(err, { stderr })) : resolve(stdout)));
    if (input !== undefined) child.stdin.end(input);
  });
}

export function dayPath(dir, date) {
  const y = String(date.getUTCFullYear());
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return { rel: `${y}/${m}/${d}.jsonl`, abs: path.join(dir, y, m, `${d}.jsonl`), day: `${y}-${m}-${d}` };
}

// Builds a test for one entry from a plain or regular expression query and a kind filter.
export function entryFilter({ q = '', regex = false, kinds = null } = {}) {
  let match = () => true;
  if (q) {
    if (regex) {
      const re = new RegExp(String(q).slice(0, 200), 'i');
      match = (text) => re.test(text);
    } else {
      const needle = String(q).toLowerCase();
      match = (text) => text.toLowerCase().includes(needle);
    }
  }
  const allowed = kinds && kinds.length ? new Set(kinds) : null;
  return (entry) => (!allowed || allowed.has(entry.kind)) && match(`${entry.time} ${entry.kind} ${entry.detail || ''} ${entry.text || ''}`);
}

export class History {
  constructor(dir, { commitEveryMs = 60000 } = {}) {
    this.dir = path.join(dir, 'history');
    this.commitEveryMs = commitEveryMs;
    this.gitReady = false;
    this.gitError = null;
    this.dirty = false;
    this.lastCommit = null;
    this.writing = Promise.resolve();
    this.timer = null;
    this.counts = new Map();
  }

  async init() {
    await mkdir(this.dir, { recursive: true });
    try {
      await git(this.dir, ['rev-parse', '--git-dir']).catch(async () => {
        await git(this.dir, ['init', '-q', '-b', 'main']);
        await appendFile(path.join(this.dir, 'README.md'), '# Printer Door Monitor history\n\nOne JSON Lines file per day under YYYY/MM/DD.jsonl. Times are UTC.\n');
        await git(this.dir, ['add', '-A']);
        await git(this.dir, ['commit', '-q', '-m', 'Start the history']);
      });
      this.gitReady = true;
    } catch (err) {
      this.gitError = err.code === 'ENOENT' ? 'git is not installed' : String(err.stderr || err.message).trim().slice(0, 200);
    }
    if (this.commitEveryMs > 0) {
      this.timer = setInterval(() => { this.commit().catch(() => {}); }, this.commitEveryMs);
      this.timer.unref();
    }
  }

  // kind: one of KINDS. detail: a short key such as 'state' or 'retry'. text: the readable line.
  record(kind, detail, text, data) {
    const now = new Date();
    const entry = { time: now.toISOString(), kind, detail, text };
    if (data !== undefined) entry.data = data;
    const { abs, day } = dayPath(this.dir, now);
    this.counts.set(day, (this.counts.get(day) || 0) + 1);
    this.dirty = true;
    this.writing = this.writing.then(async () => {
      await mkdir(path.dirname(abs), { recursive: true });
      await appendFile(abs, JSON.stringify(entry) + '\n');
    }).catch((err) => console.error('History write failed:', err.message));
    return entry;
  }

  async flush() { await this.writing; }

  async commit() {
    await this.writing;
    if (!this.gitReady || !this.dirty) return false;
    this.dirty = false;
    await git(this.dir, ['add', '-A']);
    try {
      await git(this.dir, ['commit', '-q', '-m', `History to ${new Date().toISOString()}`]);
      this.lastCommit = new Date().toISOString();
      return true;
    } catch (err) {
      // Nothing to commit is not an error.
      if (/nothing to commit/.test(String(err.stdout || '') + String(err.stderr || ''))) return false;
      this.dirty = true;
      throw err;
    }
  }

  async days() {
    const out = [];
    const years = await readdir(this.dir).catch(() => []);
    for (const y of years.filter((n) => /^\d{4}$/.test(n))) {
      for (const m of (await readdir(path.join(this.dir, y)).catch(() => [])).filter((n) => /^\d{2}$/.test(n))) {
        for (const f of (await readdir(path.join(this.dir, y, m)).catch(() => [])).filter((n) => /^\d{2}\.jsonl$/.test(n))) {
          const day = `${y}-${m}-${f.slice(0, 2)}`;
          let entries = this.counts.get(day);
          if (entries === undefined) {
            const text = await readFile(path.join(this.dir, y, m, f), 'utf8').catch(() => '');
            entries = text ? text.split('\n').filter(Boolean).length : 0;
            this.counts.set(day, entries);
          }
          const { size } = await stat(path.join(this.dir, y, m, f));
          out.push({ day, entries, bytes: size });
        }
      }
    }
    return out.sort((a, b) => (a.day < b.day ? 1 : -1));
  }

  async readDay(day, filter, limit = 2000) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { entries: [], total: 0 };
    await this.writing;
    const [y, m, d] = day.split('-');
    const file = path.join(this.dir, y, m, `${d}.jsonl`);
    const entries = [];
    let total = 0;
    try {
      const lines = createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity });
      for await (const line of lines) {
        if (!line) continue;
        let entry;
        try { entry = JSON.parse(line); } catch { continue; }
        total++;
        if (filter(entry)) entries.push(entry);
      }
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    entries.reverse();
    return { entries: entries.slice(0, limit), total, matched: entries.length };
  }

  // Every entry from `from` to `to` (inclusive days) that passes the filter, oldest first.
  async *range(from, to, filter) {
    await this.writing;
    const days = (await this.days()).map((d) => d.day).filter((d) => d >= from && d <= to).sort();
    for (const day of days) {
      const [y, m, d] = day.split('-');
      const lines = createInterface({ input: createReadStream(path.join(this.dir, y, m, `${d}.jsonl`), 'utf8'), crlfDelay: Infinity });
      for await (const line of lines) {
        if (!line) continue;
        try { const entry = JSON.parse(line); if (filter(entry)) yield line; } catch { /* a torn line */ }
      }
    }
  }

  async status() {
    const status = { git: this.gitReady, error: this.gitError, commits: 0, lastCommit: this.lastCommit, pending: this.dirty };
    if (!this.gitReady) return status;
    try {
      status.commits = Number((await git(this.dir, ['rev-list', '--count', 'HEAD'])).trim()) || 0;
      status.lastCommit = (await git(this.dir, ['log', '-1', '--format=%cI'])).trim() || this.lastCommit;
      const sizes = await git(this.dir, ['count-objects', '-v']);
      const kib = (key) => Number((new RegExp(`^${key}: (\\d+)`, 'm').exec(sizes) || [])[1] || 0);
      status.bytes = (kib('size') + kib('size-pack')) * 1024;
    } catch (err) {
      status.error = String(err.stderr || err.message).trim().slice(0, 200);
    }
    return status;
  }

  // The whole repository as one Git bundle, which `git clone` reads directly.
  async bundle() {
    await this.commit().catch(() => {});
    const file = path.join(this.dir, '..', 'history.bundle');
    await git(this.dir, ['bundle', 'create', file, '--all']);
    return file;
  }

  stop() { if (this.timer) clearInterval(this.timer); }
}
