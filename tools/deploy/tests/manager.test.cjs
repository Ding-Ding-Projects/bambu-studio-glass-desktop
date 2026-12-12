'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {manager,logSummary,upgrade} = require('../lib/manager.cjs');
test('Only a newer, different release can replace a managed service',() => {
  const before = {target:'local',version:'1.2.9',commit:'a'.repeat(40)};
  const after = {version:'1.2.10',commit:'b'.repeat(40)};
  assert.equal(upgrade(before,after),true);
  assert.equal(upgrade({...before,target:'virtualbox'},after),false);
  assert.equal(upgrade({...before,commit:after.commit},after),false);
  for (const version of ['1.2.9','1.2.0','0.9.999','invalid',undefined]) assert.equal(upgrade(before,{...after,version}),false);
});

test('A deployment plan is immutable to the renderer and consumed only once',async () => {
  const execute = manager({list:() => []});
  const calls = [];
  const ctx = {commit:'a'.repeat(40),step:()=>{},run:async (bin,args) => {
    calls.push(args);throw Error('offline');
  }};
  const p = await execute('review',{target:'ssh',name:'Glass',ip:'10.0.0.2',user:'host',port:'8080'},ctx);
  p.ip = '8.8.8.8';
  await assert.rejects(execute('deploy',p,ctx),/offline/);
  await assert.rejects(execute('deploy',p,ctx),/Review/);
  assert.deepEqual(calls[0].slice(0,2),['--host','ssh://host@10.0.0.2']);
});
test('Unknown instances, providers and actions never reach a process',async () => {
  const execute = manager({list:() => []});
  for (const action of ['open','remove','shell','update','pair'])
    await assert.rejects(execute(action,{id:'absent'},{}),/Unknown|Choose/);
});
test('Log summaries suppress authentication lines and long opaque values',() => {
  assert.equal(logSummary('service running\ncookie = fake\n' + '0'.repeat(50)),'service running\n[redacted]\n[redacted]');
});
