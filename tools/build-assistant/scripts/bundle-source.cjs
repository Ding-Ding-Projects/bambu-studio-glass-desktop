'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { committedSource } = require('../../../scripts/committed-source.cjs');

const here = path.resolve(__dirname, '..');
const repo = path.resolve(here, '../..');
const dirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: repo, encoding: 'utf8' }).trim();
if (dirty && !process.argv.includes('--allow-dirty')) {
  console.error('The checkout has uncommitted changes, so the bundle would not match its commit. Commit first, or pass --allow-dirty.');
  process.exit(1);
}
const { commit, files: entries, archive: pack, digest } = committedSource(repo);
for (const required of ['build.bat', 'build-installer.bat', 'build.manifest.json', 'scripts/common.ps1', 'tools/build-assistant/core.cjs']) {
  if (!entries.some(f => f.path === required)) throw Error('Missing build input: ' + required);
}
const out = path.join(here, 'source-bundle');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'source.pack'), pack);
const packInfo = { name: 'source.pack', size: pack.length, sha256: digest };
fs.writeFileSync(path.join(out, 'source-manifest.json'), JSON.stringify({ schema: 2, commit, pack: packInfo, files: entries }, null, 1));
fs.writeFileSync(path.join(out, 'SOURCE_COMMIT'), `${commit}\n`);
const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
const total = entries.reduce((a, e) => a + e.size, 0);
console.log(`Bundled ${entries.length} files (${mb(total)}) from ${commit.slice(0, 7)} into ${path.relative(process.cwd(), path.join(out, 'source.pack'))} (${mb(pack.length)})`);
