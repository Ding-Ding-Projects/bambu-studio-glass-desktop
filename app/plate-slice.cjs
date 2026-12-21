// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const PLATE_MAGIC = Buffer.from('BSGPLT01');
// Version 2 also carries each object's extra volumes: cut plugs, modifiers, negative parts and
// support blockers or enforcers, as Bambu Studio keeps them on an object.
const PLATE_MAGIC_2 = Buffer.from('BSGPLT02');
// Version 3 also carries the painting on each object's first part: one byte per triangle for
// each painted kind, in the order PAINT_KINDS lists them (bits 1, 2 and 4 of a flags word).
const PLATE_MAGIC_3 = Buffer.from('BSGPLT03');
const PAINT_KINDS = ['supports', 'seam', 'colour'];
// Version 4 also carries, after the painting, the settings a Bambu Studio project keeps on each
// object (its own infill, walls, layer height), as JSON text after a byte count (0 for none).
const PLATE_MAGIC_4 = Buffer.from('BSGPLT04');
const PART_TYPES = { part: 0, negative: 1, modifier: 2, blocker: 3, enforcer: 4 };
const MAX_PARTS = 32;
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
  return Boolean(opts.positionedPlate || opts.painted || opts.objectSettings || (opts.startupMode && opts.startupMode !== 'normal') || (p &&
    (p.bedType || p.printSequence || p.spiralMode != null || p.chamberFirst || p.firstLayerSequence?.length ||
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
  // Start the chamber heater as the first command of the print, without waiting for it.
  if (p.chamberFirst != null) {
    if (typeof p.chamberFirst !== 'boolean') throw new Error('Invalid chamber heating setting.');
    if (p.chamberFirst) settings.chamberFirst = true;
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
  // The painted kinds of each object, each one byte per triangle of the object's first part.
  const paintOf = objects.map((o) => PAINT_KINDS.filter((k) => o.paint && o.paint[k]).map((k) => {
    if (o.paint[k].length !== o.indices.length / 3) throw new Error('The painting does not match the object it was painted on.');
    return k;
  }));
  const ownOf = objects.map((o) => Buffer.from(o.objectSettings && Object.keys(o.objectSettings).length ? JSON.stringify(o.objectSettings) : ''));
  const own = ownOf.some((b) => b.length);
  const painted = own || paintOf.some((kinds) => kinds.length);
  const extras = painted || objects.some((o) => Array.isArray(o.parts) && o.parts.length);
  const magic = own ? PLATE_MAGIC_4 : painted ? PLATE_MAGIC_3 : extras ? PLATE_MAGIC_2 : PLATE_MAGIC;
  const settingsOf = objects.map((o) => (o.parts || []).map((p) => Buffer.from(p.settings && Object.keys(p.settings).length ? JSON.stringify(p.settings) : '')));
  const byteCount = magic.length + 4 + objects.reduce((sum, object, i) =>
    sum + 16 + names[i].length + 4 * (object.positions.length + object.indices.length) +
    (extras ? 4 + (object.parts || []).reduce((n, p, k) => n + 16 + settingsOf[i][k].length + 4 * (p.positions.length + p.indices.length), 0) : 0) +
    (painted ? 4 + paintOf[i].length * (object.indices.length / 3) : 0) + (own ? 4 + ownOf[i].length : 0), 0);
  if (byteCount > MAX_BYTES) throw new Error('The combined plate geometry exceeds 256 MiB.');
  const out = Buffer.allocUnsafe(byteCount);
  magic.copy(out);
  let offset = out.writeUInt32LE(objects.length, magic.length);
  const writePoints = (positions, m) => {
    for (let j = 0; j < positions.length; j += 3) {
      const [x, y, z] = [positions[j], positions[j + 1], positions[j + 2]];
      offset = out.writeFloatLE(m[0] * x + m[4] * y + m[8] * z + m[12], offset);
      offset = out.writeFloatLE(m[1] * x + m[5] * y + m[9] * z + m[13], offset);
      offset = out.writeFloatLE(m[2] * x + m[6] * y + m[10] * z + m[14], offset);
    }
  };
  for (const [i, { positions, indices, item, inkSlot, parts = [] }] of objects.entries()) {
    if (!Number.isInteger(inkSlot) || inkSlot < 1 || inkSlot > MAX_INKS) throw new Error('Invalid object Ink slot.');
    if (positions.length > MAX_COORDS || indices.length > MAX_INDICES) throw new Error('An object is too large to slice.');
    if (parts.length > MAX_PARTS) throw new Error(`An object holds up to ${MAX_PARTS} extra parts.`);
    const name = names[i];
    offset = out.writeUInt32LE(name.length, offset);
    offset = out.writeUInt32LE(positions.length / 3, offset);
    offset = out.writeUInt32LE(indices.length / 3, offset);
    offset = out.writeUInt32LE(inkSlot, offset);
    offset += name.copy(out, offset);
    const { lift } = Plate.placed(item, positions);
    // Extra parts sit in the object's own frame, so they move, turn and scale with it.
    const m = Plate.matrix(item, lift);
    writePoints(positions, m);
    for (const index of indices) offset = out.writeUInt32LE(index, offset);
    if (!extras) continue;
    offset = out.writeUInt32LE(parts.length, offset);
    for (const [k, part] of parts.entries()) {
      if (!(part.type in PART_TYPES)) throw new Error('Invalid extra part type.');
      if (part.positions.length > MAX_COORDS || part.indices.length > MAX_INDICES) throw new Error('An extra part is too large to slice.');
      offset = out.writeUInt32LE(PART_TYPES[part.type], offset);
      offset = out.writeUInt32LE(settingsOf[i][k].length, offset);
      offset += settingsOf[i][k].copy(out, offset);
      offset = out.writeUInt32LE(part.positions.length / 3, offset);
      offset = out.writeUInt32LE(part.indices.length / 3, offset);
      writePoints(part.positions, m);
      for (const index of part.indices) offset = out.writeUInt32LE(index, offset);
    }
    if (!painted) continue;
    offset = out.writeUInt32LE(paintOf[i].reduce((flags, k) => flags | (1 << PAINT_KINDS.indexOf(k)), 0), offset);
    for (const k of paintOf[i]) {
      out.set(objects[i].paint[k], offset);
      offset += objects[i].paint[k].length;
    }
    if (!own) continue;
    offset = out.writeUInt32LE(ownOf[i].length, offset);
    offset += ownOf[i].copy(out, offset);
  }
  return out;
}

function sliceProtocolMatches(result, opts = {}) {
  const args = plateSliceArgs(opts);
  if (!args.length && !requiresFullSlice(opts)) return true;
  return result?.plate_protocol === 1 &&
    (!opts.positionedPlate || result.positioned_plate === true) &&
    (!opts.painted || result.plate_paint === 1) &&
    (!opts.objectSettings || result.plate_object_settings === 1) &&
    (!opts.plateSettings?.chamberFirst || result.chamber_first_asked === true) &&
    result.startup_mode === (opts.startupMode ?? 'normal') &&
    result.plate_name === cleanPlateName(opts.plateSettings?.name);
}

module.exports = { PART_TYPES, PAINT_KINDS, MAX_PARTS, sliceProtocolMatches, cleanPlateName, requiresFullSlice, plateSliceArgs, plateMeshBuffer };
