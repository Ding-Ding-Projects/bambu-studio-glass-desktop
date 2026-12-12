'use strict';
// Bambu network plugin: resource listing, download checks, zip safety and the C++ host.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { extractZip, crc32 } = require('../cloud/unzip.cjs');
const { pickResource, isTrustedUrl, resourceUrl, ensurePlugin, verifySignatures, libraryName, installedInfo } = require('../cloud/plugin.cjs');
const { CloudHost, CloudHostStopError } = require('../cloud/host.cjs');
const { spawn } = require('node:child_process');

// Builds a zip with deflated entries.
function makeZip(entries) {
  const locals = []; const central = []; let offset = 0;
  for (const [name, text] of entries) {
    const data = Buffer.from(text); const comp = zlib.deflateRawSync(data); const n = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc32(data), 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc32(data), 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, n, comp); central.push(ch, n); offset += 30 + n.length + comp.length;
  }
  const cd = Buffer.concat(central); const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-cloud-'));

test('only trusts HTTPS addresses on Bambu Lab domains', () => {
  assert.ok(isTrustedUrl('https://public-cdn.bblmw.com/upgrade/bambu/plugins/x.zip'));
  assert.ok(isTrustedUrl('https://bambulab.com/sign-in'));
  assert.ok(!isTrustedUrl('http://bambulab.com/x'));
  assert.ok(!isTrustedUrl('https://bambulab.com.evil.example/x'));
  assert.ok(!isTrustedUrl('https://evilbambulab.com/x'));
  assert.match(resourceUrl('US'), /^https:\/\/api\.bambulab\.com\/v1\/iot-service\/api\/slicer\/resource\?slicer\/plugins\/cloud=/);
  assert.match(resourceUrl('CN'), /^https:\/\/api\.bambulab\.cn\//);
});

test('reads the plugin entry from Bambu\'s listing and refuses other hosts', () => {
  const ok = { message: 'success', resources: [{ type: 'slicer/plugins/cloud', version: '02.09.02.10', url: 'https://public-cdn.bblmw.com/p.zip' }] };
  assert.equal(pickResource(JSON.stringify(ok)).version, '02.09.02.10');
  assert.throws(() => pickResource({ resources: [{ type: 'slicer/plugins/cloud', url: 'https://example.com/p.zip' }] }), /not on a Bambu Lab server/);
  assert.throws(() => pickResource({ resources: [] }), /did not list/);
});

test('extracts a zip and refuses paths outside the folder', () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'ok.zip'), makeZip([['plugins/a.txt', 'hello']]));
  assert.deepEqual(extractZip(path.join(d, 'ok.zip'), path.join(d, 'out')), [path.join('plugins', 'a.txt')]);
  fs.writeFileSync(path.join(d, 'bad.zip'), makeZip([['../escape.txt', 'x']]));
  assert.throws(() => extractZip(path.join(d, 'bad.zip'), path.join(d, 'out2')), /Unsafe path/);
});

test('downloads, checks and installs the plugin, then skips the same version', async () => {
  const ud = tmp();
  const lib = libraryName();
  const zip = makeZip([[`linux/${lib}`, 'binary'], ['linux/libBambuSource.so', 'x']]);
  const calls = [];
  const fetchImpl = async (u) => { calls.push(u); return u.includes('iot-service') ? Buffer.from(JSON.stringify({ resources: [{ type: 'slicer/plugins/cloud', version: '1.2', url: 'https://public-cdn.bblmw.com/p.zip' }] })) : zip; };
  const states = [];
  const r = await ensurePlugin({ userData: ud, fetchImpl, verify: () => ({ checked: true }), onState: (s) => states.push(s) });
  assert.equal(r.updated, true);
  assert.equal(fs.readFileSync(path.join(ud, 'plugins', lib), 'utf8'), 'binary');
  assert.equal(installedInfo(ud).version, '1.2');
  assert.deepEqual(states, ['checking', 'downloading', 'verifying', 'ready']);
  const again = await ensurePlugin({ userData: ud, fetchImpl, verify: () => ({ checked: true }) });
  assert.equal(again.updated, false);
  assert.equal(calls.length, 3, 'second run only reads the listing');
});

