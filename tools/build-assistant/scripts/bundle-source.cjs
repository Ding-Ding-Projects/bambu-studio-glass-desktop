'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
// Packs every tracked file of the checkout into one archive, source-bundle/source.pack,
// with a per-file SHA-256 manifest, so the packaged assistant can build with no checkout
// and nothing to download first. One file instead of hundreds keeps the portable exe quick
// to start, because it unpacks its resources on every start.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

const here = path.resolve(__dirname, '..');
const repo = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: here, encoding: 'utf8' }).trim();
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim();
const dirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: repo, encoding: 'utf8' }).trim();
if (dirty && !process.argv.includes('--allow-dirty')) {
  console.error('The checkout has uncommitted changes, so the bundle would not match its commit. Commit first, or pass --allow-dirty.');
  process.exit(1);
}
const files = execFileSync('git', ['ls-files', '-z'], { cwd: repo, encoding: 'utf8' }).split('\0').filter(Boolean)
  .filter((f) => !f.startsWith('tools/build-assistant/') && !f.startsWith('.agent/') && !f.startsWith('docs/screenshots/'));
const out = path.join(here, 'source-bundle');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const entries = [];
const parts = [];
for (const f of files) {
  // Bundle the committed bytes, not the working copy, so the hashes match the commit.
  const data = execFileSync('git', ['show', `HEAD:${f}`], { cwd: repo, maxBuffer: 64 * 1024 * 1024 });
  parts.push(data);
  entries.push({ path: f, size: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex') });
}
// The archive is the files' bytes one after another in manifest order, gzipped.
const pack = zlib.gzipSync(Buffer.concat(parts), { level: 9 });
fs.writeFileSync(path.join(out, 'source.pack'), pack);
const packInfo = { name: 'source.pack', size: pack.length, sha256: crypto.createHash('sha256').update(pack).digest('hex') };
fs.writeFileSync(path.join(out, 'source-manifest.json'), JSON.stringify({ schema: 2, commit, pack: packInfo, files: entries }, null, 1));
fs.writeFileSync(path.join(out, 'SOURCE_COMMIT'), `${commit}\n`);
const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
const total = entries.reduce((a, e) => a + e.size, 0);
console.log(`Bundled ${entries.length} files (${mb(total)}) from ${commit.slice(0, 7)} into ${path.relative(process.cwd(), path.join(out, 'source.pack'))} (${mb(pack.length)})`);
