'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {committedSource} = require('../../../scripts/committed-source.cjs');
const zlib = require('node:zlib');
const {unpack} = require('../lib/source.cjs');

test('Source packer reads committed blobs, respects directory export-ignore and unpacks verified content', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),'glass-bundle-'));
  t.after(() => fs.rmSync(temp,{recursive:true,force:true}));
  const commit = 'd'.repeat(40);
  const entries = ['compose.yaml','hosted/Dockerfile','appliance/build.sh','excluded/readme.md','.env','.agent/private','BUILDER.md','app/file.key'];
  const objects = entries.map((file,i) => ({file,oid:i.toString(16).repeat(40)}));
  const execFileSync = (_,args,{input}) => {
    switch (args[0]) {
      case 'rev-parse': return Buffer.from(commit);
      case 'ls-tree': return Buffer.from(objects.map(({file,oid}) => '100644 blob ' + oid + '\t' + file + '\0').join(''));
      case 'check-attr': {
        assert.ok(input.split('\0').includes('excluded'));
        return Buffer.from('excluded\0export-ignore\0set\0');
      }
      case 'cat-file': {
        const ids = input.trim().split('\n');
        assert.deepEqual(Array.from(ids),objects.slice(0,3).map(o => o.oid));
        return Buffer.from(ids.map(id => id + ' blob 4\nfile\n').join(''));
      }
      default: throw Error('Unexpected command');
    }
  };
  const {commit: source, files, archive, digest} = committedSource(temp, execFileSync);
  const m = {schema: 1, commit: source, files, sha256: digest};
  assert.equal(m.commit,commit);
  assert.deepEqual(m.files.map(f => f.path),entries.slice(0,3));
  unpack(m,archive,path.join(temp,'out'));
  assert.equal(fs.readFileSync(path.join(temp,'out/appliance/build.sh'),'utf8'),'file');
  const gzip = zlib.gzipSync;
  t.mock.method(zlib, 'gzipSync', input => {
    const bytes = gzip(input);
    bytes[bytes.length - 8] ^= 1; // change just the gzip trailer checksum
    return bytes;
  });
  assert.throws(() => committedSource(temp, execFileSync), /source archive verification/i);
  zlib.gzipSync.mock.mockImplementation(() => gzip(Buffer.from('filefilefake')));
  assert.throws(() => committedSource(temp, execFileSync), /source archive verification/i);
});
