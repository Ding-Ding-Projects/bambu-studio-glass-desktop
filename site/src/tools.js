// Tools page: Base64 and one-time codes. Everything runs in the browser.
// Nothing in this file loads from or sends to another machine; the build checks that.
// The functions in the first half have no page in them and are tested under Node.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BSGTools = api;
  if (typeof document !== 'undefined') api.start();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** An error a person can act on. offset is the position in the input, counted from 0, or -1. */
  class ToolError extends Error {
    constructor(message, offset = -1) { super(message); this.name = 'ToolError'; this.offset = offset; }
  }

  // ------------------------------------------------------------------ small byte helpers
  const ascii = (bytes) => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
    return s;
  };
  const concat = (parts) => {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  };
  const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

  // ------------------------------------------------------------------ Base64 (RFC 4648, and RFC 2045 for MIME)
  const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const URLSAFE = STD.slice(0, 62) + '-_';
  const LINE = 76;

  /** variant: std, url or mime. MIME always pads and always breaks lines. */
  function normalise(o = {}) {
    const variant = ['std', 'url', 'mime'].includes(o.variant) ? o.variant : 'std';
    const mime = variant === 'mime';
    return { variant, pad: mime ? true : o.pad !== false, wrap: mime ? true : Boolean(o.wrap), strict: o.strict !== false };
  }

  /** Encodes in pieces: push() any number of byte arrays, then end(). Both return ASCII bytes. */
  function makeEncoder(options) {
    const o = normalise(options);
    const abc = Uint8Array.from(o.variant === 'url' ? URLSAFE : STD, (c) => c.charCodeAt(0));
    let keep = new Uint8Array(0);
    let col = 0;
    const emit = (src, len, last) => {
      const chars = Math.ceil(len / 3) * 4;
      const out = new Uint8Array(chars + (o.wrap ? 2 * (Math.floor((col + chars) / LINE) + 1) : 0));
      let w = 0;
      const put = (c) => {
        if (o.wrap && col === LINE) { out[w++] = 13; out[w++] = 10; col = 0; }
        out[w++] = c;
        col++;
      };
      let i = 0;
      for (; i + 2 < len; i += 3) {
        const n = (src[i] << 16) | (src[i + 1] << 8) | src[i + 2];
        put(abc[n >> 18]); put(abc[(n >> 12) & 63]); put(abc[(n >> 6) & 63]); put(abc[n & 63]);
      }
      if (last && i < len) {
        const two = i + 1 < len;
        const n = (src[i] << 16) | (two ? src[i + 1] << 8 : 0);
        put(abc[n >> 18]); put(abc[(n >> 12) & 63]);
        if (two) put(abc[(n >> 6) & 63]); else if (o.pad) put(61);
        if (o.pad) put(61);
      }
      return out.subarray(0, w);
    };
    return {
      push(bytes) {
        let src = bytes;
        if (keep.length) { src = new Uint8Array(keep.length + bytes.length); src.set(keep); src.set(bytes, keep.length); }
        const full = src.length - (src.length % 3);
        keep = src.slice(full);
        return emit(src, full, false);
      },
      end() {
        const out = emit(keep, keep.length, true);
        keep = new Uint8Array(0);
        return out;
      },
    };
  }
  function encode(bytes, options) {
    const e = makeEncoder(options);
    return ascii(concat([e.push(bytes), e.end()]));
  }

  const charName = (c) => (c === 10 || c === 13 ? 'A line break' : c === 32 ? 'A space' : c === 9 ? 'A tab' : c < 32 || c > 126 ? `The character with code ${c}` : `The character ${String.fromCharCode(c)}`);

  /**
   * Decodes in pieces: push() strings or ASCII byte arrays, then end(). Both return bytes.
   * Strict accepts only the chosen form and throws a ToolError that carries the position.
   * Lenient skips what does not belong, takes both alphabets, and counts what it skipped.
   */
  function makeDecoder(options) {
    const o = normalise(options);
    const table = new Int8Array(128).fill(-1);
    const own = o.variant === 'url' ? URLSAFE : STD;
    for (let i = 0; i < 64; i++) table[own.charCodeAt(i)] = i;
    if (!o.strict) { table[43] = 62; table[45] = 62; table[47] = 63; table[95] = 63; }
    let pos = 0;      // position of the next character in the whole input
    let acc = 0;      // bits collected for the current group of four
    let have = 0;     // characters collected for the current group
    let pads = 0;     // = signs seen after the current group
    let gap = -1;     // position of white space that is only allowed at the very end
    let gapChar = 0;
    let lastAt = -1;  // position of the last alphabet character
    let skipped = 0;
    const other = o.variant === 'url' ? 'the URL-safe alphabet uses - and _' : 'this alphabet uses + and /';
    return {
      get skipped() { return skipped; },
      push(input) {
        const text = typeof input === 'string';
        const n = input.length;
        const out = new Uint8Array(Math.ceil(((n + have) * 3) / 4) + 3);
        let w = 0;
        for (let i = 0; i < n; i++, pos++) {
          const c = text ? input.charCodeAt(i) : input[i];
          const white = c === 10 || c === 13 || c === 32 || c === 9;
          if (white) {
            if (o.strict && !(o.wrap && (c === 10 || c === 13)) && gap < 0) { gap = pos; gapChar = c; }
            continue;
          }
          if (o.strict && gap >= 0) {
            throw new ToolError(`${charName(gapChar)} sits inside the text.${o.wrap ? '' : ' If the text is wrapped into lines, switch on "Break lines at 76".'}`, gap);
          }
          if (c === 61) {
            if (!o.strict) {
              if (have === 2) out[w++] = acc >> 4;
              else if (have === 3) { out[w++] = (acc >> 10) & 255; out[w++] = (acc >> 2) & 255; }
              else if (have === 1) skipped++;
              acc = 0; have = 0;
              continue;
            }
            if (!o.pad) throw new ToolError('There is = padding here, but "Padding with =" is switched off.', pos);
            if (have === 0) throw new ToolError('There is = padding here with nothing to pad.', pos);
            if (have === 1) throw new ToolError('One character stands alone before the = padding. Base64 comes in groups of four.', pos);
            if (++pads > 4 - have) throw new ToolError('There is one = too many.', pos);
            continue;
          }
          const v = c < 128 ? table[c] : -1;
          if (v < 0) {
            if (!o.strict) { skipped++; continue; }
            const swapped = c === 43 || c === 47 || c === 45 || c === 95;
            throw new ToolError(`${charName(c)} does not belong in Base64${swapped ? `: ${other}` : ''}.`, pos);
          }
          if (pads) throw new ToolError(`${charName(c)} comes after the = padding, which has to be the end.`, pos);
          acc = (acc << 6) | v;
          lastAt = pos;
          if (++have === 4) {
            out[w++] = (acc >> 16) & 255; out[w++] = (acc >> 8) & 255; out[w++] = acc & 255;
            acc = 0; have = 0;
          }
        }
        return out.subarray(0, w);
      },
      end() {
        if (have === 0) return new Uint8Array(0);
        if (have === 1) {
          if (o.strict) throw new ToolError('One character is left over at the end. Base64 comes in groups of four, so the text may be cut off.', lastAt);
          skipped++;
          return new Uint8Array(0);
        }
        if (o.strict) {
          if (o.pad && pads !== 4 - have) throw new ToolError(pads ? 'The = padding at the end is one short.' : 'The text ends without its = padding. Switch off "Padding with =" if it was left out on purpose.', pos);
          if ((have === 2 && acc & 15) || (have === 3 && acc & 3)) throw new ToolError('The last character carries bits that should be zero, so the text may be cut off or changed.', lastAt);
        }
        const out = have === 2 ? Uint8Array.of(acc >> 4) : Uint8Array.of((acc >> 10) & 255, (acc >> 2) & 255);
        acc = 0; have = 0;
        return out;
      },
    };
  }
  function decode(text, options) {
    const d = makeDecoder(options);
    return concat([d.push(text), d.end()]);
  }

  // ------------------------------------------------------------------ text encodings
  const ENCODINGS = { 'utf-8': 'UTF-8', 'utf-16le': 'UTF-16 LE', latin1: 'Latin-1' };
  function textToBytes(text, enc = 'utf-8') {
    if (enc === 'utf-16le') {
      const out = new Uint8Array(text.length * 2);
      for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); out[2 * i] = c & 255; out[2 * i + 1] = c >> 8; }
      return out;
    }
    if (enc === 'latin1') {
      const out = new Uint8Array(text.length);
      for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        if (c > 255) throw new ToolError(`${String.fromCodePoint(text.codePointAt(i))} does not exist in Latin-1. Pick UTF-8 to keep it.`, i);
        out[i] = c;
      }
      return out;
    }
    return new TextEncoder().encode(text);
  }
  function bytesToText(bytes, enc = 'utf-8') {
    if (enc === 'latin1') return ascii(bytes);
    if (enc === 'utf-16le' && bytes.length % 2) throw new ToolError('UTF-16 text has an even number of bytes, and this has an odd number.');
    try { return new TextDecoder(enc, { fatal: true, ignoreBOM: true }).decode(bytes); }
    catch { throw new ToolError(`These bytes are not valid ${ENCODINGS[enc] || enc} text.`); }
  }
  const looksLikeText = (s) => !/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(s);

  // ------------------------------------------------------------------ data: addresses (RFC 2397)
  function buildDataUrl(base64, mime) { return `data:${mime || 'application/octet-stream'};base64,${base64}`; }
  /** Splits a data: address. body is the part after the comma and bodyOffset is where it starts. */
  function parseDataUrl(text) {
    const m = /^\s*data:([^,]*),/i.exec(text);
    if (!m) throw new ToolError('A data: address starts with data: and has a comma before its content.', 0);
    const parts = m[1].split(';').map((s) => s.trim());
    const base64 = parts.length > 0 && parts[parts.length - 1].toLowerCase() === 'base64';
    if (base64) parts.pop();
    const charset = (parts.find((p) => /^charset=/i.test(p)) || '').slice(8);
    return { mime: parts[0] || 'text/plain', charset, base64, body: text.slice(m[0].length), bodyOffset: m[0].length };
  }
  /** The bytes of a data: address body that is not Base64: %XX is one byte, the rest is UTF-8. */
  function percentDecode(body) {
    const out = [];
    const enc = new TextEncoder();
    for (let i = 0; i < body.length; i++) {
      if (body[i] === '%') {
        const pair = body.slice(i + 1, i + 3);
        if (!/^[0-9a-f]{2}$/i.test(pair)) throw new ToolError('A % sign has to be followed by two hexadecimal digits.', i);
        out.push(parseInt(pair, 16));
        i += 2;
      } else if (body.charCodeAt(i) < 128) out.push(body.charCodeAt(i));
      else { const cp = String.fromCodePoint(body.codePointAt(i)); out.push(...enc.encode(cp)); i += cp.length - 1; }
    }
    return Uint8Array.from(out);
  }

  // ------------------------------------------------------------------ SHA-256 (FIPS 180-4), in pieces
  const PRIMES = [];
  for (let n = 2; PRIMES.length < 64; n++) if (PRIMES.every((p) => n % p)) PRIMES.push(n);
  const frac = (x) => Math.floor((x - Math.floor(x)) * 4294967296);
  const SHA_K = Uint32Array.from(PRIMES, (p) => frac(Math.cbrt(p)));
  const SHA_H = Uint32Array.from(PRIMES.slice(0, 8), (p) => frac(Math.sqrt(p)));
  function makeSha256() {
    const h = Uint32Array.from(SHA_H);
    const w = new Uint32Array(64);
    const block = new Uint8Array(64);
    let fill = 0;
    let total = 0;
    const round = (buf, at) => {
      for (let i = 0; i < 16; i++) w[i] = (buf[at + 4 * i] << 24) | (buf[at + 4 * i + 1] << 16) | (buf[at + 4 * i + 2] << 8) | buf[at + 4 * i + 3];
      for (let i = 16; i < 64; i++) {
        const a = w[i - 15], b = w[i - 2];
        const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
        const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], k = h[7];
      for (let i = 0; i < 64; i++) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const t1 = (k + S1 + ((e & f) ^ (~e & g)) + SHA_K[i] + w[i]) | 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += k;
    };
    const self = {
      update(bytes) {
        total += bytes.length;
        let i = 0;
        if (fill) {
          while (i < bytes.length && fill < 64) block[fill++] = bytes[i++];
          if (fill < 64) return self;
          round(block, 0);
          fill = 0;
        }
        for (; i + 64 <= bytes.length; i += 64) round(bytes, i);
        while (i < bytes.length) block[fill++] = bytes[i++];
        return self;
      },
      /** The digest as 64 hexadecimal digits. Call it once, at the end. */
      hex() {
        const bitsHigh = Math.floor(total / 536870912);
        const bitsLow = (total * 8) >>> 0;
        block[fill++] = 128;
        if (fill > 56) { block.fill(0, fill); round(block, 0); fill = 0; }
        block.fill(0, fill);
        for (let i = 0; i < 4; i++) { block[56 + i] = (bitsHigh >>> (24 - 8 * i)) & 255; block[60 + i] = (bitsLow >>> (24 - 8 * i)) & 255; }
        round(block, 0);
        return Array.from(h, (x) => x.toString(16).padStart(8, '0')).join('');
      },
    };
    return self;
  }
  const sha256 = (bytes) => makeSha256().update(bytes).hex();

  // ------------------------------------------------------------------ what a file is, from its first bytes
  const MAGIC = [
    ['image/png', 'png', 'PNG picture', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
    ['image/jpeg', 'jpg', 'JPEG picture', [0xff, 0xd8, 0xff]],
    ['image/gif', 'gif', 'GIF picture', [0x47, 0x49, 0x46, 0x38]],
    ['image/webp', 'webp', 'WebP picture', [0x52, 0x49, 0x46, 0x46], [8, [0x57, 0x45, 0x42, 0x50]]],
    ['audio/wav', 'wav', 'WAV sound', [0x52, 0x49, 0x46, 0x46], [8, [0x57, 0x41, 0x56, 0x45]]],
    ['image/bmp', 'bmp', 'BMP picture', [0x42, 0x4d], [6, [0, 0, 0, 0]]],
    ['application/pdf', 'pdf', 'PDF document', [0x25, 0x50, 0x44, 0x46, 0x2d]],
    ['application/zip', 'zip', 'ZIP archive (3MF and Office files are ZIP archives too)', [0x50, 0x4b, 0x03, 0x04]],
    ['application/gzip', 'gz', 'GZIP archive', [0x1f, 0x8b, 0x08]],
    ['application/x-7z-compressed', '7z', '7z archive', [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]],
    ['font/woff2', 'woff2', 'WOFF2 font', [0x77, 0x4f, 0x46, 0x32]],
    ['font/woff', 'woff', 'WOFF font', [0x77, 0x4f, 0x46, 0x46]],
    ['audio/mpeg', 'mp3', 'MP3 sound', [0x49, 0x44, 0x33]],
    ['audio/ogg', 'ogg', 'OGG sound', [0x4f, 0x67, 0x67, 0x53]],
    ['video/mp4', 'mp4', 'MP4 video', [], [4, [0x66, 0x74, 0x79, 0x70]]],
  ];
  const PICTURES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp'];
  /** The type the first bytes prove, or null when they prove none. The name of the file is never used. */
  function sniff(bytes) {
    const has = (sig, at = 0) => sig.every((b, i) => bytes[at + i] === b);
    for (const [mime, ext, label, lead, more] of MAGIC) {
      if (bytes.length >= lead.length && has(lead) && (!more || has(more[1], more[0])) && (lead.length || more)) return { mime, ext, label, picture: PICTURES.includes(mime) };
    }
    return null;
  }

  // ------------------------------------------------------------------ one-time codes (RFC 4226 and RFC 6238)
  const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  /** Base32 (RFC 4648) to bytes. Spaces and hyphens between groups are fine, and so is lower case. */
  function base32Decode(text) {
    const out = [];
    let acc = 0, bits = 0, seen = 0, padAt = -1;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (/[\s-]/.test(ch)) continue;
      if (ch === '=') { if (padAt < 0) padAt = i; continue; }
      if (padAt >= 0) throw new ToolError('A character comes after the = padding, which has to be the end.', i);
      const v = B32.indexOf(ch.toUpperCase());
      if (v < 0) throw new ToolError(`${ch} is not a base32 character. Base32 uses the letters A to Z and the digits 2 to 7.`, i);
      acc = (acc << 5) | v;
      bits += 5;
      seen++;
      if (bits >= 8) { bits -= 8; out.push((acc >> bits) & 255); acc &= (1 << bits) - 1; }
    }
    if (!seen) throw new ToolError('The secret is empty.', 0);
    if ([1, 3, 6].includes(seen % 8)) throw new ToolError('The secret is cut off: this many characters cannot be base32.', text.length);
    return Uint8Array.from(out);
  }

  const ALGORITHMS = { SHA1: 'SHA-1', SHA256: 'SHA-256', SHA512: 'SHA-512' };
  const subtleOf = () => (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle) || null;
  /** The counter-based code of RFC 4226. secret is bytes; the result is a string of digits. */
  async function hotp(secret, counter, digits = 6, algorithm = 'SHA1') {
    const subtle = subtleOf();
    if (!subtle) throw new ToolError('This browser offers no cryptography on this page, so codes cannot be worked out.');
    if (!ALGORITHMS[algorithm]) throw new ToolError(`${algorithm} is not an algorithm this tool knows.`);
    const key = await subtle.importKey('raw', secret, { name: 'HMAC', hash: ALGORITHMS[algorithm] }, false, ['sign']);
    const msg = new Uint8Array(8);
    let c = counter;
    for (let i = 7; i >= 0; i--) { msg[i] = c % 256; c = Math.floor(c / 256); }
    const mac = new Uint8Array(await subtle.sign('HMAC', key, msg));
    const at = mac[mac.length - 1] & 15;
    const bin = (mac[at] & 127) * 16777216 + (mac[at + 1] << 16) + (mac[at + 2] << 8) + mac[at + 3];
    return String(bin % 10 ** digits).padStart(digits, '0');
  }
  /** The time-based code of RFC 6238 for a moment given in seconds since 1970. */
  const totp = (secret, unixSeconds, { digits = 6, period = 30, algorithm = 'SHA1' } = {}) => hotp(secret, Math.floor(unixSeconds / period), digits, algorithm);

  /** Reads an otpauth:// setup address. Only time-based accounts are supported. */
  function parseOtpAuth(text) {
    const m = /^\s*otpauth:\/\/([a-z]+)\/([^?#]*)(?:\?([^#]*))?/i.exec(text);
    if (!m) throw new ToolError('A setup address starts with otpauth://totp/', 0);
    const kind = m[1].toLowerCase();
    if (kind === 'hotp') throw new ToolError('This is a counter-based account (hotp). Only time-based accounts (totp) work here.', 10);
    if (kind !== 'totp') throw new ToolError(`${m[1]} is not a kind of account this tool knows.`, 10);
    let label = m[2];
    try { label = decodeURIComponent(m[2]); } catch { /* keep it as typed */ }
    const q = new URLSearchParams(m[3] || '');
    const secret = (q.get('secret') || '').trim();
    if (!secret) throw new ToolError('The address has no secret= part.');
    let issuer = (q.get('issuer') || '').trim();
    let account = label.trim();
    const colon = label.indexOf(':');
    if (colon >= 0) { if (!issuer) issuer = label.slice(0, colon).trim(); account = label.slice(colon + 1).trim(); }
    const algorithm = (q.get('algorithm') || 'SHA1').toUpperCase().replace('-', '');
    if (!ALGORITHMS[algorithm]) throw new ToolError(`The address asks for ${q.get('algorithm')}. This tool knows SHA-1, SHA-256 and SHA-512.`);
    const digits = Number(q.get('digits') || 6);
    if (![6, 7, 8].includes(digits)) throw new ToolError('The address asks for a code length other than 6, 7 or 8 digits.');
    const period = Number(q.get('period') || 30);
    if (!Number.isInteger(period) || period < 1 || period > 3600) throw new ToolError('The address asks for a period that is not a whole number of seconds from 1 to 3600.');
    return { issuer, account, secret, algorithm, digits, period };
  }
  const groupCode = (code) => { const cut = Math.floor(code.length / 2); return code.slice(0, cut) + ' ' + code.slice(cut); };
  const kindLine = (a) => `${ALGORITHMS[a.algorithm]}, ${a.digits} digits, every ${a.period} second${a.period === 1 ? '' : 's'}`;

  /** The public test secret of RFC 6238 for SHA-1, in base32. It protects nothing. */
  const TEST_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

  /** Bytes to base32 (RFC 4648) without padding, the way setup addresses carry it. */
  function base32Encode(bytes) {
    let out = '', acc = 0, bits = 0;
    for (const b of bytes) {
      acc = (acc << 8) | b; bits += 8;
      while (bits >= 5) { bits -= 5; out += B32[(acc >> bits) & 31]; }
      acc &= (1 << bits) - 1;
    }
    if (bits) out += B32[(acc << (5 - bits)) & 31];
    return out;
  }
  /** A new random secret of 20 bytes, the usual length for SHA-1. */
  function newSecret(length = 20) {
    const c = typeof globalThis !== 'undefined' && globalThis.crypto;
    if (!c || !c.getRandomValues) throw new ToolError('This browser offers no random numbers on this page, so it cannot make a secret.');
    return c.getRandomValues(new Uint8Array(length));
  }
  /** The otpauth:// setup address of an account, for a QR code a phone can scan. */
  function otpAuthUrl(a) {
    const label = a.issuer && a.name.indexOf(':') < 0 && a.name !== a.issuer ? `${a.issuer}:${a.name}` : a.name;
    const q = new URLSearchParams({ secret: base32Encode(a.secret) });
    if (a.issuer) q.set('issuer', a.issuer);
    if (a.algorithm !== 'SHA1') q.set('algorithm', a.algorithm);
    if (a.digits !== 6) q.set('digits', String(a.digits));
    if (a.period !== 30) q.set('period', String(a.period));
    return `otpauth://totp/${encodeURIComponent(label).replace(/%3A/gi, ':')}?${q}`;
  }
  /**
   * Checks a code typed back against an account. The code of the step before and after counts too,
   * so a phone clock a little off still works. Returns -1, 0 or 1 for the step that matched, or null.
   */
  async function checkCode(a, typed, unixSeconds) {
    const code = String(typed || '').replace(/[\s-]/g, '');
    if (!/^\d+$/.test(code)) throw new ToolError('Type only the digits of the code.');
    if (code.length !== a.digits) throw new ToolError(`This account makes codes of ${a.digits} digits, and ${code.length} ${code.length === 1 ? 'was' : 'were'} typed.`);
    const step = Math.floor(unixSeconds / a.period);
    for (const d of [0, -1, 1]) if ((await hotp(a.secret, step + d, a.digits, a.algorithm)) === code) return d;
    return null;
  }

  // Accounts kept in this browser are sealed with a passphrase: PBKDF2 with SHA-256 makes the key,
  // AES-GCM seals the list. Other pages under the same github.io address share this storage, so a
  // plain copy of the secrets would be readable by them.
  const VAULT_ROUNDS = 600000;
  const b64 = (u8) => encode(u8);
  const unb64 = (s) => decode(s);
  async function vaultKey(pass, salt, rounds) {
    const subtle = subtleOf();
    if (!subtle) throw new ToolError('This browser offers no cryptography on this page, so accounts cannot be kept locked.');
    const base = await subtle.importKey('raw', textToBytes(pass, 'utf-8'), 'PBKDF2', false, ['deriveKey']);
    return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  const passProblem = (pass) => (String(pass || '').length < 8 ? 'Use a passphrase of at least 8 characters.' : '');
  /** Seals the accounts with a passphrase. The result holds no secret in the clear. */
  async function sealVault(accounts, pass, { rounds = VAULT_ROUNDS } = {}) {
    const problem = passProblem(pass);
    if (problem) throw new ToolError(problem);
    const salt = newSecret(16), iv = newSecret(12);
    const key = await vaultKey(pass, salt, rounds);
    const plain = JSON.stringify(accounts.map((a) => ({ name: a.name, issuer: a.issuer || '', secret: base32Encode(a.secret), algorithm: a.algorithm, digits: a.digits, period: a.period })));
    const sealed = new Uint8Array(await subtleOf().encrypt({ name: 'AES-GCM', iv }, key, textToBytes(plain, 'utf-8')));
    return { schema: 'bsg-otp-vault/1', kdf: 'PBKDF2-SHA-256', rounds, cipher: 'AES-256-GCM', salt: b64(salt), iv: b64(iv), data: b64(sealed) };
  }
  /** Opens a sealed list. A wrong passphrase or a changed record throws, and nothing is half read. */
  async function openVault(rec, pass) {
    if (!rec || rec.schema !== 'bsg-otp-vault/1' || rec.cipher !== 'AES-256-GCM' || !Number.isInteger(rec.rounds) || rec.rounds < 100000) throw new ToolError('The kept accounts are not in a form this page can read.');
    const key = await vaultKey(pass, unb64(rec.salt), rec.rounds);
    let plain;
    try { plain = new Uint8Array(await subtleOf().decrypt({ name: 'AES-GCM', iv: unb64(rec.iv) }, key, unb64(rec.data))); }
    catch { throw new ToolError('That passphrase does not open the kept accounts. Nothing was changed.'); }
    const rows = JSON.parse(bytesToText(plain, 'utf-8'));
    if (!Array.isArray(rows)) throw new ToolError('The kept accounts are not in a form this page can read.');
    return rows.map((r) => ({ name: String(r.name), issuer: String(r.issuer || ''), secret: base32Decode(r.secret), algorithm: ALGORITHMS[r.algorithm] ? r.algorithm : 'SHA1', digits: [6, 7, 8].includes(r.digits) ? r.digits : 6, period: Number.isInteger(r.period) && r.period > 0 && r.period <= 3600 ? r.period : 30 }));
  }

  /** Runs published test values in this very browser. Returns what passed and what did not. */
  async function selfCheck() {
    const seed = (n) => Uint8Array.from({ length: n }, (_, i) => 49 + (i % 10) - (i % 10 === 9 ? 10 : 0));
    const rows = [
      ['SHA-256 of abc', async () => sha256(textToBytes('abc')) === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
      ['Base64 of foobar', async () => encode(textToBytes('foobar')) === 'Zm9vYmFy' && ascii(decode('Zm9vYg==')) === 'foob'],
      ['Base32 of the test secret', async () => ascii(base32Decode(TEST_SECRET)) === '12345678901234567890'],
      ['RFC 4226, count 0', async () => (await hotp(seed(20), 0)) === '755224'],
      ['RFC 4226, count 9', async () => (await hotp(seed(20), 9)) === '520489'],
      ['RFC 6238, SHA-1, second 59', async () => (await totp(seed(20), 59, { digits: 8 })) === '94287082'],
      ['RFC 6238, SHA-256, second 59', async () => (await totp(seed(32), 59, { digits: 8, algorithm: 'SHA256' })) === '46119246'],
      ['RFC 6238, SHA-512, second 59', async () => (await totp(seed(64), 59, { digits: 8, algorithm: 'SHA512' })) === '90693936'],
      ['RFC 6238, SHA-1, second 1111111109', async () => (await totp(seed(20), 1111111109, { digits: 8 })) === '07081804'],
    ];
    const failed = [];
    for (const [name, run] of rows) {
      let ok = false;
      try { ok = await run(); } catch { ok = false; }
      if (!ok) failed.push(name);
    }
    return { total: rows.length, passed: rows.length - failed.length, failed };
  }

  // ================================================================== the page
  const SHOW = 200000;          // characters of a long result the page shows; the rest is in the saved file
  const CHUNK = 3 * 512 * 1024; // bytes read from a file at a time
  const sizeWord = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(n >= 10485760 ? 0 : 1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} byte${n === 1 ? '' : 's'}`);
  const num = (n) => n.toLocaleString('en-GB');

  function start() {
    const B = window.BSG;
    const page = document.querySelector('[data-tools]');
    if (!B || !page) return;
    const { $, $$, icon, esc, toast } = B;

    // ---------- which tool shows
    const tabs = $$('[data-tabs] button');
    const panels = $$('[data-tool]', page);
    const showTool = (id, push) => {
      const known = panels.some((p) => p.dataset.tool === id) ? id : panels[0].dataset.tool;
      for (const t of tabs) t.setAttribute('aria-pressed', String(t.dataset.value === known));
      for (const p of panels) p.hidden = p.dataset.tool !== known;
      if (push) history.replaceState(null, '', '#' + known);
    };
    for (const t of tabs) t.addEventListener('click', () => showTool(t.dataset.value, true));
    window.addEventListener('hashchange', () => showTool(location.hash.slice(1), false));
    showTool(location.hash.slice(1), false);

    const download = (blob, name) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    };
    // ================================================================ Save folder
    // Where every Save on this page goes: the Downloads folder, or a folder chosen with the
    // browser's own folder picker. The choice is kept with Settings, Where your data lives
    // (src/profile.js); nothing is written anywhere else, and a file of the same name is never overwritten.
    const SD = window.BSG_SAVEDIR;
    let saveDir = null;
    const saveBox = document.querySelector('[data-saveto]');
    const drawSaveTo = () => {
      if (!saveBox) return;
      const can = !!(SD && SD.canPick(window));
      $('[data-saveto-name]', saveBox).textContent = saveDir ? saveDir.name : 'your Downloads folder';
      $('[data-saveto-note]', saveBox).textContent = saveDir
        ? 'Every Save on the Tools pages writes into this folder until you press Use Downloads, here or in Settings. A file of the same name is kept, and the new one gets a number.'
        : can ? 'Every Save on this page goes to the browser\'s Downloads folder. Choose a folder to save there instead.'
          : 'This browser has no folder picker, so every Save goes to its Downloads folder. Chrome and Edge can choose a folder.';
      $('[data-saveto-pick]', saveBox).hidden = !can;
      $('[data-saveto-reset]', saveBox).hidden = !saveDir;
      saveBox.classList.toggle('chosen', !!saveDir);
    };
    const PF = window.BSG_PROFILE;
    const saveBlob = async (blob, name) => {
      if (!saveDir && PF) { saveDir = await PF.saveFolder(true).catch(() => null); drawSaveTo(); }
      if (!saveDir) { download(blob, name); return; }
      try {
        const out = await SD.write(saveDir, name, blob);
        toast(`Saved ${out} in ${saveDir.name}.`);
      } catch (e) {
        toast(`${saveDir.name} could not be written to, so ${name} went to Downloads.`);
        download(blob, name);
      }
    };
    if (saveBox) {
      $('[data-saveto-pick]', saveBox).addEventListener('click', async () => {
        try {
          saveDir = await window.showDirectoryPicker({ id: 'bsg-save', mode: 'readwrite', startIn: 'downloads' });
          PF?.setSaveFolder(saveDir);
          drawSaveTo();
          toast(`Files now save to ${saveDir.name}.`);
          if (B.moving()) { saveBox.classList.remove('land'); void saveBox.offsetWidth; saveBox.classList.add('land'); }
        } catch (e) {
          if (e && e.name !== 'AbortError') toast('That folder cannot be used. Files still go to Downloads.');
        }
      });
      $('[data-saveto-reset]', saveBox).addEventListener('click', () => { saveDir = null; PF?.setSaveFolder(null); drawSaveTo(); toast('Files save to Downloads again.'); });
      drawSaveTo();
      // A folder chosen on an earlier visit, if the browser still allows it without asking.
      PF?.saveFolder(false).then((h) => { if (h && !saveDir) { saveDir = h; drawSaveTo(); } }).catch(() => {});
    }
    const copyText = async (text, done) => {
      try { await navigator.clipboard.writeText(text); toast(done); }
      catch { toast('Copying is blocked here. Select the text and copy it by hand.'); }
    };
    const setChip = (chip, cls, iconHtml, text) => { chip.className = 'chip ' + cls; chip.innerHTML = iconHtml + `<span>${esc(text)}</span>`; };
    const wireSwitch = (b, onChange) => b.addEventListener('click', () => {
      if (b.getAttribute('aria-disabled') === 'true') return;
      const on = b.getAttribute('aria-checked') !== 'true';
      b.setAttribute('aria-checked', String(on));
      onChange(on);
    });

    const base64Api = wireBase64($('[data-tool=base64]', page));
    wireConverter($('[data-tool=converter]', page), base64Api);
    wireCodes($('[data-tool=authenticator]', page));
    wireTypes($('[data-tool=types]', page));
    wireDraw($('[data-tool=draw]', page));
    wireWebapp($('[data-tool=webapp]', page));
    wireRequests($('[data-tool=requests]', page));
    wireInstaller($('[data-tool=installer]', page));
    wireModels($('[data-tool=models]', page));
    wireBuild($('[data-tool=build]', page));
    wireDeps($('[data-tool=deps]', page));
    wireIcon($('[data-tool=icon]', page));
    wireAlarms($('[data-tool=alarms]', page));
    wireDiscord($('[data-tool=discord]', page));
    wireDisplay($('[data-tool=display]', page));
    wireWorkflows($('[data-tool=workflows]', page));

    // ================================================================ Workflows
    // What a push, a run by hand or a finished release starts on the build machines, read from the
    // repository's workflow files when the site was built. Nothing here starts a run.
    function wireWorkflows(panel) {
      const W = window.BSG_WORKFLOWS;
      if (!panel || !W) return;
      const el = (k) => $(`[data-wf="${k}"]`, panel);
      let data = { workflows: [], deps: [] };
      try { data = JSON.parse(($('#wf-data', panel) || {}).textContent || '{}'); } catch { data = { workflows: [], deps: [] }; }
      const hand = data.workflows.filter((w) => w.on.dispatch);
      const after = [...new Set(data.workflows.flatMap((w) => (w.on.after ? w.on.after.workflows : [])))];
      const st = { kind: 'push', branch: 'main', files: ['site/src/site.css'], which: hand[0] ? hand[0].name : '', inputs: {}, all: false, filter: null, plan: [] };
      const defaults = (w) => Object.fromEntries(((w && w.on.dispatch && w.on.dispatch.inputs) || []).map((i) => [i.id, i.type === 'choice' ? (i.default || i.options[0] || '') : i.default]));
      st.inputs = defaults(hand[0]);
      const mins = (m) => (m >= 60 && m % 60 === 0 ? `${m / 60} h` : m > 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);
      const machineText = (j) => j.machines.map((m) => `${m.os}${m.arch ? ', ' + m.arch : ''}`).join(' and ');
      const installs = (w, j) => data.deps.filter((d) => d.workflow === w.name && d.job === j.id);
      const event = () => (st.kind === 'push' ? { kind: 'push', branch: st.branch, files: st.files }
        : st.kind === 'dispatch' ? { kind: 'dispatch', workflow: st.which, branch: st.branch, inputs: st.inputs }
          : { kind: 'after', workflow: after[0] || '', branch: st.branch });
      const skipWhy = (p, j) => {
        if (!p.started) return 'The workflow does not start.';
        if (j.blockedBy.length) return `It waits for ${j.blockedBy.join(', ')}, which does not run.`;
        const no = j.conditions.filter((c) => c.known && !c.ok).map((c) => c.text);
        return no.length ? `It runs ${no.join(', and ')}.` : 'It does not run.';
      };
      const jobHtml = (p, j) => {
        const deps = installs(p.workflow, j);
        const unknown = j.conditions.filter((c) => !c.known);
        return `<details class="twfjob ${j.runs ? 'twfrun' : 'twfskip'}"><summary>
          <span class="twfji">${j.runs ? icon('check', 's') : icon('cancel', 's')}</span>
          <span class="twfjn"><b>${esc(j.name)}</b><span class="cap">${esc(j.runs ? (j.machines.length > 1 ? 'Once on each: ' : 'On ') + machineText(j) : skipWhy(p, j))}</span></span>
          <span class="chip ${j.runs ? 'mute' : 'warn'}">${icon('timer', 's')}<span>${esc(mins(j.timeout == null ? W.DEFAULT_TIMEOUT : j.timeout))}<span class="twfam"> at most</span></span></span>${icon('chev', 's twfchev')}</summary>
          <div class="twfjbody">
            ${j.conditions.length ? `<p class="cap">${icon('filter', 's')}<span>Runs ${esc(j.conditions.map((c) => c.text).join(', and '))}.${unknown.length ? ' Part of its condition is only decided when it runs.' : ''}</span></p>` : ''}
            ${j.needs.length ? `<p class="cap">${icon('steps', 's')}<span>Starts after ${esc(j.needs.join(' and '))} finished.</span></p>` : ''}
            ${j.environment ? `<p class="cap">${icon('lock', 's')}<span>Publishes through the ${esc(j.environment)} environment.</span></p>` : ''}
            <p class="cap">${icon('server', 's')}<span>Machine: ${esc(j.runsOn.join(', '))}${j.timeout == null ? '. No time limit is set, so GitHub stops it after 6 hours.' : '.'}</span></p>
            ${deps.length ? `<h4>What it installs first</h4><ul class="twfdeps">${deps.map((d) => `<li><b>${esc(d.needs)}</b><span class="cap">${esc(d.from)}</span></li>`).join('')}</ul>` : ''}
            <h4>${j.steps.length} steps</h4><ol class="twfsteps">${j.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
          </div></details>`;
      };
      const draw = () => {
        st.plan = W.plan(data.workflows, event());
        const list = el('list');
        const shown = st.plan.filter((p) => st.all || p.started);
        let started = 0, jobs = 0, n = 0;
        for (const p of st.plan) if (p.started) { started++; jobs += p.layers.flat().filter((j) => j.runs).length; }
        list.innerHTML = shown.map((p, i) => {
          const all = p.layers.flat();
          const x = [p.workflow.name, p.workflow.file, ...all.flatMap((j) => [j.id, j.name, ...j.runsOn, ...j.steps])].join(' ');
          return `<li class="twfw ${p.started ? 'twfon' : 'twfoff'}" style="--i:${i}" data-x="${esc(x)}">
            <div class="twfwhead"><span class="tdpic">${p.started ? icon('rocket', 's') : icon('off', 's')}</span><div><strong>${esc(p.workflow.name)}</strong><span class="cap mono">${esc(p.workflow.file)}</span><span class="cap">${esc(p.why)}</span></div>
            <span class="chip ${p.started ? 'ok' : 'mute'}">${p.started ? `${all.filter((j) => j.runs).length} of ${all.length} ${all.length === 1 ? 'job' : 'jobs'}` : 'Does not start'}</span></div>
            ${p.started ? `<p class="cap twfq">${icon('hourglass', 's')}<span>${esc(W.queueText(p.workflow.concurrency))}</span></p>` : ''}
            <ol class="twflayers">${p.layers.map((layer, k) => `<li><span class="twfn" aria-hidden="true">${k + 1}</span><div class="twfjobs">${layer.map((j) => jobHtml(p, j)).join('')}</div></li>`).join('')}</ol>
          </li>`;
        }).join('');
        for (const li of $$(':scope > li', list)) { const hide = !!(st.filter && !st.filter(li.dataset.x)); li.hidden = hide; if (!hide) n++; }
        el('none').hidden = !(shown.length > 0 && n === 0);
        el('count').textContent = `${started} of ${data.workflows.length} workflows start, ${jobs} ${jobs === 1 ? 'job' : 'jobs'}`;
        el('count').className = 'chip ' + (started ? 'ok' : 'mute');
        list.classList.remove('land');
        if (B.moving()) { void list.offsetWidth; list.classList.add('land'); }
      };
      const summary = () => {
        const ev = event();
        const head = ev.kind === 'push' ? `A push to ${ev.branch} changing ${ev.files.join(', ') || 'no files'}` : ev.kind === 'dispatch' ? `${ev.workflow} run by hand on ${ev.branch}` : `${ev.workflow} finished on ${ev.branch}`;
        const lines = [head + ':'];
        for (const p of st.plan) {
          if (!p.started) { lines.push(`- ${p.workflow.name}: does not start. ${p.why}`); continue; }
          lines.push(`- ${p.workflow.name}: starts. ${W.queueText(p.workflow.concurrency)}`);
          p.layers.forEach((layer, k) => layer.forEach((j) => lines.push(`  ${k + 1}. ${j.name}: ${j.runs ? 'runs on ' + j.runsOn.join(', ') + ', ' + mins(j.timeout == null ? W.DEFAULT_TIMEOUT : j.timeout) + ' at most' : 'skipped. ' + skipWhy(p, j)}`)));
        }
        return lines.join('\n');
      };
      const drawInputs = () => {
        const w = hand.find((x) => x.name === st.which);
        const box = el('inputs');
        const ins = (w && w.on.dispatch.inputs) || [];
        box.innerHTML = ins.map((i) => i.type === 'choice'
          ? `<div class="twfin"><span class="twfil" id="wfi-${esc(i.id)}">${esc(i.id)}</span><div class="seg ctl" role="group" aria-labelledby="wfi-${esc(i.id)}">${i.options.map((o) => `<button type="button" data-in="${esc(i.id)}" data-value="${esc(o)}" aria-pressed="${o === st.inputs[i.id]}">${icon('tune', 's')}<span>${esc(o)}</span></button>`).join('')}</div><span class="cap">${esc(i.description)}</span></div>`
          : `<label class="tfield twfin"><span>${esc(i.id)}${i.required ? '' : ' (optional)'}</span><input class="tin mono" type="text" data-in="${esc(i.id)}" value="${esc(st.inputs[i.id] || '')}" autocomplete="off" spellcheck="false" data-no-info><span class="cap">${esc(i.description)}</span></label>`).join('') || '<p class="cap">This workflow asks nothing when you run it.</p>';
      };
      el('inputs').addEventListener('click', (e) => {
        const b = e.target.closest('button[data-in]');
        if (!b) return;
        st.inputs[b.dataset.in] = b.dataset.value;
        for (const x of $$(`button[data-in="${b.dataset.in}"]`, el('inputs'))) x.setAttribute('aria-pressed', String(x === b));
        draw();
      });
      el('inputs').addEventListener('input', (e) => { const f = e.target.closest('input[data-in]'); if (f) { st.inputs[f.dataset.in] = f.value.trim(); draw(); } });
      el('kind').addEventListener('click', (e) => {
        const b = e.target.closest('button[data-value]');
        if (!b) return;
        st.kind = b.dataset.value;
        for (const x of $$('button', el('kind'))) x.setAttribute('aria-pressed', String(x === b));
        el('pushbox').hidden = st.kind !== 'push';
        el('handbox').hidden = st.kind !== 'dispatch';
        el('afterbox').hidden = st.kind !== 'after';
        draw();
      });
      el('branch').addEventListener('input', () => { st.branch = el('branch').value.trim().replace(/^refs\/heads\//, '') || 'main'; draw(); });
      const readFiles = () => { st.files = el('files').value.split('\n').map((s) => s.trim().replace(/^\.?\//, '')).filter(Boolean); draw(); };
      el('files').addEventListener('input', readFiles);
      for (const b of $$('[data-wf=sample]', panel)) b.addEventListener('click', () => { el('files').value = b.dataset.file; readFiles(); });
      const which = $('.combo', el('which'));
      if (which) B.wireCombo(which, (v) => { st.which = v; st.inputs = defaults(hand.find((x) => x.name === v)); drawInputs(); draw(); });
      wireSwitch(el('all'), (on) => { st.all = on; draw(); });
      B.wireSearch($('.search', el('find')), (s) => { st.filter = s.query && s.test ? s.test : null; draw(); });
      el('copy').addEventListener('click', () => copyText(summary(), 'The summary is copied'));
      el('json').addEventListener('click', () => {
        const out = { event: event(), workflows: st.plan.map((p) => ({ name: p.workflow.name, file: p.workflow.file, starts: p.started, why: p.why, queue: W.queueText(p.workflow.concurrency), jobs: p.layers.flatMap((layer, k) => layer.map((j) => ({ order: k + 1, id: j.id, name: j.name, runs: j.runs, machines: j.runsOn, timeoutMinutes: j.timeout == null ? W.DEFAULT_TIMEOUT : j.timeout, steps: j.steps }))) })) };
        saveBlob(new Blob([JSON.stringify(out, null, 2) + '\n'], { type: 'application/json' }), 'workflow-plan.json');
      });
      drawInputs();
      draw();
    }

    // ================================================================ Alarms
    // The fixed alarm message, the destinations in dispatch order and a simulated dispatch through the
    // guards that fail closed. Destinations live in this page only; nothing is sent.
    function wireAlarms(panel) {
      const S = window.BSG_STATUSOUT;
      if (!panel || !S) return;
      const el = (k) => $(`[data-al="${k}"]`, panel);
      const KIND_ICON = { ha: 'server', discord: 'send', webhook: 'link' };
      const kindLabel = (id) => (S.KINDS.find((k) => k.id === id) || { label: id }).label;
      const newKey = () => S.keyFrom(crypto.getRandomValues(new Uint8Array(6)));
      const st = { cond: S.CONDITIONS[0].id, verified: true, key: newKey(), at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), dests: S.SAMPLE.map((d) => Object.assign({}, d)), results: null, filter: null };
      const body = () => S.payload({ condition: st.cond, at: st.at, key: st.key });
      const RESULT = { ready: ['Ready to send', 'check'], held: ['Held', 'eye'], refused: ['Refused', 'warn'] };

      const drawMsg = () => {
        const b = body();
        el('json').textContent = JSON.stringify(b, null, 2);
        const n = S.bytes(b);
        el('size').textContent = `${n} of ${S.MAX_BYTES} bytes`;
        el('size').className = 'chip ' + (n > S.MAX_BYTES ? 'bad' : 'mute');
      };
      const applyFilter = () => {
        let shown = 0;
        for (const li of $$('.taldest', el('list'))) { li.hidden = !!(st.filter && !st.filter(li.dataset.x)); if (!li.hidden) shown++; }
        el('none').hidden = shown > 0 || !st.dests.length;
      };
      const guardLine = (d) => {
        const g = S.guard(d.kind, d.address);
        return `<div class="talguardline ${g.ok ? 'ok' : 'bad'}">${icon(g.ok ? 'shieldlock' : 'warn', 's')}<span>${esc(g.reason)}</span></div>`;
      };
      const drawList = () => {
        const ordered = S.order(st.dests);
        const res = st.results ? new Map(st.results.rows.map((r) => [r.dest, r])) : null;
        el('count').textContent = `${ordered.length} ${ordered.length === 1 ? 'destination' : 'destinations'}`;
        el('list').innerHTML = ordered.map((d, n) => {
          const i = st.dests.indexOf(d);
          const r = res && res.get(d);
          return `<li class="taldest${r ? ' ' + r.result : ''}" data-i="${i}" data-x="${esc(`${d.name} ${d.address} ${kindLabel(d.kind)}`)}" style="--n:${n}">
            <div class="taltop"><span class="talnum">${n + 1}</span><span class="tdpic">${icon(KIND_ICON[d.kind] || 'link', 's')}</span>
              <input type="text" class="talname" value="${esc(d.name)}" data-f="name" aria-label="Name of destination ${n + 1}" autocomplete="off" data-no-info>
              <button type="button" class="btn icon text" data-al-del aria-label="Remove ${esc(d.name || 'this destination')}" title="Remove">${icon('trash', 's')}</button></div>
            <div class="seg ctl talkind" role="group" aria-label="Kind of destination ${n + 1}">${S.KINDS.map((k) => `<button type="button" data-kind="${k.id}" aria-pressed="${k.id === d.kind}">${icon(KIND_ICON[k.id], 's')}<span>${esc(k.label)}</span></button>`).join('')}</div>
            <input type="text" class="taladdr" value="${esc(d.address)}" data-f="address" aria-label="Address of destination ${n + 1}" spellcheck="false" autocomplete="off" ${d.kind === 'discord' ? 'readonly' : ''} data-no-info>
            <div data-al-guard>${guardLine(d)}</div>
            ${r ? `<div class="talres ${r.result}">${icon(RESULT[r.result][1], 's')}<div><strong>${RESULT[r.result][0]}</strong><span class="cap">${esc(r.note)}</span></div></div>` : ''}
            ${d.kind !== 'discord' ? `<button type="button" class="btn text talcurl" data-al-curl>${icon('code', 's')}<span>Copy as curl</span></button>` : ''}
          </li>`;
        }).join('');
        applyFilter();
      };
      const clear = () => { st.results = null; el('sum').hidden = true; };
      const list = el('list');
      list.addEventListener('input', (e) => {
        const li = e.target.closest('.taldest'); const f = e.target.dataset.f;
        if (!li || !f) return;
        const d = st.dests[Number(li.dataset.i)];
        d[f] = e.target.value;
        $('[data-al-guard]', li).innerHTML = guardLine(d);
        li.dataset.x = `${d.name} ${d.address} ${kindLabel(d.kind)}`;
        if (st.results) { clear(); for (const r of $$('.talres', list)) r.remove(); for (const x of $$('.taldest', list)) x.classList.remove('ready', 'held', 'refused'); }
      });
      list.addEventListener('click', (e) => {
        const li = e.target.closest('.taldest');
        if (!li) return;
        const d = st.dests[Number(li.dataset.i)];
        const kind = e.target.closest('[data-kind]');
        if (kind) {
          if (kind.dataset.kind === d.kind) return;
          if (kind.dataset.kind === 'discord') d.address = S.BRIDGE;
          else if (d.kind === 'discord') d.address = 'https://';
          d.kind = kind.dataset.kind;
          clear(); drawList();
          return;
        }
        if (e.target.closest('[data-al-del]')) {
          st.dests.splice(st.dests.indexOf(d), 1);
          clear(); drawList();
          toast(`Removed ${d.name || 'the destination'}.`);
          return;
        }
        if (e.target.closest('[data-al-curl]')) {
          const g = S.guard(d.kind, d.address);
          if (!g.ok) { toast('This destination is refused by a guard, so there is nothing to copy.'); return; }
          copyText(S.curl(d, body()), 'The curl command is copied. Add the destination’s secret yourself.');
        }
      });
      list.addEventListener('change', (e) => { if (e.target.dataset.f === 'name') { const y = window.scrollY; drawList(); window.scrollTo(0, y); } });
      el('add').addEventListener('click', () => {
        st.dests.push({ name: `Webhook ${st.dests.filter((d) => d.kind === 'webhook').length + 1}`, kind: 'webhook', address: 'https://' });
        clear(); drawList();
        const last = $$('.taldest', list).find((li) => Number(li.dataset.i) === st.dests.length - 1);
        if (last) { last.scrollIntoView({ block: 'nearest', behavior: B.moving() ? 'smooth' : 'auto' }); $('.taladdr', last).focus(); }
      });
      el('sample').addEventListener('click', () => { st.dests = S.SAMPLE.map((d) => Object.assign({}, d)); clear(); drawList(); toast('The sample list is back.'); });
      B.wireCombo($('.combo', el('cond')), (v) => { st.cond = v; clear(); drawMsg(); drawList(); });
      for (const b of $$('button', el('mode'))) b.addEventListener('click', () => {
        for (const x of $$('button', el('mode'))) x.setAttribute('aria-pressed', String(x === b));
        st.verified = b.dataset.value === 'verified';
        clear(); drawList();
      });
      el('key').addEventListener('click', () => { st.key = newKey(); st.at = new Date().toISOString().replace(/\.\d+Z$/, 'Z'); clear(); drawMsg(); drawList(); toast('A new key and time.'); });
      el('copy').addEventListener('click', () => copyText(JSON.stringify(body(), null, 2), 'The alarm message is copied'));
      B.wireSearch($('.search', el('find')), (s) => { st.filter = s.query && s.test ? s.test : null; applyFilter(); });
      el('run').addEventListener('click', () => {
        if (!st.dests.length) { toast('Add a destination first.'); return; }
        st.results = S.simulate({ dests: st.dests, verified: st.verified, condition: st.cond, at: st.at, key: st.key });
        drawList();
        const r = st.results.rows;
        const tone = r.some((x) => x.result === 'refused') ? 'warn' : st.verified ? 'ok' : 'held';
        const sum = el('sum');
        sum.className = 'talsum ' + tone;
        sum.innerHTML = `<span class="tdpbadge">${icon(tone === 'ok' ? 'check' : tone === 'held' ? 'eye' : 'warn')}</span><div><strong>${esc(st.results.summary)}</strong><span class="cap">${esc((S.CONDITIONS.find((c) => c.id === st.cond) || {}).label || '')}, key ${esc(st.key)}</span></div>`;
        sum.hidden = false;
        if (B.moving()) { panel.classList.remove('firing'); void panel.offsetWidth; panel.classList.add('firing'); }
        toast(st.results.summary);
      });
      drawMsg();
      drawList();
    }

    // ================================================================ Discord
    // The message a Status Hub bridge would post, made from this site's status.json, and a preview of
    // it in a channel. Replies are only shown; nothing is posted and no token is ever asked for.
    function wireDiscord(panel) {
      const S = window.BSG_STATUSOUT;
      const data = panel && $('#dc-data', panel);
      if (!panel || !S || !data) return;
      let status;
      try { status = JSON.parse(data.textContent); } catch { return; }
      const el = (k) => $(`[data-dc="${k}"]`, panel);
      const opts = { release: true, building: true, website: true };
      const replies = [];
      let msg = null;
      const hex = (n) => '#' + Number(n || 0).toString(16).padStart(6, '0');
      const chars = (m) => (m.content || '').length + m.embeds.reduce((n, e) => n + (e.title || '').length + (e.description || '').length + ((e.footer && e.footer.text) || '').length + (e.fields || []).reduce((k, f) => k + f.name.length + f.value.length, 0), 0);
      const drawChan = (fresh) => {
        const e = msg.embeds[0];
        const at = status.checkedAt || new Date().toISOString();
        const fields = (e.fields || []).map((f) => `<div class="tdcf${f.inline ? ' in' : ''}"><strong>${esc(f.name)}</strong><span>${esc(f.value).replace(/\n/g, '<br>')}</span></div>`).join('');
        el('chan').innerHTML = `<div class="tdcmsg"><span class="tdcav"><img src="img/brand/glass-64.png" width="40" height="40" alt=""></span><div class="tdcbody">
            <div class="tdcwho"><strong>${esc(msg.username)}</strong><span class="tdcbot">Bot</span><span class="cap">${esc(B.when(at, 'hm'))}</span></div>
            <p>${esc(msg.content)}</p>
            <div class="tdcembed" style="--bar:${hex(e.color)}">${e.url ? `<a href="${esc(e.url)}" rel="noopener">${esc(e.title)}</a>` : `<strong>${esc(e.title)}</strong>`}<p>${esc(e.description)}</p>${fields ? `<div class="tdcfields">${fields}</div>` : ''}<span class="tdcfoot">${esc(e.footer.text)}</span></div>
          </div></div>` + replies.map((r, i) => `<div class="tdcmsg you${fresh && i === replies.length - 1 ? ' land' : ''}"><span class="tdcav">${icon('user')}</span><div class="tdcbody">
            <div class="tdcwho"><strong>You</strong><span class="cap">${esc(B.when(r.at, 'hm'))}</span></div><p>${esc(r.text)}</p>
            <span class="tdcroute">${icon('check', 's')}<span>Would arrive in the session inbox through the replies route. Nothing was sent.</span></span></div></div>`).join('');
      };
      const draw = (fresh) => {
        msg = S.discordMessage(status, opts);
        el('json').textContent = JSON.stringify(msg, null, 2);
        const n = chars(msg);
        el('size').textContent = `${n} of ${S.LIMITS.total} characters`;
        const probs = S.discordProblems(msg);
        el('problems').innerHTML = probs.length
          ? probs.map((p) => `<li class="warn">${icon('warn', 's')}<div><strong>${esc(p)}</strong></div></li>`).join('')
          : `<li class="ok">${icon('check', 's')}<div><strong>Discord would take this message</strong><span class="cap">Every part is inside Discord's limits, and it mentions nobody.</span></div></li>`;
        drawChan(fresh);
      };
      for (const b of $$('[data-dc="opt"]', panel)) wireSwitch(b, (on) => { opts[b.dataset.k] = on; draw(); });
      el('copy').addEventListener('click', () => copyText(JSON.stringify(msg, null, 2), 'The Discord message is copied'));
      el('save').addEventListener('click', () => saveBlob(new Blob([JSON.stringify(msg, null, 2) + '\n'], { type: 'application/json' }), 'discord-status.json'));
      el('curl').addEventListener('click', () => copyText(`curl --fail --proto =https --max-redirs 0 -H 'Content-Type: application/json' --data-binary @- "$DISCORD_WEBHOOK_URL" <<'JSON'\n${JSON.stringify(msg)}\nJSON`, 'The curl command is copied. It reads the address from DISCORD_WEBHOOK_URL.'));
      const send = () => {
        const v = el('reply').value.trim();
        if (!v) { toast('Type a reply first.'); return; }
        replies.push({ text: v.slice(0, 2000), at: new Date().toISOString() });
        if (replies.length > 20) replies.shift();
        el('reply').value = '';
        drawChan(B.moving());
      };
      el('send').addEventListener('click', send);
      el('reply').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } });
      const rules = $$('li', el('rules'));
      B.wireSearch($('.search', el('find')), (s) => {
        let n = 0;
        for (const r of rules) { r.hidden = !!(s.query && s.test && !s.test(r.dataset.x)); if (!r.hidden) n++; }
        el('rulecount').textContent = `${n} ${n === 1 ? 'rule' : 'rules'}`;
        el('rulenone').hidden = n > 0;
      });
      draw();
    }

    // ================================================================ Pixel display
    // Status frames for a 64 by 32 pixel display, drawn pixel for pixel, played, gated and saved as an
    // animated GIF in the browser. Display frames are suspended, so a send is only ever described.
    function wireDisplay(panel) {
      const D = window.BSG_DISPLAY;
      if (!panel || !D) return;
      const el = (k) => $(`[data-dy="${k}"]`, panel);
      let status = {};
      try { status = JSON.parse(($('#dy-data', panel) || {}).textContent || '{}'); } catch { status = {}; }
      const st = { ev: D.EVENTS[0].id, idle: false, batch: false, pct: 62, reach: true, frames: [], at: 0, file: null, fmt: 'webp', playing: B.moving() };
      const cv = el('canvas');
      const ctx = cv.getContext('2d');
      const rgb = D.PALETTE.map((c) => `rgb(${c[0]},${c[1]},${c[2]})`);
      const eventOf = () => (st.ev === 'status' ? D.fromStatus(status) : D.EVENTS.find((e) => e.id === st.ev) || D.EVENTS[0]);
      const paint = () => {
        const f = st.frames[st.at];
        if (!f) return;
        const s = cv.width / D.W;
        ctx.fillStyle = '#050806';
        ctx.fillRect(0, 0, cv.width, cv.height);
        for (let y = 0; y < D.H; y++) for (let x = 0; x < D.W; x++) {
          const c = f.px[y * D.W + x];
          ctx.fillStyle = c ? rgb[c] : '#121a15';
          ctx.fillRect(x * s + 1, y * s + 1, s - 2, s - 2);
        }
      };
      const KB = (n) => `${(n / 1024).toFixed(1)} KiB`;
      // The file is written and read back a moment after the last change, so dragging stays smooth.
      let fileT = 0;
      const fileNow = () => {
        clearTimeout(fileT); fileT = 0;
        const webp = st.fmt === 'webp';
        st.file = webp ? D.encodeWebp(st.frames) : D.encodeGif(st.frames);
        const back = webp ? D.readWebp(st.file) : D.readGif(st.file);
        const gate = D.gate(st.file, back);
        const over = st.file.length > D.LIMIT_BYTES;
        el('size').textContent = `${webp ? 'WebP' : 'GIF'}, ${KB(st.file.length)} of ${D.LIMIT_BYTES / 1024} KiB, ${st.frames.length} frames`;
        el('size').className = 'chip ' + (over ? 'bad' : 'mute');
        el('bar').style.width = Math.min(100, Math.round((st.file.length / D.LIMIT_BYTES) * 100)) + '%';
        el('bar').parentElement.classList.toggle('over', over);
        el('gate').innerHTML = gate.map((g) => `<li class="${g.ok ? 'ok' : 'warn'}">${icon(g.ok ? 'check' : 'warn', 's')}<div><strong>${esc(g.label)}</strong><span class="cap">${esc(g.note)}</span></div></li>`).join('');
        el('gif').disabled = false;
      };
      const writeFile = () => { clearTimeout(fileT); el('gif').disabled = true; el('size').textContent = 'Writing the file'; fileT = setTimeout(fileNow, 140); };
      const make = () => {
        const ev = eventOf();
        st.frames = D.frames({ text: ev.text, led: ev.led, pct: st.pct, idle: st.idle, batch: st.batch });
        st.at = st.idle ? 0 : Math.min(D.W, st.frames.length - 1);
        writeFile();
        el('chip').textContent = st.idle ? 'Idle frame' : st.batch ? '3 events in one frame' : 'One event';
        cv.setAttribute('aria-label', st.idle ? 'Idle frame, animated, progress full' : `Scrolling frame: ${D.clean(ev.text)}, progress ${st.pct} percent`);
        el('pct').disabled = st.idle;
        paint();
      };
      // Plays only while the preview is on screen, and never with reduced motion unless asked.
      let timer = 0;
      let seen = false;
      const stop = () => { clearTimeout(timer); timer = 0; };
      const tick = () => {
        timer = 0;
        if (!st.playing || !seen || !st.frames.length) return;
        st.at = (st.at + 1) % st.frames.length;
        paint();
        timer = setTimeout(tick, st.frames[st.at].delay * 10);
      };
      const run = () => { stop(); if (st.playing && seen) timer = setTimeout(tick, 60); };
      if ('IntersectionObserver' in window) new IntersectionObserver((list) => { seen = list.some((x) => x.isIntersecting); run(); }).observe(cv);
      const playBtn = el('play');
      const drawPlay = () => { playBtn.innerHTML = st.playing ? `${icon('pause', 's')}<span>Pause</span>` : `${icon('play', 's')}<span>Play</span>`; playBtn.setAttribute('aria-pressed', String(st.playing)); };
      playBtn.addEventListener('click', () => { st.playing = !st.playing; drawPlay(); run(); });
      el('step').addEventListener('click', () => { st.playing = false; drawPlay(); stop(); st.at = (st.at + 1) % st.frames.length; paint(); });
      el('gif').addEventListener('click', () => {
        if (fileT) fileNow();
        const ok = D.gate(st.file).every((g) => g.ok);
        const ext = st.fmt === 'webp' ? 'webp' : 'gif';
        saveBlob(new Blob([st.file], { type: `image/${ext}` }), st.idle ? `display-idle.${ext}` : `display-${st.ev}.${ext}`);
        if (!ok) toast('Saved, but the frame is past the size the display takes.');
      });
      el('png').addEventListener('click', () => {
        const c = document.createElement('canvas');
        c.width = D.W; c.height = D.H;
        const x = c.getContext('2d');
        const img = x.createImageData(D.W, D.H);
        const f = st.frames[st.at];
        for (let i = 0; i < f.px.length; i++) { const p = D.PALETTE[f.px[i]]; img.data.set([p[0], p[1], p[2], 255], i * 4); }
        x.putImageData(img, 0, 0);
        c.toBlob((b) => { if (b) saveBlob(b, `display-frame-${st.at + 1}.png`); else toast('This browser could not make the picture.'); }, 'image/png');
      });
      B.wireCombo($('.combo', el('ev')), (v) => { st.ev = v; make(); run(); });
      for (const b of $$('button', el('mode'))) b.addEventListener('click', () => {
        for (const x of $$('button', el('mode'))) x.setAttribute('aria-pressed', String(x === b));
        st.idle = b.dataset.value === 'idle';
        make(); run();
      });
      wireSwitch(el('batch'), (on) => { st.batch = on; make(); run(); });
      for (const b of $$('button', el('fmt'))) b.addEventListener('click', () => {
        for (const x of $$('button', el('fmt'))) x.setAttribute('aria-pressed', String(x === b));
        st.fmt = b.dataset.value === 'gif' ? 'gif' : 'webp';
        $('span', el('gif')).textContent = st.fmt === 'webp' ? 'Save animated WebP' : 'Save animated GIF';
        writeFile();
      });
      let queued = 0;
      el('pct').addEventListener('input', (e) => {
        st.pct = Number(e.target.value) || 0;
        el('pcttxt').textContent = `${st.pct}%`;
        if (!queued) queued = requestAnimationFrame(() => { queued = 0; make(); run(); });
      });
      wireSwitch(el('reach'), (on) => { st.reach = on; });
      el('send').addEventListener('click', () => {
        const r = el('result');
        r.textContent = D.trySend(st.reach);
        r.className = 'cap tdyres sent';
        toast('Nothing was sent.');
      });
      const items = $$('li', el('disps'));
      B.wireSearch($('.search', el('find')), (s) => {
        let n = 0;
        for (const li of items) { li.hidden = !!(s.query && s.test && !s.test(li.dataset.x)); if (!li.hidden) n++; }
        el('dispcount').textContent = `${n} ${n === 1 ? 'display' : 'displays'}`;
        el('dispnone').hidden = n > 0;
      });
      drawPlay();
      make();
    }

    // ================================================================ App icon
    // The shipped icon's frames on a sample desktop, a pixel check, where the icon is used, and a packer
    // that draws a picture into the same sizes as scripts/package-icons.ps1. Everything stays in this page.
    function wireIcon(panel) {
      const I = window.BSG_ICON;
      if (!panel || !I) return;
      const el = (k) => $(`[data-ic="${k}"]`, panel);
      const kb = (n) => `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;

      // ---------- desktop background of the sheet
      const bg = el('bg');
      for (const b of $$('button', bg)) b.addEventListener('click', () => {
        for (const x of $$('button', bg)) x.setAttribute('aria-pressed', String(x === b));
        el('sheet').dataset.bg = b.dataset.value;
      });

      // ---------- 16 px pixel check
      const pix = el('pix'), zoom = el('zoom');
      const px16 = $('img[src$="ico-16.png"]', panel);
      const drawPix = () => {
        const z = Number(zoom.value) || 8;
        const side = 16 * z;
        pix.width = side; pix.height = side;
        const g = pix.getContext('2d');
        g.imageSmoothingEnabled = false;
        for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
          g.fillStyle = (x + y) % 2 ? '#d9dde3' : '#f4f6f8';
          g.fillRect(x * z, y * z, z, z);
        }
        if (px16 && px16.naturalWidth) g.drawImage(px16, 0, 0, side, side);
        if (z >= 6) {
          g.strokeStyle = 'rgba(0,0,0,.12)'; g.lineWidth = 1;
          for (let i = 1; i < 16; i++) {
            g.beginPath(); g.moveTo(i * z + 0.5, 0); g.lineTo(i * z + 0.5, side); g.stroke();
            g.beginPath(); g.moveTo(0, i * z + 0.5); g.lineTo(side, i * z + 0.5); g.stroke();
          }
        }
        el('zoomtxt').textContent = `${z} times larger`;
        pix.setAttribute('aria-label', `The 16 pixel frame, ${z} times larger, one square for each pixel`);
      };
      if (px16 && !px16.complete) px16.addEventListener('load', drawPix);
      drawPix();
      zoom.addEventListener('input', drawPix);

      // ---------- where the icon is wired
      const rows = $$('li', el('wire'));
      B.wireSearch($('.search', el('find')), (s) => {
        let n = 0;
        for (const r of rows) { r.hidden = !!(s.query && s.test && !s.test(r.dataset.x)); if (!r.hidden) n++; }
        el('wirecount').textContent = `${n} ${n === 1 ? 'place' : 'places'}`;
        el('wirenone').hidden = n > 0;
      });

      // ---------- pack app.ico
      const master = $('.ticmark img', panel);
      const srcTxt = el('src').textContent;
      let src = null, packed = null, urls = [];
      const forget = () => { for (const u of urls) URL.revokeObjectURL(u); urls = []; };
      const loadFile = async (file) => {
        if (!file) return;
        if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) { toast('Pick a PNG, JPEG, WebP or SVG picture.'); return; }
        if (file.size > 20 * 1024 * 1024) { toast('That picture is over 20 MB. Pick a smaller one.'); return; }
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.src = url;
        try { await img.decode(); } catch { URL.revokeObjectURL(url); toast('This picture could not be opened.'); return; }
        if (src && src.url) URL.revokeObjectURL(src.url);
        const w = img.naturalWidth || 512, h = img.naturalHeight || 512;
        src = { img, url, w, h, name: file.name };
        el('src').textContent = `${file.name}, ${w} by ${h} pixels${w !== h ? '. It is centred on a clear square.' : ''}`;
        el('drop').classList.add('has');
      };
      const drop = el('drop');
      el('file').addEventListener('change', (e) => { loadFile(e.target.files[0]); e.target.value = ''; });
      drop.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.remove('over'); loadFile(e.dataTransfer.files[0]); });
      el('reset').addEventListener('click', () => {
        if (src && src.url) URL.revokeObjectURL(src.url);
        src = null;
        el('src').textContent = srcTxt;
        drop.classList.remove('has');
        toast('Packing the app’s own mark again.');
      });
      const toPng = (canvas) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? b.arrayBuffer().then((a) => resolve(new Uint8Array(a)), reject) : reject(new Error('The browser could not make a PNG.'))), 'image/png'));
      const drawAt = (img, w, h, size) => {
        const c = document.createElement('canvas');
        c.width = size; c.height = size;
        const g = c.getContext('2d');
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = 'high';
        const r = I.fit(w, h, size);
        g.drawImage(img, r.x, r.y, r.w, r.h);
        return c;
      };
      const packBtn = el('pack');
      packBtn.addEventListener('click', async () => {
        const img = src ? src.img : master;
        if (!img) { toast('Drop a picture to pack first.'); return; }
        const w = src ? src.w : master.naturalWidth || 512, h = src ? src.h : master.naturalHeight || 512;
        packBtn.disabled = true;
        try {
          const pngs = {};
          for (const n of I.SIZES) pngs[n] = await toPng(drawAt(img, w, h, n));
          const ico = I.packIco(I.ICO_SIZES.map((n) => ({ size: n, bytes: pngs[n] })));
          const back = I.readIco(ico);
          if (back.error) throw new Error(back.error);
          const gate = I.gate(back.frames);
          packed = { ico, pngs, name: src ? src.name : 'the app’s mark' };
          forget();
          const strip = back.frames.map((f, i) => {
            const u = URL.createObjectURL(new Blob([f.bytes], { type: 'image/png' }));
            urls.push(u);
            const d = Math.min(f.size, 64);
            return `<li style="--n:${i}"><span class="ticfbox"><img src="${u}" width="${d}" height="${d}" alt=""></span><strong>${f.size}</strong><span class="cap">${kb(f.bytes.length)}</span></li>`;
          }).join('');
          const out = el('out');
          const allOk = gate.every((g) => g.ok);
          out.innerHTML = `<div class="ticouthead"><span class="tdpbadge ${allOk ? 'ok' : 'warn'}">${icon(allOk ? 'check' : 'warn')}</span><div><strong>Packed app.ico: ${back.frames.length} frames, ${kb(ico.length)}</strong><span class="cap">From ${esc(packed.name)}. Read back and checked: ${gate.filter((g) => g.ok).length} of ${gate.length} gate checks pass.</span></div></div>`
            + `<ul class="ticframelist">${strip}</ul>`
            + `<ul class="ticgatelist">${gate.map((g) => `<li class="${g.ok ? 'ok' : 'warn'}">${icon(g.ok ? 'check' : 'warn', 's')}<div><strong>${esc(g.label)}</strong><span class="cap">${esc(g.note)}</span></div></li>`).join('')}</ul>`;
          out.hidden = false;
          if (B.moving()) { out.classList.remove('land'); void out.offsetWidth; out.classList.add('land'); }
          el('saves').hidden = false;
          toast(`Packed app.ico with ${back.frames.length} frames.`);
        } catch (err) {
          toast(err && err.message ? err.message : 'Packing did not work in this browser.');
        } finally {
          packBtn.disabled = false;
        }
      });
      el('saveico').addEventListener('click', () => {
        if (packed) saveBlob(new Blob([packed.ico], { type: 'image/x-icon' }), 'app.ico');
      });
      el('savezip').addEventListener('click', () => {
        const Z = window.BSG_EXPORT;
        if (!packed || !Z) return;
        const files = I.PNG_SIZES.map((n) => ({ name: `glass-${n}.png`, data: packed.pngs[n] }));
        saveBlob(new Blob([Z.zip(files)], { type: 'application/zip' }), 'app-icon-png.zip');
      });
    }

    // ================================================================ Download checker
    // The build's pinned downloads, and a check of a file or receipt against them. The file is read
    // here in pieces and hashed with the page's own SHA-256; nothing is sent and nothing is kept.
    function wireDeps(panel) {
      const D = window.BSG_DEPS;
      if (!panel || !D) return;
      const el = (k) => $(`[data-dp="${k}"]`, panel);
      const list = $$('[data-dp-tool]', panel).map((li) => ({
        id: li.dataset.dpTool,
        label: $('h3', li).firstChild.textContent.trim(),
        file: $$('.tdprow code', li)[0].textContent,
        sha256: $('.tdphex', li).textContent,
        version: $('h3 .chip', li).textContent,
      }));
      const hist = [];
      let job = 0;
      const CHUNK = 4 * 1024 * 1024;
      const size = (n) => (n < 1024 ? `${n} bytes` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

      const light = (id) => {
        $$('[data-dp-tool]', panel).forEach((li) => li.classList.toggle('lit', li.dataset.dpTool === id));
        const li = id && $(`[data-dp-tool="${id}"]`, panel);
        if (li && B.moving()) { li.classList.remove('pop'); void li.offsetWidth; li.classList.add('pop'); }
      };
      const show = (r, what) => {
        const box = el('result');
        let tone = 'bad', ic = 'warn', head, body;
        if (r.kind === 'match') {
          tone = 'ok'; ic = 'check';
          head = `This is ${r.tool.label} ${r.tool.version}`;
          body = r.nameOk === false ? `Its SHA-256 matches the pinned download, though the file is named differently from ${r.tool.file}. It is safe to use.` : 'Its SHA-256 matches the pinned download exactly. It is safe to use.';
        } else if (r.kind === 'current') {
          tone = 'ok'; ic = 'check';
          head = `${r.tool.label} ${r.tool.version} is installed from the pinned download`;
          body = 'The receipt names the pinned version and SHA-256. The build still checks the program itself on every run.';
        } else if (r.kind === 'mismatch') {
          head = `Do not use this file`;
          body = `It is named like ${r.tool.label}, but its SHA-256 is not the pinned one. The build refuses it and downloads the pinned file again.`;
        } else if (r.kind === 'stale') {
          tone = 'warn';
          head = `${r.tool.label} ${r.got.version || '(no version)'} is not the pinned one`;
          body = `The build wants ${r.tool.version} and replaces this folder by itself on its next run.`;
        } else if (r.kind === 'unknown') {
          tone = 'warn'; ic = 'info';
          head = 'Not one of the build\'s downloads';
          body = r.got ? `The receipt names ${r.got.name}, which the build does not download.` : 'Its SHA-256 matches none of the pinned downloads.';
        } else {
          head = 'This could not be checked';
          body = r.text || '';
        }
        box.className = `tdpresult ${tone}`;
        box.innerHTML = `<span class="tdpbadge">${icon(ic)}</span><div><h3>${esc(head)}</h3><p>${esc(body)}</p>${r.hex ? `<code>${esc(r.hex)}</code>` : ''}</div>`;
        box.hidden = false;
        if (B.moving()) { box.classList.remove('land'); void box.offsetWidth; box.classList.add('land'); }
        light(r.tool ? r.tool.id : null);
        hist.unshift({ what, tone, head });
        if (hist.length > 30) hist.pop();
        drawHist();
        return head;
      };
      const drawHist = () => {
        el('hist').innerHTML = hist.map((h) => `<li class="${h.tone}">${icon(h.tone === 'ok' ? 'check' : h.tone === 'bad' ? 'warn' : 'info', 's')}<span><strong>${esc(h.what)}</strong><span class="cap">${esc(h.head)}</span></span></li>`).join('');
        el('none').hidden = hist.length > 0;
        el('clear').disabled = !hist.length;
      };
      const progress = (done, total) => {
        const pct = total ? Math.floor((done / total) * 100) : 100;
        el('bar').setAttribute('aria-valuenow', String(pct));
        el('bar').style.setProperty('--p', `${pct}%`);
        el('pct').textContent = `${pct}% of ${size(total)}`;
      };

      // Files wait their turn: one is read at a time, each waiting file says what it waits for,
      // and any of them can be cancelled.
      const QS = window.BSG_QUEUE;
      const STATE = { queued: ['Waiting', 'history'], running: ['Reading', 'refresh'], done: ['Checked', 'check'], failed: ['Could not read', 'warn'], cancelled: ['Cancelled', 'x'] };
      const drawQueue = (rows) => {
        const q = el('queue');
        if (!q) return;
        const shown = rows.filter((r) => r.state !== 'done' || rows.length <= 6).slice(-8);
        q.hidden = !rows.some((r) => r.state === 'queued' || r.state === 'running') && rows.length < 2;
        el('qcount').textContent = `${rows.filter((r) => r.state === 'queued').length} waiting`;
        q.querySelector('ol').innerHTML = shown.map((r, n) => `<li class="${r.state}" style="--n:${n}"><span class="tdpqic">${icon(STATE[r.state][1], 's')}</span><div><strong>${esc(r.label)}</strong><span class="cap">${esc(r.state === 'queued' ? QS.waitText(r.waitingFor) : r.state === 'running' ? `Reading, ${Math.floor(r.progress * 100)}%` : r.note || STATE[r.state][0])}</span></div>${r.state === 'queued' || r.state === 'running' ? `<button type="button" class="btn icon text" data-dp-cancel="${r.id}" aria-label="Cancel ${esc(r.label)}" title="Cancel">${icon('x', 's')}</button>` : `<span class="chip mute">${STATE[r.state][0]}</span>`}</li>`).join('');
      };
      const queue = QS ? QS.createQueue({ onChange: drawQueue }) : null;
      const hashJob = (file) => async (jobh) => {
        el('result').hidden = true;
        el('work').hidden = false;
        el('workname').textContent = `Reading ${file.name}`;
        panel.classList.add('hashing');
        progress(0, file.size);
        const hash = makeSha256();
        try {
          for (let at = 0; at < file.size; at += CHUNK) {
            const part = new Uint8Array(await file.slice(at, at + CHUNK).arrayBuffer());
            if (jobh.cancelled()) return 'Stopped while running.';
            hash.update(part);
            progress(Math.min(file.size, at + CHUNK), file.size);
            jobh.progress(Math.min(file.size, at + CHUNK) / (file.size || 1));
            await new Promise((r) => setTimeout(r, 0));
          }
          if (jobh.cancelled()) return 'Stopped while running.';
          return show(D.matchFile(list, { name: file.name, size: file.size, hex: hash.hex() }), file.name);
        } catch (e) {
          throw new Error('This browser could not read the file.');
        } finally {
          if (!queue.running() || queue.running().id === jobh.id) { el('work').hidden = true; panel.classList.remove('hashing'); }
        }
      };
      const check = async (file) => {
        if (!file) return;
        if (/\.json$/i.test(file.name) && file.size < 65536) {
          el('result').hidden = true;
          show(D.readReceipt(list, await file.text()), file.name);
          return;
        }
        const waiting = queue.running();
        queue.add(file.name, hashJob(file));
        if (waiting) toast(`${file.name} is queued. It starts once ${waiting.label} is done.`);
      };
      const checkAll = (files) => { for (const f of Array.from(files || [])) check(f); };

      el('file').addEventListener('change', () => { checkAll(el('file').files); el('file').value = ''; });
      const drop = el('drop');
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        drop.classList.remove('over');
        checkAll(e.dataTransfer && e.dataTransfer.files);
      });
      el('stop').addEventListener('click', () => {
        const r = queue.running();
        if (!r) return;
        queue.cancel(r.id);
        el('work').hidden = true;
        panel.classList.remove('hashing');
        toast(`Stopped ${r.label}. Nothing was checked.`);
      });
      if (el('queue')) {
        el('queue').addEventListener('click', (e) => {
          const b = e.target.closest('[data-dp-cancel]');
          if (!b) return;
          const id = Number(b.dataset.dpCancel);
          const r = queue.running();
          if (queue.cancel(id) && r && r.id === id) { el('work').hidden = true; panel.classList.remove('hashing'); }
          toast('Cancelled. The next file goes on.');
        });
        el('qclear').addEventListener('click', () => { const n = queue.cancelAll(); el('work').hidden = true; panel.classList.remove('hashing'); toast(n ? `Cancelled ${n} ${n === 1 ? 'file' : 'files'}.` : 'Nothing is waiting.'); });
      }
      const compare = () => {
        const r = D.matchHex(list, el('hex').value);
        if (r.kind === 'empty') { el('hex').focus(); return; }
        el('hex').setAttribute('aria-invalid', String(r.kind === 'bad'));
        show(r, 'A pasted SHA-256');
      };
      el('compare').addEventListener('click', compare);
      el('hex').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); compare(); } });
      el('hex').addEventListener('input', () => el('hex').removeAttribute('aria-invalid'));
      el('clear').addEventListener('click', () => { hist.length = 0; drawHist(); light(null); el('result').hidden = true; });
      panel.addEventListener('click', (e) => {
        const b = e.target.closest('[data-dp-copy]');
        if (b) copyText(b.dataset.dpCopy, 'The SHA-256 is copied.');
      });
      drawHist();
    }

    // ================================================================ Build planner
    // Questions about a build turned into the exact command for build.bat or build-installer.bat.
    // The steps are read from the scripts when the site is built. The page runs nothing.
    function wireBuild(panel) {
      const P = window.BSG_BUILDPLAN;
      if (!panel || !P) return;
      const el = (k) => $(`[data-bp="${k}"]`, panel);
      let data = { repo: '', phases: { app: [], installer: [] } };
      try { data = JSON.parse($('#bp-data', panel).textContent); } catch (e) { /* keep the empty plan */ }
      let a = P.defaults();
      let last = null;
      const segs = ['make', 'source', 'shell'];

      const draw = () => {
        for (const k of segs) $$('button', el(k)).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === a[k])));
        $$('[data-bp-opt]', panel).forEach((b) => {
          b.setAttribute('aria-checked', String(!!a[b.dataset.bpOpt]));
          const row = b.closest('[data-bp-for]');
          const f = row.dataset.bpFor;
          row.hidden = f === 'app' ? a.make === 'installer' : f === 'installer' ? a.make === 'app' : false;
          if (b.dataset.bpOpt === 'run') row.hidden = a.make !== 'app';
        });
        const p = P.plan(a, data.phases, data.repo);
        last = p;
        const bad = new Set(p.problems.map((x) => x.field));
        $$('[data-bp-opt]', panel).forEach((b) => b.closest('.orow').classList.toggle('bad', bad.has(b.dataset.bpOpt)));
        el('probs').innerHTML = p.problems.map((x) => `<p class="tbpprob">${icon('warn', 's')}<span>${esc(x.text)}</span></p>`).join('');
        el('probs').hidden = !p.problems.length;
        el('cmds').innerHTML = p.commands.map((c, n) => `<div class="tmfcmd tbpcmd" style="--i:${n}"><span class="cap">${esc(c.label)}</span><code>${esc(c.text)}</code><button type="button" class="btn icon text" data-cmd="${esc(c.text)}" aria-label="Copy: ${esc(c.text)}" title="Copy">${icon('copy', 's')}</button></div>`).join('');
        let script = '';
        el('steps').innerHTML = p.steps.map((s, n) => {
          const head = s.script !== script ? `<li class="tbpscript">${icon('build', 's')}<span>${esc(s.script)}</span></li>` : '';
          script = s.script;
          const done = s.text === 'Done';
          return `${head}<li class="tbpstep${done ? ' done' : ''}" style="--i:${n}"><span class="tbpdot">${icon(done ? 'check' : 'play', 's')}</span><span>${esc(s.text)}</span></li>`;
        }).join('');
        el('stepcount').textContent = `${p.steps.length} step${p.steps.length === 1 ? '' : 's'}`;
        el('needs').innerHTML = p.needs.map((t) => `<li>${icon('check', 's')}<span>${esc(t)}</span></li>`).join('');
        el('notes').innerHTML = p.notes.map((t) => `<li>${icon('info', 's')}<span>${esc(t)}</span></li>`).join('');
        el('savebat').disabled = p.problems.length > 0;
        if (B.moving()) { panel.classList.remove('bpfresh'); void panel.offsetWidth; panel.classList.add('bpfresh'); }
      };

      for (const k of segs) {
        el(k).addEventListener('click', (e) => {
          const b = e.target.closest('button[data-value]');
          if (!b || b.dataset.value === a[k]) return;
          a = P.clean({ ...a, [k]: b.dataset.value });
          draw();
        });
      }
      $$('[data-bp-opt]', panel).forEach((b) => b.addEventListener('click', () => {
        a = P.clean({ ...a, [b.dataset.bpOpt]: !a[b.dataset.bpOpt] });
        draw();
      }));
      el('cmds').addEventListener('click', (e) => {
        const b = e.target.closest('[data-cmd]');
        if (b) copyText(b.dataset.cmd, 'The command is copied. Run it in the source folder on your Windows PC.');
      });
      el('reset').addEventListener('click', () => { a = P.defaults(); draw(); toast('Back to the first answers.'); });
      el('savebat').addEventListener('click', () => {
        if (!last || last.problems.length) return;
        saveBlob(new Blob([P.batch(last)], { type: 'application/x-bat' }), 'build-plan.bat');
        toast('The .bat file is saved. Put it in the source folder and run it there.');
      });
      draw();
    }

    // ================================================================ Model file studio
    // An Ollama Modelfile planned as fields and written out as text. The page never talks to a model
    // server; the commands it lists are for the person to run where Ollama is installed.
    function wireModels(panel) {
      const M = window.BSG_MODELFILE;
      if (!panel || !M) return;
      const el = (k) => $(`[data-mf="${k}"]`, panel);
      const st = { m: M.example(), hist: [], typing: 0, last: null };
      const ROLE = { user: ['user', 'Question'], assistant: ['spark', 'Answer'], system: ['tune', 'Instruction'] };

      const hideOut = () => { el('done').hidden = true; };
      const keep = (label) => {
        st.hist.push({ label, s: M.save(st.m) });
        if (st.hist.length > 40) st.hist.shift();
        el('undo').disabled = false;
        hideOut();
      };
      const typed = (label) => {
        if (!st.typing) keep(label);
        clearTimeout(st.typing);
        st.typing = setTimeout(() => { st.typing = 0; }, 900);
      };
      el('undo').addEventListener('click', () => {
        const h = st.hist.pop();
        if (!h) return;
        st.m = M.open(h.s);
        el('undo').disabled = !st.hist.length;
        drawAll();
        toast('Undone: ' + h.label);
      });

      // ---------- name, base model, adapter, long texts
      const TEXTS = ['name', 'from', 'adapter', 'system', 'template', 'licence'];
      const WORDS = { name: 'the model name', from: 'the base model', adapter: 'the adapter', system: 'the system message', template: 'the template', licence: 'the licence' };
      for (const k of TEXTS) el(k).addEventListener('input', () => {
        typed('Change ' + WORDS[k]);
        st.m[k] = el(k).value;
        drawCmds(); drawProblems();
      });

      // ---------- settings
      const rows = $$('[data-mf-param]', el('params'));
      const drawParam = (row) => {
        const key = row.dataset.mfParam;
        const p = M.PARAMS.find((x) => x.key === key);
        const v = st.m.params[key];
        $('[data-mf-on]', row).setAttribute('aria-checked', String(v.on));
        row.classList.toggle('on', v.on);
        const box = $('[data-mf-val]', row);
        (p.many ? box.closest('label') : box.parentElement).hidden = !v.on;
        const text = p.many ? v.value.join('\n') : String(v.value);
        if (document.activeElement !== box) box.value = text;
        const range = $('[data-mf-range]', row);
        if (range && document.activeElement !== range && Number.isFinite(Number(v.value))) range.value = String(v.value);
      };
      const drawParams = () => {
        for (const r of rows) drawParam(r);
        const on = M.PARAMS.filter((p) => st.m.params[p.key].on).length;
        el('oncount').textContent = `${on} on`;
      };
      for (const row of rows) {
        const key = row.dataset.mfParam;
        const p = M.PARAMS.find((x) => x.key === key);
        wireSwitch($('[data-mf-on]', row), (on) => {
          keep(`${on ? 'Turn on' : 'Turn off'} ${p.label.toLowerCase()}`);
          st.m.params[key].on = on;
          drawParam(row); drawParams(); drawProblems();
          if (on) {
            const box = $('[data-mf-val]', row);
            if (B.moving()) { row.classList.remove('pop'); void row.offsetWidth; row.classList.add('pop'); }
            box.focus();
          }
        });
        $('[data-mf-val]', row).addEventListener('input', (e) => {
          typed(`Change ${p.label.toLowerCase()}`);
          st.m.params[key].value = p.many ? e.target.value.split(/\r?\n/) : e.target.value.trim();
          const range = $('[data-mf-range]', row);
          if (range && Number.isFinite(Number(e.target.value))) range.value = e.target.value;
          drawProblems();
        });
        $('[data-mf-val]', row).addEventListener('blur', () => { if (p.many) { st.m.params[key].value = st.m.params[key].value.filter((s) => s !== ''); drawParam(row); } });
        $('[data-mf-range]', row)?.addEventListener('input', (e) => {
          typed(`Change ${p.label.toLowerCase()}`);
          st.m.params[key].value = Number(e.target.value);
          $('[data-mf-val]', row).value = e.target.value;
          drawProblems();
        });
      }
      B.wireSearch($('.search', el('find')), (s) => {
        let shown = 0;
        for (const r of rows) { r.hidden = !!(s.query && s.test && !s.test(r.dataset.x)); if (!r.hidden) shown++; }
        for (const h of $$('h3', el('params'))) {
          let n = h.nextElementSibling; let any = false;
          while (n && n.tagName !== 'H3') { if (!n.hidden) any = true; n = n.nextElementSibling; }
          h.hidden = !any;
        }
        el('pnone').hidden = shown > 0;
      });

      // ---------- example conversation
      const drawMsgs = () => {
        const list = el('msgs');
        const n = st.m.messages.length;
        el('msgcount').textContent = `${n} ${n === 1 ? 'message' : 'messages'}`;
        list.innerHTML = n ? st.m.messages.map((x, i) => `<div class="tmfmsg ${esc(x.role)}" role="listitem" data-i="${i}">
  <div class="tmfmsghead"><div class="seg" role="group" aria-label="Who says message ${i + 1}">${M.ROLES.map((r) => `<button type="button" aria-pressed="${r === x.role}" data-role="${r}">${icon(ROLE[r][0], 's')}<span>${ROLE[r][1]}</span></button>`).join('')}</div>
  <span class="grow"></span><button type="button" class="btn icon text" data-mv="-1" aria-label="Move message ${i + 1} up" title="Move up"${i ? '' : ' disabled'}>${icon('chev', 's up')}</button><button type="button" class="btn icon text" data-mv="1" aria-label="Move message ${i + 1} down" title="Move down"${i < n - 1 ? '' : ' disabled'}>${icon('chev', 's')}</button><button type="button" class="btn icon text" data-del aria-label="Remove message ${i + 1}" title="Remove">${icon('trash', 's')}</button></div>
  <textarea rows="2" maxlength="100000" aria-label="Message ${i + 1}" data-text>${esc(x.content)}</textarea></div>`).join('') : `<p class="cap tmfnone">${icon('info', 's')} No example yet. Add a question and the answer you would like.</p>`;
      };
      el('msgs').addEventListener('click', (e) => {
        const item = e.target.closest('[data-i]');
        if (!item) return;
        const i = Number(item.dataset.i);
        const role = e.target.closest('[data-role]');
        const mv = e.target.closest('[data-mv]');
        if (role && st.m.messages[i].role !== role.dataset.role) {
          keep(`Change who says message ${i + 1}`);
          st.m.messages[i].role = role.dataset.role;
        } else if (mv && !mv.disabled) {
          const j = i + Number(mv.dataset.mv);
          keep(`Move message ${i + 1}`);
          [st.m.messages[i], st.m.messages[j]] = [st.m.messages[j], st.m.messages[i]];
          drawMsgs(); drawProblems();
          $(`[data-i="${j}"] [data-mv="${mv.dataset.mv}"]`, el('msgs'))?.focus();
          return;
        } else if (e.target.closest('[data-del]')) {
          keep(`Remove message ${i + 1}`);
          st.m.messages.splice(i, 1);
          toast(`Removed message ${i + 1}. Undo puts it back.`);
        } else return;
        drawMsgs(); drawProblems();
      });
      el('msgs').addEventListener('input', (e) => {
        const item = e.target.closest('[data-i]');
        if (!item || !e.target.matches('[data-text]')) return;
        typed('Change a message');
        st.m.messages[Number(item.dataset.i)].content = e.target.value;
        drawProblems();
      });
      const addMsg = (role) => {
        keep(role === 'user' ? 'Add a question' : 'Add an answer');
        st.m.messages.push({ role, content: '' });
        drawMsgs(); drawProblems();
        const last = $(`[data-i="${st.m.messages.length - 1}"]`, el('msgs'));
        if (last && B.moving()) last.classList.add('fresh');
        $('textarea', last)?.focus();
      };
      el('adduser').addEventListener('click', () => addMsg('user'));
      el('addbot').addEventListener('click', () => addMsg('assistant'));

      // ---------- checks, the Modelfile and the commands
      const FIELD_EL = { name: 'name', from: 'from', adapter: 'adapter', system: 'system', template: 'template', licence: 'licence' };
      const drawProblems = () => {
        const all = M.check(st.m);
        for (const k of TEXTS) el(k).removeAttribute('aria-invalid');
        for (const r of rows) r.classList.remove('bad');
        for (const t of $$('[data-text]', el('msgs'))) t.removeAttribute('aria-invalid');
        for (const p of all.filter((x) => x.level === 'error')) {
          if (FIELD_EL[p.field]) el(FIELD_EL[p.field]).setAttribute('aria-invalid', 'true');
          else if (p.field.startsWith('param-')) $(`[data-mf-param="${p.field.slice(6)}"]`, el('params'))?.classList.add('bad');
          else if (p.field.startsWith('message-')) $(`[data-i="${p.field.slice(8)}"] [data-text]`, el('msgs'))?.setAttribute('aria-invalid', 'true');
        }
        el('probs').innerHTML = all.length ? all.slice(0, 8).map((p) => `<button type="button" class="tinsp ${p.level === 'error' ? 'bad' : 'warn'}" data-field="${esc(p.field)}">${icon(p.level === 'error' ? 'warn' : 'info', 's')}<span>${esc(p.text)}</span></button>`).join('') + (all.length > 8 ? `<p class="cap">${all.length - 8} more.</p>` : '') : `<p class="tinsp ok">${icon('check', 's')}<span>Ready to write.</span></p>`;
        el('write').disabled = all.some((p) => p.level === 'error');
      };
      el('probs').addEventListener('click', (e) => {
        const b = e.target.closest('[data-field]');
        if (!b) return;
        const f = b.dataset.field;
        let target = FIELD_EL[f] ? el(FIELD_EL[f]) : null;
        if (f.startsWith('param-')) target = $(`[data-mf-param="${f.slice(6)}"] [data-mf-val]`, el('params')) || $(`[data-mf-param="${f.slice(6)}"] [data-mf-on]`, el('params'));
        if (f.startsWith('message-')) target = $(`[data-i="${f.slice(8)}"] [data-text]`, el('msgs'));
        if (f === 'template' || f === 'licence') $('.tmfmore', panel).open = true;
        if (target) { target.scrollIntoView({ block: 'center', behavior: B.moving() ? 'smooth' : 'auto' }); target.focus(); }
      });
      const drawCmds = () => {
        el('cmds').innerHTML = M.commands(st.m).map((c) => `<div class="tmfcmd"><span class="cap">${esc(c.label)}</span><code>${esc(c.text)}</code><button type="button" class="btn icon text" data-cmd="${esc(c.text)}" aria-label="Copy: ${esc(c.text)}" title="Copy">${icon('copy', 's')}</button></div>`).join('');
      };
      el('cmds').addEventListener('click', (e) => {
        const b = e.target.closest('[data-cmd]');
        if (b) copyText(b.dataset.cmd, 'The command is copied. Run it where Ollama is installed.');
      });
      el('write').addEventListener('click', () => {
        const r = M.write(st.m);
        if (!r.ok) { drawProblems(); toast(r.problems[0].text, { kind: 'warn' }); return; }
        st.last = r;
        el('out').textContent = r.text;
        el('done').hidden = false;
        if (B.moving()) { const w = el('write'); w.classList.remove('launch'); void w.offsetWidth; w.classList.add('launch'); }
        el('done').scrollIntoView({ block: 'nearest', behavior: B.moving() ? 'smooth' : 'auto' });
        toast(`Modelfile written: ${r.text.split('\n').length - 1} lines.`);
      });
      el('copy').addEventListener('click', () => st.last && copyText(st.last.text, 'The Modelfile is copied.'));
      el('dl').addEventListener('click', () => st.last && saveBlob(new Blob([st.last.text], { type: 'text/plain' }), 'Modelfile'));

      // ---------- projects and Modelfiles
      el('example').addEventListener('click', () => { keep('Start from an example'); st.m = M.example(); drawAll(); el('note').textContent = 'The example: a helper for slicing questions, built on llama3.2.'; });
      el('new').addEventListener('click', () => { keep('Start a new model'); st.m = M.defaults({ name: '' }); drawAll(); el('note').textContent = 'A new, empty model.'; });
      el('save').addEventListener('click', () => { saveBlob(new Blob([M.save(st.m)], { type: 'application/json' }), `${(st.m.name.trim() || 'model').replace(/[^A-Za-z0-9._-]+/g, '-')}.modelfile.json`); toast('The project is saved. Open it here again to carry on.'); });
      const readFile = async (f) => {
        if (f.size > 4 * 1048576) { toast('That file is over 4 MB, too big for a Modelfile.', { kind: 'warn' }); return; }
        const text = await f.text();
        if (/^\s*\{/.test(text)) {
          try { const m = M.open(text); keep('Open a project'); st.m = m; drawAll(); el('note').textContent = `Opened ${f.name}.`; } catch (err) { toast(err.message, { kind: 'warn' }); }
          return;
        }
        const r = M.read(text);
        keep('Open a Modelfile');
        r.model.name = st.m.name || f.name.replace(/\.[^.]*$/, '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-') || 'my-model';
        st.m = r.model;
        drawAll();
        el('note').textContent = r.problems.length ? `Read ${f.name}. ${r.problems.length === 1 ? 'One line' : `${r.problems.length} lines`} could not be used: ${r.problems[0].text}` : `Read ${f.name}: every line was used.`;
      };
      el('open').addEventListener('click', () => el('openfile').click());
      el('openfile').addEventListener('change', async () => {
        const f = el('openfile').files[0];
        el('openfile').value = '';
        if (f) await readFile(f);
      });
      panel.addEventListener('dragover', (e) => { if (!panel.hidden && [...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); panel.classList.add('dropping'); } });
      panel.addEventListener('dragleave', (e) => { if (!panel.contains(e.relatedTarget)) panel.classList.remove('dropping'); });
      panel.addEventListener('drop', async (e) => {
        const f = e.dataTransfer?.files?.[0];
        if (!f) return;
        e.preventDefault(); e.stopPropagation();
        panel.classList.remove('dropping');
        await readFile(f);
      });

      const drawAll = () => {
        for (const k of TEXTS) if (document.activeElement !== el(k)) el(k).value = st.m[k];
        drawParams(); drawMsgs(); drawCmds(); drawProblems(); hideOut();
      };
      drawAll();
    }

    // ================================================================ Installer studio
    // An installer project written out as an Inno Setup, NSIS or WiX script. Files are listed by
    // name and size only: their contents are never read, and nothing leaves this tab.
    function wireInstaller(panel) {
      const I = window.BSG_INSTALLER;
      if (!panel || !I) return;
      const el = (k) => $(`[data-ins="${k}"]`, panel);
      let app = {};
      try { app = JSON.parse($('#ins-app', panel)?.textContent || '{}'); } catch { app = {}; }
      const st = { m: I.defaults(), page: 'welcome', fmt: 'inno', hist: [], typing: 0, filter: null, ffilter: null, last: null };
      const kb = (n) => (n == null ? 'size not known' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`);

      // ---------- undo
      const keep = (label) => {
        st.hist.push({ label, s: I.save(st.m), page: st.page });
        if (st.hist.length > 40) st.hist.shift();
        el('undo').disabled = false;
        hideOut();
      };
      const typed = (label) => {
        if (!st.typing) keep(label);
        clearTimeout(st.typing);
        st.typing = setTimeout(() => { st.typing = 0; }, 900);
      };
      el('undo').addEventListener('click', () => {
        const h = st.hist.pop();
        if (!h) return;
        st.m = I.open(h.s); st.page = h.page;
        el('undo').disabled = !st.hist.length;
        drawAll();
        toast('Undone: ' + h.label);
      });
      const hideOut = () => { el('done').hidden = true; };

      // ---------- the project fields
      const FIELDS = ['name', 'version', 'publisher', 'url', 'folder', 'output', 'id', 'source'];
      for (const k of FIELDS) {
        el(k).addEventListener('input', () => {
          typed(`Change the ${k === 'id' ? 'app id' : k}`);
          const v = el(k).value;
          if (k === 'name') {
            const was = st.m.name;
            if (st.m.folder === was) { st.m.folder = v; el('folder').value = v; }
            const out = (x) => `${x.replace(/[^A-Za-z0-9._-]+/g, '')}-Setup`;
            if (st.m.output === out(was)) { st.m.output = out(v); el('output').value = st.m.output; }
            if (st.m.id === I.guidFrom(was)) { st.m.id = I.guidFrom(v); el('id').value = st.m.id; }
          }
          st.m[k] = k === 'id' ? v.trim().toUpperCase() : v;
          drawPreview(); drawProblems();
        });
      }
      el('newid').addEventListener('click', () => {
        keep('Make a new app id');
        const b = new Uint8Array(16);
        crypto.getRandomValues(b);
        st.m.id = I.guidFromBytes(b);
        el('id').value = st.m.id;
        drawProblems();
        toast('A new random app id. Keep it once you publish the installer.');
      });
      const scope = el('scope');
      for (const b of $$('button', scope)) b.addEventListener('click', () => {
        if (st.m.scope === b.dataset.value) return;
        keep('Change who it installs for');
        st.m.scope = b.dataset.value;
        drawScope(); drawPreview(); drawProblems();
      });
      const drawScope = () => { for (const b of $$('button', scope)) b.setAttribute('aria-pressed', String(b.dataset.value === st.m.scope)); };

      // ---------- the payload
      const drawFiles = () => {
        const list = el('list');
        const t = I.totals(st.m);
        el('count').textContent = `${t.count} ${t.count === 1 ? 'file' : 'files'}`;
        el('sum').textContent = t.count ? `What the installer puts on the PC: ${kb(t.bytes)} in ${t.count} ${t.count === 1 ? 'file' : 'files'}${t.unknown ? `, ${t.unknown} of unknown size` : ''}.` : 'What the installer puts on the PC. Add files or a folder, or start from this app.';
        const shown = st.m.files.filter((f) => !st.filter || st.filter(f.path));
        list.innerHTML = shown.slice(0, 400).map((f) => `<div class="tinsfile" role="listitem" data-path="${esc(f.path)}">${icon(f.path === st.m.exe ? 'play' : /\.exe$/i.test(f.path) ? 'windows' : f.path.includes('/') ? 'folder' : 'file', 's')}<span class="w" title="${esc(f.path)}"><b>${esc(f.path.split('/').pop())}</b>${f.path.includes('/') ? `<span class="cap">${esc(f.path.slice(0, f.path.lastIndexOf('/')))}</span>` : ''}</span><span class="cap tinssz">${esc(kb(f.size))}</span><button type="button" class="btn icon text" data-rm aria-label="Remove ${esc(f.path)}" title="Remove">${icon('trash', 's')}</button></div>`).join('') + (shown.length > 400 ? `<p class="cap">${shown.length - 400} more files match. Search to narrow the list.</p>` : '');
        el('none').hidden = !(st.m.files.length && !shown.length);
        el('clear').disabled = !st.m.files.length;
        drawExe();
      };
      el('list').addEventListener('click', (e) => {
        const b = e.target.closest('[data-rm]');
        if (!b) return;
        const path = b.closest('[data-path]').dataset.path;
        keep('Remove ' + path);
        st.m.files = st.m.files.filter((f) => f.path !== path);
        if (st.m.exe === path) st.m.exe = (st.m.files.find((f) => /\.exe$/i.test(f.path)) || {}).path || '';
        drawFiles(); drawProblems();
        toast(`Removed ${path}. Undo puts it back.`);
      });
      B.wireSearch($('.search', el('find')), (s) => { st.filter = s.test && s.query ? s.test : null; drawFiles(); });
      const drawExe = () => {
        const exes = st.m.files.filter((f) => /\.(exe|bat|cmd)$/i.test(f.path));
        const box = el('exe');
        if (!exes.length) { box.innerHTML = `<p class="cap">${icon('info', 's')} Add a program (.exe) to the payload to pick it here.</p>`; return; }
        const opts = exes.map((f) => ({ id: f.path, label: f.path, icon: 'windows' }));
        const at = Math.max(0, opts.findIndex((o) => o.id === st.m.exe));
        box.innerHTML = `<div class="combo">
  <button type="button" class="combo-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="Program to start">${icon('windows', 's')}<span>${esc(opts[at].label)}</span>${icon('chev')}</button>
  <div class="pop" hidden><div class="search" role="search"><div class="filter"><label class="field">${icon('search', 's')}<span class="vh">Filter program options</span><input type="search" placeholder="Filter options" autocomplete="off" spellcheck="false"></label><button type="button" class="rx" aria-pressed="false" aria-label="Search with a pattern (regular expression)" title="Search with a pattern">${icon('regex')}</button></div><div class="rxhelp" hidden></div></div>
    <div class="opts" role="listbox" aria-label="Program to start">${opts.map((o, n) => `<button type="button" role="option" aria-selected="${n === at}" data-value="${esc(o.id)}" data-label="${esc(o.label)}" data-icon="windows">${icon('windows', 's')}<span>${esc(o.label)}</span>${icon('check', 's tick')}</button>`).join('')}</div>
    <p class="empty" hidden>No option matches.</p></div></div>`;
        if (!st.m.exe) st.m.exe = opts[0].id;
        B.wireCombo($('.combo', box), (v) => { if (v === st.m.exe) return; keep('Change the program to start'); st.m.exe = v; drawFiles(); drawProblems(); });
      };
      const addList = (list, how) => {
        if (!list.length) return;
        keep(how);
        const n = I.addFiles(st.m, list);
        drawFiles(); drawProblems();
        el('note').textContent = `${how}: ${n} new ${n === 1 ? 'file' : 'files'}, ${list.length - n} replaced. Only their names and sizes are used.`;
      };
      const fromInput = (input, how) => {
        const files = [...input.files].map((f) => {
          const rel = f.webkitRelativePath || f.name;
          // A picked folder's own name is the first part; the installer starts inside it.
          return { path: f.webkitRelativePath ? rel.slice(rel.indexOf('/') + 1) : rel, size: f.size };
        });
        input.value = '';
        addList(files, how);
      };
      el('addfiles').addEventListener('click', () => el('files').click());
      el('files').addEventListener('change', () => fromInput(el('files'), 'Add files'));
      el('adddir').addEventListener('click', () => el('dir').click());
      el('dir').addEventListener('change', () => fromInput(el('dir'), 'Add a folder'));
      el('clear').addEventListener('click', () => {
        if (!st.m.files.length) return;
        keep('Clear the payload');
        st.m.files = []; st.m.exe = '';
        drawFiles(); drawProblems();
        toast('The payload is empty. Undo puts the files back.');
      });
      // A dropped folder is walked by name; files are never opened.
      const walk = (entry, prefix, out) => new Promise((done) => {
        if (entry.isFile) { entry.file((f) => { out.push({ path: prefix + f.name, size: f.size }); done(); }, () => done()); return; }
        if (!entry.isDirectory) { done(); return; }
        const reader = entry.createReader();
        const all = [];
        const more = () => reader.readEntries(async (batch) => {
          if (!batch.length) { for (const c of all) await walk(c, `${prefix}${entry.name}/`, out); done(); return; }
          all.push(...batch); more();
        }, () => done());
        more();
      });
      panel.addEventListener('dragover', (e) => { if (!panel.hidden && [...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); panel.classList.add('dropping'); } });
      panel.addEventListener('dragleave', (e) => { if (!panel.contains(e.relatedTarget)) panel.classList.remove('dropping'); });
      panel.addEventListener('drop', async (e) => {
        if (!e.dataTransfer?.files?.length) return;
        e.preventDefault(); e.stopPropagation();
        panel.classList.remove('dropping');
        const out = [];
        const items = [...(e.dataTransfer.items || [])].map((i) => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null)).filter(Boolean);
        if (items.length) {
          const one = items.length === 1 && items[0].isDirectory;
          for (const it of items) {
            if (one) {
              // One folder dropped: its contents are the payload, without the folder's own name.
              const reader = it.createReader();
              const kids = [];
              await new Promise((done) => { const more = () => reader.readEntries((b) => { if (!b.length) { done(); return; } kids.push(...b); more(); }, () => done()); more(); });
              for (const k of kids) await walk(k, '', out);
            } else await walk(it, '', out);
          }
        } else for (const f of e.dataTransfer.files) out.push({ path: f.name, size: f.size });
        addList(out, 'Drop files');
      });

      // ---------- the setup flow
      const pageOf = (id) => I.PAGES.find((p) => p.id === id);
      const shownPages = () => I.PAGES.filter((p) => st.m.pages[p.id].show);
      const drawPages = () => {
        el('pages').innerHTML = I.PAGES.map((p, n) => `<button type="button" role="tab" class="tinspage${st.m.pages[p.id].show ? '' : ' off'}" aria-selected="${p.id === st.page}" data-page="${p.id}">${icon(p.icon, 's')}<span><b>${n + 1}</b> ${esc(p.label)}</span>${st.m.pages[p.id].show ? '' : '<span class="chip mute">Hidden</span>'}</button>`).join('');
        const n = shownPages().length;
        el('pagecount').textContent = `${n} of ${I.PAGES.length} pages shown`;
      };
      el('pages').addEventListener('click', (e) => {
        const b = e.target.closest('[data-page]');
        if (!b) return;
        st.page = b.dataset.page;
        drawFlow();
      });
      el('pages').addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        const ids = I.PAGES.map((p) => p.id);
        st.page = ids[(ids.indexOf(st.page) + (e.key === 'ArrowRight' ? 1 : ids.length - 1)) % ids.length];
        drawFlow();
        $(`[data-page="${st.page}"]`, el('pages'))?.focus();
      });
      const drawPreview = () => {
        const p = pageOf(st.page);
        const pg = st.m.pages[p.id];
        el('pvtitle').textContent = `${st.m.name || 'App'} Setup`;
        el('pvhead').textContent = I.fill(pg.head, st.m);
        el('pvtext').textContent = I.fill(pg.text, st.m);
        const f = el('pvfield');
        f.hidden = false;
        if (p.id === 'folder') f.innerHTML = `${icon('folder', 's')}<code>${esc(I.installDirShown(st.m))}</code>`;
        else if (p.id === 'licence') f.innerHTML = `<pre>${esc((st.m.licence || 'Add the licence text below.').slice(0, 600))}</pre>`;
        else if (p.id === 'shortcuts') f.innerHTML = `${st.m.options.startMenu ? `${icon('check', 's')}<span>Start menu folder: ${esc(st.m.name)}</span>` : ''}${st.m.options.desktop ? `${icon('check', 's')}<span>A shortcut on the desktop</span>` : ''}` || '<span>No shortcuts</span>';
        else if (p.id === 'installing') f.innerHTML = '<i class="tinsprog"><b></b></i>';
        else if (p.id === 'finish' && st.m.options.run && st.m.exe) f.innerHTML = `${icon('check', 's')}<span>Start ${esc(st.m.name)}</span>`;
        else { f.hidden = true; f.innerHTML = ''; }
        el('preview').classList.toggle('off', !pg.show);
        const shown = shownPages();
        const at = shown.findIndex((x) => x.id === p.id);
        el('pvback').disabled = at <= 0;
        $('span', el('pvnext')).textContent = p.id === 'finish' ? 'Finish' : p.id === 'ready' ? 'Install' : 'Next';
      };
      const step = (by) => {
        const shown = shownPages();
        let at = shown.findIndex((x) => x.id === st.page);
        if (at < 0) at = 0;
        const to = shown[Math.max(0, Math.min(shown.length - 1, at + by))];
        if (to) { st.page = to.id; drawFlow(); }
      };
      el('pvback').addEventListener('click', () => step(-1));
      el('pvnext').addEventListener('click', () => { if (st.page === 'finish') { toast('That is the last page.'); return; } step(1); });
      const drawEdit = () => {
        const p = pageOf(st.page);
        const pg = st.m.pages[p.id];
        const sw = el('show');
        sw.setAttribute('aria-checked', String(pg.show));
        sw.setAttribute('aria-disabled', String(!!p.fixed));
        el('showcap').textContent = p.fixed ? 'This page always shows: it is where the files are copied.' : 'Hidden pages keep their defaults and are skipped.';
        if (document.activeElement !== el('phead')) el('phead').value = pg.head;
        if (document.activeElement !== el('ptext')) el('ptext').value = pg.text;
        el('licwrap').hidden = p.id !== 'licence';
        if (document.activeElement !== el('licence')) el('licence').value = st.m.licence;
      };
      wireSwitch(el('show'), (on) => {
        const p = pageOf(st.page);
        if (p.fixed) return;
        keep(on ? `Show the ${p.label} page` : `Hide the ${p.label} page`);
        st.m.pages[p.id].show = on;
        drawFlow(); drawProblems();
      });
      el('phead').addEventListener('input', () => { typed('Change the page title'); st.m.pages[st.page].head = el('phead').value; drawPreview(); drawProblems(); });
      el('ptext').addEventListener('input', () => { typed('Change the page words'); st.m.pages[st.page].text = el('ptext').value; drawPreview(); drawProblems(); });
      el('pdefault').addEventListener('click', () => {
        const p = pageOf(st.page);
        keep('Put the default words back');
        st.m.pages[p.id].head = p.head; st.m.pages[p.id].text = p.text;
        el('phead').value = p.head; el('ptext').value = p.text;
        drawPreview(); drawProblems();
      });
      el('licence').addEventListener('input', () => { typed('Change the licence'); st.m.licence = el('licence').value; drawPreview(); drawProblems(); });
      el('licopen').addEventListener('click', () => el('licfile').click());
      el('licfile').addEventListener('change', async () => {
        const f = el('licfile').files[0];
        el('licfile').value = '';
        if (!f) return;
        if (f.size > 200000) { toast('That licence file is over 200 KB. Pick the plain text licence.', { kind: 'warn' }); return; }
        keep('Read a licence file');
        st.m.licence = await f.text();
        el('licence').value = st.m.licence;
        drawPreview(); drawProblems();
        toast(`Read ${f.name} as the licence.`);
      });
      const drawFlow = () => { drawPages(); drawPreview(); drawEdit(); };

      // ---------- options
      for (const b of $$('[data-ins-opt]', panel)) wireSwitch(b, (on) => {
        const k = b.dataset.insOpt;
        keep(`${on ? 'Turn on' : 'Turn off'} ${$('#' + b.getAttribute('aria-labelledby'), panel).textContent.toLowerCase()}`);
        st.m.options[k] = on;
        drawPreview(); drawProblems();
      });
      const drawOpts = () => { for (const b of $$('[data-ins-opt]', panel)) b.setAttribute('aria-checked', String(!!st.m.options[b.dataset.insOpt])); };

      // ---------- formats, problems and the script
      const fmts = $$('.tinsfmt', el('fmts'));
      for (const b of fmts) b.addEventListener('click', () => {
        if (b.getAttribute('aria-disabled') === 'true') { toast(I.FORMATS.find((f) => f.id === b.dataset.value).why); return; }
        st.fmt = b.dataset.value;
        for (const x of fmts) x.setAttribute('aria-checked', String(x === b));
        hideOut(); drawProblems();
      });
      B.wireSearch($('.search', el('ffind')), (s) => {
        let shown = 0;
        for (const b of fmts) { b.hidden = !!(s.query && s.test && !s.test(b.dataset.x)); if (!b.hidden) shown++; }
        el('fnone').hidden = shown > 0;
      });
      const FIELD_EL = { name: 'name', version: 'version', publisher: 'publisher', url: 'url', folder: 'folder', output: 'output', id: 'id', files: 'addfiles', exe: 'exe', licence: 'licence' };
      const drawProblems = () => {
        const all = I.check(st.m, st.fmt);
        const errs = all.filter((p) => p.level === 'error');
        const box = el('probs');
        for (const k of FIELDS) el(k).removeAttribute('aria-invalid');
        for (const p of errs) if (FIELDS.includes(p.field)) el(p.field).setAttribute('aria-invalid', 'true');
        box.innerHTML = all.length ? all.slice(0, 8).map((p) => `<button type="button" class="tinsp ${p.level === 'error' ? 'bad' : 'warn'}" data-field="${esc(p.field)}">${icon(p.level === 'error' ? 'warn' : 'info', 's')}<span>${esc(p.text)}</span></button>`).join('') + (all.length > 8 ? `<p class="cap">${all.length - 8} more.</p>` : '') : `<p class="tinsp ok">${icon('check', 's')}<span>Ready to write.</span></p>`;
        el('write').disabled = errs.length > 0;
        return errs;
      };
      el('probs').addEventListener('click', (e) => {
        const b = e.target.closest('[data-field]');
        if (!b) return;
        const f = b.dataset.field;
        if (f === 'licence') { st.page = 'licence'; drawFlow(); el('licence').focus(); return; }
        const target = FIELD_EL[f] && el(FIELD_EL[f]);
        if (target) { (target.matches('input,textarea,button') ? target : $('button', target) || target).focus(); target.scrollIntoView({ block: 'center', behavior: B.moving() ? 'smooth' : 'auto' }); }
      });
      el('write').addEventListener('click', () => {
        const r = I.write(st.m, st.fmt);
        if (!r.ok) { drawProblems(); toast(r.problems[0].text, { kind: 'warn' }); return; }
        st.last = r;
        const show = () => {
          el('out').textContent = r.text;
          el('outname').textContent = r.file;
          el('how').textContent = `${r.format.how} Put the files in a folder named ${st.m.source} next to it${st.m.pages.licence.show ? ', with licence.txt' : ''}.`;
          $('span', el('dllic')).textContent = st.fmt === 'wix' ? 'Save the licence as licence.rtf' : 'Save licence.txt';
          el('dllic').parentElement.hidden = !st.m.pages.licence.show;
          el('done').hidden = false;
          el('done').scrollIntoView({ block: 'nearest', behavior: B.moving() ? 'smooth' : 'auto' });
          toast(`${r.format.name} script written: ${r.text.split('\n').length} lines.`);
        };
        if (!B.moving()) { show(); return; }
        const burst = el('burst');
        burst.hidden = false;
        burst.classList.remove('go');
        void burst.offsetWidth;
        burst.classList.add('go');
        setTimeout(() => { burst.hidden = true; burst.classList.remove('go'); show(); }, 1100);
      });
      el('copy').addEventListener('click', () => st.last && copyText(st.last.text, `The ${st.last.format.name} script is copied.`));
      el('dl').addEventListener('click', () => st.last && saveBlob(new Blob([st.last.text], { type: 'text/plain' }), st.last.file));
      el('dllic').addEventListener('click', () => {
        if (st.fmt === 'wix') {
          // WiX shows the licence from an RTF file: plain paragraphs with braces and backslashes escaped.
          const body = st.m.licence.replace(/\\/g, '\\\\').replace(/[{}]/g, (c) => '\\' + c).replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0) > 32767 ? c.charCodeAt(0) - 65536 : c.charCodeAt(0)}?`).replace(/\r?\n/g, '\\par\n');
          saveBlob(new Blob([`{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Segoe UI;}}\\fs20\n${body}\n}`], { type: 'application/rtf' }), 'licence.rtf');
        } else saveBlob(new Blob([st.m.licence.replace(/\r?\n/g, '\r\n')], { type: 'text/plain' }), 'licence.txt');
      });

      // ---------- projects
      el('app').addEventListener('click', () => {
        keep('Start from this app');
        st.m = I.defaults({ name: app.name || 'Bambu Studio Glass', version: app.version || '0.1.0', files: app.files || [] });
        Object.assign(st.m, { publisher: app.publisher || '', url: app.url || '', folder: app.folder || st.m.folder, output: app.output || st.m.output });
        st.m.exe = (st.m.files[0] || {}).path || '';
        drawAll();
        el('note').textContent = app.from ? `Started from ${app.from}: its portable app is the one file, by name and size. Nothing was downloaded.` : 'Started from this app. No checked release was found, so add the files yourself.';
      });
      el('new').addEventListener('click', () => { keep('Start a new project'); st.m = I.defaults(); st.page = 'welcome'; drawAll(); el('note').textContent = 'A new, empty project.'; });
      el('save').addEventListener('click', () => { saveBlob(new Blob([I.save(st.m)], { type: 'application/json' }), `${st.m.output || 'installer'}.installer.json`); toast('The project is saved. Open it here again to carry on.'); });
      el('open').addEventListener('click', () => el('openfile').click());
      el('openfile').addEventListener('change', async () => {
        const f = el('openfile').files[0];
        el('openfile').value = '';
        if (!f) return;
        if (f.size > 8 * 1048576) { toast('That file is over 8 MB, too big for an installer project.', { kind: 'warn' }); return; }
        try {
          const m = I.open(await f.text());
          keep('Open a project');
          st.m = m; st.page = 'welcome';
          drawAll();
          el('note').textContent = `Opened ${f.name}.`;
        } catch (err) { toast(err.message, { kind: 'warn' }); }
      });

      const drawFields = () => { for (const k of FIELDS) if (document.activeElement !== el(k)) el(k).value = st.m[k] || ''; };
      const drawAll = () => { drawFields(); drawScope(); drawFiles(); drawFlow(); drawOpts(); drawProblems(); hideOut(); };
      // The first look: this app's own project, so every part shows something real.
      st.m = I.defaults({ name: app.name || 'Bambu Studio Glass', version: app.version || '0.1.0', files: app.files || [] });
      Object.assign(st.m, { publisher: app.publisher || '', url: app.url || '', folder: app.folder || st.m.folder, output: app.output || st.m.output });
      st.m.exe = (st.m.files[0] || {}).path || '';
      st.m.licence = '';
      st.m.pages.licence.show = false;
      drawAll();
    }

    // ================================================================ Requests
    // Reads a request collection or a curl command and writes each request as a command to copy.
    // Nothing is sent and nothing is kept: the collection lives in this tab only.
    function wireRequests(panel) {
      const R = window.BSG_REQUESTS;
      if (!panel || !R) return;
      const el = (k) => $(`[data-rq="${k}"]`, panel);
      const st = { model: null, sel: null, fmt: 'curl', hide: true, hist: [], filter: null, reveal: new Set(), typing: 0 };
      const all = () => (st.model ? st.model.folders.flatMap((f) => f.requests.map((r) => ({ r, f }))) : []);
      const cur = () => (all().find((x) => x.r.id === st.sel) || {}).r || null;
      const pathOf = (url) => String(url).replace(/^\{\{\s*[\w.-]+\s*\}\}/, '').replace(/^https?:\/\/[^/]+/, '') || '/';

      // ---------- undo
      const snap = () => JSON.stringify({ model: st.model, sel: st.sel });
      const keep = (label) => {
        st.hist.push({ label, s: snap() });
        if (st.hist.length > 40) st.hist.shift();
        el('undo').disabled = false;
      };
      const typed = (label) => {
        if (!st.typing) keep(label);
        clearTimeout(st.typing);
        st.typing = setTimeout(() => { st.typing = 0; }, 900);
      };
      el('undo').addEventListener('click', () => {
        const h = st.hist.pop();
        if (!h) return;
        const back = JSON.parse(h.s);
        st.model = back.model; st.sel = back.sel;
        el('undo').disabled = !st.hist.length;
        drawAll();
        toast('Undone: ' + h.label);
      });

      // ---------- the house combo, set from code
      const setCombo = (box, value) => {
        const comboEl = $('.combo', box);
        let pick = null;
        for (const o of $$('.opts button', comboEl)) { const on = o.dataset.value === value; o.setAttribute('aria-selected', String(on)); if (on) pick = o; }
        if (!pick) return;
        const btn = $('.combo-btn', comboEl);
        $('span', btn).textContent = pick.dataset.label;
        const svg = $('svg', btn);
        if (svg) svg.outerHTML = icon(pick.dataset.icon, 's');
      };

      // ---------- the list
      const drawList = () => {
        const list = el('list');
        const rows = all();
        el('count').textContent = `${rows.length} request${rows.length === 1 ? '' : 's'}`;
        let shown = 0;
        list.innerHTML = st.model ? st.model.folders.map((f) => {
          const items = f.requests.filter((r) => !st.filter || st.filter([r.method, r.name, r.url, f.name].join(' ')));
          shown += items.length;
          if (!items.length) return '';
          return `<div class="trqgroup"><h3>${icon('folder', 's')}<span>${esc(f.name)}</span></h3>${items.map((r) => `<button type="button" role="option" class="trqitem" data-id="${esc(r.id)}" title="${esc(r.method + ' ' + r.name)}" aria-selected="${r.id === st.sel}"><span class="chip mute apimeth">${icon(r.method === 'GET' || r.method === 'HEAD' ? 'download' : r.method === 'DELETE' ? 'trash' : r.method === 'OPTIONS' ? 'info' : 'upload', 's')}<span>${esc(r.method)}</span></span><span class="trqname">${esc(r.name)}</span><span class="cap trqpath">${esc(pathOf(r.url))}</span></button>`).join('')}</div>`;
        }).join('') : '';
        el('none').hidden = !rows.length || shown > 0;
      };
      el('list').addEventListener('click', (e) => {
        const b = e.target.closest('[data-id]');
        if (!b) return;
        st.sel = b.dataset.id;
        drawList(); drawEditor(); drawOut();
      });
      B.wireSearch($('.search', el('find')), (s) => { st.filter = s.test; drawList(); });

      // ---------- the request editor
      const headRow = (h, i) => `<div class="trqh" data-i="${i}"><button type="button" class="switch" role="switch" aria-checked="${!h.disabled}" aria-label="Send the ${esc(h.key || 'new')} header" data-h="on"><span class="thumb">${icon('check', 's')}</span></button><input type="text" value="${esc(h.key)}" data-h="key" aria-label="Header name" placeholder="Name" spellcheck="false"><input type="text" value="${esc(h.value)}" data-h="value" aria-label="Header value" placeholder="Value" spellcheck="false"><button type="button" class="btn text icon" data-h="del" aria-label="Remove the ${esc(h.key || 'new')} header" title="Remove">${icon('trash', 's')}</button></div>`;
      const drawHeads = (r) => {
        el('heads').innerHTML = r.headers.map(headRow).join('') || '<p class="cap">No headers of its own.</p>';
        el('hcount').textContent = String(r.headers.length);
      };
      const authField = (k, label, value, secret) => `<label class="twafield"><span>${esc(label)}</span><input type="${secret ? 'password' : 'text'}" value="${esc(value || '')}" data-af="${k}" spellcheck="false" autocomplete="off"></label>`;
      const drawAuth = (r) => {
        const a = r.auth;
        setCombo(el('auth'), a ? a.type : 'inherit');
        const f = el('authf');
        if (!a) {
          const c = st.model && st.model.auth;
          f.innerHTML = `<p class="cap">${c && c.type === 'apikey' ? `The collection adds the ${esc(c.key)} header.` : c && c.type === 'bearer' ? 'The collection adds a bearer token.' : c && c.type === 'basic' ? 'The collection adds a user name and password.' : 'The collection has no sign-in.'}</p>`;
        } else if (a.type === 'apikey') f.innerHTML = authField('key', 'Header name', a.key) + authField('value', 'Value', a.value, true);
        else if (a.type === 'bearer') f.innerHTML = authField('token', 'Token', a.token, true);
        else if (a.type === 'basic') f.innerHTML = authField('username', 'User name', a.username) + authField('password', 'Password', a.password, true);
        else f.innerHTML = '<p class="cap">This request sends no sign-in.</p>';
      };
      const drawBody = (r) => {
        for (const b of $$('button', el('bodymode'))) b.setAttribute('aria-pressed', String(b.dataset.value === r.body.mode));
        el('rawwrap').hidden = r.body.mode !== 'raw';
        el('filewrap').hidden = r.body.mode !== 'file';
        if (r.body.mode === 'raw') el('raw').value = r.body.raw;
        if (r.body.mode === 'file') el('filename').value = r.body.raw;
      };
      const drawEditor = () => {
        const r = cur();
        el('editor').hidden = !r;
        el('noreq').hidden = Boolean(r);
        el('dup').disabled = el('del').disabled = !r;
        if (!r) return;
        el('name').value = r.name;
        el('url').value = r.url;
        setCombo(el('method'), r.method);
        drawHeads(r); drawBody(r); drawAuth(r);
        el('doc').textContent = r.doc || '';
        el('doc').hidden = !r.doc;
      };
      el('name').addEventListener('input', () => { const r = cur(); if (!r) return; typed('Rename'); r.name = el('name').value; drawList(); });
      el('url').addEventListener('input', () => { const r = cur(); if (!r) return; typed('Change the address'); r.url = el('url').value; drawList(); drawOut(); });
      B.wireCombo($('.combo', el('method')), (v) => { const r = cur(); if (!r || r.method === v) return; keep('Change the method'); r.method = v; drawList(); drawOut(); });
      B.wireCombo($('.combo', el('auth')), (v) => {
        const r = cur();
        if (!r) return;
        keep('Change the sign-in');
        r.auth = v === 'inherit' ? null : v === 'none' ? { type: 'none' } : v === 'apikey' ? { type: 'apikey', key: 'x-api-key', value: '', in: 'header' } : v === 'bearer' ? { type: 'bearer', token: '' } : { type: 'basic', username: '', password: '' };
        drawAuth(r); drawOut();
      });
      el('authf').addEventListener('input', (e) => { const r = cur(); const k = e.target.dataset.af; if (!r || !r.auth || !k) return; typed('Change the sign-in'); r.auth[k] = e.target.value; drawOut(); });
      el('heads').addEventListener('input', (e) => {
        const r = cur(); const row = e.target.closest('[data-i]'); const k = e.target.dataset.h;
        if (!r || !row || (k !== 'key' && k !== 'value')) return;
        typed('Change a header');
        r.headers[Number(row.dataset.i)][k] = e.target.value;
        drawOut();
      });
      el('heads').addEventListener('click', (e) => {
        const b = e.target.closest('[data-h]'); const r = cur(); const row = e.target.closest('[data-i]');
        if (!b || !r || !row) return;
        const i = Number(row.dataset.i);
        if (b.dataset.h === 'on') { keep('Turn a header on or off'); r.headers[i].disabled = !r.headers[i].disabled; b.setAttribute('aria-checked', String(!r.headers[i].disabled)); }
        if (b.dataset.h === 'del') { keep('Remove a header'); r.headers.splice(i, 1); drawHeads(r); }
        drawOut();
      });
      el('addh').addEventListener('click', () => {
        const r = cur(); if (!r) return;
        keep('Add a header');
        r.headers.push({ key: '', value: '', disabled: false });
        drawHeads(r);
        const inputs = $$('[data-h="key"]', el('heads'));
        inputs[inputs.length - 1].focus();
      });
      for (const b of $$('button', el('bodymode'))) b.addEventListener('click', () => {
        const r = cur(); if (!r || r.body.mode === b.dataset.value) return;
        keep('Change the body');
        r.body = { mode: b.dataset.value, raw: b.dataset.value === 'none' ? '' : r.body.mode === b.dataset.value ? r.body.raw : '' };
        drawBody(r); drawOut();
      });
      el('raw').addEventListener('input', () => { const r = cur(); if (!r) return; typed('Change the body'); r.body.raw = el('raw').value; drawOut(); });
      el('filename').addEventListener('input', () => { const r = cur(); if (!r) return; typed('Change the body'); r.body.raw = el('filename').value; drawOut(); });

      // ---------- new, duplicate, delete
      const ensureModel = () => { if (!st.model) st.model = { name: 'My requests', variables: [], auth: null, folders: [], notes: [] }; };
      const addRequest = (r, label) => {
        ensureModel();
        keep(label);
        const holder = st.model.folders.find((f) => f.requests.some((x) => x.id === st.sel)) || st.model.folders[0] || (st.model.folders.push({ name: st.model.name, requests: [] }), st.model.folders[0]);
        const at = holder.requests.findIndex((x) => x.id === st.sel);
        holder.requests.splice(at < 0 ? holder.requests.length : at + 1, 0, r);
        st.sel = r.id;
        drawAll();
      };
      el('new').addEventListener('click', () => { addRequest(R.blankRequest(), 'New request'); el('url').focus(); });
      el('dup').addEventListener('click', () => { const r = cur(); if (r) addRequest(R.copyRequest(r), 'Duplicate'); });
      el('del').addEventListener('click', () => {
        const r = cur(); if (!r) return;
        keep('Delete ' + r.name);
        const f = st.model.folders.find((x) => x.requests.includes(r));
        const i = f.requests.indexOf(r);
        f.requests.splice(i, 1);
        const next = f.requests[i] || f.requests[i - 1] || (all()[0] || {}).r;
        st.sel = next ? next.id : null;
        drawAll();
        toast(`Deleted ${r.name}. Undo brings it back.`);
      });

      // ---------- variables
      const drawVars = () => {
        const vars = st.model ? st.model.variables : [];
        el('vars').innerHTML = vars.map((v, i) => {
          const secret = R.isSecret(v.key) && !st.reveal.has(v.key);
          return `<div class="trqv" data-i="${i}"><input type="text" value="${esc(v.key)}" data-v="key" aria-label="Variable name" placeholder="name" spellcheck="false"><input type="${secret ? 'password' : 'text'}" value="${esc(v.value)}" data-v="value" aria-label="Value of ${esc(v.key || 'the new variable')}" placeholder="value" spellcheck="false" autocomplete="off">${R.isSecret(v.key) ? `<button type="button" class="btn text icon" data-v="show" aria-pressed="${!secret}" aria-label="${secret ? 'Show' : 'Hide'} the value of ${esc(v.key)}" title="${secret ? 'Show' : 'Hide'}">${icon(secret ? 'lock' : 'unlock', 's')}</button>` :'<span class="trqvpad" aria-hidden="true"></span>'}<button type="button" class="btn text icon" data-v="del" aria-label="Remove ${esc(v.key || 'the new variable')}" title="Remove">${icon('trash', 's')}</button></div>`;
        }).join('') || '<p class="cap">No variables yet.</p>';
      };
      el('vars').addEventListener('input', (e) => {
        const row = e.target.closest('[data-i]'); const k = e.target.dataset.v;
        if (!st.model || !row || (k !== 'key' && k !== 'value')) return;
        typed('Change a variable');
        st.model.variables[Number(row.dataset.i)][k] = e.target.value;
        drawOut();
      });
      el('vars').addEventListener('change', (e) => { if (e.target.dataset.v === 'key') drawVars(); });
      el('vars').addEventListener('click', (e) => {
        const b = e.target.closest('[data-v]'); const row = e.target.closest('[data-i]');
        if (!b || !row || !st.model) return;
        const v = st.model.variables[Number(row.dataset.i)];
        if (b.dataset.v === 'show') { if (st.reveal.has(v.key)) st.reveal.delete(v.key); else st.reveal.add(v.key); drawVars(); }
        if (b.dataset.v === 'del') { keep('Remove ' + (v.key || 'a variable')); st.model.variables.splice(Number(row.dataset.i), 1); drawVars(); drawOut(); }
      });
      el('addv').addEventListener('click', () => {
        ensureModel();
        keep('Add a variable');
        st.model.variables.push({ key: '', value: '' });
        drawVars();
        const inputs = $$('[data-v="key"]', el('vars'));
        inputs[inputs.length - 1].focus();
      });

      // ---------- the command
      let outText = '';
      const drawOut = () => {
        const r = cur();
        const miss = el('miss'), prob = el('prob');
        if (!r) { el('out').textContent = 'Pick a request to see it as a command.'; outText = ''; miss.hidden = prob.hidden = true; el('copy').disabled = true; return; }
        const done = R.resolve(r, st.model);
        const fmt = R.FORMATS.find((f) => f.id === st.fmt) || R.FORMATS[0];
        outText = fmt.write(done, { hideSecrets: st.hide });
        el('out').textContent = outText;
        miss.hidden = !done.missing.length;
        miss.innerHTML = done.missing.length ? `<span class="cap">No value yet for</span>${done.missing.map((k) => `<button type="button" class="chip warn" data-miss="${esc(k)}" title="Add ${esc(k)} to the variables">${icon('plus', 's')}<span>${esc(k)}</span></button>`).join('')}` : '';
        prob.hidden = !done.problem;
        prob.textContent = done.problem;
        el('copy').disabled = Boolean(done.problem);
      };
      el('miss').addEventListener('click', (e) => {
        const b = e.target.closest('[data-miss]');
        if (!b) return;
        ensureModel();
        keep('Add ' + b.dataset.miss);
        st.model.variables.push({ key: b.dataset.miss, value: '' });
        drawVars(); drawOut();
        const inputs = $$('[data-v="value"]', el('vars'));
        inputs[inputs.length - 1].focus();
      });
      for (const b of $$('button', el('fmt'))) b.addEventListener('click', () => {
        st.fmt = b.dataset.value;
        for (const x of $$('button', el('fmt'))) x.setAttribute('aria-pressed', String(x === b));
        drawOut();
      });
      wireSwitch(el('hide'), (on) => { st.hide = on; drawOut(); });
      el('copy').addEventListener('click', () => {
        if (!outText) return;
        const r = cur();
        const done = r && R.resolve(r, st.model);
        copyText(outText, done && done.missing.length ? `Copied. Fill in ${done.missing.join(', ')} before you run it.` : st.hide && done && done.secret.length ? 'Copied, with the secrets hidden. Turn the switch off to copy them too.' : 'The command is copied');
      });

      // ---------- opening and saving
      const load = (text, from) => {
        let m;
        try { m = R.readCollection(text); } catch (err) { toast(err.message); el('note').textContent = `${from} could not be read: ${err.message}`; return; }
        if (st.model) keep('Open ' + m.name);
        st.model = m;
        st.reveal.clear();
        st.sel = (all()[0] || {}).r ? all()[0].r.id : null;
        const n = all().length;
        el('note').textContent = `${m.name}: ${n} request${n === 1 ? '' : 's'} in ${m.folders.length} folder${m.folders.length === 1 ? '' : 's'}, opened from ${from}.${m.notes.length ? ' ' + m.notes.slice(0, 3).join('. ') + '.' : ''}`;
        drawAll();
      };
      const door = $('#rq-door', panel);
      el('door').addEventListener('click', () => { if (door) load(door.textContent, 'the door monitor'); });
      el('open').addEventListener('click', () => el('file').click());
      const readFile = (file) => {
        if (!file) return;
        if (file.size > 8 * 1048576) { toast('That file is over 8 MB, too big for a collection.'); return; }
        file.text().then((t) => load(t, file.name), () => toast('That file could not be read.'));
      };
      el('file').addEventListener('change', () => { readFile(el('file').files[0]); el('file').value = ''; });
      panel.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); panel.classList.add('trqover'); } });
      panel.addEventListener('dragleave', (e) => { if (e.target === panel) panel.classList.remove('trqover'); });
      panel.addEventListener('drop', (e) => {
        if (!e.dataTransfer || !e.dataTransfer.files.length) return;
        e.preventDefault();
        panel.classList.remove('trqover');
        readFile(e.dataTransfer.files[0]);
      });
      el('save').addEventListener('click', () => {
        if (!st.model) { toast('Open or start a collection first.'); return; }
        const name = (st.model.name.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'requests') + '.postman_collection.json';
        saveBlob(new Blob([JSON.stringify(R.writeCollection(st.model), null, 2) + '\n'], { type: 'application/json' }), name);
        toast(`Saved as ${name}, with passwords, keys and tokens left empty`);
      });
      el('curlbtn').addEventListener('click', () => {
        const open = el('curlbox').hidden;
        el('curlbox').hidden = !open;
        el('curlbtn').setAttribute('aria-expanded', String(open));
        if (open) el('curl').focus();
      });
      el('curlread').addEventListener('click', () => {
        let got;
        try { got = R.fromCurl(el('curl').value.trim()); } catch (err) { el('curlcap').textContent = err.message; return; }
        addRequest(got.request, 'Add from curl');
        el('curlcap').textContent = got.ignored.length ? `Added. Left out: ${got.ignored.join(' ')}.` : 'Added as a new request.';
        el('curl').value = '';
      });

      const drawAll = () => { drawList(); drawEditor(); drawVars(); drawOut(); };
      if (door) load(door.textContent, 'the door monitor');
      else drawAll();
      st.hist = [];
      el('undo').disabled = true;
    }

    // ================================================================ Base64
    function wireBase64(panel) {
      if (!panel) return;
      const el = (k) => $(`[data-b64="${k}"]`, panel);
      const input = el('in'), output = el('out'), status = el('status'), errBox = el('error'), preview = el('preview'), meta = el('meta');
      const st = { dir: 'encode', variant: 'std', enc: 'utf-8', pad: true, wrap: false, strict: true, file: null, job: null, result: null, errAt: -1, timer: 0, shownUrl: '' };
      const opts = () => ({ variant: st.variant, pad: st.pad, wrap: st.wrap, strict: st.strict });

      const wording = () => {
        const encoding = st.dir === 'encode';
        el('srctitle').textContent = encoding ? 'Plain text or a file' : 'Base64 text or a file';
        el('outtitle').textContent = encoding ? 'Base64' : 'Decoded';
        el('inlabel').textContent = encoding ? 'Text to encode' : 'Base64 text to decode';
        input.placeholder = encoding ? 'Type or paste text here' : 'Paste Base64 or a data: address here';
        el('hint').textContent = encoding
          ? 'Text is read in the encoding picked under Options. Drop a file anywhere on this card.'
          : 'A data: address works too. Drop a .base64.txt file anywhere on this card to get the original file back.';
        el('dataurl').hidden = !encoding;
        for (const b of $$('button', el('dir'))) b.setAttribute('aria-pressed', String(b.dataset.value === st.dir));
      };
      const idle = () => {
        st.result = null;
        st.errAt = -1;
        errBox.hidden = true;
        output.value = '';
        output.hidden = false;
        preview.hidden = true;
        preview.innerHTML = '';
        if (st.shownUrl) { URL.revokeObjectURL(st.shownUrl); st.shownUrl = ''; }
        meta.textContent = '';
        for (const k of ['copy', 'save', 'dataurl', 'swap']) el(k).disabled = true;
      };
      const fail = (err, source) => {
        idle();
        output.hidden = true;
        const at = err instanceof ToolError ? err.offset : -1;
        let where = '';
        if (at >= 0) {
          where = `Character ${num(at + 1)}`;
          if (typeof source === 'string') { const before = source.slice(0, at).split('\n'); where += ` (line ${num(before.length)}, column ${num(before[before.length - 1].length + 1)})`; }
          where += ': ';
        }
        el('errtext').textContent = where + (err instanceof ToolError ? err.message : 'This could not be worked out: ' + err.message);
        st.errAt = typeof source === 'string' ? at : -1;
        el('showerr').hidden = st.errAt < 0;
        el('lenient').hidden = !(err instanceof ToolError && st.dir === 'decode' && st.strict && at >= 0);
        errBox.hidden = false;
        setChip(status, 'bad', icon('error', 's'), 'Stopped at an error');
      };
      const progress = (job, done) => {
        const box = el('job');
        const pct = job.size ? Math.round((done / job.size) * 100) : 100;
        box.hidden = job.size <= CHUNK;
        $('.bar', box).setAttribute('aria-valuenow', String(pct));
        $('.bar span', box).style.width = pct + '%';
        el('jobtext').textContent = `${pct}% · ${sizeWord(done)} of ${sizeWord(job.size)}`;
      };

      async function run() {
        if (st.job) st.job.cancelled = true;
        el('job').hidden = true;
        const encoding = st.dir === 'encode';
        let source = null;       // { size, read(a, b) } over bytes or characters
        let typed = null;        // the typed text, for line and column in error messages
        let shift = 0;           // where the Base64 starts inside a data: address
        let fromDataUrl = null;
        try {
          if (st.file) {
            const f = st.file;
            source = { size: f.size, read: async (a, b) => new Uint8Array(await f.slice(a, b).arrayBuffer()) };
            el('size').textContent = sizeWord(f.size);
          } else {
            typed = input.value;
            if (encoding) {
              const bytes = textToBytes(typed, st.enc);
              source = { size: bytes.length, read: async (a, b) => bytes.subarray(a, b) };
              el('size').textContent = sizeWord(bytes.length);
            } else {
              let body = typed;
              if (/^\s*data:/i.test(typed)) {
                fromDataUrl = parseDataUrl(typed);
                body = fromDataUrl.body;
                shift = fromDataUrl.bodyOffset;
              }
              source = { size: body.length, read: async (a, b) => body.slice(a, b), text: body };
              el('size').textContent = `${num(typed.length)} character${typed.length === 1 ? '' : 's'}`;
            }
          }
        } catch (err) { fail(err, typed); return; }
        if (!source.size) {
          idle();
          setChip(status, 'mute', icon('hourglass', 's'), encoding ? 'Waiting for something to encode' : 'Waiting for something to decode');
          return;
        }
        const job = { size: source.size, cancelled: false, paused: false };
        st.job = job;
        setChip(status, 'mute', icon('hourglass', 's'), 'Working');
        const pauseBtn = el('pause');
        pauseBtn.innerHTML = icon('pause', 's') + '<span>Pause</span>';
        const parts = [];
        let result;
        try {
          const step = async function* () {
            for (let a = 0; a < source.size; a += CHUNK) {
              while (job.paused && !job.cancelled) await new Promise((ok) => setTimeout(ok, 120));
              if (job.cancelled) return;
              yield await source.read(a, Math.min(source.size, a + CHUNK));
              progress(job, Math.min(source.size, a + CHUNK));
              await new Promise((ok) => setTimeout(ok, 0));
            }
          };
          if (encoding) {
            const enc = makeEncoder(opts());
            const back = makeDecoder(Object.assign(opts(), { strict: true }));
            const srcHash = makeSha256(), backHash = makeSha256();
            let chars = 0;
            const take = (out) => { parts.push(out.slice()); chars += out.length; backHash.update(back.push(out)); };
            for await (const chunk of step()) { srcHash.update(chunk); take(enc.push(chunk)); }
            if (job.cancelled) return;
            take(enc.end());
            backHash.update(back.end());
            const sha = srcHash.hex();
            result = { kind: 'base64', blob: new Blob(parts, { type: 'text/plain' }), length: chars, sha, checked: sha === backHash.hex() };
          } else if (fromDataUrl && !fromDataUrl.base64) {
            const bytes = percentDecode(source.text);
            result = { kind: 'bytes', blob: new Blob([bytes]), length: bytes.length, sha: sha256(bytes), skipped: 0, head: bytes.subarray(0, 4096), declared: fromDataUrl.mime };
          } else {
            const dec = makeDecoder(opts());
            const hash = makeSha256();
            let size = 0;
            let head = null;
            const take = (out) => { if (!out.length) return; if (!head) head = out.slice(0, 4096); parts.push(out.slice()); size += out.length; hash.update(out); };
            for await (const chunk of step()) take(dec.push(chunk));
            if (job.cancelled) return;
            take(dec.end());
            result = { kind: 'bytes', blob: new Blob(parts), length: size, sha: hash.hex(), skipped: dec.skipped, head: head || new Uint8Array(0), declared: fromDataUrl ? fromDataUrl.mime : '' };
          }
        } catch (err) {
          if (job.cancelled) return;
          el('job').hidden = true;
          if (err instanceof ToolError && err.offset >= 0) err.offset += shift;
          fail(err, typed);
          return;
        }
        if (job.cancelled) return;
        el('job').hidden = true;
        await show(result);
      }

      async function show(r) {
        idle();
        st.result = r;
        if (r.kind === 'base64') {
          const all = r.length <= SHOW;
          r.text = all ? await r.blob.text() : null;
          output.value = all ? r.text : await r.blob.slice(0, SHOW).text();
          meta.textContent = `${num(r.length)} characters${all ? '' : `, of which the first ${num(SHOW)} are shown; save the file to get all of it`} · SHA-256 of the source: ${r.sha}`;
          if (r.checked) setChip(status, 'ok', icon('verified', 's'), 'Round trip checked');
          else setChip(status, 'bad', icon('error', 's'), 'Round trip failed');
          r.name = (st.file ? st.file.name : 'text.txt') + '.base64.txt';
          el('dataurl').disabled = false;
        } else {
          const type = sniff(r.head);
          let text = null;
          if (!type && r.length <= 1048576) {
            try { const t = bytesToText(new Uint8Array(await r.blob.arrayBuffer()), st.enc); if (looksLikeText(t)) text = t; } catch { /* not text in this encoding */ }
          }
          r.text = text;
          const label = type ? type.label : text !== null ? `${ENCODINGS[st.enc]} text` : 'Binary data of no type this tool knows';
          const original = st.file && /\.base64\.txt$/i.test(st.file.name) ? st.file.name.replace(/\.base64\.txt$/i, '') : '';
          r.name = original || 'decoded.' + (type ? type.ext : text !== null ? 'txt' : 'bin');
          if (text !== null) output.value = text.length > SHOW ? text.slice(0, SHOW) : text;
          else {
            output.hidden = true;
            preview.hidden = false;
            if (type && type.picture) {
              st.shownUrl = URL.createObjectURL(new Blob([r.blob], { type: type.mime }));
              preview.innerHTML = `<img alt="The decoded picture" src="${st.shownUrl}">`;
            } else {
              preview.innerHTML = `<p>${icon('file')}<span>${esc(label)}. It is not shown, because showing it could run or open something. Save it as a file to use it.</span></p><code>${esc(hex(r.head.subarray(0, 32)).replace(/(..)/g, '$1 ').trim())}${r.length > 32 ? ' …' : ''}</code>`;
            }
          }
          meta.textContent = `${sizeWord(r.length)} · ${label}${text !== null && text.length > SHOW ? `, of which the first ${num(SHOW)} characters are shown` : ''}${r.declared && type && r.declared.toLowerCase() !== type.mime ? ` (the address calls it ${r.declared})` : ''}${r.skipped ? ` · ${num(r.skipped)} character${r.skipped === 1 ? ' that is' : 's that are'} not Base64 ${r.skipped === 1 ? 'was' : 'were'} skipped` : ''} · SHA-256: ${r.sha}`;
          setChip(status, 'ok', icon('okcircle', 's'), original ? 'Original file restored' : 'Decoded');
        }
        el('copy').disabled = r.kind === 'bytes' && r.text === null;
        el('copy').title = el('copy').disabled ? 'Binary data cannot be copied as text. Save it as a file.' : '';
        el('save').disabled = false;
        el('swap').disabled = false;
        $('span', el('save')).textContent = r.kind === 'base64' ? 'Save as a file' : `Save ${r.name}`;
        remember(r);
      }

      const again = () => { clearTimeout(st.timer); st.timer = setTimeout(run, 140); };
      const setFile = (file) => {
        st.file = file;
        el('filerow').hidden = !file;
        input.hidden = Boolean(file);
        el('file').value = '';
        if (file) {
          el('fname').textContent = file.name;
          el('ftype').textContent = sizeWord(file.size);
          if (st.dir === 'encode' && /\.(base64\.txt|b64)$/i.test(file.name)) {
            st.dir = 'decode';
            wording();
            toast('This is a Base64 file, so the tool switched to Decode');
          }
        }
        run();
      };

      input.addEventListener('input', again);
      el('dir').addEventListener('click', (e) => {
        const b = e.target.closest('button[data-value]');
        if (!b || b.dataset.value === st.dir) return;
        st.dir = b.dataset.value;
        wording();
        run();
      });
      el('pick').addEventListener('click', () => el('file').click());
      el('file').addEventListener('change', () => { if (el('file').files[0]) setFile(el('file').files[0]); });
      el('unfile').addEventListener('click', () => { setFile(null); input.focus(); });
      el('clear').addEventListener('click', () => {
        if (input.value || st.file) pushUndo({ what: 'Clear', text: input.value, file: st.file, dir: st.dir });
        input.value = ''; setFile(null); input.focus();
      });
      const drop = $('[data-drop]', panel);
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', (e) => { if (!drop.contains(e.relatedTarget)) drop.classList.remove('over'); });
      drop.addEventListener('drop', (e) => {
        e.preventDefault();
        drop.classList.remove('over');
        const f = e.dataTransfer && e.dataTransfer.files[0];
        if (f) setFile(f);
      });
      el('pause').addEventListener('click', () => {
        if (!st.job) return;
        st.job.paused = !st.job.paused;
        el('pause').innerHTML = st.job.paused ? icon('play', 's') + '<span>Resume</span>' : icon('pause', 's') + '<span>Pause</span>';
        setChip(status, 'mute', st.job.paused ? icon('pause', 's') : icon('hourglass', 's'), st.job.paused ? 'Paused' : 'Working');
      });
      el('cancel').addEventListener('click', () => {
        if (!st.job) return;
        st.job.cancelled = true;
        el('job').hidden = true;
        idle();
        setChip(status, 'mute', icon('cancel', 's'), 'Cancelled. Nothing was kept');
      });
      el('showerr').addEventListener('click', () => { if (st.errAt >= 0) { input.focus(); input.setSelectionRange(st.errAt, st.errAt + 1); } });

      B.wireCombo($('.combo', el('alphabet')), (v) => {
        st.variant = v;
        for (const key of ['pad', 'wrap']) {
          const b = $(`[data-opt=${key}]`, panel);
          b.setAttribute('aria-disabled', String(v === 'mime'));
          b.setAttribute('aria-checked', String(v === 'mime' ? true : st[key]));
        }
        el('mimenote').hidden = v !== 'mime';
        run();
      });
      B.wireCombo($('.combo', el('encoding')), (v) => { st.enc = v; run(); });
      for (const b of $$('[data-opt]', panel)) wireSwitch(b, (on) => { st[b.dataset.opt] = on; run(); });

      el('copy').addEventListener('click', async () => {
        const r = st.result;
        if (!r) return;
        copyText(r.text !== null && r.text !== undefined ? r.text : await r.blob.text(), r.kind === 'base64' ? 'The Base64 is copied' : 'The decoded text is copied');
      });
      el('save').addEventListener('click', () => { if (st.result) { saveBlob(st.result.blob, st.result.name); toast(`Saved as ${st.result.name}`); } });
      el('dataurl').addEventListener('click', async () => {
        try {
          const size = st.file ? st.file.size : textToBytes(input.value, st.enc).length;
          if (size > 5242880) { toast('This is over 5 MB, which is too long for a data: address'); return; }
          const bytes = st.file ? new Uint8Array(await st.file.arrayBuffer()) : textToBytes(input.value, st.enc);
          const type = sniff(bytes);
          const charset = { 'utf-8': 'utf-8', 'utf-16le': 'utf-16le', latin1: 'iso-8859-1' }[st.enc];
          const mime = type ? type.mime : st.file ? st.file.type || 'application/octet-stream' : `text/plain;charset=${charset}`;
          const address = buildDataUrl(encode(bytes, { variant: 'std' }), mime);
          copyText(address, `The data: address is copied (${num(address.length)} characters)`);
        } catch (err) { toast(err.message); }
      });
      el('swap').addEventListener('click', async () => {
        const r = st.result;
        if (!r) return;
        pushUndo({ what: 'Swap sides', text: input.value, file: st.file, dir: st.dir });
        st.dir = r.kind === 'base64' ? 'decode' : 'encode';
        wording();
        if (r.text !== null && r.text !== undefined && r.text.length <= SHOW) { input.value = r.text; setFile(null); }
        else setFile(new File([r.blob], r.name));
        toast(st.dir === 'decode' ? 'The Base64 is now the source' : 'The decoded result is now the source');
      });

      // ---------- history, undo and saving the history
      const KEEP = 262144; // characters of a source or result the history keeps; larger ones are named, not kept
      const hist = [];
      const undos = [];
      let histId = 1;
      const fmtTime = (d) => window.BSG.when(d, 'time');
      const ALPHA = { std: 'Standard', url: 'URL-safe', mime: 'MIME' };
      function remember(r) {
        const typedText = st.file ? null : input.value;
        const e = {
          id: histId++, at: new Date(), dir: st.dir, variant: st.variant, enc: st.enc, pad: st.pad, wrap: st.wrap, strict: st.strict,
          from: st.file ? st.file.name : 'typed text', file: st.file, text: typedText !== null && typedText.length <= KEEP ? typedText : null,
          inSize: st.file ? st.file.size : typedText.length, kind: r.kind, length: r.length, sha: r.sha, name: r.name,
          out: typeof r.text === 'string' && r.text.length <= KEEP ? r.text : null, blob: r.blob.size <= 4194304 ? r.blob : null,
        };
        const last = hist[0];
        if (last && !last.file && !e.file && last.dir === e.dir && e.at - last.at < 4000) { e.id = last.id; hist[0] = e; }
        else hist.unshift(e);
        if (hist.length > 50) hist.length = 50;
        drawHist();
      }
      function drawHist() {
        const ul = el('hist');
        ul.innerHTML = hist.map((e) => `<li class="hrow" data-id="${e.id}">
  <span class="hico" aria-hidden="true">${icon(e.dir === 'encode' ? 'binary' : 'text', 's')}</span>
  <div class="hmain"><strong>${e.dir === 'encode' ? 'Encoded' : 'Decoded'} ${esc(e.from)}</strong><span class="cap">${esc(fmtTime(e.at))} · ${esc(ALPHA[e.variant])} · ${e.file ? esc(sizeWord(e.inSize)) : `${num(e.inSize)} character${e.inSize === 1 ? '' : 's'}`} in, ${e.kind === 'base64' ? `${num(e.length)} characters` : esc(sizeWord(e.length))} out</span>${e.out !== null ? `<code class="hpeek">${esc(e.out.slice(0, 90))}${e.out.length > 90 ? '…' : ''}</code>` : ''}</div>
  <div class="hacts"><button type="button" class="btn text" data-h="use">${icon('refresh', 's')}<span>Use again</span></button>${e.blob ? `<button type="button" class="ibtn" data-h="save" aria-label="Save the result of ${esc(e.from)}" title="Save the result">${icon('save')}</button>` : ''}<button type="button" class="ibtn" data-h="remove" aria-label="Remove ${esc(e.from)} from the history" title="Remove">${icon('trash')}</button></div>
