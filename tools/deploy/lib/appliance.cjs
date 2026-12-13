'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const { download,reference,hash } = require('./release-download.cjs');
const { createGunzip } = require('node:zlib');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');
const { check, virtual } = require('./plan.cjs');
const { image,buildRef } = require('./compose.cjs');

const architecture = p => p.target === 'pi' ? 'arm64' : 'x86_64';
const asset = p => 'BambuStudio-Glass-Appliance-' + architecture(p) + (virtual(p.target) ? '.ova' : '.img.gz');
const release = (p,ctx) => download(p.commit,asset(p),ctx);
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
  const output = await fs.promises.open(raw,'wx',0o600);
  try {
    await pipeline(fs.createReadStream(file),createGunzip(),bounded,output.createWriteStream(),{signal:ctx.signal});
    check(bytes > 0 && bytes % 512 === 0,'Invalid appliance disk length.');
  } catch (error) {
    await output.close();
    fs.rmSync(raw,{force:true});
    throw error;
  }
  return raw;
}
module.exports = {appliance,release,reference,hash,asset};
