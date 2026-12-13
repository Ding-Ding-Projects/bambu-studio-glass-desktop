'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {pipeline} = require('node:stream/promises');
const {Transform} = require('node:stream');
const {check} = require('./plan.cjs');

const project = 'Ding-Ding-Projects/bambu-studio-glass-desktop';
const manifest = 'APPLIANCE-SHA256SUMS.txt';
const legacy = 'SHA256SUMS.txt';
const maxPart = 1_000_000_000;
const maxPacked = 32 * maxPart;
const desktopTag = /^v\d+\.\d+\.\d+-ci\.\d+$/;

function rows(sums) {
  return sums.split(/\r?\n/).map(line => /^([\da-f]{64})[ \t]+\*?(.+)$/i.exec(line)).filter(Boolean);
}
function reference(sums,name) {
  const matches = rows(sums).filter(match => match[2] === name);
  check(matches.length === 1,'Missing or ambiguous appliance checksum.');
  return matches[0][1].toLowerCase();
}
async function hash(file) {
  const h = crypto.createHash('sha256');
  for await (const bytes of fs.createReadStream(file)) h.update(bytes);
  return h.digest('hex');
}
function uploaded(entry,limit,requireDigest) {
  check(entry?.state === 'uploaded' && Number.isSafeInteger(entry.size) && entry.size > 0 && entry.size <= limit,
    'Missing, incomplete or oversized release asset.');
  check((!requireDigest && entry.digest == null) || /^sha256:[0-9a-f]{64}$/.test(entry.digest),
    'Missing or invalid release asset digest.');
}
function filesFor(assets,name) {
  const named = key => assets.filter(a => a.name === key);
  const modern = named(manifest).length > 0;
  const sums = named(modern ? manifest : legacy);
  check(sums.length === 1,'Missing or ambiguous checksum manifest.');
  uploaded(sums[0],1024 * 1024,modern);
  const whole = named(name);
  const parts = assets.filter(a => a.name.startsWith(name + '.part')).sort((a,b) => a.name.localeCompare(b.name));
  check((whole.length === 1 && !parts.length) || (!whole.length && parts.length >= 2 && parts.length <= 64),
    'Missing, mixed or ambiguous appliance files.');
  if (whole.length) uploaded(whole[0],modern ? maxPart : 2 ** 31,modern);
  let size = 0;
  for (const [i,part] of parts.entries()) {
    check(part.name === name + '.part-' + String(i).padStart(3,'0'),'Invalid or missing appliance part.');
    uploaded(part,maxPart,true);
    size += part.size;
    check(size <= maxPacked,'Combined appliance is too large.');
  }
  return {sums:sums[0],files:parts.length ? parts : whole};
}

async function findRelease(commit,name,api) {
  check(/^[0-9a-f]{40}$/.test(commit),'Invalid appliance source revision.');
  // Both desktop and slicer publishers can target a single commit. Only
  // consider desktop runs with a manifest and the requested architecture.
  for (let page = 1; page <= 10; page++) {
    const result = await api(['releases?per_page=100&page=' + page,'--jq',
      '{count:length, items:[.[] | select(.draft==false and .prerelease==false and .target_commitish=="' + commit +
      '") | {tag:.tag_name, files:[.assets[] | select(.state=="uploaded") | .name]}]}']);
    const choice = result.items.find(item => desktopTag.test(item.tag) && item.tag.length <= 100 &&
      (item.files.includes(manifest) || item.files.includes(legacy)) &&
      (item.files.includes(name) || item.files.includes(name + '.part-000')));
    if (choice) {
      const tag = choice.tag;
      const info = await api(['releases/tags/' + tag]);
      const resolved = await api(['commits/' + tag,'--jq','{sha:.sha}']);
      check(info.draft === false && info.prerelease === false && info.tag_name === tag &&
        info.target_commitish === commit && resolved.sha === commit,'Release tag does not match this companion.');
      return {tag,...filesFor(info.assets,name)};
    }
    if (result.count < 100) break;
  }
  throw Error('No matching desktop appliance release. Try building locally.');
}

// Write only generated names within a fresh staging directory. A partial or
// unverified download never becomes the input to a hypervisor or disk writer.
async function download(commit,name,ctx) {
  check(/^BambuStudio-Glass-Appliance-(?:x86_64\.(?:ova|img\.gz)|arm64\.img\.gz)$/.test(name),
    'Unknown appliance file.');
  const api = async ([route,...args]) => JSON.parse(await ctx.run('gh',['api','repos/' + project + '/' + route,...args]));
  const {tag,sums,files} = await findRelease(commit,name,api);
  const dir = fs.mkdtempSync(path.join(ctx.temp,'appliance-'));
  const staged = path.join(dir,'assembled');
  const fetch = async entry => {
    ctx.signal?.throwIfAborted();
    await ctx.run('gh',['release','download',tag,'--repo',project,'--dir',dir,'--pattern',entry.name],{timeout:1800000});
    const file = path.join(dir,entry.name);
    const stat = fs.lstatSync(file);
    check(stat.isFile() && stat.size === entry.size,'Release asset length changed.');
    return file;
  };
  try {
    const manifestFile = await fetch(sums);
    const bytes = fs.readFileSync(manifestFile);
    check(!sums.digest || sums.digest === 'sha256:' + crypto.createHash('sha256').update(bytes).digest('hex'),
      'Checksum manifest digest mismatch.');
    const text = bytes.toString('utf8').replace(/^\uFEFF/,'');
    const expected = reference(text,name);
    check(rows(text).filter(m => m[2].startsWith(name + '.part')).length === (files.length === 1 ? 0 : files.length),
      'Manifest part count mismatch.');
    const confirmed = files.map(entry => {
      const digest = reference(text,entry.name);
      check(!entry.digest || entry.digest === 'sha256:' + digest,'Release and manifest digests disagree.');
      return {entry,digest};
    });
    const complete = crypto.createHash('sha256');
    for (const {entry,digest} of confirmed) {
      const file = await fetch(entry);
      let length = 0;
      const part = crypto.createHash('sha256');
      const verify = new Transform({transform(chunk,encoding,next) {
        length += chunk.length;
        if (length > entry.size) return next(Error('Release asset grew during verification.'));
        part.update(chunk); complete.update(chunk);
        next(null,chunk);
      }});
      await pipeline(fs.createReadStream(file),verify,fs.createWriteStream(staged,{flags:'a',mode:0o600}),{signal:ctx.signal});
      check(length === entry.size && part.digest('hex') === digest,'Appliance part checksum mismatch.');
      fs.unlinkSync(file);
    }
    check(complete.digest('hex') === expected && await hash(staged) === expected,'Assembled appliance checksum mismatch.');
    ctx.signal?.throwIfAborted();
    fs.linkSync(staged,path.join(ctx.temp,name));
  } finally {
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});
  }
}
module.exports = {download,reference,hash};
