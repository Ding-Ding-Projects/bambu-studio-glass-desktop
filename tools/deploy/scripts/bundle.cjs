'use strict';
// Read the committed blobs once. The working copy, including ignored local files,
// is never part of the Docker build context shipped with the assistant.
// SPDX-License-Identifier: AGPL-3.0-only
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { allowed, MAX, sha } = require('../lib/source.cjs');

const cwd = path.resolve(__dirname, '../../..');
function git(args, input) {
  return execFileSync('git', args, {cwd, input, maxBuffer: MAX, windowsHide: true});
}
const commit = git(['rev-parse', 'HEAD']).toString().trim();
const entries = git(['ls-tree', '-rz', commit]).toString().split('\0').filter(Boolean).map(line => {
  const [meta, name] = line.split('\t');
  const [mode, kind, oid] = meta.split(' ');
  if (line !== meta + '\t' + name || kind !== 'blob' || !['100644','100755'].includes(mode))
    throw Error('Unsupported non-file entry in source tree.');
  return {name, oid, executable: mode === '100755'};
}).filter(e => allowed(e.name));
const dirs = new Set(entries.map(e => e.name));
for (const {name} of entries) {
  for (let p = path.posix.dirname(name); p !== '.'; p = path.posix.dirname(p)) dirs.add(p);
}
const attrs = git(['check-attr','--source=' + commit, '-z', '--stdin', 'export-ignore'],
  [...dirs].join('\0') + '\0').toString().split('\0');
const ignored = new Set();
for (let i = 0; i + 2 < attrs.length; i += 3) {
  if (!['unset','unspecified'].includes(attrs[i + 2])) ignored.add(attrs[i]);
}
const included = entries.filter(({name}) => {
  for (let p = name; p !== '.'; p = path.posix.dirname(p)) if (ignored.has(p)) return false;
  return true;
});
const raw = git(['cat-file','--batch'], included.map(e => e.oid).join('\n') + '\n');
let pos = 0;
const chunks = [];
const files = included.map(({name, oid, executable}) => {
  const nl = raw.indexOf(10, pos);
  const [id, kind, length] = raw.toString('ascii', pos, nl).split(' ');
  const size = Number(length);
  if (id !== oid || kind !== 'blob' || !Number.isSafeInteger(size)) throw Error('Unexpected blob response.');
  const data = raw.subarray(nl + 1, nl + 1 + size);
  if (data.length !== size || /-----BEGIN (?:\w+ )?PRIVATE KEY-----/.test(data.toString('latin1')))
    throw Error('Incomplete or private key material in source archive.');
  pos = nl + 2 + size;
  chunks.push(data);
  return { path: name, size, executable, sha256: sha(data) };
});
if (!['hosted/Dockerfile','compose.yaml','appliance/build.sh'].every(p => files.some(f => f.path === p)))
  throw Error('Commit the hosted and appliance sources before packaging.');
const archive = zlib.gzipSync(Buffer.concat(chunks));
const dir = path.resolve(__dirname, '../bundle');
fs.mkdirSync(dir, {recursive: true});
fs.writeFileSync(path.join(dir, 'source.gz'), archive);
fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ schema: 1, commit, sha256: sha(archive), files }));
console.log('Deployment source:', commit, files.length, 'verified blobs');
