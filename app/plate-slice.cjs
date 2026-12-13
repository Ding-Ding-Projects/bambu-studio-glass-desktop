// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const PLATE_MAGIC = Buffer.from('BSGPLT01');
const MAX_COORDS = 9_000_000;
const MAX_INDICES = 18_000_000;
const MAX_BYTES = 256 * 1024 * 1024;
const MAX_INKS = 32;
const STARTUP_MODES = new Set(['normal', 'express', 'super-express']);
const BED_TYPES = new Set(['Cool Plate', 'Engineering Plate', 'High Temp Plate', 'Textured PEI Plate', 'Supertack Plate', '3D Effect Plate']);

const cleanPlateName = (name) => typeof name === 'string' && Buffer.byteLength(name) <= 800 &&
  !/[\u0000-\u001f\u007f]/u.test(name) ? name.trim() : '';

function requiresFullSlice(opts = {}) {
  const p = opts.plateSettings;
  return Boolean(opts.positionedPlate || (opts.startupMode && opts.startupMode !== 'normal') || (p &&
    (p.bedType || p.printSequence || p.spiralMode != null || p.firstLayerSequence?.length ||
      p.otherLayersSequence?.length || p.inkGrouping?.length)));
}

function plateSliceArgs(opts = {}) {
  const args = [];
  const mode = opts.startupMode ?? 'normal';
  if (!STARTUP_MODES.has(mode)) throw new Error('Choose Normal, Express, or Super Express startup.');
  if (mode !== 'normal') {
    const manual = opts.overrides?.lubricate_mode;
    if (manual != null && ![false, 0, '0', 'false'].includes(manual)) {
      throw new Error('Turn off Lubricate mode before selecting a quick startup.');
    }
    // The stock process may default to Lubricate. Fast preparation explicitly excludes it.
    args.push('--startup-mode', mode, '--set', 'lubricate_mode=0');
  }
  const p = opts.plateSettings;
  if (p == null) return args;
  if (typeof p !== 'object' || Array.isArray(p)) throw new Error('Invalid plate settings.');
  const name = cleanPlateName(p.name);
  if (p.name != null && typeof p.name !== 'string') throw new Error('Invalid plate name.');
  if (p.name?.trim() && !name) throw new Error('The plate name contains unsupported characters or is too long.');
  if (name) args.push('--plate-name', name);
  const settings = {};
  if (p.bedType != null && p.bedType !== '') {
    if (!BED_TYPES.has(p.bedType)) throw new Error('Choose a supported Bambu build plate.');
    settings.bedType = p.bedType;
  }
  if (p.printSequence != null && p.printSequence !== '') {
    if (!['by layer', 'by object'].includes(p.printSequence)) throw new Error('Invalid print sequence.');
    settings.printSequence = p.printSequence;
  }
  if (p.spiralMode != null) {
    if (typeof p.spiralMode !== 'boolean') throw new Error('Invalid spiral mode setting.');
    settings.spiralMode = p.spiralMode;
  }

  const inks = (list, unique, label) => {
    if (!Array.isArray(list) || list.length > MAX_INKS ||
        list.some((i) => !Number.isInteger(i) || i < 1 || i > MAX_INKS) ||
        (unique && new Set(list).size !== list.length)) {
      throw new Error(`Invalid ${label}.`);
    }
    return list;
  };
  if (p.firstLayerSequence != null) {
    const row = inks(p.firstLayerSequence, true, 'first-layer Ink sequence');
    if (row.length) settings.firstLayerSequence = row;
  }
  if (p.inkGrouping != null) {
    const row = inks(p.inkGrouping, false, 'Ink grouping');
    if (row.length) settings.inkGrouping = row;
  }
  if (p.otherLayersSequence != null) {
    if (!Array.isArray(p.otherLayersSequence) || p.otherLayersSequence.length > 64) {
      throw new Error('Invalid other-layer Ink sequences.');
    }
    let last = 1;
    const rows = p.otherLayersSequence.map((row) => {
      if (!Array.isArray(row) || row.length < 3) throw new Error('Each Ink sequence needs a layer range and Ink order.');
      const [start, end, ...slots] = row;
      if (!Number.isInteger(start) || !Number.isInteger(end) || start <= last || end < start || end > 2147483646) {
        throw new Error('Layer ranges must be in order, without overlaps, and start at layer 2 or later.');
      }
      last = end;
      return [start, end, ...inks(slots, true, 'other-layer Ink sequence')];
    });
    if (rows.length) settings.otherLayersSequence = rows;
  }
  if (Object.keys(settings).length) args.push('--plate-settings', JSON.stringify(settings));
  return args;
}

function plateMeshBuffer(objects, Plate) {
  const names = objects.map(({ name }, i) => Buffer.from(cleanPlateName(name) || `Object ${i + 1}`));
  const byteCount = PLATE_MAGIC.length + 4 + objects.reduce((sum, object, i) =>
    sum + 16 + names[i].length + 4 * (object.positions.length + object.indices.length), 0);
  if (byteCount > MAX_BYTES) throw new Error('The combined plate geometry exceeds 256 MiB.');
  const out = Buffer.allocUnsafe(byteCount);
  PLATE_MAGIC.copy(out);
  let offset = out.writeUInt32LE(objects.length, PLATE_MAGIC.length);
  for (const [i, { positions, indices, item, inkSlot }] of objects.entries()) {
    if (!Number.isInteger(inkSlot) || inkSlot < 1 || inkSlot > MAX_INKS) throw new Error('Invalid object Ink slot.');
    if (positions.length > MAX_COORDS || indices.length > MAX_INDICES) throw new Error('An object is too large to slice.');
    const name = names[i];
    offset = out.writeUInt32LE(name.length, offset);
    offset = out.writeUInt32LE(positions.length / 3, offset);
    offset = out.writeUInt32LE(indices.length / 3, offset);
    offset = out.writeUInt32LE(inkSlot, offset);
    offset += name.copy(out, offset);
    const { lift } = Plate.placed(item, positions);
    const m = Plate.matrix(item, lift);
    for (let j = 0; j < positions.length; j += 3) {
      const [x, y, z] = [positions[j], positions[j + 1], positions[j + 2]];
      offset = out.writeFloatLE(m[0] * x + m[4] * y + m[8] * z + m[12], offset);
      offset = out.writeFloatLE(m[1] * x + m[5] * y + m[9] * z + m[13], offset);
      offset = out.writeFloatLE(m[2] * x + m[6] * y + m[10] * z + m[14], offset);
    }
    for (const index of indices) offset = out.writeUInt32LE(index, offset);
  }
  return out;
}

function sliceProtocolMatches(result, opts = {}) {
  const args = plateSliceArgs(opts);
  if (!args.length && !requiresFullSlice(opts)) return true;
  return result?.plate_protocol === 1 &&
    (!opts.positionedPlate || result.positioned_plate === true) &&
    result.startup_mode === (opts.startupMode ?? 'normal') &&
    result.plate_name === cleanPlateName(opts.plateSettings?.name);
}

module.exports = { sliceProtocolMatches, cleanPlateName, requiresFullSlice, plateSliceArgs, plateMeshBuffer };
