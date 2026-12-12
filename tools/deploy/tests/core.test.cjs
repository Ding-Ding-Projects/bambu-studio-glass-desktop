'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const {allowed, unpack, sha} = require('../lib/source.cjs');
const {plan,consent,unique,imageRef} = require('../lib/plan.cjs');
const {envFor,store} = require('../lib/runtime.cjs');
const {compose,image,connection} = require('../lib/compose.cjs');
const commit = 'a'.repeat(40);
const local = {target:'local',name:'Glass',ip:'10.1.2.3',port:'8080'};
test('Private, rooted, traversing, reserved and alternate stream names stay out', () => {
  for (const name of ['.env','../file','a//b','/root','stuff/.agent/file','BUILDER.md','etc/key.pem',
    'f:a','a\\b','con.txt','folder/FILE.','folder/.env.local','a/.ssh/a']) assert.equal(allowed(name),false,name);
});
test('All hashes are checked before the first file is materialized', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'glass-test-'));
  t.after(() => fs.rmSync(root,{recursive:true,force:true}));
  const dest = path.join(root,'source');
  const data = zlib.gzipSync('onetwo');
  const m = {schema:1,commit,sha256:sha(data),files:[
    {path:'compose.yaml',size:3,sha256:sha('one')},{path:'hosted/Dockerfile',size:3,sha256:sha('bad')}]};
  assert.throws(() => unpack(m,data,dest),/checksum/);
  assert.equal(fs.existsSync(dest),false);
  m.files[1].sha256 = sha('two');
  assert.throws(() => unpack(m,Buffer.from('bad'),dest),/verification/);
  unpack(m,data,dest);
  assert.equal(fs.readFileSync(path.join(dest,'hosted/Dockerfile'),'utf8'),'two');
  const db = store(path.join(root,'instances.json'));
  const rec = plan(local,commit);
  db.save(rec); assert.deepEqual(db.list(),[rec]); db.save(rec,true); assert.deepEqual(db.list(),[]);
});
test('Compose binds private addresses and rejects injected options and port collisions', () => {
  const p = plan({...local,target:'ssh',user:'deploy'},commit);
  assert.deepEqual(connection(p),['--host','ssh://deploy@10.1.2.3']);
  assert.match(imageRef(p),/:sha-a{40}$/);
  for (const extra of [{target:'ssh',user:'-option'},{ip:'127.0.0.1'},{ip:'0.0.0.0'},{ip:'8.8.8.8'},{port:65536},{digest:'latest'}])
    assert.throws(() => plan({...local,...extra},commit));
  assert.throws(() => unique([p],plan({...local,name:'second'},commit)),/already managed/);
  assert.throws(() => consent(p,{id:'other'}),/Review/);
  assert.equal(envFor().DOCKER_CONTEXT,undefined);
});
test('A moved published tag and foreign container both fail closed before management', async () => {
  const p = plan(local,commit);
  await assert.rejects(image(p,async a => a[0] === 'pull' ? '' : '[{"Config":{"Labels":{}}}]',
    path.resolve(__dirname,'../../..')),/revision/);
  const calls = [];
  const service = compose({...p,container:'b'.repeat(64)}, {run:async (bin,args) => {
    calls.push(args[2]); return 'c'.repeat(64);
  }});
  await assert.rejects(service.act('remove'),/replaced/);
  assert.deepEqual(calls,['ps']);
});
