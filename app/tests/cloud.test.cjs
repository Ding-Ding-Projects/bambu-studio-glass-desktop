'use strict';
// Bambu network plugin: resource listing, download checks, zip safety and the C++ host.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { extractZip, crc32 } = require('../cloud/unzip.cjs');
const { pickResource, isTrustedUrl, resourceUrl, ensurePlugin, libraryName, installedInfo } = require('../cloud/plugin.cjs');
const { CloudHost } = require('../cloud/host.cjs');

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
