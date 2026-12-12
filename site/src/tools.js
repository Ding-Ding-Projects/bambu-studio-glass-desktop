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

    const saveBlob = (blob, name) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    };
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

    wireBase64($('[data-tool=base64]', page));
    wireCodes($('[data-tool=authenticator]', page));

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
      el('clear').addEventListener('click', () => { input.value = ''; setFile(null); input.focus(); });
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
        st.dir = r.kind === 'base64' ? 'decode' : 'encode';
        wording();
        if (r.text !== null && r.text !== undefined && r.text.length <= SHOW) { input.value = r.text; setFile(null); }
        else setFile(new File([r.blob], r.name));
        toast(st.dir === 'decode' ? 'The Base64 is now the source' : 'The decoded result is now the source');
      });

      wording();
      run();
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

      const say = (err) => {
        el('errtext').textContent = (err instanceof ToolError && err.offset >= 0 ? `Character ${num(err.offset + 1)}: ` : '') + err.message;
        errBox.hidden = false;
      };
      const draw = () => {
        list.innerHTML = accounts.map((a) => `<li class="otp" data-id="${a.id}" data-text="${esc(a.name + ' ' + kindLine(a))}">
  <span class="oico" aria-hidden="true">${icon('key')}</span>
  <div class="oname"><strong>${esc(a.name)}</strong><span class="cap">${esc(kindLine(a))}</span></div>
  <div class="ocode"><span class="codebig" data-f="code">······</span><span class="cap" data-f="next" hidden></span></div>
  <span class="oleft" data-f="left" role="timer" aria-live="off"><span data-f="secs"></span></span>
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
        el('empty').hidden = accounts.length > 0;
        el('count').textContent = accounts.length ? `${accounts.length} account${accounts.length === 1 ? '' : 's'}` : 'No accounts';
        el('export').disabled = !accounts.length;
        el('filterbox').hidden = accounts.length < 2;
        for (const a of accounts) a.counter = -1;
        applyFilter();
        tick();
      };
      const applyFilter = () => {
        let shown = 0;
        for (const li of $$('.otp', list)) { li.hidden = !filter(li.dataset.text); if (!li.hidden) shown++; }
        el('nomatch').hidden = !accounts.length || shown > 0;
      };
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

      const addAccount = (a) => {
        if (accounts.some((x) => x.name === a.name && hex(x.secret) === hex(a.secret) && x.algorithm === a.algorithm && x.digits === a.digits && x.period === a.period)) {
          toast(`${a.name} is already in the list`);
          return false;
        }
        accounts.push(Object.assign({ id: nextId++, peek: false, counter: -1, code: '', nextCode: '' }, a));
        draw();
        toast(`${a.name} is added`);
        return true;
      };
      const addTest = () => addAccount({ name: 'Test account (RFC 6238)', issuer: 'RFC 6238', secret: base32Decode(TEST_SECRET), algorithm: 'SHA1', digits: 6, period: 30 });
      el('test').addEventListener('click', addTest);
      el('test2').addEventListener('click', addTest);

      const secretIn = el('secret'), nameIn = el('name'), periodIn = el('period');
      const read = () => {
        const raw = secretIn.value.trim();
        if (!raw) throw new ToolError('Type a setup address or a base32 secret first.');
        if (/^otpauth:/i.test(raw)) {
          const p = parseOtpAuth(raw);
          const name = nameIn.value.trim() || [p.issuer, p.account].filter(Boolean).join(': ') || 'Account';
          return { name, issuer: p.issuer, secret: base32Decode(p.secret), algorithm: p.algorithm, digits: p.digits, period: p.period, fromAddress: true };
        }
        const period = Number(periodIn.value);
        if (!Number.isInteger(period) || period < 1 || period > 3600) throw new ToolError('Seconds per code has to be a whole number from 1 to 3600.');
        return { name: nameIn.value.trim() || 'Account', issuer: '', secret: base32Decode(raw), algorithm: add.algorithm, digits: add.digits, period };
      };
      secretIn.addEventListener('input', () => {
        errBox.hidden = true;
        const note = el('fromaddr');
        note.hidden = true;
        if (!/^\s*otpauth:/i.test(secretIn.value)) return;
        try {
          const a = read();
          note.textContent = `Read from the address: ${a.name}, ${kindLine(a)}. The three fields below are not used for it.`;
          note.hidden = false;
        } catch { /* said when Add is pressed */ }
      });
      el('add').addEventListener('click', () => {
        errBox.hidden = true;
        try {
          const a = read();
          delete a.fromAddress;
          if (addAccount(a)) { secretIn.value = ''; nameIn.value = ''; el('fromaddr').hidden = true; }
        } catch (err) { say(err); secretIn.focus(); if (err.offset >= 0 && !/^\s*otpauth:/i.test(secretIn.value)) secretIn.setSelectionRange(err.offset, err.offset + 1); }
      });
      B.wireCombo($('.combo', el('algorithm')), (v) => { add.algorithm = v; });
      B.wireCombo($('.combo', el('digits')), (v) => { add.digits = Number(v); });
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
        else if (b.dataset.act === 'yes') { accounts.splice(accounts.indexOf(a), 1); draw(); toast(`${a.name} is removed`); }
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
  }

  return {
    ToolError, makeEncoder, makeDecoder, encode, decode, textToBytes, bytesToText, looksLikeText, buildDataUrl, parseDataUrl, percentDecode,
    makeSha256, sha256, sniff, base32Decode, hotp, totp, parseOtpAuth, groupCode, kindLine, selfCheck, ascii, concat, hex, TEST_SECRET, start,
  };
});
