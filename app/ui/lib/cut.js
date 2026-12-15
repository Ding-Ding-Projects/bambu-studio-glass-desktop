// SPDX-License-Identifier: AGPL-3.0-only
// The Cut tool's rules: an object cut flat at a height into a top part and a bottom part, each
// closed again with a flat face where the cut went, as Bambu Studio's planar cut does. Shared by
// the window (window.BsgCut) and the tests (require). Meshes are flat x, y, z lists with a
// triangle index list, in the object's own coordinates (lowest point at z = 0).
'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgCut = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // Turn and scale baked into the points, so a cut part starts plain (no turn, scale 100%).
  // m: the 3 x 3 matrix rows first, as BsgPlate.linear gives it.
  function bake(positions, m) {
    const out = new Float32Array(positions.length);
    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i], y = positions[i + 1], z = positions[i + 2];
      out[i] = m[0] * x + m[1] * y + m[2] * z;
      out[i + 1] = m[3] * x + m[4] * y + m[5] * z;
      out[i + 2] = m[6] * x + m[7] * y + m[8] * z;
    }
    return out;
  }

  // The volume a closed mesh holds, in cubic millimetres.
  function volume(positions, indices) {
    let v = 0;
    const p = positions;
    for (let t = 0; t < indices.length; t += 3) {
      const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
      v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
    }
    return Math.abs(v) / 6;
  }

  // ---------- Flat polygons with holes, made into triangles ----------
  const area2 = (pts) => { let a = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] - pts[i][0]) * (pts[j][1] + pts[i][1]); return a; };
  // Positive when the points go round anticlockwise seen from above.
  const signedArea = (pts) => area2(pts) / 2;
  function inside(pt, poly) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }
  const orient2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  // Whether segments ab and cd cross at a point inside both (touching at an end does not count).
  function crosses(a, b, c, d) {
    const d1 = orient2(c, d, a), d2 = orient2(c, d, b), d3 = orient2(a, b, c), d4 = orient2(a, b, d);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  }
  const inTri = (p, a, b, c) => orient2(a, b, p) >= 0 && orient2(b, c, p) >= 0 && orient2(c, a, p) >= 0;

  // outer: [{ id, p: [x, y] }] anticlockwise; holes: the same, clockwise. Returns triangles as
  // [id, id, id], anticlockwise seen from above.
  function triangulate(outer, holes) {
    let poly = outer.slice();
    const sorted = holes.slice().sort((h1, h2) => Math.max(...h2.map((v) => v.p[0])) - Math.max(...h1.map((v) => v.p[0])));
    for (let h = 0; h < sorted.length; h++) {
      const hole = sorted[h];
      let mi = 0;
      for (let i = 1; i < hole.length; i++) if (hole[i].p[0] > hole[mi].p[0]) mi = i;
      const M = hole[mi];
      // Every edge a bridge must not cross: the polygon so far and the holes not joined yet.
      const edges = [];
      for (let i = 0; i < poly.length; i++) edges.push([poly[i], poly[(i + 1) % poly.length]]);
      for (let k = h; k < sorted.length; k++) for (let i = 0; i < sorted[k].length; i++) edges.push([sorted[k][i], sorted[k][(i + 1) % sorted[k].length]]);
      const order = poly.map((v, i) => i).sort((a, b) => Math.hypot(poly[a].p[0] - M.p[0], poly[a].p[1] - M.p[1]) - Math.hypot(poly[b].p[0] - M.p[0], poly[b].p[1] - M.p[1]));
      let pi = -1;
      for (const i of order) {
        const P = poly[i];
        if (edges.some(([a, b]) => a !== P && b !== P && a !== M && b !== M && crosses(M.p, P.p, a.p, b.p))) continue;
        pi = i; break;
      }
      if (pi < 0) continue; // a hole that cannot be joined is left open rather than drawn wrong
      const loop = [];
      for (let i = 0; i <= hole.length; i++) loop.push(hole[(mi + i) % hole.length]);
      poly = [...poly.slice(0, pi + 1), ...loop, poly[pi], ...poly.slice(pi + 1)];
    }
    // Ear clipping.
    const tris = [];
    const idx = poly.map((v, i) => i);
    let guard = 0;
    while (idx.length > 3 && guard < poly.length * poly.length + 100) {
      guard++;
      let clipped = false;
      for (let k = 0; k < idx.length; k++) {
        const ia = idx[(k + idx.length - 1) % idx.length], ib = idx[k], ic = idx[(k + 1) % idx.length];
        const a = poly[ia].p, b = poly[ib].p, c = poly[ic].p;
        if (orient2(a, b, c) <= 1e-12) continue;
        let ear = true;
        for (const j of idx) {
          if (j === ia || j === ib || j === ic) continue;
          const q = poly[j].p;
          if ((q[0] === a[0] && q[1] === a[1]) || (q[0] === b[0] && q[1] === b[1]) || (q[0] === c[0] && q[1] === c[1])) continue;
          if (inTri(q, a, b, c)) { ear = false; break; }
        }
        if (!ear) continue;
        tris.push([poly[ia].id, poly[ib].id, poly[ic].id]);
        idx.splice(k, 1);
        clipped = true;
        break;
      }
      if (!clipped) {
        // Left with a sliver the clipper cannot judge: close it as a fan so no hole is left.
        for (let k = 1; k + 1 < idx.length; k++) tris.push([poly[idx[0]].id, poly[idx[k]].id, poly[idx[k + 1]].id]);
        idx.length = 0;
      }
    }
    if (idx.length === 3) tris.push([poly[idx[0]].id, poly[idx[1]].id, poly[idx[2]].id]);
    return tris.filter(([a, b, c]) => a !== b && b !== c && a !== c);
  }

  // ---------- The cut ----------
  // Cuts at height h (own coordinates). Returns { lower, upper, open }: each part { positions,
  // indices } or null when nothing is on that side; open counts cut edges that did not close into
  // a loop (a mesh with holes), whose faces are left open.
  function cut(positions, indices, h) {
    const n = positions.length / 3;
    let z0 = Number(h);
    // A cut at or past the lowest or highest point leaves the object whole.
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { const z = positions[i * 3 + 2]; if (z < lo) lo = z; if (z > hi) hi = z; }
    if (!(z0 > lo + 1e-4 && z0 < hi - 1e-4)) {
      const whole = n ? { positions: Float32Array.from(positions), indices: Uint32Array.from(indices), source: Int32Array.from({ length: indices.length / 3 }, (_, i) => i) } : null;
      return z0 >= hi - 1e-4 ? { lower: whole, upper: null, open: 0, loops: 0 } : { lower: null, upper: whole, open: 0, loops: 0 };
    }
    // No point may sit exactly on the cut, so every edge is clearly above or below it.
    for (let tries = 0; tries < 20; tries++) {
      let touching = false;
      for (let i = 0; i < n; i++) if (Math.abs(positions[i * 3 + 2] - z0) < 1e-6) { touching = true; break; }
      if (!touching) break;
      z0 += 1e-5;
    }
    const above = (i) => positions[i * 3 + 2] > z0;
    // source: for each triangle of a part, the triangle of the object it came from (-1 for the
    // new flat face), so painting can follow the parts.
    const parts = [0, 1].map(() => ({ pos: [], idx: [], src: [], map: new Map() }));
    const vert = (part, key, xyz) => {
      let v = part.map.get(key);
      if (v === undefined) { v = part.pos.length / 3; part.pos.push(xyz[0], xyz[1], xyz[2]); part.map.set(key, v); }
      return v;
    };
    const P = (i) => [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
    const cutPoint = new Map();
    const inter = (i, j) => {
      const key = i < j ? `${i},${j}` : `${j},${i}`;
      let c = cutPoint.get(key);
      if (!c) {
        const a = P(i), b = P(j), t = (z0 - a[2]) / (b[2] - a[2]);
        c = { key: `e${key}`, xyz: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z0] };
        cutPoint.set(key, c);
      }
      return c;
    };
    const segs = [];
    const add = (side, tri, from) => {
      const part = parts[side];
      part.src.push(from);
      for (const v of tri) part.idx.push(typeof v === 'number' ? vert(part, `v${v}`, P(v)) : vert(part, v.key, v.xyz));
    };
    for (let t = 0; t < indices.length; t += 3) {
      const tri = [indices[t], indices[t + 1], indices[t + 2]];
      const up = tri.map(above);
      const ups = up.filter(Boolean).length;
      const from = t / 3;
      if (ups === 3) { add(1, tri, from); continue; }
      if (ups === 0) { add(0, tri, from); continue; }
      // The vertex alone on its side comes first, keeping the triangle's turn.
      const lone = ups === 1 ? up.indexOf(true) : up.indexOf(false);
      const p = tri[lone], q = tri[(lone + 1) % 3], r = tri[(lone + 2) % 3];
      const pq = inter(p, q), pr = inter(p, r);
      const loneSide = ups === 1 ? 1 : 0;
      add(loneSide, [p, pq, pr], from);
      add(1 - loneSide, [pq, q, r], from);
      add(1 - loneSide, [pq, r, pr], from);
      segs.push([pq, pr]);
    }
    // Chain the cut edges into loops.
    const next = new Map();
    for (const [a, b] of segs) {
      if (a.key === b.key) continue;
      if (!next.has(a.key)) next.set(a.key, []);
      if (!next.has(b.key)) next.set(b.key, []);
      next.get(a.key).push(b); next.get(b.key).push(a);
    }
    const point = new Map();
    for (const [a, b] of segs) { point.set(a.key, a); point.set(b.key, b); }
    const used = new Set();
    const ek = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
    const loops = [];
    let open = 0;
    for (const [a, b] of segs) {
      if (a.key === b.key || used.has(ek(a.key, b.key))) continue;
      const loop = [a];
      used.add(ek(a.key, b.key));
      let prev = a, cur = b, closed = false;
      for (let steps = 0; steps < segs.length + 2; steps++) {
        if (cur.key === a.key) { closed = true; break; }
        loop.push(cur);
        const nb = (next.get(cur.key) || []).find((x) => !used.has(ek(cur.key, x.key)) && x.key !== prev.key) || (next.get(cur.key) || []).find((x) => !used.has(ek(cur.key, x.key)));
        if (!nb) break;
        used.add(ek(cur.key, nb.key));
        prev = cur; cur = nb;
      }
      if (closed && loop.length >= 3) loops.push(loop);
      else open += 1;
    }
    // Outer loops and holes by how deep each sits inside the others, then the flat faces.
    const flat = loops.map((l) => l.map((c) => ({ id: c.key, p: [c.xyz[0], c.xyz[1]] })));
    const depth = flat.map((l, i) => flat.reduce((d, o, j) => d + (j !== i && inside(l[0].p, o.map((v) => v.p)) ? 1 : 0), 0));
    const caps = [];
    flat.forEach((l, i) => {
      if (depth[i] % 2) return;
      const outer = signedArea(l.map((v) => v.p)) >= 0 ? l : l.slice().reverse();
      const holes = flat.filter((h, j) => depth[j] === depth[i] + 1 && inside(h[0].p, l.map((v) => v.p)))
        .map((h) => (signedArea(h.map((v) => v.p)) <= 0 ? h : h.slice().reverse()));
      caps.push(...triangulate(outer, holes));
    });
    for (const [a, b, c] of caps) {
      // Bottom part: the new face looks up. Top part: it looks down.
      parts[0].src.push(-1); parts[1].src.push(-1);
      parts[0].idx.push(vert(parts[0], a, point.get(a).xyz), vert(parts[0], b, point.get(b).xyz), vert(parts[0], c, point.get(c).xyz));
      parts[1].idx.push(vert(parts[1], a, point.get(a).xyz), vert(parts[1], c, point.get(c).xyz), vert(parts[1], b, point.get(b).xyz));
    }
    const done = (part) => (part.idx.length ? { positions: Float32Array.from(part.pos), indices: Uint32Array.from(part.idx), source: Int32Array.from(part.src) } : null);
    return { lower: done(parts[0]), upper: done(parts[1]), open, loops: loops.length };
  }

  // ---------- A slanted cut ----------
  // The plane leans tiltX degrees about X, then tiltY degrees about Y, and goes through the middle
  // of the object at height h. The points are turned so the plane lies flat, cut as above, and
  // turned back. turned: true leaves the parts in the plane's frame, where the cut face of the top
  // part lies flat underneath it. With no lean this is the flat cut.
  const RAD = Math.PI / 180;
  function lean(tiltX, tiltY) {
    const a = (Number(tiltX) || 0) * RAD, b = (Number(tiltY) || 0) * RAD;
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
    // Ry(b) times Rx(a), rows first.
    return [cb, sb * sa, sb * ca, 0, ca, -sa, -sb, cb * sa, cb * ca];
  }
  const turnBy = (positions, m) => bake(positions, m);
  const transpose = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
  function middle(positions) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i], y = positions[i + 1];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    return positions.length ? [(x0 + x1) / 2, (y0 + y1) / 2] : [0, 0];
  }
  // The height of the plane above each corner (x, y), for drawing it.
  function planeZ(h, tiltX, tiltY, cx, cy, x, y) {
    const m = lean(tiltX, tiltY);
    const n = [m[2], m[5], m[8]];
    return h - (n[0] * (x - cx) + n[1] * (y - cy)) / n[2];
  }
  function cutTilted(positions, indices, h, tiltX = 0, tiltY = 0, { turned = false } = {}) {
    if (!Number(tiltX) && !Number(tiltY)) return cut(positions, indices, h);
    const m = lean(tiltX, tiltY), back = transpose(m);
    const [cx, cy] = middle(positions);
    const flat = turnBy(positions, back);
    const q = [back[0] * cx + back[1] * cy + back[2] * h, back[3] * cx + back[4] * cy + back[5] * h, back[6] * cx + back[7] * cy + back[8] * h];
    const r = cut(flat, indices, q[2]);
    if (turned) return r;
    for (const k of ['lower', 'upper']) if (r[k]) r[k].positions = turnBy(r[k].positions, m);
    return r;
  }
  // Both parts of a slanted cut: the bottom part as it stood, the top part in the plane's frame.
  function cutParts(positions, indices, h, tiltX = 0, tiltY = 0) {
    if (!Number(tiltX) && !Number(tiltY)) return cut(positions, indices, h);
    const r = cutTilted(positions, indices, h, tiltX, tiltY, { turned: true });
    if (r.lower) r.lower.positions = turnBy(r.lower.positions, lean(tiltX, tiltY));
    return r;
  }

  // ---------- Split to parts ----------
  // The pieces of a mesh that touch nowhere. Triangles that share a corner, compared by place
  // because STL files repeat each point, belong to one piece. Returns [{ positions, indices,
  // source }], the biggest piece first; one entry when the mesh is in one piece.
  function split(positions, indices) {
    const n = positions.length / 3;
    const keyOf = (i) => `${Math.round(positions[i * 3] * 1e4)},${Math.round(positions[i * 3 + 1] * 1e4)},${Math.round(positions[i * 3 + 2] * 1e4)}`;
    const weld = new Int32Array(n);
    const first = new Map();
    for (let i = 0; i < n; i++) {
      const k = keyOf(i);
      const w = first.get(k);
      if (w === undefined) { first.set(k, i); weld[i] = i; } else weld[i] = w;
    }
    const up = Int32Array.from({ length: n }, (_, i) => i);
    const find = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
    const join = (a, b) => { a = find(a); b = find(b); if (a !== b) up[b] = a; };
    for (let t = 0; t < indices.length; t += 3) {
      join(weld[indices[t]], weld[indices[t + 1]]);
      join(weld[indices[t]], weld[indices[t + 2]]);
    }
    const groups = new Map();
    for (let t = 0; t < indices.length; t += 3) {
      const g = find(weld[indices[t]]);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(t / 3);
    }
    const out = [];
    for (const tris of groups.values()) {
      const map = new Map(), pos = [], idx = [];
      for (const t of tris) {
        for (let k = 0; k < 3; k++) {
          const v = indices[t * 3 + k];
          let w = map.get(v);
          if (w === undefined) { w = pos.length / 3; map.set(v, w); pos.push(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]); }
          idx.push(w);
        }
      }
      out.push({ positions: Float32Array.from(pos), indices: Uint32Array.from(idx), source: Int32Array.from(tris) });
    }
    return out.sort((a, b) => b.indices.length - a.indices.length);
  }

  return { bake, volume, cut, cutTilted, cutParts, lean, planeZ, split, triangulate, signedArea };
});
