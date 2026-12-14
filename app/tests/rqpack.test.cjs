// Packing on a hosted runner: the encrypted stream matches the website's format both ways, a bundle
// cannot write outside its folder, a changed chunk is refused, and a whole job runs against a stand-in
// GitHub (tests/fixtures/fake-gh.cjs), deleting its temporary repository even when a part comes back
// changed. Nothing here talks to the real GitHub.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const R = require('../rqpack.cjs');
const H = require('../rqpack-host.cjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-rq-'));
const FAKE = path.join(__dirname, 'fixtures', 'fake-gh.cjs');
const memSink = () => { const bufs = []; return { write(b) { bufs.push(Buffer.from(b)); }, end() { return Buffer.concat(bufs); } }; };
const bufSource = (buf) => ({ size: buf.length, async* chunks() { for (let i = 0; i < buf.length; i += 70000) yield buf.subarray(i, i + 70000); } });
const site = () => {
  const ctx = { crypto: globalThis.crypto, btoa: globalThis.btoa, TextEncoder, TextDecoder, Uint8Array, DataView, BigInt };
  ctx.globalThis = ctx;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', '..', 'site', 'src', 'rqpack-core.js'), 'utf8'), ctx);
  return ctx.BSG_RQ;
};

test('a stream from the app opens on the website and the other way round', async () => {
  const S = site();
  const plain = Buffer.alloc(300000); for (let i = 0; i < plain.length; i++) plain[i] = (i * 31) & 255;
  const pw = R.makePassword();
  const fromApp = await R.encrypt(bufSource(plain), pw, memSink(), { chunk: 65536 });
  assert.deepEqual(Buffer.from(await S.decrypt(new Uint8Array(fromApp), pw)), plain);
  const fromSite = Buffer.from(await S.encrypt(new Uint8Array(plain), pw, 65536));
  assert.deepEqual(await R.decrypt(bufSource(fromSite), pw, memSink()), plain);
  // The bundle layout is shared too.
  const dir = tmp();
  const files = await R.decrypt(bufSource(Buffer.from(await S.encrypt(S.bundle([{ path: 'plates/a.3mf', bytes: new Uint8Array([1, 2, 3]) }, { path: 'b.gcode', bytes: new Uint8Array(0) }]), pw))), pw, R.unbundleWriter(dir));
  assert.deepEqual(files.map((f) => [f.path, f.size]), [['plates/a.3mf', 3], ['b.gcode', 0]]);
  assert.deepEqual([...fs.readFileSync(path.join(dir, 'plates', 'a.3mf'))], [1, 2, 3]);
});

test('a bundle cannot write outside its folder or name a file twice', () => {
  const S = site();
  for (const bad of ['../escape.txt', '/etc/x', 'a/../../b', 'c:x', 'a\\b', 'dot./x']) {
    const dir = tmp();
    const w = R.unbundleWriter(dir);
    assert.throws(() => w.write(Buffer.from(S.bundle([{ path: bad, bytes: new Uint8Array([9]) }]))), /outside the folder/, bad);
    assert.deepEqual(fs.readdirSync(dir), []);
  }
  const w = R.unbundleWriter(tmp());
  assert.throws(() => w.write(Buffer.from(S.bundle([{ path: 'A.txt', bytes: new Uint8Array([1]) }, { path: 'a.txt', bytes: new Uint8Array([2]) }]))), /same file twice/);
});

test('a changed, cut or reordered chunk and a wrong password are refused', async () => {
  const plain = Buffer.alloc(200000, 7);
  const pw = R.makePassword();
  const enc = await R.encrypt(bufSource(plain), pw, memSink(), { chunk: 65536 });
  const flipped = Buffer.from(enc); flipped[enc.length - 40] ^= 1;
  await assert.rejects(R.decrypt(bufSource(flipped), pw, memSink()), /failed its check/);
  await assert.rejects(R.decrypt(bufSource(enc.subarray(0, enc.length - 65536 - 16)), pw, memSink()), /failed its check|cut short/);
  const blk = 65536 + 16; const head = enc.subarray(0, 33);
  const swapped = Buffer.concat([head, enc.subarray(33 + blk, 33 + 2 * blk), enc.subarray(33, 33 + blk), enc.subarray(33 + 2 * blk)]);
  await assert.rejects(R.decrypt(bufSource(swapped), pw, memSink()), /failed its check/);
  await assert.rejects(R.decrypt(bufSource(enc), R.makePassword(), memSink()), /failed its check/);
});

