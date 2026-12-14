// The Virtual disks page: new disks, Quick pack read back by SHA-256, convert between VHDX and VHD,
// files never replaced, and diskpart only on Windows.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const V = require('../vdisk.cjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-vdisk-'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function sampleFolder(dir) {
  const root = path.join(dir, 'Hinge bracket set');
  fs.mkdirSync(path.join(root, 'G-code', 'Plate 2'), { recursive: true });
  const files = {
    'Hinge bracket set.3mf': crypto.randomBytes(2_500_000),
    'G-code/Plate 1.gcode': Buffer.from('G28\nG1 X10 Y10\n'.repeat(4000)),
    'G-code/Plate 2/Plate 2 with a long name, kept as written.gcode': Buffer.from('; empty plate\n'),
    'notes.txt': Buffer.alloc(0),
  };
  for (const [rel, b] of Object.entries(files)) fs.writeFileSync(path.join(root, rel), b);
  return { root, files };
}

test('a new disk is an empty, expandable VHDX or VHD of the size asked, never replacing a file', async () => {
  const dir = tmp();
  const a = await V.create({ folder: dir, name: 'Scratch', format: 'vhdx', gb: 2 });
  const b = await V.create({ folder: dir, name: 'Scratch', format: 'vhdx', gb: 2 });
  assert.equal(path.basename(a), 'Scratch.vhdx');
  assert.equal(path.basename(b), 'Scratch (2).vhdx');
  const info = await V.inspectFile(a);
  assert.equal(info.kind, 'VHDX');
  assert.equal(info.type, 'dynamic');
  assert.equal(info.virtualSize, 2 * 1024 ** 3);
  assert.equal(info.used, 0);
  assert.ok(info.fileSize < 8 * 1024 ** 2, 'an empty disk starts small');
  const c = await V.create({ folder: dir, name: 'Old style', format: 'vhd', gb: 1 });
  const vi = await V.inspectFile(c);
  assert.equal(vi.kind, 'VHD');
  assert.equal(vi.virtualSize, 1024 ** 3);
  assert.equal(vi.note, '');
  await assert.rejects(() => V.create({ folder: dir, name: 'Huge', format: 'vhd', gb: 3000 }), /at most/);
});

test('Quick pack writes a VHDX beside the folder and every file reads back with the same SHA-256', async () => {
  const dir = tmp();
  const { root, files } = sampleFolder(dir);
  const sum = V.summary([root]);
  assert.equal(sum.files, 4);
  assert.equal(sum.target, 'Hinge bracket set.vhdx');
  const steps = [];
  const r = await V.quickPack([root], (s) => steps.push(s.step));
  assert.deepEqual([...new Set(steps)], ['size', 'create', 'copy', 'verify', 'leave']);
  assert.equal(r.file, path.join(dir, 'Hinge bracket set.vhdx'));
  assert.equal(r.matched, 4);
  assert.deepEqual(r.bad, []);
  const m = V.blockMap(r.file);
  const back = Object.fromEntries(V.fatFiles(m.readV).map((f) => [f.path, f]));
  m.close();
  for (const [rel, b] of Object.entries(files)) {
    assert.equal(back[rel].size, b.length, rel);
    assert.equal(back[rel].sha, sha(b), rel);
  }
  // The sources stay where they were, untouched, and a second pack gets a free name.
  assert.equal(sha(fs.readFileSync(path.join(root, 'Hinge bracket set.3mf'))), sha(files['Hinge bracket set.3mf']));
  const again = await V.quickPack([root]);
  assert.equal(again.name, 'Hinge bracket set (2).vhdx');
});

test('Quick pack grows the disk past its plan without asking when the files need more', () => {
  const files = Array.from({ length: 4000 }, (_, i) => ({ path: `f${i}.bin`, size: 1, data: new Uint8Array(1) }));
  const lay = V.VD.packLayout(files, { label: 'MANY', planned: 64 * 1024 * 1024, when: new Date(0) });
  assert.ok(lay.disk >= lay.planned);
  const big = [{ path: 'big.bin', size: 80 * 1024 * 1024, data: new Uint8Array(80 * 1024 * 1024) }];
  const grown = V.VD.packLayout(big, { label: 'BIG', planned: 64 * 1024 * 1024, when: new Date(0) });
  assert.equal(grown.grew, true);
  assert.ok(grown.disk > grown.planned);
});

test('Quick pack refuses a file FAT32 cannot hold before writing anything', () => {
  const dir = tmp();
  const f = path.join(dir, 'Too big.bin');
  fs.writeFileSync(f, '');
  fs.truncateSync(f, 4 * 1024 ** 3); // sparse, so the test machine keeps its space
  assert.throws(() => V.collect([f]), /FAT32 holds files up to 4 GB/);
  assert.deepEqual(fs.readdirSync(dir), ['Too big.bin']);
});

