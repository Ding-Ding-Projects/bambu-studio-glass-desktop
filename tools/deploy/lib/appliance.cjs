'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createGunzip } = require('node:zlib');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');
const { check, virtual } = require('./plan.cjs');
const { image,buildRef } = require('./compose.cjs');

const project = 'Ding-Ding-Projects/bambu-studio-glass-desktop';
const architecture = p => p.target === 'pi' ? 'arm64' : 'x86_64';
const asset = p => 'BambuStudio-Glass-Appliance-' + architecture(p) + (virtual(p.target) ? '.ova' : '.img.gz');
function reference(sums,name) {
  const rows = sums.trim().split(/\r?\n/).map(l => /^([\da-f]{64})\s+\*?(.+)$/i.exec(l)).filter(m => m && m[2] === name);
  check(rows.length === 1,'Missing or ambiguous appliance checksum.');
  return rows[0][1].toLowerCase();
}
async function hash(file) {
  const h = crypto.createHash('sha256');
  for await (const bytes of fs.createReadStream(file)) h.update(bytes);
  return h.digest('hex');
}
async function release(p,ctx) {
  const gh = async args => JSON.parse(await ctx.run('gh',args));
  const releases = await gh(['api','repos/' + project + '/releases?per_page=100','--jq',
    '[.[] | select(.draft == false and .prerelease == false) | {tagName:.tag_name, targetCommitish:.target_commitish}]']);
  const tag = releases.find(r => r.targetCommitish === p.commit)?.tagName;
  check(tag && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(tag),'No matching appliance release. Try building locally.');
  const info = await gh(['api','repos/' + project + '/releases/tags/' + tag]);
  const resolved = await gh(['api','repos/' + project + '/commits/' + tag]);
  check(!info.draft && !info.prerelease && info.target_commitish === p.commit && resolved.sha === p.commit,
    'Release tag does not match this companion.');
  const name = asset(p);
  const sums = 'SHA256SUMS.txt';
  const assets = [sums,name].map(n => info.assets.find(a => a.name === n));
  check(assets.every(a => a && a.state === 'uploaded' && a.size > 0) &&
    assets[0].size <= 1048576 && assets[1].size <= 2147483648,'Missing or invalid release assets.');
  await ctx.run('gh',['release','download',tag,'--repo',project,'--dir',ctx.temp,'-p',sums,'-p',name],{timeout:1800000});
  for (const a of assets) {
    const file = path.join(ctx.temp,a.name);
    const digest = await hash(file);
    check(fs.statSync(file).size === a.size && (!a.digest || a.digest === 'sha256:' + digest),'Release asset changed.');
    if (a.name === name) check(digest === reference(fs.readFileSync(path.join(ctx.temp,sums),'utf8'),name),
      'Appliance checksum mismatch.');
  }
}
async function appliance(p,ctx) {
  if (p.build) {
    const source = await ctx.source();
    const wsl = async file => ctx.run('wsl.exe',['--exec','wslpath','-a',file]);
    const root = await wsl(source);
    const out = await wsl(ctx.temp);
    const wslArgs = ['--cd',root,'--exec'];
    const docker = (args,opts) => ctx.run('wsl.exe',[...wslArgs,'docker',...args],opts);
    const platform = architecture(p) === 'arm64' ? 'linux/arm64' : 'linux/amd64';
    const id = await image(p,docker,source,platform);
    const ref = buildRef(p);
    await ctx.run('wsl.exe',[...wslArgs,'bash','appliance/build.sh','--arch',architecture(p),
      '--output',out,'--image',ref],{timeout:3600000});
    check(await docker(['image','inspect','--format','{{.Id}}',ref]) === id,'The appliance input image changed.');
    const digest = reference(fs.readFileSync(path.join(ctx.temp,'SHA256SUMS.txt'),'utf8'),asset(p));
    check(digest === await hash(path.join(ctx.temp,asset(p))),'Local build checksum mismatch.');
  } else await release(p,ctx);
  const file = path.join(ctx.temp,asset(p));
  if (virtual(p.target)) return file;
  const raw = file.slice(0,-3);
  let bytes = 0;
  const bounded = new Transform({transform(chunk,encoding,next) {
    bytes += chunk.length;
    if (bytes > 64 * 1024 ** 3) return next(Error('Unexpected appliance size.'));
    next(null,chunk);
  }});
  await pipeline(fs.createReadStream(file),createGunzip(),bounded,fs.createWriteStream(raw,{flags:'wx',mode:0o600}),{signal:ctx.signal});
  check(bytes > 0 && bytes % 512 === 0,'Invalid appliance disk length.');
  return raw;
}
module.exports = {appliance,release,reference,hash,asset};