</li>`).join('');
        el('histcount').textContent = hist.length ? `${hist.length} result${hist.length === 1 ? '' : 's'}` : 'Nothing yet';
        for (const k of ['histjson', 'histzip', 'histclear']) el(k).disabled = !hist.length;
        const top = undos[undos.length - 1];
        el('undo').disabled = !top;
        $('span', el('undo')).textContent = top ? `Undo ${top.what.toLowerCase()}` : 'Undo';
      }
      const pushUndo = (u) => { undos.push(u); if (undos.length > 30) undos.shift(); drawHist(); };
      function setOption(key, value) {
        if (key === 'variant' || key === 'enc') {
          const box = el(key === 'variant' ? 'alphabet' : 'encoding');
          const o = $(`[role=option][data-value="${value}"]`, box);
          if (o && o.getAttribute('aria-selected') !== 'true') o.click();
          return;
        }
        st[key] = value;
        const b = $(`[data-opt=${key}]`, panel);
        if (b && b.getAttribute('aria-disabled') !== 'true') b.setAttribute('aria-checked', String(value));
      }
      function useAgain(e) {
        pushUndo({ what: 'Use again', text: input.value, file: st.file, dir: st.dir });
        st.dir = e.dir;
        wording();
        setOption('variant', e.variant); setOption('enc', e.enc);
        for (const k of ['pad', 'wrap', 'strict']) setOption(k, e[k]);
        if (e.file) setFile(e.file);
        else if (e.text !== null) { input.value = e.text; setFile(null); }
        else toast('That source was over 256 KB, so the history did not keep it');
        toast(`Back to ${e.from}`);
      }
      function undo() {
        const u = undos.pop();
        if (!u) return;
        if (u.list) { hist.splice(0, hist.length, ...u.list); }
        else if (u.entry) { hist.splice(Math.min(u.index, hist.length), 0, u.entry); }
        else {
          if (u.dir && u.dir !== st.dir) { st.dir = u.dir; wording(); }
          input.value = u.text;
          setFile(u.file);
        }
        drawHist();
        el('undoline').textContent = `Undone: ${u.what}.`;
        toast(`Undone: ${u.what}`);
      }
      el('hist').addEventListener('click', (ev) => {
        const b = ev.target.closest('button[data-h]');
        if (!b) return;
        const at = hist.findIndex((x) => String(x.id) === b.closest('[data-id]').dataset.id);
        const e = hist[at];
        if (!e) return;
        if (b.dataset.h === 'use') useAgain(e);
        if (b.dataset.h === 'save') { saveBlob(e.blob, e.name); toast(`Saved as ${e.name}`); }
        if (b.dataset.h === 'remove') { hist.splice(at, 1); pushUndo({ what: `Remove ${e.from}`, entry: e, index: at }); el('undoline').textContent = `Removed ${e.from}. Undo puts it back.`; }
      });
      el('undo').addEventListener('click', undo);
      panel.addEventListener('keydown', (ev) => {
        if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && ev.key.toLowerCase() === 'z' && !ev.target.closest('textarea, input') && undos.length) { ev.preventDefault(); undo(); }
      });
      el('histclear').addEventListener('click', () => {
        if (!hist.length) return;
        pushUndo({ what: 'Clear the history', list: hist.slice() });
        hist.length = 0;
        drawHist();
        el('undoline').textContent = 'The history is cleared. Undo brings it back while this tab is open.';
      });
      const histRows = () => hist.map((e) => ({
        at: e.at.toISOString(), direction: e.dir, alphabet: e.variant, textEncoding: e.enc, padding: e.pad, lineBreaks: e.wrap, strict: e.strict,
        from: e.from, inputSize: e.inSize, resultKind: e.kind === 'base64' ? 'base64 text' : 'bytes', resultLength: e.length, sha256: e.sha, resultName: e.name, input: e.text, result: e.out,
      }));
      const histDoc = () => ({ schema: 'bsg-base64-history/1', encoding: 'UTF-8', lineEndings: 'LF', exportedAt: new Date().toISOString(), note: 'input and result are null when they were over 256 KB, when the source was a file, or when the result is not text.', entries: histRows() });
      const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      el('histjson').addEventListener('click', () => {
        const name = `base64-history-${stamp()}.json`;
        saveBlob(new Blob([JSON.stringify(histDoc(), null, 2) + '\n'], { type: 'application/json' }), name);
        toast(`Saved ${name}`);
      });
      el('histzip').addEventListener('click', async () => {
        const X = window.BSG_EXPORT;
        if (!X) { toast('The ZIP writer did not load. Save as JSON instead.'); return; }
        const files = [];
        let n = hist.length;
        for (const e of hist) {
          const dir = `base64-history/${String(n--).padStart(2, '0')}-${e.dir === 'encode' ? 'encoded' : 'decoded'}-${e.from.replace(/[^\w.-]+/g, '_').slice(0, 40)}`;
          if (e.text !== null) files.push({ name: `${dir}/source.txt`, data: e.text });
          else if (e.file && e.file.size <= 4194304) files.push({ name: `${dir}/source-${e.file.name.replace(/[^\w.-]+/g, '_')}`, data: new Uint8Array(await e.file.arrayBuffer()) });
          if (e.blob) files.push({ name: `${dir}/${e.name.replace(/[^\w.-]+/g, '_')}`, data: new Uint8Array(await e.blob.arrayBuffer()) });
        }
        files.push({ name: 'base64-history/history.json', data: JSON.stringify(histDoc(), null, 2) + '\n' });
        const name = `base64-history-${stamp()}.zip`;
        saveBlob(new Blob([X.zip(files)], { type: 'application/zip' }), name);
        toast(`Saved ${name} with ${files.length} files`);
      });
      el('lenient').addEventListener('click', () => { setOption('strict', false); el('undoline').textContent = 'Strict decoding is off, so characters that do not belong are skipped and counted.'; run(); });
      drawHist();

      wording();
      run();
      return {
        useFile(file) {
          showTool('base64', true);
          if (st.dir !== 'encode') { st.dir = 'encode'; wording(); }
          setFile(file);
          toast('The file is in Base64 now');
        },
      };
    }

    // ================================================================ file converter
    function wireConverter(panel, base64) {
      const CV = window.BSG_CONVERT;
      if (!panel || !CV) return;
      const el = (k) => $(`[data-cv="${k}"]`, panel);
      const LIMIT = 268435456;   // 256 MB: larger files belong to the app, not a browser tab
      const SHOWN = 20000;       // characters of a text result the page shows
      const canStream = (fmt) => { try { return typeof DecompressionStream === 'function' && Boolean(new DecompressionStream(fmt)); } catch { return false; } };
      const caps = {
        canvas: Boolean(document.createElement('canvas').getContext('2d')),
        'deflate-raw': canStream('deflate-raw'),
        gzip: canStream('gzip') && typeof CompressionStream === 'function',
      };
      const st = { file: null, bytes: null, info: null, target: null, quality: 90, scale: 1, opts: {}, job: null, url: '', shownText: '' };
      let rowFilter = () => true;

      // ---------- the list on the right
      const drawRows = () => {
        const fit = st.info ? new Set(CV.ADAPTERS.filter((a) => a.fits(st.info.kind)).map((a) => a.id)) : new Set();
        let shown = 0;
        el('rows').innerHTML = CV.rows(caps).map((r) => {
          const on = rowFilter(`${r.name} ${r.state}`);
          if (on) shown++;
          const fits = fit.has(r.id);
          return `<li class="cvrow${r.ready ? '' : ' off'}${fits ? ' fit' : ''}"${on ? '' : ' hidden'}><span class="dot" aria-hidden="true"></span><span class="cvric" aria-hidden="true">${icon(r.icon, 's')}</span><strong>${esc(r.name)}</strong>${fits ? `<span class="chip ok">${icon('check', 's')}<span>${r.ready ? 'Fits this file' : 'This file, but'}</span></span>` : ''}<span class="cvstate">${esc(r.state)}</span></li>`;
        }).join('');
        el('norow').hidden = shown > 0;
      };
      B.wireSearch($('.search', el('find')), ({ test }) => { rowFilter = test; drawRows(); });

      // ---------- a house dropdown made here
      const comboHtml = (label, options, at = 0) => `<div class="combo">
  <button type="button" class="combo-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(label)}">${icon(options[at].icon, 's')}<span>${esc(options[at].label)}</span>${icon('chev')}</button>
  <div class="pop" hidden><div class="search" role="search"><div class="filter"><label class="field">${icon('search', 's')}<span class="vh">Filter ${esc(label.toLowerCase())} options</span><input type="search" placeholder="Filter options" autocomplete="off" spellcheck="false"></label><button type="button" class="rx" aria-pressed="false" aria-label="Search with a pattern (regular expression)" title="Search with a pattern">${icon('regex')}</button></div><div class="rxhelp" hidden></div></div>
    <div class="opts" role="listbox" aria-label="${esc(label)}">${options.map((o, n) => `<button type="button" role="option" aria-selected="${n === at}" data-value="${esc(o.id)}" data-label="${esc(o.label)}" data-icon="${o.icon}">${icon(o.icon, 's')}<span>${esc(o.label)}</span>${icon('check', 's tick')}</button>`).join('')}</div>
    <p class="empty" hidden>No option matches.</p></div></div>`;
      const SIZES = [{ id: '1', label: 'Full size', icon: 'fit' }, { id: '0.75', label: 'Three quarters', icon: 'zoom' }, { id: '0.5', label: 'Half', icon: 'zoom' }, { id: '0.25', label: 'A quarter', icon: 'zoom' }];

      const drawExtras = () => {
        const t = st.target;
        const box = el('extra');
        if (!t || t.adapter !== 'picture') { box.innerHTML = ''; return; }
        const lossy = t.id === 'jpeg' || t.id === 'webp';
        box.innerHTML = `<div class="orow"><span>Size</span>${comboHtml('Size', SIZES, Math.max(0, SIZES.findIndex((s) => Number(s.id) === st.scale)))}</div>
