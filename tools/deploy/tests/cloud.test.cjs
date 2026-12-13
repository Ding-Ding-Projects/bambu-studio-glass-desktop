'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { stack } = require('../lib/stack.cjs');
const { provider,signIn } = require('../lib/aws.cjs');
const { plan,consent } = require('../lib/plan.cjs');
const commit = 'c'.repeat(40);
const raw = {
  target:'ecs',name:'Test',account:'123456789012',region:'us-east-1',profile:'lab',
  arn:'arn:aws:sts::123456789012:assumed-role/example/person',
  vpc:'vpc-aaaaaaaa',subnetA:'subnet-bbbbbbbb',subnetB:'subnet-cccccccc',privateA:'subnet-dddddddd',privateB:'subnet-eeeeeeee',
  cert:'arn:aws:acm:us-east-1:123456789012:certificate/11111111-1111-1111-1111-111111111111',
  domain:'glass.example.org',zone:'Z12345678',client:'10.0.0.5/32'
};
test('Private ECS device approvals require local endpoint scope and separate review, never imply network routing',() => {
  const inputs = {...raw,printerHosts:'192.168.30.12, 10.60.40.23',monitorUrls:'https://172.16.4.9:8790',allowOwnerTargets:true};
  const p = plan(inputs,commit);
  const review = {id:p.id,account:p.account,cost:true};
  assert.throws(() => consent(p,review),/private device/);
  assert.throws(() => consent(p,{...review,cost:false,deviceConsent:true}),/billing/);
  consent(p,{...review,deviceConsent:true});
  const resources = stack(p,'payload').Resources;
  const env = Object.fromEntries(resources.Task.Properties.ContainerDefinitions[0].Environment.map(({Name,Value}) => [Name,Value]));
  assert.equal(env.BSG_PRINTER_HOSTS,'192.168.30.12,10.60.40.23');
  assert.equal(env.BSG_MONITOR_URLS,'https://172.16.4.9:8790/');
  assert.equal(env.BSG_ALLOW_OWNER_TARGETS,'1');
  assert.ok(!Object.values(resources).some(r => /Route$|Gateway|Peering/.test(r.Type)));
  const baseline = stack({...p,allowOwnerTargets:false,printerHosts:'',monitorUrls:''},'payload').Resources;
  assert.deepEqual(resources.Workload,baseline.Workload);
  assert.deepEqual(resources.Edge,baseline.Edge);
  assert.deepEqual(resources.Service,baseline.Service);
});
test('ECS starts with no device authorization and rejects exposure changes or malformed input',() => {
  for (const exposure of [false,true]) {
    const p = plan({...raw,public:exposure},commit);
    const R = stack(p,'payload').Resources;
    const env = Object.fromEntries(R.Task.Properties.ContainerDefinitions[0].Environment.map(({Name,Value}) => [Name,Value]));
    assert.equal(env.BSG_ALLOW_OWNER_TARGETS,'0');
    assert.equal(env.BSG_PRINTER_HOSTS,'');
    assert.equal(env.BSG_MONITOR_URLS,'');
  }
  for (const patch of [{target:'ami',allowOwnerTargets:true},{public:true,printerHosts:'10.0.1.2'},
    {public:true,allowOwnerTargets:true},{public:true,monitorUrls:'https://10.0.5.6/'},
    {allowOwnerTargets:'true'},{printerHosts:'10.0.1.255'},{printerHosts:'10.0.2.0'},
    {monitorUrls:'https://user@10.0.0.3'},{monitorUrls:'http://10.0.0.3'}])
    assert.throws(() => plan({...raw,...patch},commit));
  assert.throws(() => stack({...plan(raw,commit),public:true,allowOwnerTargets:true},'payload'),/internal ECS/);
});
test('Billing and exposure require separate consent for the reviewed instance', () => {
  const p = plan({...raw,public:true},commit);
  const approval = {id:p.id,account:p.account};
  assert.throws(() => consent(p,approval),/billing/);
  assert.throws(() => consent(p,{...approval,cost:true}),/internet/);
  consent(p,{...approval,cost:true,exposure:true});
  for (const extra of [{client:'0.0.0.0/0'},{region:'eu-west-2'},{account:'111111111111'},{profile:'--endpoint-url'}])
    assert.throws(() => plan({...raw,...extra},commit));
});
test('Cloud resources restrict ingress and retain data during rollback', () => {
  for (const target of ['ami','ecs']) {
    const p = plan({...raw,target},commit);
    assert.equal(Object.keys(stack(p).Resources).length,1);
    const R = stack(p,'payload').Resources;
    assert.equal(R.Balancer.Properties.Scheme,'internal');
    assert.equal(R.Listener.Properties.Protocol,'HTTPS');
    assert.equal(R.Edge.Properties.SecurityGroupIngress[0].CidrIp,raw.client);
    assert.deepEqual(R.Workload.Properties.SecurityGroupIngress[0].SourceSecurityGroupId,{Ref:'Edge'});
    assert.equal(R.Group.Properties.HealthCheckPath,'/healthz');
    if (target === 'ecs') {
      assert.equal(R.Data.DeletionPolicy,'Retain');
      assert.equal(R.Data.Properties.Encrypted,true);
      assert.equal(R.Access.Properties.PosixUser.Uid,'10001');
      assert.deepEqual(R.Task.Properties.Volumes[0].EFSVolumeConfiguration.AuthorizationConfig.AccessPointId,{Ref:'Access'});
      assert.equal(R.Service.Properties.NetworkConfiguration.AwsvpcConfiguration.AssignPublicIp,'DISABLED');
    } else {
      assert.equal(R.Machine.Properties.NetworkInterfaces[0].AssociatePublicIpAddress,false);
      assert.equal(R.Machine.Properties.MetadataOptions.HttpTokens,'required');
      assert.equal(R.ImportBucket.Properties.BucketName,p.id + '-import');
    }
  }
});
test('Never adopt a same-name stack. Recheck the account before any change', async () => {
  const p = plan(raw,commit);
  p.stack = 'arn:aws:cloudformation:' + p.region + ':' + p.account + ':stack/' + p.id + '/test';
  const calls = [];
  let arn = p.arn + '-changed';
  const aws = provider(p,{run:async (bin,args) => {
    calls.push(args[1]);
    return JSON.stringify(args[0] === 'sts' ? {Arn:arn,Account:p.account} : {Stacks:[{StackId:p.stack,Tags:[]}]});
  }});
  await assert.rejects(aws.act('remove'),/identity/);
  arn = p.arn;
  await assert.rejects(aws.act('remove'),/ownership/);
  assert.deepEqual(calls,['get-caller-identity','get-caller-identity','describe-stacks']);
});
test('SSO runs in the official CLI and returns only the selected identity', async () => {
  const calls = [];
  const result = await signIn('login',raw,async (bin,args) => {
    assert.equal(bin,'aws');
    calls.push(args.slice(0,2));
    return JSON.stringify({Arn:raw.arn,Account:raw.account,UserId:'omitted'});
  });
  assert.deepEqual(result,{arn:raw.arn,account:raw.account});
  assert.deepEqual(calls,[['sso','login'],['sts','get-caller-identity']]);
});
test('Import cleanup rejects a replaced object and conditionally deletes the original upload only',async () => {
  const p = plan({...raw,target:'ami'},commit);
  p.stack = 'arn:aws:cloudformation:' + p.region + ':' + p.account + ':stack/' + p.id + '/id';
  const bucket = p.id + '-import';
  p.upload = {bucket,key:p.id + '/' + p.commit + '.img',etag:'original'};
  const calls = [];
  let etag = 'replacement';
  const aws = provider(p,{save:()=>{},run:async (bin,args) => {
    if (args[0] === 'sts') return JSON.stringify({Account:p.account,Arn:p.arn});
    if (args[0] === 'cloudformation') return JSON.stringify({Stacks:[{
      StackId:p.stack,Tags:[{Key:'GlassInstance',Value:p.id}],Outputs:[{OutputKey:'Bucket',OutputValue:bucket}]
    }]});
    calls.push(args[1]);
    assert.equal(args[args.indexOf('--if-match') + 1],'original');
    return JSON.stringify({ETag:etag,Metadata:{'glass-instance':p.id}});
  }});
  await assert.rejects(aws.act('discardImport'),/object changed/);
  assert.deepEqual(calls,['head-object']);
  etag = 'original';
  await aws.act('discardImport');
  assert.deepEqual(calls,['head-object','head-object','delete-object']);
  assert.equal(p.upload,undefined);
});
