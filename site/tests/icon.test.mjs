// The App icon tab on the Tools page: the shipped glass.ico read frame by frame, its release gate,
// where it is wired, and a packer that writes an ICO the same way scripts/package-icons.ps1 does.
// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const I = require(join(here, '..', 'src', 'icon-core.js'));
const root = join(here, '..', '..');
const dist = join(here, '..', 'dist');
const icoPath = join(root, 'app', 'ui', 'brand', 'glass.ico');

test('the sizes match the packaging script', () => {
  const script = readFileSync(join(root, 'scripts', 'package-icons.ps1'), 'utf8');
  const sizes = /foreach \(\$size in @\(([\d, ]+)\)\)/.exec(script)[1].split(',').map(Number);
  assert.deepEqual([...I.SIZES], sizes);
  const kept = /\$size -in ([\d, ]+)\)/.exec(script)[1].split(',').map(Number);
  assert.deepEqual([...I.PNG_SIZES], kept);
  const left = /\$size -notin ([\d, ]+)\)/.exec(script)[1].split(',').map(Number);
  assert.deepEqual([...I.ICO_SIZES], sizes.filter((s) => !left.includes(s)));
});

test('the shipped glass.ico reads back and repacks to the very same bytes', () => {
  const bytes = new Uint8Array(readFileSync(icoPath));
  const r = I.readIco(bytes);
  assert.equal(r.error, undefined);
  assert.deepEqual(r.frames.map((f) => f.size), [...I.ICO_SIZES]);
  assert.ok(r.frames.every((f) => f.png && f.w === f.h));
  const again = I.packIco(r.frames.map((f) => ({ size: f.size, bytes: f.bytes })));
  assert.deepEqual(Buffer.from(again), Buffer.from(bytes));
  assert.ok(I.gate(r.frames).every((g) => g.ok));
});

test('the fit keeps the shape and centres the picture', () => {
  assert.deepEqual(I.fit(100, 100, 32), { x: 0, y: 0, w: 32, h: 32 });
  const r = I.fit(200, 100, 16);
  assert.equal(r.w, 16); assert.equal(r.h, 8); assert.equal(r.y, 4);
  assert.throws(() => I.fit(0, 10, 16));
});

test('broken icons and wrong frames are refused with a plain reason', () => {
  assert.match(I.readIco(new Uint8Array([1, 2, 3])).error, /too short/);
  assert.match(I.readIco(new Uint8Array(6)).error, /does not start like an icon/);
  assert.throws(() => I.packIco([]), /at least one frame/);
  assert.throws(() => I.packIco([{ size: 16, bytes: new Uint8Array(40) }]), /PNG/);
  const png32 = new Uint8Array(readFileSync(join(root, 'app', 'ui', 'brand', 'glass-32.png')));
  assert.throws(() => I.packIco([{ size: 16, bytes: png32 }]), /really 32 by 32/);
  assert.throws(() => I.packIco([{ size: 32, bytes: png32 }, { size: 32, bytes: png32 }]), /twice/);
  const one = I.readIco(I.packIco([{ size: 32, bytes: png32 }]));
  const gate = Object.fromEntries(I.gate(one.frames).map((g) => [g.id, g.ok]));
  assert.equal(gate.sizes, false);
  assert.equal(gate.big, false);
  assert.equal(gate.square, true);
});

test('places names each line that uses the icon', () => {
  const p = I.places([{ path: 'a.html', text: 'x\n<link rel="icon" href="brand/glass-32.png">\n"icon": "glass.ico"' }]);
  assert.deepEqual(p.map((x) => [x.line, x.what]), [[2, '32 px PNG'], [3, 'glass.ico']]);
});

test('the tab is on the Tools page and nothing in it talks to a server', () => {
  const core = readFileSync(join(here, '..', 'src', 'icon-core.js'), 'utf8');
  const tools = readFileSync(join(here, '..', 'src', 'tools.js'), 'utf8');
  const start = tools.indexOf('function wireIcon');
  assert.ok(start > 0, 'wireIcon is in tools.js');
  const end = tools.indexOf('\n    // ====', start);
  const wire = tools.slice(start, end > 0 ? end : undefined);
  for (const text of [core, wire]) assert.doesNotMatch(text, /\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon\(|importScripts\(|\bimport\(|localStorage|sessionStorage|indexedDB/);
  if (existsSync(join(dist, 'tools.html'))) {
    const html = readFileSync(join(dist, 'tools.html'), 'utf8');
    assert.match(html, /data-tool="icon"/);
    assert.match(html, /data-value="icon"/);
    const panel = html.slice(html.indexOf('data-tool="icon"'));
    const stop = panel.search(/<\/main>|data-tool="(?!icon)/);
    const part = panel.slice(0, stop > 0 ? stop : undefined);
    for (const s of I.ICO_SIZES) assert.ok(existsSync(join(dist, 'img', 'brand', `ico-${s}.png`)), `ico-${s}.png`);
    assert.ok(part.includes('app/main.cjs'));
    const buttons = part.match(/<button\b[\s\S]*?<\/button>/g) || [];
    assert.ok(buttons.length >= 7);
    for (const b of buttons) assert.match(b, /<svg/, b.slice(0, 120));
  }
});