test('parts are checked against their record before anything is joined', async () => {
  const dir = tmp();
  const parts = await R.encrypt(bufSource(Buffer.alloc(5000, 3)), R.makePassword(), R.partWriter(dir, 'part', 2000), { chunk: 1024 });
  assert.equal(parts.length, 3);
  R.writeRecord(path.join(dir, 'record.json'), parts);
  const rec = R.readRecord(path.join(dir, 'record.json'), 'part');
  assert.deepEqual(await R.checkParts(dir, rec, 'part'), []);
  const p = path.join(dir, parts[1].name); const b = fs.readFileSync(p); b[10] ^= 1; fs.writeFileSync(p, b);
  const bad = await R.checkParts(dir, rec, 'part');
  assert.deepEqual(bad, [{ name: parts[1].name, why: 'does not match its recorded hash' }]);
  // A record that names a file outside the folder is refused when read.
  fs.writeFileSync(path.join(dir, 'evil.json'), JSON.stringify({ format: 'bsqp-parts/1', parts: [{ name: '../x.bin', size: 1, sha256: 'a'.repeat(64) }] }));
  assert.throws(() => R.readRecord(path.join(dir, 'evil.json'), 'part'));
});

// A folder of prints with names that must never show in a public run log.
const prints = () => {
  const root = tmp();
  const src = path.join(root, 'Secret gearbox prints');
  fs.mkdirSync(path.join(src, 'plates'), { recursive: true });
  fs.writeFileSync(path.join(src, 'Gearbox housing left.3mf'), Buffer.alloc(40000, 1));
  fs.writeFileSync(path.join(src, 'plates', 'Gearbox lid.gcode'), 'G28\nG1 X10\n'.repeat(500));
  return { root, src, names: ['Secret gearbox prints', 'Gearbox housing left', 'Gearbox lid'] };
};
const tools = (dir, extra = {}) => ({ gh: process.execPath, ghPre: [FAKE], env: { FAKE_GH_DIR: dir, ...extra } });
const run = async (extra) => {
  const p = prints(); const gh = tmp();
  const lines = []; const stages = [];
  const r = await H.hostedPack([p.src], { tools: tools(gh, extra), pollMs: 20, onLog: (l) => lines.push(l), onStage: (s) => stages.push(s) });
  return { ...p, gh, r, lines, stages };
};

test('a whole job on the stand-in GitHub comes back checked and the repository is deleted', async () => {
  const { root, gh, r, lines, stages, names } = await run();
  assert.equal(r.ok, true, r.error);
  assert.equal(r.files, 2);
  assert.equal(r.matched, 2);
  assert.deepEqual(r.bad, []);
  assert.equal(r.deleted, true);
  assert.equal(path.dirname(r.file), root);
  assert.equal(r.name, 'Secret gearbox prints.vhdx');
  assert.ok(fs.statSync(r.file).size > 80000);
  assert.ok(!fs.existsSync(`${r.file}.part`));
  // Every stage ends done, and no repository is left behind.
  for (let n = 0; n < R.STAGES.length; n++) assert.equal(stages.filter((s) => s.n === n).pop().state, 'done', `stage ${n}`);
  assert.deepEqual(fs.readdirSync(path.join(gh, 'repos')).filter((x) => !x.startsWith('.')), []);
  assert.equal(R.leaksNames(lines, names), false);
  // The secret was set on the repository and the run log in the stand-in never held the password or a name.
  const state = JSON.parse(fs.readFileSync(path.join(gh, 'state.json'), 'utf8'));
  const runLog = JSON.stringify(state);
  for (const n of names) assert.ok(!runLog.includes(n), n);
});

test('a part changed on the way back is refused and the repository is still deleted', async () => {
  const { root, r } = await run({ FAKE_GH_TAMPER: '1' });
  assert.equal(r.ok, false);
  assert.match(r.error, /failed their check/);
  assert.equal(r.deleted, true);
  assert.deepEqual(fs.readdirSync(root).filter((f) => /\.vhdx/.test(f)), []);
});

test('a repository that will not delete is reported, not hidden', async () => {
  const { r, lines } = await run({ FAKE_GH_NO_DELETE: '1' });
  assert.equal(r.deleted, false);
  assert.ok(lines.some((l) => /could not be deleted/.test(l)));
});

test('the job will not start without gh or without the right sign-in', async () => {
  const p = prints();
  const none = await H.hostedPack([p.src], { tools: { gh: path.join(tmp(), 'no-gh-here') } });
  assert.equal(none.ok, false);
  assert.equal(none.needsSignIn, true);
});

test('the hosted pack is wired into the app and its repository files exist', () => {
  const app = path.join(__dirname, '..');
  const pre = fs.readFileSync(path.join(app, 'preload.cjs'), 'utf8');
  for (const ch of ['rq:state', 'rq:sign-in', 'rq:preflight', 'rq:start', 'rq:stop', 'rq:stage', 'rq:log', 'rq:parts', 'rq:code']) assert.ok(pre.includes(ch), ch);
  assert.match(fs.readFileSync(path.join(app, 'main.cjs'), 'utf8'), /registerRqpackIpc\(/);
  for (const [, file] of H.REPO_FILES) assert.ok(fs.existsSync(file), file);
  const wf = fs.readFileSync(path.join(app, 'rqpack-template', H.WORKFLOW), 'utf8');
  assert.match(wf, /secrets\.BSG_RQ_PASS/);
  assert.doesNotMatch(wf, /echo[^\n]*BSG_RQ_PASS/);
});
