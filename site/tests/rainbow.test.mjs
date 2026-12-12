// Tests for the rainbow accent: its settings, the hue it shows at a moment, its colours and its Settings panel.
// Run with: node --test site/tests/
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { after, before, test } from 'node:test';
import { build } from '../build.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const src = (f) => readFile(join(here, '..', 'src', f), 'utf8');
let out;
const page = (f) => readFile(join(out, f), 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));

before(async () => {
  out = await mkdtemp(join(tmpdir(), 'bsg-rainbow-'));
  await build({ repo, out, release: { state: 'none', reason: 'No release has been published yet.' }, commit: '0123456789abcdef0123456789abcdef01234567', builtAt: '2026-12-12T08:00:00Z' });
});
after(async () => { await rm(out, { recursive: true, force: true }); });

async function core() {
  const box = { crypto: webcrypto, TextEncoder, TextDecoder, Uint8Array, btoa, atob, Date, Math };
  runInNewContext(await src('controls-core.js'), box);
  return box.BSG_CTRL_CORE;
}
const near = (a, b, d = 0.5) => assert.ok(Math.abs(a - b) <= d, `${a} is not near ${b}`);

test('rainbow settings are cleaned: unknown or out-of-range values fall back, and nothing else is kept', async () => {
  const C = await core();
  assert.deepEqual(plain(C.cleanRainbow(null)), plain(C.RB_DEFAULT));
  assert.deepEqual(plain(C.cleanRainbow('rainbow')), plain(C.RB_DEFAULT));
  const r = plain(C.cleanRainbow({ level: 99, dir: 'sideways', colours: 'neon', from: -30, to: 999, sat: 5, bright: 400, stepped: 'yes', extra: '<script>' }));
  assert.equal(r.level, 13);
  assert.equal(r.dir, 'forward');
  assert.equal(r.colours, 'full');
  assert.equal(r.from, 330);
  assert.equal(r.to, 279);
  assert.equal(r.sat, 40);
  assert.equal(r.bright, 120);
  assert.equal(r.stepped, false);
  assert.equal('extra' in r, false);
  assert.equal(C.cleanRainbow({ level: 0 }).level, 1);
  assert.equal(C.cleanRainbow({ level: 4.6 }).level, 5);
  assert.equal(C.cleanRainbow({ dir: 'bounce', colours: 'cool', stepped: true }).dir, 'bounce');
  assert.equal(C.cleanRainbow({ stepped: true }).stepped, true);
  assert.deepEqual(plain(C.RB_LAPS), [60, 45, 34, 26, 20, 15, 11, 8, 6, 5, 4, 3, 2]);
});

test('the full rainbow goes once round the wheel per lap, either way, and bounce comes back', async () => {
  const C = await core();
  const rb = C.cleanRainbow({ level: 5 }); // a 20-second lap
  near(C.rainbowHue(0, rb), 0);
  near(C.rainbowHue(5000, rb), 90);
  near(C.rainbowHue(10000, rb), 180);
  near(C.rainbowHue(20000, rb), 0);
  near(C.rainbowHue(25000, rb), 90);
  const back = C.cleanRainbow({ level: 5, dir: 'backward' });
  near(C.rainbowHue(5000, back), 270);
  const bounce = C.cleanRainbow({ level: 5, dir: 'bounce' });
  near(C.rainbowHue(5000, bounce), 180);
  const h10 = C.rainbowHue(10000, bounce); assert.ok(h10 < 1 || h10 > 359, `bounce turns at the far end, ${h10}`);
  near(C.rainbowHue(15000, bounce), 180);
  near(C.rainbowHue(20000, bounce), 0);
  for (let t = 0; t < 40000; t += 777) { const h = C.rainbowHue(t, rb); assert.ok(h >= 0 && h < 360, `${h} is a hue`); }
});

test('a part of the wheel is walked there and back so the colour never jumps', async () => {
  const C = await core();
  const warm = C.cleanRainbow({ level: 5, colours: 'warm' });
  const [a, b] = C.rainbowSpan(warm);
  assert.ok(b > a, 'the warm span has width');
  const lap = 20000;
  near(C.rainbowHue(0, warm), a % 360);
  near(C.rainbowHue(lap / 2, warm), b % 360);
  near(C.rainbowHue(lap, warm), a % 360);
  let prev = C.rainbowHue(0, warm);
  for (let t = 50; t <= lap * 2; t += 50) {
    const h = C.rainbowHue(t, warm);
    const step = Math.min(Math.abs(h - prev), 360 - Math.abs(h - prev));
    assert.ok(step < 5, `no jump at ${t} ms: ${prev} to ${h}`);
    prev = h;
  }
  const range = C.cleanRainbow({ colours: 'range', from: 200, to: 260 });
  assert.deepEqual(plain(C.rainbowSpan(range)), [200, 260]);
  const wrap = C.cleanRainbow({ colours: 'range', from: 300, to: 40 });
  assert.deepEqual(plain(C.rainbowSpan(wrap)), [300, 400]);
});

