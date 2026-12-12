'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const {hash} = require('./appliance.cjs');
const {check} = require('./plan.cjs');
const ps = 'powershell.exe';
async function disks(ctx) {
  const found = JSON.parse(await ctx.run(ps,['-NoProfile','-NonInteractive','-File',ctx.media,'-Action','List']));
  check(Array.isArray(found),'Cannot read removable disk inventory.');
  return found.filter(d => /^[a-f0-9]{64}$/.test(d.id) && Number.isSafeInteger(d.number) && d.number >= 0 &&
    Number.isSafeInteger(d.bytes) && d.bytes > 0 && [512,4096].includes(d.sector));
}
async function selection(ctx,p) {
  const matches = (await disks(ctx)).filter(d => d.id === p.disk);
  check(matches.length === 1,'Choose a removable disk again.');
  const d = matches[0];
  return {diskName:d.name, diskNumber:d.number, bytes:d.bytes, erase:'ERASE ' + d.number + ' ' + d.bytes};
}
async function flash(p,ctx) {
  ctx.step('image');
  const file = await ctx.appliance(p);
  const digest = await hash(file);
  const target = await selection(ctx,p);
  check(target.erase === p.erase,'The selected drive changed.');
  ctx.signal.throwIfAborted();
  const request = Buffer.from(JSON.stringify({id:p.disk,erase:p.erase,file,hash:digest})).toString('base64');
  // Pass only a base64 data argument. The script repeats discovery after UAC.
  const launcher = [
    "$ErrorActionPreference = 'Stop'",
    '$script = $env:GLASS_MEDIA_SCRIPT',
    '$arguments = @("-NoProfile","-NonInteractive","-File",([char]34 + $script + [char]34),"-Action","Write","-Request",$env:GLASS_MEDIA_DATA)',
    '$p = Start-Process -FilePath (Join-Path $PSHOME "powershell.exe") -Verb RunAs -ArgumentList $arguments -PassThru -Wait',
    'exit $p.ExitCode'
  ].join('\n');
  ctx.step('write');
  await ctx.atomic(ps,['-NoProfile','-NonInteractive','-Command',launcher],
    {env:{GLASS_MEDIA_SCRIPT:ctx.media,GLASS_MEDIA_DATA:request},timeout:0});
  return digest;
}
module.exports = {disks,selection,flash};
