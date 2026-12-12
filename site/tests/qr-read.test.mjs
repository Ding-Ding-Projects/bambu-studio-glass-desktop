// The QR reader reads codes the website's own QR maker drew: straight, turned, tilted in
// perspective, spotted with noise, light on dark, and with modules flipped on purpose so the
// error correction has work to do.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
require('../src/qr-core.js');
require('../src/qr-read.js');
const Q = globalThis.BSG_QR;
const R = globalThis.BSG_QR_READ;

// A seeded random number source, so a failure can be run again exactly.
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

/**
 * Draws a code into RGBA pixels. map(u, v) gives, for a pixel, the place in the code in modules
 * (the quiet zone included), or null for outside the paper.
 */
function render(qr, { w = 400, h = 400, map, noise = 0, seed = 1, invert = false, blur = false }) {
  const n = qr.size, border = 4, rand = rng(seed);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const m = map(x + 0.5, y + 0.5);
    let g = 200;
    if (m) {
      const mx = Math.floor(m[0]) - border, my = Math.floor(m[1]) - border;
      const dark = mx >= 0 && my >= 0 && mx < n && my < n && qr.modules[my][mx];
      g = dark ? 25 : 235;
      if (invert) g = 260 - g;
    }
    if (noise) g += (rand() - 0.5) * 2 * noise;
    const i = (y * w + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = g; data[i + 3] = 255;
  }
  if (blur) {
    const copy = data.slice();
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      let s = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += copy[((y + dy) * w + x + dx) * 4];
      const i = (y * w + x) * 4; data[i] = data[i + 1] = data[i + 2] = s / 9;
    }
  }
  return { data, width: w, height: h };
}
const straight = (qr, px, off = 20) => (x, y) => [(x - off) / px, (y - off) / px];
function turned(qr, px, deg, cx, cy) {
  const t = (deg * Math.PI) / 180, total = (qr.size + 8) * px;
  return (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = Math.cos(t) * dx + Math.sin(t) * dy + total / 2, v = -Math.sin(t) * dx + Math.cos(t) * dy + total / 2;
    return [u / px, v / px];
  };
}
// The four corners of the paper (in modules) go to four points in the picture.
function tilted(qr, corners) {
  const s = qr.size + 8;
  const inv = R.homography(corners, [[0, 0], [s, 0], [s, s], [0, s]]);
  return (x, y) => { const [u, v] = inv(x, y); return u < 0 || v < 0 || u > s || v > s ? null : [u, v]; };
}

test('reads a straight code and gives back the exact text', () => {
  const text = 'otpauth://totp/Workshop:printer-room?secret=JBSWY3DPEHPK3PXP&issuer=Workshop';
  const qr = Q.make(text);
  const out = R.read(render(qr, { w: (qr.size + 8) * 5 + 40, h: (qr.size + 8) * 5 + 40, map: straight(qr, 5) }));
  assert.equal(out.text, text);
  assert.equal(out.version, qr.version);
  assert.equal(out.level, qr.level);
  assert.equal(out.fixed, 0);
});

test('reads every level and a spread of versions, with any mask', () => {
  for (const [level, len, mask] of [['L', 10, 0], ['M', 60, 3], ['Q', 120, 5], ['H', 200, 7], ['L', 600, 2], ['M', 900, 6]]) {
    let text = ''; for (let i = 0; text.length < len; i++) text += String.fromCharCode(33 + ((i * 7) % 90));
    const qr = Q.make(text, { level, boost: false, mask });
    const px = qr.size > 80 ? 3 : 4;
    const side = (qr.size + 8) * px + 40;
    const out = R.read(render(qr, { w: side, h: side, map: straight(qr, px) }));
    assert.equal(out.text, text, `level ${level}, version ${qr.version}`);
    assert.equal(out.mask, mask);
  }
});

