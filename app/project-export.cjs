// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const Plate = require('./ui/lib/plate.js');
const Parts = require('./ui/lib/parts.js');
const { plateSliceArgs } = require('./plate-slice.cjs');
const { zip } = require('./zip.cjs');
const { objectSettingsOf } = require('./plate.cjs');

const LAYOUT_ENTRY = 'Metadata/glass_layout.json';
const FORMAT = 'bambu-studio-glass-layout';
const MAX_PLATES = 36;
const MAX_VERTICES = 400_000;
const MAX_TRIANGLES = 400_000;
const MAX_LAYOUT = 5 * 1024 * 1024;
const MAX_XML = 64 * 1024 * 1024;
const esc = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const meta = (key, value) => '<metadata key="' + key + '" value="' + esc(value) + '"/>';
const list = (value) => Array.isArray(value) || ArrayBuffer.isView(value) && !(value instanceof DataView);
const number = (value, low, high) => typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high;
const integer = (value, low, high) => Number.isInteger(value) && number(value, low, high);

function text(value, limit, fallback = '', multiline = false) {
  if (value == null || value === '') return fallback;
  if (typeof value !== 'string' || Buffer.byteLength(value) > limit ||
      (multiline ? /[\u0000-\u0008\u000b-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/).test(value) ||
      /(?:^|\s)(?:[a-z]:[\\/]|\\\\|\/(?:home|users|tmp|var)\/)/i.test(value)) throw new Error('A layout label or profile name is invalid.');
  return value;
}

function settingsOf(input, name) {
  if (input == null) return settingsOf({}, name);
  if (typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid plate settings.');
  const fields = ['name', 'locked', 'bedType', 'printSequence', 'spiralMode', 'chamberFirst', 'firstLayerSequence', 'otherLayersSequence', 'inkGrouping'];
  if (Object.keys(input).some((key) => !fields.includes(key))) throw new Error('This layout contains a plate setting that cannot be saved.');
  if (input.locked != null && typeof input.locked !== 'boolean') throw new Error('Invalid plate lock setting.');
  const settings = { name, locked: input.locked === true, bedType: input.bedType || '', printSequence: input.printSequence || '',
    spiralMode: input.spiralMode ?? null, chamberFirst: input.chamberFirst === true, firstLayerSequence: input.firstLayerSequence ?? [],
    otherLayersSequence: input.otherLayersSequence ?? [], inkGrouping: input.inkGrouping ?? [] };
  plateSliceArgs({ plateSettings: settings });
  return settings;
}

function textObject(raw) {
  if (raw == null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw) || !number(raw.size, .01, 1000) || !number(raw.depth, .01, 1000) ||
      typeof raw.bold !== 'boolean' || typeof raw.italic !== 'boolean') throw new Error('Invalid editable text settings.');
  return { text: text(raw.text, 4096, '', true), font: text(raw.font, 200), size: raw.size, depth: raw.depth, bold: raw.bold, italic: raw.italic };
}

function transform(raw) {
  if (!raw || !number(raw.x, -2000, 4000) || !number(raw.y, -2000, 4000) ||
      !Array.isArray(raw.rot) || raw.rot.length !== 3 || !raw.rot.every((n) => number(n, -180, 180)) ||
      !Array.isArray(raw.scale) || raw.scale.length !== 3 || !raw.scale.every((n) => number(n, .01, 100))) {
    throw new Error('Invalid object position, rotation or scale.');
  }
  return Plate.cleanItem(raw);
}

function paintOf(raw, faces) {
  if (raw == null) return null;
  const output = {};
  for (const [channel, highest] of [['supports', 2], ['seam', 2], ['colour', 16]]) {
    const values = raw[channel];
    if (!list(values) || values.length !== faces || !Array.from(values).every((n) => integer(n, 0, highest))) {
      throw new Error('The paint assignments do not match the mesh triangles.');
    }
    output[channel] = Array.from(values);
  }
  return output;
}

// Modifiers, holes and support shapes inside an object, in the object's own frame. A shape made
// by a cut is kept as its mesh, up to 60,000 points.
function partsOf(raw) {
  if (raw == null) return [];
  if (!Array.isArray(raw) || raw.length > Parts.MAX) throw new Error('Invalid object parts.');
  return raw.map((part) => {
    const mesh = part?.shape === 'mesh' ? part.mesh : null;
    if (mesh && (!list(mesh.positions) || !list(mesh.indices) || mesh.positions.length > 180_000 || mesh.indices.length > 360_000 ||
        !Array.from(mesh.positions).every((value) => number(value, -100_000, 100_000)))) throw new Error('Invalid object part mesh.');
    if (!mesh && (!Array.isArray(part?.size) || !Array.isArray(part?.at) || ![...part.size, ...part.at].every((value) => number(value, -100_000, 100_000)))) throw new Error('Invalid object part.');
    const kept = Parts.restore(part, 0);
    if (!kept) throw new Error('Invalid object part.');
    return Parts.save([kept])[0];
  });
}

function objectMetadata(raw, faces) {
  if (!integer(raw?.inkSlot, 1, 32) || raw.shown != null && typeof raw.shown !== 'boolean') throw new Error('Invalid object Ink or visibility.');
  return { ...transform(raw), name: text(raw.name, 500, 'Object'), shown: raw.shown !== false,
    inkSlot: raw.inkSlot, paint: paintOf(raw.paint, faces), text: textObject(raw.text), faces, ...(raw.parts && raw.parts.length ? { parts: partsOf(raw.parts) } : {}),
    ...(raw.objectSettings ? { objectSettings: objectSettingsOf(raw.objectSettings, text(raw.name, 500, 'Object')) } : {}) };
}

// The settings a Bambu Studio project keeps on an object, written back the way Bambu Studio writes them.
function ownRows(item) {
  return Object.entries(item.objectSettings || {}).map(([key, value]) => meta(key, value)).join('');
}

function presetsOf(raw) {
  if (raw == null) return { printer: '', process: '', inks: [] };
  if (typeof raw !== 'object' || Array.isArray(raw) || !Array.isArray(raw.inks ?? []) || (raw.inks ?? []).length > 32 ||
      Object.keys(raw).some((key) => !['printer', 'process', 'inks'].includes(key))) throw new Error('The layout can save preset names only.');
  return { printer: text(raw.printer, 500), process: text(raw.process, 500), inks: (raw.inks || []).map((ink) => text(ink, 500)) };
}

function envelope(input, plates) {
  const activePlate = input.activePlate ?? 1;
  if (!integer(activePlate, 1, plates.length)) throw new Error('Invalid active plate.');
  const selectedObject = input.selectedObject ?? null;
  if (selectedObject !== null && !integer(selectedObject, 0, plates[activePlate - 1].objects.length - 1)) throw new Error('Invalid selected object.');
  const geometry = Plate.bedGeometry(input.bed);
  return { format: FORMAT, version: 1, title: text(input.title, 600, 'Glass project'), bed: { width: geometry.width, depth: geometry.depth },
    activePlate, selectedObject, presets: presetsOf(input.presets), plates };
}

function measurement(input, total) {
  const vertices = input?.positions;
  const indices = input?.indices;
  if (!list(vertices) || !list(indices) || !vertices.length || !indices.length || vertices.length % 3 || indices.length % 3) throw new Error('An object has no valid mesh.');
  const n = vertices.length / 3, faces = indices.length / 3;
  total.vertices += n;
  total.faces += faces;
  if (total.vertices > MAX_VERTICES || total.faces > MAX_TRIANGLES) throw new Error('The layout exceeds the geometry limit. Save fewer objects in one 3MF.');
  if (!Array.from(vertices).every((value) => number(value, -100_000, 100_000)) ||
      !Array.from(indices).every((value) => integer(value, 0, n - 1))) throw new Error('An object contains invalid mesh coordinates or triangle indices.');
  const referenced = new Uint8Array(n);
  for (const index of indices) referenced[index] = 1;
  if (referenced.includes(0)) throw new Error('This object contains unused vertices. Clean the mesh before exporting a project copy.');
  return { positions: Plate.localize(vertices).positions, indices, n, faces };
}

function layoutMatrix(item, positions, offset) {
  const linear = Plate.linear(item), { lift } = Plate.placed(item, positions);
  return [linear[0], linear[3], linear[6], linear[1], linear[4], linear[7], linear[2], linear[5], linear[8], item.x + offset[0], item.y + offset[1], lift];
}

function meshXml(positions, indices) {
  const vertices = [];
  for (let i = 0; i < positions.length; i += 3) vertices.push('<vertex x="' + positions[i] + '" y="' + positions[i + 1] + '" z="' + positions[i + 2] + '"/>');
  const triangles = [];
  for (let i = 0; i < indices.length; i += 3) triangles.push('<triangle v1="' + indices[i] + '" v2="' + indices[i + 1] + '" v3="' + indices[i + 2] + '"/>');
  return '<mesh><vertices>' + vertices.join('') + '</vertices><triangles>' + triangles.join('') + '</triangles></mesh>';
}

// How Bambu Studio names each kind of extra volume in model_settings.config.
const SUBTYPE_OF = { part: 'normal_part', modifier: 'modifier_part', negative: 'negative_part', blocker: 'support_blocker', enforcer: 'support_enforcer' };

// An object's extra parts as meshes in its own frame, the same frame as its mesh.
function partMeshes(item, total) {
  if (!item.parts || !item.parts.length) return [];
  return item.parts.map((saved, i) => {
    const part = Parts.restore(saved, i + 1);
    const [built] = Parts.forEngine([part]);
    total.vertices += built.mesh.positions.length / 3;
    total.faces += built.mesh.indices.length / 3;
    if (total.vertices > MAX_VERTICES || total.faces > MAX_TRIANGLES) throw new Error('The layout exceeds the geometry limit. Save fewer objects in one 3MF.');
    return { type: part.type, label: part.label || Parts.TYPES[part.type].label, settings: part.type === 'modifier' ? part.settings || {} : {}, mesh: built.mesh };
  });
}

function standardGeometry({ id, item, mesh, extras = [], nextId }, offset) {
  // The untransformed resource and complete build transform are standard 3MF.
  const m = layoutMatrix(item, mesh.positions, offset);
  const common = {
    build: '<item objectid="' + id + '" transform="' + m.join(' ') + '" printable="' + (item.shown ? '1' : '0') + '"/>',
    instance: '<model_instance>' + meta('object_id', id) + meta('instance_id', 0) + meta('identify_id', id) + '</model_instance>',
  };
  if (!extras.length) {
    return { ...common, resources: ['<object id="' + id + '" type="model" name="' + esc(item.name) + '">' + meshXml(mesh.positions, mesh.indices) + '</object>'],
      setup: '<object id="' + id + '">' + meta('name', item.name) + meta('extruder', item.inkSlot) + ownRows(item) + '</object>' };
  }
  // With parts, the object is made of components the way Bambu Studio writes it: the solid
  // first, then each modifier, hole or support shape, all in the object's frame.
  const resources = [], components = [], partRows = [];
  const solid = nextId();
  resources.push('<object id="' + solid + '" type="model">' + meshXml(mesh.positions, mesh.indices) + '</object>');
  components.push('<component objectid="' + solid + '"/>');
  partRows.push('<part id="' + solid + '" subtype="normal_part">' + meta('name', item.name) + '</part>');
  for (const x of extras) {
    const sub = nextId();
    resources.push('<object id="' + sub + '" type="model">' + meshXml(x.mesh.positions, x.mesh.indices) + '</object>');
    components.push('<component objectid="' + sub + '"/>');
    const settings = Object.entries(x.settings).map(([key, value]) => meta(key, value)).join('');
    partRows.push('<part id="' + sub + '" subtype="' + SUBTYPE_OF[x.type] + '">' + meta('name', x.label) + settings + '</part>');
  }
  resources.push('<object id="' + id + '" type="model" name="' + esc(item.name) + '"><components>' + components.join('') + '</components></object>');
  return { ...common, resources, setup: '<object id="' + id + '">' + meta('name', item.name) + meta('extruder', item.inkSlot) + ownRows(item) + partRows.join('') + '</object>' };
}

async function exportProject(input, { meshFor } = {}) {
  if (!input || Object.keys(input).some((key) => !['title', 'bed', 'plates', 'presets', 'activePlate', 'selectedObject'].includes(key))) throw new Error('This layout contains edits that cannot be saved as a 3MF.');
  if (!Array.isArray(input?.plates) || !input.plates.length || input.plates.length > MAX_PLATES) throw new Error('A project needs between one and 36 plates.');
  const resources = [], build = [], setup = [], plateConfig = [], plates = [];
  const total = { vertices: 0, faces: 0 };
  const bed = Plate.bedGeometry(input.bed);
  let id = 1;
  // Ids after every object's own id, for the shapes inside objects that have parts.
  let spare = input.plates.reduce((n, plate) => n + (Array.isArray(plate?.objects) ? plate.objects.length : 0), 0);
  const nextId = () => { spare += 1; return spare; };
  for (const [index, plate] of input.plates.entries()) {
    if (!Array.isArray(plate?.objects) || plate.objects.length > Plate.MAX_OBJECTS) throw new Error('A plate can hold up to 64 objects.');
    const name = text(plate.name ?? plate.settings?.name, 800);
    const settings = settingsOf(plate.settings, name);
    const objects = [], instances = [];
    const offset = Plate.plateOrigin(index, input.plates.length, bed);
    for (const raw of plate.objects) {
      const source = raw?.mesh ?? (typeof raw?.path === 'string' && meshFor ? await meshFor(raw.path, bed) : null);
      const mesh = measurement(source, total);
      const item = objectMetadata(raw, mesh.faces);
      const row = standardGeometry({ id, item, mesh, extras: partMeshes(item, total), nextId }, offset);
      resources.push(...row.resources); build.push(row.build); setup.push(row.setup); instances.push(row.instance);
      objects.push({ id, ...item });
      id += 1;
    }
    const metadata = meta('plater_id', index + 1) + meta('plater_name', name) + meta('locked', settings.locked)
      + (settings.bedType ? meta('bed_type', settings.bedType) : '')
      + (settings.printSequence ? meta('print_sequence', settings.printSequence) : '')
      + (settings.spiralMode === null ? '' : meta('spiral_mode', settings.spiralMode))
      + (settings.chamberFirst ? meta('glass_chamber_first', true) : '')
      + (settings.firstLayerSequence.length ? meta('first_layer_print_sequence', settings.firstLayerSequence.join(' ')) : '')
      + (settings.otherLayersSequence.length && settings.otherLayersSequence.every((row) => row.length === settings.otherLayersSequence[0].length)
        ? meta('other_layers_print_sequence_nums', settings.otherLayersSequence.length) + meta('other_layers_print_sequence', settings.otherLayersSequence.flat().join(' ')) : '')
      + (settings.inkGrouping.length ? meta('filament_map_mode', 'Manual') + meta('filament_maps', settings.inkGrouping.join(' ')) : '');
    plateConfig.push('<plate>' + metadata + instances.join('') + '</plate>');
    plates.push({ name, settings, objects });
  }
  const layout = envelope(input, plates);
  const model = '<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xml:lang="en" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">'
    + '<metadata name="Title">' + esc(layout.title) + '</metadata><metadata name="Application">Bambu Studio Glass</metadata><resources>'
    + resources.join('') + '</resources><build>' + build.join('') + '</build></model>';
  const config = '<?xml version="1.0" encoding="UTF-8"?><config>' + setup.join('') + plateConfig.join('') + '</config>';
  const manifest = JSON.stringify(layout);
  if (Buffer.byteLength(model) + Buffer.byteLength(config) > MAX_XML || Buffer.byteLength(manifest) > MAX_LAYOUT) throw new Error('The layout exceeds the 3MF size limit.');
  return zip([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="config" ContentType="application/octet-stream"/><Default Extension="json" ContentType="application/json"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="model" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'],
    ['3D/3dmodel.model', model],
    ['Metadata/model_settings.config', config],
    ['Metadata/project_settings.config', JSON.stringify({ printer_settings_id: layout.presets.printer, print_settings_id: layout.presets.process, filament_settings_id: layout.presets.inks,
      printable_area: ['0x0', bed.width + 'x0', bed.width + 'x' + bed.depth, '0x' + bed.depth] })],
    [LAYOUT_ENTRY, manifest],
  ]);
}

function readGlassLayout(archive) {
  if (!archive.has(LAYOUT_ENTRY)) return null;
  try {
    const raw = JSON.parse(archive.read(LAYOUT_ENTRY, { maxBytes: MAX_LAYOUT }).toString('utf8'));
    if (raw.format !== FORMAT || raw.version !== 1 || !Array.isArray(raw.plates) || !integer(raw.plates.length, 1, MAX_PLATES)) throw new Error('Unsupported layout version.');
    const ids = new Set();
    let faces = 0;
    const plates = raw.plates.map((plate) => {
      if (!Array.isArray(plate.objects) || plate.objects.length > Plate.MAX_OBJECTS) throw new Error('Invalid plate objects.');
      const name = text(plate.name, 800);
      const objects = plate.objects.map((object) => {
        if (!integer(object.id, 1, MAX_PLATES * Plate.MAX_OBJECTS) || ids.has(object.id) ||
            !integer(object.faces, 1, MAX_TRIANGLES) || (faces += object.faces) > MAX_TRIANGLES) throw new Error('Invalid layout mesh reference.');
        ids.add(object.id);
        return { id: object.id, ...objectMetadata(object, object.faces) };
      });
      return { name, settings: settingsOf(plate.settings, name), objects };
    });
    return envelope(raw, plates);
  } catch (error) {
    throw new Error('The saved Glass layout is invalid or unsupported. ' + error.message);
  }
}

function layoutFilename(name) {
  const stem = text(name, 600, 'Glass project').trim().replace(/\.3mf$/i, '').replace(/[<>:"/\\|?*]/g, '_').replace(/^[. ]+|[. ]+$/g, '').slice(0, 100) || 'Glass project';
  return (/^(CON|AUX|PRN|NUL|COM[0-9]|LPT[0-9])(?:\.|$)/i.test(stem) ? '_' : '') + stem + '.3mf';
}

async function writeNewProject(destination, bytes) {
  const temporary = path.join(path.dirname(destination), '.glass-' + randomUUID() + '.tmp');
  try {
    await fs.writeFile(temporary, bytes, { mode: 0o600, flag: 'wx' });
    await fs.link(temporary, destination);
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('That file already exists. Choose a new 3MF file name.');
    throw new Error('The new 3MF could not be written to this location.');
  } finally { await fs.rm(temporary, { force: true }); }
}

// Saving again over a 3MF this app wrote: write beside it, then swap it in, so a failed
// write never leaves half a project behind.
async function replaceSavedProject(destination, bytes) {
  const temporary = path.join(path.dirname(destination), '.glass-' + randomUUID() + '.tmp');
  try {
    await fs.writeFile(temporary, bytes, { mode: 0o600, flag: 'wx' });
    await fs.rename(temporary, destination);
  } catch {
    throw new Error('The 3MF could not be saved again in the same place. Use Save as to pick another file.');
  } finally { await fs.rm(temporary, { force: true }); }
}

module.exports = { exportProject, readGlassLayout, layoutFilename, layoutMatrix, writeNewProject, replaceSavedProject, MAX_XML };
