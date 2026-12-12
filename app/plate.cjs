// SPDX-License-Identifier: AGPL-3.0-only
// Writes Prepare's plate as one STL file for the slicing engines, when it holds more than one
// object or one that was moved, turned or scaled. The engines take one model file and centre it
// on the bed, so the objects keep their places relative to each other. The rules are shared with
// the window in ui/lib/plate.js; the tests are in tests/plate.test.cjs.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const Plate = require('./ui/lib/plate.js');

// items: [{ path, x, y, rot, scale }] from the window. checked() throws for a file the person
// did not open; readMesh(path) gives the engine's { ok, positions, indices } for a model file.
async function writePlate(items, { checked, readMesh, dir }) {
  if (!Array.isArray(items) || !items.length) throw new Error('There is nothing on the plate.');
  if (items.length > Plate.MAX_OBJECTS) throw new Error(`A plate holds up to ${Plate.MAX_OBJECTS} objects here.`);
  const meshes = new Map();
  const objects = [];
  for (const raw of items) {
    const file = checked(raw && raw.path);
    if (!meshes.has(file)) {
      const res = await readMesh(file);
      if (!res || !res.ok || !Array.isArray(res.positions) || !Array.isArray(res.indices)) {
        throw new Error(`${path.basename(file)} could not be read for the plate${res && res.error ? `: ${res.error}` : '.'}`);
      }
      meshes.set(file, { positions: Plate.localize(res.positions).positions, indices: res.indices });
    }
    objects.push({ ...meshes.get(file), item: Plate.cleanItem(raw) });
  }
  const first = checked(items[0].path);
  const out = path.join(dir, 'plate', `${path.basename(first, path.extname(first))}.stl`);
  await fs.promises.mkdir(path.dirname(out), { recursive: true });
  await fs.promises.writeFile(out, Plate.toStl(objects));
  return out;
}

module.exports = { writePlate };