${lossy ? `<label class="orow cvq"><span>Quality <b data-q>${st.quality}</b></span><input type="range" min="10" max="100" step="1" value="${st.quality}" data-quality aria-label="Quality"></label>` : ''}
${t.id === 'jpeg' ? `<p class="cap">JPEG has no see-through parts, so they become white.</p>` : ''}`;
        B.wireCombo($('.combo', box), (v) => { st.scale = Number(v); });
        const q = $('[data-quality]', box);
        if (q) q.addEventListener('input', () => { st.quality = Number(q.value); $('[data-q]', box).textContent = q.value; });
      };
      const drawTargets = () => {
        const list = CV.targets(st.info.kind, caps);
        const box = el('to');
        el('go').disabled = !list.length;
        if (!list.length) {
          st.target = null;
          const row = CV.rows(caps).find((r) => CV.ADAPTERS.find((a) => a.id === r.id).fits(st.info.kind) && !r.ready);
          box.innerHTML = `<p class="note">${icon('info', 's')}<span>${st.info.kind === 'empty' ? 'This file is empty, so there is nothing to convert.' : esc(row ? `${row.name}: ${row.state.toLowerCase()}. Nothing else fits it here.` : 'Nothing here fits this file.')}</span></p>`;
          drawExtras();
          return;
        }
        st.target = list[0];
        box.innerHTML = `<div class="orow"><span>Convert to</span>${comboHtml('Convert to', list)}</div>`;
        B.wireCombo($('.combo', box), (v) => { st.target = list.find((t) => t.id === v); st.opts = {}; drawExtras(); hideOut(); });
        drawExtras();
      };

      // ---------- progress where the job started
      const setJob = (pct, text) => {
        const box = el('job');
        box.hidden = false;
        const bar = $('.bar', box);
        bar.classList.toggle('flow', pct === null);
        bar.setAttribute('aria-valuenow', String(pct === null ? 0 : pct));
        $('.bar span', box).style.width = (pct === null ? 100 : pct) + '%';
        el('jobtext').textContent = text;
      };
      async function readAll(file, job) {
        if (file.size > LIMIT) throw new CV.ConvertError(`This file is ${sizeWord(file.size)}. Files over 256 MB are not converted in a browser tab.`, 'another');
        const out = new Uint8Array(file.size);
        const STEP = 4194304;
        for (let a = 0; a < file.size; a += STEP) {
          if (job.cancelled) return null;
          out.set(new Uint8Array(await file.slice(a, a + STEP).arrayBuffer()), a);
          if (file.size > STEP) setJob(Math.round((Math.min(file.size, a + STEP) / file.size) * 100), `Reading ${sizeWord(Math.min(file.size, a + STEP))} of ${sizeWord(file.size)}`);
        }
        return out;
      }
      const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
      const inflateRaw = (p) => pipe(p, new DecompressionStream('deflate-raw'));

      // ---------- the conversions that need the page
      async function picture(bytes, info, t) {
        const type = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' }[t.id];
        const url = URL.createObjectURL(new Blob([bytes], { type: info.mime }));
        try {
          const img = new Image();
          img.decoding = 'async';
          img.src = url;
          try { await img.decode(); } catch { throw new CV.ConvertError(`This ${info.label} cannot be drawn: it is damaged, or this browser does not read this kind of picture.`, 'base64'); }
          const w0 = img.naturalWidth || 1024, h0 = img.naturalHeight || 1024;
          const w = Math.max(1, Math.round(w0 * st.scale)), h = Math.max(1, Math.round(h0 * st.scale));
          if (w * h > 100000000 || w > 16384 || h > 16384) throw new CV.ConvertError(`At ${num(w)} by ${num(h)} pixels this picture is too big to draw in a browser tab.`, 'half');
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          const g = c.getContext('2d');
          if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); }
          g.imageSmoothingQuality = 'high';
          g.drawImage(img, 0, 0, w, h);
          const blob = await new Promise((ok) => c.toBlob(ok, type, st.quality / 100));
          if (!blob) throw new CV.ConvertError('The browser could not write the picture, perhaps because it ran out of memory.', 'half');
          if (blob.type !== type) throw new CV.ConvertError(`This browser cannot write ${t.label}s.`, 'png');
          return { kind: 'picture', blob, name: CV.renamed(st.file.name, t.id === 'jpeg' ? 'jpg' : t.id), meta: `${num(w)} by ${num(h)} pixels · ${sizeWord(blob.size)} (the original is ${sizeWord(bytes.length)}, ${num(w0)} by ${num(h0)})` };
        } finally { URL.revokeObjectURL(url); }
      }
      const textOf = (bytes) => new TextDecoder('utf-8').decode(bytes);
      const textResult = (text, name, mime, meta) => ({ kind: 'text', text, blob: new Blob([text], { type: mime }), name, meta: meta || `${num(text.length)} characters · ${sizeWord(new Blob([text]).size)}` });
      async function run(t, bytes, info, job) {
        switch (t.id) {
          case 'png': case 'jpeg': case 'webp': return picture(bytes, info, t);
          case 'csv': case 'tsv': case 'md': case 'json': case 'jsontidy': {
            const table = CV.readTable(textOf(bytes), info.kind, st.opts);
            const fmt = t.id === 'jsontidy' ? 'json' : t.id;
            const out = CV.writeTable(table, fmt);
            const r = textResult(out, CV.renamed(st.file.name, fmt === 'md' ? 'md' : fmt), { csv: 'text/csv', tsv: 'text/tab-separated-values', md: 'text/markdown', json: 'application/json' }[fmt]);
            r.meta = `${num(table.rows.length)} row${table.rows.length === 1 ? '' : 's'} and ${num(table.cols.length)} column${table.cols.length === 1 ? '' : 's'} · ${r.meta}`;
            return r;
          }
          case 'stltext': case 'stlbin': {
            const m = CV.readStl(bytes);
            const size = CV.stlSize(m).map((x) => (Math.round(x * 100) / 100).toLocaleString('en-GB')).join(' by ');
            if (t.id === 'stltext') { const r = textResult(CV.writeStlText(m), CV.renamed(st.file.name, 'stl', 'text'), 'model/stl'); r.meta = `${num(m.count)} triangles · ${size} · ${r.meta}`; return r; }
            const out = CV.writeStlBinary(m);
            return { kind: 'file', blob: new Blob([out], { type: 'model/stl' }), name: CV.renamed(st.file.name, 'stl', 'binary'), meta: `${num(m.count)} triangles · ${size} · ${sizeWord(out.length)}, was ${sizeWord(bytes.length)}` };
          }
          case 'unzip': return { kind: 'list', list: CV.zipList(bytes), bytes };
          case 'gunzip': {
            let out;
            try { out = await pipe(bytes, new DecompressionStream('gzip')); } catch { throw new CV.ConvertError('This GZIP file is damaged or cut short, so it cannot be unpacked.', 'another'); }
            const inner = CV.detect(out.subarray(0, 65536), out.length, sniff);
            return { kind: 'file', blob: new Blob([out]), name: st.file.name.replace(/\.t?gz$/i, '') === st.file.name ? CV.renamed(st.file.name, inner.ext) : st.file.name.replace(/\.gz$/i, ''), meta: `${sizeWord(out.length)} · ${inner.label}` };
          }
          case 'gzip': {
            setJob(null, 'Packing');
            const out = await pipe(bytes, new CompressionStream('gzip'));
            return { kind: 'file', blob: new Blob([out], { type: 'application/gzip' }), name: `${st.file.name}.gz`, meta: `${sizeWord(out.length)}, ${bytes.length ? Math.round((out.length / bytes.length) * 100) : 100}% of ${sizeWord(bytes.length)}` };
          }
          case 'fromhex': {
            const out = CV.hexToBytes(textOf(bytes));
            const inner = CV.detect(out.subarray(0, 65536), out.length, sniff);
            return { kind: 'file', blob: new Blob([out]), name: CV.renamed(st.file.name, inner.ext, 'bytes'), meta: `${sizeWord(out.length)} · ${inner.label}` };
          }
          case 'utf16': case 'latin1': {
            let out;
            try { out = textToBytes(textOf(bytes), t.id === 'utf16' ? 'utf-16le' : 'latin1'); } catch (e) { throw new CV.ConvertError(e.message, 'utf16', e.offset); }
            return { kind: 'file', blob: new Blob([out], { type: 'text/plain' }), name: CV.renamed(st.file.name, 'txt', t.id === 'utf16' ? 'utf-16' : 'latin-1'), meta: `${sizeWord(out.length)} in ${t.id === 'utf16' ? 'UTF-16 LE' : 'Latin-1'}` };
          }
          case 'hexdump': return textResult(CV.hexDump(bytes), CV.renamed(st.file.name, 'txt', 'hex'), 'text/plain', bytes.length > 65536 ? 'The first 64 KB as a hex dump. Save the file for the dump; Base64 or GZIP carry the whole file.' : '');
          case 'bits': return textResult(CV.bitsText(bytes), CV.renamed(st.file.name, 'txt', 'bits'), 'text/plain', bytes.length > 65536 ? 'The first 64 KB as binary digits.' : '');
          case 'base64': return { kind: 'handoff' };
          default: throw new CV.ConvertError(`Unknown conversion: ${t.id}`);
        }
      }

      // ---------- results and the ways out
      const hideOut = () => { el('out').hidden = true; el('fix').hidden = true; if (st.url) { URL.revokeObjectURL(st.url); st.url = ''; } };
      const actBtn = (act, ic, label, cls = 'btn tone', extra = '') => `<button type="button" class="${cls}" data-act="${act}"${extra}>${icon(ic, 's')}<span>${esc(label)}</span></button>`;
      function show(r) {
        hideOut();
        const prev = el('prev');
        st.result = r;
        if (r.kind === 'picture') {
          st.url = URL.createObjectURL(r.blob);
          prev.innerHTML = `<img alt="The converted picture" src="${st.url}">`;
        } else if (r.kind === 'text') {
          prev.innerHTML = `<pre class="cvpre" tabindex="0">${esc(r.text.length > SHOWN ? r.text.slice(0, SHOWN) + '\n…' : r.text)}</pre>`;
        } else if (r.kind === 'list') {
          const files = r.list.filter((f) => !f.folder);
          prev.innerHTML = `<ul class="cvzip" aria-label="Files inside">${files.map((f, i) => `<li><span aria-hidden="true">${icon(f.locked ? 'lock' : 'file', 's')}</span><span class="mono">${esc(f.name)}</span><span class="cap">${esc(sizeWord(f.size))}</span><button type="button" class="ibtn" data-zip="${i}" data-do="save" aria-label="Save ${esc(f.name)}" title="Save">${icon('save')}</button><button type="button" class="ibtn" data-zip="${i}" data-do="open" aria-label="Convert ${esc(f.name)}" title="Convert this file">${icon('convert')}</button></li>`).join('')}</ul>`;
          r.files = files;
          r.meta = `${num(files.length)} file${files.length === 1 ? '' : 's'} inside, ${sizeWord(files.reduce((a, f) => a + f.size, 0))} unpacked`;
        } else prev.innerHTML = `<p class="cvfilecard">${icon('file')}<span><strong>${esc(r.name)}</strong><span class="cap">Ready to save.</span></span></p>`;
        el('meta').textContent = r.meta || '';
        el('acts').innerHTML = (r.kind === 'list' ? '' : actBtn('save', 'save', `Save ${r.name}`, 'btn fill shine'))
          + (r.kind === 'text' ? actBtn('copy', 'copy', 'Copy') : '')
          + (r.kind === 'picture' || r.kind === 'file' ? actBtn('again', 'convert', 'Convert the result further', 'btn text') : '');
        el('out').hidden = false;
      }
      const FIXES = {
        lenient: ['tune', 'Read quotes as plain text', () => { st.opts.lenient = true; go(); }],
        onerow: ['grid', 'Use it as one row', () => { st.opts.oneRow = true; go(); }],
        half: ['zoom', 'Make it half the size', () => { st.scale = Math.min(st.scale, 1) / 2; drawExtras(); go(); }],
        png: ['image', 'Make a PNG instead', () => { pickTarget('png'); go(); }],
        utf16: ['translate', 'Write UTF-16 instead', () => { pickTarget('utf16'); go(); }],
        astext: ['text', 'Treat it as plain text', () => { st.info = Object.assign({}, st.info, { kind: 'text', label: 'Plain text' }); el('ftype').textContent = `${sizeWord(st.file.size)} · Plain text (your choice)`; drawTargets(); drawRows(); }],
        base64: ['binary', 'Look at its bytes in Base64', () => base64 && base64.useFile(st.file)],
        editor: ['code', 'Look at it as a hex dump', () => { pickTarget('hexdump'); go(); }],
      };
      function pickTarget(id) {
        const o = $(`.cvto [role=option][data-value="${id}"]`, panel);
        if (o) o.click();
      }
      function fail(err, source) {
        hideOut();
        const known = err instanceof CV.ConvertError || err instanceof ToolError;
        el('fixtitle').textContent = known ? 'This did not convert' : 'Something broke while converting';
        let text = known ? err.message : `The browser stopped with: ${err.message}`;
        el('fixtext').textContent = text;
        if (known && err.offset >= 0 && typeof source === 'string') {
          const a = Math.max(0, err.offset - 40), b = Math.min(source.length, err.offset + 40);
          const pre = document.createElement('pre');
          pre.className = 'cvpre cvat';
          pre.innerHTML = `${esc(source.slice(a, err.offset))}<mark>${esc(source.slice(err.offset, err.offset + 1) || ' ')}</mark>${esc(source.slice(err.offset + 1, b))}`;
          el('fixtext').append(pre);
        }
        const ways = [];
        if (known && err.fix && FIXES[err.fix] && !(err.fix === 'lenient' && st.opts.lenient) && !(err.fix === 'onerow' && st.opts.oneRow)) ways.push(err.fix);
        el('fixes').innerHTML = ways.map((w, n) => actBtn('fix:' + w, FIXES[w][0], FIXES[w][1], n === 0 ? 'btn fill shine' : 'btn tone')).join('')
          + actBtn('retry', 'refresh', 'Try again', ways.length ? 'btn tone' : 'btn fill shine') + actBtn('another', 'upload', 'Choose another file', 'btn text');
        el('fix').hidden = false;
      }

      async function go() {
        if (!st.file || !st.target) return;
        if (st.job) st.job.cancelled = true;
        const job = { cancelled: false };
        st.job = job;
        hideOut();
        el('go').disabled = true;
        let source = null;
        try {
          if (!st.bytes) st.bytes = await readAll(st.file, job);
          if (job.cancelled || !st.bytes) return;
          if (CV.TEXT_KINDS.includes(st.info.kind)) source = new TextDecoder('utf-8').decode(st.bytes.subarray(0, 4194304));
          setJob(null, `Converting to ${st.target.label}`);
          await new Promise((ok) => setTimeout(ok, 30));
          const r = await run(st.target, st.bytes, st.info, job);
          if (job.cancelled) return;
          if (r.kind === 'handoff') { base64.useFile(st.file); return; }
          show(r);
        } catch (err) {
          if (!job.cancelled) fail(err, source);
        } finally {
          if (st.job === job) { st.job = null; el('job').hidden = true; el('go').disabled = !st.target; }
        }
      }

      async function setFile(file) {
        if (st.job) st.job.cancelled = true;
        hideOut();
        st.file = file;
        st.bytes = null;
        st.opts = {};
        st.scale = 1;
        el('zone').hidden = Boolean(file);
        el('box').hidden = !file;
        el('file').value = '';
        if (!file) { st.info = null; drawRows(); return; }
        el('fname').textContent = file.name;
        const head = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
        st.info = CV.detect(head, file.size, sniff);
        el('ftype').textContent = `${sizeWord(file.size)} · ${st.info.label}`;
        drawTargets();
        drawRows();
      }

      el('pick').addEventListener('click', () => el('file').click());
      el('file').addEventListener('change', () => { if (el('file').files[0]) setFile(el('file').files[0]); });
      el('another').addEventListener('click', () => el('file').click());
      el('go').addEventListener('click', go);
      el('cancel').addEventListener('click', () => {
        if (st.job) st.job.cancelled = true;
        st.job = null;
        el('job').hidden = true;
        el('go').disabled = false;
        toast('Cancelled. Nothing was kept');
      });
      el('acts').addEventListener('click', async (e) => {
        const b = e.target.closest('button[data-act]');
        const r = st.result;
        if (!b || !r) return;
        if (b.dataset.act === 'save') { saveBlob(r.blob, r.name); toast(`Saved as ${r.name}`); }
        if (b.dataset.act === 'copy') copyText(r.text, 'The result is copied');
        if (b.dataset.act === 'again') setFile(new File([r.blob], r.name, { type: r.blob.type }));
      });
      el('prev').addEventListener('click', async (e) => {
        const b = e.target.closest('button[data-zip]');
        const r = st.result;
        if (!b || !r || r.kind !== 'list') return;
        const f = r.files[Number(b.dataset.zip)];
        try {
          const data = await CV.zipEntry(r.bytes, f, inflateRaw);
          const name = f.name.split('/').pop();
          if (b.dataset.do === 'save') { saveBlob(new Blob([data]), name); toast(`Saved ${name}`); }
          else setFile(new File([data], name));
        } catch (err) { fail(err); }
      });
      el('fixes').addEventListener('click', (e) => {
        const b = e.target.closest('button[data-act]');
        if (!b) return;
        const act = b.dataset.act;
        if (act === 'retry') go();
        else if (act === 'another') el('file').click();
        else if (act.startsWith('fix:')) FIXES[act.slice(4)][2]();
      });
      const drop = $('[data-cv-drop]', panel);
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', (e) => { if (!drop.contains(e.relatedTarget)) drop.classList.remove('over'); });
      drop.addEventListener('drop', (e) => {
        e.preventDefault();
        drop.classList.remove('over');
        const f = e.dataTransfer && e.dataTransfer.files[0];
        if (f) setFile(f);
      });
      drawRows();
      return { useFile: setFile };
    }

    // ================================================================ one-time codes
    function wireCodes(panel) {
      if (!panel) return;
      const el = (k) => $(`[data-otp="${k}"]`, panel);
      const list = el('list'), errBox = el('error');
      const accounts = [];
      let nextId = 1;
      let filter = () => true;
      const add = { algorithm: 'SHA1', digits: 6 };
      const VKEY = 'bsg-otp-vault';
      // The vault: none (nothing kept), locked (kept, not opened here) or open (kept, and every change is sealed again).
      const vault = { state: 'none', pass: '', busy: false, form: false, line: '' };
      let pending = null;

      const say = (err, box = errBox, text = el('errtext')) => {
        text.textContent = (err instanceof ToolError && err.offset >= 0 ? `Character ${num(err.offset + 1)}: ` : '') + (err && err.message ? err.message : String(err));
        box.hidden = false;
      };
      const readStored = () => { try { return JSON.parse(localStorage.getItem(VKEY) || 'null'); } catch { return null; } };
      const store = (rec) => { try { if (rec) localStorage.setItem(VKEY, JSON.stringify(rec)); else localStorage.removeItem(VKEY); return true; } catch { return false; } };
      if (readStored()) vault.state = 'locked';

      const draw = () => {
        list.innerHTML = accounts.map((a) => `<li class="otp" data-id="${a.id}" data-text="${esc(a.name + ' ' + (a.issuer || '') + ' ' + kindLine(a))}">
  <span class="oleft" data-f="left" role="timer" aria-live="off"><span data-f="secs"></span></span>
  <div class="oname"><strong>${esc(a.name)}</strong><span class="cap">${esc(kindLine(a))}</span></div>
  <div class="ocode"><span class="codebig" data-f="code">······</span><span class="cap" data-f="next" hidden></span></div>
  <div class="oacts" data-f="acts">
    <button type="button" class="ibtn" data-act="copy" aria-label="Copy the code for ${esc(a.name)}" title="Copy the code">${icon('copy')}</button>
    <button type="button" class="ibtn" data-act="next" aria-pressed="${a.peek}" aria-label="Show the next code for ${esc(a.name)}" title="Show the next code">${icon('eye')}</button>
    <button type="button" class="ibtn" data-act="remove" aria-label="Remove ${esc(a.name)}" title="Remove">${icon('trash')}</button>
  </div>
  <div class="oacts" data-f="ask" hidden>
    <button type="button" class="btn tone danger" data-act="yes">${icon('trash', 's')}Remove</button>
    <button type="button" class="btn text" data-act="no">${icon('undo', 's')}Keep</button>
  </div>
