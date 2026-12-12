// The parts of the website's right-click menus, restyling, colour picker and locks that need no
// page: colour reading, writing and translating, the shortcut list, the strict reader for saved
// looks, the lock checks and the page tabs record. controls.js uses them in the browser, and the tests load this same
// file in Node, so what is tested is what visitors run.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const round = (v, n = 0) => { const f = 10 ** n; return Math.round(v * f) / f; };

  // ---------------------------------------------------------------- colours
  // A colour is { r, g, b, a }: sRGB channels and alpha, each from 0 to 1.
  const NAMES_RAW = 'aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32';
  const NAMES = {};
  { const p = NAMES_RAW.split(' '); for (let i = 0; i < p.length; i += 2) NAMES[p[i]] = '#' + p[i + 1]; }

  const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const toGam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
  function rgbToOklab({ r, g, b }) {
    const R = toLin(r); const G = toLin(g); const Bl = toLin(b);
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * Bl);
    const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * Bl);
    const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * Bl);
    return { L: 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, A: 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, B: 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s };
  }
  /** Linear-light channels before clipping; a channel outside 0 to 1 is outside sRGB. */
  function oklabToLinear({ L, A, B }) {
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const s = (L - 0.0894841775 * A - 1.2914855480 * B) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
  }
  const inGamut = (lin) => lin.every((v) => v >= -1e-4 && v <= 1 + 1e-4);
  /** OKLCH to sRGB. A colour outside sRGB keeps its lightness and hue and loses chroma until it fits. */
  function fromOklch(L, C, H, a = 1) {
    const at = (c) => oklabToLinear({ L, A: c * Math.cos((H * Math.PI) / 180), B: c * Math.sin((H * Math.PI) / 180) });
    let lin = at(C); let clipped = false;
    if (!inGamut(lin)) {
      clipped = true;
      let lo = 0; let hi = C;
      for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (inGamut(at(mid))) lo = mid; else hi = mid; }
      lin = at(lo);
    }
    const [r, g, b] = lin.map((v) => clamp(toGam(clamp(v, 0, 1)), 0, 1));
    return { r, g, b, a: clamp(a, 0, 1), clipped };
  }
  function toOklch(c) { const { L, A, B } = rgbToOklab(c); const C = Math.hypot(A, B); let H = (Math.atan2(B, A) * 180) / Math.PI; if (H < 0) H += 360; return { L, C, H: C < 1e-4 ? 0 : H }; }
  function rgbToHsl({ r, g, b }) {
    const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const l = (mx + mn) / 2; const d = mx - mn;
    if (!d) return { h: 0, s: 0, l };
    const s = d / (1 - Math.abs(2 * l - 1));
    const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: (h * 60 + 360) % 360, s, l };
  }
  function hslToRgb(h, s, l) {
    const k = (n) => (n + h / 30) % 12; const q = s * Math.min(l, 1 - l);
    const f = (n) => l - q * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return { r: f(0), g: f(8), b: f(4) };
  }
  function rgbToHsv({ r, g, b }) {
    const mx = Math.max(r, g, b); const d = mx - Math.min(r, g, b);
    const h = !d ? 0 : mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: (h * 60 + 360) % 360, s: mx ? d / mx : 0, v: mx };
  }
  function hsvToRgb(h, s, v) {
    const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return { r: f(5), g: f(3), b: f(1) };
  }
  const hwbToRgb = (h, w, bk) => { if (w + bk >= 1) { const gr = w / (w + bk); return { r: gr, g: gr, b: gr }; } const c = hslToRgb(h, 1, 0.5); const f = (x) => x * (1 - w - bk) + w; return { r: f(c.r), g: f(c.g), b: f(c.b) }; };

  /** A colour from text: #rgb, #rrggbb with or without alpha, rgb(), hsl(), hwb(), oklch(), oklab(), device-cmyk() or a CSS name. Null if unreadable. */
  function parse(text) {
    const t = String(text || '').trim().toLowerCase();
    if (!t) return null;
    if (t === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
    if (NAMES[t]) return parse(NAMES[t]);
    let m = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(t);
    if (m) {
      let h = m[1]; if (h.length <= 4) h = [...h].map((c) => c + c).join('');
      const n = (i) => parseInt(h.slice(i, i + 2), 16) / 255;
      return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) : 1 };
    }
    m = /^([a-z-]+)\(\s*([^()]*)\)$/.exec(t);
    if (!m) return null;
    const fn = m[1].replace(/a$/, '');
    const parts = m[2].split(/[\s,/]+/).filter(Boolean);
    const num = (p, scale, pctOf = 100) => { if (p === undefined || p === 'none') return 0; const v = parseFloat(p); if (!Number.isFinite(v)) return NaN; return p.endsWith('%') ? (v / pctOf) * scale : v; };
    const ang = (p) => { if (p === undefined || p === 'none') return 0; const v = parseFloat(p); if (!Number.isFinite(v)) return NaN; return p.endsWith('turn') ? v * 360 : p.endsWith('grad') ? v * 0.9 : p.endsWith('rad') ? (v * 180) / Math.PI : v; };
    const alpha = (p) => (p === undefined ? 1 : clamp(num(p, 1), 0, 1));
    let out = null;
    if (fn === 'rgb' && parts.length >= 3) {
      out = { r: num(parts[0], 255) / 255, g: num(parts[1], 255) / 255, b: num(parts[2], 255) / 255, a: alpha(parts[3]) };
    } else if (fn === 'hsl' && parts.length >= 3) {
      out = { ...hslToRgb(((ang(parts[0]) % 360) + 360) % 360, clamp(num(parts[1], 1) * (parts[1].endsWith('%') ? 1 : 0.01), 0, 1), clamp(num(parts[2], 1) * (parts[2].endsWith('%') ? 1 : 0.01), 0, 1)), a: alpha(parts[3]) };
    } else if (fn === 'hwb' && parts.length >= 3) {
      out = { ...hwbToRgb(((ang(parts[0]) % 360) + 360) % 360, clamp(num(parts[1], 1) * (parts[1].endsWith('%') ? 1 : 0.01), 0, 1), clamp(num(parts[2], 1) * (parts[2].endsWith('%') ? 1 : 0.01), 0, 1)), a: alpha(parts[3]) };
    } else if (fn === 'oklch' && parts.length >= 3) {
      out = fromOklch(num(parts[0], 1), num(parts[1], 0.4), ang(parts[2]), alpha(parts[3]));
    } else if (fn === 'oklab' && parts.length >= 3) {
      const lin = oklabToLinear({ L: num(parts[0], 1), A: num(parts[1], 0.4), B: num(parts[2], 0.4) });
      const [r, g, b] = lin.map((v) => clamp(toGam(clamp(v, 0, 1)), 0, 1));
      out = { r, g, b, a: alpha(parts[3]), clipped: !inGamut(lin) };
    } else if ((fn === 'device-cmyk' || fn === 'cmyk') && parts.length >= 4) {
      const [c, mm, y, k] = parts.slice(0, 4).map((p) => clamp(num(p, 1) * (p.endsWith('%') ? 1 : parseFloat(p) > 1 ? 0.01 : 1), 0, 1));
      out = { r: (1 - c) * (1 - k), g: (1 - mm) * (1 - k), b: (1 - y) * (1 - k), a: alpha(parts[4]) };
    }
    if (!out || ![out.r, out.g, out.b, out.a].every(Number.isFinite)) return null;
    out.r = clamp(out.r, 0, 1); out.g = clamp(out.g, 0, 1); out.b = clamp(out.b, 0, 1);
    return out;
  }
  const h2 = (v) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0');
  const pc = (v, n = 0) => `${round(v * 100, n)}%`;
  const aPart = (a) => (a < 1 ? ` / ${pc(a)}` : '');
  const hex = (c) => '#' + h2(c.r) + h2(c.g) + h2(c.b) + (c.a < 1 ? h2(c.a) : '');
  function nearestName(c) {
    const want = rgbToOklab(c); let best = ''; let d = Infinity;
    for (const [n, h] of Object.entries(NAMES)) {
      if (/grey/.test(n)) continue; // the grey spellings are the same colours as the gray ones
      const o = rgbToOklab(parse(h)); const dd = (o.L - want.L) ** 2 + (o.A - want.A) ** 2 + (o.B - want.B) ** 2;
      if (dd < d) { d = dd; best = n; }
    }
    return { name: best, exact: hex({ ...c, a: 1 }) === NAMES[best] };
  }
  /** One colour written in each notation the translator offers. */
  const FORMATS = [
    ['hex', 'Hex'], ['rgb', 'RGB'], ['hsl', 'HSL'], ['hwb', 'HWB'], ['oklch', 'OKLCH'], ['oklab', 'OKLab'], ['cmyk', 'CMYK, simple'], ['name', 'Nearest name'],
  ];
  function format(c, kind) {
    switch (kind) {
      case 'hex': return hex(c);
      case 'rgb': return `rgb(${Math.round(c.r * 255)} ${Math.round(c.g * 255)} ${Math.round(c.b * 255)}${aPart(c.a)})`;
      case 'hsl': { const { h, s, l } = rgbToHsl(c); return `hsl(${round(h)} ${pc(s)} ${pc(l)}${aPart(c.a)})`; }
      case 'hwb': { const { h } = rgbToHsl(c); const w = Math.min(c.r, c.g, c.b); const bk = 1 - Math.max(c.r, c.g, c.b); return `hwb(${round(h)} ${pc(w)} ${pc(bk)}${aPart(c.a)})`; }
      case 'oklch': { const { L, C, H } = toOklch(c); return `oklch(${pc(L, 1)} ${round(C, 3)} ${round(H, 1)}${aPart(c.a)})`; }
      case 'oklab': { const { L, A, B } = rgbToOklab(c); return `oklab(${pc(L, 1)} ${round(A, 3)} ${round(B, 3)}${aPart(c.a)})`; }
      case 'cmyk': { const k = 1 - Math.max(c.r, c.g, c.b); const f = (v) => (k >= 1 ? 0 : (1 - v - k) / (1 - k)); return `device-cmyk(${pc(f(c.r))} ${pc(f(c.g))} ${pc(f(c.b))} ${pc(k)})`; }
      case 'name': { const n = nearestName(c); return n.exact ? n.name : `≈ ${n.name}`; }
      default: return hex(c);
    }
  }
  const lum = (c) => 0.2126 * toLin(c.r) + 0.7152 * toLin(c.g) + 0.0722 * toLin(c.b);
  /** WCAG contrast ratio between two opaque colours, from 1 to 21. */
  const contrast = (x, y) => { const a = lum(x); const b = lum(y); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
  const hexOf = (L, C, H) => hex(fromOklch(L, C, H));
  const rgbList = (h) => { const c = parse(h); return `${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)}`; };
  /** The accent variables for a colour of the visitor's own, for the dark and the light theme. */
  function accentVars(text) {
    const c = parse(text);
    if (!c) return null;
    const { C, H } = toOklch(c);
    const ch = Math.max(C, 0.06);
    const dark = { acc: hexOf(0.83, Math.min(ch, 0.14), H), acc2: hexOf(0.84, Math.min(ch, 0.12), H + 35), acc3: hexOf(0.86, Math.min(ch, 0.12), H - 40), orb1: hexOf(0.62, Math.max(ch, 0.15), H), orb2: hexOf(0.6, 0.16, H + 40), orb3: hexOf(0.55, 0.17, H - 70) };
    const light = { acc: hexOf(0.45, clamp(ch, 0.1, 0.16), H), acc2: hexOf(0.46, clamp(ch, 0.1, 0.15), H + 35), acc3: hexOf(0.47, clamp(ch, 0.1, 0.15), H - 40) };
    const css = (o) => Object.entries(o).map(([k, v]) => `--${k}:${v}`).join(';') + `;--acc-rgb:${rgbList(o.acc)}`;
    return { hex: hex({ ...c, a: 1 }), dark: css(dark), light: css(light) };
  }

  // ---------------------------------------------------------------- the rainbow accent
  // Rainbow walks the accent round the colour wheel. Speed is a level from 1 (one lap a minute) to 13
  // (a lap every two seconds). A part of the wheel (warm, cool or a range) is walked there and back so
  // the colour never jumps. Stepped holds eight colours in turn. Everything here is pure, so it is tested.
  const RB_LAPS = [60, 45, 34, 26, 20, 15, 11, 8, 6, 5, 4, 3, 2];
  const RB_DIRS = ['forward', 'backward', 'bounce'];
  const RB_COLOURS = ['full', 'warm', 'cool', 'range'];
  const RB_DEFAULT = Object.freeze({ level: 7, dir: 'forward', colours: 'full', from: 0, to: 360, sat: 100, bright: 100, stepped: false });
  const wrapDeg = (x) => ((Math.round(x) % 360) + 360) % 360;
  function cleanRainbow(x) {
    const o = x && typeof x === 'object' && !Array.isArray(x) ? x : {};
    const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
    return {
      level: clamp(Math.round(num(o.level, RB_DEFAULT.level)), 1, RB_LAPS.length),
      dir: RB_DIRS.includes(o.dir) ? o.dir : RB_DEFAULT.dir,
      colours: RB_COLOURS.includes(o.colours) ? o.colours : RB_DEFAULT.colours,
      from: typeof o.from === 'number' && Number.isFinite(o.from) ? wrapDeg(o.from) : RB_DEFAULT.from,
      to: typeof o.to === 'number' && Number.isFinite(o.to) ? (o.to === 360 ? 360 : wrapDeg(o.to)) : RB_DEFAULT.to,
      sat: clamp(Math.round(num(o.sat, RB_DEFAULT.sat)), 40, 150),
      bright: clamp(Math.round(num(o.bright, RB_DEFAULT.bright)), 80, 120),
      stepped: o.stepped === true,
    };
  }
  /** The stretch of the wheel the rainbow walks, as [start, end] in degrees with end above start. */
  function rainbowSpan(rb) {
    if (rb.colours === 'warm') return [345, 415];
    if (rb.colours === 'cool') return [150, 290];
    if (rb.colours === 'range') { const a = rb.from % 360; let b = rb.to % 360; if (b <= a) b += 360; return [a, b]; }
    return [0, 360];
  }
  /** The hue shown ms milliseconds after the rainbow started. */
  function rainbowHue(ms, rb) {
    const lap = RB_LAPS[rb.level - 1] * 1000;
    let p = ((ms % lap) + lap) % lap / lap;
    if (rb.stepped) p = Math.floor(p * 8) / 8;
    const [a, b] = rainbowSpan(rb);
    const full = b - a >= 360;
    let f;
    if (full && rb.dir !== 'bounce') f = rb.dir === 'backward' ? 1 - p : p;
    else { const tri = p < 0.5 ? p * 2 : 2 - p * 2; f = !full && rb.dir === 'backward' ? 1 - tri : tri; }
    return ((a + f * (b - a)) % 360 + 360) % 360;
  }
  /** The colour shown when motion is off. */
  const rainbowRest = (rb) => rainbowSpan(rb)[0] % 360;
  /** Accent variables for one hue, in the same shape as an own colour's, shaped by saturation and brightness. */
  function rainbowVars(h, rb) {
    const s = rb.sat / 100; const br = (rb.bright - 100) / 100;
    const dL = clamp(0.83 + br * 0.45, 0.74, 0.92); const lL = clamp(0.47 - br * 0.3, 0.4, 0.5);
    const dC = clamp(0.13 * s, 0.02, 0.2); const lC = clamp(0.14 * s, 0.03, 0.19);
    const dark = { acc: hexOf(dL, dC, h), acc2: hexOf(dL + 0.01, dC * 0.9, h + 35), acc3: hexOf(dL + 0.02, dC * 0.9, h - 40), orb1: hexOf(0.62, clamp(0.16 * s, 0.04, 0.22), h), orb2: hexOf(0.6, clamp(0.16 * s, 0.04, 0.22), h + 40), orb3: hexOf(0.55, clamp(0.17 * s, 0.04, 0.22), h - 70) };
    const light = { acc: hexOf(lL, lC, h), acc2: hexOf(lL + 0.01, lC * 0.95, h + 35), acc3: hexOf(lL + 0.02, lC * 0.95, h - 40) };
    const css = (o) => Object.entries(o).map(([k, v]) => `--${k}:${v}`).join(';') + `;--acc-rgb:${rgbList(o.acc)}`;
    return { hex: hexOf(0.7, clamp(0.16 * s, 0.03, 0.22), h), dark: css(dark), light: css(light) };
  }
  /** n colours across what the rainbow walks, for the strip in its panel. */
  function rainbowStops(rb, n = 12) {
    const [a, b] = rainbowSpan(rb); const full = b - a >= 360;
    return Array.from({ length: n }, (_, i) => rainbowVars(a + (b - a) * (full ? i / n : i / Math.max(1, n - 1)), rb).hex);
  }

  // ---------------------------------------------------------------- shortcuts
  // The one list behind both the menus' key hints and the keys themselves.
  const SHORTCUTS = [
    { id: 'menu', keys: ['Shift+F10', 'ContextMenu'], label: 'Open the menu of the part in focus' },
    { id: 'search', keys: ['Ctrl+Shift+F', '/'], label: 'Search this website' },
    { id: 'copy', keys: ['Alt+Shift+C'], label: 'Copy the text of the part in focus' },
    { id: 'restyle', keys: ['Alt+Shift+A'], label: 'Restyle the part in focus' },
    { id: 'fold', keys: ['Alt+Shift+H'], label: 'Fold or unfold the panel in focus' },
    { id: 'lock', keys: ['Alt+Shift+L'], label: 'Lock the part in focus' },
    { id: 'info', keys: ['Alt+Shift+I'], label: 'Explain the part in focus' },
    { id: 'a11y', keys: ['Alt+Shift+U'], label: 'Open or close the accessibility menu' },
  ];
  /** Does a key event match one of a shortcut's keys? Letters are read from the key's place, so Alt on a Mac still works. */
  function matches(e, id) {
    const sc = SHORTCUTS.find((s) => s.id === id);
    if (!sc) return false;
    return sc.keys.some((k) => {
      const parts = k.split('+'); const key = parts.pop();
      const want = { ctrl: parts.includes('Ctrl'), shift: parts.includes('Shift'), alt: parts.includes('Alt') };
      if (Boolean(e.ctrlKey || e.metaKey) !== want.ctrl || Boolean(e.altKey) !== want.alt) return false;
      if (key === '/') return e.key === '/';
      if (Boolean(e.shiftKey) !== want.shift) return false;
      if (/^[A-Z]$/.test(key)) return e.code === 'Key' + key || String(e.key).toUpperCase() === key;
      return e.key === key;
    });
  }
  const keysOf = (id) => SHORTCUTS.find((s) => s.id === id)?.keys[0] || '';

  // ---------------------------------------------------------------- saved looks
  // What a restyled part may change. Every value is read strictly, so a saved look can never carry
  // anything but these properties into the page's styles.
  const LOOK = {
    color: { label: 'Text colour', kind: 'colour' }, fill: { label: 'Fill colour', kind: 'colour' }, edge: { label: 'Edge colour', kind: 'colour' },
    radius: { label: 'Corners', kind: 'num', min: 0, max: 48, unit: 'px' }, size: { label: 'Text size', kind: 'num', min: 70, max: 200, unit: '%' },
    opacity: { label: 'See-through', kind: 'num', min: 30, max: 100, unit: '%' }, weight: { label: 'Weight', kind: 'pick', values: ['400', '600', '800'] },
    shadow: { label: 'Shadow', kind: 'pick', values: ['none', 'soft', 'glow'] }, motion: { label: 'Motion', kind: 'pick', values: ['still', 'gentle', 'dramatic'] },
  };
  // A part's place on a page: ids and tag:nth-of-type steps only, joined by '>'.
  const SEL = /^(?:#[A-Za-z][\w-]{0,60}|[a-z][a-z0-9]{0,15}:nth-of-type\(\d{1,4}\))(?:>(?:#[A-Za-z][\w-]{0,60}|[a-z][a-z0-9]{0,15}:nth-of-type\(\d{1,4}\))){0,40}$/;
  const PAGE = /^[a-z0-9][a-z0-9-]{0,60}(?:\/[a-z0-9][a-z0-9-]{0,60}){0,3}\.html$/;
  const validKey = (k) => { if (typeof k !== 'string') return false; const at = k.indexOf('|'); return at > 0 && PAGE.test(k.slice(0, at)) && SEL.test(k.slice(at + 1)); };
  function cleanLook(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    const out = {};
    for (const [k, spec] of Object.entries(LOOK)) {
      const v = o[k];
      if (v === undefined || v === null || v === '') continue;
      if (spec.kind === 'colour') { const c = parse(v); if (c) out[k] = hex(c); }
      else if (spec.kind === 'num') { const n = Number(v); if (Number.isFinite(n)) out[k] = Math.round(clamp(n, spec.min, spec.max)); }
      else if (spec.values.includes(String(v))) out[k] = String(v);
    }
    return Object.keys(out).length ? out : null;
  }
  const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 80) || 'A part of the page';
  /** Reads a saved { parts: { key: { name, look } } } strictly; anything else is dropped. */
  function cleanLooks(o) {
    const parts = {};
    for (const [k, v] of Object.entries(o && typeof o === 'object' && o.parts && typeof o.parts === 'object' ? o.parts : {})) {
      if (!validKey(k) || !v || typeof v !== 'object') continue;
      const look = cleanLook(v.look);
      if (look) parts[k] = { name: cleanName(v.name), look };
    }
    return { parts };
  }
  /** The style rules for one saved look. The selector and every value have been read strictly. */
  function cssFor(sel, look) {
    if (!SEL.test(sel)) return '';
    const L = cleanLook(look);
    if (!L) return '';
    const d = [];
    if (L.color) d.push(`color:${L.color}`);
    if (L.fill) d.push(`background:${L.fill}`);
    if (L.edge) d.push(`border:2px solid ${L.edge}`);
    if (L.radius !== undefined) d.push(`border-radius:${L.radius}px`);
    if (L.size !== undefined) d.push(`font-size:${L.size}%`);
    if (L.opacity !== undefined) d.push(`opacity:${L.opacity / 100}`);
    if (L.weight) d.push(`font-weight:${L.weight}`);
    if (L.shadow === 'none') d.push('box-shadow:none');
    if (L.shadow === 'soft') d.push('box-shadow:0 18px 40px -18px rgba(0,0,0,.55)');
    if (L.shadow === 'glow') d.push(`box-shadow:0 0 0 2px ${L.edge || L.fill || 'var(--acc)'},0 0 34px -4px ${L.fill || L.color || 'var(--acc)'}`);
    let css = d.length ? `${sel}{${d.map((x) => x + ' !important').join(';')}}` : '';
    if (L.motion === 'still') css += `${sel},${sel} *{animation:none !important;transition:none !important}`;
    if (L.motion === 'gentle') css += `html[data-motion=full] ${sel}{transition:transform .35s var(--spring),box-shadow .35s !important}html[data-motion=full] ${sel}:hover{transform:translateY(-3px) !important}`;
    if (L.motion === 'dramatic') css += `html[data-motion=full] ${sel}{animation:look-drama 2.6s var(--ease) infinite !important;transition:transform .45s var(--spring) !important}html[data-motion=full] ${sel}:hover{transform:translateY(-6px) scale(1.04) rotate(-.6deg) !important}`;
    return css;
  }
  /** Saved folds: { parts: { key: { name } } }. */
  function cleanFolds(o) {
    const parts = {};
    for (const [k, v] of Object.entries(o && typeof o === 'object' && o.parts && typeof o.parts === 'object' ? o.parts : {})) if (validKey(k)) parts[k] = { name: cleanName(v && v.name) };
    return { parts };
  }
  const LOGOS = [['wheel', 'Wheel'], ['ring', 'Ring'], ['drop', 'Drop'], ['spark', 'Spark'], ['letters', 'Letters'], ['own', 'Your picture']];
  /** A saved logo choice; a picture of your own must be a small PNG, JPEG or WebP data address. */
  function cleanLogo(o) {
    if (!o || typeof o !== 'object') return { kind: 'wheel' };
    const kind = LOGOS.some(([k]) => k === o.kind) ? o.kind : 'wheel';
    if (kind !== 'own') return { kind };
    const img = typeof o.img === 'string' && o.img.length <= 60000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(o.img) ? o.img : '';
    return img ? { kind, img } : { kind: 'wheel' };
  }

  // ---------------------------------------------------------------- locks
  const subtle = () => (globalThis.crypto && globalThis.crypto.subtle) || null;
  const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const b64 = (bytes) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  function base32(bytes) { let bits = 0; let v = 0; let out = ''; for (const b of bytes) { v = (v << 8) | b; bits += 8; while (bits >= 5) { out += B32[(v >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) out += B32[(v << (5 - bits)) & 31]; return out; }
  function unbase32(text) { const t = String(text).toUpperCase().replace(/[\s=-]/g, ''); let bits = 0; let v = 0; const out = []; for (const ch of t) { const n = B32.indexOf(ch); if (n < 0) throw new Error(`${ch} is not a base32 character.`); v = (v << 5) | n; bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Uint8Array.from(out); }
  const randomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));
  const ITER = 150000;
  async function stretch(secret, salt, iterations = ITER) {
    const s = subtle(); if (!s) throw new Error('This browser cannot make or check a lock here.');
    const key = await s.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveBits']);
    return b64(new Uint8Array(await s.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations }, key, 256)));
  }
  async function hotp(secretBytes, counter, digits = 6) {
    const s = subtle(); if (!s) throw new Error('This browser cannot check a one-time code here.');
    const msg = new Uint8Array(8); let c = counter; for (let i = 7; i >= 0; i--) { msg[i] = c & 255; c = Math.floor(c / 256); }
    const key = await s.importKey('raw', secretBytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
    const mac = new Uint8Array(await s.sign('HMAC', key, msg));
    const at = mac[mac.length - 1] & 15;
    const bin = (mac[at] & 127) * 16777216 + (mac[at + 1] << 16) + (mac[at + 2] << 8) + mac[at + 3];
    return String(bin % 10 ** digits).padStart(digits, '0');
  }
  const totp = (secretBytes, unixSeconds, digits = 6, period = 30) => hotp(secretBytes, Math.floor(unixSeconds / period), digits);
  const KINDS = { pin: 'PIN', password: 'Password', otp: 'One-time code' };
  /** Checks one answer for a new lock and returns the problem, or ''. */
  function checkNew(kind, value, again) {
    if (kind === 'pin') { if (!/^\d{4,8}$/.test(value)) return 'A PIN is 4 to 8 digits.'; if (value !== again) return 'The two PINs do not match.'; }
    if (kind === 'password') { if (String(value).length < 6) return 'A password is at least 6 characters.'; if (value !== again) return 'The two passwords do not match.'; }
    return '';
  }
  /** A new lock. answers: { pin?, password?, otp?: base32 secret }. Each check value is salted and stretched. */
  async function makeLock(name, answers) {
    const methods = [];
    for (const kind of ['pin', 'password']) {
      if (answers[kind] === undefined) continue;
      const salt = b64(randomBytes(16));
      methods.push({ kind, salt, hash: await stretch(answers[kind], salt) });
    }
    if (answers.otp) { unbase32(answers.otp); methods.push({ kind: 'otp', secret: String(answers.otp).toUpperCase().replace(/[\s=]/g, ''), digits: 6, period: 30 }); }
    if (!methods.length) throw new Error('Choose at least one way to unlock.');
    return { name: cleanName(name), at: Date.now(), methods };
  }
  /** Every chosen way must be answered. Returns { ok, wrong: [kind] }. A one-time code may be one step early or late. */
  async function openLock(lock, answers, unixSeconds = Date.now() / 1000) {
    const wrong = [];
    for (const m of lock.methods) {
      const given = String(answers[m.kind] ?? '');
      let ok = false;
      if (m.kind === 'otp') {
        const code = given.replace(/\s/g, '');
        if (/^\d{6}$/.test(code)) { const key = unbase32(m.secret); for (const step of [0, -1, 1]) if ((await totp(key, unixSeconds + step * m.period, m.digits, m.period)) === code) ok = true; }
      } else if (given) ok = (await stretch(given, m.salt)) === m.hash;
      if (!ok) wrong.push(m.kind);
    }
    return { ok: !wrong.length, wrong };
  }
  /** Saved locks read strictly. */
  function cleanLocks(o) {
    const parts = {};
    for (const [k, v] of Object.entries(o && typeof o === 'object' && o.parts && typeof o.parts === 'object' ? o.parts : {})) {
      if (!validKey(k) || !v || !Array.isArray(v.methods)) continue;
      const methods = v.methods.filter((m) => m && ((m.kind === 'pin' || m.kind === 'password') ? typeof m.salt === 'string' && typeof m.hash === 'string' : m.kind === 'otp' && typeof m.secret === 'string' && /^[A-Z2-7]{16,}$/.test(m.secret)))
        .map((m) => (m.kind === 'otp' ? { kind: 'otp', secret: m.secret, digits: 6, period: 30 } : { kind: m.kind, salt: m.salt, hash: m.hash }));
      if (methods.length) parts[k] = { name: cleanName(v.name), at: Number.isFinite(v.at) ? v.at : 0, methods };
    }
    return { parts };
  }
  /** A lock as it may be shown or listed: the kinds only, never a check value or secret. */
  const publicLock = (l) => ({ name: l.name, at: l.at, kinds: l.methods.map((m) => m.kind) });
  const otpAddress = (secret, label) => `otpauth://totp/${encodeURIComponent('Bambu Studio Glass website:' + label)}?secret=${secret}&issuer=${encodeURIComponent('Bambu Studio Glass website')}&digits=6&period=30`;


  // ---------------------------------------------------------------- page tabs
  // A strip of the pages opened on this website, like tabs in a browser: pinned tabs first,
  // then the rest, with each group's tabs kept side by side. The record is
  // { on, dock, tabs: [{ u, t, nav, pin, g, at }], groups: [{ id, name, c, shut }] }.
  const DOCKS = ['top', 'bottom', 'left', 'right'];
  const GROUP_COLORS = ['green', 'violet', 'teal', 'red', 'amber', 'blue'];
  const TAB_PAGE = /^[a-z0-9][a-z0-9-]*(\/[a-z0-9][a-z0-9-]*)*\.html$/;
  const TAB_MAX = 12;
  const cleanText = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '');
  /** Puts pinned tabs first and each group's tabs side by side, keeping every other order. Drops empty groups. */
  function normTabs(rec) {
    const tabs = rec.tabs.map((t) => (t.pin ? Object.assign({}, t, { g: null }) : t));
    const pinned = tabs.filter((t) => t.pin);
    const rest = tabs.filter((t) => !t.pin);
    const out = [];
    const done = new Set();
    for (const t of rest) {
      if (!t.g) { out.push(t); continue; }
      if (done.has(t.g)) continue;
      done.add(t.g);
      for (const m of rest) if (m.g === t.g) out.push(m);
    }
    const used = new Set(out.map((t) => t.g).filter(Boolean));
    return Object.assign({}, rec, { tabs: [...pinned, ...out], groups: rec.groups.filter((g) => used.has(g.id)) });
  }
  /** The strict reader for a stored tabs record: anything it cannot use is left out. */
  function cleanTabs(raw) {
    const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const groups = [];
    for (const g of Array.isArray(r.groups) ? r.groups.slice(0, 12) : []) {
      if (!g || typeof g.id !== 'string' || !/^g[0-9a-z]{1,10}$/.test(g.id) || groups.some((x) => x.id === g.id)) continue;
      groups.push({ id: g.id, name: cleanText(g.name, 24) || 'Group', c: GROUP_COLORS.includes(g.c) ? g.c : GROUP_COLORS[groups.length % GROUP_COLORS.length], shut: g.shut === true });
    }
    const ids = new Set(groups.map((g) => g.id));
    const tabs = [];
    for (const t of Array.isArray(r.tabs) ? r.tabs.slice(0, 40) : []) {
      if (!t || typeof t.u !== 'string' || !TAB_PAGE.test(t.u) || tabs.some((x) => x.u === t.u)) continue;
      const nav = typeof t.nav === 'string' && TAB_PAGE.test(t.nav) ? t.nav : '';
      tabs.push({ u: t.u, t: cleanText(t.t, 80) || t.u, nav, pin: t.pin === true, g: typeof t.g === 'string' && ids.has(t.g) ? t.g : null, at: Number.isFinite(t.at) ? t.at : 0 });
    }
    return normTabs({ on: r.on !== false, dock: DOCKS.includes(r.dock) ? r.dock : 'top', tabs: tabs.slice(0, 24), groups });
  }
  /** Opens a page in a tab: an open tab is brought forward, a new one goes right after the tab it was opened from. */
  function visitTab(rec, u, info = {}, now = Date.now(), from = '', max = TAB_MAX) {
    if (!TAB_PAGE.test(u)) return rec;
    let tabs = rec.tabs.map((t) => Object.assign({}, t));
    const have = tabs.find((t) => t.u === u);
    if (have) { have.at = now; if (info.t) have.t = cleanText(info.t, 80); if (info.nav && TAB_PAGE.test(info.nav)) have.nav = info.nav; }
    else {
      const tab = { u, t: cleanText(info.t, 80) || u, nav: info.nav && TAB_PAGE.test(info.nav) ? info.nav : '', pin: false, g: null, at: now };
      const at = tabs.findIndex((t) => t.u === from);
      if (at < 0) tabs.push(tab); else tabs.splice(at + 1, 0, tab);
    }
    // The tabs opened longest ago close first; pinned tabs and this page stay.
    while (tabs.filter((t) => !t.pin).length > max) {
      const old = tabs.filter((t) => !t.pin && t.u !== u).sort((a, b) => a.at - b.at)[0];
      if (!old) break;
      tabs = tabs.filter((t) => t !== old);
    }
    return normTabs(Object.assign({}, rec, { tabs }));
  }
  const findTab = (rec, u) => rec.tabs.findIndex((t) => t.u === u);
  /** Moves a tab one place. A grouped tab at its group's edge leaves the group; a tab next to a group moves past all of it. */
  function moveTab(rec, u, dir) {
    const tabs = rec.tabs.map((t) => Object.assign({}, t));
    const i = findTab({ tabs }, u);
    if (i < 0) return rec;
    const t = tabs[i];
    const n = tabs[i + dir];
    if (!n || n.pin !== t.pin) return rec;
    if (t.g) {
      if (n.g === t.g) { tabs[i] = n; tabs[i + dir] = t; } else t.g = null;
    } else if (!n.g) { tabs[i] = n; tabs[i + dir] = t; }
    else {
      tabs.splice(i, 1);
      const idx = tabs.map((x, k) => (x.g === n.g ? k : -1)).filter((k) => k >= 0);
      tabs.splice(dir < 0 ? idx[0] : idx[idx.length - 1] + 1, 0, t);
    }
    return normTabs(Object.assign({}, rec, { tabs }));
  }
  /** Drops a dragged tab before (or after) another one, taking that tab's pin and group. */
  function dropTab(rec, u, onto, after = false) {
    if (u === onto) return rec;
    const tabs = rec.tabs.map((t) => Object.assign({}, t));
    const i = findTab({ tabs }, u);
    if (i < 0 || findTab({ tabs }, onto) < 0) return rec;
    const [t] = tabs.splice(i, 1);
    const j = findTab({ tabs }, onto);
    const target = tabs[j];
    t.pin = target.pin;
    t.g = target.pin ? null : target.g;
    tabs.splice(after ? j + 1 : j, 0, t);
    return normTabs(Object.assign({}, rec, { tabs }));
  }
  function pinTab(rec, u, on) {
    const tabs = rec.tabs.map((t) => (t.u === u ? Object.assign({}, t, { pin: Boolean(on), g: on ? null : t.g }) : t));
    // a tab that is pinned goes to the end of the pinned ones; one unpinned goes to the start of the rest
    const t = tabs.find((x) => x.u === u);
    if (!t) return rec;
    const others = tabs.filter((x) => x !== t);
    const cut = others.filter((x) => x.pin).length;
    others.splice(cut, 0, t);
    return normTabs(Object.assign({}, rec, { tabs: others }));
  }
  /** Puts a tab in a group: an existing one (by id) or a new one when id is empty. Returns the record and the group's id. */
  function groupTab(rec, u, id = '', name = '') {
    const tabs = rec.tabs.map((t) => Object.assign({}, t));
    const t = tabs.find((x) => x.u === u);
    if (!t) return { rec, id: '' };
    let groups = rec.groups.slice();
    if (!id || !groups.some((g) => g.id === id)) {
      let n = groups.length + 1;
      while (groups.some((g) => g.id === 'g' + n.toString(36))) n += 1;
      id = 'g' + n.toString(36);
      const used = new Set(groups.map((g) => g.c));
      groups = [...groups, { id, name: cleanText(name, 24) || `Group ${n}`, c: GROUP_COLORS.find((c) => !used.has(c)) || GROUP_COLORS[n % GROUP_COLORS.length], shut: false }];
    }
    t.pin = false;
    t.g = id;
    // join at the end of the group
    const pos = tabs.indexOf(t);
    const rest = tabs.filter((x) => x !== t);
    const last = rest.map((x, k) => (x.g === id ? k : -1)).filter((k) => k >= 0).pop();
    rest.splice(last === undefined ? Math.min(pos, rest.length) : last + 1, 0, t);
    return { rec: normTabs(Object.assign({}, rec, { tabs: rest, groups })), id };
  }
  const ungroupTab = (rec, u) => normTabs(Object.assign({}, rec, { tabs: rec.tabs.map((t) => (t.u === u ? Object.assign({}, t, { g: null }) : t)) }));
  const setGroup = (rec, id, patch) => normTabs(Object.assign({}, rec, { groups: rec.groups.map((g) => (g.id === id ? Object.assign({}, g, { name: patch.name !== undefined ? (cleanText(patch.name, 24) || g.name) : g.name, c: GROUP_COLORS.includes(patch.c) ? patch.c : g.c, shut: patch.shut !== undefined ? Boolean(patch.shut) : g.shut }) : g)) }));
  const ungroupAll = (rec, id) => normTabs(Object.assign({}, rec, { tabs: rec.tabs.map((t) => (t.g === id ? Object.assign({}, t, { g: null }) : t)) }));
  /** Closes tabs. When the page being looked at closes, next names the page to open instead: the tab to its right, else to its left. */
  function closeTabs(rec, list, here) {
    const gone = new Set(list);
    const i = findTab(rec, here);
    let next = '';
    if (gone.has(here)) {
      for (let k = i + 1; k < rec.tabs.length && !next; k += 1) if (!gone.has(rec.tabs[k].u)) next = rec.tabs[k].u;
      for (let k = i - 1; k >= 0 && !next; k -= 1) if (!gone.has(rec.tabs[k].u)) next = rec.tabs[k].u;
    }
    return { rec: normTabs(Object.assign({}, rec, { tabs: rec.tabs.filter((t) => !gone.has(t.u)) })), next };
  }

  (typeof window !== 'undefined' ? window : globalThis).BSG_CTRL_CORE = Object.freeze({
    NAMES, FORMATS, parse, format, hex, contrast, toOklch, fromOklch, rgbToHsv, hsvToRgb, rgbToHsl, accentVars,
    RB_LAPS, RB_DEFAULT, cleanRainbow, rainbowSpan, rainbowHue, rainbowRest, rainbowVars, rainbowStops,
    SHORTCUTS, matches, keysOf,
    LOOK, SEL, validKey, cleanLook, cleanLooks, cssFor, cleanFolds, cleanName, LOGOS, cleanLogo,
    KINDS, base32, unbase32, randomBytes, totp, checkNew, makeLock, openLock, cleanLocks, publicLock, otpAddress,
    DOCKS, GROUP_COLORS, TAB_MAX, normTabs, cleanTabs, visitTab, moveTab, dropTab, pinTab, groupTab, ungroupTab, setGroup, ungroupAll, closeTabs,
  });
})();
