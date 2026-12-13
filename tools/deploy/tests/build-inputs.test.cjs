'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {plan} = require('../lib/plan.cjs');
const {image,buildRef} = require('../lib/compose.cjs');
const {appliance,asset} = require('../lib/appliance.cjs');
const {sha} = require('../lib/source.cjs');
const commit = '1'.repeat(40);
const version = '2.3.4-' + commit.slice(0,12);
const id = 'sha256:' + '2'.repeat(64);
function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),'glass-build-'));
  t.after(() => fs.rmSync(temp,{recursive:true,force:true}));
  fs.mkdirSync(path.join(temp,'app'));
  fs.writeFileSync(path.join(temp,'app/package.json'),'{"version":"2.3.4"}');
  return temp;
}
function inspected(arch,tag = version) {
  return JSON.stringify([{Id:id,Os:'linux',Architecture:arch,Config:{Labels:{
    'org.opencontainers.image.revision':commit,'org.opencontainers.image.version':tag}}}]);
}
test('Local, SSH and cloud builds derive both OCI labels from the carried source',async t => {
  const temp = fixture(t);
  for (const target of ['local','ssh','ecs']) {
    const p = {target,id:'glass-test',commit,version:'2.3.99',build:true};
    const calls = [];
    const docker = async args => {calls.push(args);return inspected('amd64');};
    assert.equal(await image(p,docker,temp,'linux/amd64'),id);
    assert.ok(calls[0].includes('VERSION=' + version));
    assert.ok(calls[0].includes('VCS_REF=' + commit));
    assert.equal(calls[0].at(-2),buildRef(p));
    await assert.rejects(image(p,async () => inspected('amd64','2.3.99'),temp),/version mismatch/);
    await assert.rejects(image(p,async () => inspected('arm64'),temp,'linux/amd64'),/platform/);
  }
});
test('Local appliance preparation consumes the inspected tag from the same WSL engine',async t => {
  const temp = fixture(t);
  const p = {target:'virtualbox',build:true,id:'glass-example',commit};
  const calls = [];
  const ctx = {temp,source:async () => temp,run:async (exe,args) => {
    assert.equal(exe,'wsl.exe');
    calls.push(args);
    if (args.includes('wslpath')) return '/mnt/test';
    if (args.includes('bash')) {
      assert.equal(args.at(-1),buildRef(p));
      fs.writeFileSync(path.join(temp,asset(p)),'test');
      fs.writeFileSync(path.join(temp,'SHA256SUMS.txt'),sha('test') + '  ' + asset(p));
    }
    if (args.includes('--format')) return id;
    return inspected('amd64');
  }};
  await appliance(p,ctx);
  assert.deepEqual(calls.slice(2).map(args => args[3]),['docker','docker','bash','docker']);
  assert.ok(calls[2].includes('linux/amd64'));
});
test('Device approvals reject public, ambiguous, credentialed, path and unencrypted addresses',() => {
  const raw = {target:'local',name:'Test',ip:'10.0.0.2',port:8080};
  for (const printerHosts of ['*','10.0.0.0/8','localhost','8.8.8.8','10.0.0.1,','10.0.0.1,10.0.0.1'])
    assert.throws(() => plan({...raw,printerHosts},commit));
  for (const monitorUrls of ['http://10.0.0.1','https://localhost','https://127.0.0.1','https://8.8.8.8','https://a@10.0.0.1',
    'https://10.0.0.1/a','https://10.0.0.1?x','https://10.0.0.1:65536','https://10.0.0.1:0','https://10.0.0.1#x'])
    assert.throws(() => plan({...raw,monitorUrls},commit));
  const p = plan({...raw,printerHosts:'10.0.0.3, 192.168.1.10',monitorUrls:'https://172.18.0.3:8443'},commit);
  assert.equal(p.printerHosts,'10.0.0.3,192.168.1.10');
  assert.equal(p.monitorUrls,'https://172.18.0.3:8443/');
});
