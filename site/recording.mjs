// The film of the built app that tools/recording/record.mjs makes: reads its record and says
// whether the app has changed since the commit it was filmed at.
// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const RECORDING_DIR = join('docs', 'recording');
// The parts of the repository that change what the film shows.
export const APP_PATHS = ['app', 'engine', 'tools/screenshots'];
const SAFE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(webm|png)$/;

/** The recording's record, checked, or null when there is none or it does not hold up. */
export function readRecording(repo) {
  const dir = join(repo, RECORDING_DIR);
  const file = join(dir, 'recording.json');
  if (!existsSync(file)) return null;
  let r;
  try { r = JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
  if (!r || !SAFE.test(r.file || '') || !SAFE.test(r.poster || '') || !/\.webm$/.test(r.file) || !/\.png$/.test(r.poster)) return null;
  if (!/^[0-9a-f]{40}$/.test(r.commit || '')) return null;
  if (Number.isNaN(new Date(r.recordedAt).getTime())) return null;
  for (const f of [r.file, r.poster]) if (!existsSync(join(dir, f))) return null;
  const film = readFileSync(join(dir, r.file));
  // A WebM file starts with the EBML mark.
  if (film.length < 4 || film.readUInt32BE(0) !== 0x1a45dfa3) return null;
  return {
    file: r.file, poster: r.poster, commit: r.commit, recordedAt: r.recordedAt,
    seconds: Math.max(0, Math.round(Number(r.seconds) || 0)),
    width: Number(r.width) || 960, height: Number(r.height) || 600,
    bytes: statSync(join(dir, r.file)).size,
    dirty: r.appChangedSinceCommit === true,
    dir,
  };
}

/** True when the app changed after the commit, false when not, null when git cannot tell. */
export function appChangedSince(repo, commit, head = 'HEAD') {
  if (!/^[0-9a-f]{7,40}$/.test(commit)) return null;
  try {
    const out = execFileSync('git', ['-C', repo, 'diff', '--name-only', commit, head, '--', ...APP_PATHS], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return out.trim().length > 0;
  } catch { return null; }
}

/** "1 min 56 s" style length. */
export const filmLength = (s) => (s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`);