test('a failed signature check installs nothing', async () => {
  const ud = tmp();
  const zip = makeZip([[libraryName(), 'binary']]);
  const fetchImpl = async (u) => (u.includes('iot-service') ? Buffer.from(JSON.stringify({ resources: [{ type: 'slicer/plugins/cloud', version: '1', url: 'https://public-cdn.bblmw.com/p.zip' }] })) : zip);
  await assert.rejects(ensurePlugin({ userData: ud, fetchImpl, verify: () => { throw new Error('not signed by Bambu Lab'); } }), /not signed/);
  assert.equal(fs.existsSync(path.join(ud, 'plugins')), false);
});

test('validates exact Authenticode signer per DLL and rechecks installed bytes', (t) => {
  const dir = tmp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bambu = '9FDA59514EB0789C9A41AA91C537510C106C9411D0862C907BE9CA8FA26431D0';
  const agora = '929F26DC24FADA492688198E31CCA700E6CF6D0FBB6088ECB386EF61761A2463';
  const digests = {
    "bambu_networking.dll": "50A8F989084EFB7EFC01B9E36FEF3AA5C406A0DAC1E3F05FA0EB2B290837418A",
    "bambusource.dll": "9A99FAE64BF0FD0B707D8A98FC2910E78A314C3A8EA085B10AE14F741BB5F7F8",
    "live555.dll": "44AF9C44FE21AF7CFF0E72A1368533759EA8F33964F655BC54B3FECC22F64F33",
    "agora_rtc_sdk.dll": "8C787C971B19BA66C840C9ABF88AD2A6A4C50D171152D035F8BEA0BAB77A8C16",
    "libagora-ffmpeg.dll": "992087AB4B5156363FEB10A15F7E1B3BEC76742888CA088AFBB9D498AED58AEE",
    "libagora-soundtouch.dll": "424307BE3AC37E42DAC6731914B110CB4FF1E5219EC72F18D9D708AFEF52D38C",
    "libaosl.dll": "B75E70F4829A4FC0EE7A5DD73934B135F76E0CE2F0142F505DB51562EB9E4ABE"
  };
  const signatures = [
    ['bambu_networking.dll', bambu], ['BambuSource.dll', bambu], ['live555.dll', bambu],
    ['agora_rtc_sdk.dll', agora], ['libagora-ffmpeg.dll', agora],
    ['libagora-soundtouch.dll', agora], ['libaosl.dll', agora],
  ].map(([name, fingerprint]) => ({ name, fingerprint, digest: digests[name.toLowerCase()], status: 'Valid', type: 'Authenticode' }));
  for (const { name } of signatures) fs.writeFileSync(path.join(dir, name), 'fixture');
  const readSignatures = (files) => {
    assert.deepEqual(files.map((file) => path.basename(file)).sort(), signatures.map(({ name }) => name).sort());
    return signatures;
  };
  assert.deepEqual(verifySignatures(dir, { readSignatures }), { checked: true, files: 7 });
  for (const [change, expected] of [
    [{ fingerprint: agora }, /certificate.*unrecognized/],
    [{ fingerprint: 'another certificate' }, /certificate.*unrecognized/],
    [{ type: 'Catalog' }, /certificate.*unrecognized/],
    [{ status: 'NotSigned' }, /NotSigned/],
    [{ status: 'HashMismatch' }, /HashMismatch/],
    [{ name: 'live555.dll', digest: digests['live555.dll'] }, /unexpected.*result/],
    [{ digest: digests['live555.dll'] }, /contents.*do not match/],
  ]) {
    assert.throws(() => verifySignatures(dir, { readSignatures: () => [{ ...signatures[0], ...change }, ...signatures.slice(1)] }), expected);
  }
  assert.throws(() => verifySignatures(dir, { readSignatures: () => [] }), /every network plugin file/);
  fs.writeFileSync(path.join(dir, 'plugin.json'), '{}');
  assert.throws(() => verifySignatures(dir, { readSignatures }), /Unexpected.*plugin.json/);
  assert.deepEqual(verifySignatures(dir, { readSignatures, installed: true }), { checked: true, files: 7 });
  fs.writeFileSync(path.join(dir, 'unexpected.exe'), 'fixture');
  assert.throws(() => verifySignatures(dir, { readSignatures, installed: true }), /Unexpected.*unexpected.exe/);
  fs.rmSync(path.join(dir, 'unexpected.exe'));
  fs.rmSync(path.join(dir, 'libaosl.dll'));
  assert.throws(() => verifySignatures(dir, { readSignatures, installed: true }), /no libaosl.dll/);
  fs.rmSync(path.join(dir, 'bambu_networking.dll'));
  assert.throws(() => verifySignatures(dir, { readSignatures, installed: true }), /no bambu_networking.dll/);
});

