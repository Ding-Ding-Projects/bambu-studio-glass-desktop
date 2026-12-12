'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {manager,logSummary} = require('../lib/manager.cjs');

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
