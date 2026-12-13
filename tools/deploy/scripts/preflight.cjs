'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const {unpack,sha} = require('../lib/source.cjs');
const base = path.resolve(__dirname,'..');
const root = path.resolve(base,'../..');
const packaged = process.argv[2] === '--packaged';
const resources = path.join(base,'dist/win-unpacked/resources');
const read = name => fs.readFileSync(path.join(base,name));
const packed = name => require('@electron/asar').extractFile(path.join(resources,'app.asar'),name);
const manifest = JSON.parse(packaged ? packed('bundle/manifest.json') : read('bundle/manifest.json'));
const git = (...args) => execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();
assert.equal(manifest.commit,git('rev-parse','HEAD'),'The checkout moved during packaging.');
assert.equal(git('status','--porcelain','--untracked-files=no','--','tools/deploy','app/ui/kit.js',
  'app/ui/kit.css','app/ui/fonts','app/ui/brand','app/ui/lib/match.js'),'','Deployment resources have uncommitted edits.');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'glass-pack-'));
try {
  const dest = path.join(tmp,'src');
  unpack(manifest,packaged ? fs.readFileSync(path.join(resources,'source.gz')) : read('bundle/source.gz'),dest);
  for (const file of ['compose.yaml','hosted/Dockerfile','appliance/build.sh','app/ui/brand/glass.ico',
    'app/ui/brand/glass-256.png','tools/deploy/main.cjs','tools/deploy/scripts/media.ps1']) {
    assert.ok(fs.statSync(path.join(dest,file)).size > 0,file);
  }
  if (packaged) {
    assert.equal(JSON.parse(packed('package.json')).version,process.argv[3]);
    const providers = fs.readdirSync(path.join(base,'lib')).filter(name => name.endsWith('.cjs')).map(name => 'lib/' + name);
    for (const name of ['main.cjs','preload.cjs',...providers,'ui/index.html','ui/app.css','ui/app.js','ui/copy.js'])
      assert.equal(sha(packed(name)),sha(read(name)),name);
    for (const name of ['kit.css','kit.js','lib/match.js','brand/glass-256.png'])
      assert.equal(sha(fs.readFileSync(path.join(resources,'kit',name))),sha(read('../../app/ui/' + name)),name);
    assert.equal(sha(fs.readFileSync(path.join(resources,'media.ps1'))),sha(read('scripts/media.ps1')));
  }
  console.log('Deployment ' + (packaged ? 'package' : 'source') + ' verified for ' + manifest.commit);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