test('real Windows verifier rejects an unsigned local DLL fixture', { skip: process.platform !== 'win32' }, (t) => {
  const dir = tmp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of ["bambu_networking.dll","bambusource.dll","live555.dll","agora_rtc_sdk.dll","libagora-ffmpeg.dll","libagora-soundtouch.dll","libaosl.dll"]) {
    fs.writeFileSync(path.join(dir, name), 'unsigned');
  }
  assert.throws(() => verifySignatures(dir), /agora_rtc_sdk.dll.*(?:NotSigned|UnknownError)/);
});

test('rechecks same-version cache and preserves it until replacement verifies and activates', async (t) => {
  const userData = tmp();
  t.after(() => fs.rmSync(userData, { recursive: true, force: true }));
  const lib = libraryName();
  let payload = 'original';
  const fetchImpl = async (url) => url.includes('iot-service')
    ? Buffer.from(JSON.stringify({ resources: [{ type: 'slicer/plugins/cloud', version: '1', url: 'https://public-cdn.bblmw.com/test.zip' }] }))
    : makeZip([[lib, payload]]);
  const verify = (dir, { installed } = {}) => {
    const bytes = fs.readFileSync(path.join(dir, lib), 'utf8');
    if (installed || bytes === 'unsigned') throw new Error('signature check failed');
    return { checked: true };
  };
  const opts = { userData, fetchImpl, verify };
  const installed = path.join(userData, 'plugins', lib);
  const states = [];
  await ensurePlugin(opts);
  payload = 'unsigned';
  await assert.rejects(ensurePlugin({ ...opts, onState: (state) => states.push(state) }), /signature check failed/);
  assert.equal(fs.readFileSync(installed, 'utf8'), 'original');
  assert.deepEqual(states, ['checking', 'verifying', 'downloading', 'verifying']);
  payload = 'replacement';
  await assert.rejects(ensurePlugin({ ...opts, activate: () => { throw new Error('activation failed'); } }), /activation failed/);
  assert.equal(fs.readFileSync(installed, 'utf8'), 'original');
  const result = await ensurePlugin({ ...opts, activate: () => assert.equal(fs.readFileSync(installed, 'utf8'), 'replacement') });
  assert.equal(result.updated, true);
  assert.deepEqual(fs.readdirSync(userData), ['plugins']);
});

test('rejects duplicate archive entries, alternate streams and unexpected siblings', async (t) => {
  const userData = tmp();
  t.after(() => fs.rmSync(userData, { recursive: true, force: true }));
  const lib = libraryName();
  for (const [entries, expected] of [
    [[[lib, 'a'], [lib.toUpperCase(), 'b']], /duplicate entry/],
    [[[lib, 'a'], [lib + ':hidden', 'b']], /unsafe entry/],
    [[['wrapped/' + lib, 'a'], ['unknown.exe', 'b']], /outside the library folder/],
  ]) {
    const fetchImpl = async (url) => url.includes('iot-service')
      ? Buffer.from(JSON.stringify({ resources: [{ type: 'slicer/plugins/cloud', version: '1', url: 'https://public-cdn.bblmw.com/test.zip' }] }))
      : makeZip(entries);
    await assert.rejects(ensurePlugin({ userData, fetchImpl, verify: () => assert.fail('archive should be rejected before verification') }), expected);
  }
  assert.deepEqual(fs.readdirSync(userData), []);
});

function standInHost(script, timeouts) {
  return new CloudHost('cloud-host-fixture', {
    greetingMs: 1500, callMs: 100, stopMs: 250, ...timeouts,
    spawnProcess: (_exe, _args, options) => spawn(process.execPath, ['-e', script], options),
  });
}

test('cloud host rejects a missing greeting and waits for the hung process to exit', { timeout: 3000 }, async (t) => {
  const h = standInHost("process.stdin.resume(); setInterval(() => {}, 1000)", { greetingMs: 350 });
  t.after(() => h.stop());
  const starting = h.start();
  const proc = h.proc;
  await assert.rejects(starting, /did not become ready in time/);
  await h.stop();
  assert.ok(proc.exitCode !== null || proc.signalCode !== null, 'stop waits for process exit');
});

