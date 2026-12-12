// Runs electron-builder for app/ with the arguments given. When BSG_BUILD_RUN and
// BSG_BUILD_COMMIT are set (the Release workflow sets them), the packaged copy of
// package.json gets the version <major>.<minor>.<run> and the commit and run number, so setup
// can replace an older copy and the update check on Home knows which build it is. The files
// in the repository are not changed, so the build scripts still see a clean source.
// Usage, from app/: node ../scripts/package-app.cjs --win portable --x64 --publish never
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

// Writes resources/changelog.json for What is new in Help: every release made from the
// repository's history (a shallow checkout gives fewer), with when this copy was built.
function writeChangelog(appDir, env = process.env, now = new Date()) {
  const { changelogFrom } = require(path.join(appDir, 'help.cjs'));
  const r = spawnSync('git', ['-C', path.join(appDir, '..'), 'log', '--reverse', '--format=%H%x1f%cI%x1f%s%x1f%D', '-n', '3000'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const log = r.status === 0 ? r.stdout : '';
  const commit = /^[0-9a-f]{40}$/.test(String(env.BSG_BUILD_COMMIT || '')) ? env.BSG_BUILD_COMMIT : null;
  const out = changelogFrom(log, { builtAt: now.toISOString(), commit });
  if (!log) out.error = 'The repository history could not be read when this copy was built.';
  fs.mkdirSync(path.join(appDir, 'resources'), { recursive: true });
  fs.writeFileSync(path.join(appDir, 'resources', 'changelog.json'), JSON.stringify(out));
  return out;
}

function stampArgs(env, pkg) {
  const run = env.BSG_BUILD_RUN;
  const commit = env.BSG_BUILD_COMMIT;
  if (!run && !commit) return [];
  if (!/^\d{1,9}$/.test(String(run))) throw new Error('BSG_BUILD_RUN must be the run number');
  if (!/^[0-9a-f]{40}$/.test(String(commit))) throw new Error('BSG_BUILD_COMMIT must be a full commit hash');
  const [a, b] = String(pkg.version).split('.');
  return [`-c.extraMetadata.version=${a}.${b}.${run}`, `-c.extraMetadata.buildCommit=${commit}`, `-c.extraMetadata.buildRun=${run}`];
}

if (require.main === module) {
  const appDir = process.cwd();
  const pkg = require(path.join(appDir, 'package.json'));
  let extra;
  try { extra = stampArgs(process.env, pkg); } catch (e) { console.error(e.message); process.exit(2); }
  if (extra.length) console.log(`Stamping the packaged app: ${extra.join(' ')}`);
  const log = writeChangelog(appDir);
  console.log(`Changelog for Help: ${log.versions.length} releases.`);
  const cli = require.resolve('electron-builder/cli.js', { paths: [appDir] });
  const r = spawnSync(process.execPath, [cli, ...process.argv.slice(2), ...extra], { stdio: 'inherit', cwd: appDir });
  process.exit(r.status == null ? 1 : r.status);
}

module.exports = { stampArgs, writeChangelog };
