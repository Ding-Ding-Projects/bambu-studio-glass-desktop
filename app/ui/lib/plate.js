// SPDX-License-Identifier: AGPL-3.0-only
// The objects on Prepare's plate: where each one stands, how it is turned and scaled, the
// arranging of several objects, the checks for objects off the plate or on top of each other,
// picking with the pointer, and one STL file of the whole plate for the slicing engines. No DOM
// here: the window and the main process both load it, and app/tests/plate.test.cjs runs it alone.
//
// A model is kept in its own coordinates: the middle of its footprint at x = y = 0 and its
// lowest point at z = 0. An object on the plate adds a place (x and y of that middle, in mm on
// the bed), a turn about each axis (degrees, applied X, then Y, then Z) and a scale for each
// axis. After turning and scaling it is lifted or lowered so its lowest point rests on the plate.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgPlate = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_OBJECTS = 64;
  const MIN_SCALE = 0.01;
  const MAX_SCALE = 100;
  const GAP = 6; // mm between objects when arranging, as the full engine's arranger uses

  const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  // Angles are kept between -180 and 180.
  function angle(v) {
    let a = num(v) % 360;
    if (a > 180) a -= 360;
    if (a <= -180) a += 360;
    return Math.abs(a) < 1e-9 ? 0 : a;
  }
  const scaleOf = (v) => clamp(num(v, 1), MIN_SCALE, MAX_SCALE);

  // A place, turn and scale read from anything (a saved file, the window): bad values become safe ones.
  function cleanItem(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const rot = Array.isArray(r.rot) ? r.rot : [];
    const sc = Array.isArray(r.scale) ? r.scale : [];
    return {
      x: clamp(num(r.x), -2000, 4000), y: clamp(num(r.y), -2000, 4000),
      rot: [angle(rot[0]), angle(rot[1]), angle(rot[2])],
      scale: [scaleOf(sc[0]), scaleOf(sc[1]), scaleOf(sc[2])],
    };
  }
  const isPlain = (it) => it.rot.every((a) => a === 0) && it.scale.every((s) => s === 1);

  // Moves a model's points into its own coordinates. positions: flat x, y, z list.
  function localize(positions) {
    const n = positions.length / 3;
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
      const v = positions[i * 3 + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
    if (!n) return { positions: new Float32Array(0), size: [0, 0, 0], centre: [0, 0, 0] };
    const cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2, cz = min[2];
    const out = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      out[i * 3] = positions[i * 3] - cx;
      out[i * 3 + 1] = positions[i * 3 + 1] - cy;
      out[i * 3 + 2] = positions[i * 3 + 2] - cz;
    }
    return { positions: out, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]], centre: [cx, cy, cz] };
  }

  // The turn and scale as a 3 x 3 matrix, rows first: Rz * Ry * Rx * S.
  function linear(item) {
    const r = item.rot.map((d) => (d * Math.PI) / 180);
    const [cx, cy, cz] = r.map(Math.cos), [sx, sy, sz] = r.map(Math.sin);
    const R = [
      cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx,
      sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx,
      -sy, cy * sx, cy * cx,
    ];
    const s = item.scale;
    return [R[0] * s[0], R[1] * s[1], R[2] * s[2], R[3] * s[0], R[4] * s[1], R[5] * s[2], R[6] * s[0], R[7] * s[1], R[8] * s[2]];
  }

  // The bounds of a model once turned and scaled, before it is placed.
  function localBounds(item, positions) {
    const m = linear(item);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i], y = positions[i + 1], z = positions[i + 2];
      const p = [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];
      for (let k = 0; k < 3; k++) { if (p[k] < min[k]) min[k] = p[k]; if (p[k] > max[k]) max[k] = p[k]; }
    }
    if (!positions.length) return { min: [0, 0, 0], max: [0, 0, 0] };
    return { min, max };
  }

  // Where an object sits on the bed: its bounds, how far it is lifted, its size.
  function placed(item, positions) {
    const b = localBounds(item, positions);
    const lift = -b.min[2];
    const min = [b.min[0] + item.x, b.min[1] + item.y, 0];
    const max = [b.max[0] + item.x, b.max[1] + item.y, b.max[2] + lift];
    return { min, max, lift, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] };
  }

  // The 4 x 4 matrix for WebGL (columns first) and the 3 x 3 matrix for its normals.
  function matrix(item, lift) {
    const m = linear(item);
    return new Float32Array([m[0], m[3], m[6], 0, m[1], m[4], m[7], 0, m[2], m[5], m[8], 0, item.x, item.y, lift, 1]);
  }
  function normalMatrix(item) {
    // (R S) inverse, transposed, is R times S inverse, because R is a pure turn.
    const inv = { ...item, scale: item.scale.map((s) => 1 / s) };
    const m = linear(inv);
    return new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
  }

  function bedGeometry(value) {
    const width = clamp(num(value?.width ?? value, 256) || 256, 1, 4000);
    const depth = clamp(num(value?.depth, width === 330 || width === 350 ? 320 : width) || width, 1, 4000);
    const rects = (rows) => (Array.isArray(rows) ? rows : []).filter((r) =>
      r && [r.x, r.y, r.width, r.height].every(Number.isFinite) && r.width > 0 && r.height > 0);
    return { width, depth, maxHeight: num(value?.maxHeight) || (width === 330 ? 325 : 0),
      exclusions: rects(value?.exclusions), toolAreas: rects(value?.toolAreas), wrappingAreas: rects(value?.wrappingAreas),
      model: String(value?.model || '') };
  }

  // Bambu projects place successive rows down the negative Y axis, separated by 20%.
  function plateOrigin(index, count, bed) {
    const cols = Math.ceil(Math.sqrt(Math.max(1, count)));
    return [index % cols * bed.width * 1.2, -Math.floor(index / cols) * bed.depth * 1.2 || 0];
  }

  function overlapsRect(a, b, gap = -0.01) {
    return a.min[0] < b.max[0] + gap && b.min[0] < a.max[0] + gap &&
      a.min[1] < b.max[1] + gap && b.min[1] < a.max[1] + gap;
  }
  const exclusionBoxes = (bed) => bed.exclusions.map(({ x, y, width, height }) => ({ min: [x, y], max: [x + width, y + height] }));
  const footprint = (x, y, w, d) => ({ min: [x - w / 2, y - d / 2], max: [x + w / 2, y + d / 2] });

  // The reserved strips outside a nozzle's travel are specific to the assigned Ink.
  function toolBed(value, nozzle) {
    const bed = bedGeometry(value);
    const area = bed.toolAreas[nozzle - 1];
    if (!area) return bed;
    const { width, depth } = bed;
    const right = area.x + area.width, top = area.y + area.height;
    if (area.maxHeight > 0) bed.maxHeight = Math.min(bed.maxHeight || Infinity, area.maxHeight);
    if (area.x > 0) bed.exclusions.push({ x: 0, y: 0, width: area.x, height: depth });
    if (area.y > 0) bed.exclusions.push({ x: 0, y: 0, width, height: area.y });
    if (right < width) bed.exclusions.push({ x: right, y: 0, width: width - right, height: depth });
    if (top < depth) bed.exclusions.push({ x: 0, y: top, width, height: depth - top });
    return bed;
  }

  // A valid placement can abut the bed edge, a keep-out zone or another padded footprint.
  // Test their boundaries instead of sampling the plate at arbitrary intervals.
  function freeSpot(w, d, bed, others = [], gap = GAP, corner = false) {
    const { width, depth } = bed = bedGeometry(bed);
    if (w > width || d > depth) return null;
    const zones = exclusionBoxes(bed);
    const candidates = (axis, length, size) => {
      const half = size / 2;
      const values = new Set([half, length - half, length / 2]);
      for (const [list, padding] of [[zones, 0], [others, gap]]) for (const b of list) {
        values.add(b.min[axis] - half - padding);
        values.add(b.max[axis] + half + padding);
      }
      return [...values].filter((v) => v >= half && v <= length - half).sort((a, b) => a - b);
    };
    const xs = candidates(0, width, w), ys = candidates(1, depth, d);
    let best = null, score = Infinity;
    for (const y of ys) for (const x of xs) {
      const distance = (x - width / 2) ** 2 + (y - depth / 2) ** 2;
      if (distance >= score) continue;
      const box = footprint(x, y, w, d);
      if (zones.some((z) => overlapsRect(box, z)) || others.some((b) => overlapsRect(box, b, gap - 1e-6))) continue;
      if (corner || !distance) return [x, y];
      best = [x, y];
      score = distance;
    }
    return best;
  }

  // Puts the objects in rows with a gap between them, the whole group in the middle of the bed.
  // entries: [{ id, w, d, nozzle? }] footprint sizes. Returns { places: { id: { x, y } }, fits }.
  function arrange(entries, bed, gap = GAP) {
    const list = [...entries].sort((a, b) => b.d - a.d || b.w - a.w);
    const { width, depth } = bed = bedGeometry(bed);
    const rows = [];
    let row = null;
    for (const e of list) {
      if (!row || (row.w > 0 && row.w + gap + e.w > width)) { row = { items: [], w: 0, d: 0 }; rows.push(row); }
      row.items.push(e);
      row.w += (row.items.length > 1 ? gap : 0) + e.w;
      row.d = Math.max(row.d, e.d);
    }
    const total = rows.reduce((s, r, i) => s + r.d + (i ? gap : 0), 0);
    const wide = rows.reduce((s, r) => Math.max(s, r.w), 0);
    const places = {};
    let y = depth / 2 + total / 2;
    for (const r of rows) {
      let x = width / 2 - r.w / 2;
      for (const e of r.items) {
        places[e.id] = { x: x + e.w / 2, y: y - r.d / 2 };
        x += e.w + gap;
      }
      y -= r.d + gap;
    }
    if (wide <= width && total <= depth && !list.some(({ id, w, d, nozzle }) =>
      exclusionBoxes(toolBed(bed, nozzle)).some((z) => overlapsRect(footprint(places[id].x, places[id].y, w, d), z)))) return { places, fits: true };
    const packed = {}, used = [];
    for (const { id, w, d, nozzle } of list) {
      const spot = freeSpot(w, d, toolBed(bed, nozzle), used, gap, true);
      if (!spot) return { places, fits: false };
      const [x, y] = spot;
      packed[id] = { x, y };
      used.push(footprint(x, y, w, d));
    }
    return { places: packed, fits: true };
  }

  // Objects past the edge of the bed, and pairs whose footprints overlap.
  // boxes: [{ id, min, max }] as placed() gives them.
  function checks(boxes, bed) {
    const { width, depth, maxHeight } = bed = bedGeometry(bed);
    const zones = exclusionBoxes(bed), eps = 0.01;
    const outside = boxes.filter((b) => b.min[0] < -eps || b.min[1] < -eps || b.max[0] > width + eps ||
      b.max[1] > depth + eps || (maxHeight > 0 && b.max[2] > maxHeight + eps) ||
      zones.some((z) => overlapsRect(b, z))).map((b) => b.id);
    const overlaps = [];
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (overlapsRect(a, b)) overlaps.push([a.id, b.id]);
    }
    return { outside, overlaps };
  }

  // ---------- Picking ----------
  function invert(m) {
    const a = m, inv = new Float64Array(16);
    inv[0] = a[5] * a[10] * a[15] - a[5] * a[11] * a[14] - a[9] * a[6] * a[15] + a[9] * a[7] * a[14] + a[13] * a[6] * a[11] - a[13] * a[7] * a[10];
    inv[4] = -a[4] * a[10] * a[15] + a[4] * a[11] * a[14] + a[8] * a[6] * a[15] - a[8] * a[7] * a[14] - a[12] * a[6] * a[11] + a[12] * a[7] * a[10];
    inv[8] = a[4] * a[9] * a[15] - a[4] * a[11] * a[13] - a[8] * a[5] * a[15] + a[8] * a[7] * a[13] + a[12] * a[5] * a[11] - a[12] * a[7] * a[9];
    inv[12] = -a[4] * a[9] * a[14] + a[4] * a[10] * a[13] + a[8] * a[5] * a[14] - a[8] * a[6] * a[13] - a[12] * a[5] * a[10] + a[12] * a[6] * a[9];
    inv[1] = -a[1] * a[10] * a[15] + a[1] * a[11] * a[14] + a[9] * a[2] * a[15] - a[9] * a[3] * a[14] - a[13] * a[2] * a[11] + a[13] * a[3] * a[10];
    inv[5] = a[0] * a[10] * a[15] - a[0] * a[11] * a[14] - a[8] * a[2] * a[15] + a[8] * a[3] * a[14] + a[12] * a[2] * a[11] - a[12] * a[3] * a[10];
    inv[9] = -a[0] * a[9] * a[15] + a[0] * a[11] * a[13] + a[8] * a[1] * a[15] - a[8] * a[3] * a[13] - a[12] * a[1] * a[11] + a[12] * a[3] * a[9];
    inv[13] = a[0] * a[9] * a[14] - a[0] * a[10] * a[13] - a[8] * a[1] * a[14] + a[8] * a[2] * a[13] + a[12] * a[1] * a[10] - a[12] * a[2] * a[9];
    inv[2] = a[1] * a[6] * a[15] - a[1] * a[7] * a[14] - a[5] * a[2] * a[15] + a[5] * a[3] * a[14] + a[13] * a[2] * a[7] - a[13] * a[3] * a[6];
    inv[6] = -a[0] * a[6] * a[15] + a[0] * a[7] * a[14] + a[4] * a[2] * a[15] - a[4] * a[3] * a[14] - a[12] * a[2] * a[7] + a[12] * a[3] * a[6];
    inv[10] = a[0] * a[5] * a[15] - a[0] * a[7] * a[13] - a[4] * a[1] * a[15] + a[4] * a[3] * a[13] + a[12] * a[1] * a[7] - a[12] * a[3] * a[5];
    inv[14] = -a[0] * a[5] * a[14] + a[0] * a[6] * a[13] + a[4] * a[1] * a[14] - a[4] * a[2] * a[13] - a[12] * a[1] * a[6] + a[12] * a[2] * a[5];
    inv[3] = -a[1] * a[6] * a[11] + a[1] * a[7] * a[10] + a[5] * a[2] * a[11] - a[5] * a[3] * a[10] - a[9] * a[2] * a[7] + a[9] * a[3] * a[6];
    inv[7] = a[0] * a[6] * a[11] - a[0] * a[7] * a[10] - a[4] * a[2] * a[11] + a[4] * a[3] * a[10] + a[8] * a[2] * a[7] - a[8] * a[3] * a[6];
    inv[11] = -a[0] * a[5] * a[11] + a[0] * a[7] * a[9] + a[4] * a[1] * a[11] - a[4] * a[3] * a[9] - a[8] * a[1] * a[7] + a[8] * a[3] * a[5];
    inv[15] = a[0] * a[5] * a[10] - a[0] * a[6] * a[9] - a[4] * a[1] * a[10] + a[4] * a[2] * a[9] + a[8] * a[1] * a[6] - a[8] * a[2] * a[5];
    const det = a[0] * inv[0] + a[1] * inv[4] + a[2] * inv[8] + a[3] * inv[12];
    if (!det) return null;
    for (let i = 0; i < 16; i++) inv[i] /= det;
    return inv;
  }
  // A ray from the camera through a point of the view: ndc x and y from -1 to 1.
  function ray(invViewProj, nx, ny) {
    const at = (z) => {
      const m = invViewProj;
      const x = m[0] * nx + m[4] * ny + m[8] * z + m[12], y = m[1] * nx + m[5] * ny + m[9] * z + m[13];
      const zz = m[2] * nx + m[6] * ny + m[10] * z + m[14], w = m[3] * nx + m[7] * ny + m[11] * z + m[15];
      return [x / w, y / w, zz / w];
    };
    const a = at(-1), b = at(1);
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1;
    return { origin: a, dir: d.map((v) => v / l) };
  }
  // Where a ray meets a box, or null.
  function hitBox(r, min, max) {
    let t0 = 0, t1 = Infinity;
    for (let k = 0; k < 3; k++) {
      const o = r.origin[k], d = r.dir[k];
      if (Math.abs(d) < 1e-12) { if (o < min[k] || o > max[k]) return null; continue; }
      let a = (min[k] - o) / d, b = (max[k] - o) / d;
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      if (t0 > t1) return null;
    }
    return t0;
  }
  // Where a ray meets the flat plane at height z, or null when it runs along or away from it.
  function hitPlane(r, z = 0) {
    if (Math.abs(r.dir[2]) < 1e-9) return null;
    const t = (z - r.origin[2]) / r.dir[2];
    if (t < 0) return null;
    return [r.origin[0] + r.dir[0] * t, r.origin[1] + r.dir[1] * t];
  }
  // The nearest object a ray touches: boxes as placed() gives them, with an id.
  function pick(r, boxes) {
    let best = null;
    for (const b of boxes) {
      const t = hitBox(r, b.min, b.max);
      if (t !== null && (!best || t < best.t)) best = { id: b.id, t };
    }
    return best ? best.id : null;
  }

  // ---------- Faces: lay on face, auto orient, measure ----------
  const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return l ? [v[0] / l, v[1] / l, v[2] / l] : null; };
  const mul3 = (A, B) => {
    const C = new Array(9);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) C[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c];
    return C;
  };
  // The turn alone (no scale) of an item, rows first.
  const turnOf = (rot) => linear({ rot, scale: [1, 1, 1] });
  // Angles (degrees, as cleanItem keeps them) for a turn matrix R = Rz * Ry * Rx.
  function anglesOf(R) {
    const deg = (v) => angle((v * 180) / Math.PI);
    const sy = clamp(-R[6], -1, 1);
    const y = Math.asin(sy);
    if (Math.abs(Math.cos(y)) > 1e-6) return [deg(Math.atan2(R[7], R[8])), deg(y), deg(Math.atan2(R[3], R[0]))];
    // Pointing straight up or down: the x and z turns are the same turn, so all of it goes to z.
    return [0, deg(y), deg(Math.atan2(-R[1], R[4]))];
  }
  // The turn that takes one direction to another (both of length one).
  function turnBetween(u, v) {
    const c = dot(u, v);
    if (c > 1 - 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
    if (c < -1 + 1e-12) {
      // Opposite: half a turn about any line square to u.
      const k = unit(Math.abs(u[0]) < 0.9 ? cross(u, [1, 0, 0]) : cross(u, [0, 1, 0]));
      return [2 * k[0] * k[0] - 1, 2 * k[0] * k[1], 2 * k[0] * k[2], 2 * k[1] * k[0], 2 * k[1] * k[1] - 1, 2 * k[1] * k[2], 2 * k[2] * k[0], 2 * k[2] * k[1], 2 * k[2] * k[2] - 1];
    }
    const w = cross(u, v), f = 1 / (1 + c);
    return [
      c + w[0] * w[0] * f, w[0] * w[1] * f - w[2], w[0] * w[2] * f + w[1],
      w[1] * w[0] * f + w[2], c + w[1] * w[1] * f, w[1] * w[2] * f - w[0],
      w[2] * w[0] * f - w[1], w[2] * w[1] * f + w[0], c + w[2] * w[2] * f,
    ];
  }
  // The new angles that put a face, whose outward direction on the plate is n, flat on the plate.
  function layDown(item, n) {
    const d = unit(n);
    if (!d) return item.rot.slice();
    return anglesOf(mul3(turnBetween(d, [0, 0, -1]), turnOf(item.rot)));
  }
  // A triangle's three corners where they are on the plate.
  function worldTri(item, lift, p, idx, t) {
    const m = linear(item);
    const w = (i) => {
      const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
      return [m[0] * x + m[1] * y + m[2] * z + item.x, m[3] * x + m[4] * y + m[5] * z + item.y, m[6] * x + m[7] * y + m[8] * z + lift];
    };
    return [w(idx[t]), w(idx[t + 1]), w(idx[t + 2])];
  }
  // The face of an object a ray meets first: { t, point, normal } on the plate, or null.
  function hitFace(r, item, lift, positions, indices) {
    const m = linear(item);
    const n = positions.length / 3;
    const world = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) {
      const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
      world[i * 3] = m[0] * x + m[1] * y + m[2] * z + item.x;
      world[i * 3 + 1] = m[3] * x + m[4] * y + m[5] * z + item.y;
      world[i * 3 + 2] = m[6] * x + m[7] * y + m[8] * z + lift;
    }
    const at = (i) => [world[i * 3], world[i * 3 + 1], world[i * 3 + 2]];
    let best = null;
    for (let t = 0; t < indices.length; t += 3) {
      const a = at(indices[t]), b = at(indices[t + 1]), c = at(indices[t + 2]);
      const e1 = sub(b, a), e2 = sub(c, a);
      const pv = cross(r.dir, e2), det = dot(e1, pv);
      if (Math.abs(det) < 1e-12) continue;
      const tv = sub(r.origin, a), u = dot(tv, pv) / det;
      if (u < 0 || u > 1) continue;
      const qv = cross(tv, e1), v = dot(r.dir, qv) / det;
      if (v < 0 || u + v > 1) continue;
      const d = dot(e2, qv) / det;
      if (d <= 1e-9 || (best && d >= best.t)) continue;
      best = { t: d, tri: t / 3, normal: unit(cross(e1, e2)) };
    }
    if (!best || !best.normal) return null;
    best.point = [r.origin[0] + r.dir[0] * best.t, r.origin[1] + r.dir[1] * best.t, r.origin[2] + r.dir[2] * best.t];
    return best;
  }
  // The flat sides of an object as it stands: faces facing the same way (within about 3 degrees)
  // added up. Returns [{ normal, area }] on the plate, biggest first.
  function flatSides(item, positions, indices) {
    const lift = placed(item, positions).lift;
    const groups = new Map();
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = worldTri(item, lift, positions, indices, t);
      const nn = cross(sub(b, a), sub(c, a));
      const area = Math.hypot(nn[0], nn[1], nn[2]) / 2;
      const n = unit(nn);
      if (!n || area <= 0) continue;
      const key = n.map((v) => Math.round(v * 20)).join(',');
      const g = groups.get(key) || { sum: [0, 0, 0], area: 0 };
      g.sum = [g.sum[0] + n[0] * area, g.sum[1] + n[1] * area, g.sum[2] + n[2] * area];
      g.area += area;
      groups.set(key, g);
    }
    return [...groups.values()].map((g) => ({ normal: unit(g.sum) || [0, 0, -1], area: g.area })).filter((g) => g.normal).sort((x, y) => y.area - x.area);
  }
  // Auto orient: the angles that put the object's biggest flat side down. Returns null when it
  // already sits on it.
  function orient(item, positions, indices) {
    const sides = flatSides(item, positions, indices);
    if (!sides.length) return null;
    const best = sides[0];
    if (best.normal[2] < -0.999) return null;
    return layDown(item, best.normal);
  }
  // The distance between two points, with how far apart they are along each axis.
  function measure(a, b) {
    const d = sub(b, a);
    return { dx: Math.abs(d[0]), dy: Math.abs(d[1]), dz: Math.abs(d[2]), length: Math.hypot(d[0], d[1], d[2]) };
  }

  // ---------- One STL file of the plate ----------
  // objects: [{ positions (own coordinates), indices, item }]. Returns the bytes of a binary STL.
  function toStl(objects) {
    const tri = objects.reduce((s, o) => s + o.indices.length / 3, 0);
    const buf = new ArrayBuffer(84 + tri * 50);
    const dv = new DataView(buf);
    const head = 'Bambu Studio Glass plate';
    for (let i = 0; i < head.length; i++) dv.setUint8(i, head.charCodeAt(i));
    dv.setUint32(80, tri, true);
    let off = 84;
    for (const o of objects) {
      const item = cleanItem(o.item);
      const m = linear(item);
      // A cut plug rests where its object rests, so it takes that object's lift.
      const lift = placed(item, o.liftFrom || o.positions).lift;
      const p = o.positions, idx = o.indices;
      const world = (i) => {
        const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
        return [m[0] * x + m[1] * y + m[2] * z + item.x, m[3] * x + m[4] * y + m[5] * z + item.y, m[6] * x + m[7] * y + m[8] * z + lift];
      };
      // A mirror (one negative scale) would turn the faces inside out; scales here are positive.
      for (let t = 0; t < idx.length; t += 3) {
        const a = world(idx[t]), b = world(idx[t + 1]), c = world(idx[t + 2]);
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const l = Math.hypot(...n) || 1; n = n.map((x) => x / l);
        for (const q of [n, a, b, c]) for (const x of q) { dv.setFloat32(off, x, true); off += 4; }
        dv.setUint16(off, 0, true); off += 2;
      }
    }
    return new Uint8Array(buf);
  }

  // Short text for a size, such as "80.4 x 79.6 x 90 mm".
  const trim = (v) => String(Number(v.toFixed(1)));
  const sizeText = (s) => `${trim(s[0])} x ${trim(s[1])} x ${trim(s[2])} mm`;

  return {
    MAX_OBJECTS, MIN_SCALE, MAX_SCALE, GAP,
    angle, cleanItem, isPlain, localize, linear, localBounds, placed, matrix, normalMatrix,
    bedGeometry, toolBed, plateOrigin, freeSpot, arrange, checks, invert, ray, hitBox, hitPlane, pick, toStl, sizeText,
    anglesOf, turnBetween, layDown, hitFace, flatSides, orient, measure,
  };
});
