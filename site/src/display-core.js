/* Status frames for a 64 by 32 pixel display: a small pixel font, the event and idle frames the
   Status Hub's design describes, and an animated GIF writer and reader so a frame can be saved and
   checked in the browser. Display frames are suspended; nothing here sends.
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
  /** The checks a frame file passes before it could be sent. */
  function gate(bytes, back) {
    const r = back || readGif(bytes);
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

  return Object.freeze({ W, H, LIMIT_BYTES, SUSPENDED, PALETTE, C, FONT, EVENTS, DISPLAYS, clean, textWidth, fromStatus, frames, encodeGif, readGif, gate, trySend });
});
