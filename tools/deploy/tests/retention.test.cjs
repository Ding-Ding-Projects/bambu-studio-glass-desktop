'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert/strict');
const {provider} = require('../lib/aws.cjs');
const {confirmation} = require('../lib/retention.cjs');

function simulated(extra = {}) {
  const p = {id:'glass-' + 'a'.repeat(24),target:'ami',commit:'c'.repeat(40),
    ami:'ami-12345678',snapshot:'snap-87654321',account:'123456789012',profile:'test',region:'us-east-1'};
  p.stack = 'arn:aws:cloudformation:' + p.region + ':' + p.account + ':stack/' + p.id + '/id';
  p.arn = 'arn:aws:sts::' + p.account + ':assumed-role/example/person';
  const Tags = [{Key:'GlassInstance',Value:p.id}];
  const history = [],saved = [];
  let image = {OwnerId:p.account,ImageId:p.ami,Name:p.id + '-' + p.commit,Tags,
    BlockDeviceMappings:[{Ebs:{SnapshotId:p.snapshot}}]};
  let snapshot = {OwnerId:p.account,SnapshotId:p.snapshot,Tags};
  const ctx = {save:r => saved.push(structuredClone(r)),run:async (_,args) => {
    const key = args[1];
    history.push(key);
    const data = {
      'get-caller-identity':{Account:p.account,Arn:p.arn},
      'describe-stacks':{Stacks:[{StackId:p.stack,Tags}]},
      'describe-snapshots':{Snapshots:snapshot ? [snapshot] : []},
      'describe-images':{Images:image ? [image] : []},
      'describe-snapshot-attribute':{CreateVolumePermissions:[]},
      'describe-image-attribute':{LaunchPermissions:[]},
      'describe-instances':{Reservations:[]},
      'delete-stack':{},'wait':{},'delete-snapshot':{},'deregister-image':{},
      ...extra
    };
    if (key === 'deregister-image') image = undefined;
    if (key === 'delete-snapshot') snapshot = undefined;
    assert.ok(Object.hasOwn(data,key),key);
    return JSON.stringify(data[key]);
  }};
  return {p,history,saved,service:provider(p,ctx)};
}
test('Stack removal records and verifies both retained IDs, then requires separate explicit deletion',async () => {
  const {p,history,saved,service} = simulated();
  await service.act('remove');
  assert.equal(saved[0].retired,true);
  assert.equal(saved[0].ami,p.ami);
  assert.equal(saved[0].snapshot,p.snapshot);
  assert.equal(history.filter(x => x === 'describe-images').length,2);
  assert.match(await service.act('verifyRetained'),/ami-12345678.*snap-87654321/);
  await assert.rejects(service.act('purgeRetained',{confirm:p.id}),/Confirm/);
  assert.ok(!history.includes('delete-snapshot'));
  await service.act('purgeRetained',{confirm:confirmation(p)});
  assert.ok(history.indexOf('deregister-image') < history.indexOf('delete-snapshot'));
  assert.deepEqual(history.slice(-2),['describe-snapshots','describe-images']);
});
test('A missing, foreign, shared or in-use resource blocks both destructive actions',async () => {
  for (const override of [
    {'describe-images':{Images:[]}},
    {'describe-snapshots':{Snapshots:[{OwnerId:'987654321012',SnapshotId:'snap-87654321'}]}},
    {'describe-snapshot-attribute':{CreateVolumePermissions:[{}]}},
    {'describe-image-attribute':{LaunchPermissions:[{}]}},
    {'describe-instances':{Reservations:[{}]}}
  ]) {
    const {p,service,history} = simulated(override);
    p.retired = true;
    await assert.rejects(service.act('purgeRetained',{confirm:confirmation(p)}));
    assert.ok(!history.includes('delete-snapshot') && !history.includes('deregister-image'));
  }
});
