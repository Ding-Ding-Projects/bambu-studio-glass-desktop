// The Downloads tab on the Tools page: the build's pinned downloads read from build.manifest.json,
// and checks of a file, a pasted SHA-256 or a tool folder's receipt against them. No network.
// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const D = require(join(here, '..', 'src', 'deps-core.js'));
const root = join(here, '..', '..');
const dist = join(here, '..', 'dist');
const manifest = JSON.parse(readFileSync(join(root, 'build.manifest.json'), 'utf8'));
const { root: folder, list } = D.fromManifest(manifest);

test('every pinned download in the manifest is listed with its file, hash and folder', () => {
  const ids = [...Object.keys(manifest.tools), 'slicer'];
  assert.deepEqual(list.map((t) => t.id), ids);
  for (const t of list) {
    const src = t.id === 'slicer' ? manifest.slicer : manifest.tools[t.id];
    assert.equal(t.sha256, src.sha256.toLowerCase());
    assert.equal(t.url, src.url);
    assert.ok(src.url.endsWith('/' + t.file), t.file);
    assert.equal(t.folder, `${folder}\\${t.id}-${src.version}`);
    assert.ok(t.label && t.why, t.id);
  }
  assert.deepEqual(D.fromManifest(null).list, []);
  assert.deepEqual(D.fromManifest({ tools: { x: { url: 'http://plain', sha256: 'a'.repeat(64) } } }).list, [], 'only https downloads');
});

test('a file is told apart by its SHA-256, not its name', () => {
  const bytes = Buffer.from('the pinned archive');
  const hex = createHash('sha256').update(bytes).digest('hex');
  const pins = [{ id: 'cmake', label: 'CMake', file: 'cmake.zip', sha256: hex, version: '1' }];
  assert.equal(D.matchFile(pins, { name: 'cmake.zip', hex }).kind, 'match');
  const renamed = D.matchFile(pins, { name: 'copy.zip', hex });
  assert.equal(renamed.kind, 'match');
  assert.equal(renamed.nameOk, false);
  assert.equal(D.matchFile(pins, { name: 'cmake.zip', hex: 'b'.repeat(64) }).kind, 'mismatch');
  assert.equal(D.matchFile(pins, { name: 'other.zip', hex: 'b'.repeat(64) }).kind, 'unknown');
});

test('a pasted SHA-256 is tidied and checked', () => {
  const t = list[0];
  assert.equal(D.matchHex(list, `  SHA256: ${t.sha256.toUpperCase()} `).kind, 'match');
  assert.equal(D.matchHex(list, t.sha256.slice(0, 32) + ' ' + t.sha256.slice(32)).kind, 'match');
  assert.equal(D.matchHex(list, '').kind, 'empty');
  assert.equal(D.matchHex(list, 'xyz').kind, 'bad');
  assert.equal(D.matchHex(list, 'c'.repeat(64)).kind, 'unknown');
  assert.equal(D.matchHex(list, list[1].sha256, t.id).kind, 'mismatch');
});

test('a receipt from download-dependencies.ps1 says whether the folder is current', () => {
  const t = list.find((x) => x.id === 'node');
  const receipt = (over) => '﻿' + JSON.stringify({ name: 'node', version: t.version, url: t.url, archiveSha256: t.sha256, checkSha256: 'd'.repeat(64), at: '2026-12-13T10:00:00Z', ...over });
  assert.equal(D.readReceipt(list, receipt()).kind, 'current');
  assert.equal(D.readReceipt(list, receipt({ version: '0.1' })).kind, 'stale');
  assert.equal(D.readReceipt(list, receipt({ archiveSha256: 'e'.repeat(64) })).kind, 'stale');
  assert.equal(D.readReceipt(list, receipt({ name: 'python' })).kind, 'unknown');
  assert.equal(D.readReceipt(list, 'not json').kind, 'bad');
  assert.equal(D.readReceipt(list, '{"name":"node"}').kind, 'bad');
  const script = readFileSync(join(root, 'scripts', 'download-dependencies.ps1'), 'utf8');
  for (const key of ['name', 'version', 'archiveSha256', 'checkSha256', '.receipt.json']) assert.ok(script.includes(key), key);
});

test('the tab is on the Tools page and nothing in it talks to a server', () => {
  const core = readFileSync(join(here, '..', 'src', 'deps-core.js'), 'utf8');
  const tools = readFileSync(join(here, '..', 'src', 'tools.js'), 'utf8');
  const start = tools.indexOf('function wireDeps');
  assert.ok(start > 0, 'wireDeps is in tools.js');
  const end = tools.indexOf('\n    // ====', start);
  const wire = tools.slice(start, end > 0 ? end : undefined);
  for (const text of [core, wire]) assert.doesNotMatch(text, /\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon\(|importScripts\(|\bimport\(|localStorage|sessionStorage|indexedDB/);
  if (existsSync(join(dist, 'tools.html'))) {
    const html = readFileSync(join(dist, 'tools.html'), 'utf8');
    assert.match(html, /data-tool="deps"/);
    assert.match(html, /data-value="deps"/);
    const panel = html.slice(html.indexOf('data-tool="deps"'));
    const stop = panel.search(/<\/main>|data-tool="(?!deps)/);
    const part = panel.slice(0, stop > 0 ? stop : undefined);
    for (const t of list) {
      assert.ok(part.includes(t.sha256), t.id);
      assert.ok(part.includes(`href="${t.url}"`), t.id);
    }
    const buttons = part.match(/<button\b[\s\S]*?<\/button>/g) || [];
    assert.ok(buttons.length >= list.length + 3);
    for (const b of buttons) assert.match(b, /<svg/, b.slice(0, 120));
  }
});