test('reads text in other scripts as UTF-8', () => {
  const text = 'Ink Dispenser 墨水 ✓ café';
  const qr = Q.make(text);
  const side = (qr.size + 8) * 6 + 40;
  assert.equal(R.read(render(qr, { w: side, h: side, map: straight(qr, 6) })).text, text);
});

test('reads a code turned at many angles', () => {
  const text = 'otpauth://totp/Lab:me?secret=GEZDGNBVGY3TQOJQ';
  const qr = Q.make(text);
  for (const deg of [0, 17, 45, 90, 133, 180, 250, 315]) {
    const out = R.read(render(qr, { w: 420, h: 420, map: turned(qr, 6, deg, 210, 210) }));
    assert.equal(out.text, text, `turned ${deg} degrees`);
  }
});

test('reads a code tilted in perspective, as a phone camera sees a screen', () => {
  const text = 'https://example.org/a-longer-address/that/needs/version-four-or-more?x=1';
  const qr = Q.make(text);
  const out = R.read(render(qr, { w: 480, h: 440, map: tilted(qr, [[70, 50], [420, 90], [400, 400], [40, 370]]) }));
  assert.equal(out.text, text);
  const big = Q.make('x'.repeat(300), { level: 'M' });
  assert.ok(big.version >= 7, 'a code that carries version information');
  const out2 = R.read(render(big, { w: 640, h: 640, map: tilted(big, [[40, 30], [600, 60], [610, 600], [30, 590]]) }));
  assert.equal(out2.text, 'x'.repeat(300));
});

test('reads through noise, a soft blur and a light code on a dark ground', () => {
  const text = 'secret=JBSWY3DPEHPK3PXP';
  const qr = Q.make(text);
  const side = (qr.size + 8) * 7 + 40;
  assert.equal(R.read(render(qr, { w: side, h: side, map: straight(qr, 7), noise: 60, seed: 9 })).text, text);
  assert.equal(R.read(render(qr, { w: side, h: side, map: straight(qr, 7), blur: true })).text, text);
  const dark = R.read(render(qr, { w: side, h: side, map: straight(qr, 7), invert: true }));
  assert.equal(dark.text, text);
  assert.equal(dark.inverted, true);
});

test('corrects modules flipped on purpose, and says so', () => {
  const text = 'Kept safe by Reed-Solomon';
  const qr = Q.make(text, { level: 'H', boost: false });
  const rand = rng(4);
  const mod = qr.modules.map((r) => r.slice());
  // flip modules away from the finder squares and the format strips
  let flips = 0;
  while (flips < 12) {
    const x = 10 + Math.floor(rand() * (qr.size - 18)), y = 10 + Math.floor(rand() * (qr.size - 18));
    mod[y][x] = !mod[y][x]; flips++;
  }
  const out = R.decodeModules(mod);
  assert.equal(out.text, text);
  assert.ok(out.fixed > 0);
});

test('the Reed-Solomon corrector fixes up to half the check words and refuses more', () => {
  const data = Array.from({ length: 20 }, (_, i) => (i * 37 + 11) & 255);
  const check = Q.ecc(Uint8Array.from(data), 10);
  const word = data.concat(Array.from(check));
  for (let errs = 1; errs <= 5; errs++) {
    const bad = word.slice(); for (let k = 0; k < errs; k++) bad[k * 5 + 2] ^= 0x5a + k;
    assert.equal(R.correct(bad, 10), errs); assert.deepEqual(bad, word);
  }
  const worse = word.slice(); for (let k = 0; k < 7; k++) worse[k * 4] ^= 0x33;
  assert.throws(() => { R.correct(worse, 10); if (worse.join() !== word.join()) throw new R.ReadError('miscorrected'); }, R.ReadError);
});

test('says plainly when a picture holds no code', () => {
  const blank = { data: new Uint8ClampedArray(200 * 200 * 4).fill(240), width: 200, height: 200 };
  assert.throws(() => R.read(blank), /No QR code was found in the picture/);
  assert.throws(() => R.read({ data: new Uint8ClampedArray(0), width: 0, height: 0 }), /empty/);
});
