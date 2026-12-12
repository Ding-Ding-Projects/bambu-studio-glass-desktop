// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const ui = path.join(root, 'ui');
const { build } = require('../package.json');

function checkPng(bytes, size) {
  assert.equal(bytes.toString('hex', 0, 8), '89504e470d0a1a0a');
  assert.equal(bytes.readUInt32BE(16), size);
  assert.equal(bytes.readUInt32BE(20), size);
  assert.equal(bytes[25], 6, 'RGBA artwork preserves the transparent background');
}

test('the executable and installer use the same multiresolution icon', () => {
  const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];
  assert.notEqual(build.win.signAndEditExecutable, false);
  assert.equal(build.win.signExecutable, false);
  assert.ok(build.squirrelWindows.iconUrl.endsWith('/app/' + build.win.icon));
  const ico = fs.readFileSync(path.join(root, build.win.icon));
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), sizes.length);
  sizes.forEach((size, i) => {
    const entry = 6 + i * 16;
    assert.equal(ico[entry] || 256, size);
    assert.equal(ico[entry + 1] || 256, size);
    const length = ico.readUInt32LE(entry + 8), offset = ico.readUInt32LE(entry + 12);
    const bytes = ico.subarray(offset, offset + length);
    assert.equal(bytes.length, length);
    checkPng(bytes, size);
    if ([32, 64, 256].includes(size)) assert.deepEqual(bytes, fs.readFileSync(path.join(ui, 'brand', 'glass-' + size + '.png')));
  });
});

test('the hosted workspace has local, installable browser icons', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ui, 'glass.webmanifest'), 'utf8'));
  assert.deepEqual(manifest.icons.map((entry) => entry.sizes), ['192x192', '512x512']);
  for (const entry of manifest.icons) checkPng(fs.readFileSync(path.join(ui, entry.src)), parseInt(entry.sizes, 10));
  checkPng(fs.readFileSync(path.join(ui, 'brand/glass-180.png')), 180);
});
