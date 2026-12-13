'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
// Read committed bytes once for both portable tools. Honor directory-level
// export rules and exclude local configuration even when accidentally tracked.
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const zlib = require('node:zlib');
const { allowed, MAX, sha, revision } = require('../tools/deploy/lib/source.cjs');

function committedSource(cwd, run = execFileSync) {
  function git(args, input) {
    return run('git', args, {cwd, input, maxBuffer: MAX, windowsHide: true});
  }
  const commit = git(['rev-parse', 'HEAD']).toString().trim();
  if (!revision.test(commit)) throw Error('Missing source revision.');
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
    if (nl < pos || raw[nl + 1 + size] !== 10 || id !== oid || kind !== 'blob' || !Number.isSafeInteger(size)) throw Error('Unexpected blob response.');
    const data = raw.subarray(nl + 1, nl + 1 + size);
    if (data.length !== size || /-----BEGIN (?:\w+ )?PRIVATE KEY-----/.test(data.toString('latin1')))
      throw Error('Incomplete or private key material in source archive.');
    pos = nl + 2 + size;
    chunks.push(data);
    return { path: name, size, executable, sha256: sha(data) };
  });
  if (pos !== raw.length) throw Error('Unexpected data after the last file.');
  const source = Buffer.concat(chunks);
  const archive = zlib.gzipSync(source);
  // Checking only the hash of the compressed stream would also accept a
  // broken gzip trailer. Read it back before either tool writes a manifest.
  try {
    if (!zlib.gunzipSync(archive, {maxOutputLength: MAX}).equals(source)) {
      throw Error('Unpacked bytes differ from the input.');
    }
  } catch (cause) {
    throw Error('Source archive verification failed. Use the pinned Node runtime from build.manifest.json.', {cause});
  }
  return {commit, files, archive, digest: sha(archive)};
}

module.exports = {committedSource};
