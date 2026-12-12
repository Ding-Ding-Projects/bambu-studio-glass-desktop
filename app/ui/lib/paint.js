// SPDX-License-Identifier: AGPL-3.0-only
// The painting tools' rules, as Bambu Studio's Support painting, Seam painting and Colour painting
// have them: each triangle of an object holds a value for each kind of painting, and a round
// brush paints the triangles whose middle is within its reach. Shared by the window
// (window.BsgPaint) and the tests (require).
'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgPaint = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // The kinds of painting and what each value means. Colour values are Ink slot numbers (1 to 16);
  // 0 is unpainted everywhere.
  const KINDS = {
    supports: { label: 'Supports', values: [{ value: 1, label: 'Supports here', icon: 'plus', color: [0.27, 0.56, 1.0] }, { value: 2, label: 'No supports', icon: 'x', color: [0.95, 0.32, 0.32] }] },
    seam: { label: 'Seam', values: [{ value: 1, label: 'Seam here', icon: 'plus', color: [1.0, 0.72, 0.18] }, { value: 2, label: 'No seam', icon: 'x', color: [0.72, 0.42, 1.0] }] },
    colour: { label: 'Colour', values: [] },
  };
  const MAX_INK = 16;
  const MIN_RADIUS = 0.5, MAX_RADIUS = 40;

  const clampRadius = (r) => Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, Number(r) || 4));
  const allowed = (kind, value) => {
    const v = Number(value);
    if (!Number.isInteger(v) || v < 0) return false;
    if (kind === 'colour') return v <= MAX_INK;
    return !!KINDS[kind] && (v === 0 || KINDS[kind].values.some((x) => x.value === v));
  };

  // An empty set of layers for an object of tris triangles.
  function empty(tris) {
    return { supports: new Uint8Array(tris), seam: new Uint8Array(tris), colour: new Uint8Array(tris) };
  }
  function copy(paint) {
    return paint ? { supports: paint.supports.slice(), seam: paint.seam.slice(), colour: paint.colour.slice() } : null;
  }

  // The middle of each triangle once turned and scaled (m: 3 x 3, rows first), flat x, y, z list.
  function centroids(positions, indices, m) {
    const tris = indices.length / 3;
    const out = new Float32Array(tris * 3);
    for (let t = 0; t < tris; t++) {
      let x = 0, y = 0, z = 0;
      for (let k = 0; k < 3; k++) {
        const i = indices[t * 3 + k] * 3;
        x += positions[i]; y += positions[i + 1]; z += positions[i + 2];
      }
      x /= 3; y /= 3; z /= 3;
      out[t * 3] = m[0] * x + m[1] * y + m[2] * z;
      out[t * 3 + 1] = m[3] * x + m[4] * y + m[5] * z;
      out[t * 3 + 2] = m[6] * x + m[7] * y + m[8] * z;
    }
    return out;
  }

  // The triangles a brush of radius r at point p reaches (p in the same coordinates as the middles).
  function reach(mids, p, r) {
    const out = [];
    const r2 = r * r;
    for (let t = 0; t * 3 < mids.length; t++) {
      const dx = mids[t * 3] - p[0], dy = mids[t * 3 + 1] - p[1], dz = mids[t * 3 + 2] - p[2];
      if (dx * dx + dy * dy + dz * dz <= r2) out.push(t);
    }
    return out;
  }

  // Paints tris in one layer; also always paints the triangle under the pointer. Returns how many changed.
  function apply(layer, tris, value) {
    let changed = 0;
    for (const t of tris) if (t >= 0 && t < layer.length && layer[t] !== value) { layer[t] = value; changed++; }
    return changed;
  }

  // The triangles of one value, as an index list to draw over the object.
  function indicesOf(indices, layer, value) {
    let n = 0;
    for (let t = 0; t < layer.length; t++) if (layer[t] === value) n++;
    const out = new Uint32Array(n * 3);
    let k = 0;
    for (let t = 0; t < layer.length; t++) if (layer[t] === value) { out[k++] = indices[t * 3]; out[k++] = indices[t * 3 + 1]; out[k++] = indices[t * 3 + 2]; }
    return out;
  }

  // How many triangles hold each value: { value: count } without the unpainted ones.
  function counts(layer) {
    const out = {};
    for (const v of layer) if (v) out[v] = (out[v] || 0) + 1;
    return out;
  }
  const painted = (paint, kind) => !!paint && paint[kind].some((v) => v !== 0);
  const anyPainted = (paint) => !!paint && Object.keys(KINDS).some((k) => painted(paint, k));

  // The painting of a part made from an object (a cut part): source gives, for each new triangle,
  // the old triangle it came from, or -1 for a new face, which starts unpainted.
  function follow(paint, source) {
    if (!paint) return null;
    const out = empty(source.length);
    for (const kind of Object.keys(KINDS)) for (let t = 0; t < source.length; t++) if (source[t] >= 0) out[kind][t] = paint[kind][source[t]] || 0;
    return anyPainted(out) ? out : null;
  }

  // Colour painting that names an Ink slot past the slots set up now.
  function missingInks(paint, slots) {
    if (!paint) return [];
    return Object.keys(counts(paint.colour)).map(Number).filter((v) => v > slots).sort((a, b) => a - b);
  }

  // '#rrggbb' to [r, g, b] from 0 to 1, for drawing an Ink slot's colour.
  function rgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return [0.6, 0.6, 0.6];
    const n = parseInt(m[1], 16);
    return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  return { KINDS, MAX_INK, MIN_RADIUS, MAX_RADIUS, clampRadius, allowed, empty, copy, centroids, reach, apply, indicesOf, counts, painted, anyPainted, follow, missingInks, rgb };
});
