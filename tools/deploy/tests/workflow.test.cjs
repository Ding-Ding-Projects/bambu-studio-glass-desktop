'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const assert = require('node:assert/strict');
const test = require('node:test');
const {sha} = require('../lib/source.cjs');
const {generate,project} = require('../lib/workflow.cjs');
const {stack} = require('../lib/stack.cjs');
const {manager} = require('../lib/manager.cjs');

const account = '123456789012';
const id = 'glass-' + 'a'.repeat(24);
const region = 'us-east-1';
const registry = account + '.dkr.ecr.' + region + '.amazonaws.com/example';
const target = {
  id,name:'Glass',account,region,commit:'b'.repeat(40),target:'ecs',profile:'example',
  arn:'arn:aws:sts::123456789012:assumed-role/test/user',vpc:'vpc-12345678',subnets:['subnet-aaaaaaaa','subnet-bbbbbbbb','subnet-cccccccc','subnet-dddddddd'],
  domain:'glass.example.org',zone:'Z1234567',cert:'arn:aws:acm:us-east-1:123456789012:certificate/11111111-1111-1111-1111-111111111111',
  client:'10.0.0.2/32',stack:'arn:aws:cloudformation:' + region + ':' + account + ':stack/' + id + '/' + 'a'.repeat(36),
  outputs:{Registry:registry,Image:registry + '@sha256:' + 'f'.repeat(64),Execution:'arn:aws:iam::123456789012:role/example',
    Service:'example-service',Cluster:'example-cluster',
    Balancer:'arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/app/example/abc',
    Group:'arn:aws:elasticloadbalancing:us-east-1:123456789012:targetgroup/example/abc'}
};
const options = {id,project,confirm:id,optIn:true,role:'arn:aws:iam::123456789012:role/' + id + '-update'};
test('Workflow export is local, validates its binding before OIDC and narrows the session to the exact service',async () => {
  const db = {list:() => [target]};
  const calls = [];
  const draft = await manager(db)('workflow',options,{exportDraft:data => {calls.push(data);return 'preview';}});
  assert.equal(draft.workflow,'preview');
  const [{config,text,environment}] = calls;
  assert.ok(text.includes(sha(config)));
  assert.ok(text.includes(environment));
  assert.ok(text.indexOf(sha(config)) < text.indexOf('configure-aws-credentials'));
  assert.ok(!text.includes(account) && !text.includes(target.domain) && !text.includes(target.stack));
  assert.ok(!text.includes('pull_request'));
  for (const marker of ['branches: [main]','VERSION=','VCS_REF=','docker push','--use-previous-template','GlassImage',
    'services-stable','describe-target-health','id-token: write','inline-session-policy']) assert.ok(text.includes(marker),marker);
  const policy = JSON.parse(JSON.parse(config).policy);
  const update = policy.Statement.find(s => s.Action.includes('ecs:UpdateService'));
  assert.ok(update.Resource.endsWith('/example-cluster/example-service'));
  assert.ok(!policy.Statement.some(s => [s.Action].flat().some(a => a.endsWith('*'))));
  const template = stack(target,target.outputs.Image);
  assert.equal(template.Parameters.GlassImage.Default,target.outputs.Image);
  assert.deepEqual(template.Resources.Task.Properties.ContainerDefinitions[0].Image,{Ref:'GlassImage'});
  assert.deepEqual(template.Outputs.Image.Value,{Ref:'GlassImage'});
});
test('No draft for an unapproved role, foreign account, inactive target or unreviewed selection',() => {
  for (const patch of [{confirm:'other'},{optIn:false},{project:'other'},{role:options.role + '-other'}])
    assert.throws(() => generate(target,{...options,...patch}));
  for (const patch of [{account:'000000000000'},{target:'ami'},{retired:true},{outputs:{...target.outputs,Service:'*'}}])
    assert.throws(() => generate({...target,...patch},options));
});
test('Generated session policy fits the AWS limit with generated stack resource names',() => {
  const p = structuredClone(target);
  const repo = p.outputs.Registry.replace('example',p.id + '-registry-' + 'r'.repeat(12));
  Object.assign(p.outputs,{Registry:repo,Image:repo + '@sha256:' + 'f'.repeat(64),
    Service:p.id + '-Service-' + 's'.repeat(12),Cluster:p.id + '-Cluster-' + 'c'.repeat(12),
    Execution:p.outputs.Execution.replace('example',p.id + '-Execution-' + 'a'.repeat(12))});
  assert.ok(JSON.parse(generate(p,options).config).policy.length <= 2048);
});