</li>`).join('');
        el('empty').hidden = accounts.length > 0 || vault.state === 'locked';
        el('count').textContent = accounts.length ? `${accounts.length} account${accounts.length === 1 ? '' : 's'}` : vault.state === 'locked' ? 'Locked' : 'No accounts';
        el('export').disabled = !accounts.length;
        el('filterbox').hidden = accounts.length < 1;
        for (const a of accounts) a.counter = -1;
        applyFilter();
        drawKeep();
        tick();
      };
      const applyFilter = () => {
        let shown = 0;
        for (const li of $$('.otp', list)) { li.hidden = !filter(li.dataset.text); if (!li.hidden) shown++; }
        el('nomatch').hidden = !accounts.length || shown > 0;
      };

      // ---------------------------------------------------------------- keeping the accounts, locked
      const passField = (k, label, auto) => `<label class="tfield"><span>${label}</span><input class="tin" type="password" data-k="${k}" autocomplete="${auto}" spellcheck="false"></label>`;
      const drawKeep = () => {
        const box = el('keep');
        const busy = vault.busy ? ' disabled' : '';
        let h = '';
        if (vault.state === 'none' && !vault.form) {
          h = `<div class="okrow"><span class="okico" aria-hidden="true">${icon('history')}</span><div><strong>Forgotten when this tab closes</strong><span class="cap">Keep the accounts in this browser, locked with a passphrase only you know.</span></div><button type="button" class="btn tone" data-k="start"${accounts.length ? '' : ' disabled'}>${icon('lock', 's')}<span>Keep them</span></button></div>`;
        } else if (vault.state === 'none') {
          h = `<div class="okform"><strong>${icon('lock', 's')}Keep the accounts, locked</strong>${passField('p1', 'Passphrase, at least 8 characters', 'new-password')}${passField('p2', 'The passphrase again', 'new-password')}
