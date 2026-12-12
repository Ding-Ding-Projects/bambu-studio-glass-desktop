'use strict';
// Seals and opens the files a slice job sends through a GitHub release.
// The app and the GitHub Actions run both use this file, so both sides agree
// on the format:
//   "BSGE1" | 12-byte nonce | 16-byte tag | AES-256-GCM ciphertext
// The plaintext is a 4-byte big-endian header length, a JSON header, then the
// file's bytes. The job id and the direction are bound in as associated data,
// so a sealed file only opens for the job and the direction it was made for.
// The key is 32 random bytes made on the person's computer; on the runner it
// comes from the BSG_KEY repository secret and is never printed.
// SPDX-License-Identifier: AGPL-3.0-only
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const MAGIC = Buffer.from('BSGE1');
const JOB = /^[0-9a-f]{16}$/;

function keyFrom(text) {
  const key = Buffer.from(String(text || '').trim(), 'base64');
  if (key.length !== 32) throw new Error('The key is not a 32-byte key.');
  return key;
}
const aad = (job, way) => {
  if (!JOB.test(job)) throw new Error('The job id is not valid.');
  if (way !== 'in' && way !== 'out') throw new Error('The direction is not valid.');
  return Buffer.from(`bsg-slice:${job}:${way}`);
};

function seal(key, job, way, header, body) {
  const head = Buffer.from(JSON.stringify(header || {}));
  const len = Buffer.alloc(4);
  len.writeUInt32BE(head.length);
  const nonce = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, nonce);
  c.setAAD(aad(job, way));
  const data = Buffer.concat([c.update(len), c.update(head), c.update(body || Buffer.alloc(0)), c.final()]);
  return Buffer.concat([MAGIC, nonce, c.getAuthTag(), data]);
}

function open(key, job, way, sealed) {
  if (sealed.length < MAGIC.length + 28 + 4 || !sealed.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('The file is not a sealed slice file.');
  const nonce = sealed.subarray(5, 17);
  const tag = sealed.subarray(17, 33);
  const d = crypto.createDecipheriv('aes-256-gcm', key, nonce);
  d.setAAD(aad(job, way));
  d.setAuthTag(tag);
  let plain;
  try { plain = Buffer.concat([d.update(sealed.subarray(33)), d.final()]); } catch { throw new Error('The sealed file does not open with this key.'); }
  const n = plain.readUInt32BE(0);
  if (n > plain.length - 4) throw new Error('The sealed file is damaged.');
  return { header: JSON.parse(plain.subarray(4, 4 + n).toString('utf8')), body: plain.subarray(4 + n) };
}

const safeName = (n) => (typeof n === 'string' && /^model\.[a-z0-9]{1,5}$/.test(n) ? n : null);

// On the runner: job.bin -> <dir>/<model name> and <dir>/job.args
function openJob(key, job, file, dir) {
  const { header, body } = open(key, job, 'in', fs.readFileSync(file));
  const name = safeName(header.model);
  if (!name || typeof header.args !== 'string' || header.args.length > 100000) throw new Error('The job is not valid.');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), body);
  fs.writeFileSync(path.join(dir, 'job.args'), header.args);
}

// On the runner: the engine's answer and the sliced file -> done.bin.
// The answer holds the sliced file's SHA-256, so the app can check what arrived.
function sealResult(key, job, dir, file) {
  if (!fs.existsSync(path.join(dir, 'job.args'))) {
    const result = { ok: false, code: 'job-unopened', error: 'The job could not be opened on GitHub Actions. The key kept there may not match this computer.' };
    fs.writeFileSync(file, seal(key, job, 'out', result, Buffer.alloc(0)));
    return;
  }
  let result = null;
  const outText = fs.existsSync(path.join(dir, 'stdout.txt')) ? fs.readFileSync(path.join(dir, 'stdout.txt'), 'utf8') : '';
  const last = outText.trim().split(/\r?\n/).filter(Boolean).pop();
  try { result = last ? JSON.parse(last) : null; } catch { result = null; }
  const gcodePath = path.join(dir, 'out.gcode');
  let body = Buffer.alloc(0);
  if (!result) {
    const errText = fs.existsSync(path.join(dir, 'stderr.txt')) ? fs.readFileSync(path.join(dir, 'stderr.txt'), 'utf8') : '';
    const note = errText.trim().split(/\r?\n/).filter((l) => l && !l.startsWith('{')).pop() || '';
    result = { ok: false, code: 'engine-failed', error: `The slicing engine stopped${note ? `: ${note.slice(0, 300)}` : '.'}` };
  } else if (result.ok && fs.existsSync(gcodePath)) {
    body = fs.readFileSync(gcodePath);
    result.gcode_sha256 = crypto.createHash('sha256').update(body).digest('hex');
  } else if (result.ok) {
    result = { ok: false, code: 'engine-failed', error: 'The slicing engine wrote no sliced file.' };
  }
  delete result.gcode;
  fs.writeFileSync(file, seal(key, job, 'out', result, body));
}

if (require.main === module) {
  // Usage on the runner (the key comes from the BSG_KEY environment variable):
  //   node crypt.cjs open <job> <job.bin> <dir>
  //   node crypt.cjs seal <job> <dir> <done.bin>
  const [what, job, a, b] = process.argv.slice(2);
  try {
    const key = keyFrom(process.env.BSG_KEY);
    if (what === 'open') openJob(key, job, a, b);
    else if (what === 'seal') sealResult(key, job, a, b);
    else throw new Error('Use open or seal.');
  } catch (err) {
    // Only the message: never the key, the paths' contents or a stack with values in it.
    process.stderr.write(`${err.message}\n`);
    process.exit(1);
  }
}

module.exports = { seal, open, keyFrom, openJob, sealResult, MAGIC };
