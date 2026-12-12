'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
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
  const js = fs.readFileSync(path.resolve(__dirname,'../scripts/bundle.cjs'),'utf8');
  vm.runInNewContext(js,{Buffer,console:{log:()=>{}},__dirname:path.join(temp,'scripts'),
    require:id => id === 'node:child_process' ? {execFileSync} : require(id)});
  const bundle = path.join(temp,'bundle');
  const m = JSON.parse(fs.readFileSync(path.join(bundle,'manifest.json')));
  assert.equal(m.commit,commit);
  assert.deepEqual(m.files.map(f => f.path),entries.slice(0,3));
  unpack(m,fs.readFileSync(path.join(bundle,'source.gz')),path.join(temp,'out'));
  assert.equal(fs.readFileSync(path.join(temp,'out/appliance/build.sh'),'utf8'),'file');
});
