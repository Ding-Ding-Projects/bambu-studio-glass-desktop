'use strict';
// Runs on the hosted runner for Quick pack on a hosted machine. Everything it
// prints is a count, a part number or a size: never a file name or a path,
// because the run log of a public repository is public.
//   node runner.cjs unpack <in folder> <files folder>   check the parts, decrypt, unbundle
//   node runner.cjs pack <files folder>                 pack a VHDX beside it and check every file
//   node runner.cjs seal <vhdx> <out folder>            encrypt the disk and split it again
// The job password comes from the BSG_RQ_PASS secret.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const R = require('./rqpack.cjs');
const V = require('./vdisk.cjs');

const say = (t) => process.stdout.write(`${t}\n`);
const fail = (t) => { say(t); process.exit(1); };
const pass = () => { const p = process.env.BSG_RQ_PASS || ''; if (p.length < 32) fail('The job password secret is missing.'); return p; };

async function unpack(inDir, filesDir) {
  const rec = R.readRecord(path.join(inDir, 'record.json'), 'part');
  const bad = await R.checkParts(inDir, rec, 'part');
  if (bad.length) fail(`${bad.length} of ${rec.parts.length} parts failed their check. Nothing was decrypted.`);
  say(`${rec.parts.length} parts match their recorded hashes.`);
  fs.mkdirSync(filesDir, { recursive: true });
  const files = await R.decrypt(R.filesSource(R.partFiles(inDir, rec)), pass(), R.unbundleWriter(filesDir));
  if (Number.isSafeInteger(rec.files) && rec.files !== files.length) fail(`${files.length} files came out, ${rec.files} went in.`);
  say(`${files.length} files decrypted, ${R.gbText(files.reduce((s, f) => s + f.size, 0))}.`);
  fs.writeFileSync(path.join(path.dirname(filesDir), 'hashes.json'), JSON.stringify(files.map((f) => [f.path, f.sha256])));
}

async function pack(filesDir) {
  const want = new Map(JSON.parse(fs.readFileSync(path.join(path.dirname(filesDir), 'hashes.json'), 'utf8')));
  const r = await V.quickPack([filesDir]);
  if (r.bad.length || r.matched !== want.size) fail(`${r.bad.length} files in the disk differ from what was decrypted.`);
  const m = V.blockMap(r.file);
  let found;
  try { found = V.fatFiles(m.readV); } finally { m.close(); }
  const same = found.filter((f) => want.get(f.path) === f.sha).length;
  if (same !== want.size) fail(`${want.size - same} files in the disk do not match the hashes taken when they were decrypted.`);
  fs.renameSync(r.file, path.join(path.dirname(filesDir), 'pack.vhdx'));
  say(`VHDX packed: ${same} of ${want.size} files match by SHA-256, disk ${R.gbText(r.size)}${r.grew ? ', grown to fit' : ''}.`);
}

async function seal(vhdx, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const parts = await R.encrypt(R.filesSource([vhdx]), pass(), R.partWriter(outDir, 'back'));
  R.writeRecord(path.join(outDir, 'back.json'), parts);
  say(`Disk encrypted again and split into ${parts.length} ${parts.length === 1 ? 'part' : 'parts'}.`);
}

const [cmd, a, b] = process.argv.slice(2);
const run = { unpack: () => unpack(a, b), pack: () => pack(a), seal: () => seal(a, b) }[cmd];
if (!run || !a) fail('Use unpack, pack or seal.');
run().catch((e) => fail(e && e.message ? e.message : 'The step failed.'));