test('stepped mode holds each of eight colours, and still motion keeps the first colour', async () => {
  const C = await core();
  const rb = C.cleanRainbow({ level: 5, stepped: true });
  const seen = new Set();
  for (let t = 0; t < 20000; t += 100) seen.add(Math.round(C.rainbowHue(t, rb)));
  assert.equal(seen.size, 8, `eight held colours, saw ${[...seen].join(', ')}`);
  assert.equal(C.rainbowRest(C.cleanRainbow({ colours: 'cool' })), C.rainbowSpan(C.cleanRainbow({ colours: 'cool' }))[0] % 360);
});

test('rainbow colours are readable accent variables for both themes and follow saturation and brightness', async () => {
  const C = await core();
  const rb = C.cleanRainbow({});
  const v = C.rainbowVars(120, rb);
  const V = /^(--[a-z0-9-]+:(#[0-9a-f]{6}|[0-9]{1,3},[0-9]{1,3},[0-9]{1,3});?){4,12}$/;
  assert.match(v.dark, V, 'the dark variables pass the same check as an own colour');
  assert.match(v.light, V);
  const own = C.accentVars('#e91e63');
  assert.match(own.dark, V, 'an own colour passes the check the page makes before it draws');
  const head = (await page('index.html')).match(/var V=(\/.*?\/);/);
  assert.ok(head, 'the page head checks saved colours');
  assert.ok(head[1].includes('[a-z0-9-]+'), 'the head check lets --acc-rgb through, so a saved colour shows from the first frame');
  const acc = (s) => C.parse(s.match(/--acc:(#\w+)/)[1]);
  assert.ok(C.contrast(acc(v.light), C.parse('#ffffff')) >= 4.5, 'light-theme accent is readable on white');
  assert.ok(C.contrast(acc(v.dark), C.parse('#0b0d12')) >= 4.5, 'dark-theme accent is readable on the dark ground');
  const grey = C.rainbowVars(120, C.cleanRainbow({ sat: 40 }));
  assert.ok(C.toOklch(acc(grey.dark)).C < C.toOklch(acc(v.dark)).C, 'lower saturation makes a calmer colour');
  const bright = C.rainbowVars(120, C.cleanRainbow({ bright: 120 }));
  assert.ok(C.toOklch(acc(bright.dark)).L > C.toOklch(acc(v.dark)).L, 'brighter makes a lighter colour');
  const stops = C.rainbowStops(C.cleanRainbow({ colours: 'warm' }), 6);
  assert.equal(stops.length, 6);
  for (const s of stops) assert.match(s, /^#[0-9a-f]{6}$/);
});

test('Settings offers Rainbow beside the four colours, with its own panel', async () => {
  const html = await page('settings.html');
  assert.match(html, /data-set="accent"[^]*?data-value="rainbow"[^]*?aria-label="Rainbow"/);
  const at = html.indexOf('<div class="rbbox"');
  assert.ok(at > 0, 'the rainbow panel is on the page');
  const box = html.slice(at, html.indexOf('data-own-box', at));
  for (const k of ['data-rb-level', 'data-rb-dir', 'data-rb-col', 'data-rb-from', 'data-rb-to', 'data-rb-sat', 'data-rb-bright', 'data-rb-step', 'data-rb-reset', 'data-rb-strip']) {
    assert.ok(box.includes(k), `the panel has ${k}`);
  }
  const buttons = box.match(/<button\b[^>]*>[^]*?<\/button>/g);
  assert.ok(buttons.length >= 10, 'the panel has its buttons');
  for (const b of buttons) assert.ok(b.includes('<svg'), 'every rainbow button carries an icon');
  const css = await src('site.css');
  assert.match(css, /\.sw-rainbow\{/);
  assert.match(css, /html\[data-accent=rainbow\]\{/, 'a still rainbow colour shows before the script runs');
  assert.match(css, /html\[data-theme=light\]\[data-accent=rainbow\]\{/);
  const prefs = await src('prefs.js');
  assert.match(prefs, /\['rainbow', 'Rainbow'\]/, 'the setup guide offers Rainbow too');
  const rec = await src('record.js');
  assert.match(rec, /rainbow: 'Rainbow'/, 'history names the rainbow settings');
});