<p class="cap">The list is sealed with AES-256-GCM, with a key made from the passphrase by PBKDF2 and 600,000 rounds of SHA-256. Other pages under the same github.io address share this browser's storage, which is why the list is never kept in the clear. A forgotten passphrase cannot be got back.</p>
<div class="trow"><button type="button" class="btn fill shine" data-k="seal"${busy}>${icon('lock', 's')}<span>Lock and keep</span></button><button type="button" class="btn text" data-k="cancel">${icon('cancel', 's')}<span>Cancel</span></button></div></div>`;
        } else if (vault.state === 'locked') {
          h = `<div class="okform"><strong>${icon('lock', 's')}Accounts are kept locked in this browser</strong>${passField('p', 'Passphrase', 'current-password')}
<div class="trow"><button type="button" class="btn fill shine" data-k="open"${busy}>${icon('key', 's')}<span>Unlock</span></button><button type="button" class="btn text danger" data-k="forget">${icon('trash', 's')}<span>Forget them</span></button></div></div>`;
        } else {
          h = `<div class="okrow"><span class="okico on" aria-hidden="true">${icon('shieldlock')}</span><div><strong>Kept in this browser, locked</strong><span class="cap">Every change is sealed again with your passphrase.</span></div><button type="button" class="btn tone" data-k="lock"${busy}>${icon('lock', 's')}<span>Lock now</span></button><button type="button" class="btn text danger" data-k="stop">${icon('cancel', 's')}<span>Stop keeping</span></button></div>`;
        }
        box.innerHTML = h + `<p class="cap okline${vault.bad ? ' badtext' : ''}" role="status">${esc(vault.line)}</p>`;
      };
      const reseal = async () => {
        if (vault.state !== 'open') return;
        vault.busy = true; vault.line = 'Sealing the list again…'; drawKeep();
        try { store(await sealVault(accounts, vault.pass)); vault.line = `Sealed ${accounts.length} account${accounts.length === 1 ? '' : 's'} at ${window.BSG.when(Date.now(), 'time')}.`; vault.bad = false; }
        catch (err) { vault.line = err.message; vault.bad = true; }
        vault.busy = false; drawKeep();
      };
      el('keep').addEventListener('click', async (e) => {
        const b = e.target.closest('button[data-k]');
        if (!b) return;
        const box = el('keep');
        const val = (k) => { const i = $(`input[data-k="${k}"]`, box); return i ? i.value : ''; };
        const k = b.dataset.k;
        vault.bad = false;
        if (k === 'start') { vault.form = true; vault.line = ''; drawKeep(); $('input[data-k=p1]', box).focus(); return; }
        if (k === 'cancel') { vault.form = false; vault.line = ''; drawKeep(); return; }
        if (k === 'seal') {
          const p1 = val('p1'), p2 = val('p2');
          if (passProblem(p1)) { vault.line = passProblem(p1); vault.bad = true; drawKeep(); return; }
          if (p1 !== p2) { vault.line = 'The two passphrases are not the same.'; vault.bad = true; drawKeep(); return; }
          vault.busy = true; vault.line = 'Making the key and sealing…'; drawKeep();
          try {
            const rec = await sealVault(accounts, p1);
            if (!store(rec)) throw new ToolError('This browser does not let the page keep anything, so the accounts stay in this tab only.');
            Object.assign(vault, { state: 'open', pass: p1, form: false, line: `Sealed ${accounts.length} account${accounts.length === 1 ? '' : 's'}.` });
            toast('The accounts are kept, locked with your passphrase');
          } catch (err) { vault.line = err.message; vault.bad = true; }
          vault.busy = false; draw(); return;
        }
        if (k === 'open') {
          const p = val('p');
          vault.busy = true; vault.line = 'Opening…'; drawKeep();
          try {
            const rows = await openVault(readStored(), p);
            let added = 0;
            for (const r of rows) if (!accounts.some((x) => same(x, r))) { accounts.push(Object.assign({ id: nextId++, peek: false, counter: -1, code: '', nextCode: '' }, r)); added++; }
            Object.assign(vault, { state: 'open', pass: p, line: `Opened ${rows.length} kept account${rows.length === 1 ? '' : 's'}.` });
            vault.busy = false; draw();
            if (added !== rows.length) reseal();
            toast('The kept accounts are open');
          } catch (err) { vault.busy = false; vault.line = err.message; vault.bad = true; drawKeep(); const i = $('input[data-k=p]', box); if (i) { i.select(); i.focus(); } }
          return;
        }
        if (k === 'lock') {
          accounts.length = 0;
          Object.assign(vault, { state: 'locked', pass: '', line: 'Locked. The codes are hidden until the passphrase is typed again.' });
          draw(); return;
        }
        if (k === 'stop' || k === 'forget') {
          B.confirmKeys({
            ask: k === 'stop' ? 'Stop keeping the accounts? The locked copy in this browser is deleted. The accounts stay in this tab until it closes.' : 'Forget the kept accounts? The locked copy in this browser is deleted and cannot be opened again.',
            slideLabel: k === 'stop' ? 'Slide to stop keeping them' : 'Slide to forget them',
            armedLine: 'Both keys turned. Armed: slide all the way to delete the locked copy.',
            doneLine: 'The slide reached the end. Deleting the locked copy.',
            keepLabel: 'Keep them',
            fire: () => {
              store(null);
              Object.assign(vault, { state: 'none', pass: '', form: false, line: 'The locked copy is deleted from this browser.' });
              draw();
              toast('The locked copy is deleted');
            },
          });
        }
      });
      el('keep').addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || !e.target.matches('input[type=password]')) return;
        e.preventDefault();
        const b = $('button[data-k=seal], button[data-k=open]', el('keep'));
        if (b && !b.disabled) b.click();
      });

      const tick = async () => {
        const now = Date.now() / 1000;
        el('clock').textContent = `Codes follow the clock of this device: ${new Date().toISOString().slice(11, 19)} UTC. This page makes no network calls, so it cannot compare that clock with a server.`;
        for (const a of accounts) {
          const li = $(`.otp[data-id="${a.id}"]`, list);
          if (!li) continue;
          const counter = Math.floor(now / a.period);
          const left = Math.ceil(a.period - (now % a.period));
          const ring = $('[data-f=left]', li);
          ring.style.setProperty('--p', String(left / a.period));
          ring.classList.toggle('low', left <= 5);
          $('[data-f=secs]', li).textContent = String(left);
          ring.setAttribute('aria-label', `${left} second${left === 1 ? '' : 's'} left`);
          if (counter !== a.counter) {
            a.counter = counter;
            try {
              a.code = await hotp(a.secret, counter, a.digits, a.algorithm);
              a.nextCode = await hotp(a.secret, counter + 1, a.digits, a.algorithm);
            } catch (err) { a.code = ''; a.nextCode = ''; say(err); }
            const code = $('[data-f=code]', li);
            if (!code) continue;
            code.textContent = a.code ? groupCode(a.code) : 'No code';
            code.classList.remove('flip');
            void code.offsetWidth;
            code.classList.add('flip');
          }
          const next = $('[data-f=next]', li);
          next.hidden = !a.peek;
          next.textContent = a.nextCode ? `Next: ${groupCode(a.nextCode)}` : '';
        }
      };
      setInterval(tick, 500);

      const same = (x, a) => x.name === a.name && hex(x.secret) === hex(a.secret) && x.algorithm === a.algorithm && x.digits === a.digits && x.period === a.period;
      const addAccount = (a) => {
        if (accounts.some((x) => same(x, a))) { toast(`${a.name} is already in the list`); return false; }
        accounts.push(Object.assign({ id: nextId++, peek: false, counter: -1, code: '', nextCode: '' }, a));
        draw();
        reseal();
        toast(`${a.name} is added`);
        return true;
      };
      const addTest = () => addAccount({ name: 'Test account (RFC 6238)', issuer: 'RFC 6238', secret: base32Decode(TEST_SECRET), algorithm: 'SHA1', digits: 6, period: 30 });
      el('test').addEventListener('click', addTest);
      el('test2').addEventListener('click', addTest);

      const secretIn = el('secret'), nameIn = el('name'), periodIn = el('period');
      const read = () => {
        const raw = secretIn.value.trim();
        if (!raw) throw new ToolError('Type a base32 secret or a setup address first.');
        if (/^otpauth:/i.test(raw)) {
          const p = parseOtpAuth(raw);
          const name = nameIn.value.trim() || p.account || p.issuer || 'Account';
          return { name, issuer: p.issuer, secret: base32Decode(p.secret), algorithm: p.algorithm, digits: p.digits, period: p.period, fromAddress: true };
        }
        const period = Number(periodIn.value);
        if (!Number.isInteger(period) || period < 1 || period > 3600) throw new ToolError('Seconds per code has to be a whole number from 1 to 3600.');
        return { name: nameIn.value.trim() || 'Account', issuer: '', secret: base32Decode(raw), algorithm: add.algorithm, digits: add.digits, period };
      };
      const qrBox = el('qr');
      const emptyQr = qrBox.innerHTML;
      const drawQr = () => {
        let a = null;
        try { a = secretIn.value.trim() ? read() : null; } catch { a = null; }
        const Q = window.BSG_QR;
        if (!a || !Q) { qrBox.innerHTML = emptyQr; qrBox.classList.remove('on'); el('qrline').textContent = 'Scan with a phone, or type the secret below.'; return; }
        try {
          qrBox.innerHTML = Q.svg(Q.make(otpAuthUrl(a), { level: 'M' }), { label: `QR code of the setup address for ${a.name}`, border: 3 });
          qrBox.classList.add('on');
          el('qrline').textContent = `Scan this with a phone to add ${a.name} there too, then type back the code it shows.`;
        } catch { qrBox.innerHTML = emptyQr; qrBox.classList.remove('on'); }
      };
      const leaveCheck = () => { pending = null; el('checkstep').hidden = true; el('addrow').hidden = false; el('typed').value = ''; };
      const onEdit = () => {
        errBox.hidden = true;
        if (pending) leaveCheck();
        const note = el('fromaddr');
        note.hidden = true;
        drawQr();
        if (!/^\s*otpauth:/i.test(secretIn.value)) return;
        try {
          const a = read();
          note.textContent = `Read from the address: ${a.name}, ${kindLine(a)}. The settings under the name are not used for it.`;
          note.hidden = false;
        } catch { /* said when Add is pressed */ }
      };
      secretIn.addEventListener('input', onEdit);

      // Reading a setup address from a QR code: a picture, a pasted picture, a dropped picture or
      // the camera. Every frame is read here with qr-read.js; nothing leaves the device.
      const Rd = () => window.BSG_QR_READ;
      const readLine = el('readline');
      const readNote = readLine.textContent;
      const fromCode = (text, how) => {
        const t = String(text || '').trim();
        if (!/^otpauth:\/\//i.test(t)) throw new ToolError(`The QR code ${how} holds text, but not a one-time code setup address: it does not start with otpauth://.`);
        secretIn.value = t;
        onEdit();
        let a;
        try { a = read(); } catch (err) { say(err); readLine.textContent = readNote; return; }
        readLine.textContent = `Read the setup address for ${a.name} ${how}. Press Add and check one code to finish.`;
        qrBox.classList.remove('got'); void qrBox.offsetWidth; qrBox.classList.add('got');
        toast(`Read ${a.name} from the QR code`);
      };
      const pixelsOf = async (blob) => {
        let bmp;
        try { bmp = await createImageBitmap(blob); } catch { throw new ToolError('That picture could not be opened. Try a PNG, JPEG, GIF or WebP file.'); }
        const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(bmp, 0, 0, c.width, c.height);
        if (bmp.close) bmp.close();
        return g.getImageData(0, 0, c.width, c.height);
      };
      const readPicture = async (file) => {
        errBox.hidden = true;
        try {
          if (!file || (file.type && !/^image\//.test(file.type))) throw new ToolError('Choose a picture: a PNG, JPEG, GIF or WebP file.');
          if (file.size > 25 * 1024 * 1024) throw new ToolError('That picture is larger than 25 MB. Choose a smaller one.');
          if (!Rd()) throw new ToolError('The QR reader of this page did not load. Reload the page and try again.');
          readLine.textContent = 'Reading the picture on this device.';
          const r = Rd().read(await pixelsOf(file));
          fromCode(r.text, 'from the picture');
        } catch (err) {
          readLine.textContent = readNote;
          say(Rd() && err instanceof Rd().ReadError ? new ToolError(`${err.message} Try a sharper picture with the whole code in it.`) : err);
        }
      };
      el('pick').addEventListener('click', () => el('file').click());
      el('file').addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) readPicture(f); });
      panel.addEventListener('paste', (e) => {
        const item = Array.from((e.clipboardData && e.clipboardData.items) || []).find((i) => /^image\//.test(i.type));
        if (!item) return;
        e.preventDefault();
        readPicture(item.getAsFile());
      });
      qrBox.addEventListener('dragover', (e) => { if (Array.from(e.dataTransfer.types || []).includes('Files')) { e.preventDefault(); qrBox.classList.add('drop'); } });
      qrBox.addEventListener('dragleave', () => qrBox.classList.remove('drop'));
      qrBox.addEventListener('drop', (e) => { e.preventDefault(); qrBox.classList.remove('drop'); const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (f) readPicture(f); });

      let cam = null;
      const camBtn = el('camera');
      const stopCam = () => {
        if (!cam) return;
        clearTimeout(cam.timer);
        cam.stream.getTracks().forEach((t) => t.stop());
        cam = null;
        el('video').srcObject = null;
        el('cam').hidden = true;
        camBtn.setAttribute('aria-pressed', 'false');
      };
      camBtn.setAttribute('aria-pressed', 'false');
      camBtn.addEventListener('click', async () => {
        errBox.hidden = true;
        if (cam) { stopCam(); return; }
        try {
          if (!Rd()) throw new ToolError('The QR reader of this page did not load. Reload the page and try again.');
          if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new ToolError('This browser does not let pages use the camera here. Read a picture instead.');
          let stream;
          try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }); } catch (err) {
            throw new ToolError(err && err.name === 'NotAllowedError' ? 'The camera was not allowed. Allow it for this page in the browser, or read a picture instead.'
              : err && err.name === 'NotFoundError' ? 'No camera was found on this device. Read a picture instead.' : 'The camera could not be started. Read a picture instead.');
          }
          const video = el('video');
          cam = { stream, timer: 0 };
          video.srcObject = stream;
          el('cam').hidden = false;
          camBtn.setAttribute('aria-pressed', 'true');
          el('camline').textContent = 'Hold the QR code inside the frame.';
          try { await video.play(); } catch { /* muted inline video plays on most browsers; frames are read either way */ }
          const c = document.createElement('canvas');
          const g = c.getContext('2d', { willReadFrequently: true });
          const tick = () => {
            if (!cam) return;
            if (video.videoWidth) {
              const s = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
              c.width = Math.round(video.videoWidth * s); c.height = Math.round(video.videoHeight * s);
              g.drawImage(video, 0, 0, c.width, c.height);
              let text = null;
              try { text = Rd().read(g.getImageData(0, 0, c.width, c.height)).text; } catch { /* no code in this frame yet */ }
              if (text !== null) {
                if (/^otpauth:\/\//i.test(text.trim())) { stopCam(); fromCode(text, 'with the camera'); return; }
                el('camline').textContent = 'That QR code is not a one-time code setup address. Hold up the one the service shows.';
              }
            }
            cam.timer = setTimeout(tick, 200);
          };
          tick();
        } catch (err) { stopCam(); say(err); }
      });
      el('camstop').addEventListener('click', stopCam);
      document.addEventListener('visibilitychange', () => { if (document.hidden) stopCam(); });
      nameIn.addEventListener('input', () => { if (!pending) drawQr(); });
      periodIn.addEventListener('input', () => { if (!pending) drawQr(); });
      el('add').addEventListener('click', () => {
        errBox.hidden = true;
        try {
          const a = read();
          delete a.fromAddress;
          if (accounts.some((x) => same(x, a))) { toast(`${a.name} is already in the list`); return; }
          pending = a;
          drawQr();
          el('checkfor').textContent = `Type the code that your phone or the service shows now for ${a.name}. It proves the secret was copied right.`;
          el('checkstep').hidden = false; el('addrow').hidden = true;
          el('typed').focus();
        } catch (err) { say(err); secretIn.focus(); if (err.offset >= 0 && !/^\s*otpauth:/i.test(secretIn.value)) secretIn.setSelectionRange(err.offset, err.offset + 1); }
      });
      const confirmCheck = async () => {
        if (!pending) return;
        errBox.hidden = true;
        try {
          const step = await checkCode(pending, el('typed').value, Date.now() / 1000);
          if (step === null) throw new ToolError(`That code does not match ${pending.name}. Check the secret, and that the clock of this device and the phone are right.`);
          const a = pending;
          leaveCheck();
          if (addAccount(a)) { secretIn.value = ''; nameIn.value = ''; el('fromaddr').hidden = true; drawQr(); }
          if (step !== 0) toast(`The code matched the ${step < 0 ? 'step before' : 'next step'}: the two clocks differ a little`);
        } catch (err) { say(err); el('typed').select(); el('typed').focus(); }
      };
      el('confirm').addEventListener('click', confirmCheck);
      el('typed').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); confirmCheck(); } });
      el('back').addEventListener('click', () => { leaveCheck(); errBox.hidden = true; secretIn.focus(); });
      B.wireCombo($('.combo', el('algorithm')), (v) => { add.algorithm = v; if (!pending) drawQr(); });
      B.wireCombo($('.combo', el('digits')), (v) => { add.digits = Number(v); if (!pending) drawQr(); });
      B.wireSearch($('.search', el('filterbox')), (s) => { filter = s.test; applyFilter(); });

      list.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-act]');
        if (!b) return;
        const li = b.closest('.otp');
        const a = accounts.find((x) => String(x.id) === li.dataset.id);
        if (!a) return;
        const ask = (on) => { $('[data-f=acts]', li).hidden = on; $('[data-f=ask]', li).hidden = !on; };
        if (b.dataset.act === 'copy') { if (a.code) copyText(a.code, `The code for ${a.name} is copied`); }
        else if (b.dataset.act === 'next') { a.peek = !a.peek; b.setAttribute('aria-pressed', String(a.peek)); tick(); }
        else if (b.dataset.act === 'remove') { ask(true); $('[data-act=no]', li).focus(); }
        else if (b.dataset.act === 'no') { ask(false); $('[data-act=remove]', li).focus(); }
        else if (b.dataset.act === 'yes') { accounts.splice(accounts.indexOf(a), 1); draw(); reseal(); toast(`${a.name} is removed`); }
      });
      el('check').addEventListener('click', async () => {
        const out = el('checked');
        out.textContent = 'Checking…';
        const r = await selfCheck();
        out.textContent = r.failed.length
          ? `${r.passed} of ${r.total} published test values match in this browser. Not matching: ${r.failed.join('; ')}. Do not rely on the codes here.`
          : `All ${r.total} published test values match in this browser: SHA-256, Base64, base32, RFC 4226 and RFC 6238.`;
        out.classList.toggle('badtext', r.failed.length > 0);
      });
      el('export').addEventListener('click', () => {
        const rows = accounts.map((a) => ({ name: a.name, issuer: a.issuer, algorithm: ALGORITHMS[a.algorithm], digits: a.digits, secondsPerCode: a.period }));
        saveBlob(new Blob([JSON.stringify({ note: 'A list of accounts without their secrets. It cannot make codes.', accounts: rows }, null, 2) + '\n'], { type: 'application/json' }), 'one-time-code-accounts.json');
        toast('Saved the list without secrets');
      });
      draw();
    }

    // ================================================================ Types
    // ================================================================ Draw
    function wireDraw(panel) {
      const D = window.BSG_DRAW;
      if (!panel || !D) return;
      const el = (k) => $(`[data-dr="${k}"]`, panel);
      const canvas = el('canvas'), stage = el('stage'), ring = el('ring');
      const ctx = canvas.getContext('2d');
      const PAPER = '#f7f8fb';
      const st = {
        strokes: [], pic: null, undo: [], redo: [], pen: 'ballpoint', colour: '#4fb3ff', width: 6, opacity: 1, lock: false,
        fmt: 'png', scale: 2, W: 1600, H: 1000, id: 0, live: null, mark: null, test: null, erasing: false,
      };
      const nextId = () => ++st.id;
      const k = () => Math.max(st.W, st.H) / 1200; // slider width to picture pixels
      const isOpen = () => !panel.hidden;

      // ---------- painting
      const paintStroke = (g, s) => {
        for (const L of D.layers(s)) {
          g.save();
          g.globalAlpha = L.alpha;
          if (L.blend === 'multiply') g.globalCompositeOperation = 'multiply';
          if (L.glow) g.filter = `blur(${L.glow}px)`;
          g.strokeStyle = L.white ? '#ffffff' : s.color;
          g.lineCap = L.cap;
          g.lineJoin = 'round';
          for (const p of L.parts) {
            g.beginPath();
            g.moveTo(p.pts[0][0], p.pts[0][1]);
            for (const q of p.pts.slice(1)) g.lineTo(q[0], q[1]);
            if (p.closed) g.closePath();
            g.lineWidth = p.w;
            g.stroke();
          }
          g.restore();
        }
      };
      const paintAll = (g, strokes) => {
        if (st.pic) g.drawImage(st.pic.img, 0, 0, st.W, st.H);
        else { g.fillStyle = PAPER; g.fillRect(0, 0, st.W, st.H); }
        for (const s of D.order(strokes)) paintStroke(g, s);
      };
      const shown = () => {
        if (!st.live) return st.strokes;
        const live = st.live.straight ? Object.assign({}, st.live, { pts: D.straighten(st.live.pts) }) : st.live;
        return st.strokes.concat(live);
      };
      let frame = 0;
      const render = () => {
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          ctx.clearRect(0, 0, st.W, st.H);
          paintAll(ctx, shown());
          const m = st.mark && st.strokes.find((s) => s.id === st.mark);
          if (m) {
            const xs = m.pts.map((p) => p[0]), ys = m.pts.map((p) => p[1]);
            const pad = m.width * 2 + 8 * k();
            ctx.save();
            ctx.setLineDash([10 * k(), 8 * k()]);
            ctx.lineWidth = 2 * k();
            ctx.strokeStyle = getComputedStyle(panel).getPropertyValue('--acc').trim() || '#1fa84f';
            ctx.strokeRect(Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) - Math.min(...xs) + pad * 2, Math.max(...ys) - Math.min(...ys) + pad * 2);
            ctx.restore();
          }
        });
      };

      // ---------- history
      const snap = () => ({ strokes: st.strokes, pic: st.pic });
      const remember = () => { st.undo.push(snap()); if (st.undo.length > 200) st.undo.shift(); st.redo = []; };
      const restore = (s) => {
        const resized = s.pic !== st.pic;
        st.strokes = s.strokes;
        st.pic = s.pic;
        if (resized) size();
        draw();
      };
      const undo = () => { if (!st.undo.length) return; st.redo.push(snap()); restore(st.undo.pop()); };
      const redo = () => { if (!st.redo.length) return; st.undo.push(snap()); restore(st.redo.pop()); };
      el('undo').addEventListener('click', undo);
      el('redo').addEventListener('click', redo);

      // ---------- the list and the counts
      const list = el('list');
      const drawList = () => {
        const n = st.strokes.length;
        el('count').textContent = n ? `${n} stroke${n === 1 ? '' : 's'}` : 'None';
        el('histcap').textContent = (n ? `${n} stroke${n === 1 ? '' : 's'}` : 'No strokes') + (st.redo.length ? `, ${st.redo.length} step${st.redo.length === 1 ? '' : 's'} to redo` : '');
        el('undo').disabled = !st.undo.length;
        el('redo').disabled = !st.redo.length;
        el('clear').disabled = !n;
        const rows = st.strokes.filter((s) => !st.test || st.test(`${s.label} ${D.PEN[s.pen].name}`));
        list.innerHTML = rows.map((s) => `<li data-id="${s.id}"><i class="tddot" style="--c:${esc(s.color)}"></i><input class="tdname" type="text" value="${esc(s.label)}" aria-label="Name of ${esc(s.label)}" spellcheck="false"><span class="cap">${esc(D.PEN[s.pen].name)}</span><button type="button" class="btn text icon" data-act="remove" aria-label="Remove ${esc(s.label)}" title="Remove">${icon('trash', 's')}</button></li>`).join('');
        el('none').hidden = rows.length > 0;
        el('none').textContent = n ? 'No stroke matches this search.' : 'No strokes yet. Draw on the board.';
      };
      const draw = () => { drawList(); render(); el('on').textContent = st.pic ? st.pic.name : 'a blank board'; };
      const idOf = (e) => Number(e.target.closest('li') && e.target.closest('li').dataset.id);
      list.addEventListener('change', (e) => {
        if (!e.target.classList.contains('tdname')) return;
        const id = idOf(e);
        const name = e.target.value.trim();
        if (!name) { drawList(); return; }
        remember();
        st.strokes = st.strokes.map((s) => (s.id === id ? Object.assign({}, s, { label: name }) : s));
        drawList();
      });
      list.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act=remove]');
        if (!b) return;
        const id = idOf(e);
        const gone = st.strokes.find((s) => s.id === id);
        remember();
        st.strokes = st.strokes.filter((s) => s.id !== id);
        st.mark = null;
        draw();
        toast(`Removed ${gone ? gone.label : 'the stroke'}. Undo brings it back.`);
      });
      const markFrom = (e) => { const id = idOf(e); st.mark = id || null; render(); };
      list.addEventListener('pointerover', markFrom);
      list.addEventListener('focusin', markFrom);
      list.addEventListener('pointerleave', () => { st.mark = null; render(); });
      list.addEventListener('focusout', () => { st.mark = null; render(); });
      B.wireSearch($('.search', el('find')), ({ q, test }) => { st.test = q ? test : null; drawList(); });

      // ---------- pens, colours and sliders
      const penLine = () => {
        const p = D.PEN[st.pen];
        el('penline').innerHTML = `<kbd>${esc(p.key)}</kbd><strong>${esc(p.name)} (${esc(p.key)})</strong><span>${esc(p.tip)}${st.lock ? '. Shift lock on.' : ''}</span>`;
        el('penline').classList.remove('pop');
        void el('penline').offsetWidth;
        el('penline').classList.add('pop');
      };
      const pickPen = (id) => {
        if (!D.PEN[id]) return;
        st.pen = id;
        for (const b of $$('[data-pen]', panel)) b.setAttribute('aria-pressed', String(b.dataset.pen === id));
        stage.dataset.pen = id;
        penLine();
      };
      el('pens').addEventListener('click', (e) => { const b = e.target.closest('[data-pen]'); if (b) pickPen(b.dataset.pen); });
      const pickColour = (hex) => {
        st.colour = hex;
        for (const b of $$('[data-colour]', panel)) b.setAttribute('aria-pressed', String(b.dataset.colour === hex));
        el('own').value = hex;
        panel.style.setProperty('--ink', hex);
      };
      el('swatches').addEventListener('click', (e) => { const b = e.target.closest('[data-colour]'); if (b) pickColour(b.dataset.colour); });
      el('own').addEventListener('input', () => pickColour(el('own').value));
      el('width').addEventListener('input', () => { st.width = Number(el('width').value); el('widthout').textContent = st.width; });
      el('opacity').addEventListener('input', () => { st.opacity = Number(el('opacity').value) / 100; el('opout').textContent = `${el('opacity').value}%`; });
      wireSwitch($('[data-opt=drlock]', panel), (on) => { st.lock = on; penLine(); });
      const segPick = (box, value) => { for (const b of $$('button', box)) b.setAttribute('aria-pressed', String(b.dataset.value === value)); };
      el('shape').addEventListener('click', (e) => { const b = e.target.closest('button[data-value]'); if (!b) return; segPick(el('shape'), b.dataset.value); el('bar').dataset.shape = b.dataset.value; });

      // ---------- the board size
      const size = () => {
        st.W = st.pic ? st.pic.w : 1600;
        st.H = st.pic ? st.pic.h : 1000;
        canvas.width = st.W;
        canvas.height = st.H;
        stage.style.setProperty('--ratio', `${st.W} / ${st.H}`);
        exportLabel();
      };

      // ---------- drawing with a pointer
      const at = (e) => {
        const r = canvas.getBoundingClientRect();
        return [((e.clientX - r.left) / r.width) * st.W, ((e.clientY - r.top) / r.height) * st.H, e.pressure || 0.5, e.timeStamp];
      };
      const showRing = (e) => {
        const r = stage.getBoundingClientRect();
        const cr = canvas.getBoundingClientRect();
        const pen = D.PEN[st.pen];
        const px = Math.max(6, (st.width * k() * (pen.shape ? 1 : pen.mult)) * (cr.width / st.W));
        ring.style.setProperty('--x', `${e.clientX - r.left}px`);
        ring.style.setProperty('--y', `${e.clientY - r.top}px`);
        ring.style.setProperty('--s', `${px}px`);
        ring.hidden = false;
      };
      const eraseAt = (p) => {
        const r = (st.width * k() * D.PEN.eraser.mult) / 2;
        const after = D.erase(st.strokes, p[0], p[1], r, nextId);
        if (after !== st.strokes) {
          if (!st.erasing) { remember(); st.erasing = true; }
          st.strokes = after;
          drawList();
          render();
        }
      };
      canvas.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        try { canvas.setPointerCapture(e.pointerId); } catch {}
        const p = at(e);
        stage.classList.add('inking');
        if (st.pen === 'eraser') { st.erasing = false; st.live = { eraser: true }; eraseAt(p); return; }
        st.live = { id: nextId(), pen: st.pen, color: st.colour, width: st.width * k(), opacity: st.opacity, pts: [p], label: '', straight: st.lock || e.shiftKey };
        render();
      });
      canvas.addEventListener('pointermove', (e) => {
        showRing(e);
        if (!st.live) return;
        const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
        if (st.live.eraser) { for (const ev of events.length ? events : [e]) eraseAt(at(ev)); return; }
        const pen = D.PEN[st.live.pen];
        if (pen.shape) st.live.pts = [st.live.pts[0], at(e)];
        else for (const ev of events.length ? events : [e]) { const p = at(ev); const last = st.live.pts[st.live.pts.length - 1]; if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 0.75) st.live.pts.push(p); }
        st.live.straight = st.lock || e.shiftKey;
        render();
      });
      const finish = () => {
        const live = st.live;
        st.live = null;
        stage.classList.remove('inking');
        if (!live || live.eraser) { st.erasing = false; render(); return; }
        const pen = D.PEN[live.pen];
        let pts = live.straight && !pen.shape ? D.straighten(live.pts) : live.pts;
        if (pen.shape && (pts.length < 2 || Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) < 3)) { render(); return; }
        pts = pts.map((p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10, p[2], Math.round(p[3])]);
        remember();
        const s = { id: live.id, pen: live.pen, color: live.color, width: live.width, opacity: live.opacity, pts, label: D.labelFor(st.strokes, live.pen) };
        st.strokes = st.strokes.concat(s);
        draw();
      };
      canvas.addEventListener('pointerup', finish);
      canvas.addEventListener('pointercancel', finish);
      canvas.addEventListener('pointerleave', () => { ring.hidden = true; });

      // ---------- keys, only while this tool shows and no field has the focus
      document.addEventListener('keydown', (e) => {
        if (!isOpen() || e.altKey) return;
        const t = e.target;
        if (t && (t.closest('input, textarea, select, [contenteditable], dialog, .combo'))) return;
        const key = e.key.toLowerCase();
        if ((e.ctrlKey || e.metaKey) && key === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
        if ((e.ctrlKey || e.metaKey) && key === 'y') { e.preventDefault(); redo(); return; }
        if (e.ctrlKey || e.metaKey) return;
        const pen = D.PENS.find((p) => p.key.toLowerCase() === key);
        if (pen) { e.preventDefault(); pickPen(pen.id); }
      });

      // ---------- opening a picture
      const openPicture = (file) => {
        if (!file) return;
        if (file.type && !file.type.startsWith('image/')) { toast('That is not a picture. Open a PNG, JPEG, WebP or GIF.'); return; }
        if (file.size > 40 * 1048576) { toast('That picture is over 40 MB. Open a smaller one.'); return; }
        const read = new FileReader();
        read.onload = () => {
          const img = new Image();
          img.onload = () => {
            const big = Math.max(img.naturalWidth, img.naturalHeight);
            const f = big > 3000 ? 3000 / big : 1;
            remember();
            st.pic = { name: file.name || 'a pasted picture', href: read.result, img, w: Math.max(1, Math.round(img.naturalWidth * f)), h: Math.max(1, Math.round(img.naturalHeight * f)) };
            st.strokes = [];
            size();
            draw();
            toast(`Drawing on ${st.pic.name}. Undo goes back to the earlier board.`);
          };
          img.onerror = () => toast('That picture could not be read.');
          img.src = read.result;
        };
        read.readAsDataURL(file);
      };
      el('pick').addEventListener('click', () => el('file').click());
      el('file').addEventListener('change', () => { openPicture(el('file').files[0]); el('file').value = ''; });
      el('blank').addEventListener('click', () => {
        if (!st.pic && !st.strokes.length) return;
        remember();
        st.pic = null;
        st.strokes = [];
        size();
        draw();
        toast('A blank board. Undo brings back the last one.');
      });
      const card = $('[data-dr-drop]', panel);
      card.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); card.classList.add('over'); } });
      card.addEventListener('dragleave', (e) => { if (!card.contains(e.relatedTarget)) card.classList.remove('over'); });
      card.addEventListener('drop', (e) => { e.preventDefault(); card.classList.remove('over'); openPicture(e.dataTransfer.files[0]); });
      document.addEventListener('paste', (e) => {
        if (!isOpen() || !e.clipboardData) return;
        const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/'));
        if (f) { e.preventDefault(); openPicture(f); }
      });

      // ---------- export
      const baseName = () => (st.pic ? st.pic.name.replace(/\.[a-z0-9]+$/i, '') + ' annotated' : 'Drawing');
      const exportLabel = () => {
        const b = el('export');
        $('span', b).textContent = st.fmt === 'png' ? `Export PNG at ${st.scale}x, ${st.W * st.scale} x ${st.H * st.scale}` : 'Export SVG of what is shown';
        for (const x of $$('button', el('scale'))) { x.disabled = st.fmt !== 'png'; }
      };
      el('fmt').addEventListener('click', (e) => { const b = e.target.closest('button[data-value]'); if (!b) return; st.fmt = b.dataset.value; segPick(el('fmt'), st.fmt); exportLabel(); });
      el('scale').addEventListener('click', (e) => { const b = e.target.closest('button[data-value]'); if (!b || b.disabled) return; st.scale = Number(b.dataset.value); segPick(el('scale'), b.dataset.value); exportLabel(); });
      el('export').addEventListener('click', () => {
        const name = baseName();
        if (st.fmt === 'svg') {
          const svg = D.toSvg(st.strokes, st.W, st.H, st.pic ? { href: st.pic.href } : null, PAPER);
          saveBlob(new Blob([svg], { type: 'image/svg+xml' }), `${name}.svg`);
          toast(`Saved ${name}.svg`);
          return;
        }
        let s = st.scale;
        while (s > 1 && st.W * st.H * s * s > 64e6) s--;
        const c = document.createElement('canvas');
        c.width = st.W * s;
        c.height = st.H * s;
        const g = c.getContext('2d');
        g.scale(s, s);
        paintAll(g, st.strokes);
        c.toBlob((blob) => {
          if (!blob) { toast('This browser could not make the PNG.'); return; }
          saveBlob(blob, `${name}.png`);
          toast(s === st.scale ? `Saved ${name}.png at ${s}x` : `Saved ${name}.png at ${s}x, the most this picture allows`);
        }, 'image/png');
      });

      // ---------- clear behind two keys
      el('clear').addEventListener('click', () => {
        const n = st.strokes.length;
        if (!n) return;
        B.confirmKeys({
          ask: `<strong>Clear all ${n} stroke${n === 1 ? '' : 's'} on ${esc(st.pic ? st.pic.name : 'the blank board')}?</strong> Undo brings them back until this tab closes. Turn both keys, then slide all the way.`,
          slideLabel: 'Slide all the way to clear every stroke',
          armedLine: 'Both keys turned. Armed: slide all the way to clear every stroke.',
          doneLine: 'Clearing every stroke now.',
          keepLabel: 'Keep the strokes',
          fire: () => { remember(); st.strokes = []; st.mark = null; draw(); toast('All strokes cleared. Undo brings them back.'); },
        });
      });

      pickPen('ballpoint');
      pickColour('#4fb3ff');
      size();
      draw();
    }

    // ================================================================ Web app builder
    function wireWebapp(panel) {
      const W = window.BSG_WEBAPP;
      const X = window.BSG_EXPORT;
      if (!panel || !W || !X) return;
      const el = (k) => $(`[data-wa="${k}"]`, panel);
      const appJs = (document.getElementById('wa-appjs') || {}).textContent || '';
      const st = { page: W.sample(), sel: 'e3', bp: 'desktop', tab: 'content', undo: [], redo: [], versions: [], live: 0, target: 'local', style: null, test: null, menuTest: null };
      const isOpen = () => !panel.hidden;
      const sel = () => (st.sel ? W.find(st.page, st.sel) : null);
      const BP = Object.fromEntries(W.BREAKPOINTS.map((b) => [b.id, b]));
      const T = Object.fromEntries(W.TARGETS.map((t) => [t.id, t]));
      const time = (d) => window.BSG.when(d, 'hm');

      // ---------- history
      const change = (page, id) => {
        if (page === st.page) return;
        st.undo.push({ page: st.page, sel: st.sel });
        if (st.undo.length > 200) st.undo.shift();
        st.redo = [];
        st.page = page;
        if (id !== undefined) st.sel = id;
        draw();
      };
      const undo = () => { if (!st.undo.length) return; st.redo.push({ page: st.page, sel: st.sel }); Object.assign(st, st.undo.pop()); draw(); };
      const redo = () => { if (!st.redo.length) return; st.undo.push({ page: st.page, sel: st.sel }); Object.assign(st, st.redo.pop()); draw(); };
      el('undo').addEventListener('click', undo);
      el('redo').addEventListener('click', redo);

      // ---------- the live preview, in its own shadow root so the website's styles stay out
      const host = el('host');
      const shadow = host.attachShadow({ mode: 'open' });
      const BUILDER_CSS = '[data-id]{cursor:pointer;transition:outline-color .2s}[data-id]:hover{outline:1px dashed rgba(31,168,79,.6);outline-offset:3px}[data-sel]{outline:2px dashed #1fa84f!important;outline-offset:3px;animation:wa-pick .5s cubic-bezier(.3,1.5,.5,1)}[data-drop=before]{box-shadow:0 -4px 0 #1fa84f}[data-drop=after]{box-shadow:0 4px 0 #1fa84f}[data-drop=inside]{background:rgba(31,168,79,.12)!important}.wa-hidden{opacity:.32;filter:grayscale(1);outline:1px dashed rgba(127,127,127,.7);outline-offset:2px}@keyframes wa-pick{0%{outline-offset:10px;outline-color:transparent}}@media (prefers-reduced-motion:reduce){[data-sel]{animation:none}}';
      const frame = el('frame');
      const stage = el('stage');
      const fit = () => {
        const w = BP[st.bp].width;
        const room = stage.clientWidth - 2;
        const k = Math.min(1, room / w);
        frame.style.width = `${w}px`;
        frame.style.transform = `scale(${k})`;
        stage.style.height = `${Math.ceil(frame.offsetHeight * k) + 2}px`;
        stage.dataset.scale = k.toFixed(2);
      };
      new ResizeObserver(fit).observe(stage);
      new ResizeObserver(fit).observe(frame);
      const drawPreview = () => {
        shadow.innerHTML = `<style>${W.CSS}${BUILDER_CSS}</style>${W.html(st.page, { ids: true })}`;
        const s = st.sel && shadow.querySelector(`[data-id="${CSS.escape(st.sel)}"]`);
        if (s) s.setAttribute('data-sel', '');
        fit();
      };
      shadow.addEventListener('click', (e) => {
        e.preventDefault();
        const t = e.target.closest && e.target.closest('[data-id]');
        st.sel = t ? t.dataset.id : null;
        draw();
      });
      shadow.addEventListener('submit', (e) => e.preventDefault());

      // ---------- dragging elements in, and layers about
      let dragging = null;
      const whereIn = (target, e) => {
        const r = target.getBoundingClientRect();
        const y = (e.clientY - r.top) / Math.max(1, r.height);
        const it = W.find(st.page, target.dataset.id || target.dataset.layer);
        if (it && it.item.type === 'section' && y > 0.25 && y < 0.75) return 'inside';
        return y < 0.5 ? 'before' : 'after';
      };
      const clearDrop = () => { for (const n of [...shadow.querySelectorAll('[data-drop]'), ...panel.querySelectorAll('[data-drop]')]) n.removeAttribute('data-drop'); };
      const dropOn = (targetId, where) => {
        if (!dragging) return;
        if (dragging.add) {
          const r = W.add(st.page, dragging.add, null);
          const placed = W.place(r.page, r.id, targetId, where);
          change(placed.page, r.id);
          toast(`${W.EL[dragging.add].label} added ${where === 'inside' ? 'inside the section' : where === 'before' ? 'before' : 'after'} ${W.label(W.find(st.page, targetId).item)}.`);
        } else if (dragging.move) {
          const m = W.find(st.page, dragging.move);
          if (m && m.item.locked) { toast(`${W.label(m.item)} is locked. Unlock it to move it.`, { kind: 'info' }); dragging = null; return; }
          const r = W.place(st.page, dragging.move, targetId, where);
          change(r.page, dragging.move);
        }
        dragging = null;
      };
      const tiles = el('tiles');
      tiles.addEventListener('dragstart', (e) => { const b = e.target.closest('[data-add]'); if (!b) return; dragging = { add: b.dataset.add }; e.dataTransfer.setData('text/plain', b.dataset.add); e.dataTransfer.effectAllowed = 'copy'; });
      tiles.addEventListener('dragend', () => { dragging = null; clearDrop(); });
      shadow.addEventListener('dragover', (e) => {
        if (!dragging) return;
        const t = e.target.closest && e.target.closest('[data-id]');
        e.preventDefault();
        clearDrop();
        if (t && t.dataset.id !== dragging.move) t.setAttribute('data-drop', whereIn(t, e));
      });
      shadow.addEventListener('drop', (e) => {
        if (!dragging) return;
        e.preventDefault();
        const t = e.target.closest && e.target.closest('[data-id]');
        const where = t ? whereIn(t, e) : 'after';
        clearDrop();
        const list = W.flatten(st.page);
        const target = t ? t.dataset.id : list.length ? st.page.items[st.page.items.length - 1].id : null;
        if (target) dropOn(target, where);
        else if (dragging.add) { change(W.add(st.page, dragging.add, null).page); dragging = null; }
      });
      stage.addEventListener('dragover', (e) => { if (dragging) e.preventDefault(); });

      // ---------- the element tiles
      tiles.addEventListener('click', (e) => {
        const b = e.target.closest('[data-add]');
        if (!b) return;
        const r = W.add(st.page, b.dataset.add, st.sel);
        change(r.page, r.id);
        toast(`${W.EL[b.dataset.add].label} added${st.sel ? '' : ' at the end'}. Undo takes it out.`);
      });
      B.wireSearch($('.search', el('elfind')), ({ q, test }) => {
        let n = 0;
        for (const b of $$('[data-add]', tiles)) { const on = !q || test(b.textContent); b.hidden = !on; n += on; }
        el('notiles').hidden = n > 0;
      });

      // ---------- layers
      const layers = el('layers');
      const drawLayers = () => {
        const rows = W.flatten(st.page);
        el('count').textContent = `${rows.length} element${rows.length === 1 ? '' : 's'}`;
        layers.innerHTML = `<li><button type="button" data-layer="" aria-pressed="${!st.sel}" style="--depth:0">${icon('webapp', 's')}<span>Page, ${esc(st.page.name)}</span></button></li>` + rows.map((r) => `<li><button type="button" draggable="true" data-layer="${esc(r.item.id)}" aria-pressed="${r.item.id === st.sel}" style="--depth:${r.depth + 1}">${icon('drag', 's grip')}${icon(W.EL[r.item.type].icon, 's')}<span>${esc(W.label(r.item))}</span>${r.item.hidePhone ? `<i class="twaoff" title="Hidden on phones">${icon('phone', 's')}</i>` : ''}${r.item.hidden ? `<i class="twaoff" title="Hidden from the page">${icon('off', 's')}</i>` : ''}${r.item.locked ? `<i class="twaoff" title="Locked">${icon('lock', 's')}</i>` : ''}</button></li>`).join('');
      };
      layers.addEventListener('click', (e) => { const b = e.target.closest('[data-layer]'); if (!b) return; st.sel = b.dataset.layer || null; draw(); });
      layers.addEventListener('dragstart', (e) => { const b = e.target.closest('[data-layer]'); if (!b || !b.dataset.layer) return; dragging = { move: b.dataset.layer }; e.dataTransfer.setData('text/plain', b.dataset.layer); e.dataTransfer.effectAllowed = 'move'; });
      layers.addEventListener('dragend', () => { dragging = null; clearDrop(); });
      layers.addEventListener('dragover', (e) => { const b = e.target.closest('[data-layer]'); if (!dragging || !b || !b.dataset.layer) return; e.preventDefault(); clearDrop(); if (b.dataset.layer !== dragging.move) b.setAttribute('data-drop', whereIn(b, e)); });
      layers.addEventListener('drop', (e) => { const b = e.target.closest('[data-layer]'); if (!dragging || !b || !b.dataset.layer) return; e.preventDefault(); const where = whereIn(b, e); clearDrop(); dropOn(b.dataset.layer, where); });

      // ---------- the inspector
      const segPick = (box, value) => { for (const b of $$('button[data-value]', box)) b.setAttribute('aria-pressed', String(b.dataset.value === String(value))); };
      const setCombo = (box, value) => {
        const opt = $(`[role=option][data-value="${CSS.escape(value)}"]`, box);
        if (!opt) return;
        for (const o of $$('[role=option]', box)) o.setAttribute('aria-selected', String(o === opt));
        const btn = $('.combo-btn', box);
        $('span', btn).textContent = opt.dataset.label;
        const lead = $('svg', btn);
        const tmp = document.createElement('div');
        tmp.innerHTML = icon(opt.dataset.icon, 's');
        if (lead && tmp.firstChild) lead.innerHTML = tmp.firstChild.innerHTML;
      };
      const val = (k, v) => { const i = el(k); if (i && document.activeElement !== i) i.value = v ?? ''; };
      const drawInspector = () => {
        const s = sel();
        const it = s ? s.item : null;
        const type = it ? it.type : 'page';
        el('selcap').textContent = it ? `${W.label(it)}, at ${st.bp} size` : `The page, ${st.page.name}`;
        for (const f of $$('.twaf', panel)) f.hidden = !(f.dataset.part === st.tab && f.dataset.on.split(' ').includes(type));
        segPick(el('tab'), st.tab);
        val('name', st.page.name);
        if (!it) return;
        el('textlabel').textContent = { heading: 'Heading text', button: 'Button label', form: 'Form heading' }[type] || 'Text';
        val('text', it.text); val('title', it.title); val('body', it.text); val('alt', it.alt); val('href', it.href);
        val('fields', it.fields); val('submit', it.submit); val('aria', it.aria);
        if ('level' in it) segPick(el('level'), it.level);
        $('[data-opt=waphone]', panel).setAttribute('aria-checked', String(!it.hidePhone));
        if ('radius' in it) { val('radius', it.radius); el('radiusout').textContent = `${it.radius} px`; el('radiuslabel').textContent = type === 'cards' ? 'Card corner radius' : 'Corner radius'; }
        if ('cols' in it) { el('colslabel').textContent = `Columns at ${st.bp} size`; el('colsout').textContent = it.cols[st.bp]; el('colsdn').disabled = it.cols[st.bp] <= 1; el('colsup').disabled = it.cols[st.bp] >= 4; }
        if ('tone' in it) { segPick(el('tone'), it.tone); el('tonelabel').textContent = type === 'cards' ? 'Progress colour' : 'Button colour'; }
        if ('bind' in it) {
          setCombo(el('bind'), it.bind);
          segPick(el('refresh'), it.refresh);
          const b = W.BIND[it.bind];
          el('datacap').textContent = b.file ? `Reads data/${b.file} again every ${it.refresh} seconds. The sample has ${W.SAMPLE[it.bind].length} rows; your server can rewrite the file.` : 'Not bound: it shows a note until you pick data.';
        }
        el('nopic').disabled = !it.src;
        el('hrefcap').classList.toggle('bad', !!it.href && W.safeHref(it.href) === '#' && it.href !== '#');
      };
      el('tab').addEventListener('click', (e) => { const b = e.target.closest('button[data-value]'); if (!b) return; st.tab = b.dataset.value; drawInspector(); });
      // Typing changes the page; one history step per field until it loses focus.
      let typing = null;
      const edit = (k, key, map = (v) => v) => {
        const i = el(k);
        i.addEventListener('focus', () => { typing = null; });
        i.addEventListener('input', () => {
          const v = map(i.value);
          if (k === 'name') { if (!v.trim()) return; if (!typing) { change(Object.assign({}, st.page, { name: v.slice(0, 80) })); typing = true; } else { st.page = Object.assign({}, st.page, { name: v.slice(0, 80) }); draw(); } return; }
          const s = sel();
          if (!s) return;
          const page = W.update(st.page, s.item.id, { [key]: v });
          if (!typing) { change(page); typing = true; } else { st.page = page; draw(); }
        });
        i.addEventListener('blur', () => { typing = null; drawInspector(); });
      };
      edit('name', 'name'); edit('title', 'title'); edit('text', 'text'); edit('body', 'text'); edit('alt', 'alt');
      edit('href', 'href'); edit('fields', 'fields'); edit('submit', 'submit'); edit('aria', 'aria');
      const set = (patch) => { const s = sel(); if (!s) return; if (s.item.locked) { toast(`${W.label(s.item)} is locked. Unlock it from its menu to change it.`, { kind: 'info' }); drawInspector(); return; } change(W.update(st.page, s.item.id, patch)); };
      el('level').addEventListener('click', (e) => { const b = e.target.closest('button[data-value]'); if (b) set({ level: Number(b.dataset.value) }); });
      wireSwitch($('[data-opt=waphone]', panel), (on) => set({ hidePhone: !on }));
      let radiusTyping = false;
      el('radius').addEventListener('input', () => {
        const s = sel(); if (!s) return;
        const page = W.update(st.page, s.item.id, { radius: Number(el('radius').value) });
        if (!radiusTyping) { change(page); radiusTyping = true; } else { st.page = page; draw(); }
      });
      el('radius').addEventListener('change', () => { radiusTyping = false; });
      el('colsdn').addEventListener('click', () => { const s = sel(); if (s) set({ cols: { [st.bp]: Math.max(1, s.item.cols[st.bp] - 1) } }); });
      el('colsup').addEventListener('click', () => { const s = sel(); if (s) set({ cols: { [st.bp]: Math.min(4, s.item.cols[st.bp] + 1) } }); });
      el('tone').addEventListener('click', (e) => { const b = e.target.closest('button[data-value]'); if (b) set({ tone: b.dataset.value }); });
      B.wireCombo($('.combo', el('bind')), (v) => set({ bind: v, aria: W.BIND[v].label.split(',')[0] }));
      el('refresh').addEventListener('click', (e) => { const b = e.target.closest('button[data-value]'); if (b) set({ refresh: Number(b.dataset.value) }); });
      el('pic').addEventListener('click', () => el('picfile').click());
      el('picfile').addEventListener('change', () => {
        const f = el('picfile').files[0];
        el('picfile').value = '';
        if (!f) return;
        if (!/^image\/(png|jpeg|webp|gif)$/.test(f.type)) { toast('Choose a PNG, JPEG, WebP or GIF picture.', { kind: 'warn' }); return; }
        if (f.size > 4 * 1048576) { toast('That picture is over 4 MB. Choose a smaller one so the page stays quick.', { kind: 'warn' }); return; }
        const r = new FileReader();
        r.onload = () => { set({ src: r.result }); toast(`${f.name} is in the page. It goes into the project as a file.`); };
        r.readAsDataURL(f);
      });
      el('nopic').addEventListener('click', () => set({ src: '' }));

      // ---------- the element menu and its keys
      const menu = el('menu');
      const menuBtn = el('menubtn');
      const openMenu = (on) => { menu.hidden = !on; menuBtn.setAttribute('aria-expanded', String(on)); if (on) { const f = $('input', menu); f.value = ''; f.dispatchEvent(new Event('input')); f.focus(); } };
      menuBtn.addEventListener('click', () => openMenu(menu.hidden));
      document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target) && !menuBtn.contains(e.target)) openMenu(false); });
      B.wireSearch($('.search', menu), ({ q, test }) => {
        const items = $$('[data-act]', el('menuitems'));
        let n = 0;
        for (const b of items) { const on = !q || test(b.textContent); b.hidden = !on; n += on; }
        el('menucount').textContent = `${n} of ${items.length} shown`;
      });
      const act = (what) => {
        const s = sel();
        if (!s) { toast('Select an element first, on the page or in the layers.', { kind: 'info' }); return; }
        const name = W.label(s.item);
        const LOCKS = ['wrap', 'up', 'down', 'pastestyle', 'delete', 'hide', 'before', 'after'];
        if (s.item.locked && LOCKS.includes(what)) { toast(`${name} is locked. Unlock it from its menu first.`, { kind: 'info' }); openMenu(false); return; }
        if (what === 'parent') { if (!s.parent) { toast(`${name} is not inside a section.`, { kind: 'info' }); return; } st.sel = s.parent.id; draw(); toast(`${W.label(s.parent)} selected.`); }
        else if (what === 'settings') { st.tab = 'look'; drawInspector(); $('button[data-value="look"]', el('tab'))?.focus(); }
        else if (what === 'before' || what === 'after') { const type = s.item.type === 'section' && s.parent ? 'text' : s.item.type; const r = W.addNear(st.page, type, s.item.id, what); if (!r.id) return; change(r.page, r.id); toast(`${W.EL[type].label} added ${what} ${name}. Undo takes it out.`); }
        else if (what === 'hide') { const on = !s.item.hidden; change(W.flag(st.page, s.item.id, 'hidden', on)); toast(on ? `${name} is hidden. It stays here, faded, and is left out of the page you make.` : `${name} shows again.`); }
        else if (what === 'lock') { const on = !s.item.locked; change(W.flag(st.page, s.item.id, 'locked', on)); toast(on ? `${name} is locked. It cannot be moved, changed or deleted until you unlock it.` : `${name} is unlocked.`); }
        else if (what === 'component') { saveComponent(s); }
        else if (what === 'edit') {
          st.tab = 'content'; drawInspector();
          const f = $$('.twaf:not([hidden]) input, .twaf:not([hidden]) textarea', panel)[0];
          if (f) { f.focus(); f.select && f.select(); }
        } else if (what === 'duplicate') { const r = W.duplicate(st.page, s.item.id); change(r.page, r.id); toast(`${name} copied below itself.`); }
        else if (what === 'wrap') { const r = W.wrap(st.page, s.item.id); if (!r.id) { toast(s.item.type === 'section' ? 'A section cannot go inside another section.' : 'This is already inside a section.'); return; } change(r.page, r.id); toast(`${name} is now inside a new section.`); }
        else if (what === 'up' || what === 'down') { const r = W.move(st.page, s.item.id, what === 'up' ? -1 : 1); if (r.page === st.page) toast(`${name} is already at the ${what === 'up' ? 'top' : 'bottom'}.`); change(r.page, r.id); }
        else if (what === 'copystyle') { st.style = W.styleOf(s.item); toast(`Style of ${name} copied.`); }
        else if (what === 'pastestyle') { if (!st.style) { toast('Copy a style first: Ctrl+Alt+C on an element.', { kind: 'info' }); return; } change(W.pasteStyle(st.page, s.item.id, st.style)); toast(`Style pasted on ${name}.`); }
        else if (what === 'delete') { const r = W.remove(st.page, s.item.id); change(r.page, r.id); toast(`${name} deleted. Undo brings it back.`); }
        openMenu(false);
      };
      el('menuitems').addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) act(b.dataset.act); });

      // ---------- saved components, kept in this browser
      const COMP_KEY = 'bsg-webapp-components';
      const readComps = () => { try { const a = JSON.parse(localStorage.getItem(COMP_KEY) || '[]'); return Array.isArray(a) ? a.filter((c) => c && typeof c.name === 'string' && W.insertComponent(W.sample(), c, null).id).slice(0, 24) : []; } catch { return []; } };
      let comps = readComps();
      const comBox = el('comps');
      const drawComps = () => {
        if (!comBox) return;
        comBox.innerHTML = comps.map((c, n) => `<span class="twacomp"><button type="button" data-comp="${n}" title="Add it after the selected element">${icon(W.EL[c.item.type].icon, 's')}<span>${esc(c.name)}</span></button><button type="button" class="btn icon text" data-uncomp="${n}" aria-label="Remove the component ${esc(c.name)}">${icon('x', 's')}</button></span>`).join('');
        el('nocomps').hidden = comps.length > 0;
        el('compcount').textContent = `${comps.length} saved`;
      };
      const saveComps = () => { try { localStorage.setItem(COMP_KEY, JSON.stringify(comps)); return true; } catch { toast('This browser would not keep the component. It may be out of room.', { kind: 'warn' }); return false; } };
      function saveComponent(s) {
        const c = W.component(st.page, s.item.id);
        if (!c) return;
        if (comps.length >= 24) { toast('24 components are kept at most. Remove one first.', { kind: 'info' }); return; }
        let name = c.name; let k = 2;
        while (comps.some((x) => x.name === name)) name = `${c.name} (${k++})`;
        comps.push({ name, item: c.item });
        if (!saveComps()) { comps.pop(); return; }
        drawComps();
        comBox?.lastElementChild?.classList.add('fresh');
        toast(`${name} saved under Your components. Add it to any page from there.`);
      }
      comBox?.addEventListener('click', (e) => {
        const del = e.target.closest('[data-uncomp]');
        if (del) { const [c] = comps.splice(Number(del.dataset.uncomp), 1); saveComps(); drawComps(); toast(`${c.name} removed from Your components.`); return; }
        const b = e.target.closest('[data-comp]'); if (!b) return;
        const c = comps[Number(b.dataset.comp)];
        const r = W.insertComponent(st.page, c, st.sel);
        if (!r.id) { toast('This component could not be read back.', { kind: 'warn' }); return; }
        change(r.page, r.id);
        toast(`${c.name} added. Undo takes it out.`);
      });
      drawComps();

      // ---------- the right-click menu: in the builder it leads with the builder's own actions,
      // and every website action waits behind one "More from this site" row.
      const ctl = window.BSG_CONTROLS;
      if (ctl && ctl.builder) ctl.builder({
        name: 'Web app builder',
        icon: 'webapp',
        match(target, path) {
          if (!isOpen() || !target || !panel.contains(target)) return null;
          // The preview sits in its own shadow root, so the element is found on the event's path.
          const inner = path.find((n) => n && n.nodeType === 1 && n.getAttribute && n.getAttribute('data-id') && shadow.contains(n));
          const layer = target.closest('[data-layer]');
          return { id: inner ? inner.getAttribute('data-id') : layer ? layer.dataset.layer || null : undefined };
        },
        title(hit) {
          const s = hit.id === undefined ? sel() : hit.id ? W.find(st.page, hit.id) : null;
          if (!s) return `Page: ${st.page.name}`;
          const words = W.label(s.item).split(', ').slice(1).join(', ');
          return `Element: ${W.EL[s.item.type].label}${words ? `, ${words}` : ''}`;
        },
        items(hit) {
          if (hit.id !== undefined && hit.id !== st.sel) { st.sel = hit.id; draw(); }
          const s = sel();
          const L = [];
          const undoRedo = [
            { ic: 'undo', label: 'Undo', keys: 'Ctrl+Z', off: st.undo.length ? '' : 'Nothing to undo yet.', run: undo },
            { ic: 'redo', label: 'Redo', keys: 'Ctrl+Y', off: st.redo.length ? '' : 'Nothing to redo.', run: redo },
          ];
          if (!s) {
            for (const [type, label] of [['section', 'Add a section'], ['heading', 'Add a heading'], ['text', 'Add text'], ['button', 'Add a button']]) {
              L.push({ ic: W.EL[type].icon, label, run: () => { const r = W.add(st.page, type, null); change(r.page, r.id); toast(`${W.EL[type].label} added at the end. Undo takes it out.`); } });
            }
            if (comps.length) L.push({ ic: 'stack', label: `Add a saved component (${comps.length})`, run: () => { comBox.scrollIntoView({ block: 'nearest', behavior: moving() ? 'smooth' : 'auto' }); comBox.querySelector('[data-comp]')?.focus(); } });
            L.push('-', ...undoRedo);
            return L;
          }
          const it = s.item;
          const locked = it.locked ? `${W.label(it)} is locked. Unlock it first.` : '';
          const kind = W.EL[it.type === 'section' && s.parent ? 'text' : it.type].label.toLowerCase();
          L.push({ ic: 'tune', label: 'Edit its settings', keys: 'F2', run: () => act('edit') });
          if (s.parent) L.push({ ic: 'layers', label: 'Select the parent section', run: () => act('parent') });
          L.push('-');
          L.push({ ic: 'plus', label: `Add a ${kind} before`, off: locked, run: () => act('before') });
          L.push({ ic: 'plus', label: `Add a ${kind} after`, off: locked, run: () => act('after') });
          L.push({ ic: 'copy', label: 'Duplicate', keys: 'Ctrl+D', run: () => act('duplicate') });
          if (it.type !== 'section' && !s.parent) L.push({ ic: 'wrapin', label: 'Group in a section', keys: 'Ctrl+G', off: locked, run: () => act('wrap') });
          L.push({ ic: 'up', label: 'Move up', keys: 'Alt+↑', off: locked, run: () => act('up') });
          L.push({ ic: 'down', label: 'Move down', keys: 'Alt+↓', off: locked, run: () => act('down') });
          L.push('-');
          L.push({ ic: 'paint', label: 'Copy its style', keys: 'Ctrl+Alt+C', run: () => act('copystyle') });
          L.push({ ic: 'paste', label: 'Paste the copied style', keys: 'Ctrl+Alt+V', off: locked || (st.style ? '' : 'Copy a style first, from another element.'), run: () => act('pastestyle') });
          L.push({ ic: it.hidden ? 'eye' : 'off', label: it.hidden ? 'Show it in the page' : 'Hide it from the page', off: locked, run: () => act('hide') });
          L.push({ ic: 'lock', label: it.locked ? 'Unlock it' : 'Lock it', run: () => act('lock') });
          L.push({ ic: 'stack', label: 'Save as a component', run: () => act('component') });
          L.push('-', ...undoRedo, '-');
          L.push({ ic: 'trash', label: 'Delete this element', keys: 'Del', danger: true, off: locked, run: () => act('delete') });
          return L;
        },
      });
      document.addEventListener('keydown', (e) => {
        if (!isOpen()) return;
        const t = e.target;
        if (e.key === 'Escape' && !menu.hidden) { openMenu(false); menuBtn.focus(); return; }
        if (t && t.closest && t.closest('input, textarea, select, [contenteditable], dialog, .combo')) return;
        const k = e.key.toLowerCase();
        const c = e.ctrlKey || e.metaKey;
        const keys = [
          [c && !e.shiftKey && k === 'z', undo], [c && (k === 'y' || (e.shiftKey && k === 'z')), redo],
          [!c && !e.altKey && e.key === 'F2', () => act('edit')], [c && !e.altKey && k === 'd', () => act('duplicate')], [c && !e.altKey && k === 'g', () => act('wrap')],
          [e.altKey && e.key === 'ArrowUp', () => act('up')], [e.altKey && e.key === 'ArrowDown', () => act('down')],
          [c && e.altKey && k === 'c', () => act('copystyle')], [c && e.altKey && k === 'v', () => act('pastestyle')], [!c && !e.altKey && e.key === 'Delete', () => act('delete')],
        ];
        const hit = keys.find(([on]) => on);
        if (hit) { e.preventDefault(); hit[1](); }
      });

      // ---------- sizes
      el('bp').addEventListener('click', (e) => { const b = e.target.closest('button[data-value]'); if (!b) return; st.bp = b.dataset.value; draw(); });

      // ---------- versions and the project
      const CAP = {
        local: 'Makes a ZIP for Docker on this computer: unzip it and run docker compose up.',
        ssh: 'Makes a ZIP with the two commands that build and start it on a Docker host over SSH.',
        appliance: 'The desktop app makes appliance images. The ZIP holds the site and the Docker files it puts inside one.',
        aws: 'Makes a ZIP whose README has the commands to push the image to your registry and start it there.',
        awsimage: 'The desktop app makes appliance images for Amazon Web Services. The ZIP holds the site and its Docker files.',
      };
      const RUN = {
        local: 'Unzip it, run docker compose up -d --build in the folder, then open http://localhost:8080.',
        ssh: 'Unzip it and follow README.md: one command adds the host, one builds and starts it there on port 8080.',
        appliance: 'The desktop app puts this into an appliance image. To try the site now, run docker compose up -d --build in the folder.',
        aws: 'Unzip it and follow README.md to push the image to your registry and start it on Amazon Web Services.',
        awsimage: 'The desktop app turns this into an appliance image for Amazon Web Services. To try the site now, run docker compose up -d --build.',
      };
      B.wireCombo($('.combo', el('target')), (v) => { st.target = v; drawFoot(); });
      // Data folder on the host, with a spot beside it that takes a dropped folder or file.
      // A browser hands over only the name, never where it sits on the disk, so the path is
      // filled in as ./name next to the project, and the note under the field says so.
      const dd = el('datadir');
      let dropped = null;
      const P = window.BSG_PREFS;
      P?.guide(dd, (v) => {
        let p;
        try { p = W.dataPath(v); } catch (err) { return { s: 'bad', t: err.message }; }
        if (dropped && v === dropped.path) return dropped.file ? { s: 'warn', t: `${dropped.name} is a file. Compose mounts a folder here, so check that this is the folder you mean.` } : { s: 'note', t: `Filled from the folder you dropped. A browser does not tell where ${dropped.name} is on the disk, so the path is next to the project; change it if the folder is elsewhere.` };
        return p === W.DATA_DIR ? { s: 'ok', t: 'The data folder that comes in the ZIP, next to the Compose file.' } : { s: 'ok', t: `Compose reads the data from ${p}. The README says to copy the data folder there.` };
      });
      const fill = (name, file) => {
        const clean = String(name || '').replace(/["'`$:\\/\u0000-\u001f]/g, '').trim();
        if (!clean) { toast('That name cannot be used in a path. Type the folder path instead.', { kind: 'warn' }); return; }
        dropped = { name: clean, file, path: `./${clean}` };
        dd.value = dropped.path;
        dd.dispatchEvent(new Event('input'));
        const z = el('pathdrop');
        z.classList.remove('got'); void z.offsetWidth; z.classList.add('got');
        toast(`Data folder set to ./${clean}`);
      };
      const zone = el('pathdrop');
      zone.addEventListener('click', () => el('pathpick').click());
      el('pathpick').addEventListener('change', () => {
        const f = el('pathpick').files?.[0];
        if (f) fill((f.webkitRelativePath || f.name).split('/')[0], !f.webkitRelativePath);
        el('pathpick').value = '';
      });
      zone.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); zone.classList.add('over'); } });
      zone.addEventListener('dragleave', () => zone.classList.remove('over'));
      zone.addEventListener('drop', (e) => {
        e.preventDefault();
        zone.classList.remove('over');
        const item = e.dataTransfer.items?.[0];
        const entry = item?.webkitGetAsEntry?.();
        if (entry) { fill(entry.name, !entry.isDirectory); return; }
        const f = e.dataTransfer.files?.[0];
        if (f) fill(f.name, true);
      });
      let lastZip = null;
      const save = (out) => { lastZip = out; saveBlob(new Blob([X.zip(out.files)], { type: 'application/zip' }), out.name); };
      const drawFoot = () => {
        const next = st.versions.length + 1;
        $('span', el('make')).textContent = `Make version ${next}`;
        el('targetcap').textContent = CAP[st.target];
        const live = st.versions[st.live - 1];
        el('live').className = `chip ${live ? 'ok' : 'mute'}`;
        el('live').innerHTML = `${icon('history', 's')}<span>${live ? `v${live.v} made${live.page === st.page ? '' : ', changed since'}` : 'No version yet'}</span>`;
        el('rollback').disabled = st.live < 2;
        el('sub').textContent = `${st.page.name}, a site that runs in Docker. ${live ? `Version ${live.v}, made at ${time(live.at)}.` : 'No version made yet.'}`;
      };
      el('make').addEventListener('click', () => {
        const v = st.versions.length + 1;
        let out;
        try { out = W.project(st.page, st.target, v, null, appJs, { dataDir: el('datadir').value }); X.zip(out.files); } catch (err) { toast(`The project could not be made: ${err.message}`, { kind: 'problem' }); return; }
        st.versions.push({ v, page: st.page, at: new Date(), target: st.target });
        st.live = v;
        save(out);
        drawFoot();
        el('doneh').textContent = `Version ${v} is ready`;
        el('donetext').textContent = `${out.name} has ${out.files.length} files for ${T[st.target].label}. ${RUN[st.target]}`;
        const main = ['index.html', 'Dockerfile', 'compose.yaml', 'nginx.conf', 'README.md', 'project.json'];
        el('donelist').innerHTML = out.files.filter((f) => main.includes(f.name) || f.name.startsWith('data/') || f.name.startsWith('images/')).map((f) => `<li>${icon(f.name.startsWith('data/') ? 'database' : f.name.startsWith('images/') ? 'image' : f.name === 'Dockerfile' || f.name === 'compose.yaml' ? 'docker' : 'file', 's')}<code>${esc(f.name)}</code></li>`).join('');
        const d = el('done');
        if (d.showModal) d.showModal(); else d.setAttribute('open', '');
        window.BSG_SOUND?.('celebrate');
        el('back').focus();
      });
      el('back').addEventListener('click', () => el('done').close());
      el('again').addEventListener('click', () => { if (lastZip) save(lastZip); });
      el('rollback').addEventListener('click', () => {
        if (st.live < 2) return;
        const from = st.live;
        st.live -= 1;
        change(st.versions[st.live - 1].page, null);
        drawFoot();
        toast(`Back to version ${st.live}. Version ${from} is kept: Undo brings its page back.`);
      });

      // ---------- open a project back, or start again
      const openProject = async (file) => {
        if (!file) return;
        try {
          let text;
          if (/\.zip$/i.test(file.name)) {
            const files = X.unzip(new Uint8Array(await file.arrayBuffer()));
            const p = files.find((f) => f.name === 'project.json' || f.name.endsWith('/project.json'));
            if (!p) throw new Error('That ZIP has no project.json from this builder.');
            text = new TextDecoder().decode(p.data);
          } else {
            if (file.size > 12 * 1048576) throw new Error('That file is over 12 MB.');
            text = await file.text();
          }
          let doc;
          try { doc = JSON.parse(text); } catch { throw new Error('That file is not JSON.'); }
          const page = W.check(doc);
          change(page, page.items[0] ? page.items[0].id : null);
          toast(`Opened ${page.name}. Undo goes back to the page before.`);
        } catch (err) { toast(err.message, { kind: 'problem' }); }
      };
      el('open').addEventListener('click', () => el('file').click());
      el('file').addEventListener('change', () => { const f = el('file').files[0]; el('file').value = ''; openProject(f); });
      el('reset').addEventListener('click', () => { change(W.sample(), 'e3'); toast('Back to the sample page. Undo brings yours back.'); });

      function draw() {
        if (st.sel && !W.find(st.page, st.sel)) st.sel = null;
        segPick(el('bp'), st.bp);
        const b = BP[st.bp];
        el('bpchip').innerHTML = `${icon(b.icon, 's')}<span>${esc(b.label)}, ${b.width} px</span>`;
        el('undo').disabled = !st.undo.length;
        el('redo').disabled = !st.redo.length;
        el('histcap').textContent = st.undo.length || st.redo.length ? `${st.undo.length} step${st.undo.length === 1 ? '' : 's'} back${st.redo.length ? `, ${st.redo.length} to redo` : ''}` : 'No changes yet';
        drawPreview();
        drawLayers();
        drawInspector();
        drawFoot();
      }
      draw();
    }

    function wireTypes(panel) {
      const T = window.BSG_TYPES;
      if (!panel || !T) return;
      const el = (k) => $(`[data-ty="${k}"]`, panel);
      const SAMPLE = {
        json: '{\n  "project": "Hinge bracket set.3mf",\n  "printer": "X1 Carbon, workshop",\n  "layerHeight": 0.16,\n  "supports": false,\n  "plates": [\n    { "index": 1, "ink": "PLA Basic", "minutes": 134, "grams": 38.6 },\n    { "index": 2, "ink": "PETG HF", "minutes": 52, "grams": 14.2 }\n  ]\n}\n',
        schema: '{\n  "$schema": "https://json-schema.org/draft/2020-12/schema",\n  "title": "PrintJob",\n  "type": "object",\n  "required": ["project", "printer", "layerHeight", "supports", "plates"],\n  "properties": {\n    "project": { "type": "string" },\n    "printer": { "type": "string" },\n    "layerHeight": { "type": "number" },\n    "supports": { "type": "boolean" },\n    "plates": { "type": "array", "items": { "$ref": "#/$defs/Plate" } }\n  },\n  "$defs": {\n    "Plate": {\n      "type": "object",\n      "required": ["index", "ink", "minutes", "grams"],\n      "properties": {\n        "index": { "type": "integer" },\n        "ink": { "type": "string" },\n        "minutes": { "type": "integer" },\n        "grams": { "type": "number" },\n        "note": { "type": ["string", "null"] }\n      }\n    }\n  }\n}\n',
        typescript: 'export interface PrintJob {\n  project: string;\n  printer: string;\n  layerHeight: number;\n  supports: boolean;\n  plates: Plate[];\n}\n\nexport interface Plate {\n  index: number;\n  ink: string;\n  minutes: number;\n  grams: number;\n  note?: string | null;\n}\n',
        graphql: '"""One print job and its plates."""\ntype PrintJob {\n  project: String!\n  printer: String!\n  layerHeight: Float!\n  supports: Boolean!\n  plates: [Plate!]!\n}\n\ntype Plate {\n  index: Int!\n  ink: String!\n  minutes: Int!\n  grams: Float!\n  note: String\n}\n',
      };
      const FILE = { json: 'print-job.json', schema: 'print-job.schema.json', typescript: 'print-job.ts', graphql: 'print-job.graphql' };
      const KIND_LABEL = { json: 'JSON', schema: 'JSON Schema', typescript: 'TypeScript', graphql: 'GraphQL' };
      const KIND_ICON = { object: 'json', array: 'array', string: 'text', number: 'decimal', integer: 'integer', boolean: 'check', null: 'off' };
      const LANG = Object.fromEntries(T.LANGS.map((l) => [l.id, l]));
      const st = {
        kind: 'json', texts: Object.assign({}, SAMPLE), files: Object.assign({}, FILE), doc: null, view: 'tree', sel: '$.layerHeight',
        closed: new Set(), test: null, lock: false, kept: null, lockDoc: null, hist: [], lang: 'typescript', just: false, node: false,
        name: 'PrintJob', err: null, out: null, timer: 0, editTimer: 0, editStart: null,
      };
      const text = el('text'), gutter = el('gutter'), tree = el('tree'), table = el('table'), codeBox = el('code');
      const bytes = (s) => new TextEncoder().encode(s).length;
      const sizeText = (n) => (n < 1024 ? `${n} bytes` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
      const kindOf = (v) => (v === null ? 'null' : v instanceof T.Float ? 'number' : Array.isArray(v) ? 'array' : typeof v === 'number' ? (Number.isInteger(v) ? 'integer' : 'number') : typeof v === 'object' ? 'object' : typeof v);
      const show = (v) => {
        const k = kindOf(v);
        if (k === 'object') return `{${Object.keys(v).length} keys}`;
        if (k === 'array') return `[${v.length} item${v.length === 1 ? '' : 's'}]`;
        return T.writeJson(v, 0);
      };
      const cellText = (v) => (v === undefined ? '' : typeof v === 'string' ? v : T.writeJson(v, 0));
      const short = (s) => (s.length > 28 ? s.slice(0, 27) + '…' : s);

      // ---------- the house combo, set from code
      const setCombo = (box, value, label, lead) => {
        const combo = $('.combo', box);
        const btn = $('.combo-btn', combo);
        let pick = null;
        for (const o of $$('.opts button', combo)) { const on = o.dataset.value === value; o.setAttribute('aria-selected', String(on)); if (on) pick = o; }
        $('span', btn).textContent = label || (pick ? pick.dataset.label : value);
        const svg = $('svg', btn);
        const name = pick ? pick.dataset.icon : lead;
        if (svg && name) svg.outerHTML = icon(name, 's');
      };
      const disableCombo = (box, off) => { const b = $('.combo-btn', box); b.disabled = off; b.setAttribute('aria-disabled', String(off)); };

      // ---------- history
      const drawHist = () => {
        const list = el('hist');
        list.innerHTML = st.hist.slice().reverse().slice(0, 30).map((h, n) => `<li class="${n === 0 ? 'now' : ''}">${icon(n === 0 ? 'history' : 'undo', 's')}<span>${esc(h.label)}</span><span class="cap">${esc(KIND_LABEL[h.kind])}</span></li>`).join('');
        el('histcount').textContent = st.hist.length > 1 ? `${st.hist.length - 1} edit${st.hist.length === 2 ? '' : 's'}` : 'Nothing yet';
        el('undo').disabled = st.hist.length < 2;
      };
      const remember = (label) => {
        const last = st.hist[st.hist.length - 1];
        if (last && last.kind === st.kind && last.text === st.texts[st.kind]) return;
        st.hist.push({ label, kind: st.kind, text: st.texts[st.kind] });
        if (st.hist.length > 60) st.hist.splice(1, 1);
        drawHist();
      };

      // ---------- the code editor
      const drawGutter = () => {
        const count = Math.min(text.value.split('\n').length, 20000);
        const bad = st.err && st.err.line;
        let html = '';
        for (let n = 1; n <= count; n++) html += n === bad ? `<b>${n}</b>\n` : n + '\n';
        gutter.innerHTML = html;
        gutter.scrollTop = text.scrollTop;
      };
      text.addEventListener('scroll', () => { gutter.scrollTop = text.scrollTop; });

      // ---------- read the source
      const parse = () => {
        st.err = null;
        if (st.kind !== 'json') return;
        try { st.doc = T.readJson(st.texts.json); }
        catch (e) { st.err = e; }
      };
      const changes = () => (st.lock && st.kept && st.doc ? T.shapeChanges(st.kept, st.doc) : []);

      // ---------- the tree
      const drawTree = () => {
        if (!st.doc) { tree.innerHTML = ''; return; }
        const all = T.nodes(st.doc);
        const bad = new Set(changes().map((c) => c.path));
        const filtering = Boolean(st.test);
        const rows = [];
        for (const n of all) {
          if (filtering) {
            if (n.path === '$') continue;
            if (!(st.test(n.path) || st.test(T.pattern(n.path)) || st.test(n.key) || (!n.kids && st.test(show(n.value))))) continue;
          } else {
            let p = n.parent, hidden = false;
            while (p) { if (st.closed.has(p)) { hidden = true; break; } p = all.find((x) => x.path === p).parent; }
            if (hidden) continue;
          }
          rows.push(n);
          if (rows.length >= 600) break;
        }
        el('none').hidden = rows.length > 0;
        tree.innerHTML = rows.map((n) => {
          const box = n.kind === 'object' || n.kind === 'array';
          const open = box && !st.closed.has(n.path);
          return `<div class="tyrow${n.path === st.sel ? ' on' : ''}${bad.has(n.path) ? ' warn' : ''}${box ? ' box' : ''}" role="treeitem" tabindex="${n.path === st.sel ? 0 : -1}" aria-level="${n.depth + 1}" aria-selected="${n.path === st.sel}"${box ? ` aria-expanded="${open}"` : ''} data-path="${esc(n.path)}" style="--ind:${filtering ? 0 : n.depth}">` +
            `<span class="tw" aria-hidden="true">${box ? icon('chev', 's') : ''}</span>${icon(KIND_ICON[n.kind] || 'text', 's')}<span class="k">${esc(filtering ? n.path : n.key)}</span>` +
            `<span class="v">${esc(short(show(n.value)))}</span><span class="t">${n.kind}</span></div>`;
        }).join('') + (rows.length >= 600 ? '<p class="cap">The first 600 rows are shown. Filter by JSONPath to find the rest.</p>' : '');
      };
      const select = (path, focus) => {
        st.sel = path;
        drawTree();
        drawSel();
        if (st.node) generate();
        if (focus) { const r = $(`.tyrow[data-path="${CSS.escape(path)}"]`, tree); if (r) r.focus(); }
      };
      tree.addEventListener('click', (e) => {
        const row = e.target.closest('.tyrow');
        if (!row) return;
        const path = row.dataset.path;
        if (row.classList.contains('box') && (e.target.closest('.tw') || path === st.sel)) {
          if (st.closed.has(path)) st.closed.delete(path); else st.closed.add(path);
        }
        select(path, true);
      });
      tree.addEventListener('keydown', (e) => {
        const row = e.target.closest('.tyrow');
        if (!row) return;
        const rows = $$('.tyrow', tree);
        const at = rows.indexOf(row);
        const path = row.dataset.path;
        const go = (r) => { if (r) { e.preventDefault(); select(r.dataset.path, true); } };
        if (e.key === 'ArrowDown') go(rows[at + 1]);
        else if (e.key === 'ArrowUp') go(rows[at - 1]);
        else if (e.key === 'Home') go(rows[0]);
        else if (e.key === 'End') go(rows[rows.length - 1]);
        else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && row.classList.contains('box')) {
          e.preventDefault();
          if (e.key === 'ArrowRight') st.closed.delete(path); else st.closed.add(path);
          select(path, true);
        } else if (e.key === 'Enter') { e.preventDefault(); el('value').focus(); }
      });

      // ---------- the selected node
      const drawSel = () => {
        if (!st.doc) return;
        let v = T.getAt(st.doc, st.sel);
        if (v === undefined) { st.sel = '$'; v = st.doc; }
        const k = kindOf(v);
        const box = k === 'object' || k === 'array';
        el('path').textContent = st.sel;
        setCombo(el('kindbox'), box ? '' : k, box ? k : '', KIND_ICON[k]);
        disableCombo(el('kindbox'), box);
        const input = el('value');
        input.disabled = box;
        input.value = box ? show(v) : cellText(v);
      };
      const commit = (label) => {
        st.texts.json = T.writeJson(st.doc) + '\n';
        text.value = st.texts.json;
        remember(label);
        refresh();
      };
      const nameOf = (path) => { const parts = T.parsePath(path); const last = parts[parts.length - 1]; return last === undefined ? '$' : String(last); };
      B.wireCombo($('.combo', el('kindbox')), (kind) => {
        const v = T.getAt(st.doc, st.sel);
        if (v === undefined || kindOf(v) === kind) return;
        st.doc = T.setAt(st.doc, st.sel, T.convert(v, kind));
        commit(`${nameOf(st.sel)} made ${kind}`);
      });
      el('value').addEventListener('change', () => {
        const v = T.getAt(st.doc, st.sel);
        if (v === undefined || typeof v === 'object' && v !== null && !(v instanceof T.Float)) return;
        const typed = el('value').value;
        const next = kindOf(v) === 'string' ? typed : T.typedValue(typed, 'json');
        st.doc = T.setAt(st.doc, st.sel, next);
        commit(`${nameOf(st.sel)} ${short(typed)}`);
      });
      el('value').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); el('value').dispatchEvent(new Event('change')); } });

      // ---------- the table
      const firstList = () => T.nodes(st.doc).find((n) => n.kind === 'array' && n.value.length && n.value.every((x) => x && typeof x === 'object' && !Array.isArray(x) && !(x instanceof T.Float)));
      const drawTable = () => {
        const list = st.doc && firstList();
        if (!list) { table.innerHTML = `<p class="empty">${icon('table', 'l')}<span>There is no list of objects here to show as a table.</span></p>`; return; }
        const cols = [];
        for (const row of list.value) for (const k of Object.keys(row)) if (!cols.includes(k) && cols.length < 8) cols.push(k);
        const bad = new Set(changes().map((c) => c.path));
        const rows = list.value.slice(0, 200);
        table.innerHTML = `<div class="tyscroll"><table><thead><tr><th scope="col">#</th>${cols.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead><tbody>` +
          rows.map((row, i) => `<tr><th scope="row">${i + 1}</th>${cols.map((c) => {
            const p = `${list.path}[${i}]${/^[A-Za-z_$][\w$]*$/.test(c) ? '.' + c : `[${JSON.stringify(c)}]`}`;
            const v = row[c];
            return `<td${bad.has(p) ? ' class="warn"' : ''}><input class="mono" type="text" value="${esc(cellText(v))}" data-cell="${esc(p)}" aria-label="${esc(c)}, row ${i + 1}" spellcheck="false"${v !== null && typeof v === 'object' && !(v instanceof T.Float) ? ' readonly' : ''}></td>`;
          }).join('')}</tr>`).join('') + '</tbody></table></div>' +
          `<p class="cap">Table view lists the ${esc(nameOf(list.path) === '$' ? 'top' : nameOf(list.path))} array${list.value.length > 200 ? ', first 200 rows' : ''}. Click a cell to edit in place.</p>`;
      };
      table.addEventListener('change', (e) => {
        const cell = e.target.closest('[data-cell]');
        if (!cell || cell.readOnly) return;
        const v = T.getAt(st.doc, cell.dataset.cell);
        const next = typeof v === 'string' ? cell.value : T.typedValue(cell.value, 'json');
        st.doc = T.setAt(st.doc, cell.dataset.cell, next);
        st.sel = cell.dataset.cell;
        commit(`${nameOf(cell.dataset.cell)} ${short(cell.value)}`);
      });

      // ---------- shape lock
      const drawLock = () => {
        const list = changes();
        el('bad').hidden = list.length === 0;
        if (list.length) el('badtext').textContent = `Shape lock: ${list[0].path} must stay ${list[0].was}, it is now ${list[0].now}.${list.length > 1 ? ` ${list.length - 1} more change${list.length === 2 ? 's' : ''} the shape too.` : ''}`;
      };
      wireSwitch(el('lock'), (on) => {
        st.lock = on;
        st.kept = on && st.doc ? T.shapeMap(st.doc) : null;
        st.lockDoc = on ? st.doc : null;
        toast(on ? 'The shape is locked. Edits that change a type are flagged.' : 'The shape lock is off');
        refresh();
      });
      el('fix').addEventListener('click', () => {
        for (const c of changes()) {
          const was = st.lockDoc ? T.getAt(st.lockDoc, c.path) : undefined;
          const value = T.getAt(st.doc, c.path);
          const back = was !== undefined && (kindOf(was) === c.was || (c.was === 'number' && kindOf(was) === 'integer')) ? was : T.convert(value, c.was);
          st.doc = T.setAt(st.doc, c.path, back);
        }
        commit('Changed the shape back');
      });

      // ---------- generating
      const HL = new Set(('export interface type class struct enum pub fn impl use import from package func return const let var val data public private protected static final record def if else for in while true false null None nil self this new async using namespace partial get set where match as is extends implements throws throw try catch typealias init override open object fun Codable mod crate dyn readonly unknown any number string boolean long double int bool float str List Optional Vec Option String Box Any Long Double Boolean Int Float Map Dict func map interface').split(' '));
      const hl = (line) => esc(line).replace(/(&quot;(?:[^&]|&(?!quot;))*?&quot;|'[^']*')|(\/\/.*$|#(?!\[).*$)|(@[A-Za-z]+|#\[[^\]]*\])|\b([A-Za-z_][A-Za-z0-9_]*)\b/g, (m, str, com, ann, word) => {
        if (str) return `<span class="s">${str}</span>`;
        if (com) return `<span class="c">${com}</span>`;
        if (ann) return `<span class="a">${ann}</span>`;
        if (word && HL.has(word)) return `<span class="k">${word}</span>`;
        if (word && /^[A-Z]/.test(word)) return `<span class="ty">${word}</span>`;
        return m;
      });
      const generate = () => {
        const status = el('status');
        try {
          let model;
          const top = el('name').value.trim() || 'Root';
          if (st.kind === 'json') {
            if (st.err || !st.doc) throw st.err || new Error('Nothing to read yet.');
            const fromNode = st.node && st.sel !== '$';
            const value = fromNode ? T.getAt(st.doc, st.sel) : st.doc;
            let nm = top;
            if (fromNode) { const parts = T.parsePath(st.sel); const keys = parts.filter((p) => typeof p === 'string'); const last = parts[parts.length - 1]; nm = T.pascal(typeof last === 'number' ? T.singular(keys[keys.length - 1] || 'item') : last); }
            model = T.fromJson(value, nm);
            el('gencap').textContent = fromNode ? `From ${st.sel}, read as ${nm}.` : 'From the whole document.';
          } else {
            model = T.read(st.texts[st.kind], st.kind, top);
            el('gencap').textContent = `From the ${KIND_LABEL[st.kind]} source.`;
          }
          const out = T.generate(model, { lang: st.lang, just: st.just });
          st.out = out;
          const lines = out.code.replace(/\n$/, '').split('\n');
          codeBox.innerHTML = `<ol>${lines.map((l, n) => `<li style="--d:${Math.min(n, 40) * 0.018}s"><code>${hl(l) || ' '}</code></li>`).join('')}</ol>`;
          codeBox.classList.remove('stale');
          el('lines').textContent = `${lines.length} line${lines.length === 1 ? '' : 's'} of ${LANG[st.lang].label}${st.just ? ', types only' : ', with code to read and write JSON'}.`;
          el('classes').innerHTML = out.classes.length
            ? out.classes.map((c) => `<li>${icon('types', 's')}<strong>${esc(c.name)}</strong><span>${esc(c.fields.join(', ') || 'no fields')}</span></li>`).join('')
            : `<li>${icon('info', 's')}<span>No classes. The top type is a plain value.</span></li>`;
          setChip(status, 'ok', icon('check', 's'), `${out.classes.length} type${out.classes.length === 1 ? '' : 's'}`);
          el('copy').disabled = el('save').disabled = false;
        } catch (e) {
          st.out = null;
          codeBox.classList.add('stale');
          setChip(status, 'bad', icon('error', 's'), 'Needs a fix');
          el('lines').textContent = 'The code above is from the last source that could be read.';
          el('copy').disabled = el('save').disabled = !codeBox.textContent;
        }
      };

      // ---------- one pass over everything
      const drawError = () => {
        const box = el('error');
        const e = st.err;
        box.hidden = !e;
        if (e) el('errtext').textContent = e.line ? `Line ${e.line}, character ${e.column}: ${e.message}` : e.message;
        el('showerr').hidden = !(e && e.offset >= 0);
      };
      const refresh = () => {
        const json = st.kind === 'json';
        const view = json ? st.view : 'code';
        el('jsonbar').hidden = el('lockrow').hidden = el('selrow').hidden = !json;
        el('views').dataset.view = view;
        tree.hidden = !(view === 'tree' || view === 'split');
        el('editor').hidden = !(view === 'code' || view === 'split');
        table.hidden = view !== 'table';
        el('none').hidden = true;
        const t = st.texts[st.kind];
        el('size').textContent = sizeText(bytes(t));
        el('cap').textContent = `${st.files[st.kind]}, ${sizeText(bytes(t))}. Generates on this computer as you type, no network.`;
        const nodeSw = $('[data-opt=tynode]', panel);
        nodeSw.setAttribute('aria-disabled', String(!json));
        if (json) {
          if (!tree.hidden) drawTree();
          if (!table.hidden) drawTable();
          drawSel();
          drawLock();
        } else el('bad').hidden = true;
        drawError();
        drawGutter();
        generate();
      };
      const fromText = () => {
        st.texts[st.kind] = text.value;
        parse();
        refresh();
        if (!st.editStart) st.editStart = st.texts[st.kind];
        clearTimeout(st.editTimer);
        st.editTimer = setTimeout(() => { st.editStart = null; if (!st.err) remember(`Edited the ${KIND_LABEL[st.kind]} text`); }, 900);
      };
      text.addEventListener('input', () => { clearTimeout(st.timer); st.timer = setTimeout(fromText, 120); drawGutter(); });
      text.addEventListener('keydown', (e) => {
        if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
        e.preventDefault();
        const a = text.selectionStart;
        text.setRangeText('  ', a, text.selectionEnd, 'end');
        text.dispatchEvent(new Event('input'));
      });
      el('showerr').addEventListener('click', () => {
        if (!st.err || st.err.offset < 0) return;
        if (st.kind === 'json' && st.view !== 'code' && st.view !== 'split') setView('code');
        text.focus();
        text.setSelectionRange(st.err.offset, Math.min(st.err.offset + 1, text.value.length));
      });

      // ---------- switches, kind and view
      const segPick = (box, value) => { for (const b of $$('button', box)) b.setAttribute('aria-pressed', String(b.dataset.value === value)); };
      const setView = (v) => { st.view = v; segPick(el('view'), v); refresh(); };
      el('view').addEventListener('click', (e) => { const b = e.target.closest('button[data-value]'); if (b) setView(b.dataset.value); });
      const setKind = (k) => {
        st.kind = k;
        segPick(el('kind'), k);
        text.value = st.texts[k];
        parse();
        refresh();
        remember(`Opened the ${KIND_LABEL[k]} source`);
      };
      el('kind').addEventListener('click', (e) => { const b = e.target.closest('button[data-value]'); if (b && b.dataset.value !== st.kind) setKind(b.dataset.value); });
      B.wireSearch($('.search', el('find')), ({ q, test }) => { st.test = q ? test : null; if (!tree.hidden) drawTree(); });
      B.wireCombo($('.combo', el('lang')), (v) => { st.lang = v; generate(); });
      wireSwitch($('[data-opt=tyjust]', panel), (on) => { st.just = on; generate(); });
      wireSwitch($('[data-opt=tynode]', panel), (on) => { st.node = on; generate(); });
      el('name').addEventListener('input', () => { clearTimeout(st.timer); st.timer = setTimeout(generate, 150); });
      el('undo').addEventListener('click', () => {
        if (st.hist.length < 2) return;
        const gone = st.hist.pop();
        const back = st.hist[st.hist.length - 1];
        st.kind = back.kind;
        st.texts[back.kind] = back.text;
        segPick(el('kind'), back.kind);
        text.value = back.text;
        parse();
        drawHist();
        refresh();
        toast(`Undid: ${gone.label}`);
      });
      el('copy').addEventListener('click', () => { if (st.out) copyText(st.out.code, 'Copied to the clipboard.'); });
      el('save').addEventListener('click', () => {
        if (!st.out) return;
        const top = el('name').value.trim() || 'Root';
        const l = LANG[st.lang];
        const base = ['python', 'rust', 'go'].includes(st.lang) ? T.snake(top) : ['typescript', 'schema'].includes(st.lang) ? T.snake(top).replace(/_/g, '-') : T.pascal(top);
        saveBlob(new Blob([st.out.code], { type: st.lang === 'schema' ? 'application/schema+json' : 'text/plain' }), `${base}.${l.ext}`);
        toast(`Saved ${base}.${l.ext}`);
      });

      // ---------- opening a file
      const openFile = async (file) => {
        if (!file) return;
        if (file.size > 5 * 1048576) { toast('That file is over 5 MB. Open a smaller one.'); return; }
        const body = await file.text();
        const name = file.name || 'source';
        let kind = /\.(graphql|gql)$/i.test(name) ? 'graphql' : /\.tsx?$/i.test(name) ? 'typescript' : 'json';
        if (kind === 'json') { try { const v = JSON.parse(body); if (v && typeof v === 'object' && ('$schema' in v || ('properties' in v && 'type' in v))) kind = 'schema'; } catch { /* shown as an error */ } }
        st.texts[kind] = body;
        st.files[kind] = name;
        st.closed.clear();
        st.sel = '$';
        const base = name.replace(/\.(schema\.json|d\.ts|json|tsx?|graphql|gql)$/i, '');
        el('name').value = T.pascal(base) || 'Root';
        setKind(kind);
        toast(`Opened ${name}`);
      };
      el('pick').addEventListener('click', () => el('file').click());
      el('file').addEventListener('change', () => { openFile(el('file').files[0]); el('file').value = ''; });
      const card = $('[data-ty-drop]', panel);
      card.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); card.classList.add('over'); } });
      card.addEventListener('dragleave', (e) => { if (!card.contains(e.relatedTarget)) card.classList.remove('over'); });
      card.addEventListener('drop', (e) => { e.preventDefault(); card.classList.remove('over'); openFile(e.dataTransfer.files[0]); });

      text.value = st.texts.json;
      parse();
      st.hist.push({ label: 'Opened the sample print job', kind: 'json', text: st.texts.json });
      drawHist();
      refresh();
    }
  }

  return {
    ToolError, makeEncoder, makeDecoder, encode, decode, textToBytes, bytesToText, looksLikeText, buildDataUrl, parseDataUrl, percentDecode,
    makeSha256, sha256, sniff, base32Decode, hotp, totp, parseOtpAuth, groupCode, kindLine, selfCheck, ascii, concat, hex, TEST_SECRET, start,
    base32Encode, newSecret, otpAuthUrl, checkCode, sealVault, openVault, passProblem,
  };
});
