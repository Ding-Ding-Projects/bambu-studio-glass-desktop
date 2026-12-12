'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const path = require('node:path');
const fs = require('node:fs');
const { stack } = require('./stack.cjs');
const { image } = require('./compose.cjs');
const { check, profile, region } = require('./plan.cjs');
const { verify, waitFor } = require('./runtime.cjs');
const { retained,inspectRetained,purgeRetained } = require('./retention.cjs');

async function signIn(action, raw, run) {
  if (action === 'profiles') return (await run('aws',['configure','list-profiles'])).split(/\r?\n/).filter(Boolean);
  const args = ['--profile',profile(raw),'--region',region(raw),'--no-cli-pager'];
  if (action === 'login') await run('aws',['sso','login',...args],{timeout:300000});
  if (action === 'logout') return run('aws',['sso','logout',...args]);
  const identity = JSON.parse(await run('aws',['sts','get-caller-identity','--output','json',...args]));
  check(/^\d{12}$/.test(identity.Account) && identity.Arn?.split(':')[4] === identity.Account,'Unexpected AWS identity.');
  return {arn:identity.Arn,account:identity.Account};
}
function provider(p,ctx) {
  const ecs = p.target === 'ecs';
  const tags = 'Key=GlassInstance,Value=' + p.id;
  async function cli(service, command, args = [], format = 'json') {
    const out = await ctx.run('aws',[service,command,...args,'--profile',profile(p),'--region',region(p),
      '--output',format,'--no-cli-pager'],{timeout:900000});
    return format === 'json' && out ? JSON.parse(out) : out;
  }
  const cf = (cmd,args = []) => cli('cloudformation',cmd,['--stack-name',p.stack || p.id,...args]);
  async function identity() {
    const who = await signIn('identity',p,ctx.run);
    check(who.account === p.account && who.arn === p.arn, 'AWS identity changed. Sign in again.');
  }
  async function owned() {
    check(p.stack?.startsWith('arn:aws:cloudformation:' + p.region + ':' + p.account + ':stack/' + p.id + '/'),
      'No managed stack in this account.');
    const s = (await cf('describe-stacks')).Stacks[0];
    check(s.StackId === p.stack && s.Tags.some(t => t.Key === 'GlassInstance' && t.Value === p.id),
      'Stack ownership changed.');
    return s;
  }
  async function change(payload) {
    const file = path.join(ctx.temp,'stack.json');
    fs.writeFileSync(file, JSON.stringify(stack(p,payload)));
    const create = !p.stack;
    if (!create) await owned();
    const result = await cf(create ? 'create-stack' : 'update-stack',
      ['--template-body','file://' + file,'--tags',tags,'--capabilities','CAPABILITY_IAM',
        ...(ecs && payload ? ['--parameters','ParameterKey=GlassImage,ParameterValue=' + payload] : []),
        ...(create ? ['--on-failure','ROLLBACK'] : [])]);
    if (create) { p.stack = result.StackId; ctx.save(p); }
    for (let i = 0; i < 180; i++) {
      await ctx.pause(10000);
      const s = await owned();
      if (s.StackStatus === (create ? 'CREATE_COMPLETE' : 'UPDATE_COMPLETE')) {
        p.outputs = Object.fromEntries(s.Outputs.map(o => [o.OutputKey,o.OutputValue]));
        ctx.save(p); return;
      }
      check(!/FAILED|ROLLBACK/.test(s.StackStatus),'Stack ' + s.StackStatus + '. Check its events before retrying.');
    }
    throw Error('Stack still pending after 30 minutes. Check its status before retrying.');
  }
  async function publish() {
    const repo = p.outputs.Registry;
    const [host,name] = repo.split('/');
    check(host === p.account + '.dkr.ecr.' + p.region + '.amazonaws.com' && /^[a-z0-9-]+$/.test(name),'Invalid repository.');
    const resource = 'arn:aws:ecr:' + p.region + ':' + p.account + ':repository/' + name;
    const registry = await cli('ecr','list-tags-for-resource',['--resource-arn',resource]);
    check(registry.tags?.some(t => t.Key === 'GlassInstance' && t.Value === p.id),'Registry ownership changed.');
    const docker = (args,options) => ctx.run('docker',['--context','default',...args],options);
    const id = await image({...p,version:ctx.version},docker,await ctx.source(),'linux/amd64');
    const tag = 'sha-' + p.commit;
    const ref = repo + ':' + tag;
    const cfg = path.join(ctx.temp,'docker');
    fs.mkdirSync(cfg,{mode:0o700});
    const password = await cli('ecr','get-login-password',[],'text');
    const authDocker = (args,opts) => ctx.run('docker',['--config',cfg,'--context','default',...args],opts);
    try {
      await authDocker(['login','-u','AWS','--password-stdin',host],{input:password});
      await authDocker(['tag',id,ref]);
      await authDocker(['push',ref],{timeout:1200000});
    } finally { fs.rmSync(cfg,{recursive:true,force:true}); }
    const r = await cli('ecr','describe-images',['--repository-name',name,'--image-ids','imageTag=' + tag]);
    const digest = r.imageDetails[0].imageDigest;
    check(/^sha256:[0-9a-f]{64}$/.test(digest),'Cannot verify published image digest.');
    return repo + '@' + digest;
  }
  async function importDisk() {
    const file = await ctx.appliance(p);
    const bucket = p.outputs.Bucket;
    check(bucket === p.id + '-import','Invalid import bucket.');
    const key = p.id + '/' + p.commit + '.img';
    p.upload = {bucket,key};
    ctx.save(p);
    await cli('s3','cp',[file,'s3://' + bucket + '/' + key,'--sse','AES256','--metadata','glass-instance=' + p.id,'--only-show-errors'],'text');
    const uploaded = await cli('s3api','head-object',['--bucket',bucket,'--key',key,'--expected-bucket-owner',p.account]);
    check(uploaded.Metadata?.['glass-instance'] === p.id && uploaded.ContentLength === fs.statSync(file).size &&
      uploaded.ETag, 'Import object is incomplete or has changed.');
    p.upload.etag = uploaded.ETag;
    ctx.save(p);
    const desc = JSON.stringify({Format:'RAW',UserBucket:{S3Bucket:bucket,S3Key:key}});
    const spec = type => JSON.stringify([{ResourceType:type,Tags:[{Key:'GlassInstance',Value:p.id}]}]);
    const task = await cli('ec2','import-snapshot',['--disk-container',desc,'--tag-specifications',spec('import-snapshot-task')]);
    p.task = task.ImportTaskId; ctx.save(p);
    for (let i = 0; i < 180; i++) {
      await ctx.pause(10000);
      const data = await cli('ec2','describe-import-snapshot-tasks',['--import-task-ids',p.task]);
      const info = data.ImportSnapshotTasks[0].SnapshotTaskDetail;
      if (info.Status === 'completed') {
        check(/^snap-[0-9a-f]+$/.test(info.SnapshotId),'Unexpected import result.');
        p.snapshot = info.SnapshotId; ctx.save(p);
        await cli('ec2','create-tags',['--resources',p.snapshot,'--tags',tags]);
        const disk = JSON.stringify([{DeviceName:'/dev/sda1',Ebs:{SnapshotId:p.snapshot,VolumeType:'gp3',DeleteOnTermination:true}}]);
        const result = await cli('ec2','register-image',['--name',p.id + '-' + p.commit,'--architecture','x86_64','--boot-mode','uefi',
          '--virtualization-type','hvm','--ena-support','--root-device-name','/dev/sda1','--block-device-mappings',disk,'--tag-specifications',spec('image')]);
        p.ami = result.ImageId; ctx.save(p);
        await cli('ec2','wait',['image-available','--image-ids',p.ami]);
        return p.ami;
      }
      check(info.Status === 'active','Snapshot import stopped. Inspect the AWS import task.');
    }
    throw Error('Import pending. Check the recorded task in AWS.');
  }
  async function deploy(update = false) {
    ctx.step('identity'); await identity();
    let previous = p.payload;
    if (update) {
      check(ecs && p.commit !== ctx.commit,'Use a new companion revision for an ECS update. Duplicate an appliance for migration.');
      const current = await owned();
      check(previous && ['UPDATE_COMPLETE','UPDATE_ROLLBACK_COMPLETE'].includes(current.StackStatus),
        'The previous service must finish deploying before an update.');
      p.outputs = Object.fromEntries(current.Outputs.map(o => [o.OutputKey,o.OutputValue]));
      previous = p.outputs.Image || previous;
      check(previous.startsWith(p.outputs.Registry + '@sha256:'),'Previous service image does not match the managed repository.');
    } else {
      ctx.step('foundation'); await change();
    }
    const oldCommit = p.commit;
    const oldDigest = p.digest;
    if (update) { p.commit = ctx.commit; delete p.digest; }
    let changed = false;
    try {
      ctx.step('image');
      const payload = ecs ? await publish() : await importDisk();
      ctx.step('stack'); await change(payload); changed = true;
      p.payload = payload; ctx.save(p);
      ctx.step('health'); return await waitFor(() => verify(p,ctx.signal),ctx.signal,60,5000);
    } catch (e) {
      if (update) {
        if (changed) await change(previous);
        p.payload = previous; p.commit = oldCommit; p.digest = oldDigest; ctx.save(p);
      }
      throw e;
    }
  }
  async function act(action,raw = {}) {
    if (action === 'update') return deploy(true);
    await identity();
    if (action === 'purgeRetained') return purgeRetained(p,raw,ctx,cli);
    if (action === 'verifyRetained') {
      const {image,snapshot} = await inspectRetained(p,cli);
      return [image?.ImageId,snapshot?.SnapshotId].filter(Boolean).join(' · ');
    }
    check(!p.retired,'This stack was already removed.');
    const s = await owned();
    const o = Object.fromEntries((s.Outputs || []).map(x => [x.OutputKey,x.OutputValue]));
    if (action === 'logs') {
      const events = (await cf('describe-stack-events')).StackEvents;
      return events.slice(0,40).map(e => [e.Timestamp,e.LogicalResourceId,e.ResourceStatus].join(' ')).join('\n');
    }
    if (action === 'check') {
      check(['UPDATE_COMPLETE','UPDATE_ROLLBACK_COMPLETE'].includes(s.StackStatus),'Stack is not ready.');
      return verify(p,ctx.signal);
    }
    if (action === 'discardImport') {
      check(!ecs && p.upload?.etag && p.upload.bucket === o.Bucket && o.Bucket === p.id + '-import' &&
        p.upload.key === p.id + '/' + p.commit + '.img','No verified import object to clear.');
      if (p.task && !p.snapshot) {
        const tasks = await cli('ec2','describe-import-snapshot-tasks',['--import-task-ids',p.task]);
        check(['deleted','completed'].includes(tasks.ImportSnapshotTasks[0]?.SnapshotTaskDetail?.Status),
          'Wait for the active import to finish.');
      }
      const subject = ['--bucket',o.Bucket,'--key',p.upload.key,'--expected-bucket-owner',p.account,'--if-match',p.upload.etag];
      const stored = await cli('s3api','head-object',subject);
      check(stored.ETag === p.upload.etag && stored.Metadata?.['glass-instance'] === p.id,'Import object changed.');
      await cli('s3api','delete-object',subject);
      delete p.upload; ctx.save(p); return;
    }
    if (action === 'remove') {
      check(!p.upload,'Confirm removal of the temporary upload first.');
      if (retained(p)) await inspectRetained(p,cli);
      await cf('delete-stack');
      await cli('cloudformation','wait',['stack-delete-complete','--stack-name',p.stack]);
      if (retained(p)) {
        p.retired = true;
        ctx.save(p);
        await inspectRetained(p,cli);
      }
      return;
    }
    check(['start','stop','restart'].includes(action),'Unsupported cloud action.');
    if (ecs) {
      check(o.Cluster && o.Service,'No running service to manage.');
      const info = await cli('ecs','describe-services',['--cluster',o.Cluster,'--services',o.Service,'--include','TAGS']);
      check(info.services[0]?.tags?.some(t => t.key === 'GlassInstance' && t.value === p.id),'Service ownership changed.');
      await cli('ecs','update-service',['--cluster',o.Cluster,'--service',o.Service,'--desired-count',action === 'stop' ? '0' : '1',
        ...(action === 'restart' ? ['--force-new-deployment'] : [])]);
      await cli('ecs','wait',['services-stable','--cluster',o.Cluster,'--services',o.Service]);
    } else {
      check(/^i-[0-9a-f]+$/.test(o.Machine),'No managed machine.');
      const info = await cli('ec2','describe-instances',['--instance-ids',o.Machine]);
      check(info.Reservations[0]?.Instances[0]?.Tags?.some(t => t.Key === 'GlassInstance' && t.Value === p.id),'Machine ownership changed.');
      await cli('ec2',action === 'restart' ? 'reboot-instances' : action + '-instances',['--instance-ids',o.Machine]);
    }
    if (action !== 'stop') return waitFor(() => verify(p,ctx.signal),ctx.signal,60,5000);
  }
  return {deploy,act};
}
module.exports = {provider,signIn};
