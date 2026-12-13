'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const { check,lan } = require('./plan.cjs');
const { verify,waitFor } = require('./runtime.cjs');

function binary(name) {
  const rel = {'VBoxManage.exe':'Oracle/VirtualBox','vmrun.exe':'VMware/VMware Workstation',
    'ovftool.exe':'VMware/VMware OVF Tool'}[name];
  for (const root of [process.env.ProgramFiles,process.env['ProgramFiles(x86)']].filter(Boolean)) {
    const file = path.join(root,rel,name);
    if (fs.existsSync(file)) return file;
  }
  return name;
}
async function bridges(run) {
  return [...(await run(binary('VBoxManage.exe'),['list','bridgedifs'])).matchAll(/^Name:\s+(.+)$/gm)].map(m => m[1].trim());
}
function fingerprint(value) {
  const hex = String(value || '').replaceAll(':','').toUpperCase();
  check(/^[A-F0-9]{64}$/.test(hex),'Use the SHA-256 certificate fingerprint from the guest console.');
  return hex.match(/../g).join(':');
}
function virtualMachine(p,ctx) {
  const vbox = p.target === 'virtualbox';
  const dir = path.join(ctx.home,'machines',p.id);
  const vmx = path.join(dir,p.id + '.vmx');
  const v = (...args) => ctx.run(binary('VBoxManage.exe'),args,{timeout:900000});
  const vm = (...args) => ctx.run(binary('vmrun.exe'),['-T','ws',...args],{timeout:300000});
  function vmIdentity() {
    check(!fs.lstatSync(dir).isSymbolicLink() && !fs.lstatSync(vmx).isSymbolicLink(),'VM storage was redirected.');
    const text = fs.readFileSync(vmx,'utf8');
    check(text.includes('guestinfo.glassInstance = "' + p.id + '"'),'Missing virtual machine marker.');
    return /^uuid\.bios\s*=\s*"([a-fA-F\d -]+)"/m.exec(text)?.[1];
  }
  async function owned() {
    if (!vbox) {
      check(p.uuid && p.uuid === vmIdentity(),'Virtual machine identity changed.');
      return;
    }
    check(/^[a-fA-F0-9-]{36}$/.test(p.uuid),'Missing VirtualBox identity.');
    const info = await v('showvminfo',p.uuid,'--machinereadable');
    check(info.includes('name="' + p.id + '"') && info.includes('UUID="' + p.uuid + '"') &&
      await v('getextradata',p.uuid,'GlassInstance') === 'Value: ' + p.id,'VirtualBox ownership changed.');
  }
  async function ready(candidate = p) {
    check(candidate.pin && lan(candidate.ip),'Verify the private address and certificate shown on the guest console.');
    const url = await verify(candidate,ctx.signal,'glass',ctx.get);
    await verify(candidate,ctx.signal,'login',ctx.get);
    await verify(candidate,ctx.signal,'owner',ctx.get);
    return url;
  }
  async function deploy() {
    ctx.step('image');
    const file = await ctx.appliance(p);
    ctx.step('import');
    fs.mkdirSync(path.dirname(dir),{recursive:true});
    check(!fs.existsSync(dir),'Machine directory already exists.');
    if (vbox) {
      check((await bridges(ctx.run)).includes(p.bridge),'The selected network adapter changed.');
      check(!(await v('list','vms')).includes('"' + p.id + '"'),'Virtual machine already exists.');
      await v('import',file,'--vsys','0','--vmname',p.id,'--basefolder',path.dirname(dir));
      const info = await v('showvminfo',p.id,'--machinereadable');
      p.uuid = /^UUID="([a-fA-F0-9-]{36})"/m.exec(info)?.[1];
      check(p.uuid,'VirtualBox did not return an identity.');
      await v('setextradata',p.uuid,'GlassInstance',p.id);
      ctx.save(p);
      await v('modifyvm',p.uuid,'--firmware','efi','--nic1','bridged','--bridgeadapter1',p.bridge);
      await v('startvm',p.uuid,'--type','headless');
    } else {
      fs.mkdirSync(dir);
      await ctx.run(binary('ovftool.exe'),['--name=' + p.id,file,vmx],{timeout:900000});
      const lines = fs.readFileSync(vmx,'utf8').split(/\r?\n/).filter(line =>
        !/^(?:firmware|ethernet0\.connectionType|guestinfo\.glassInstance|displayName)\s*=/i.test(line));
      fs.writeFileSync(vmx,[...lines,'firmware = "efi"','ethernet0.connectionType = "bridged"',
        'guestinfo.glassInstance = "' + p.id + '"','displayName = "' + p.id + '"',''].join('\n'));
      await vm('start',vmx,'nogui');
      p.uuid = await waitFor(() => { const id = vmIdentity(); check(id,'Waiting for virtual machine identity.'); return id; },ctx.signal,10);
      ctx.save(p);
    }
    ctx.step('health');
    if (!p.pin) return;
    return waitFor(ready,ctx.signal,45);
  }
  async function act(action, raw) {
    await owned();
    if (action === 'pair') {
      check(lan(raw.ip),'Use a private address.');
      const candidate = {...p,ip:raw.ip,pin:fingerprint(raw.pin)};
      const result = await ready(candidate);
      if (candidate.ip !== p.ip || candidate.pin !== p.pin) {
        delete p.tailnet;
        delete candidate.tailnet;
      }
      Object.assign(p,candidate);ctx.save(p);
      return result;
    }
    if (action === 'check') return ready();
    if (action === 'openLogin') {
      await ready();
      return 'https://' + p.ip + ':8099/';
    }
    if (action === 'pairTailnet' || action === 'openTailnet') {
      await ready();
      const peer = action === 'pairTailnet' ? {ip:raw.peerIp,pin:fingerprint(raw.peerPin)} : p.tailnet;
      check(peer,'Verify the tailnet address from the guest console.');
      const result = await verify({...p,ip:peer.ip,pin:peer.pin},ctx.signal,'tailnet',ctx.get);
      p.tailnet = peer; ctx.save(p);
      return result;
    }
    if (action === 'logs') return vbox ? await v('showvminfo',p.uuid,'--log','0') :
      fs.readFileSync(path.join(dir,'vmware.log'),'utf8').slice(-8192);
    check(['start','stop','restart','remove'].includes(action),'Unsupported machine action.');
    if (vbox) {
      if (action === 'remove') {
        // Preserve all disks. The user may have attached another one since import.
        await v('unregistervm',p.uuid);
      } else if (action === 'start') await v('startvm',p.uuid,'--type','headless');
      else {
        await v('controlvm',p.uuid,'acpipowerbutton');
        await waitFor(async () => check((await v('showvminfo',p.uuid,'--machinereadable')).includes('VMState="poweroff"'),
          'Machine is still shutting down.'),ctx.signal,30);
        if (action === 'restart') await v('startvm',p.uuid,'--type','headless');
      }
    } else if (action === 'remove') {
      check(!(await vm('list')).toLowerCase().includes(vmx.toLowerCase()),'Stop the machine first.');
      await vm('unregister',vmx);
    } else if (action === 'start') await vm('start',vmx,'nogui');
    else await vm(action === 'restart' ? 'reset' : 'stop',vmx,'soft');
    if (p.pin && ['start','restart'].includes(action)) return waitFor(ready,ctx.signal);
  }
  return {deploy,act};
}
module.exports = {virtualMachine,bridges,fingerprint};
