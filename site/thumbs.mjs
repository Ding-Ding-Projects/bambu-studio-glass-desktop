// Small copies of the screen captures for the Screens grid, made with Node's own zlib and nothing else.
// A phone that opens the Screens page would otherwise decode every full-size capture (about 5 MB each in
// memory) and run out of memory; the small copy is about a ninth of that. The full capture still opens
// in the viewer. Reads 8-bit, non-interlaced PNG (grey, grey with alpha, RGB, RGBA); anything else
// returns null and the page keeps the full picture.
// SPDX-License-Identifier: AGPL-3.0-only
import { deflateSync, inflateSync } from 'node:zlib';

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHANNELS = { 0: 1, 2: 3, 4: 2, 6: 4 };

/** Decodes a PNG to { w, h, rgba } or returns null when it is a kind this file does not read. */
export function decodePng(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 33 || !buf.subarray(0, 8).equals(SIG)) return null;
  let at = 8; let w = 0; let h = 0; let ch = 0; const parts = [];
  while (at + 8 <= buf.length) {
    const len = buf.readUInt32BE(at); const type = buf.toString('latin1', at + 4, at + 8);
    const data = buf.subarray(at + 8, at + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      const depth = data[8]; const colour = data[9]; const interlace = data[12];
      ch = CHANNELS[colour] || 0;
      if (depth !== 8 || !ch || interlace !== 0 || !w || !h || w > 20000 || h > 40000) return null;
    } else if (type === 'IDAT') parts.push(data);
    else if (type === 'IEND') break;
    at += 12 + len;
  }
  if (!ch || !parts.length) return null;
  let raw;
  try { raw = inflateSync(Buffer.concat(parts)); } catch { return null; }
  const stride = w * ch;
  if (raw.length < (stride + 1) * h) return null;
  const px = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y += 1) {
    const f = raw[y * (stride + 1)]; const src = y * (stride + 1) + 1; const row = y * stride; const up = row - stride;
    for (let x = 0; x < stride; x += 1) {
      const v = raw[src + x];
      const a = x >= ch ? px[row + x - ch] : 0; const b = y ? px[up + x] : 0; const c = x >= ch && y ? px[up + x - ch] : 0;
      let out;
      if (f === 0) out = v;
      else if (f === 1) out = v + a;
      else if (f === 2) out = v + b;
      else if (f === 3) out = v + ((a + b) >> 1);
      else if (f === 4) { const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c); out = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      else return null;
      px[row + x] = out & 255;
    }
  }
  const rgba = Buffer.alloc(w * h * 4);
  for (let i = 0, j = 0; i < w * h; i += 1, j += ch) {
    const g = px[j];
    rgba[i * 4] = ch >= 3 ? px[j] : g; rgba[i * 4 + 1] = ch >= 3 ? px[j + 1] : g; rgba[i * 4 + 2] = ch >= 3 ? px[j + 2] : g;
    rgba[i * 4 + 3] = ch === 4 ? px[j + 3] : ch === 2 ? px[j + 1] : 255;
  }
  return { w, h, rgba };
}

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (b) => { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

/** Encodes RGB pixels (alpha dropped onto black) as a PNG with the Sub filter on every row. */
export function encodePng({ w, h, rgba }) {
  const stride = w * 3;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y += 1) {
    const o = y * (stride + 1); raw[o] = 1;
    for (let x = 0; x < w; x += 1) {
      const s = (y * w + x) * 4; const al = rgba[s + 3] / 255;
      for (let k = 0; k < 3; k += 1) {
        const v = Math.round(rgba[s + k] * al);
        const left = x ? Math.round(rgba[s - 4 + k] * (rgba[s - 1] / 255)) : 0;
        raw[o + 1 + x * 3 + k] = (v - left) & 255;
      }
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** Averages each box of pixels so the picture is at most `width` wide. Returns the same picture when it is already that small. */
export function shrink(img, width) {
  const f = Math.ceil(img.w / width);
  if (f <= 1) return img;
  const w = Math.floor(img.w / f); const h = Math.floor(img.h / f);
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const sum = [0, 0, 0, 0];
      for (let dy = 0; dy < f; dy += 1) {
        let s = ((y * f + dy) * img.w + x * f) * 4;
        for (let dx = 0; dx < f; dx += 1, s += 4) { const al = img.rgba[s + 3]; sum[0] += img.rgba[s] * al; sum[1] += img.rgba[s + 1] * al; sum[2] += img.rgba[s + 2] * al; sum[3] += al; }
      }
      const o = (y * w + x) * 4;
      if (sum[3]) { out[o] = Math.round(sum[0] / sum[3]); out[o + 1] = Math.round(sum[1] / sum[3]); out[o + 2] = Math.round(sum[2] / sum[3]); }
      out[o + 3] = Math.round(sum[3] / (f * f));
    }
  }
  return { w, h, rgba: out };
}

/** A small PNG copy of a PNG, or null when the picture cannot be read here. */
export function thumbnail(buf, width = 480) {
  const img = decodePng(buf);
  if (!img) return null;
  const small = shrink(img, width);
  return { w: small.w, h: small.h, png: encodePng(small) };
}
