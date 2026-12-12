// SPDX-License-Identifier: AGPL-3.0-only
// The Text tool's rules: text drawn by the window in a font, traced into outlines (letters with
// their holes, as in "o" and "B") and raised into a solid of a chosen depth, standing on the
// plate as its own object, like Bambu Studio's Text tool. The window draws the letters; this
// file turns the drawing into a closed mesh. Shared by the window (window.BsgText) and the tests.
'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./cut.js'));
  else root.BsgText = factory(root.BsgCut);
})(typeof self !== 'undefined' ? self : this, function (Cut) {
  const MAX_CHARS = 60;
  const LIMITS = { size: [2, 200], depth: [0.2, 50] };
  const FONTS = ['Inter', 'Manrope', 'sans-serif', 'serif', 'monospace'];

  const clamp = (v, [lo, hi], fallback) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback; };
  // The settings of a text object, checked.
  function clean(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const text = String(r.text == null ? '' : r.text).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, MAX_CHARS);
    return {
      text,
      font: FONTS.includes(r.font) ? r.font : FONTS[0],
      size: clamp(r.size, LIMITS.size, 10),
      depth: clamp(r.depth, LIMITS.depth, 2),
      bold: !!r.bold,
      italic: !!r.italic,
    };
  }

  // ---------- Tracing ----------
  // alpha: one value from 0 to 255 for each pixel, w by h, rows top first. Returns closed loops of
  // [x, y] in pixels (y up, so the text reads the right way round from above).
  function trace(alpha, w, h, threshold = 128) {
    // Samples outside the picture count as empty, so every outline closes.
    const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : alpha[y * w + x]);
    const pts = new Map();
    const point = (key, x, y) => { if (!pts.has(key)) pts.set(key, [x, h - y]); return key; };
    // Where the outline crosses the edge between two samples, by how full each one is.
    const across = (x1, y1, x2, y2) => {
      const a = at(x1, y1), b = at(x2, y2);
      const t = a === b ? 0.5 : (threshold - a) / (b - a);
      const key = x1 === x2 ? `v${x1},${Math.min(y1, y2)}` : `h${Math.min(x1, x2)},${y1}`;
      return point(key, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t);
    };
    const links = new Map();
    const link = (a, b) => {
      if (!links.has(a)) links.set(a, []);
      if (!links.has(b)) links.set(b, []);
      links.get(a).push(b); links.get(b).push(a);
    };
    for (let y = -1; y < h; y++) for (let x = -1; x < w; x++) {
      const tl = at(x, y) >= threshold, tr = at(x + 1, y) >= threshold, br = at(x + 1, y + 1) >= threshold, bl = at(x, y + 1) >= threshold;
      const c = (tl ? 8 : 0) | (tr ? 4 : 0) | (br ? 2 : 0) | (bl ? 1 : 0);
      if (c === 0 || c === 15) continue;
      const T = () => across(x, y, x + 1, y), R = () => across(x + 1, y, x + 1, y + 1);
      const B = () => across(x, y + 1, x + 1, y + 1), L = () => across(x, y, x, y + 1);
      const mid = (at(x, y) + at(x + 1, y) + at(x + 1, y + 1) + at(x, y + 1)) / 4 >= threshold;
      switch (c) {
        case 1: case 14: link(L(), B()); break;
        case 2: case 13: link(B(), R()); break;
        case 3: case 12: link(L(), R()); break;
        case 4: case 11: link(T(), R()); break;
        case 6: case 9: link(T(), B()); break;
        case 7: case 8: link(L(), T()); break;
        // Two opposite corners full: the middle of the cell says whether they join.
        case 5: if (mid) { link(L(), T()); link(B(), R()); } else { link(L(), B()); link(T(), R()); } break;
        case 10: if (mid) { link(L(), B()); link(T(), R()); } else { link(L(), T()); link(B(), R()); } break;
        default: break;
      }
    }
    const loops = [];
    const used = new Set();
    for (const start of links.keys()) {
      if (used.has(start)) continue;
      const loop = [];
      let prev = null, cur = start;
      while (cur && !used.has(cur)) {
        used.add(cur);
        loop.push(pts.get(cur));
        const next = links.get(cur).find((k) => k !== prev && !used.has(k));
        prev = cur; cur = next;
      }
      if (loop.length >= 3) loops.push(loop);
    }
    return loops;
  }

  // Fewer points on a closed loop: drops points closer than tol to the line through their neighbours.
  function simplify(loop, tol) {
    if (loop.length <= 8) return loop;
    const dp = (pts) => {
      if (pts.length < 3) return pts;
      const [a, b] = [pts[0], pts[pts.length - 1]];
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1e-12;
      let far = -1, best = 0;
      for (let i = 1; i < pts.length - 1; i++) {
        const d = Math.abs(dy * (pts[i][0] - a[0]) - dx * (pts[i][1] - a[1])) / len;
        if (d > best) { best = d; far = i; }
      }
      if (best <= tol) return [a, b];
      return [...dp(pts.slice(0, far + 1)).slice(0, -1), ...dp(pts.slice(far))];
    };
    // Split the loop at its two points furthest apart, so both halves are open lines.
    let j = 0, d = 0;
    for (let i = 1; i < loop.length; i++) { const e = Math.hypot(loop[i][0] - loop[0][0], loop[i][1] - loop[0][1]); if (e > d) { d = e; j = i; } }
    const first = dp(loop.slice(0, j + 1));
    const second = dp([...loop.slice(j), loop[0]]);
    const out = [...first.slice(0, -1), ...second.slice(0, -1)];
    return out.length >= 3 ? out : loop;
  }

  const area = (pts) => { let a = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] - pts[i][0]) * (pts[j][1] + pts[i][1]); return a / 2; };
  function inside(pt, poly) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      if ((poly[i][1] > pt[1]) !== (poly[j][1] > pt[1]) && pt[0] < ((poly[j][0] - poly[i][0]) * (pt[1] - poly[i][1])) / (poly[j][1] - poly[i][1]) + poly[i][0]) c = !c;
    }
    return c;
  }

  // ---------- The solid ----------
  // Loops (in mm) raised from z = 0 to depth into one closed mesh: flat faces top and bottom, walls
  // round every outline. Loops inside an odd number of others are holes.
  function extrude(loops, depth) {
    const list = loops.filter((l) => l.length >= 3 && Math.abs(area(l)) > 1e-6);
    const level = list.map((l, i) => list.reduce((n, o, j) => n + (j !== i && Math.abs(area(o)) > Math.abs(area(l)) && inside(l[0], o) ? 1 : 0), 0));
    const pos = [], idx = [];
    // Outer loops anticlockwise, holes clockwise, so every wall faces out of the letter.
    const ring = list.map((l, i) => {
      const ccw = area(l) > 0;
      const want = level[i] % 2 === 0;
      const pts = ccw === want ? l : l.slice().reverse();
      const base = pos.length / 3;
      for (const [x, y] of pts) pos.push(x, y, 0);
      for (const [x, y] of pts) pos.push(x, y, depth);
      return { pts, base, n: pts.length };
    });
    for (const r of ring) for (let k = 0; k < r.n; k++) {
      const a = r.base + k, b = r.base + ((k + 1) % r.n);
      const a1 = a + r.n, b1 = b + r.n;
      idx.push(a, b, b1, a, b1, a1);
    }
    list.forEach((l, i) => {
      if (level[i] % 2) return;
      const holes = list.map((h, j) => j).filter((j) => level[j] === level[i] + 1 && inside(list[j][0], l));
      const vert = (r, k) => ({ id: r.base + k, p: r.pts[k] });
      const outer = ring[i].pts.map((_, k) => vert(ring[i], k));
      const hs = holes.map((j) => ring[j].pts.map((_, k) => vert(ring[j], k)));
      for (const [a, b, c] of Cut.triangulate(outer, hs)) {
        const top = (v) => v + ring.find((r) => v >= r.base && v < r.base + r.n).n;
        idx.push(a, c, b); // bottom, facing down
        idx.push(top(a), top(b), top(c));
      }
    });
    return { positions: Float32Array.from(pos), indices: Uint32Array.from(idx) };
  }

  // The whole step: a drawing of the text (alpha, w, h, mm per pixel) to a mesh with its lowest
  // corner at 0. Returns null when the drawing holds nothing.
  function solid(alpha, w, h, mmPerPx, depth) {
    const loops = trace(alpha, w, h).map((l) => simplify(l, 0.3)).map((l) => l.map(([x, y]) => [x * mmPerPx, y * mmPerPx]));
    if (!loops.length) return null;
    return extrude(loops, depth);
  }

  return { MAX_CHARS, LIMITS, FONTS, clean, trace, simplify, extrude, solid };
});
