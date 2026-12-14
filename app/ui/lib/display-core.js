// The app's copy of the website's site/src/display-core.js, kept the same apart from this header.
// SPDX-License-Identifier: AGPL-3.0-only
/* Status frames for a 64 by 32 pixel display: a small pixel font, the event and idle frames the
   Status Hub's design describes, and animated GIF and lossless WebP writers and readers so a frame
   can be saved and checked in the browser. Display frames are suspended; nothing here sends.
   SPDX-License-Identifier: AGPL-3.0-only */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BSG_DISPLAY = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const W = 64;
  const H = 32;
  const LIMIT_BYTES = 32 * 1024;
  const SUSPENDED = '29 Oct 2026';
  // Black, text, rule, progress, warning, alarm, idle, dim.
  const PALETTE = Object.freeze([[0, 0, 0], [232, 240, 234], [43, 58, 48], [126, 231, 135], [255, 207, 90], [255, 107, 107], [61, 220, 151], [91, 107, 96]]);
  const C = Object.freeze({ bg: 0, text: 1, rule: 2, ok: 3, warn: 4, bad: 5, idle: 6, dim: 7 });

  const RAW = {
    A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111',
    F: '111100110100100', G: '011100101101011', H: '101101111101101', I: '111010010010111', J: '001001001101010',
    K: '101101110101101', L: '100100100100111', M: '101111111101101', N: '110101101101101', O: '010101101101010',
    P: '110101110100100', Q: '010101101110011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
    U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101', Y: '101101010010010',
    Z: '111001010100111', 0: '111101101101111', 1: '010110010010111', 2: '110001010100111', 3: '110001010001110',
    4: '101101111001001', 5: '111100110001110', 6: '011100111101111', 7: '111001010010010', 8: '111101111101111',
    9: '111101111001110', ' ': '000000000000000', '+': '000010111010000', '-': '000000111000000', '%': '101001010100101',
    '.': '000000000000010', ':': '000010000010000', '/': '001001010100100', '?': '111001010000010',
  };
  const FONT = Object.freeze(Object.fromEntries(Object.entries(RAW).map(([k, v]) => [k, v.split('').map(Number)])));
  /** Upper case, with anything the font lacks shown as a question mark. */
  const clean = (s) => Array.from(String(s == null ? '' : s).toUpperCase().replace(/\s+/g, ' ')).map((c) => (FONT[c] ? c : '?')).join('');
  const textWidth = (s) => { const t = clean(s); return t.length ? t.length * 4 - 1 : 0; };

  const EVENTS = Object.freeze([
    { id: 'tree', label: 'Working tree created', text: 'TREE  glass-ui', led: C.warn },
    { id: 'push', label: 'Push', text: 'PUSH  main  3 commits', led: C.warn },
    { id: 'helper-start', label: 'Helper task started', text: 'HELPER START  profiles', led: C.warn },
    { id: 'helper-done', label: 'Helper task finished', text: 'HELPER DONE  profiles', led: C.warn },
    { id: 'deploy', label: 'Docker deployment', text: 'DEPLOY  docs site', led: C.warn },
    { id: 'panic', label: 'Panic raised', text: 'PANIC  unavailable', led: C.bad },
    { id: 'relief', label: 'Panic relieved', text: 'RELIEF  unavailable', led: C.ok },
  ]);
  const DISPLAYS = Object.freeze([
    { name: 'Workshop wall', installation: 'sample-ws-01' },
    { name: 'Office desk', installation: 'sample-of-02' },
    { name: 'Garage shelf', installation: 'sample-gr-03' },
  ]);
  /** An event made from this project's status.json: the newest release and its checks. */
  function fromStatus(status) {
    const s = status || {};
    const r = s.release || {};
    const passed = r.checks && r.checks.result === 'passed';
    const ver = String(r.tag || '').replace(/^v/, '').replace(/-.*$/, '');
    const text = r.tag ? `RELEASE ${ver}  ${passed ? 'CHECKS PASSED' : 'CHECKS ' + String((r.checks && r.checks.result) || 'unknown')}` : `STATUS  ${s.overall || 'unknown'}`;
    return { id: 'status', label: 'Newest release, from status.json', text, led: passed ? C.ok : s.overall === 'failed' ? C.bad : C.warn };
  }

  function blank() { return new Uint8Array(W * H); }
  function put(px, x, y, c) { if (x >= 0 && x < W && y >= 0 && y < H) px[y * W + x] = c; }
  function rect(px, x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(px, x + i, y + j, c); }
  function text(px, s, x, y, c) {
    const t = clean(s);
    for (let n = 0; n < t.length; n++) {
      const g = FONT[t[n]];
      for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) if (g[j * 3 + i]) put(px, x + n * 4 + i, y + j, c);
    }
  }
  const clampPct = (p) => { const n = Number(p); return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 0; };

  function frame({ msg, led, pct, idle, batch, offset, sweep, ledOn }) {
    const px = blank();
    text(px, 'GLASS', 1, 1, C.idle);
    if (ledOn !== false) rect(px, 59, 1, 4, 4, idle ? C.idle : led);
    rect(px, 0, 7, W, 1, C.rule);
    text(px, idle ? 'ALL QUIET' : msg, idle ? 1 : W - offset, 10, C.text);
    const second = idle ? 'IDLE' : batch ? '3 EVENTS' : `${pct}%`;
    text(px, second, 1, 18, idle ? C.idle : batch ? C.warn : C.ok);
    rect(px, 2, 26, 60, 4, C.rule);
    if (idle) {
      rect(px, 2, 26, 60, 4, C.idle);
      for (let k = 0; k < 3; k++) rect(px, 2 + ((sweep + k) % 60), 26, 1, 4, C.text);
    } else {
      rect(px, 2, 26, Math.round((pct * 60) / 100), 4, C.ok);
    }
    return px;
  }
  /** The frames of one picture: a scrolling event, or the idle frame, which stays animated at 100 percent. */
  function frames(opts = {}) {
    const idle = !!opts.idle;
    const pct = idle ? 100 : clampPct(opts.pct == null ? 62 : opts.pct);
    const batch = !idle && !!opts.batch;
    const msg = clean((opts.text || '') + (batch ? '  +2 MORE' : ''));
    const led = opts.led == null ? C.warn : opts.led;
    const out = [];
    if (idle) {
      for (let s = 0; s < 30; s++) out.push({ px: frame({ idle, pct, sweep: s * 2 }), delay: 6 });
      return out;
    }
    const span = textWidth(msg) + W;
    for (let o = 0; o <= span; o++) out.push({ px: frame({ msg, led, pct, batch, offset: o, ledOn: Math.floor(o / 16) % 2 === 0 }), delay: 4 });
    return out;
  }

  // ---------------------------------------------------------------- GIF
  function lzw(minSize, idx) {
    const clear = 1 << minSize;
    const eoi = clear + 1;
    let size = minSize + 1;
    let next = eoi + 1;
    let dict = new Map();
    const bytes = [];
    let cur = 0;
    let nbits = 0;
    const emit = (code) => { cur |= code << nbits; nbits += size; while (nbits >= 8) { bytes.push(cur & 255); cur >>>= 8; nbits -= 8; } };
    emit(clear);
    let prefix = idx[0];
    for (let i = 1; i < idx.length; i++) {
      const k = idx[i];
      const key = prefix * 256 + k;
      const hit = dict.get(key);
      if (hit !== undefined) { prefix = hit; continue; }
      emit(prefix);
      if (next === 4096) {
        emit(clear);
        dict = new Map(); size = minSize + 1; next = eoi + 1;
      } else {
        if (next >= 1 << size) size++;
        dict.set(key, next++);
      }
      prefix = k;
    }
    emit(prefix);
    emit(eoi);
    if (nbits > 0) bytes.push(cur & 255);
    return bytes;
  }
  function changed(a, b) {
    let x0 = W; let y0 = H; let x1 = -1; let y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (a[y * W + x] !== b[y * W + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return x1 < 0 ? { x: 0, y: 0, w: 1, h: 1 } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  /** An animated GIF that loops forever. After the first frame only the part that changed is stored. */
  function encodeGif(list) {
    const out = [];
    const u16 = (n) => out.push(n & 255, (n >> 8) & 255);
    const ascii = (s) => { for (const c of s) out.push(c.charCodeAt(0)); };
    ascii('GIF89a'); u16(W); u16(H); out.push(0xf2, 0, 0);
    for (const c of PALETTE) out.push(...c);
    out.push(0x21, 0xff, 11); ascii('NETSCAPE2.0'); out.push(3, 1, 0, 0, 0);
    let prev = null;
    for (const f of list) {
      const r = prev ? changed(prev, f.px) : { x: 0, y: 0, w: W, h: H };
      const idx = new Uint8Array(r.w * r.h);
      for (let j = 0; j < r.h; j++) for (let i = 0; i < r.w; i++) idx[j * r.w + i] = f.px[(r.y + j) * W + r.x + i];
      out.push(0x21, 0xf9, 4, 0x04); u16(Math.max(2, f.delay | 0)); out.push(0, 0);
      out.push(0x2c); u16(r.x); u16(r.y); u16(r.w); u16(r.h); out.push(0);
      out.push(3);
      const data = lzw(3, idx);
      for (let i = 0; i < data.length; i += 255) { const part = data.slice(i, i + 255); out.push(part.length, ...part); }
      out.push(0);
      prev = f.px;
    }
    out.push(0x3b);
    return new Uint8Array(out);
  }
  function unlzw(minSize, data, count) {
    const clear = 1 << minSize;
    const eoi = clear + 1;
    let size = minSize + 1;
    let next = eoi + 1;
    let prefix = new Int32Array(4096); let suffix = new Uint8Array(4096); let first = new Uint8Array(4096);
    for (let i = 0; i < clear; i++) { prefix[i] = -1; suffix[i] = i; first[i] = i; }
    const out = new Uint8Array(count);
    let n = 0; let pos = 0; let prev = -1;
    const read = () => { let code = 0; for (let b = 0; b < size; b++, pos++) { if (pos >> 3 >= data.length) return -1; code |= ((data[pos >> 3] >> (pos & 7)) & 1) << b; } return code; };
    const stack = [];
    const write = (code) => { stack.length = 0; for (let c = code; c >= 0; c = prefix[c]) stack.push(suffix[c]); for (let i = stack.length - 1; i >= 0 && n < count; i--) out[n++] = stack[i]; };
    for (;;) {
      const code = read();
      if (code < 0 || code === eoi) break;
      if (code === clear) { size = minSize + 1; next = eoi + 1; prev = -1; continue; }
      if (prev < 0) { if (code >= clear) throw new Error('The picture data starts with an unknown code.'); write(code); prev = code; continue; }
      if (code < next) {
        write(code);
        if (next < 4096) { prefix[next] = prev; suffix[next] = first[code]; first[next] = first[prev]; next++; }
      } else if (code === next) {
        if (next < 4096) { prefix[next] = prev; suffix[next] = first[prev]; first[next] = first[prev]; next++; }
        write(code);
      } else throw new Error('The picture data has a code out of order.');
      prev = code;
      if (next === 1 << size && size < 12) size++;
    }
    return out;
  }
  /** Reads an animated GIF back into whole frames, so a saved file can be checked. */
  function readGif(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const at = (i) => b[i] | (b[i + 1] << 8);
    if (b.length < 13 || String.fromCharCode(...b.slice(0, 6)) !== 'GIF89a') return { error: 'This is not a GIF89a file.' };
    const w = at(6); const h = at(8);
    let p = 13;
    let palette = [];
    if (b[10] & 0x80) { const n = 2 << (b[10] & 7); for (let i = 0; i < n; i++) palette.push([b[p + i * 3], b[p + i * 3 + 1], b[p + i * 3 + 2]]); p += n * 3; }
    const canvas = new Uint8Array(w * h);
    const out = [];
    let loops = false;
    let delay = 0;
    try {
      while (p < b.length) {
        const t = b[p++];
        if (t === 0x3b) break;
        if (t === 0x21) {
          const label = b[p++];
          if (label === 0xf9) delay = at(p + 2);
          if (label === 0xff && String.fromCharCode(...b.slice(p + 1, p + 12)) === 'NETSCAPE2.0') loops = true;
          while (b[p]) p += b[p] + 1;
          p++;
          continue;
        }
        if (t !== 0x2c) return { error: 'The file has a block this reader does not know.' };
        const fx = at(p); const fy = at(p + 2); const fw = at(p + 4); const fh = at(p + 6); const flags = b[p + 8]; p += 9;
        if (flags & 0x80) p += (2 << (flags & 7)) * 3;
        const min = b[p++];
        const parts = [];
        while (b[p]) { parts.push(...b.slice(p + 1, p + 1 + b[p])); p += b[p] + 1; }
        p++;
        const idx = unlzw(min, new Uint8Array(parts), fw * fh);
        for (let j = 0; j < fh; j++) for (let i = 0; i < fw; i++) if (fx + i < w && fy + j < h) canvas[(fy + j) * w + fx + i] = idx[j * fw + i];
        out.push({ px: canvas.slice(), delay });
      }
    } catch (e) { return { error: e.message }; }
    return { w, h, loops, palette, frames: out };
  }
  // ---------------------------------------------------------------- WebP
  // The display takes WebP. This writes the lossless kind (VP8L): the eight colours go in a colour
  // table, two pixels share a byte, runs are copied from the left or from the row above, and each
  // frame after the first stores only the part that changed, widened to even edges as WebP asks.
  function bitWriter() {
    const bytes = [];
    let cur = 0;
    let n = 0;
    return {
      put(v, bits) { for (let i = 0; i < bits; i++) { cur |= ((v >>> i) & 1) << n; if (++n === 8) { bytes.push(cur); cur = 0; n = 0; } } },
      done() { if (n) bytes.push(cur); return bytes; },
    };
  }
  /** Code lengths from symbol counts, no longer than limit. */
  function huffLengths(freq, limit) {
    let f = freq.slice();
    for (;;) {
      const lens = new Array(f.length).fill(0);
      let nodes = [];
      f.forEach((v, s) => { if (v > 0) nodes.push({ w: v, s }); });
      if (nodes.length === 1) { lens[nodes[0].s] = 1; return lens; }
      if (!nodes.length) return lens;
      while (nodes.length > 1) {
        nodes.sort((a, b) => a.w - b.w);
        const a = nodes.shift();
        const b = nodes.shift();
        nodes.push({ w: a.w + b.w, l: a, r: b });
      }
      let max = 0;
      const walk = (n, d) => { if (n.s !== undefined) { lens[n.s] = d; if (d > max) max = d; } else { walk(n.l, d + 1); walk(n.r, d + 1); } };
      walk(nodes[0], 0);
      if (max <= limit) return lens;
      f = f.map((v) => (v > 0 ? Math.max(1, v >> 1) : 0));
    }
  }
  const reverse = (c, n) => { let r = 0; for (let i = 0; i < n; i++) r |= ((c >> i) & 1) << (n - 1 - i); return r; };
  /** Canonical codes, bit reversed for writing: symbol -> [code, length]. */
  function canonical(lens) {
    const maxL = lens.reduce((m, l) => Math.max(m, l), 0);
    const count = new Array(maxL + 1).fill(0);
    for (const l of lens) if (l) count[l]++;
    const next = new Array(maxL + 1).fill(0);
    let code = 0;
    for (let b = 1; b <= maxL; b++) { code = (code + (b > 1 ? count[b - 1] : 0)) << 1; next[b] = code; }
    const codes = new Map();
    lens.forEach((l, s) => { if (l) codes.set(s, [reverse(next[l]++, l), l]); });
    return codes;
  }
  const CL_ORDER = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  /** Writes one prefix code and returns how to write its symbols. */
  function writeCode(bw, freq) {
    const used = [];
    freq.forEach((v, s) => { if (v) used.push(s); });
    if (!used.length) used.push(0);
    if (used.length <= 2 && used.every((s) => s < 256)) {
      bw.put(1, 1); bw.put(used.length - 1, 1);
      const big = used[0] > 1;
      bw.put(big ? 1 : 0, 1); bw.put(used[0], big ? 8 : 1);
      if (used.length === 2) bw.put(used[1], 8);
      if (used.length === 1) return new Map([[used[0], [0, 0]]]);
      const lens = new Array(256).fill(0);
      lens[used[0]] = 1; lens[used[1]] = 1;
      return canonical(lens);
    }
    const f = freq.slice();
    if (used.length === 1) f[used[0] === 0 ? 1 : 0] = 1;
    const lens = huffLengths(f, 15);
    const tokens = [];
    for (let i = 0; i < lens.length;) {
      if (lens[i]) { tokens.push([lens[i]]); i++; continue; }
      let r = 0;
      while (i + r < lens.length && !lens[i + r]) r++;
      i += r;
      while (r >= 11) { const n = Math.min(r, 138); tokens.push([18, n - 11, 7]); r -= n; }
      while (r >= 3) { const n = Math.min(r, 10); tokens.push([17, n - 3, 3]); r -= n; }
      while (r-- > 0) tokens.push([0]);
    }
    const cf = new Array(19).fill(0);
    for (const t of tokens) cf[t[0]]++;
    if (cf.filter(Boolean).length === 1) cf[cf.findIndex((v) => v) === 0 ? 1 : 0] = 1;
    const clens = huffLengths(cf, 7);
    let n = 19;
    while (n > 4 && !clens[CL_ORDER[n - 1]]) n--;
    bw.put(0, 1); bw.put(n - 4, 4);
    for (let i = 0; i < n; i++) bw.put(clens[CL_ORDER[i]], 3);
    bw.put(0, 1);
    const cc = canonical(clens);
    for (const t of tokens) { const [c, l] = cc.get(t[0]); bw.put(c, l); if (t.length > 1) bw.put(t[1], t[2]); }
    return canonical(lens);
  }
  /** A length or distance as its prefix symbol and extra bits. */
  function prefixOf(v) {
    const x = v - 1;
    if (x < 4) return [x, 0, 0];
    const h = 31 - Math.clz32(x);
    const s = (x >> (h - 1)) & 1;
    return [2 * h + s, h - 1, x & ((1 << (h - 1)) - 1)];
  }
  /** One image as prefix-coded pixels [a, r, g, b], with runs copied from the left or above when refs is on. */
  function writeImage(bw, px, xsize, main, refs) {
    bw.put(0, 1);
    if (main) bw.put(0, 1);
    const toks = [];
    const eq = (i, j) => px[i][0] === px[j][0] && px[i][1] === px[j][1] && px[i][2] === px[j][2] && px[i][3] === px[j][3];
    for (let i = 0; i < px.length;) {
      let best = 0;
      let code = 0;
      if (refs && i > 0) {
        let n = 0;
        while (i + n < px.length && n < 4096 && eq(i + n, i - 1)) n++;
        if (n > best) { best = n; code = 2; }
      }
      if (refs && i >= xsize) {
        let n = 0;
        while (i + n < px.length && n < 4096 && eq(i + n, i + n - xsize)) n++;
        if (n > best) { best = n; code = 1; }
      }
      if (best >= 3) { toks.push({ len: best, code }); i += best; } else { toks.push({ px: px[i] }); i++; }
    }
    const fg = new Array(280).fill(0); const fr = new Array(256).fill(0); const fb = new Array(256).fill(0); const fa = new Array(256).fill(0); const fd = new Array(40).fill(0);
    for (const t of toks) {
      if (t.px) { fa[t.px[0]]++; fr[t.px[1]]++; fg[t.px[2]]++; fb[t.px[3]]++; } else { fg[256 + prefixOf(t.len)[0]]++; fd[prefixOf(t.code)[0]]++; }
    }
    const cg = writeCode(bw, fg); const cr = writeCode(bw, fr); const cb = writeCode(bw, fb); const ca = writeCode(bw, fa); const cd = writeCode(bw, fd);
    const sym = (codes, s) => { const [c, l] = codes.get(s); bw.put(c, l); };
    for (const t of toks) {
      if (t.px) { sym(cg, t.px[2]); sym(cr, t.px[1]); sym(cb, t.px[3]); sym(ca, t.px[0]); continue; }
      const [lp, le, lv] = prefixOf(t.len); sym(cg, 256 + lp); bw.put(lv, le);
      const [dp, de, dv] = prefixOf(t.code); sym(cd, dp); bw.put(dv, de);
    }
  }
  /** One lossless frame of palette indexes. */
  function vp8l(idx, w, h) {
    const bw = bitWriter();
    bw.put(0x2f, 8); bw.put(w - 1, 14); bw.put(h - 1, 14); bw.put(0, 1); bw.put(0, 3);
    bw.put(1, 1); bw.put(3, 2); bw.put(PALETTE.length - 1, 8);
    const table = PALETTE.map((c, i) => { const p = i ? PALETTE[i - 1] : [0, 0, 0]; return [i ? 0 : 255, (c[0] - p[0]) & 255, (c[1] - p[1]) & 255, (c[2] - p[2]) & 255]; });
    writeImage(bw, table, PALETTE.length, false, false);
    bw.put(0, 1);
    const xs = (w + 1) >> 1;
    const packed = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < xs; x++) { const a = idx[y * w + 2 * x]; const b = 2 * x + 1 < w ? idx[y * w + 2 * x + 1] : 0; packed.push([255, 0, a | (b << 4), 0]); }
    writeImage(bw, packed, xs, true, true);
    return bw.done();
  }
  /** An animated lossless WebP that loops forever, for the display itself. */
  function encodeWebp(list) {
    const body = [];
    const u16 = (a, n) => a.push(n & 255, (n >> 8) & 255);
    const u24 = (a, n) => a.push(n & 255, (n >> 8) & 255, (n >> 16) & 255);
    const u32 = (a, n) => a.push(n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255);
    const ascii = (a, s) => { for (const c of s) a.push(c.charCodeAt(0)); };
    const chunk = (a, id, data) => { ascii(a, id); u32(a, data.length); for (const v of data) a.push(v); if (data.length & 1) a.push(0); };
    const vp8x = [0x02, 0, 0, 0]; u24(vp8x, W - 1); u24(vp8x, H - 1);
    chunk(body, 'VP8X', vp8x);
    const anim = [0, 0, 0, 255]; u16(anim, 0);
    chunk(body, 'ANIM', anim);
    let prev = null;
    for (const f of list) {
      const r = prev ? changed(prev, f.px) : { x: 0, y: 0, w: W, h: H };
      const x0 = r.x & ~1; const y0 = r.y & ~1;
      const w = r.x + r.w - x0; const h = r.y + r.h - y0;
      const idx = new Uint8Array(w * h);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) idx[j * w + i] = f.px[(y0 + j) * W + x0 + i];
      const fr = [];
      u24(fr, x0 / 2); u24(fr, y0 / 2); u24(fr, w - 1); u24(fr, h - 1); u24(fr, Math.max(20, (f.delay | 0) * 10)); fr.push(0x02);
      chunk(fr, 'VP8L', vp8l(idx, w, h));
      chunk(body, 'ANMF', fr);
      prev = f.px;
    }
    const out = [];
    ascii(out, 'RIFF'); u32(out, body.length + 4); ascii(out, 'WEBP');
    for (const v of body) out.push(v);
    return new Uint8Array(out);
  }
  /** Reads one lossless frame into colours. It reads the colour table transform and the runs this
      page writes; a file that uses other transforms is refused with that reason. */
  function readVp8l(b) {
    let pos = 0;
    const bit = () => { if (pos >> 3 >= b.length) throw new Error('The picture data ends too soon.'); const v = (b[pos >> 3] >> (pos & 7)) & 1; pos++; return v; };
    const read = (n) => { let v = 0; for (let i = 0; i < n; i++) v |= bit() << i; return v >>> 0; };
    if (read(8) !== 0x2f) throw new Error('A frame is not lossless WebP.');
    const w = read(14) + 1; const h = read(14) + 1; read(1);
    if (read(3) !== 0) throw new Error('A frame has a WebP version this reader does not know.');
    function readCode(size) {
      const lens = new Array(size).fill(0);
      if (read(1)) {
        const two = read(1);
        const s0 = read(read(1) ? 8 : 1);
        if (!two) return () => s0;
        lens[s0] = 1; lens[read(8)] = 1;
      } else {
        const n = read(4) + 4;
        const cl = new Array(19).fill(0);
        for (let i = 0; i < n; i++) cl[CL_ORDER[i]] = read(3);
        const clSym = decoder(cl);
        let max = size;
        if (read(1)) max = 2 + read(2 + 2 * read(3));
        let prev = 8;
        for (let s = 0, t = 0; s < size && t < max; t++) {
          const c = clSym();
          if (c < 16) { lens[s++] = c; if (c) prev = c; } else {
            const [rep, val] = c === 16 ? [3 + read(2), prev] : c === 17 ? [3 + read(3), 0] : [11 + read(7), 0];
            if (s + rep > size) throw new Error('A prefix code is too long.');
            for (let k = 0; k < rep; k++) lens[s++] = val;
          }
        }
      }
      return decoder(lens);
    }
    function decoder(lens) {
      const used = lens.filter(Boolean).length;
      if (used === 1) { const s = lens.findIndex(Boolean); return () => s; }
      const codes = canonical(lens);
      const table = new Map();
      for (const [s, [c, l]] of codes) table.set(l * 65536 + reverse(c, l), s);
      return () => { let c = 0; for (let l = 1; l <= 15; l++) { c = (c << 1) | bit(); const s = table.get(l * 65536 + c); if (s !== undefined) return s; } throw new Error('A frame has a code that is not in its prefix code.'); };
    }
    const value = (p) => { if (p < 4) return p + 1; const e = (p - 2) >> 1; return ((2 + (p & 1)) << e) + read(e) + 1; };
    function readImage(xs, ys, main) {
      if (read(1)) throw new Error('A frame uses a colour cache, which this reader does not read.');
      if (main && read(1)) throw new Error('A frame uses more than one group of prefix codes, which this reader does not read.');
      const G = readCode(280); const R = readCode(256); const B = readCode(256); const A = readCode(256); const D = readCode(40);
      const out = new Array(xs * ys);
      for (let i = 0; i < out.length;) {
        const g = G();
        if (g < 256) { const r = R(); const bl = B(); const a = A(); out[i++] = [a, r, g, bl]; continue; }
        const len = value(g - 256);
        const code = value(D());
        const dist = code > 120 ? code - 120 : code === 1 ? xs : code === 2 ? 1 : 0;
        if (!dist) throw new Error('A frame copies from a place this reader does not read.');
        if (i - dist < 0 || i + len > out.length) throw new Error('A frame copies from outside the picture.');
        for (let k = 0; k < len; k++, i++) out[i] = out[i - dist];
      }
      return out;
    }
    let table = null;
    while (read(1)) {
      const t = read(2);
      if (t !== 3 || table) throw new Error('A frame uses a WebP transform this reader does not read.');
      const n = read(8) + 1;
      const raw = readImage(n, 1, false);
      table = [];
      raw.forEach((c, i) => table.push(i ? c.map((v, k) => (v + table[i - 1][k]) & 255) : c));
    }
    const bits = !table ? 0 : table.length <= 2 ? 3 : table.length <= 4 ? 2 : table.length <= 16 ? 1 : 0;
    const xs = (w + (1 << bits) - 1) >> bits;
    const img = readImage(xs, h, true);
    const px = [];
    const bpp = 8 >> bits;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!table) { px.push(img[y * w + x]); continue; }
      const g = img[y * xs + (x >> bits)][2];
      const k = (g >> ((x & ((1 << bits) - 1)) * bpp)) & ((1 << bpp) - 1);
      px.push(table[k] || [0, 0, 0, 0]);
    }
    return { w, h, px };
  }
  /** Reads an animated WebP back into whole frames of the display's colours, so a saved file can be checked. */
  function readWebp(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const tag = (i) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
    const at = (i, n) => { let v = 0; for (let k = n - 1; k >= 0; k--) v = v * 256 + b[i + k]; return v; };
    if (b.length < 20 || tag(0) !== 'RIFF' || tag(8) !== 'WEBP') return { error: 'This is not a WebP file.' };
    const colour = new Map(PALETTE.map((c, i) => [c.join(','), i]));
    let w = 0; let h = 0; let loops = false; let canvas = null;
    const out = [];
    try {
      for (let p = 12; p + 8 <= b.length;) {
        const id = tag(p); const size = at(p + 4, 4); const d = p + 8;
        if (d + size > b.length) throw new Error('A part of the file ends too soon.');
        if (id === 'VP8X') { w = at(d + 4, 3) + 1; h = at(d + 7, 3) + 1; canvas = new Uint8Array(w * h); }
        if (id === 'ANIM') loops = at(d + 4, 2) === 0;
        if (id === 'ANMF') {
          if (!canvas) throw new Error('A frame comes before the picture size.');
          const fx = at(d, 3) * 2; const fy = at(d + 3, 3) * 2; const fw = at(d + 6, 3) + 1; const fh = at(d + 9, 3) + 1; const dur = at(d + 12, 3);
          const sub = d + 16;
          if (tag(sub) !== 'VP8L') throw new Error('A frame is not lossless, which this reader does not read.');
          const f = readVp8l(b.subarray(sub + 8, sub + 8 + at(sub + 4, 4)));
          if (f.w !== fw || f.h !== fh) throw new Error('A frame does not match the size it says.');
          for (let j = 0; j < fh; j++) for (let i = 0; i < fw; i++) {
            const c = f.px[j * fw + i];
            const k = colour.get(`${c[1]},${c[2]},${c[3]}`);
            if (k === undefined || c[0] !== 255) throw new Error('A frame has a colour the display palette does not have.');
            if (fx + i < w && fy + j < h) canvas[(fy + j) * w + fx + i] = k;
          }
          out.push({ px: canvas.slice(), delay: Math.round(dur / 10) });
        }
        p = d + size + (size & 1);
      }
    } catch (e) { return { error: e.message }; }
    return { w, h, loops, palette: PALETTE, frames: out };
  }
  /** The checks a frame file passes before it could be sent. */
  function gate(bytes, back) {
    const r = back || (bytes[0] === 0x52 && bytes[8] === 0x57 ? readWebp(bytes) : readGif(bytes));
    const n = bytes.length;
    return [
      { label: 'Size', ok: n <= LIMIT_BYTES, note: `${(n / 1024).toFixed(1)} KiB of ${LIMIT_BYTES / 1024} KiB.` },
      { label: 'Display size', ok: r.w === W && r.h === H, note: `${r.w || 0} by ${r.h || 0} pixels; the display has ${W} by ${H}.` },
      { label: 'Animated and looping', ok: !!r.loops && (r.frames || []).length > 1, note: `${(r.frames || []).length} frames${r.loops ? ', looping' : ''}.` },
      { label: 'Reads back', ok: !r.error, note: r.error || 'Every frame reads back pixel for pixel.' },
    ];
  }
  /** What a send would do. Frames are suspended, so nothing is ever sent and no receipt is claimed. */
  function trySend(hubReachable) {
    return hubReachable
      ? 'Not sent: display frames are suspended until the owner reinstates them. No receipt exists and none is claimed.'
      : 'Status Hub unreachable. Stated plainly: no frame was sent and none is claimed.';
  }

  return Object.freeze({ W, H, LIMIT_BYTES, SUSPENDED, PALETTE, C, FONT, EVENTS, DISPLAYS, clean, textWidth, fromStatus, frames, encodeGif, readGif, encodeWebp, readWebp, gate, trySend });
});
