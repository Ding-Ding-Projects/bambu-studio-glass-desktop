'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
// A stateful in-memory engine. No network listener, container or real host.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {compose,owner} = require('../lib/compose.cjs');
const {plan} = require('../lib/plan.cjs');

test('Compose checks the running image, pins TLS, restores a failed update and preserves storage', async t => {
  const old = 'a'.repeat(40);
  const next = 'b'.repeat(40);
  const p = plan({target:'ssh',user:'glass',ip:'10.0.0.2',name:'Example',port:8787,
    setupClient:'10.0.0.9',printerHosts:'10.0.0.7',monitorUrls:'https://10.0.0.8:8790'},old);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),'glass-compose-'));
  fs.mkdirSync(path.join(temp,'app'));
  fs.writeFileSync(path.join(temp,'app/package.json'),'{"version":"0.1.0"}');
  t.after(() => fs.rmSync(temp,{recursive:true,force:true}));
  const cert = fs.readFileSync(path.resolve(__dirname,'../../../app/tests/fixtures/test-printer.crt'),'utf8');
  const commands = [];
  const revisions = [];
  let state;
  let count = 0;
  let saved;
  const ctx = {
    commit:next,temp,source:async () => temp,step:() => {},save:r => { saved = structuredClone(r); },
    healthAttempts:1,verify:async record => {
      revisions.push(record.commit);
      if (record.commit === next) throw Error('not ready');
      return 'https://10.0.0.2:8787/';
    },
    run:async (exe,args,opts) => {
      assert.equal(exe,'docker');
      assert.deepEqual(args.slice(0,2),['--host','ssh://glass@10.0.0.2']);
      const cmd = args[2];
      commands.push(cmd);
      switch (cmd) {
        case 'ps': return state?.Id || '';
        case 'pull': case 'volume': case 'info': return '';
        case 'network':
          return args[3] === 'inspect' ? JSON.stringify([{Id:'net',Labels:{'com.docker.compose.project':p.id},Containers:{}}]) : '';
        case 'image': {
          const revision = args.at(-1).split(':sha-')[1];
          return JSON.stringify([{Id:'sha256:' + revision[0].repeat(64),Config:{Labels:{
            'org.opencontainers.image.revision':revision,'org.opencontainers.image.version':'0.1.0-' + revision.slice(0,12)}}}]);
        }
        case 'compose': {
          assert.equal(opts.env.GLASS_PORT,'8787');
          assert.equal(opts.env.GLASS_BIND,p.ip);
          assert.equal(opts.env.GLASS_SETUP_CLIENT,'10.0.0.9');
          assert.equal(opts.env.BSG_PRINTER_HOSTS,'10.0.0.7');
          assert.equal(opts.env.BSG_MONITOR_URLS,'https://10.0.0.8:8790/');
          assert.ok(args.includes('--no-build'));
          assert.equal(args.at(-1),'glass');
          const labels = JSON.parse(fs.readFileSync(path.join(temp,'instance.json'),'utf8')).services.glass.labels;
          assert.equal(labels[owner],p.id);
          state = {Id:String(++count).repeat(64),Image:opts.env.GLASS_IMAGE,State:{Running:true},
            Config:{Labels:{...labels,'com.docker.compose.service':'glass','com.docker.compose.project':p.id}}};
          return '';
        }
        case 'inspect': return JSON.stringify([state]);
        case 'exec': return cert;
        case 'stop': state.State.Running = false; return '';
        case 'rm': state = undefined; return '';
        default: throw Error('Unplanned operation ' + cmd);
      }
    }
  };
  const service = compose(p,ctx);
  assert.equal(await service.deploy(),'https://10.0.0.2:8787/');
  assert.match(saved.pin,/^([A-F0-9]{2}:){31}[A-F0-9]{2}$/);
  await assert.rejects(service.act('update'),/restored and verified/);
  assert.equal(saved.commit,old);
  assert.equal(saved.setupClient,'10.0.0.9');
  assert.equal(commands.filter(c => c === 'compose').length,3);
  assert.equal(saved.container,state.Id);
  assert.deepEqual(revisions,[old,next,old]);
  await service.act('remove');
  assert.equal(state,undefined);
  assert.equal(commands.filter(c => c === 'volume').length,1);
});
