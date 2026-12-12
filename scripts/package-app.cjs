// Runs electron-builder for app/ with the arguments given. When BSG_BUILD_RUN and
// BSG_BUILD_COMMIT are set (the Release workflow sets them), the packaged copy of
// package.json gets the version <major>.<minor>.<run> and the commit and run number, so setup
// can replace an older copy and the update check on Home knows which build it is. The files
// in the repository are not changed, so the build scripts still see a clean source.
// Usage, from app/: node ../scripts/package-app.cjs --win portable --x64 --publish never
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { spawnSync } = require('node:child_process');
const path = require('node:path');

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
  const cli = require.resolve('electron-builder/cli.js', { paths: [appDir] });
  const r = spawnSync(process.execPath, [cli, ...process.argv.slice(2), ...extra], { stdio: 'inherit', cwd: appDir });
  process.exit(r.status == null ? 1 : r.status);
}

module.exports = { stampArgs };
