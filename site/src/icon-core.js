/* App icon packer: the same sizes, fit and ICO layout as scripts/package-icons.ps1, done in a browser.
   SPDX-License-Identifier: AGPL-3.0-only */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BSG_ICON = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // Every size the packaging script draws, which of them it keeps as PNG files, and which go into glass.ico.
  const SIZES = Object.freeze([16, 20, 24, 32, 40, 48, 64, 96, 128, 180, 192, 256, 512]);
  const PNG_SIZES = Object.freeze([32, 64, 180, 192, 256, 512]);
  const ICO_SIZES = Object.freeze(SIZES.filter((s) => ![180, 192, 512].includes(s)));
  // Sizes Windows itself asks for in Explorer, the taskbar and the Start menu.
  const WINDOWS_NEEDS = Object.freeze([16, 24, 32, 48, 256]);
  const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

  /** Where the artwork lands inside a square of `size`, keeping its shape and centring it, as the script does. */
  function fit(w, h, size) {
    if (!(w > 0 && h > 0 && size > 0)) throw new Error('The picture and the size must both be larger than zero.');
    const scale = size / Math.max(w, h);
    const dw = Math.round(w * scale), dh = Math.round(h * scale);
    return { x: (size - dw) / 2, y: (size - dh) / 2, w: dw, h: dh };
  }

  const isPng = (b) => b && b.length >= 24 && PNG_SIG.every((v, i) => b[i] === v);
  /** Width and height from a PNG's IHDR block, or null when the bytes are not a PNG. */
  function pngSize(b) {
    if (!isPng(b)) return null;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    return { w: dv.getUint32(16), h: dv.getUint32(20) };
  }

  /** Packs square PNG frames into an ICO. The directory points at the PNG bytes; a side of 256 or more is written as 0. */
  function packIco(frames) {
    if (!Array.isArray(frames) || !frames.length) throw new Error('An icon needs at least one frame.');
    if (frames.length > 255) throw new Error('An icon holds at most 255 frames.');
    const seen = new Set();
    for (const f of frames) {
      if (!(f && f.bytes && isPng(f.bytes))) throw new Error('Every frame must be a PNG.');
      const s = pngSize(f.bytes);
      if (s.w !== f.size || s.h !== f.size) throw new Error(`The ${f.size} px frame is really ${s.w} by ${s.h}.`);
      if (seen.has(f.size)) throw new Error(`The ${f.size} px frame is there twice.`);
      seen.add(f.size);
    }
    const total = 6 + frames.length * 16 + frames.reduce((n, f) => n + f.bytes.length, 0);
    const out = new Uint8Array(total);
    const dv = new DataView(out.buffer);
    dv.setUint16(0, 0, true); dv.setUint16(2, 1, true); dv.setUint16(4, frames.length, true);
    let offset = 6 + frames.length * 16;
    frames.forEach((f, i) => {
      const at = 6 + i * 16;
      out[at] = f.size % 256; out[at + 1] = f.size % 256; out[at + 2] = 0; out[at + 3] = 0;
      dv.setUint16(at + 4, 1, true); dv.setUint16(at + 6, 32, true);
      dv.setUint32(at + 8, f.bytes.length, true); dv.setUint32(at + 12, offset, true);
      out.set(f.bytes, offset);
      offset += f.bytes.length;
    });
    return out;
  }

  /** Reads an ICO's directory. Returns { frames:[{ size, w, h, bytes, png, offset }] } or { error }. */
  function readIco(b) {
    if (!b || b.length < 6) return { error: 'This file is too short to be an icon.' };
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (dv.getUint16(0, true) !== 0 || dv.getUint16(2, true) !== 1) return { error: 'This file does not start like an icon (.ico).' };
    const count = dv.getUint16(4, true);
    if (!count) return { error: 'This icon holds no frames.' };
    if (b.length < 6 + count * 16) return { error: 'The icon’s list of frames is cut short.' };
    const frames = [];
    for (let i = 0; i < count; i++) {
      const at = 6 + i * 16;
      const len = dv.getUint32(at + 8, true), offset = dv.getUint32(at + 12, true);
      if (offset + len > b.length || offset < 6 + count * 16) return { error: `Frame ${i + 1} points outside the file.` };
      const bytes = b.subarray(offset, offset + len);
      const s = pngSize(bytes);
      const w = s ? s.w : (b[at] || 256), h = s ? s.h : (b[at + 1] || 256);
      frames.push({ size: w === h ? w : Math.max(w, h), w, h, bytes, png: !!s, offset, bits: dv.getUint16(at + 6, true) });
    }
    return { frames };
  }

  /** The release gate for an icon: each line is { id, label, ok, note }. */
  function gate(frames) {
    const sizes = new Set(frames.map((f) => f.size));
    const missing = WINDOWS_NEEDS.filter((s) => !sizes.has(s));
    const odd = frames.filter((f) => f.w !== f.h);
    const notPng = frames.filter((f) => !f.png);
    const dupes = frames.length - sizes.size;
    return [
      { id: 'sizes', label: 'Has every size Windows asks for', ok: !missing.length, note: missing.length ? `Missing ${missing.join(', ')} px.` : WINDOWS_NEEDS.join(', ') + ' px are all there.' },
      { id: 'square', label: 'Every frame is square', ok: !odd.length, note: odd.length ? odd.map((f) => `${f.w} by ${f.h}`).join(', ') : `${frames.length} square frames.` },
      { id: 'png', label: 'Every frame is a PNG with clear edges', ok: !notPng.length, note: notPng.length ? `${notPng.length} frames are old bitmap frames.` : 'Transparent corners stay transparent.' },
      { id: 'once', label: 'No size is there twice', ok: dupes === 0, note: dupes ? `${dupes} repeated.` : 'Each size once.' },
      { id: 'big', label: 'Largest frame is 256 px', ok: sizes.has(256), note: sizes.has(256) ? 'Sharp on large tiles and high-DPI screens.' : 'Large views will look blurry.' },
    ];
  }

  /** Lines of the project's text files that name the packaged icon, so it is plain where each size is used. */
  const WIRE_RX = /glass\.ico|glass-(\d+)\.png|design\/brand\/glass\.png/g;
  function places(files) {
    const out = [];
    for (const f of files || []) {
      String(f.text || '').split(/\r?\n/).forEach((line, i) => {
        const hits = [...line.matchAll(WIRE_RX)];
        if (!hits.length) return;
        const what = hits.map((m) => (m[0] === 'glass.ico' ? 'glass.ico' : m[1] ? `${m[1]} px PNG` : 'master artwork'));
        out.push({ path: f.path, line: i + 1, what: [...new Set(what)].join(', '), text: line.trim().slice(0, 160) });
      });
    }
    return out;
  }

  return Object.freeze({ SIZES, PNG_SIZES, ICO_SIZES, WINDOWS_NEEDS, fit, isPng, pngSize, packIco, readIco, gate, places });
});
