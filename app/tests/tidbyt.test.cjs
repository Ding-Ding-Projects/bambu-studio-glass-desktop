// SPDX-License-Identifier: AGPL-3.0-only
// Tidbyt status frames: the page previews suspended frames, its core matches the website's, and a
// saved frame must be a GIF or WebP that the display could take.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeHub, cleanDisplays, frameKind } = require('../hub.cjs');
const D = require('../ui/lib/display-core.js');

const strip = (s) => s.split('\n').filter((l) => !l.startsWith('//')).join('\n');

test('the display core is the website\'s, apart from its header', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'ui', 'lib', 'display-core.js'), 'utf8');
  const site = fs.readFileSync(path.join(__dirname, '..', '..', 'site', 'src', 'display-core.js'), 'utf8');
  assert.strictEqual(strip(app), strip(site));
});

test('an event frame encodes to a WebP and a GIF that pass every check', () => {
  const frames = D.frames({ text: 'PUSH  main', pct: 40 });
  for (const enc of [D.encodeWebp, D.encodeGif]) {
    const bytes = enc(frames);
    assert.ok(D.gate(bytes).every((g) => g.ok), 'every check passes');
    assert.ok(frameKind(bytes));
  }
  assert.ok(D.frames({ idle: true }).length > 1, 'the idle frame is animated');
});

test('only a GIF or WebP of at most 64 KiB can be saved', () => {
  assert.strictEqual(frameKind(Buffer.from('not a picture at all')), null);
  assert.strictEqual(frameKind(Buffer.alloc(70000)), null);
});

test('the display list keeps a name and an installation ID, and every display stays paused unless the Hub says otherwise', () => {
  const list = cleanDisplays({ displays: [{ name: 'Workshop wall', installation: 'ws-01', token: 'secret' }, { name: 'Desk', installation: 'of-02', paused: false }] });
  assert.deepStrictEqual(list.map((d) => d.paused), [true, false]);
  assert.ok(!JSON.stringify(list).includes('secret'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-tb-'));
  const hub = makeHub({ folder: dir });
  assert.strictEqual(hub.displays(), null);
});

test('a send is never made and says so', () => {
  assert.match(D.trySend(true), /^Not sent/);
  assert.match(D.trySend(false), /no frame was sent/);
  const page = fs.readFileSync(path.join(__dirname, '..', 'ui', 'tidbyt.js'), 'utf8');
  assert.ok(!/fetch\(|XMLHttpRequest|WebSocket|sendBeacon/.test(page));
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'ui', 'index.html'), 'utf8'), /id="ws-tidbyt"/);
});
