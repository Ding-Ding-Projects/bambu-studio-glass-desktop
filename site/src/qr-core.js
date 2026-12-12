// A QR code maker that runs in the visitor's browser, with no online service. It follows the
// QR Code standard (ISO/IEC 18004): byte mode, versions 1 to 40, the four error correction levels,
// Reed-Solomon codes over GF(256), and the mask with the lowest penalty. The lock wizard draws a
// one-time code setup address with it, and the Tools page makes codes from any text. The tests
// load this same file in Node, so what is tested is what visitors run.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  // Error correction codewords per block and number of blocks, by level and version (index 0 unused).
  const ECC = {
    L: [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    M: [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
    Q: [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    H: [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  };
  const BLOCKS = {
    L: [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
    M: [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
    Q: [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
    H: [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
  };
  const LEVELS = ['L', 'M', 'Q', 'H'];
  const FORMAT_BITS = { L: 1, M: 0, Q: 3, H: 2 };
  const LEVEL_NAMES = { L: 'Low, about 7% can be lost', M: 'Medium, about 15% can be lost', Q: 'Quartile, about 25% can be lost', H: 'High, about 30% can be lost' };

  const bit = (x, i) => ((x >>> i) & 1) !== 0;
  const sizeOf = (ver) => ver * 4 + 17;
  function rawModules(ver) {
    let n = (16 * ver + 128) * ver + 64;
    if (ver >= 2) { const a = Math.floor(ver / 7) + 2; n -= (25 * a - 10) * a - 55; if (ver >= 7) n -= 36; }
    return n;
  }
  const dataCodewords = (ver, lv) => Math.floor(rawModules(ver) / 8) - ECC[lv][ver] * BLOCKS[lv][ver];
  /** How many bytes fit, by version and level, in byte mode. */
  const capacity = (ver, lv) => { const bits = dataCodewords(ver, lv) * 8 - 4 - (ver < 10 ? 8 : 16); return Math.max(0, Math.floor(bits / 8)); };

  // ---------------------------------------------------------------- Reed-Solomon over GF(256), x^8+x^4+x^3+x^2+1
  function mul(x, y) { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z & 255; }
  function divisor(degree) {
    const r = new Array(degree).fill(0); r[degree - 1] = 1;
    let root = 1;
    for (let i = 0; i < degree; i++) {
      for (let j = 0; j < degree; j++) { r[j] = mul(r[j], root); if (j + 1 < degree) r[j] ^= r[j + 1]; }
      root = mul(root, 2);
    }
    return r;
  }
  function remainder(data, div) {
    const r = new Array(div.length).fill(0);
    for (const b of data) { const f = b ^ r.shift(); r.push(0); div.forEach((c, i) => { r[i] ^= mul(c, f); }); }
    return r;
  }

  function alignPositions(ver) {
    if (ver === 1) return [];
    const n = Math.floor(ver / 7) + 2;
    const step = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2;
    const out = [6];
    for (let p = sizeOf(ver) - 7; out.length < n; p -= step) out.splice(1, 0, p);
    return out;
  }

  const MASKS = [
    (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
    (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0, (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0,
  ];

  /** The penalty of a finished grid, from the four rules of the standard. Lower reads better. */
  function penalty(m) {
    const n = m.length; let p = 0;
    const line = (get) => {
      for (let a = 0; a < n; a++) {
        let run = 1;
        for (let b = 1; b <= n; b++) {
          if (b < n && get(a, b) === get(a, b - 1)) run++;
          else { if (run >= 5) p += run - 2; run = 1; }
        }
        for (let b = 0; b + 11 <= n; b++) {
          let s = ''; for (let k = 0; k < 11; k++) s += get(a, b + k) ? '1' : '0';
          if (s === '10111010000' || s === '00001011101') p += 40;
        }
      }
    };
    line((y, x) => m[y][x]); line((x, y) => m[y][x]);
    for (let y = 0; y + 1 < n; y++) for (let x = 0; x + 1 < n; x++) { const c = m[y][x]; if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) p += 3; }
    let dark = 0; for (const row of m) for (const c of row) if (c) dark++;
    const total = n * n; p += Math.ceil(Math.abs(dark * 20 - total * 10) / total - 1) * 10;
    return p;
  }

  function toBytes(input) {
    if (input instanceof Uint8Array) return Array.from(input);
    if (Array.isArray(input)) return input.map((b) => b & 255);
    return Array.from(new TextEncoder().encode(String(input)));
  }

  /**
   * Make a QR code. opts: { level: 'L'|'M'|'Q'|'H' (lowest allowed, default 'M'), boost: raise the
   * level while the same version still fits (default true), mask: 0..7 to force one, minVersion, maxVersion }.
   * Returns { version, level, mask, size, modules: boolean[][] (true is dark) }.
   */
  function make(input, opts = {}) {
    const bytes = toBytes(input);
    let lv = LEVELS.includes(opts.level) ? opts.level : 'M';
    const lo = Math.max(1, opts.minVersion | 0 || 1); const hi = Math.min(40, opts.maxVersion | 0 || 40);
    let ver = 0;
    for (let v = lo; v <= hi; v++) if (bytes.length <= capacity(v, lv)) { ver = v; break; }
    if (!ver) throw new Error(`That is ${bytes.length} bytes. A QR code at the ${lv} level holds at most ${capacity(hi, lv)} bytes. Shorten the text or choose a lower level.`);
    if (opts.boost !== false) for (const up of LEVELS.slice(LEVELS.indexOf(lv) + 1)) if (bytes.length <= capacity(ver, up)) lv = up;

    // the bit stream: byte mode, the count, the bytes, the end mark and padding
    const bits = [];
    const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    put(4, 4); put(bytes.length, ver < 10 ? 8 : 16); for (const b of bytes) put(b, 8);
    const capBits = dataCodewords(ver, lv) * 8;
    put(0, Math.min(4, capBits - bits.length));
    put(0, (8 - (bits.length % 8)) % 8);
    for (let pad = 0xec; bits.length < capBits; pad ^= 0xec ^ 0x11) put(pad, 8);
    const data = []; for (let i = 0; i < bits.length; i += 8) { let v = 0; for (let k = 0; k < 8; k++) v = (v << 1) | bits[i + k]; data.push(v); }

    // error correction, block by block, then interleaved
    const nb = BLOCKS[lv][ver]; const el = ECC[lv][ver];
    const raw = Math.floor(rawModules(ver) / 8);
    const shortN = nb - (raw % nb); const shortLen = Math.floor(raw / nb);
    const div = divisor(el); const blocks = [];
    for (let i = 0, k = 0; i < nb; i++) {
      const dat = data.slice(k, k + shortLen - el + (i < shortN ? 0 : 1)); k += dat.length;
      const ecc = remainder(dat, div);
      if (i < shortN) dat.push(0);
      blocks.push(dat.concat(ecc));
    }
    const words = [];
    for (let i = 0; i < blocks[0].length; i++) blocks.forEach((b, j) => { if (i !== shortLen - el || j >= shortN) words.push(b[i]); });

    // function patterns
    const n = sizeOf(ver);
    const mod = Array.from({ length: n }, () => new Array(n).fill(false));
    const fn = Array.from({ length: n }, () => new Array(n).fill(false));
    const set = (x, y, dark) => { mod[y][x] = dark; fn[y][x] = true; };
    for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy)); const x = cx + dx; const y = cy + dy;
        if (x >= 0 && x < n && y >= 0 && y < n) set(x, y, d !== 2 && d !== 4);
      }
    }
    const al = alignPositions(ver); const last = al.length - 1;
    al.forEach((ax, i) => al.forEach((ay, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }));
    const drawFormat = (mask) => {
      const d = (FORMAT_BITS[lv] << 3) | mask; let r = d;
      for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      const b = ((d << 10) | r) ^ 0x5412;
      for (let i = 0; i <= 5; i++) set(8, i, bit(b, i));
      set(8, 7, bit(b, 6)); set(8, 8, bit(b, 7)); set(7, 8, bit(b, 8));
      for (let i = 9; i < 15; i++) set(14 - i, 8, bit(b, i));
      for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(b, i));
      for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(b, i));
      set(8, n - 8, true);
    };
    drawFormat(0);
    if (ver >= 7) {
      let r = ver; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
      const b = (ver << 12) | r;
      for (let i = 0; i < 18; i++) { const a = n - 11 + (i % 3); const c = Math.floor(i / 3); set(a, c, bit(b, i)); set(c, a, bit(b, i)); }
    }

    // the data, in the zigzag from the bottom right
    let i = 0;
    for (let right = n - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let v = 0; v < n; v++) for (let j = 0; j < 2; j++) {
        const x = right - j; const up = ((right + 1) & 2) === 0; const y = up ? n - 1 - v : v;
        if (!fn[y][x] && i < words.length * 8) { mod[y][x] = bit(words[i >>> 3], 7 - (i & 7)); i++; }
      }
    }

    // the mask with the lowest penalty, or the one asked for
    const apply = (k) => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fn[y][x] && MASKS[k](x, y)) mod[y][x] = !mod[y][x]; };
    let mask = Number.isInteger(opts.mask) && opts.mask >= 0 && opts.mask < 8 ? opts.mask : -1;
    if (mask < 0) {
      let best = Infinity;
      for (let k = 0; k < 8; k++) { apply(k); drawFormat(k); const p = penalty(mod); if (p < best) { best = p; mask = k; } apply(k); }
    }
    apply(mask); drawFormat(mask);
    return { version: ver, level: lv, mask, size: n, bytes: bytes.length, modules: mod };
  }

  /** An SVG of a code made by make(), with a quiet zone of `border` modules (4 by default). */
  function svg(qr, { border = 4, dark = '#000', light = '#fff', label = 'QR code' } = {}) {
    const n = qr.size + border * 2; let d = '';
    qr.modules.forEach((row, y) => row.forEach((c, x) => { if (c) d += `M${x + border},${y + border}h1v1h-1z`; }));
    const e = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="${e(label)}"><rect width="${n}" height="${n}" fill="${e(light)}"/><path d="${d}" fill="${e(dark)}"/></svg>`;
  }

  (typeof window !== 'undefined' ? window : globalThis).BSG_QR = Object.freeze({ make, svg, capacity, LEVELS, LEVEL_NAMES, sizeOf, penalty, alignPositions, ECC, BLOCKS, MASKS, rawModules, ecc: (data, degree) => remainder(toBytes(data), divisor(degree)) });
})();