test('convert copies the used blocks into a new file beside the source, and back again', async () => {
  const dir = tmp();
  const { root, files } = sampleFolder(dir);
  const packed = await V.quickPack([root]);
  const toVhd = await V.convert(packed.file, 'vhd');
  assert.equal(toVhd.name, 'Hinge bracket set.vhd');
  assert.ok(fs.existsSync(packed.file), 'the source is kept');
  const back = await V.convert(toVhd.file, 'vhdx');
  assert.equal(back.name, 'Hinge bracket set (2).vhdx');
  for (const file of [toVhd.file, back.file]) {
    const m = V.blockMap(file);
    const got = Object.fromEntries(V.fatFiles(m.readV).map((f) => [f.path, f.sha]));
    m.close();
    for (const [rel, b] of Object.entries(files)) assert.equal(got[rel], sha(b), `${path.basename(file)}: ${rel}`);
  }
  await assert.rejects(() => V.convert(packed.file, 'vhdx'), /already a VHDX/);
});

test('a differencing disk is listed with its parent but not converted', async () => {
  const dir = tmp();
  const made = V.VD.vhd(1024 ** 3);
  const b = Buffer.concat(made.parts.map((x) => Buffer.from(x)));
  const sum = (from, len, at) => { b.writeUInt32BE(0, at); let t = 0; for (let i = from; i < from + len; i++) t += b[i]; b.writeUInt32BE((~t) >>> 0, at); };
  for (const f of [0, b.length - 512]) { b.writeUInt32BE(4, f + 60); sum(f, 512, f + 64); }
  for (const [i, c] of [...'base.vhd'].entries()) b.writeUInt16BE(c.charCodeAt(0), 512 + 64 + i * 2);
  sum(512, 1024, 548);
  const child = path.join(dir, 'child.vhd');
  fs.writeFileSync(child, b);
  const info = await V.inspectFile(child);
  assert.equal(info.type, 'differencing');
  assert.equal(info.parent, 'base.vhd');
  await assert.rejects(() => V.convert(child, 'vhdx'), /Merge it into its parent first/);
});

test('diskpart runs only on Windows, elevated, from a script, and reports what it said', async () => {
  const off = await V.runDiskpart(['select vdisk file="C:\\a.vhdx"', 'attach vdisk'], { platform: 'linux' });
  assert.equal(off.windowsOnly, true);
  let seen;
  const fakeOk = (cmd, args, _o, cb) => {
    seen = { cmd, args };
    const out = /> "([^"]+)"/.exec(args[3])[1];
    const script = /\/s "([^"]+)"/.exec(args[3])[1];
    seen.script = fs.readFileSync(script, 'utf8');
    fs.writeFileSync(out, 'DiskPart successfully selected the virtual disk file.\r\n  100 percent completed\r\nDiskPart successfully attached the virtual disk file.\r\n');
    cb(null);
  };
  const ok = await V.runDiskpart(['select vdisk file="C:\\Disks\\a.vhdx"', 'attach vdisk'], { platform: 'win32', exec: fakeOk });
  assert.equal(ok.ok, true);
  assert.equal(seen.cmd, 'powershell.exe');
  assert.match(seen.args[3], /-Verb RunAs/);
  assert.equal(seen.script, 'select vdisk file="C:\\Disks\\a.vhdx"\r\nattach vdisk\r\nexit\r\n');
  const refused = await V.runDiskpart(['detach vdisk'], { platform: 'win32', exec: (_c, _a, _o, cb) => cb(new Error('The operation was canceled by the user.')) });
  assert.equal(refused.ok, false);
  assert.match(refused.error, /administrator rights/);
  const quote = await V.runDiskpart(['select vdisk file="C:\\a"b.vhdx"'], { platform: 'win32', exec: () => assert.fail('must not run') });
  assert.equal(quote.ok, false);
});

test('the page is wired into the shell, the tab list and the bridge', () => {
  const ui = path.join(__dirname, '..', 'ui');
  const read = (f) => fs.readFileSync(path.join(ui, f), 'utf8');
  assert.match(read('index.html'), /id="ws-vdisks"/);
  assert.match(read('index.html'), /lib\/vdisk-core\.js[\s\S]*vdisks\.js/);
  assert.match(read('shell.js'), /'dimsum', 'vdisks'[,\]]/);
  assert.match(read('workspacetabs.js'), /'dimsum', 'vdisks'[,\]]/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'preload.cjs'), 'utf8'), /vdisk: \{/);
  // The app's copy of the disk writer matches the website's apart from its own header and creator name.
  const strip = (s) => s.replace(/^(\/\/.*\n)+/, '').replace("'Bambu Studio Glass website'", "'Bambu Studio Glass'");
  const site = path.join(__dirname, '..', '..', 'site', 'src', 'vdisk-core.js');
  if (fs.existsSync(site)) assert.equal(strip(read('lib/vdisk-core.js')), strip(fs.readFileSync(site, 'utf8')));
});
