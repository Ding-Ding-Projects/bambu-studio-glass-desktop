'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const { committedSource } = require('../../../scripts/committed-source.cjs');

const { commit, files, archive, digest } = committedSource(path.resolve(__dirname, '../../..'));
if (!['hosted/Dockerfile','compose.yaml','appliance/build.sh'].every(p => files.some(f => f.path === p)))
  throw Error('Commit the hosted and appliance sources before packaging.');
const dir = path.resolve(__dirname, '../bundle');
fs.mkdirSync(dir, {recursive: true});
fs.writeFileSync(path.join(dir, 'source.gz'), archive);
fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ schema: 1, commit, sha256: digest, files }));
console.log('Deployment source:', commit, files.length, 'verified blobs');
