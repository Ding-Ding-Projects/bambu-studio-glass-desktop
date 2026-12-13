'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const { imageRef, check } = require('./plan.cjs');
const { pin, waitFor, verify, addresses } = require('./runtime.cjs');

const owner = 'org.dingdingprojects.glass.instance';
function connection(p) {
  if (p.target === 'ssh') return ['--host','ssh://' + p.user + '@' + p.ip];
  return ['--context','default'];
}
const buildRef = p => p.id + ':sha-' + p.commit;
function sourceVersion(source,commit) {
  const {version} = JSON.parse(fs.readFileSync(path.join(source,'app/package.json'),'utf8'));
  check(/^[0-9a-f]{40}$/.test(commit) && /^\d+\.\d+\.\d+$/.test(version),'Missing build revision or version.');
  return version + '-' + commit.slice(0,12);
}
async function image(p, docker, source, platform) {
  const ref = p.build ? buildRef(p) : imageRef(p);
  const version = sourceVersion(source,p.commit);
  if (p.build) {
    await docker(['build','-f','hosted/Dockerfile',...(platform ? ['--platform',platform] : []),
      '--build-arg','VCS_REF=' + p.commit,'--build-arg','VERSION=' + version,'-t',ref,'.'],{cwd:source,timeout:3600000});
  } else await docker(['pull',ref], {timeout:1200000});
  const info = JSON.parse(await docker(['image','inspect',ref]))[0];
  check(info.Config.Labels?.['org.opencontainers.image.revision'] === p.commit,
    'Image revision mismatch. Try building the carried source.');
  check(info.Config.Labels?.['org.opencontainers.image.version'] === version,'Image version mismatch.');
  if (platform) check(info.Os + '/' + info.Architecture === platform,'Unexpected image platform.');
  check(/^sha256:[a-f0-9]{64}$/.test(info.Id), 'Invalid image ID.');
  // Local immutable image ID prevents a tag moving between inspection and start.
  return info.Id;
}
function compose(p, ctx) {
  const docker = (args, opts) => ctx.run('docker',[...connection(p),...args],opts);
  async function members() {
    return (await docker(['ps','-aq','--no-trunc','--filter','label=com.docker.compose.project=' + p.id])).split(/\s+/).filter(Boolean);
  }
  async function inspect(requireId = true) {
    const ids = await members();
    check(ids.length === 1 && /^[a-f0-9]{64}$/.test(ids[0]) && (!requireId || p.container === ids[0]),
      'Managed container missing or replaced.');
    const c = JSON.parse(await docker(['inspect',ids[0]]))[0];
    check(c.Config.Labels?.[owner] === p.id && c.Config.Labels['com.docker.compose.service'] === 'glass' &&
      c.Config.Labels['com.docker.compose.project'] === p.id && c.Id === ids[0], 'Container ownership changed.');
    return c;
  }
  async function up(id) {
    const source = await ctx.source();
    const override = path.join(ctx.temp,'instance.json');
    fs.writeFileSync(override,JSON.stringify({services:{glass:{labels:{[owner]:p.id}}}}));
    await docker(['compose','--project-name',p.id,'-f',path.join(source,'compose.yaml'),'-f',override,
      'up','--no-build','--pull','never','-d','glass'], {
      cwd:source,env:{GLASS_BIND:p.ip,GLASS_PORT:String(p.port),GLASS_IMAGE:id,
        GLASS_SETUP_CLIENT:p.setupClient ?? '',
        BSG_PRINTER_HOSTS:p.printerHosts || '',BSG_MONITOR_URLS:p.monitorUrls || ''},timeout:300000
    });
    const c = await inspect(false);
    check(c.Image === id, 'The running image does not match the verified one.');
    p.container = c.Id;
    p.image = id;
    ctx.save(p);
  }
  async function ready() {
    const c = await inspect();
    check(c.State.Running && c.Image === p.image,'Managed container is stopped or has changed.');
    const cert = await docker(['exec',p.container,'cat','/data/tls/cert.pem']);
    const current = pin(cert);
    check(!p.pin || current === p.pin, 'The certificate changed. Review the managed volume.');
    p.pin = current;
    return (ctx.verify || verify)(p,ctx.signal);
  }
  async function deploy(update = false) {
    if (p.target === 'local') check(addresses().includes(p.ip),'Select an address on this computer.');
    ctx.step('engine');
    await docker(['info','--format','{{.ID}}']);
    if (update) await inspect();
    else {
      check(!(await members()).length, 'The project already exists.');
      for (const kind of ['volume','network']) {
        const items = await docker([kind,'ls','-q','--filter','label=com.docker.compose.project=' + p.id]);
        check(!items,'The project already has storage or a network.');
      }
    }
    const old = {...p};
    const next = update ? {...p,commit:ctx.commit,version:ctx.version,digest:undefined} : p;
    ctx.step('image');
    const nextId = await image(next,docker,await ctx.source());
    if (update) { await inspect(); check(nextId !== old.image,'This image is already installed.'); }
    else check(!(await members()).length, 'A conflicting container appeared.');
    ctx.step('start');
    try {
      await up(nextId);
      Object.assign(p,next,{image:nextId,container:p.container});
      ctx.step('health');
      const url = await waitFor(ready,ctx.signal,ctx.healthAttempts);
      ctx.save(p);
      return url;
    } catch (cause) {
      if (!update) throw cause;
      // Restore only an instance that is still ours. Do not overwrite an unknown replacement.
      const c = await inspect(false);
      check(c.Image === old.image || c.Image === nextId,'Cannot roll back a changed instance.');
      Object.assign(p,old);
      await up(old.image);
      await waitFor(ready,ctx.signal,ctx.healthAttempts);
      throw Error('Previous image restored and verified. ' + cause.message);
    }
  }
  async function act(action) {
    if (action === 'update') return deploy(true);
    const c = await inspect();
    if (action === 'check') return ready();
    if (action === 'logs') return docker(['logs','--tail','80',c.Id]);
    if (action === 'remove') {
      if (c.State.Running) await docker(['stop',c.Id]);
      await docker(['rm',c.Id]);
      const network = p.id + '_default';
      const info = JSON.parse(await docker(['network','inspect',network]))[0];
      if (info.Labels?.['com.docker.compose.project'] === p.id && !Object.keys(info.Containers || {}).length)
        await docker(['network','rm',info.Id]);
      return;
    }
    check(['start','stop','restart'].includes(action),'Unsupported container action.');
    await docker([action,c.Id]);
    if (action !== 'stop') return waitFor(ready,ctx.signal);
  }
  return {deploy,act};
}
module.exports = {compose,connection,image,buildRef,owner};
