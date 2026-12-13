'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
// All TLS responses, provider commands and user actions are offline fixtures.
const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {manager} = require('../lib/manager.cjs');
const {fingerprint} = require('../lib/virtual.cjs');
const {plan} = require('../lib/plan.cjs');

const ip = '192.168.1.35';
const pin = fingerprint('ab'.repeat(32));
const peerIp = '100.100.0.5';
const peerPin = fingerprint('cd'.repeat(32));
function fixture() {
  const p = plan({name:'A',target:'virtualbox',bridge:'Example'},'1'.repeat(40));
  p.uuid = 'b'.repeat(36);
  const shared = [],calls = [],saved = [];
  const config = {owner:403,login:'ok\n',pin,peerPin};
  const db = {list:() => [structuredClone(p)],save:r => {
    for (const key of Object.keys(p)) delete p[key];
    Object.assign(p,structuredClone(r));
    saved.push(structuredClone(r));
  }};
  const ctx = {
    home:'unused',save:db.save,
    run:async (_,args) => {
      if (args[0] === 'showvminfo') return 'name="' + p.id + '"\nUUID="' + p.uuid + '"';
      if (args[0] === 'getextradata') return 'Value: ' + p.id;
      throw Error('Unexpected VM action');
    },
    share:(method,url) => shared.push({method,url}),
    get:(url,opts,respond) => {
      assert.equal(opts.agent,false);
      assert.equal(opts.headers,undefined);
      calls.push(url.href);
      const req = new EventEmitter();
      req.destroy = err => req.emit('error',err);
      const res = new EventEmitter();
      res.destroy = () => {};
      const login = url.port === '8099';
      const owner = login && url.pathname === '/';
      res.statusCode = owner ? config.owner : 200;
      res.socket = {getPeerCertificate:() => ({fingerprint256:url.hostname === peerIp ? config.peerPin : login ? config.pin : pin})};
      queueMicrotask(() => {
        respond(res);
        res.emit('data',login ? config.login : '{"status":"ok"}');
        res.emit('end');
      });
      return req;
    }
  };
  const invoke = manager(db);
  return {p,config,calls,saved,shared,run:(action,args) => invoke(action,{id:p.id,...args},ctx)};
}
test('A guest pairs only after both HTTPS services match the console and anonymous access is blocked',async () => {
  const {run,calls,shared,saved,config} = fixture();
  await assert.rejects(run('pair',{ip,pin}),/Confirm/);
  await assert.rejects(run('openLogin'),/Verify/);
  assert.equal(calls.length,0);
  const candidate = {ip,pin,pairConsent:true};
  config.owner = 200;
  await assert.rejects(run('pair',candidate),/owner access/);
  config.owner = 401;
  config.login = 'unhealthy';
  await assert.rejects(run('pair',candidate),/not ready/);
  config.login = 'ok';
  config.pin = peerPin;
  await assert.rejects(run('pair',candidate),/certificate changed/);
  assert.equal(saved.length,0);
  config.pin = pin;
  const result = await run('pair',candidate);
  assert.equal(result.url,'https://' + ip + ':8080/');
  assert.deepEqual(calls.slice(-3),['https://' + ip + ':8080/healthz','https://' + ip + ':8099/health','https://' + ip + ':8099/']);
  assert.deepEqual(shared,[]);
  await run('openLogin');
  assert.deepEqual(shared,[{method:'open',url:'https://' + ip + ':8099/'}]);
  config.owner = 200;
  await assert.rejects(run('openLogin'),/owner access/);
  assert.equal(shared.length,1);
});
test('A tailnet address needs a separate certificate and never substitutes for LAN readiness',async () => {
  const {p,run,shared,config} = fixture();
  const consent = {pairConsent:true};
  await run('pair',{ip,pin,...consent});
  await assert.rejects(run('pairTailnet',{peerIp:'8.8.8.8',peerPin,...consent}),/private endpoint/);
  await assert.rejects(run('pairTailnet',{peerIp,peerPin:pin,...consent}),/certificate changed/);
  assert.equal(p.tailnet,undefined);
  await run('pairTailnet',{peerIp,peerPin,...consent});
  assert.deepEqual(p.tailnet,{ip:peerIp,pin:peerPin});
  await run('openTailnet');
  assert.deepEqual(shared,[{method:'open',url:'https://' + peerIp + ':8080/'}]);
  config.login = 'unavailable';
  await assert.rejects(run('openTailnet'),/not ready/);
  assert.equal(shared.length,1);
  config.login = 'ok';
  await run('pair',{ip:'192.168.1.36',pin,...consent});
  assert.equal(p.tailnet,undefined);
});
