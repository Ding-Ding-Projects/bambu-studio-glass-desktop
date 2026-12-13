'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { plan,consent } = require('../lib/plan.cjs');
const { selection,flash } = require('../lib/media.cjs');
const { virtualMachine,fingerprint } = require('../lib/virtual.cjs');
const { appliance,reference,asset } = require('../lib/appliance.cjs');
const { sha } = require('../lib/source.cjs');
const commit = '4'.repeat(40);
const disk = {id:'a'.repeat(64),number:4,name:'USB',bytes:16777216,sector:512};
test('The reviewed disk must still be present and the erase phrase must match exactly', async () => {
  const raw = {name:'Card',target:'pi'};
  assert.throws(() => plan(raw,commit),/disk/);
  const p = plan({...raw,disk:disk.id},commit);
  Object.assign(p,await selection({run:async () => JSON.stringify([disk])},p));
  assert.throws(() => consent(p,{id:p.id,erase:'ERASE 5 16777216'}),/Confirm/);
  consent(p,{id:p.id,erase:'ERASE 4 16777216'});
  let writes = 0;
  const ctx = {run:async () => '[]',step:()=>{},appliance:async () => __filename,atomic:async () => { writes++; }};
  await assert.rejects(flash(p,ctx),/again/);
  assert.equal(writes,0);
});
test('Media helper requires removable hardware, lock and readback', () => {
  const script = fs.readFileSync(path.resolve(__dirname,'../scripts/media.ps1'),'utf8');
  for (const marker of ['IsBoot','IsSystem','MediaType','IsReadOnly','Get-ConfirmedDrive','0x90018','Flush($true)','TransformFinalBlock'])
    assert.ok(script.includes(marker));
});
test('Image selection matches target and verifies release, tag and exact checksum',async t => {
  assert.match(asset({target:'virtualbox'}),/x86_64\.ova$/);
  assert.match(asset({target:'usb'}),/x86_64\.img\.gz$/);
  const p = {target:'pi',commit};
  const name = asset(p);
  assert.match(name,/arm64\.img\.gz$/);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),'glass-test-'));
  t.after(() => fs.rmSync(temp,{recursive:true,force:true}));
  const gz = zlib.gzipSync(Buffer.alloc(512));
  const sums = sha(gz) + '  ' + name + '\n';
  assert.throws(() => reference(sums + sums,name),/ambiguous/);
  let tagCommit = 'b'.repeat(40);
  const ctx = {temp,run:async (bin,args) => {
    if (args[1].includes('/releases?')) return JSON.stringify({count:1,items:[{tag:'v0.1.2-ci.2',files:[name,'SHA256SUMS.txt']}]});
    if (args[1].includes('/commits/')) return JSON.stringify({sha:tagCommit});
    if (args[0] === 'api') return JSON.stringify({draft:false,prerelease:false,tag_name:'v0.1.2-ci.2',target_commitish:commit,assets:[
      {name,state:'uploaded',size:gz.length,digest:'sha256:' + sha(gz)},
      {name:'SHA256SUMS.txt',state:'uploaded',size:sums.length}
    ]});
    const requested = args.at(-1);
    fs.writeFileSync(path.join(args[args.indexOf('--dir') + 1],requested),requested === name ? gz : sums);
  }};
  await assert.rejects(appliance(p,ctx),/tag/);
  tagCommit = commit;
  assert.equal(fs.statSync(await appliance(p,ctx)).size,512);
});
test('A changed VM marker prevents a stop or removal', async () => {
  const p = {id:'glass-test',target:'virtualbox',uuid:'a'.repeat(36)};
  const calls = [];
  const service = virtualMachine(p,{home:os.tmpdir(),run:async (_,args) => {calls.push(args[0]); return 'foreign';}});
  await assert.rejects(service.act('remove'),/ownership/);
  assert.deepEqual(calls,['showvminfo']);
  assert.throws(() => fingerprint(''),/SHA-256/);
  assert.equal(fingerprint('ab'.repeat(32)),Array(32).fill('AB').join(':'));
});