test('cloud host times out an unanswered call and invalidates the full request queue', { timeout: 3000 }, async (t) => {
  const h = standInHost("console.log(JSON.stringify({cmd: 'hello'})); process.stdin.resume(); setInterval(() => {}, 1000)");
  t.after(() => h.stop());
  await h.start();
  const proc = h.proc;
  const first = h.call('load');
  const next = h.call('status');
  await Promise.all([
    assert.rejects(first, /did not answer "load" in time/),
    assert.rejects(next, /did not answer "load" in time/),
  ]);
  await assert.rejects(h.call('status'), /not running/);
  await h.stop();
  assert.ok(proc.exitCode !== null || proc.signalCode !== null);
  assert.equal(h.queue.length, 0);
});

test('a plugin activation rollback waits until its hung cloud host has exited', { timeout: 3000 }, async (t) => {
  const userData = tmp();
  t.after(() => fs.rmSync(userData, { recursive: true, force: true }));
  const lib = libraryName();
  const installed = path.join(userData, 'plugins', lib);
  let version = '1';
  const fetchImpl = async (url) => url.includes('iot-service')
    ? Buffer.from(JSON.stringify({ resources: [{ type: 'slicer/plugins/cloud', version, url: 'https://public-cdn.bblmw.com/test.zip' }] }))
    : makeZip([[lib, version]]);
  const opts = { userData, fetchImpl, verify: () => ({ checked: true }) };
  await ensurePlugin(opts);
  version = '2';
  const h = standInHost("console.log(JSON.stringify({cmd: 'hello'})); process.stdin.resume(); setInterval(() => {}, 1000)");
  t.after(() => h.stop());
  await assert.rejects(ensurePlugin({ ...opts, activate: async () => {
    await h.start();
    try {
      await h.call('load');
    } finally {
      const proc = h.proc;
      assert.equal(fs.readFileSync(installed, 'utf8'), '2');
      await h.stop();
      assert.ok(proc.exitCode !== null || proc.signalCode !== null);
    }
  } }), /did not answer "load" in time/);
  assert.equal(fs.readFileSync(installed, 'utf8'), '1');
});

test('a plugin that cannot stop leaves the previous installation recoverable', async (t) => {
  const userData = tmp();
  t.after(() => fs.rmSync(userData, { recursive: true, force: true }));
  const lib = libraryName();
  let version = '1';
  const fetchImpl = async (url) => url.includes('iot-service')
    ? Buffer.from(JSON.stringify({ resources: [{ type: 'slicer/plugins/cloud', version, url: 'https://public-cdn.bblmw.com/test.zip' }] }))
    : makeZip([[lib, version]]);
  const opts = { userData, fetchImpl, verify: () => ({ checked: true }) };
  await ensurePlugin(opts);
  version = '2';
  await assert.rejects(ensurePlugin({ ...opts, activate: () => { throw new CloudHostStopError('The host did not stop.'); } }), /previous plugin remains/);
  const stage = fs.readdirSync(userData).find((name) => name.startsWith('.plugin-stage-'));
  assert.equal(fs.readFileSync(path.join(userData, stage, 'previous', lib), 'utf8'), '1');
  assert.equal(fs.readFileSync(path.join(userData, 'plugins', lib), 'utf8'), '2');
});

const host = process.env.BSG_CLOUD;
const fake = process.env.BSG_FAKE_PLUGIN_DIR;
test('the C++ host loads a plugin, signs in, keeps tracking off and signs out', { skip: !(host && fake) && 'set BSG_CLOUD and BSG_FAKE_PLUGIN_DIR' }, async () => {
  const h = new CloudHost(host);
  await h.start();
  assert.equal((await h.call('load', fake)).ok, true);
  assert.equal((await h.call('init', ['/tmp/c', '/tmp/l', '/tmp/k', 'US'].join('\t'))).ok, true);
  assert.equal((await h.call('status')).signedIn, false);
  const r = await h.call('change_user', JSON.stringify({ command: 'user_login', data: { token: 't' } }));
  assert.equal(r.signedIn, true);
  assert.equal((await h.call('status')).name, 'Test Maker');
  await h.call('logout');
  assert.equal((await h.call('status')).signedIn, false);
  await assert.rejects(h.call('change_user', 'a\nb'), /Bad argument/);
  h.stop();
});
