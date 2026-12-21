// SPDX-License-Identifier: AGPL-3.0-only
// Writes the placed objects for the full engine or a combined STL for the walls-only engine.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const Plate = require('./ui/lib/plate.js');
const { cleanPlateName, plateMeshBuffer, PART_TYPES, MAX_PARTS } = require('./plate-slice.cjs');

// items: [{ path, x, y, rot, scale, mesh? }] from the window. checked() throws for a file the
// person did not open; readMesh(path) gives the engine's { ok, positions, indices } for a model
// file. A part made by the Cut tool has no file of its own, so it brings its points as mesh.
const MAX_POINTS = 3000000;

function listOf(v) {
  if (Array.isArray(v)) return v;
  if (ArrayBuffer.isView(v) && !(v instanceof DataView)) return Array.from(v);
  return null;
}

// A mesh sent from the window, checked: whole triangles, finite points, indices in range.
function meshOf(raw, name) {
  const positions = listOf(raw && raw.positions), indices = listOf(raw && raw.indices);
  const bad = new Error(`A made part of ${name} could not be read for the plate.`);
  if (!positions || !indices || !positions.length || !indices.length) throw bad;
  if (positions.length % 3 || indices.length % 3 || positions.length > MAX_POINTS * 3 || indices.length > MAX_POINTS * 6) throw bad;
  if (!positions.every(Number.isFinite)) throw bad;
  const n = positions.length / 3;
  if (!indices.every((i) => Number.isInteger(i) && i >= 0 && i < n)) throw bad;
  return { positions: Plate.localize(positions).positions, indices };
}

// The settings a modifier may change, with the values the engine takes for each.
const PATTERNS = new Set(['concentric', 'zig-zag', 'grid', 'line', 'cubic', 'triangles', 'tri-hexagon', 'gyroid', 'honeycomb',
  'adaptivecubic', 'alignedrectilinear', '3dhoneycomb', 'hilbertcurve', 'archimedeanchords', 'octagramspiral', 'supportcubic',
  'lightning', 'crosshatch']);
const count = (lo, hi) => (v) => /^\d{1,4}$/.test(String(v)) && Number(v) >= lo && Number(v) <= hi;
const MODIFIER_KEYS = {
  sparse_infill_density: (v) => /^\d{1,3}%$/.test(String(v)) && parseInt(v, 10) <= 100,
  sparse_infill_pattern: (v) => PATTERNS.has(v),
  wall_loops: count(0, 1000),
  top_shell_layers: count(0, 1000),
  bottom_shell_layers: count(0, 1000),
};

