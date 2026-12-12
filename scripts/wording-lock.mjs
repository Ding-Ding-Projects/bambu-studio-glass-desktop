// A lock on the wording rules: the "Agent conversation vocabulary" section of AGENTS.md says
// which words may appear in public files. Its SHA-256 is kept in wording-rules.lock.json, so a
// change to it can never slip through quietly: the website build, the Release workflow and the
// optional pre-push hook (scripts/hooks/pre-push) all stop until the lock is updated on purpose,
// with a reason that stays in the lock's history.
//
//   node scripts/wording-lock.mjs                                  check (exit 1 when changed)
//   node scripts/wording-lock.mjs --update --reason "Why it changed"   accept the new wording

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RULES_FILE = 'AGENTS.md';
export const SECTION = 'Agent conversation vocabulary';
export const LOCK_FILE = 'wording-rules.lock.json';

// The section from its heading to the next heading of the same or a higher level, with line
// ends and trailing spaces evened out so a checkout on Windows hashes the same.
export function ruleSection(md, title = SECTION) {
  const lines = String(md).replace(/\r\n?/g, '\n').split('\n');
  const start = lines.findIndex((l) => l.trim() === `## ${title}`);
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) if (/^#{1,2} /.test(lines[i])) { end = i; break; }
  return lines.slice(start, end).map((l) => l.replace(/\s+$/, '')).join('\n').trim() + '\n';
}

export const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

// { ok, reason, expected, actual, lock } for the repository at `repo`.
export function checkLock(repo) {
  let lock;
  try { lock = JSON.parse(readFileSync(join(repo, LOCK_FILE), 'utf8')); } catch { return { ok: false, reason: `${LOCK_FILE} is missing or not JSON` }; }
  let md;
  try { md = readFileSync(join(repo, lock.file || RULES_FILE), 'utf8'); } catch { return { ok: false, reason: `${lock.file || RULES_FILE} is missing`, lock }; }
  const section = ruleSection(md, lock.section || SECTION);
  if (!section) return { ok: false, reason: `${lock.file} has no "## ${lock.section}" section`, lock };
  const actual = sha256(section);
  if (!/^[0-9a-f]{64}$/.test(lock.sha256 || '')) return { ok: false, reason: `${LOCK_FILE} holds no SHA-256`, lock, actual };
  const last = Array.isArray(lock.changes) ? lock.changes[lock.changes.length - 1] : null;
  if (!last || last.sha256 !== lock.sha256) return { ok: false, reason: `the newest entry in the lock's history does not match its SHA-256`, lock, actual, expected: lock.sha256 };
  if (actual !== lock.sha256) return { ok: false, reason: `the wording rules in ${lock.file} changed without a lock update`, lock, actual, expected: lock.sha256 };
  return { ok: true, lock, actual, expected: lock.sha256 };
}

export function updateLock(repo, reason, date = new Date().toISOString().slice(0, 10)) {
  if (!reason || String(reason).trim().length < 8) throw new Error('Give a reason of at least 8 characters with --reason; it stays in the lock\'s history.');
  let lock;
  try { lock = JSON.parse(readFileSync(join(repo, LOCK_FILE), 'utf8')); } catch { lock = { file: RULES_FILE, section: SECTION, sha256: '', changes: [] }; }
  const section = ruleSection(readFileSync(join(repo, lock.file), 'utf8'), lock.section);
  if (!section) throw new Error(`${lock.file} has no "## ${lock.section}" section`);
  const hash = sha256(section);
  if (hash === lock.sha256) return { changed: false, lock };
  lock.sha256 = hash;
  lock.changes = [...(lock.changes || []), { date, sha256: hash, reason: String(reason).trim() }];
  writeFileSync(join(repo, LOCK_FILE), JSON.stringify(lock, null, 2) + '\n');
  return { changed: true, lock };
}

const repoDir = join(dirname(fileURLToPath(import.meta.url)), '..');
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  if (args.includes('--update')) {
    const i = args.indexOf('--reason');
    try {
      const r = updateLock(repoDir, i >= 0 ? args[i + 1] : '');
      console.log(r.changed ? `${LOCK_FILE} now locks the new wording rules.` : 'The wording rules have not changed; the lock stays as it is.');
    } catch (err) { console.error(err.message); process.exit(1); }
  } else {
    const r = checkLock(repoDir);
    if (!r.ok) {
      console.error(`Wording rules lock: ${r.reason}.`);
      if (r.actual && r.expected) console.error(`Locked ${r.expected.slice(0, 12)}, now ${r.actual.slice(0, 12)}. If the change is meant, run: node scripts/wording-lock.mjs --update --reason "why it changed"`);
      process.exit(1);
    }
    console.log(`Wording rules lock holds (${r.actual.slice(0, 12)}).`);
  }
}
