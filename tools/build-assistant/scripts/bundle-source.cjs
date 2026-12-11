'use strict';
// Copies every tracked file of the checkout into source-bundle/ with a per-file
// SHA-256 manifest, so the packaged assistant can build with no checkout.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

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
const entries = [];
for (const f of files) {
  // Bundle the committed bytes, not the working copy, so the hashes match the commit.
  const data = execFileSync('git', ['show', `HEAD:${f}`], { cwd: repo, maxBuffer: 64 * 1024 * 1024 });
  const to = path.join(out, 'files', ...f.split('/'));
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, data);
  entries.push({ path: f, size: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex') });
}
fs.writeFileSync(path.join(out, 'source-manifest.json'), JSON.stringify({ schema: 1, commit, files: entries }, null, 1));
fs.writeFileSync(path.join(out, 'SOURCE_COMMIT'), `${commit}\n`);
console.log(`Bundled ${entries.length} files from ${commit.slice(0, 7)} into ${path.relative(process.cwd(), out)}`);
