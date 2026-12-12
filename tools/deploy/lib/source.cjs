'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const revision = /^[a-f0-9]{40}$/;
const MAX = 768 * 1024 * 1024;
function allowed(file) {
  return typeof file === 'string' && file.split('/').every(part =>
    part && !/[\\:*?"<>|\x00-\x1f]|[ .]$/.test(part) &&
    !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part) &&
    !/^(?:\.agent|\.git|\.ssh|\.aws|\.npmrc|\.netrc|\.env(?:\..*)?|BUILDER\.md|credentials|node_modules|id_rsa|id_ed25519)$/i.test(part) &&
    !/\.(key|pem|p12|pfx|kdbx)$/i.test(part));
}

function unpack(manifest, archive, dest) {
  if (manifest.schema !== 1 || !revision.test(manifest.commit) || !Array.isArray(manifest.files) ||
      sha(archive) !== manifest.sha256) throw Error('Source archive verification failed.');
  const data = zlib.gunzipSync(archive, { maxOutputLength: MAX });
  let offset = 0;
  const paths = new Set();
  const verified = manifest.files.map(file => {
    if (!allowed(file.path) || paths.has(file.path.toLowerCase()) || !Number.isSafeInteger(file.size) ||
        file.size < 0 || offset + file.size > data.length) throw Error('Invalid source entry.');
    paths.add(file.path.toLowerCase());
    const bytes = data.subarray(offset, offset += file.size);
    if (sha(bytes) !== file.sha256) throw Error('Source entry checksum mismatch.');
    return { name: path.join(dest, file.path), bytes, mode: file.executable ? 0o700 : 0o600 };
  });
  if (!paths.has('compose.yaml') || !paths.has('hosted/dockerfile') || offset !== data.length)
    throw Error('Incomplete deployment source.');
  fs.mkdirSync(dest, { mode: 0o700 });
  for (const {name, bytes, mode} of verified) {
    fs.mkdirSync(path.dirname(name), {recursive: true, mode: 0o700});
    fs.writeFileSync(name, bytes, {mode, flag: 'wx'});
  }
}
module.exports = { sha, allowed, MAX, revision, unpack };
