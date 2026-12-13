'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const {asset,appliance} = require('../lib/appliance.cjs');
const {download} = require('../lib/release-download.cjs');
const {sha} = require('../lib/source.cjs');
const {image} = require('../lib/compose.cjs');

const commit = 'a'.repeat(40);
const p = {target:'virtualbox',commit};
const name = asset(p);
const sums = 'APPLIANCE-SHA256SUMS.txt';
const tag = 'v0.1.23-ci.23';
const part = i => name + '.part-' + String(i).padStart(3,'0');
function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),'glass-download-'));
  t.after(() => fs.rmSync(temp,{recursive:true,force:true}));
  const chunks = ['first','second','third'];
  const contents = new Map(chunks.map((text,i) => [part(i),text]));
  const whole = chunks.join('');
  contents.set(sums,[...contents,[name,whole]].map(([key,value]) => sha(value) + '  ' + key).join('\n'));
  const meta = key => ({name:key,size:contents.get(key).length,digest:'sha256:' + sha(contents.get(key)),state:'uploaded'});
  const info = {tag_name:tag,target_commitish:commit,draft:false,prerelease:false,assets:[...contents.keys()].reverse().map(meta)};
  const requests = [];
  const config = {};
  const controller = new AbortController();
  const ctx = {temp,signal:controller.signal,run:async (bin,args) => {
    assert.equal(bin,'gh');
    if (args[1].includes('/releases?')) {
      if (args[1].endsWith('page=1')) return JSON.stringify({count:100,items:[
        {tag:'slicer-v0.1.23',files:[sums,name]},{tag:'v0.1.24-ci.24',files:['SHA256SUMS.txt']},
        {tag:'../../outside',files:[sums,name]}
      ]});
      assert.ok(args.at(-1).includes(commit));
      return JSON.stringify({count:1,items:[{tag,files:[sums,part(0)]}]});
    }
    if (args[1].includes('/commits/')) return JSON.stringify({sha:commit});
    if (args[0] === 'api') {
      assert.ok(args[1].endsWith('/tags/' + tag));
      return JSON.stringify(info);
    }
    assert.deepEqual(args.slice(0,3),['release','download',tag]);
    const key = args.at(-1);
    requests.push(key);
    const dir = args[args.indexOf('--dir') + 1];
    assert.equal(path.dirname(dir),temp);
    assert.ok(contents.has(key));
    fs.writeFileSync(path.join(dir,key),contents.get(key));
    if (config.cancel === key) controller.abort();
  }};
  return {ctx,info,contents,requests,whole,config,meta};
}

test('Find the desktop release across pages and assemble verified parts in numeric order',async t => {
  const {ctx,requests,whole} = fixture(t);
  assert.equal(fs.readFileSync(await appliance(p,ctx),'utf8'),whole);
  assert.deepEqual(requests,[sums,part(0),part(1),part(2)]);
  assert.deepEqual(fs.readdirSync(ctx.temp),[name]);
});
test('Reject missing, malformed, repeated, oversized, mixed or digestless parts before any download',async t => {
  for (const mutate of [
    a => a.splice(2,1), a => a.push({...a[1]}), a => {a[1].size = 1_000_000_001;},
    a => {a[1].size = 0;},a => {a[1].name = name + '.part-01';},a => {a[1].name = name + '.part-../../file';},
    a => {delete a[1].digest;},a => {a[1].state = 'new';},a => a.push({...a[1],name}),
    a => {a[0].size = 2 ** 21;},a => a.push({...a[0]})
  ]) {
    const {ctx,info,requests} = fixture(t);
    mutate(info.assets);
    await assert.rejects(appliance(p,ctx));
    assert.deepEqual(requests,[]);
    assert.deepEqual(fs.readdirSync(ctx.temp),[]);
  }
});
test('Failure and cancellation leave no partial appliance, even when the last part is corrupt',async t => {
  for (const variant of ['manifest','part','size','disagreement','whole','cancel','extra']) {
    const {ctx,contents,requests,whole,config,info,meta} = fixture(t);
    if (variant === 'manifest') contents.set(sums,contents.get(sums).replace(/^./,'!'));
    if (variant === 'part') contents.set(part(2),'THIRD');
    if (variant === 'size') contents.set(part(2),'shorter?');
    if (variant === 'disagreement') info.assets[1].digest = 'sha256:' + '0'.repeat(64);
    if (variant === 'whole' || variant === 'extra') {
      const lines = contents.get(sums);
      contents.set(sums,variant === 'whole' ? lines.replace(sha(whole),sha('other')) : lines + '\n' + sha('more') + '  ' + part(3));
      info.assets[0] = meta(sums);
    }
    if (variant === 'cancel') config.cancel = part(1);
    await assert.rejects(appliance(p,ctx));
    assert.deepEqual(fs.readdirSync(ctx.temp),[],variant);
    if (variant === 'disagreement' || variant === 'extra') assert.deepEqual(requests,[sums]);
  }
});
test('Never replace an existing file, accept an arbitrary pathname, or use a mismatched release',async t => {
  const {ctx,info,requests} = fixture(t);
  await assert.rejects(download(commit,'../' + name,ctx),/Unknown/);
  info.draft = true;
  await assert.rejects(appliance(p,ctx),/tag/);
  info.draft = false;
  info.target_commitish = 'b'.repeat(40);
  await assert.rejects(appliance(p,ctx),/tag/);
  assert.deepEqual(requests,[]);
  info.target_commitish = commit;
  const file = path.join(ctx.temp,name);
  fs.writeFileSync(file,'keep');
  await assert.rejects(appliance(p,ctx),{code:'EEXIST'});
  assert.equal(fs.readFileSync(file,'utf8'),'keep');
  assert.deepEqual(fs.readdirSync(ctx.temp),[name]);
});
test('Published multi-platform pulls use a full revision tag and check OCI source version for both architectures',async () => {
  const source = path.resolve(__dirname,'../../..');
  const version = require('../../../app/package.json').version + '-' + commit.slice(0,12);
  const ref = 'ghcr.io/ding-ding-projects/bambu-studio-glass-desktop:sha-' + commit;
  for (const architecture of ['amd64','arm64']) {
    const calls = [];
    const labels = {'org.opencontainers.image.revision':commit,'org.opencontainers.image.version':version};
    const docker = async args => {
      calls.push(args);
      return JSON.stringify([{Config:{Labels:labels},Id:'sha256:' + '0'.repeat(64),Os:'linux',Architecture:architecture}]);
    };
    await image({commit},docker,source,'linux/' + architecture);
    assert.deepEqual(calls,[['pull',ref],['image','inspect',ref]]);
    labels['org.opencontainers.image.version'] = 'different';
    await assert.rejects(image({commit},docker,source),/version/);
    labels['org.opencontainers.image.revision'] = 'b'.repeat(40);
    await assert.rejects(image({commit},docker,source),/revision/);
  }
});
