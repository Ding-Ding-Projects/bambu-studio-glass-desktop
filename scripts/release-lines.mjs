// Prints the lines of code and the estimate of a person's time for the release notes:
//   node scripts/release-lines.mjs <commit> [<previous tag> <previous commit>]
// Counted with git (site/lines.mjs); the estimate is basic COCOMO (site/estimate.mjs).
// Prints nothing and exits 0 when git cannot count, so a release never fails for it.
// SPDX-License-Identifier: AGPL-3.0-only
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { changedBetween, grouped, linesAt } from '../site/lines.mjs';
import { humanTime, METHOD, personHours } from '../site/estimate.mjs';

export function releaseLines(repo, commit, prevTag, prevCommit) {
  const c = linesAt(repo, commit);
  if (!c) return [];
  const d = prevTag && prevCommit ? changedBetween(repo, prevCommit, commit) : null;
  const langs = c.langs.map(([l, n]) => `${l} ${grouped(n)}`).join(', ');
  const out = [`Lines of code: ${grouped(c.code)} at this commit (${langs}), counted with git. Design boards (${grouped(c.groups.design)}), docs (${grouped(c.groups.docs)}) and data (${grouped(c.groups.data)}) are counted apart and left out.`];
  if (d) out.push('', `Changed since ${prevTag}: ${grouped(d.changed)} lines of code added or taken away, in ${grouped(d.files)} files.`);
  out.push('', `Estimate: a person would take ${humanTime(personHours(c.code))} to write this code from scratch${d ? `, and ${humanTime(personHours(d.changed))} for the changes since ${prevTag}` : ''}. This is a rough guide from line counts (${METHOD}), not a measure of the work done.`);
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [commit, prevTag, prevCommit] = process.argv.slice(2);
  const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
  try { process.stdout.write(releaseLines(repo, commit, prevTag, prevCommit).join('\n') + '\n'); } catch { /* nothing to add */ }
}
