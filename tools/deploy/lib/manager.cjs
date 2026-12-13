'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const {plan,unique,consent,check,cloud,virtual,media} = require('./plan.cjs');
const {selection,flash,disks} = require('./media.cjs');
const {virtualMachine,bridges} = require('./virtual.cjs');
const {compose} = require('./compose.cjs');
const {provider,signIn} = require('./aws.cjs');
const {addresses} = require('./runtime.cjs');
const {generate} = require('./workflow.cjs');

const guestOnly = ['pair','pairTailnet','openLogin','openTailnet'];
const operations = ['check','start','stop','restart','remove','update','logs','open','copy',...guestOnly,'discardImport','verifyRetained','purgeRetained'];
const sensitive = /(?:authorization|password|cookie|private.key|bearer|access.code|secret|token|credential|https?:\/\/|[a-z0-9_+=/-]{36})/i;
function upgrade(record,ctx) {
  const valid = value => /^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(value);
  if (!['ecs','local','ssh'].includes(record.target) || record.commit === ctx.commit ||
      !valid(record.version) || !valid(ctx.version)) return false;
  const before = record.version.split('.').map(Number);
  const after = ctx.version.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (before[i] !== after[i]) return after[i] > before[i];
  return false;
}
function logSummary(text) {
  return String(text).split(/\r?\n/).slice(-80).map(line =>
    sensitive.test(line) ? '[redacted]' : line.replace(/[\0-\x1f]/g,' ').slice(0,200)).join('\n');
}
function manager(db) {
  let pending;
  let identity;
  const service = (p,ctx) => cloud(p.target) ? provider(p,ctx) : virtual(p.target) ? virtualMachine(p,ctx) : compose(p,ctx);
  return async function execute(action,raw,ctx) {
    if (action === 'inventory') return {
      instances:db.list().map(p => ({...p,canUpdate:upgrade(p,ctx)})),
      addresses:addresses(),commit:ctx.commit,version:ctx.version
    };
    if (action === 'bridges') return bridges(ctx.run);
    if (action === 'disks') return disks(ctx);
    if (['login','identity','profiles','logout'].includes(action)) {
      pending = null;
      if (action !== 'profiles') identity = null;
      const who = await signIn(action,raw,ctx.run);
      if (['login','identity'].includes(action)) identity = {...who,profile:raw.profile,region:raw.region};
      return who;
    }
    if (action === 'review') {
      pending = null;
      const p = plan(raw,ctx.commit);
      p.version = ctx.version;
      if (cloud(p.target)) check(identity && ['profile','region','account','arn'].every(k => p[k] === identity[k]),
        'Check the selected AWS identity first.');
      if (media(p.target)) Object.assign(p,await selection(ctx,p));
      unique(db.list(),p);
      pending = p;
      return {...p};
    }
    if (action === 'deploy') {
      const p = pending;
      pending = null;
      check(p,'Review your settings again.');
      consent(p,raw);
      unique(db.list(),p);
      if (media(p.target)) return {digest:await flash(p,ctx)};
      const url = await service(p,ctx).deploy();
      db.save(p);
      return {url,id:p.id,pin:p.pin,needsPair:virtual(p.target) && !p.pin};
    }
    check(operations.includes(action) || action === 'workflow','Unknown management action.');
    const p = db.list().find(item => item.id === raw.id);
    check(p,'Choose a managed instance.');
    if (guestOnly.includes(action)) check(virtual(p.target),'Choose a supported virtual appliance.');
    if (action === 'pair' || action === 'pairTailnet') {
      check(raw.pairConsent === true,'Confirm the current guest console identity.');
      const ip = action === 'pair' ? raw.ip : raw.peerIp;
      check(!db.list().some(q => q.id !== p.id && ((q.ip === ip && q.port === 8080) || q.tailnet?.ip === ip)),
        'This address is already paired with another instance.');
    }
    if (p.retired || ['verifyRetained','purgeRetained'].includes(action)) {
      check(p.target === 'ami' && p.retired === true && ['verifyRetained','purgeRetained'].includes(action),
        'Choose a retired appliance with retained resources.');
    }
    // Validate persisted input again before passing a host, URL or profile to a process.
    const [subnetA,subnetB,privateA,privateB] = p.subnets || [];
    plan({...p,subnetA,subnetB,privateA,privateB},p.commit);
    if (action === 'workflow') {
      const draft = generate(p,raw);
      return {workflow:ctx.exportDraft(draft),environment:draft.environment};
    }
    if (action === 'update') check(upgrade(p,ctx),'Select a newer deployment companion.');
    if (['remove','discardImport'].includes(action)) check(raw.confirm === p.id,'Confirm the exact resource.');
    if (cloud(p.target) && ['start','restart','update'].includes(action)) consent(p,raw);
    const result = await service(p,ctx).act(['open','copy'].includes(action) ? 'check' : action,raw);
    if (action === 'update') p.version = ctx.version;
    if (action === 'logs') return {logs:logSummary(result)};
    if (action === 'verifyRetained') return {retained:result};
    if ((action === 'remove' && !p.retired) || action === 'purgeRetained') db.save(p,true);
    else db.save(p);
    if (['open','copy','openLogin','openTailnet'].includes(action)) {
      check(result && result.startsWith('https://'),'Verify the endpoint first.');
      await ctx.share(action === 'copy' ? 'copy' : 'open',result);
    }
    return {url:result,id:p.id,pin:p.pin,retired:p.retired && action !== 'purgeRetained'};
  };
}
module.exports = {manager,logSummary,upgrade};
