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
test('First registration accepts exactly one private client or an explicit trusted network',() => {
  for (const target of ['local','ssh']) {
    const input = {...local,target,user:'operator'};
    assert.equal(plan(input,commit).setupClient,'');
    for (const setupClient of ['','10.1.2.4','172.16.42.3','172.31.1.5','192.168.0.20'])
      assert.equal(plan({...input,setupClient},commit).setupClient,setupClient);
    for (const setupClient of [null,false,[],42,'0.0.0.0','127.0.0.1','169.254.0.1','172.15.0.1','172.32.0.1',
      '192.168.1.999','10.0.0.1/32','10.0.0.1,10.0.0.2','10.0.0.1:8080','::1','localhost','8.8.8.8','10.0.0.1\n'])
      assert.throws(() => plan({...input,setupClient},commit),/first registration/);
  }
  for (const target of ['ecs','ami','virtualbox','vmware','usb','pi'])
    assert.throws(() => plan({...local,target,setupClient:'10.0.0.1'},commit),/first registration/);
});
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
