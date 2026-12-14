// Tests for the bundled tools (src/bundle-core.js): the lookups match the app's own code, nothing is
// ever downloaded at run time, the pinned downloads match build.manifest.json, and a downloaded file
// is recognised only by its SHA-256.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Bn = require('../src/bundle-core.js');
const manifest = JSON.parse(readFileSync(new URL('../../build.manifest.json', import.meta.url), 'utf8'));
const src = (p) => readFileSync(new URL(`../../app/${p}`, import.meta.url), 'utf8');

test('each tool is looked up where the app looks, with its own variable first', () => {
  const app = { engine: src('engine.cjs'), slicer: src('slicer.cjs'), ffmpeg: src('printer/rtsp-camera.cjs') };
  for (const t of Bn.TOOLS) {
    assert.ok(app[t.id].includes(t.env), `${t.id} reads ${t.env}`);
    assert.ok(app[t.id].includes(t.file.replace('.exe', '')), t.file);
    const r = Bn.resolve(t, { env: { [t.env]: 'D:\\tools\\' + t.file } });
    assert.equal(r.looked[0].kind, 'env');
    assert.equal(r.found.kind, 'env');
    assert.ok(r.looked.slice(1).every((k) => k.res === 'skip'));
    assert.equal(Bn.resolve(t, {}).found.kind, 'bundled');
    assert.ok(Bn.resolve(t, {}).found.path.startsWith(Bn.RES));
  }
  assert.ok(src('slicer.cjs').includes('profiles'));
  assert.equal(Bn.TOOLS.find((t) => t.id === 'engine').places().length, 4);
});

test('a missing copy is reported with what stops, never fetched', () => {
  const all = Bn.resolveAll({ missing: ['ffmpeg'] });
  const ff = all.find((x) => x.tool.id === 'ffmpeg');
  assert.equal(ff.found, null);
  assert.match(ff.message, /Camera view needs the bundled video decoder/);
  assert.ok(ff.looked.every((k) => k.res === 'missing'));
  assert.match(Bn.resolveAll({ missing: ['slicer'] })[1].message, /falls back to the small engine/);
  assert.match(Bn.resolveAll({ missing: ['slicer', 'engine'] })[1].message, /unavailable/);
  for (const r of Bn.resolveAll({})) assert.equal(r.network, false);
});

test('the build downloads are the ones pinned in build.manifest.json', () => {
  const pin = { node: manifest.tools.node, cmake: manifest.tools.cmake, gh: manifest.tools.gh, slicer: manifest.slicer, ffmpeg: manifest.ffmpeg };
  assert.equal(Bn.BUILD.length, Object.keys(pin).length);
  for (const b of Bn.BUILD) {
    assert.equal(b.sha256, pin[b.id].sha256, b.id);
    assert.equal(b.version, pin[b.id].version, b.id);
    assert.ok(pin[b.id].url.endsWith('/' + b.file), b.id);
    assert.equal(b.check, pin[b.id].check, b.id);
  }
  assert.equal(Bn.TOOLCHAIN, manifest.toolchainRoot);
  assert.equal(Bn.prepare(Bn.BUILD[0], { network: false, kept: false }).state, 'bad');
  assert.equal(Bn.prepare(Bn.BUILD[0], { network: false, kept: true }).state, 'ok');
  assert.equal(Bn.prepare(Bn.BUILD[0], { network: true, kept: false }).state, 'acc');
});

test('a downloaded file is recognised by its SHA-256, not its name', async () => {
  const bytes = new TextEncoder().encode('not the real zip');
  const r = await Bn.identify('cmake-4.5.1-windows-x86_64.zip', bytes);
  assert.equal(r.ok, false);
  assert.equal(r.sum, createHash('sha256').update(bytes).digest('hex'));
  assert.match(r.text, /SHA-256 is different/);
  assert.equal((await Bn.identify('x.bin', bytes)).b, null);
});

test('the page counts files from other sites', () => {
  const o = 'https://example.test';
  const r = Bn.sameSite([{ name: `${o}/site.css?v=1`, initiatorType: 'link', encodedBodySize: 10 }, { name: 'https://cdn.other/x.js', initiatorType: 'script' }], o);
  assert.equal(r.others, 1);
  assert.equal(r.files[0].name, '/site.css');
});
