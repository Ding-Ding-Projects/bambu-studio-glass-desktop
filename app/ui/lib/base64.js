// Base64 toolkit rules, shared by the window and the main process: text encodings, the three
// variants (standard, URL-safe, MIME), padding, line length, and strict decoding that names the
// exact offset of the first character it cannot read.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgBase64 = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const VARIANTS = [
    { id: 'standard', label: 'Standard', pad: true, line: 0 },
    { id: 'url', label: 'URL-safe', pad: false, line: 0 },
    { id: 'mime', label: 'MIME', pad: true, line: 76 },
  ];
  const ENCODINGS = [
    { id: 'utf-8', label: 'UTF-8' },
    { id: 'utf-16le', label: 'UTF-16 LE' },
    { id: 'latin1', label: 'Latin-1' },
    { id: 'windows-1252', label: 'Windows-1252' },
  ];
  // Windows-1252 differs from Latin-1 only in 0x80 to 0x9F; five of those have no character.
  const W1252 = [0x20ac, null, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, null, 0x017d, null,
    null, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, null, 0x017e, 0x0178];
  const variantOf = (id) => VARIANTS.find((v) => v.id === id) || VARIANTS[0];
  const alphabet = (id) => (id === 'url' ? URL : STD);

  /** Text to bytes. Characters an 8-bit encoding cannot hold become "?" and are counted. */
  function toBytes(text, enc = 'utf-8') {
    const s = String(text);
    const out = [];
    let lost = 0;
    if (enc === 'utf-16le') {
      for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); out.push(c & 255, c >> 8); }
    } else if (enc === 'latin1' || enc === 'windows-1252') {
      for (const ch of s) {
        const c = ch.codePointAt(0);
        let b = c < 256 && !(enc === 'windows-1252' && c >= 0x80 && c < 0xa0) ? c : -1;
        if (b < 0 && enc === 'windows-1252') { const k = W1252.indexOf(c); if (k >= 0) b = 0x80 + k; }
        if (b < 0) { b = 63; lost++; }
        out.push(b);
      }
    } else {
      for (const ch of s) {
        const c = ch.codePointAt(0);
        if (c < 0x80) out.push(c);
        else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
        else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
        else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      }
    }
    const bytes = Uint8Array.from(out);
    return Object.assign(bytes, { lost });
  }

  /** Bytes to text, or null when the bytes are not valid text in that encoding. */
  function fromBytes(bytes, enc = 'utf-8') {
    const b = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
    if (enc === 'utf-16le') {
      if (b.length % 2) return null;
      let s = '';
      for (let i = 0; i < b.length; i += 2) s += String.fromCharCode(b[i] | (b[i + 1] << 8));
      return s;
    }
    if (enc === 'latin1') return Array.from(b, (x) => String.fromCharCode(x)).join('');
    if (enc === 'windows-1252') {
      let s = '';
      for (const x of b) {
        if (x >= 0x80 && x < 0xa0) { const c = W1252[x - 0x80]; if (c == null) return null; s += String.fromCharCode(c); } else s += String.fromCharCode(x);
      }
      return s;
    }
    let s = '';
    for (let i = 0; i < b.length;) {
      const x = b[i];
      const need = x < 0x80 ? 0 : x >= 0xc2 && x < 0xe0 ? 1 : x >= 0xe0 && x < 0xf0 ? 2 : x >= 0xf0 && x < 0xf5 ? 3 : -1;
      if (need < 0 || i + need >= b.length + (need ? 0 : 1)) return null;
      let c = need === 0 ? x : x & (0x3f >> need);
      for (let k = 1; k <= need; k++) { const y = b[i + k]; if ((y & 0xc0) !== 0x80) return null; c = (c << 6) | (y & 63); }
      if ((need === 2 && (c < 0x800 || (c >= 0xd800 && c < 0xe000))) || (need === 3 && (c < 0x10000 || c > 0x10ffff))) return null;
      s += String.fromCodePoint(c);
      i += need + 1;
    }
    return s;
  }

  /** Bytes to Base64. `line` wraps the output (CRLF for MIME, LF otherwise); 0 keeps one line. */
  function encode(bytes, { variant = 'standard', pad, line } = {}) {
    const v = variantOf(variant);
    const A = alphabet(v.id);
    const usePad = pad === undefined ? v.pad : !!pad;
    const L = line === undefined ? v.line : Math.max(0, Number(line) || 0);
    const b = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
    let s = '';
    for (let i = 0; i < b.length; i += 3) {
      const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
      s += A[(n >> 18) & 63] + A[(n >> 12) & 63];
      s += i + 1 < b.length ? A[(n >> 6) & 63] : usePad ? '=' : '';
      s += i + 2 < b.length ? A[n & 63] : usePad ? '=' : '';
    }
    return L ? wrap(s, L, v.id === 'mime' ? '\r\n' : '\n') : s;
  }
  function wrap(s, L, nl = '\n') {
    const parts = [];
    for (let i = 0; i < s.length; i += L) parts.push(s.slice(i, i + L));
    return parts.join(nl);
  }

  /**
   * Base64 to bytes. Strict stops at the first character outside the variant's alphabet and
   * names its offset (line breaks are allowed in MIME, and in any variant when not strict);
   * lenient skips such characters and counts them.
   * @returns {{bytes: Uint8Array, error: string, offset: number, skipped: number}}
   */
  function decode(text, { variant = 'standard', strict = true, pad } = {}) {
    const v = variantOf(variant);
    const A = alphabet(v.id);
    const s = String(text);
    const usePad = pad === undefined ? v.pad : !!pad;
    const vals = [];
    let skipped = 0;
    let padAt = -1;
    let body = 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '\r' || ch === '\n' || (v.id === 'mime' && /\s/.test(ch))) continue;
      if (ch === '=') {
        if (padAt < 0) padAt = i;
        body++;
        continue;
      }
      let k = A.indexOf(ch);
      if (k < 0 && !strict) k = (v.id === 'url' ? STD : URL).indexOf(ch); // lenient reads the other alphabet too
      if (k < 0 || (padAt >= 0 && strict)) {
        if (strict) return fail(padAt >= 0 && k >= 0 ? `Strict decoding stopped: "${ch}" at offset ${i} comes after padding.` : `Strict decoding stopped: invalid character "${show(ch)}" at offset ${i}. Switch to lenient to skip it.`, i, skipped);
        skipped++;
        continue;
      }
      vals.push(k);
      body++;
    }
    if (strict) {
      if (vals.length % 4 === 1) return fail(`Strict decoding stopped: ${vals.length} characters leave one character over, which cannot hold a byte.`, s.length, skipped);
      if (usePad && body % 4 !== 0) return fail(`Strict decoding stopped: length ${body} is not a multiple of 4 and padding is required.`, s.length, skipped);
    }
    const out = [];
    for (let i = 0; i + 1 < vals.length; i += 4) {
      const n = (vals[i] << 18) | (vals[i + 1] << 12) | ((vals[i + 2] ?? 0) << 6) | (vals[i + 3] ?? 0);
      out.push((n >> 16) & 255);
      if (i + 2 < vals.length) out.push((n >> 8) & 255);
      if (i + 3 < vals.length) out.push(n & 255);
    }
    return { bytes: Uint8Array.from(out), error: '', offset: -1, skipped };
  }
  const show = (ch) => (/[\x00-\x1f\x7f]/.test(ch) ? `U+${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}` : ch);
  const fail = (error, offset, skipped) => ({ bytes: new Uint8Array(0), error, offset, skipped });

  /** A data: URL from Base64 text (line breaks removed). */
  function dataUrl(b64, mime = 'text/plain;charset=utf-8') {
    return `data:${mime};base64,${String(b64).replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/')}`;
  }

  /** Where a file's result goes: beside it, and never over a file that is already there. */
  function outputName(name, mode, exists) {
    const base = mode === 'encode' ? `${name}.base64.txt` : name.replace(/\.(base64|b64)(\.txt)?$|\.txt$/i, '') || `${name}.decoded`;
    const fixed = mode === 'decode' && base === name ? `${name}.decoded` : base;
    if (!exists(fixed)) return fixed;
    const m = /^(.*?)(\.[^./\\]+)?$/.exec(fixed);
    for (let n = 2; n < 10000; n++) { const c = `${m[1]} (${n})${m[2] || ''}`; if (!exists(c)) return c; }
    throw new Error('No free name is left beside this file.');
  }

  return { VARIANTS, ENCODINGS, variantOf, toBytes, fromBytes, encode, decode, wrap, dataUrl, outputName };
});
