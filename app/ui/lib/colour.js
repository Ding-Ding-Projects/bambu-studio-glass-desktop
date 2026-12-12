// Colour notations for the colour picker: read hex, RGB, HSL, HWB, Lab, OKLab, OKLCH, CMYK and
// CSS colour names, write a colour back in each, convert to the picker's own models (HSV and
// OKLCH), measure contrast and find the nearest Ink. No DOM here, so tests run it in Node.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgColour = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const round = (v, d = 0) => { const p = 10 ** d; const r = Math.round(v * p) / p; return Object.is(r, -0) ? 0 : r; };
  const hex2 = (v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0').toUpperCase();

  // The CSS colour names, as the CSS colour module lists them.
  const NAMES = Object.fromEntries(('aliceblue f0f8ff,antiquewhite faebd7,aqua 00ffff,aquamarine 7fffd4,azure f0ffff,beige f5f5dc,bisque ffe4c4,'
    + 'black 000000,blanchedalmond ffebcd,blue 0000ff,blueviolet 8a2be2,brown a52a2a,burlywood deb887,cadetblue 5f9ea0,chartreuse 7fff00,'
    + 'chocolate d2691e,coral ff7f50,cornflowerblue 6495ed,cornsilk fff8dc,crimson dc143c,cyan 00ffff,darkblue 00008b,darkcyan 008b8b,'
    + 'darkgoldenrod b8860b,darkgray a9a9a9,darkgreen 006400,darkgrey a9a9a9,darkkhaki bdb76b,darkmagenta 8b008b,darkolivegreen 556b2f,'
    + 'darkorange ff8c00,darkorchid 9932cc,darkred 8b0000,darksalmon e9967a,darkseagreen 8fbc8f,darkslateblue 483d8b,darkslategray 2f4f4f,'
    + 'darkslategrey 2f4f4f,darkturquoise 00ced1,darkviolet 9400d3,deeppink ff1493,deepskyblue 00bfff,dimgray 696969,dimgrey 696969,'
    + 'dodgerblue 1e90ff,firebrick b22222,floralwhite fffaf0,forestgreen 228b22,fuchsia ff00ff,gainsboro dcdcdc,ghostwhite f8f8ff,gold ffd700,'
    + 'goldenrod daa520,gray 808080,green 008000,greenyellow adff2f,grey 808080,honeydew f0fff0,hotpink ff69b4,indianred cd5c5c,indigo 4b0082,'
    + 'ivory fffff0,khaki f0e68c,lavender e6e6fa,lavenderblush fff0f5,lawngreen 7cfc00,lemonchiffon fffacd,lightblue add8e6,lightcoral f08080,'
    + 'lightcyan e0ffff,lightgoldenrodyellow fafad2,lightgray d3d3d3,lightgreen 90ee90,lightgrey d3d3d3,lightpink ffb6c1,lightsalmon ffa07a,'
    + 'lightseagreen 20b2aa,lightskyblue 87cefa,lightslategray 778899,lightslategrey 778899,lightsteelblue b0c4de,lightyellow ffffe0,lime 00ff00,'
    + 'limegreen 32cd32,linen faf0e6,magenta ff00ff,maroon 800000,mediumaquamarine 66cdaa,mediumblue 0000cd,mediumorchid ba55d3,'
    + 'mediumpurple 9370db,mediumseagreen 3cb371,mediumslateblue 7b68ee,mediumspringgreen 00fa9a,mediumturquoise 48d1cc,mediumvioletred c71585,'
    + 'midnightblue 191970,mintcream f5fffa,mistyrose ffe4e1,moccasin ffe4b5,navajowhite ffdead,navy 000080,oldlace fdf5e6,olive 808000,'
    + 'olivedrab 6b8e23,orange ffa500,orangered ff4500,orchid da70d6,palegoldenrod eee8aa,palegreen 98fb98,paleturquoise afeeee,'
    + 'palevioletred db7093,papayawhip ffefd5,peachpuff ffdab9,peru cd853f,pink ffc0cb,plum dda0dd,powderblue b0e0e6,purple 800080,'
    + 'rebeccapurple 663399,red ff0000,rosybrown bc8f8f,royalblue 4169e1,saddlebrown 8b4513,salmon fa8072,sandybrown f4a460,seagreen 2e8b57,'
    + 'seashell fff5ee,sienna a0522d,silver c0c0c0,skyblue 87ceeb,slateblue 6a5acd,slategray 708090,slategrey 708090,snow fffafa,'
    + 'springgreen 00ff7f,steelblue 4682b4,tan d2b48c,teal 008080,thistle d8bfd8,tomato ff6347,turquoise 40e0d0,violet ee82ee,wheat f5deb3,'
    + 'white ffffff,whitesmoke f5f5f5,yellow ffff00,yellowgreen 9acd32').split(',').map((p) => p.split(' ')));

  // Ink colours with their names, for "nearest Ink". These are the colour codes Bambu Lab lists for
  // its spools, as best known here; a spool can look a little different in the hand.
  const INKS = [
    ['Jade White', 'PLA Basic', '#FFFFFF'], ['Beige', 'PLA Basic', '#F7E6DE'], ['Gold', 'PLA Basic', '#E4BD68'], ['Silver', 'PLA Basic', '#A6A9AA'],
    ['Gray', 'PLA Basic', '#8E9089'], ['Light Gray', 'PLA Basic', '#D1D3D5'], ['Dark Gray', 'PLA Basic', '#545454'], ['Black', 'PLA Basic', '#000000'],
    ['Bronze', 'PLA Basic', '#847D48'], ['Brown', 'PLA Basic', '#9D432C'], ['Cocoa Brown', 'PLA Basic', '#6F5034'], ['Red', 'PLA Basic', '#C12E1F'],
    ['Maroon Red', 'PLA Basic', '#9D2235'], ['Magenta', 'PLA Basic', '#EC008C'], ['Pink', 'PLA Basic', '#F55A74'], ['Hot Pink', 'PLA Basic', '#F5547C'],
    ['Orange', 'PLA Basic', '#FF6A13'], ['Pumpkin Orange', 'PLA Basic', '#FF9016'], ['Yellow', 'PLA Basic', '#F4EE2A'], ['Sunflower Yellow', 'PLA Basic', '#FEC600'],
    ['Bambu Green', 'PLA Basic', '#00AE42'], ['Mistletoe Green', 'PLA Basic', '#3F8E43'], ['Turquoise', 'PLA Basic', '#00B1B7'], ['Cyan', 'PLA Basic', '#0086D6'],
    ['Cobalt Blue', 'PLA Basic', '#0056B8'], ['Blue', 'PLA Basic', '#0A2989'], ['Blue Grey', 'PLA Basic', '#5B6579'], ['Purple', 'PLA Basic', '#5E43B7'],
    ['Indigo Purple', 'PLA Basic', '#482960'],
    ['Ivory White', 'PLA Matte', '#FFFFFF'], ['Bone White', 'PLA Matte', '#CBC6B8'], ['Desert Tan', 'PLA Matte', '#E8DBB7'], ['Latte Brown', 'PLA Matte', '#D3B7A7'],
    ['Caramel', 'PLA Matte', '#AE835B'], ['Terracotta', 'PLA Matte', '#B15533'], ['Dark Brown', 'PLA Matte', '#7D6556'], ['Dark Chocolate', 'PLA Matte', '#4D3324'],
    ['Lemon Yellow', 'PLA Matte', '#F7D959'], ['Mandarin Orange', 'PLA Matte', '#F99963'], ['Sakura Pink', 'PLA Matte', '#E8AFCF'], ['Lilac Purple', 'PLA Matte', '#AE96D4'],
    ['Plum', 'PLA Matte', '#950051'], ['Scarlet Red', 'PLA Matte', '#DE4343'], ['Dark Red', 'PLA Matte', '#BB3D43'], ['Apple Green', 'PLA Matte', '#C2E189'],
    ['Grass Green', 'PLA Matte', '#61C680'], ['Dark Green', 'PLA Matte', '#68724D'], ['Ice Blue', 'PLA Matte', '#A3D8E1'], ['Sky Blue', 'PLA Matte', '#56B7E6'],
    ['Marine Blue', 'PLA Matte', '#0078BF'], ['Dark Blue', 'PLA Matte', '#042F56'], ['Ash Gray', 'PLA Matte', '#9B9EA0'], ['Nardo Gray', 'PLA Matte', '#757575'],
    ['Charcoal', 'PLA Matte', '#000000'],
    ['Black', 'PETG HF', '#000000'], ['White', 'PETG HF', '#FFFFFF'], ['Gray', 'PETG HF', '#ADB1B2'], ['Red', 'PETG HF', '#EB3A3A'], ['Orange', 'PETG HF', '#F48438'],
    ['Yellow', 'PETG HF', '#FFD00B'], ['Green', 'PETG HF', '#00AE42'], ['Blue', 'PETG HF', '#002E96'], ['Cream', 'PETG HF', '#F9DFB9'],
    ['Neon Green', 'TPU 95A', '#B9F23A'], ['Black', 'TPU 95A', '#000000'], ['White', 'TPU 95A', '#FFFFFF'],
  ].map(([name, kind, hex]) => ({ name, kind, hex }));

  // ---------- sRGB, linear light, XYZ (D65), Lab (D50 by Bradford), OKLab ----------
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const gam = (c) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

  function toOklab({ r, g, b }) {
    const R = lin(r), G = lin(g), B = lin(b);
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
    const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
    const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    return { L: 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, a: 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, b: 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s };
  }
  // OKLab to sRGB without clipping: the caller decides whether the colour is inside sRGB.
  function fromOklabRaw({ L, a, b }) {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
  }
  const inGamutLinear = (rgb) => rgb.every((c) => c >= -1e-4 && c <= 1 + 1e-4);
  const fromLinear = ([r, g, b], a = 1) => ({ r: clamp(gam(clamp(r, 0, 1)), 0, 255), g: clamp(gam(clamp(g, 0, 1)), 0, 255), b: clamp(gam(clamp(b, 0, 1)), 0, 255), a });
  const fromOklab = (lab, a = 1) => fromLinear(fromOklabRaw(lab), a);

  function toOklch(c) { const { L, a, b } = toOklab(c); const C = Math.hypot(a, b); let h = Math.atan2(b, a) * 180 / Math.PI; if (h < 0) h += 360; return { L, C, h: C < 1e-4 ? 0 : h }; }
  const oklchToLab = ({ L, C, h }) => ({ L, a: C * Math.cos(h * Math.PI / 180), b: C * Math.sin(h * Math.PI / 180) });
  // Inside sRGB as it stands, or the nearest colour inside it with the same lightness and hue.
  function fromOklch(lch, a = 1) {
    const raw = fromOklabRaw(oklchToLab(lch));
    if (inGamutLinear(raw)) return { ...fromLinear(raw, a), inside: true };
    let lo = 0, hi = lch.C;
    for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (inGamutLinear(fromOklabRaw(oklchToLab({ ...lch, C: mid })))) lo = mid; else hi = mid; }
    return { ...fromLinear(fromOklabRaw(oklchToLab({ ...lch, C: lo })), a), inside: false };
  }

  function toXyz({ r, g, b }) {
    const R = lin(r), G = lin(g), B = lin(b);
    return [0.4124564 * R + 0.3575761 * G + 0.1804375 * B, 0.2126729 * R + 0.7151522 * G + 0.0721750 * B, 0.0193339 * R + 0.1191920 * G + 0.9503041 * B];
  }
  const D50 = [0.96422, 1, 0.82521];
  function toLab(c) {
    const [x, y, z] = toXyz(c);
    // Bradford D65 to D50, as CSS lab() does.
    const X = 1.0479298208405488 * x + 0.022946793341019088 * y - 0.05019222954313557 * z;
    const Y = 0.029627815688159344 * x + 0.990434484573249 * y - 0.01707382502938514 * z;
    const Z = -0.009243058152591178 * x + 0.015055144896577895 * y + 0.7518742899580008 * z;
    const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
    const fx = f(X / D50[0]), fy = f(Y / D50[1]), fz = f(Z / D50[2]);
    return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
  }
  function fromLab({ L, a, b }, alpha = 1) {
    const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
    const inv = (t) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));
    const X = inv(fx) * D50[0], Y = (L > 8 ? fy ** 3 : L / (24389 / 27)) * D50[1], Z = inv(fz) * D50[2];
    const x = 0.9554734527042182 * X - 0.023098536874261423 * Y + 0.0632593086610217 * Z;
    const y = -0.028369706963208136 * X + 1.0099954580106629 * Y + 0.021041398966943008 * Z;
    const z = 0.012314001688319899 * X - 0.020507696433477912 * Y + 1.3303659366080753 * Z;
    return fromLinear([3.2404542 * x - 1.5371385 * y - 0.4985314 * z, -0.9692660 * x + 1.8760108 * y + 0.0415560 * z, 0.0556434 * x - 0.2040259 * y + 1.0572252 * z], alpha);
  }

  // ---------- HSV, HSL, HWB, CMYK ----------
  function toHsv({ r, g, b }) {
    const R = r / 255, G = g / 255, B = b / 255, max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
    let h = 0;
    if (d) h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
    h *= 60; if (h < 0) h += 360;
    return { h, s: max ? d / max : 0, v: max };
  }
  function fromHsv({ h, s, v }, a = 1) {
    const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return { r: f(5) * 255, g: f(3) * 255, b: f(1) * 255, a };
  }
  function toHsl(c) {
    const { h, s: sv, v } = toHsv(c);
    const l = v * (1 - sv / 2);
    return { h, s: l === 0 || l === 1 ? 0 : (v - l) / Math.min(l, 1 - l), l };
  }
  function fromHsl({ h, s, l }, a = 1) { const v = l + s * Math.min(l, 1 - l); return fromHsv({ h, s: v ? 2 * (1 - l / v) : 0, v }, a); }
  function toHwb(c) { const { h, s, v } = toHsv(c); return { h, w: (1 - s) * v, b: 1 - v }; }
  function fromHwb({ h, w, b }, a = 1) {
    if (w + b >= 1) { const g = w / (w + b) * 255; return { r: g, g, b: g, a }; }
    return fromHsv({ h, s: 1 - w / (1 - b), v: 1 - b }, a);
  }
  function toCmyk({ r, g, b }) {
    const R = r / 255, G = g / 255, B = b / 255, k = 1 - Math.max(R, G, B);
    if (k >= 1) return { c: 0, m: 0, y: 0, k: 1 };
    return { c: (1 - R - k) / (1 - k), m: (1 - G - k) / (1 - k), y: (1 - B - k) / (1 - k), k };
  }
  const fromCmyk = ({ c, m, y, k }, a = 1) => ({ r: 255 * (1 - c) * (1 - k), g: 255 * (1 - m) * (1 - k), b: 255 * (1 - y) * (1 - k), a });

  // ---------- Reading ----------
  // A number with an optional unit: "50%" is 0.5 of `full`, "120deg", "0.5turn" and "2rad" are hue angles.
  function num(t, full = 1) {
    const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|deg|grad|rad|turn)?$/i.exec(String(t).trim());
    if (!m) return NaN;
    const v = Number(m[1]), u = (m[2] || '').toLowerCase();
    if (u === '%') return v / 100 * full;
    if (u === 'turn') return v * 360;
    if (u === 'rad') return v * 180 / Math.PI;
    if (u === 'grad') return v * 0.9;
    return v;
  }
  const hue = (h) => ((h % 360) + 360) % 360;
  // Splits "a b c / d", "a, b, c, d" and "a,b,c" into the parts and the alpha.
  function parts(inner, count = 3) {
    const [main, slash] = inner.split('/');
    const list = main.split(/[\s,]+/).filter(Boolean);
    let alpha = slash !== undefined ? num(slash, 1) : 1;
    if (slash === undefined && list.length === count + 1) alpha = num(list.pop(), 1);
    return { list, alpha: Number.isFinite(alpha) ? clamp(alpha, 0, 1) : NaN };
  }
  const ok = (c) => (c && ['r', 'g', 'b', 'a'].every((k) => Number.isFinite(c[k])) ? { r: clamp(c.r, 0, 255), g: clamp(c.g, 0, 255), b: clamp(c.b, 0, 255), a: clamp(c.a, 0, 1) } : null);

  // Any notation this file writes, plus colour names and hex without its #. Null when it is not a colour.
  function parse(text) {
    const t = String(text || '').trim().toLowerCase();
    if (!t) return null;
    if (t === 'transparent') return { r: 0, g: 0, b: 0, a: 0, from: 'name' };
    if (NAMES[t]) return { ...parse('#' + NAMES[t]), from: 'name' };
    const hx = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(t);
    if (hx) {
      let h = hx[1];
      if (h.length <= 4) h = [...h].map((x) => x + x).join('');
      const n = (i) => parseInt(h.slice(i, i + 2), 16);
      return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? round(n(6) / 255, 3) : 1, from: h.length === 8 ? 'hex8' : 'hex' };
    }
    const fn = /^([a-z-]+)\(\s*([^)]*)\)$/.exec(t);
    if (!fn) return null;
    const f = fn[1];
    const { list, alpha } = parts(fn[2], /cmyk$/.test(f) ? 4 : 3);
    if (!Number.isFinite(alpha)) return null;
    let c = null;
    if ((f === 'rgb' || f === 'rgba') && list.length === 3) c = { r: num(list[0], 255), g: num(list[1], 255), b: num(list[2], 255), a: alpha };
    else if ((f === 'hsl' || f === 'hsla') && list.length === 3) c = fromHsl({ h: hue(num(list[0])), s: clamp(num(list[1].endsWith('%') ? list[1] : list[1] + '%'), 0, 1), l: clamp(num(list[2].endsWith('%') ? list[2] : list[2] + '%'), 0, 1) }, alpha);
    else if (f === 'hwb' && list.length === 3) c = fromHwb({ h: hue(num(list[0])), w: clamp(num(list[1].endsWith('%') ? list[1] : list[1] + '%'), 0, 1), b: clamp(num(list[2].endsWith('%') ? list[2] : list[2] + '%'), 0, 1) }, alpha);
    else if (f === 'lab' && list.length === 3) c = fromLab({ L: num(list[0], 100), a: num(list[1], 125), b: num(list[2], 125) }, alpha);
    else if (f === 'lch' && list.length === 3) { const L = num(list[0], 100), C = num(list[1], 150), h = num(list[2]) * Math.PI / 180; c = fromLab({ L, a: C * Math.cos(h), b: C * Math.sin(h) }, alpha); }
    else if (f === 'oklab' && list.length === 3) c = fromOklab({ L: num(list[0], 1), a: num(list[1], 0.4), b: num(list[2], 0.4) }, alpha);
    else if (f === 'oklch' && list.length === 3) {
      // Inside sRGB, or only past it by rounding: as written. Further out: the nearest colour inside, and the asked-for OKLCH is kept.
      const lch = { L: clamp(num(list[0], 1), 0, 1), C: Math.max(0, num(list[1], 0.4)), h: hue(num(list[2])) };
      const raw = fromOklabRaw(oklchToLab(lch));
      if (raw.every((v) => v >= -0.002 && v <= 1.002)) c = fromOklab(oklchToLab(lch), alpha);
      else { const m = fromOklch(lch, alpha); const good = ok(m); return good ? { ...good, from: 'oklch', inside: false, lch } : null; }
    }
    else if ((f === 'cmyk' || f === 'device-cmyk') && list.length === 4) c = fromCmyk({ c: num(list[0].endsWith('%') ? list[0] : list[0] * 100 + '%'), m: num(list[1].endsWith('%') ? list[1] : list[1] * 100 + '%'), y: num(list[2].endsWith('%') ? list[2] : list[2] * 100 + '%'), k: num(list[3].endsWith('%') ? list[3] : list[3] * 100 + '%') }, alpha);
    const good = ok(c);
    return good ? { ...good, from: ({ rgba: 'rgb', hsla: 'hsl', 'device-cmyk': 'cmyk' })[f] || f } : null;
  }

  // ---------- Writing ----------
  const pct = (v, d = 0) => `${round(v * 100, d)}%`;
  const alphaPart = (a) => (a < 1 ? ` / ${round(a * 100)}%` : '');
  const hex = (c) => `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;
  const hex8 = (c) => `${hex(c)}${hex2((c.a ?? 1) * 255)}`;
  function formats(c) {
    const a = c.a ?? 1, hsl = toHsl(c), hwb = toHwb(c), lab = toLab(c), lch = toOklch(c), k = toCmyk(c);
    return [
      { id: 'hex', label: 'HEX', value: hex(c) },
      { id: 'hex8', label: 'HEX8', value: hex8(c) },
      { id: 'rgb', label: 'RGB', value: `rgb(${round(c.r)} ${round(c.g)} ${round(c.b)}${alphaPart(a)})` },
      { id: 'hsl', label: 'HSL', value: `hsl(${round(hsl.h, 1)} ${pct(hsl.s, 1)} ${pct(hsl.l, 1)}${alphaPart(a)})` },
      { id: 'hwb', label: 'HWB', value: `hwb(${round(hwb.h, 1)} ${pct(hwb.w, 1)} ${pct(hwb.b, 1)}${alphaPart(a)})` },
      { id: 'lab', label: 'LAB', value: `lab(${round(lab.L, 2)} ${round(lab.a, 2)} ${round(lab.b, 2)}${alphaPart(a)})` },
      { id: 'oklch', label: 'OKLCH', value: `oklch(${pct(lch.L, 2)} ${round(lch.C, 4)} ${round(lch.h, 2)}${alphaPart(a)})` },
      { id: 'cmyk', label: 'CMYK', value: `cmyk(${pct(k.c, 1)} ${pct(k.m, 1)} ${pct(k.y, 1)} ${pct(k.k, 1)})` },
    ];
  }
  // The CSS name of this exact colour, if it has one.
  function nameOf(c) { const h = hex(c).slice(1).toLowerCase(); const hit = Object.entries(NAMES).find(([, v]) => v === h); return hit ? hit[0] : ''; }

  // ---------- Contrast and distance ----------
  const luminance = (c) => { const [, y] = toXyz(c); return y; };
  const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  // The difference between two colours, CIE76 in Lab: about 2 is the smallest a person notices.
  const difference = (a, b) => { const p = toLab(a), q = toLab(b); return Math.hypot(p.L - q.L, p.a - q.a, p.b - q.b); };
  function nearestInks(c, list = INKS, n = 3) {
    return list.map((i) => ({ ...i, diff: difference(c, parse(i.hex)) })).sort((x, y) => x.diff - y.diff).slice(0, n);
  }
  function readability(c) {
    const white = contrast(c, { r: 255, g: 255, b: 255 }), black = contrast(c, { r: 0, g: 0, b: 0 });
    return { white, black, best: black >= white ? 'black' : 'white' };
  }

  return { NAMES, INKS, parse, formats, hex, hex8, nameOf, toHsv, fromHsv, toHsl, fromHsl, toHwb, fromHwb, toLab, fromLab, toOklab, fromOklab, toOklch, fromOklch, toCmyk, fromCmyk, contrast, difference, nearestInks, readability, round };
}));