function settingsOf(raw, type) {
  if (raw == null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('A modifier\'s settings could not be read.');
  const keys = Object.keys(raw);
  if (!keys.length) return null;
  if (type !== 'modifier') throw new Error('Only a modifier changes settings.');
  if (keys.length > 8) throw new Error('A modifier changes up to 8 settings.');
  const out = {};
  for (const key of keys) {
    if (!Object.hasOwn(MODIFIER_KEYS, key) || !MODIFIER_KEYS[key](raw[key])) throw new Error(`A modifier cannot set ${String(key).slice(0, 40)} to that value.`);
    out[key] = String(raw[key]);
  }
  return out;
}

// Extra volumes on an object (cut plugs and holes, modifiers, support blockers and enforcers),
// already in the object's own frame. They are not moved to its middle.
function partsOf(raw, name) {
  if (raw == null) return [];
  if (!Array.isArray(raw) || raw.length > MAX_PARTS) throw new Error(`${name} holds up to ${MAX_PARTS} extra parts.`);
  return raw.map((p) => {
    if (!p || !Object.hasOwn(PART_TYPES, p.type)) throw new Error(`An extra part of ${name} could not be read.`);
    const positions = listOf(p.mesh && p.mesh.positions), indices = listOf(p.mesh && p.mesh.indices);
    const bad = new Error(`An extra part of ${name} could not be read for the plate.`);
    if (!positions || !indices || !positions.length || !indices.length) throw bad;
    if (positions.length % 3 || indices.length % 3 || positions.length > MAX_POINTS * 3 || indices.length > MAX_POINTS * 6) throw bad;
    if (!positions.every(Number.isFinite)) throw bad;
    const n = positions.length / 3;
    if (!indices.every((i) => Number.isInteger(i) && i >= 0 && i < n)) throw bad;
    return { type: p.type, positions, indices, settings: settingsOf(p.settings, p.type) };
  });
}

// The support, seam and colour painting on an object, checked against its triangles: one value
// per triangle, 1 or 2 for supports and seam, an Ink slot from 1 to 16 for colour, 0 unpainted.
// Kinds with nothing painted are left out; null when nothing is painted at all.
const PAINT_LIMITS = { supports: 2, seam: 2, colour: 16 };

function paintOf(raw, triangles, name) {
  if (raw == null) return null;
  const bad = new Error(`The painting on ${name} could not be read. Paint it again before slicing.`);
  if (typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some((k) => !Object.hasOwn(PAINT_LIMITS, k))) throw bad;
  const out = {};
  for (const [kind, limit] of Object.entries(PAINT_LIMITS)) {
    if (raw[kind] == null) continue;
    const values = listOf(raw[kind]);
    if (!values || values.length !== triangles) {
      throw new Error(`The painting on ${name} does not match its shape. Paint it again before slicing.`);
    }
    if (!values.every((v) => Number.isInteger(v) && v >= 0 && v <= limit)) throw bad;
    if (values.some((v) => v)) out[kind] = Uint8Array.from(values);
  }
  return Object.keys(out).length ? out : null;
}

// The settings a Bambu Studio project keeps on an object, as text by the slicing library's own
// key names. The engine applies the object and region settings among them; null when there are none.
function objectSettingsOf(raw, name) {
  if (raw == null) return null;
  const bad = new Error(`The settings of ${name} could not be read.`);
  if (typeof raw !== 'object' || Array.isArray(raw)) throw bad;
  const entries = Object.entries(raw);
  if (entries.length > 128) throw bad;
  const out = {};
  for (const [key, value] of entries) {
    if (!/^[a-z][a-z0-9_]{0,79}$/.test(key) || key === 'extruder') throw bad;
    const text = typeof value === 'number' ? String(value) : value;
    if (typeof text !== 'string' || text.length > 2000 || /[\0\r\n]/.test(text)) throw bad;
    out[key] = text;
  }
  return entries.length ? out : null;
}

async function writePlate(items, { checked, readMesh, dir, format, plateName }) {
  if (!Array.isArray(items) || !items.length) throw new Error('There is nothing on the plate.');
  if (items.length > Plate.MAX_OBJECTS) throw new Error(`A plate holds up to ${Plate.MAX_OBJECTS} objects here.`);
  const meshes = new Map();
  const objects = [];
  for (const raw of items) {
    const item = Plate.cleanItem(raw);
    const inkSlot = raw?.inkSlot ?? 1;
    const name = cleanPlateName(raw?.name);
    // Text made in the app has no file; any other object must come from a file the person opened.
    if (raw && raw.mesh) {
      const file = raw.path == null ? null : checked(raw.path);
      const label = name || (file ? path.basename(file) : 'Text');
      const mesh = meshOf(raw.mesh, file ? path.basename(file) : 'the text');
      objects.push({ ...mesh, item, name: label, inkSlot, parts: partsOf(raw.parts, label), paint: paintOf(raw.paint, mesh.indices.length / 3, label),
        objectSettings: objectSettingsOf(raw.objectSettings, label) });
      continue;
    }
    const file = checked(raw && raw.path);
    if (!meshes.has(file)) {
      const res = await readMesh(file);
      if (!res || !res.ok || !Array.isArray(res.positions) || !Array.isArray(res.indices)) {
        throw new Error(`${path.basename(file)} could not be read for the plate${res && res.error ? `: ${res.error}` : '.'}`);
      }
      meshes.set(file, { positions: Plate.localize(res.positions).positions, indices: res.indices });
    }
    const label = name || path.basename(file);
    objects.push({ ...meshes.get(file), item, name: label, inkSlot, parts: partsOf(raw && raw.parts, label),
      paint: paintOf(raw && raw.paint, meshes.get(file).indices.length / 3, label), objectSettings: objectSettingsOf(raw && raw.objectSettings, label) });
  }
  const named = items.find((i) => i && i.path != null);
  const first = named ? checked(named.path) : null;
  const full = format === 'full';
  const name = cleanPlateName(plateName) || (first ? path.basename(first, path.extname(first)) : 'Text plate');
  let stem = name.replace(/[<>:"/\\|?*]/g, '_').replace(/^[. ]+|[. ]+$/g, '').slice(0, 100) || 'Plate';
  if (/^(?:CON|PRN|AUX|NUL|(?:COM|LPT)[1-9¹²³])(?:\.|$)/i.test(stem)) stem = `Plate ${stem}`;
  if (full) await fs.promises.mkdir(dir, { recursive: true });
  const parent = full ? await fs.promises.mkdtemp(path.join(dir, 'plate-')) : path.join(dir, 'plate');
  const out = path.join(parent, `${stem}.${full ? 'bsgp' : 'stl'}`);
  await fs.promises.mkdir(path.dirname(out), { recursive: true });
  // The walls-only engine has no extra volumes, so its STL keeps cut plugs and drops the rest.
  const stlObjects = () => objects.flatMap((o) => [o, ...o.parts.filter((p) => p.type === 'part').map((p) => ({ ...p, item: o.item, liftFrom: o.positions }))]);
  await fs.promises.writeFile(out, full ? plateMeshBuffer(objects, Plate) : Plate.toStl(stlObjects()));
  return out;
}

module.exports = { writePlate, meshOf, partsOf, settingsOf, paintOf, objectSettingsOf };
