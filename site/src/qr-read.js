// A QR code reader that runs in the visitor's browser, with no online service and no library. It
// finds the three finder squares in a picture, follows the perspective with the alignment square,
// samples the grid, reads the format and version, removes the mask, corrects errors with
// Reed-Solomon over GF(256), and reads numeric, alphanumeric and byte segments. It uses the tables
// of qr-core.js, the website's own QR maker, and the tests read codes that maker drew, turned,
// tilted and spotted, so what is tested is what visitors run.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = typeof window !== 'undefined' ? window : globalThis;
  const Q = () => {
    const q = root.BSG_QR;
    if (!q || !q.ECC) throw new Error('The QR maker of this website did not load, so codes cannot be read.');
    return q;
  };
  class ReadError extends Error {}

  // ---------------------------------------------------------------- GF(256) and Reed-Solomon decoding
  const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  const gmul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
  const gdiv = (a, b) => { if (!b) throw new ReadError('division by zero'); return a ? EXP[(LOG[a] + 255 - LOG[b]) % 255] : 0; };
  const gpow = (e) => EXP[((e % 255) + 255) % 255];
  // polynomials as arrays, lowest power first
  const peval = (p, x) => { let y = 0; for (let i = p.length - 1; i >= 0; i--) y = gmul(y, x) ^ p[i]; return y; };

  /** Corrects a block in place. words[0] is the highest power; nsym check words at the end. Returns how many were fixed. */
  function correct(words, nsym) {
    const n = words.length;
    const synd = [];
    let bad = false;
    for (let i = 0; i < nsym; i++) {
      let s = 0; const a = gpow(i);
      for (let j = 0; j < n; j++) s = gmul(s, a) ^ words[j];
      synd.push(s); if (s) bad = true;
    }
    if (!bad) return 0;
    // Berlekamp-Massey: the error locator, lowest power first
    let C = [1], B = [1], L = 0, m = 1, b = 1;
    for (let k = 0; k < nsym; k++) {
      let d = synd[k];
      for (let i = 1; i <= L; i++) d ^= gmul(C[i] || 0, synd[k - i]);
      if (!d) { m++; continue; }
      const T = C.slice();
      const coef = gdiv(d, b);
      for (let i = 0; i < B.length; i++) { while (C.length <= i + m) C.push(0); C[i + m] ^= gmul(coef, B[i]); }
      if (2 * L <= k) { L = k + 1 - L; B = T; b = d; m = 1; } else m++;
    }
    while (C.length > 1 && !C[C.length - 1]) C.pop();
    const errs = C.length - 1;
    if (errs * 2 > nsym) throw new ReadError('Too many errors to correct.');
    // Chien search: position p (power) is an error where C(a^-p) = 0
    const pos = [];
    for (let p = 0; p < n; p++) if (!peval(C, gpow(-p))) pos.push(p);
    if (pos.length !== errs) throw new ReadError('The errors could not be located.');
    // Forney: Omega = S(x) C(x) mod x^nsym; e = X * Omega(X^-1) / C'(X^-1) with the first root a^0
    const om = new Array(nsym).fill(0);
    for (let i = 0; i < nsym; i++) for (let j = 0; j < C.length && i + j < nsym; j++) om[i + j] ^= gmul(synd[i], C[j]);
    const dC = C.map((c, i) => (i % 2 ? c : 0)).slice(1); // the formal derivative
    for (const p of pos) {
      const X = gpow(p), Xi = gpow(-p);
      const den = peval(dC, Xi);
      if (!den) throw new ReadError('The errors could not be corrected.');
      const e = gmul(X, gdiv(peval(om, Xi), den));
      words[n - 1 - p] ^= e;
    }
    for (let i = 0; i < nsym; i++) { let s = 0; const a = gpow(i); for (let j = 0; j < n; j++) s = gmul(s, a) ^ words[j]; if (s) throw new ReadError('The correction did not check out.'); }
    return pos.length;
  }

  // ---------------------------------------------------------------- format and version
  const LEVEL_OF = { 1: 'L', 0: 'M', 3: 'Q', 2: 'H' };
  const FORMATS = [];
  for (let d = 0; d < 32; d++) { let r = d; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537); FORMATS.push({ d, code: ((d << 10) | r) ^ 0x5412 }); }
  const VERSIONS = [];
  for (let v = 7; v <= 40; v++) { let r = v; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25); VERSIONS.push({ v, code: (v << 12) | r }); }
  const popcount = (x) => { let c = 0; while (x) { c += x & 1; x >>>= 1; } return c; };
  const nearest = (list, value) => { let best = null, dist = 99; for (const f of list) { const h = popcount(f.code ^ value); if (h < dist) { dist = h; best = f; } } return dist <= 3 ? best : null; };

  function readFormat(get, n) {
    let a = 0, b = 0;
    for (let i = 0; i <= 5; i++) a |= get(8, i) << i;
    a |= get(8, 7) << 6; a |= get(8, 8) << 7; a |= get(7, 8) << 8;
    for (let i = 9; i < 15; i++) a |= get(14 - i, 8) << i;
    for (let i = 0; i < 8; i++) b |= get(n - 1 - i, 8) << i;
    for (let i = 8; i < 15; i++) b |= get(8, n - 15 + i) << i;
    const f = nearest(FORMATS, a) || nearest(FORMATS, b);
    if (!f) throw new ReadError('The format of the code could not be read.');
    return { level: LEVEL_OF[f.d >> 3], mask: f.d & 7 };
  }
  function readVersion(get, n) {
    let a = 0, b = 0;
    for (let i = 0; i < 18; i++) { const x = n - 11 + (i % 3), y = Math.floor(i / 3); a |= get(x, y) << i; b |= get(y, x) << i; }
    const v = nearest(VERSIONS, a) || nearest(VERSIONS, b);
    return v ? v.v : 0;
  }

  // ---------------------------------------------------------------- the grid to bytes
  const ALNUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
  /** Reads a grid of modules (true is dark). Returns { bytes, text, version, level, mask, fixed }. */
  function decodeModules(mod) {
    const q = Q();
    const n = mod.length;
    const ver = (n - 17) / 4;
    if (!Number.isInteger(ver) || ver < 1 || ver > 40) throw new ReadError('The grid is not the size of a QR code.');
    const get = (x, y) => (mod[y][x] ? 1 : 0);
    const { level, mask } = readFormat(get, n);
    if (ver >= 7) { const v = readVersion(get, n); if (v && v !== ver) { const e = new ReadError('The version does not fit the size.'); e.version = v; throw e; } }
    // which modules carry data
    const fn = Array.from({ length: n }, () => new Uint8Array(n));
    const mark = (x, y) => { if (x >= 0 && y >= 0 && x < n && y < n) fn[y][x] = 1; };
    for (let i = 0; i < n; i++) { mark(6, i); mark(i, 6); }
    for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) mark(cx + dx, cy + dy);
    const al = q.alignPositions(ver), last = al.length - 1;
    al.forEach((ax, i) => al.forEach((ay, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) mark(ax + dx, ay + dy);
    }));
    for (let i = 0; i < 9; i++) { mark(8, i); mark(i, 8); }
    for (let i = 0; i < 8; i++) { mark(n - 1 - i, 8); mark(8, n - 1 - i); }
    if (ver >= 7) for (let i = 0; i < 18; i++) { const a = n - 11 + (i % 3), c = Math.floor(i / 3); mark(a, c); mark(c, a); }
    const masked = q.MASKS[mask];
    const bits = [];
    for (let right = n - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let v = 0; v < n; v++) for (let j = 0; j < 2; j++) {
        const x = right - j; const up = ((right + 1) & 2) === 0; const y = up ? n - 1 - v : v;
        if (!fn[y][x]) bits.push(get(x, y) ^ (masked(x, y) ? 1 : 0));
      }
    }
    const raw = Math.floor(q.rawModules(ver) / 8);
    const words = [];
    for (let i = 0; i < raw; i++) { let w = 0; for (let k = 0; k < 8; k++) w = (w << 1) | (bits[i * 8 + k] || 0); words.push(w); }
    // de-interleave the blocks and correct each one
    const nb = q.BLOCKS[level][ver], el = q.ECC[level][ver];
    const shortN = nb - (raw % nb), shortLen = Math.floor(raw / nb);
    const blocks = Array.from({ length: nb }, (_, i) => new Array(shortLen + (i < shortN ? 0 : 1)));
    let k = 0;
    for (let i = 0; i < shortLen - el; i++) for (let j = 0; j < nb; j++) blocks[j][i] = words[k++];
    for (let j = shortN; j < nb; j++) blocks[j][shortLen - el] = words[k++];
    for (let i = shortLen - el; i < shortLen; i++) for (let j = 0; j < nb; j++) blocks[j][i + (j < shortN ? 0 : 1)] = words[k++];
    let fixed = 0;
    const data = [];
    for (const blk of blocks) { fixed += correct(blk, el); for (let i = 0; i < blk.length - el; i++) data.push(blk[i]); }
    // the segments
    let at = 0;
    const take = (len) => { let v = 0; for (let i = 0; i < len; i++) { const byte = data[(at + i) >> 3]; v = (v << 1) | (byte === undefined ? 0 : (byte >> (7 - ((at + i) & 7))) & 1); } at += len; return v; };
    const left = () => data.length * 8 - at;
    const size = (small, mid, big) => (ver < 10 ? small : ver < 27 ? mid : big);
    const out = [];
    let eci = 0;
    while (left() >= 4) {
      const m = take(4);
      if (m === 0) break;
      if (m === 1) {
        let c = take(size(10, 12, 14));
        for (; c >= 3; c -= 3) { const v = take(10); if (v > 999) throw new ReadError('A number in the code is broken.'); for (const ch of String(v).padStart(3, '0')) out.push(ch.charCodeAt(0)); }
        if (c === 2) { const v = take(7); for (const ch of String(v).padStart(2, '0')) out.push(ch.charCodeAt(0)); } else if (c === 1) out.push(48 + take(4));
      } else if (m === 2) {
        let c = take(size(9, 11, 13));
        for (; c >= 2; c -= 2) { const v = take(11); out.push(ALNUM.charCodeAt(Math.floor(v / 45)), ALNUM.charCodeAt(v % 45)); }
        if (c === 1) out.push(ALNUM.charCodeAt(take(6)));
      } else if (m === 4) {
        const c = take(size(8, 16, 16));
        if (c * 8 > left()) throw new ReadError('The code says it holds more than it does.');
        for (let i = 0; i < c; i++) out.push(take(8));
      } else if (m === 7) {
        const f = take(8);
        eci = f < 128 ? f : f < 192 ? ((f & 63) << 8) | take(8) : ((f & 31) << 16) | take(16);
      } else if (m === 8) throw new ReadError('The code holds kanji, which this reader does not read.');
      else throw new ReadError('The code uses a kind of segment this reader does not know.');
    }
    const bytes = Uint8Array.from(out);
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = eci === 26 ? new TextDecoder('utf-8').decode(bytes) : Array.from(bytes, (b) => String.fromCharCode(b)).join(''); }
    return { bytes, text, version: ver, level, mask, fixed };
  }

  // ---------------------------------------------------------------- the picture to a grid
  /** Light or dark for each pixel, from the brightness around it. Returns Uint8Array (1 is dark). */
  function binarize(gray, w, h, invert = false) {
    const I = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += gray[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; } }
    const r = Math.max(6, Math.floor(Math.min(w, h) / 12));
    const out = new Uint8Array(w * h);
    let lo = 255, hi = 0;
    for (let i = 0; i < gray.length; i++) { if (gray[i] < lo) lo = gray[i]; if (gray[i] > hi) hi = gray[i]; }
    const flat = Math.max(8, (hi - lo) * 0.12);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
        const sum = I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0];
        const mean = sum / ((x1 - x0) * (y1 - y0));
        const g = gray[y * w + x];
        let dark = g < mean - 2 || (Math.abs(g - mean) <= 2 && g < (lo + hi) / 2);
        if (Math.abs(g - mean) < flat / 4) dark = g < (lo + hi) / 2;
        out[y * w + x] = (dark ? 1 : 0) ^ (invert ? 1 : 0);
      }
    }
    return out;
  }

  // Finder squares: a run of dark, light, dark three times as wide, light, dark: 1:1:3:1:1.
  const ratioOk = (r) => {
    const total = r[0] + r[1] + r[2] + r[3] + r[4];
    if (total < 7) return false;
    const m = total / 7, v = m / 1.6;
    return Math.abs(r[0] - m) < v && Math.abs(r[1] - m) < v && Math.abs(r[2] - 3 * m) < 3 * v && Math.abs(r[3] - m) < v && Math.abs(r[4] - m) < v;
  };
  function crossCheck(bin, w, h, cx, cy, dx, dy, maxCount) {
    const at = (k) => { const x = Math.round(cx + dx * k), y = Math.round(cy + dy * k); return x >= 0 && y >= 0 && x < w && y < h ? bin[y * w + x] : -1; };
    const r = [0, 0, 0, 0, 0];
    let k = 0;
    while (at(k) === 1) { r[2]++; k--; }
    if (at(k) === -1) return null;
    while (at(k) === 0 && r[1] <= maxCount) { r[1]++; k--; }
    if (at(k) === -1 || r[1] > maxCount) return null;
    while (at(k) === 1 && r[0] <= maxCount) { r[0]++; k--; }
    if (r[0] > maxCount) return null;
    k = 1;
    while (at(k) === 1) { r[2]++; k++; }
    if (at(k) === -1) return null;
    while (at(k) === 0 && r[3] <= maxCount) { r[3]++; k++; }
    if (at(k) === -1 || r[3] > maxCount) return null;
    while (at(k) === 1 && r[4] <= maxCount) { r[4]++; k++; }
    if (r[4] > maxCount) return null;
    if (!ratioOk(r)) return null;
    const end = k - r[4] - r[3];
    const centre = end - r[2] / 2;
    return { shift: centre, total: r.reduce((a, b) => a + b, 0) };
  }
  function findFinders(bin, w, h) {
    const found = [];
    const add = (x, y, size) => {
      for (const f of found) if (Math.hypot(f.x - x, f.y - y) < Math.max(f.size, size) * 0.6 && Math.abs(f.size - size) < Math.max(f.size, size) * 0.5) {
        f.x = (f.x * f.count + x) / (f.count + 1); f.y = (f.y * f.count + y) / (f.count + 1); f.size = (f.size * f.count + size) / (f.count + 1); f.count++; return;
      }
      found.push({ x, y, size, count: 1 });
    };
    const step = Math.max(1, Math.floor(h / 400));
    for (let y = 0; y < h; y += step) {
      const r = [0, 0, 0, 0, 0];
      let state = 0;
      const flush = (x) => {
        if (state === 4 && ratioOk(r)) {
          const total = r.reduce((a, b) => a + b, 0);
          const cx0 = x - r[4] - r[3] - r[2] / 2;
          const v = crossCheck(bin, w, h, cx0, y, 0, 1, total);
          if (v) {
            const cy = y + v.shift;
            const hz = crossCheck(bin, w, h, cx0, cy, 1, 0, total);
            if (hz) {
              const cx = cx0 + hz.shift;
              const d1 = crossCheck(bin, w, h, cx, cy, 1, 1, total * 1.5);
              if (d1 || total > 60) add(cx, cy, (hz.total + v.total) / 2 / 7);
            }
          }
        }
      };
      for (let x = 0; x < w; x++) {
        const d = bin[y * w + x];
        if (d) {
          if (state % 2 === 1) state++;
          r[state]++;
        } else if (state % 2 === 0) {
          if (state === 4) { flush(x); r[0] = r[2]; r[1] = r[3]; r[2] = r[4]; r[3] = 1; r[4] = 0; state = 3; }
          else { state++; r[state]++; }
        } else r[state]++;
        if (state === 0 && !d) r[0] = 0;
      }
      if (state === 4) flush(w);
    }
    return found;
  }
  function pickThree(found) {
    const list = found.filter((f) => f.count >= 2).sort((a, b) => b.count - a.count).slice(0, 12);
    const pool = list.length >= 3 ? list : found.slice().sort((a, b) => b.count - a.count).slice(0, 12);
    let best = null, cost = Infinity;
    for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) for (let k = j + 1; k < pool.length; k++) {
      const t = [pool[i], pool[j], pool[k]];
      const sz = t.map((f) => f.size), ms = (sz[0] + sz[1] + sz[2]) / 3;
      const sizeCost = sz.reduce((a, s) => a + Math.abs(s - ms), 0) / ms;
      const d = [Math.hypot(t[1].x - t[2].x, t[1].y - t[2].y), Math.hypot(t[0].x - t[2].x, t[0].y - t[2].y), Math.hypot(t[0].x - t[1].x, t[0].y - t[1].y)];
      const o = d.indexOf(Math.max(...d));
      const legs = d.filter((_, q) => q !== o);
      const shape = Math.abs(legs[0] - legs[1]) / Math.max(legs[0], legs[1]) + Math.abs(d[o] - Math.hypot(legs[0], legs[1])) / d[o];
      if (legs[0] < ms * 14) continue;
      const c = sizeCost + shape * 2;
      if (c < cost) { cost = c; best = { t, o }; }
    }
    if (!best || cost > 1.2) return null;
    const tl = best.t[best.o];
    let [a, b] = best.t.filter((_, q) => q !== best.o);
    if ((a.x - tl.x) * (b.y - tl.y) - (a.y - tl.y) * (b.x - tl.x) < 0) [a, b] = [b, a];
    return { tl, tr: a, bl: b };
  }

  /** The homography that sends four points (x,y) to four points (u,v). */
  function homography(src, dst) {
    const A = [], B = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v);
    }
    for (let c = 0; c < 8; c++) {
      let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]]; [B[c], B[p]] = [B[p], B[c]];
      if (Math.abs(A[c][c]) < 1e-12) return null;
      for (let r = 0; r < 8; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; B[r] -= f * B[c]; }
    }
    const h = B.map((b, i) => b / A[i][i]);
    return (x, y) => { const d = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / d, (h[3] * x + h[4] * y + h[5]) / d]; };
  }
  function findAlignment(bin, w, h, ex, ey, ms) {
    const at = (x, y) => { x = Math.round(x); y = Math.round(y); return x >= 0 && y >= 0 && x < w && y < h ? bin[y * w + x] : 0; };
    let best = null, score = -1;
    const R = Math.ceil(ms * 4);
    for (let dy = -R; dy <= R; dy += Math.max(1, ms / 3)) for (let dx = -R; dx <= R; dx += Math.max(1, ms / 3)) {
      const x = ex + dx, y = ey + dy;
      let s = at(x, y) ? 2 : 0;
      for (let a = 0; a < 8; a++) {
        const cx = Math.cos(a * Math.PI / 4), sy = Math.sin(a * Math.PI / 4);
        const k = a % 2 ? Math.SQRT2 : 1;
        s += at(x + cx * ms * k, y + sy * ms * k) ? 0 : 1;
        s += at(x + cx * ms * 2 * k, y + sy * ms * 2 * k) ? 1 : 0;
      }
      s -= Math.hypot(dx, dy) / (R * 4);
      if (s > score) { score = s; best = [x, y]; }
    }
    return score >= 14 ? best : null;
  }
  function sampleGrid(bin, w, h, map, n) {
    const at = (x, y) => { x = Math.floor(x); y = Math.floor(y); return x >= 0 && y >= 0 && x < w && y < h ? bin[y * w + x] : 0; };
    const mod = [];
    for (let y = 0; y < n; y++) {
      const row = [];
      for (let x = 0; x < n; x++) {
        let s = 0;
        for (const [ox, oy] of [[0.5, 0.5], [0.35, 0.35], [0.65, 0.35], [0.35, 0.65], [0.65, 0.65]]) { const [px, py] = map(x + ox, y + oy); s += at(px, py); }
        row.push(s >= 3);
      }
      mod.push(row);
    }
    return mod;
  }
  function tryRead(bin, w, h) {
    const three = pickThree(findFinders(bin, w, h));
    if (!three) return { error: 'No QR code was found in the picture.' };
    const { tl, tr, bl } = three;
    const ms = (tl.size + tr.size + bl.size) / 3;
    const est = ((Math.hypot(tr.x - tl.x, tr.y - tl.y) + Math.hypot(bl.x - tl.x, bl.y - tl.y)) / 2) / ms + 7;
    let dim = Math.round(est);
    dim += [1, 0, -1, 2][((dim % 4) + 4) % 4];
    const tries = [dim, dim + 4, dim - 4, dim + 8, dim - 8].filter((d) => d >= 21 && d <= 177);
    let last = 'The QR code was found but could not be read.';
    for (let t = 0; t < tries.length; t++) {
      const n = tries[t];
      const brx = tr.x - tl.x + bl.x, bry = tr.y - tl.y + bl.y;
      const quads = [];
      if (n > 21) {
        const c = 1 - 3 / (n - 7);
        const ex = tl.x + c * (brx - tl.x), ey = tl.y + c * (bry - tl.y);
        const ap = findAlignment(bin, w, h, ex, ey, (Math.hypot(tr.x - tl.x, tr.y - tl.y) / (n - 7) + ms) / 2);
        if (ap) quads.push([[3.5, 3.5], [n - 3.5, 3.5], [3.5, n - 3.5], [n - 6.5, n - 6.5], ap]);
      }
      quads.push([[3.5, 3.5], [n - 3.5, 3.5], [3.5, n - 3.5], [n - 3.5, n - 3.5], [brx, bry]]);
      for (const [a, b, c, d, p] of quads) {
        const map = homography([a, b, c, d], [[tl.x, tl.y], [tr.x, tr.y], [bl.x, bl.y], p]);
        if (!map) continue;
        const mod = sampleGrid(bin, w, h, map, n);
        try { return { result: decodeModules(mod), corners: [map(0, 0), map(n, 0), map(n, n), map(0, n)] }; }
        catch (err) {
          last = err.message;
          if (err.version && !tries.includes(err.version * 4 + 17)) tries.splice(t + 1, 0, err.version * 4 + 17);
        }
      }
    }
    return { error: last };
  }

  /**
   * Reads a QR code from pixels: { data: RGBA bytes, width, height }, as a canvas gives them.
   * Returns { text, bytes, version, level, fixed, corners } or throws with a sentence that says why.
   */
  function read(img) {
    const { data, width: w, height: h } = img;
    if (!w || !h || data.length < w * h * 4) throw new ReadError('The picture is empty.');
    // pictures larger than 1200 pixels across are scaled down first, which keeps the scan quick
    const s = Math.min(1, 1200 / Math.max(w, h));
    const W = Math.max(1, Math.round(w * s)), H = Math.max(1, Math.round(h * s));
    const gray = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (Math.min(h - 1, Math.floor(y / s)) * w + Math.min(w - 1, Math.floor(x / s))) * 4;
      const a = data[i + 3] / 255;
      gray[y * W + x] = Math.round((data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) * a + 255 * (1 - a));
    }
    let last = 'No QR code was found in the picture.';
    for (const invert of [false, true]) {
      const r = tryRead(binarize(gray, W, H, invert), W, H);
      if (r.result) return Object.assign(r.result, { corners: r.corners.map(([x, y]) => [x / s, y / s]), inverted: invert });
      if (r.error && !/^No QR/.test(r.error)) last = r.error;
    }
    throw new ReadError(last);
  }

  root.BSG_QR_READ = Object.freeze({ read, decodeModules, correct, homography, ReadError });
})();
