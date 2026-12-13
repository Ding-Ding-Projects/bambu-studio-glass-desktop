// Drawing on pictures: pens, shapes, the eraser and SVG export, with no page code, so it can be tested in Node.
// Copied from the website's site/src/draw-core.js so the desktop app and the website draw the same strokes.
// A stroke is { id, pen, color, width, opacity, pts: [[x, y, pressure, ms]], label }. Shapes keep two points.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgDraw = factory();
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  // key, name, tip, width multiplier, kind
  const PENS = [
    { id: 'ballpoint', name: 'Ballpoint', key: '1', tip: 'Even width at any speed', mult: 1 },
    { id: 'fountain', name: 'Fountain', key: '2', tip: 'Thins when you draw fast', mult: 1.3 },
    { id: 'marker', name: 'Marker', key: '3', tip: 'Wide, flat tip', mult: 2.6 },
    { id: 'highlighter', name: 'Highlighter', key: '4', tip: 'See-through, stays under the other strokes', mult: 3.4 },
    { id: 'pencil', name: 'Pencil', key: '5', tip: 'Grainy, lighter at the edges', mult: 0.9 },
    { id: 'brush', name: 'Brush', key: '6', tip: 'Tapers at both ends', mult: 1.8 },
    { id: 'neon', name: 'Neon', key: '7', tip: 'Bright line with a glow', mult: 1.1 },
    { id: 'line', name: 'Line', key: 'L', tip: 'A straight line from where you press to where you let go', mult: 1, shape: true },
    { id: 'arrow', name: 'Arrow', key: 'A', tip: 'A straight arrow, pointing where you let go', mult: 1, shape: true },
    { id: 'box', name: 'Box', key: 'B', tip: 'A rectangle from corner to corner', mult: 1, shape: true },
    { id: 'ring', name: 'Ring', key: 'O', tip: 'An ellipse inside the box you drag', mult: 1, shape: true },
    { id: 'eraser', name: 'Eraser', key: 'E', tip: 'Erases only the part you touch', mult: 3 },
  ];
  const PEN = Object.fromEntries(PENS.map((p) => [p.id, p]));
  const COLOURS = [['Signal red', '#ff5a5f'], ['Amber', '#ffb020'], ['Lime', '#7bd88f'], ['Sky', '#4fb3ff'], ['Violet', '#b18cff'], ['White', '#f3f4f9'], ['Ink black', '#16181f']];

  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  /** With Shift lock, a freehand stroke keeps its first and last point only, snapped to 15 degree steps. */
  function straighten(pts) {
    if (pts.length < 2) return pts.slice();
    const a = pts[0], b = pts[pts.length - 1];
    const len = dist(a, b);
    const step = Math.PI / 12;
    const ang = Math.round(Math.atan2(b[1] - a[1], b[0] - a[0]) / step) * step;
    return [a, [a[0] + Math.cos(ang) * len, a[1] + Math.sin(ang) * len, b[2], b[3]]];
  }

  /** The width at each point of a freehand stroke. */
  function widths(s) {
    const pen = PEN[s.pen] || PEN.ballpoint;
    const base = Math.max(0.5, s.width * pen.mult);
    const n = s.pts.length;
    return s.pts.map((p, i) => {
      const pressure = p[2] > 0 && p[2] !== 0.5 ? 0.55 + p[2] * 0.9 : 1;
      let w = base * (s.pen === 'pencil' || s.pen === 'fountain' || s.pen === 'brush' ? pressure : 1);
      if (s.pen === 'fountain' && i > 0) {
        const prev = s.pts[i - 1];
        const ms = Math.max(1, (p[3] || 0) - (prev[3] || 0));
        const speed = dist(p, prev) / ms; // pixels per millisecond
        w *= clamp(1.25 - speed * 0.35, 0.35, 1.25);
      }
      if (s.pen === 'brush' && n > 2) {
        const t = i / (n - 1);
        w *= clamp(Math.min(t, 1 - t) * 4, 0.15, 1);
      }
      return w;
    });
  }

  /** Points of a shape stroke, as an outline to draw: { closed, pts, head }. */
  function shapePath(s) {
    const [a, b] = [s.pts[0], s.pts[s.pts.length - 1]];
    if (s.pen === 'box') return { closed: true, pts: [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]] };
    if (s.pen === 'ring') {
      const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, rx = Math.abs(b[0] - a[0]) / 2, ry = Math.abs(b[1] - a[1]) / 2;
      const pts = [];
      for (let i = 0; i < 64; i++) { const t = (i / 64) * Math.PI * 2; pts.push([cx + Math.cos(t) * rx, cy + Math.sin(t) * ry]); }
      return { closed: true, pts };
    }
    const out = { closed: false, pts: [[a[0], a[1]], [b[0], b[1]]] };
    if (s.pen === 'arrow' && dist(a, b) > 1) {
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const len = Math.min(dist(a, b) * 0.4, 14 + s.width * 3);
      out.head = [[b[0] - Math.cos(ang - 0.45) * len, b[1] - Math.sin(ang - 0.45) * len], [b[0], b[1]], [b[0] - Math.cos(ang + 0.45) * len, b[1] - Math.sin(ang + 0.45) * len]];
    }
    return out;
  }

  /** How a stroke is drawn: a list of layers, each { alpha, blend, glow, cap, parts: [{ pts, w, closed }] }.
   *  The canvas and the SVG export both draw from this, so they match. */
  function layers(s) {
    const pen = PEN[s.pen] || PEN.ballpoint;
    const alpha = clamp(s.opacity, 0.05, 1);
    if (pen.shape) {
      const g = shapePath(s);
      const parts = [{ pts: g.pts, w: s.width, closed: g.closed }];
      if (g.head) parts.push({ pts: g.head, w: s.width, closed: false });
      return [{ alpha, blend: 'normal', cap: 'round', parts }];
    }
    const ws = widths(s);
    const pts = s.pts.map((p) => [p[0], p[1]]);
    if (pts.length === 1) pts.push([pts[0][0] + 0.01, pts[0][1]]), ws.push(ws[0]);
    const even = s.pen === 'ballpoint' || s.pen === 'marker' || s.pen === 'highlighter' || s.pen === 'neon';
    // variable width is drawn as short pieces, each with the width at its start
    const pieces = even ? [{ pts, w: ws[0] }] : pts.slice(1).map((p, i) => ({ pts: [pts[i], p], w: (ws[i] + ws[i + 1]) / 2 }));
    if (s.pen === 'highlighter') return [{ alpha: Math.min(alpha, 0.45), blend: 'multiply', cap: 'butt', parts: pieces }];
    if (s.pen === 'marker') return [{ alpha: alpha * 0.92, blend: 'normal', cap: 'square', parts: pieces }];
    if (s.pen === 'neon') return [
      { alpha: alpha * 0.55, blend: 'normal', cap: 'round', glow: ws[0] * 1.6, parts: [{ pts, w: ws[0] * 1.8 }] },
      { alpha, blend: 'normal', cap: 'round', parts: [{ pts, w: ws[0] }] },
      { alpha: alpha * 0.9, blend: 'normal', cap: 'round', white: true, parts: [{ pts, w: Math.max(0.6, ws[0] * 0.35) }] },
    ];
    if (s.pen === 'pencil') {
      // a few thin passes, each nudged by a fixed pattern, so it looks grainy and redraws the same every time
      const passes = [];
      for (let k = 0; k < 3; k++) {
        const off = (i) => ((((i * 7919 + k * 104729 + s.id * 31) % 97) / 97) - 0.5) * ws[0] * 0.6;
        passes.push({ alpha: alpha * (k === 0 ? 0.75 : 0.35), blend: 'normal', cap: 'round', parts: pts.slice(1).map((p, i) => ({ pts: [[pts[i][0] + off(i), pts[i][1] + off(i + 1)], [p[0] + off(i + 1), p[1] + off(i + 2)]], w: ws[i] * (k === 0 ? 0.7 : 0.45) })) });
      }
      return passes;
    }
    return [{ alpha, blend: 'normal', cap: 'round', parts: pieces }];
  }

  /** Strokes after the eraser touched (x, y) with radius r: freehand strokes lose only the touched points
   *  and split in two where they are cut; a shape it touches is removed whole. */
  function erase(strokes, x, y, r, nextId) {
    let changed = false;
    const out = [];
    const near = (p) => Math.hypot(p[0] - x, p[1] - y) <= r;
    const nearSeg = (a, b) => {
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const l2 = dx * dx + dy * dy;
      const t = l2 ? clamp(((x - a[0]) * dx + (y - a[1]) * dy) / l2, 0, 1) : 0;
      return Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y) <= r;
    };
    for (const s of strokes) {
      const pen = PEN[s.pen] || PEN.ballpoint;
      if (pen.shape) {
        const g = shapePath(s);
        const segs = g.pts.map((p, i) => [p, g.pts[(i + 1) % g.pts.length]]).slice(0, g.closed ? undefined : -1).concat(g.head ? [[g.head[0], g.head[1]], [g.head[1], g.head[2]]] : []);
        if (segs.some(([a, b]) => nearSeg(a, b))) { changed = true; continue; }
        out.push(s);
        continue;
      }
      if (!s.pts.some(near) && !s.pts.slice(1).some((p, i) => nearSeg(s.pts[i], p))) { out.push(s); continue; }
      changed = true;
      let run = [];
      const runs = [];
      for (const p of s.pts) {
        if (near(p)) { if (run.length) runs.push(run); run = []; } else run.push(p);
      }
      if (run.length) runs.push(run);
      const base = String(s.label || '').replace(/, piece \d+$/, '');
      runs.filter((r2) => r2.length > 1).forEach((r2, i) => {
        let label = s.label;
        if (i > 0) {
          const taken = new Set(strokes.concat(out).map((t) => t.label));
          let n = 2;
          while (taken.has(`${base}, piece ${n}`)) n++;
          label = `${base}, piece ${n}`;
        }
        out.push(Object.assign({}, s, { pts: r2, id: i === 0 ? s.id : nextId(), label }));
      });
    }
    return changed ? out : strokes;
  }

  /** Highlighters first, so they stay under the other strokes, otherwise in drawing order. */
  const order = (strokes) => strokes.filter((s) => s.pen === 'highlighter').concat(strokes.filter((s) => s.pen !== 'highlighter'));

  const num = (v) => String(Math.round(v * 100) / 100);
  const pathOf = (pts, closed) => 'M' + pts.map((p) => num(p[0]) + ' ' + num(p[1])).join('L') + (closed ? 'Z' : '');
  const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

  /** The picture and its strokes as one SVG document. picture is { href, w, h } or null for a blank board. */
  function toSvg(strokes, w, h, picture, background) {
    const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`];
    let glows = 0;
    const defs = [];
    const body = [];
    if (picture) body.push(`<image href="${escAttr(picture.href)}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none"/>`);
    else body.push(`<rect width="${w}" height="${h}" fill="${escAttr(background || '#ffffff')}"/>`);
    for (const s of order(strokes)) {
      const g = [`<g data-label="${escAttr(s.label || '')}">`];
      for (const L of layers(s)) {
        let filter = '';
        if (L.glow) { glows++; defs.push(`<filter id="glow${glows}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${num(L.glow)}"/></filter>`); filter = ` filter="url(#glow${glows})"`; }
        const colour = L.white ? '#ffffff' : s.color;
        const blend = L.blend === 'multiply' ? ' style="mix-blend-mode:multiply"' : '';
        const cap = L.cap === 'butt' ? 'butt' : L.cap === 'square' ? 'square' : 'round';
        g.push(`<g opacity="${num(L.alpha)}" stroke="${escAttr(colour)}" fill="none" stroke-linecap="${cap}" stroke-linejoin="round"${filter}${blend}>` +
          L.parts.map((p) => `<path d="${pathOf(p.pts, p.closed)}" stroke-width="${num(p.w)}"/>`).join('') + '</g>');
      }
      g.push('</g>');
      body.push(g.join(''));
    }
    if (defs.length) out.push('<defs>' + defs.join('') + '</defs>');
    out.push(...body, '</svg>');
    return out.join('\n') + '\n';
  }

  /** A name for a new stroke, from its pen and how many of that pen there are. */
  function labelFor(strokes, pen) {
    const name = (PEN[pen] || PEN.ballpoint).name;
    const n = strokes.filter((s) => s.pen === pen).length + 1;
    return `${name} ${n}`;
  }

  return { PENS, PEN, COLOURS, straighten, widths, shapePath, layers, erase, order, toSvg, labelFor };
});
