// SPDX-License-Identifier: AGPL-3.0-only
// Writes the placed objects for the full engine or a combined STL for the walls-only engine.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const Plate = require('./ui/lib/plate.js');
const { cleanPlateName, plateMeshBuffer } = require('./plate-slice.cjs');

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
      objects.push({ ...meshOf(raw.mesh, file ? path.basename(file) : 'the text'), item, name: name || (file ? path.basename(file) : 'Text'), inkSlot });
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
    objects.push({ ...meshes.get(file), item, name: name || path.basename(file), inkSlot });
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
  await fs.promises.writeFile(out, full ? plateMeshBuffer(objects, Plate) : Plate.toStl(objects));
  return out;
}

module.exports = { writePlate, meshOf };
