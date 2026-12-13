// The Pixel display tab on the Tools page: the small font, the event and idle frames, and the
// animated GIF it writes and reads back. Display frames are suspended; nothing here sends.
// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const D = require(join(here, '..', 'src', 'display-core.js'));
const dist = join(here, '..', 'dist');
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

test('the font covers what the frames say, and anything else shows as a question mark', () => {
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 +-%.:/?') assert.equal(D.FONT[ch].length, 15, ch);
  assert.equal(D.clean('push  main\t3é'), 'PUSH MAIN 3?');
  assert.equal(D.textWidth('AB'), 7);
  for (const e of D.EVENTS) assert.equal(D.clean(e.text).includes('?'), false, e.id);
});

test('an event frame scrolls its message and shows progress; the idle frame stays animated at full', () => {
  const ev = D.frames({ text: 'PUSH', pct: 50 });
  assert.equal(ev.length, D.textWidth('PUSH') + D.W + 1);
  const bar = (px) => { let n = 0; for (let x = 2; x < 62; x++) if (px[27 * D.W + x] === D.C.ok) n++; return n; };
  assert.equal(bar(ev[0].px), 30);
  assert.equal(bar(D.frames({ text: 'X', pct: 250 })[0].px), 60);
  const idle = D.frames({ idle: true, pct: 10 });
  assert.ok(idle.length > 1);
  assert.ok(idle.every((f) => f.px[27 * D.W + 2] !== D.C.rule));
  assert.notDeepEqual(idle[0].px, idle[1].px);
});

test('the GIF reads back pixel for pixel, loops and stays inside the size limit', () => {
  for (const opts of [{ text: D.EVENTS[1].text, pct: 62 }, { text: D.EVENTS[5].text, led: D.C.bad, batch: true }, { idle: true }]) {
    const fr = D.frames(opts);
    const gif = D.encodeGif(fr);
    const back = D.readGif(gif);
    assert.equal(back.error, undefined);
    assert.equal(back.frames.length, fr.length);
    assert.ok(back.frames.every((f, i) => same(f.px, fr[i].px)));
    assert.ok(D.gate(gif, back).every((g) => g.ok), JSON.stringify(D.gate(gif, back)));
  }
});

test('the GIF writer survives noise and the dictionary reset', () => {
  let s = 11;
  const fr = [];
  for (let k = 0; k < 8; k++) { const px = new Uint8Array(D.W * D.H); for (let i = 0; i < px.length; i++) { s = (s * 1103515245 + 12345) >>> 0; px[i] = (s >>> 16) & 7; } fr.push({ px, delay: 5 }); }
  const back = D.readGif(D.encodeGif(fr));
  assert.ok(back.frames.every((f, i) => same(f.px, fr[i].px)));
  assert.match(D.readGif(new Uint8Array([1, 2, 3])).error, /GIF89a/);
  const long = D.encodeGif(D.frames({ text: 'X'.repeat(400) }));
  assert.equal(D.gate(long)[0].ok, false);
});

test('a frame from status.json names the newest release, and a send never claims a receipt', () => {
  const p = join(dist, 'status.json');
  const status = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : { release: { tag: 'v0.1.1-ci.1', checks: { result: 'passed' } } };
  const ev = D.fromStatus(status);
  assert.match(ev.text, /^RELEASE |^STATUS /);
  assert.equal(D.clean(ev.text).includes('?'), false);
  assert.match(D.trySend(true), /^Not sent/);
  assert.match(D.trySend(false), /no frame was sent/);
});

test('nothing on this tab reaches the network or keeps anything', () => {
  const core = readFileSync(join(here, '..', 'src', 'display-core.js'), 'utf8');
  const tools = readFileSync(join(here, '..', 'src', 'tools.js'), 'utf8');
  const i = tools.indexOf('function wireDisplay(');
  assert.ok(i > 0);
  const part = tools.slice(i, tools.indexOf('\n    }\n', i));
  for (const src of [core, part]) {
    for (const bad of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'sendBeacon(', 'localStorage', 'sessionStorage', 'indexedDB']) assert.equal(src.includes(bad), false, bad);
  }
});

test('the tab is on the built Tools page, every button with an icon', () => {
  const p = join(dist, 'tools.html');
  if (!existsSync(p)) return;
  const html = readFileSync(p, 'utf8');
  const i = html.indexOf('data-tool="display"');
  assert.ok(i > 0);
  const j = html.indexOf('data-tool="', i + 12);
  const buttons = html.slice(i, j > 0 ? j : undefined).match(/<button[\s\S]*?<\/button>/g) || [];
  assert.ok(buttons.length > 4);
  for (const b of buttons) assert.ok(b.includes('<svg'), b.slice(0, 80));
});
