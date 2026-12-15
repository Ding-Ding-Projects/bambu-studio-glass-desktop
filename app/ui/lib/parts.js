// Extra parts on an object, as Bambu Studio keeps them in its object list: modifiers with their
// own settings, negative parts that take their shape out of the object, support blockers and
// enforcers, and plain parts such as a cut plug. Each part lives in its object's own frame, so it
// moves, turns and scales with it. Shapes are made here; a cut connector brings its own mesh.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgParts = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const TYPES = {
    modifier: { label: 'Modifier', icon: 'tune', color: [0.98, 0.77, 0.25], help: 'Prints the inside of its shape with its own settings.' },
    negative: { label: 'Negative part', icon: 'minus', color: [0.62, 0.66, 0.78], help: 'Takes its shape out of the object, for a hole or a pocket.' },
    blocker: { label: 'Support blocker', icon: 'stop', color: [1, 0.38, 0.38], help: 'No supports are made inside it.' },
    enforcer: { label: 'Support enforcer', icon: 'shield', color: [0.24, 0.86, 0.56], help: 'Supports are made where it overlaps, even with supports off.' },
    part: { label: 'Part', icon: 'plug', color: [0.16, 0.9, 1], help: 'Printed with the object, as a cut plug is.' },
  };
  const ADD = ['modifier', 'negative', 'blocker', 'enforcer'];
  const SHAPES = { box: 'Box', cylinder: 'Cylinder', sphere: 'Sphere' };
  const MAX = 32;

  // The settings a modifier may change. Blank means the object's own value.
  const PATTERNS = ['grid', 'gyroid', 'honeycomb', 'cubic', 'adaptivecubic', 'triangles', 'tri-hexagon', 'line', 'zig-zag',
    'concentric', '3dhoneycomb', 'lightning', 'crosshatch', 'alignedrectilinear', 'hilbertcurve', 'archimedeanchords', 'octagramspiral', 'supportcubic'];
  const PATTERN_NAMES = { grid: 'Grid', gyroid: 'Gyroid', honeycomb: 'Honeycomb', cubic: 'Cubic', adaptivecubic: 'Adaptive cubic',
    triangles: 'Triangles', 'tri-hexagon': 'Tri-hexagon', line: 'Line', 'zig-zag': 'Rectilinear', concentric: 'Concentric',
    '3dhoneycomb': '3D honeycomb', lightning: 'Lightning', crosshatch: 'Cross hatch', alignedrectilinear: 'Aligned rectilinear',
    hilbertcurve: 'Hilbert curve', archimedeanchords: 'Archimedean chords', octagramspiral: 'Octagram spiral', supportcubic: 'Support cubic' };
  const SETTINGS = [
    { key: 'sparse_infill_density', label: 'Infill density', unit: '%', min: 0, max: 100 },
    { key: 'sparse_infill_pattern', label: 'Infill pattern', choices: PATTERNS },
    { key: 'wall_loops', label: 'Wall loops', unit: '', min: 0, max: 1000 },
    { key: 'top_shell_layers', label: 'Top shell layers', unit: '', min: 0, max: 1000 },
    { key: 'bottom_shell_layers', label: 'Bottom shell layers', unit: '', min: 0, max: 1000 },
  ];

  // A setting as typed into its field, or null to leave it to the object. Throws for a bad value.
  function settingValue(key, raw) {
    const s = SETTINGS.find((x) => x.key === key);
    if (!s) throw new Error(`A modifier cannot change ${key}.`);
    const text = String(raw ?? '').trim().replace(/%$/, '');
    if (!text) return null;
    if (s.choices) {
      if (!s.choices.includes(text)) throw new Error(`Pick an ${s.label.toLowerCase()} from the list.`);
      return text;
    }
    const n = Number(text);
    if (!Number.isInteger(n) || n < s.min || n > s.max) throw new Error(`${s.label} goes from ${s.min} to ${s.max}${s.unit}.`);
    return key === 'sparse_infill_density' ? `${n}%` : String(n);
  }

  // Closed meshes. Every face winds anticlockwise seen from outside.
  function box(x0, y0, z0, x1, y1, z1) {
    return {
      positions: Float32Array.from([x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1]),
      indices: Uint32Array.from([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]),
    };
  }
  // An upright prism round (cx, cy) from z0 to z1: n sides, or 4 for a square peg.
  function prism(cx, cy, rx, ry, z0, z1, n = 32) {
    const pos = [], idx = [];
    const square = n === 4;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + (square ? Math.PI / 4 : 0);
      const k = square ? Math.SQRT2 : 1;
      pos.push(cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k, z0);
    }
    for (let i = 0; i < n; i++) pos.push(pos[i * 3], pos[i * 3 + 1], z1);
    const b = n * 2, t = n * 2 + 1;
    pos.push(cx, cy, z0, cx, cy, z1);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      idx.push(b, j, i, t, n + i, n + j, i, j, n + j, i, n + j, n + i);
    }
    return { positions: Float32Array.from(pos), indices: Uint32Array.from(idx) };
  }
  function sphere(cx, cy, cz, rx, ry, rz, rings = 12, segs = 24) {
    const pos = [cx, cy, cz - rz], idx = [];
    for (let r = 1; r < rings; r++) {
      const v = Math.PI * (r / rings - 0.5), c = Math.cos(v), s = Math.sin(v);
      for (let k = 0; k < segs; k++) { const a = (k / segs) * Math.PI * 2; pos.push(cx + Math.cos(a) * c * rx, cy + Math.sin(a) * c * ry, cz + s * rz); }
    }
    pos.push(cx, cy, cz + rz);
    const top = pos.length / 3 - 1, at = (r, k) => 1 + (r - 1) * segs + (k % segs);
    for (let k = 0; k < segs; k++) idx.push(0, at(1, k + 1), at(1, k));
    for (let r = 1; r < rings - 1; r++) for (let k = 0; k < segs; k++) {
      idx.push(at(r, k), at(r, k + 1), at(r + 1, k + 1), at(r, k), at(r + 1, k + 1), at(r + 1, k));
    }
    for (let k = 0; k < segs; k++) idx.push(top, at(rings - 1, k), at(rings - 1, k + 1));
    return { positions: Float32Array.from(pos), indices: Uint32Array.from(idx) };
  }

  // The mesh of a part, made once and kept while its shape, size and place stay the same.
  const made = new WeakMap();
  function mesh(part) {
    if (part.shape === 'mesh') return part.mesh;
    const key = `${part.shape}|${part.size.join(',')}|${part.at.join(',')}`;
    const old = made.get(part);
    if (old && old.key === key) return old.mesh;
    const [sx, sy, sz] = part.size.map((v) => v / 2), [x, y, z] = part.at;
    const m = part.shape === 'cylinder' ? prism(x, y, sx, sy, z - sz, z + sz)
      : part.shape === 'sphere' ? sphere(x, y, z, sx, sy, sz)
        : box(x - sx, y - sy, z - sz, x + sx, y + sy, z + sz);
    made.set(part, { key, mesh: m });
    return m;
  }

  // A new part of a kind in the middle of an object whose own bounds are box, half its size.
  function make(type, shape, bounds, id) {
    if (!TYPES[type]) throw new Error('Unknown part type.');
    const size = bounds.size.map((v) => Math.max(1, Math.round(v * 5) / 10));
    const at = [0, 1, 2].map((k) => Math.round((bounds.min[k] + bounds.max[k]) * 50) / 100);
    return { id, type, shape: SHAPES[shape] ? shape : 'box', size, at, settings: {} };
  }

  const count = (parts, type) => (parts || []).filter((p) => p.type === type).length;
  const name = (parts, part) => `${TYPES[part.type].label} ${(parts || []).filter((p) => p.type === part.type).indexOf(part) + 1}`;
  // One line for an object's parts, as the list shows it.
  function summary(parts) {
    if (!parts || !parts.length) return '';
    return Object.keys(TYPES).map((t) => [t, count(parts, t)]).filter(([, n]) => n)
      .map(([t, n]) => `${n} ${TYPES[t].label.toLowerCase()}${n > 1 ? 's' : ''}`).join(', ');
  }
  function settingsText(part) {
    const s = part.settings || {};
    return SETTINGS.filter((x) => s[x.key] != null).map((x) => `${x.label} ${x.key === 'sparse_infill_pattern' ? PATTERN_NAMES[s[x.key]] : s[x.key]}`).join(', ');
  }

  // For the engine: the parts as meshes in the object's frame, with a modifier's settings.
  function forEngine(parts) {
    return (parts || []).map((p) => {
      const m = mesh(p);
      const settings = p.type === 'modifier' && p.settings && Object.keys(p.settings).length ? { ...p.settings } : undefined;
      return { type: p.type, mesh: { positions: Array.from(m.positions), indices: Array.from(m.indices) }, ...(settings ? { settings } : {}) };
    });
  }

  // A copy that can be stored and read back, for Undo and for the project.
  function copy(parts) {
    return (parts || []).map((p) => ({
      ...p, size: p.size && p.size.slice(), at: p.at && p.at.slice(), settings: { ...(p.settings || {}) },
      ...(p.shape === 'mesh' ? { mesh: { positions: Float32Array.from(p.mesh.positions), indices: Uint32Array.from(p.mesh.indices) } } : {}),
    }));
  }
  // A part read back from a saved project, checked; null when it cannot be used.
  function restore(raw, id) {
    if (!raw || !TYPES[raw.type]) return null;
    const nums = (a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite);
    const settings = {};
    if (raw.type === 'modifier' && raw.settings && typeof raw.settings === 'object') {
      for (const s of SETTINGS) {
        try { const v = settingValue(s.key, raw.settings[s.key]); if (v != null) settings[s.key] = v; } catch { /* leave it to the object */ }
      }
    }
    if (raw.shape === 'mesh') {
      const p = raw.mesh && raw.mesh.positions, i = raw.mesh && raw.mesh.indices;
      if (!p || !i || !p.length || p.length % 3 || i.length % 3) return null;
      const n = p.length / 3;
      if (!Array.from(p).every(Number.isFinite) || !Array.from(i).every((v) => Number.isInteger(v) && v >= 0 && v < n)) return null;
      return { id, type: raw.type, shape: 'mesh', mesh: { positions: Float32Array.from(p), indices: Uint32Array.from(i) }, settings, label: typeof raw.label === 'string' ? raw.label.slice(0, 60) : undefined };
    }
    if (!SHAPES[raw.shape] || !nums(raw.size) || !nums(raw.at) || raw.size.some((v) => v <= 0)) return null;
    return { id, type: raw.type, shape: raw.shape, size: raw.size.slice(), at: raw.at.slice(), settings };
  }
  // For saving: plain arrays, no typed arrays.
  function save(parts) {
    return (parts || []).map((p) => ({
      type: p.type, shape: p.shape, settings: { ...(p.settings || {}) },
      ...(p.shape === 'mesh' ? { mesh: { positions: Array.from(p.mesh.positions), indices: Array.from(p.mesh.indices) }, label: p.label }
        : { size: p.size.slice(), at: p.at.slice() }),
    }));
  }

  // Moves a mesh by (dx, dy, dz).
  function shift(m, d) {
    const p = Float32Array.from(m.positions);
    for (let i = 0; i < p.length; i += 3) { p[i] += d[0]; p[i + 1] += d[1]; p[i + 2] += d[2]; }
    return { positions: p, indices: m.indices };
  }

  // ---------- Cut connectors ----------
  // Bambu Studio's cut adds connectors on the cut face so the two parts line up when glued. A
  // plug stands on the lower part and leaves a hole, a little wider, in the top part. A dowel
  // leaves a hole in both parts and comes as its own pin to print. Placed on a cut face that lies
  // flat at height z, whose points span min to max: 1 in the middle, 2 apart on the long side, or
  // 4 round the middle.
  const CONNECTORS = { none: 'None', plug: 'Plug', dowel: 'Dowel' };
  const LAYOUTS = [1, 2, 4];
  function spots(min, max, n) {
    const cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2, ex = (max[0] - min[0]) / 4, ey = (max[1] - min[1]) / 4;
    if (n === 1) return [[cx, cy]];
    if (n === 2) return ex >= ey ? [[cx - ex, cy], [cx + ex, cy]] : [[cx, cy - ey], [cx, cy + ey]];
    return [[cx - ex, cy - ey], [cx + ex, cy - ey], [cx + ex, cy + ey], [cx - ex, cy + ey]];
  }
  // opts: { kind, shape ('round' or 'square'), size (across, mm), depth (mm), clearance (mm), count }.
  // Returns { lower: [parts], upper: [parts], dowel: mesh or null } or { error }.
  function connectors(face, opts) {
    const o = { kind: 'plug', shape: 'round', size: 5, depth: 6, clearance: 0.2, count: 1, ...opts };
    if (o.kind === 'none' || !CONNECTORS[o.kind]) return { lower: [], upper: [], dowel: null };
    if (!LAYOUTS.includes(o.count)) return { error: 'Pick 1, 2 or 4 connectors.' };
    if (!(o.size >= 1 && o.size <= 50) || !(o.depth >= 1 && o.depth <= 50) || !(o.clearance >= 0 && o.clearance <= 2)) {
      return { error: 'Connectors go from 1 to 50 mm across and deep, with up to 2 mm of play.' };
    }
    const span = Math.min(face.max[0] - face.min[0], face.max[1] - face.min[1]);
    const room = o.count === 1 ? span : span / 2;
    if (!(o.size + 2 * o.clearance < room * 0.8)) return { error: `The connectors are too big for this cut face. Try ${Math.max(1, Math.floor(room * 0.7))} mm or fewer of them.` };
    const sides = o.shape === 'square' ? 4 : 32;
    const z = face.z, r = o.size / 2, h = r + o.clearance;
    const peg = (x, y, rad, z0, z1) => prism(x, y, rad, rad, z0, z1, sides);
    const lower = [], upper = [];
    let pins = [];
    for (const [x, y] of spots(face.min, face.max, o.count)) {
      if (o.kind === 'plug') {
        // The plug sinks a little into the lower part so the two print as one.
        lower.push({ type: 'part', shape: 'mesh', label: 'Plug', mesh: peg(x, y, r, z - 0.4, z + o.depth), settings: {} });
        upper.push({ type: 'negative', shape: 'mesh', label: 'Plug hole', mesh: peg(x, y, h, z - 0.5, z + o.depth + o.clearance), settings: {} });
      } else {
        lower.push({ type: 'negative', shape: 'mesh', label: 'Dowel hole', mesh: peg(x, y, h, z - o.depth - o.clearance, z + 0.5), settings: {} });
        upper.push({ type: 'negative', shape: 'mesh', label: 'Dowel hole', mesh: peg(x, y, h, z - 0.5, z + o.depth + o.clearance), settings: {} });
        pins.push([x, y]);
      }
    }
    // The dowels stand side by side as one object, each as long as both holes are deep.
    let dowel = null;
    if (pins.length) {
      const pos = [], idx = [];
      pins.forEach((_, k) => {
        const m = peg(k * (o.size + 3), 0, r, 0, o.depth * 2);
        const base = pos.length / 3;
        pos.push(...m.positions);
        idx.push(...Array.from(m.indices, (i) => i + base));
      });
      dowel = { positions: Float32Array.from(pos), indices: Uint32Array.from(idx) };
    }
    return { lower, upper, dowel };
  }

  // The flat cut face of a part: the points at its lowest (top part) or highest (lower part) z.
  function face(positions, highest) {
    let z = highest ? -Infinity : Infinity;
    for (let i = 2; i < positions.length; i += 3) z = highest ? Math.max(z, positions[i]) : Math.min(z, positions[i]);
    const min = [Infinity, Infinity], max = [-Infinity, -Infinity];
    for (let i = 0; i < positions.length; i += 3) {
      if (Math.abs(positions[i + 2] - z) > 1e-3) continue;
      for (let k = 0; k < 2; k++) { min[k] = Math.min(min[k], positions[i + k]); max[k] = Math.max(max[k], positions[i + k]); }
    }
    return { z, min, max };
  }

  return { TYPES, ADD, SHAPES, MAX, SETTINGS, PATTERNS, PATTERN_NAMES, CONNECTORS, LAYOUTS,
    settingValue, box, prism, sphere, mesh, make, count, name, summary, settingsText, forEngine, copy, restore, save, shift, spots, connectors, face };
});
