'use strict';
// The shapes inside a 3MF project, for opening it in Prepare: each object instance on each plate is
// written out as its own STL, turned and scaled the way the project file has it. Where it sits on the
// plate travels separately from the STL because the engine centres imported meshes. The project is only read.
// SPDX-License-Identifier: AGPL-3.0-only
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { openZip } = require('./cloud/unzip.cjs');
const { parseXml } = require('./project.cjs');
const { readGlassLayout, layoutMatrix, MAX_XML } = require('./project-export.cjs');
const { bedGeometry, plateOrigin } = require('./ui/lib/plate.js');
const { projectPresets } = require('./project-presets.cjs');
const Parts = require('./ui/lib/parts.js');

const MAX_PART = 512 * 1024 * 1024;      // one model part inside the 3MF
const MAX_TRIANGLES = 8 * 1000 * 1000;   // over every object written out
const MAX_SETTINGS = 16 * 1024 * 1024;
// Object metadata that is not a slicing setting: Glass keeps the name and the Ink slot itself.
const OBJECT_META = new Set(['name', 'extruder']);

const attrsOf = (s) => {
  const out = {};
  for (const m of String(s).matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) out[m[1]] = m[2];
  return out;
};

// A 3MF transform is twelve numbers; the identity when there is none.
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
function matrix(text) {
  if (!text) return IDENTITY;
  const m = String(text).trim().split(/\s+/).map(Number);
  return m.length === 12 && m.every(Number.isFinite) ? m : IDENTITY;
}
// a then b: the point goes through a first.
function combine(a, b) {
  const apply = (x, y, z, m) => [m[0] * x + m[3] * y + m[6] * z, m[1] * x + m[4] * y + m[7] * z, m[2] * x + m[5] * y + m[8] * z];
  const c0 = apply(a[0], a[1], a[2], b), c1 = apply(a[3], a[4], a[5], b), c2 = apply(a[6], a[7], a[8], b);
  const t = apply(a[9], a[10], a[11], b);
  return [...c0, ...c1, ...c2, t[0] + b[9], t[1] + b[10], t[2] + b[11]];
}

// Every <object> of one model part: its mesh, or the parts it is made of.
function readObjects(xml, part, into) {
  for (const m of xml.matchAll(/<object\b([^>]*)>([\s\S]*?)<\/object>/g)) {
    const a = attrsOf(m[1]);
    const body = m[2];
    const key = `${part}#${a.id}`;
    if (/<mesh\b/.test(body)) {
      const v = [];
      for (const x of body.matchAll(/<vertex\b([^>]*?)\/?>/g)) { const p = attrsOf(x[1]); v.push(Number(p.x) || 0, Number(p.y) || 0, Number(p.z) || 0); }
      const t = [];
      const n = v.length / 3;
      for (const x of body.matchAll(/<triangle\b([^>]*?)\/?>/g)) {
        const p = attrsOf(x[1]);
        const i = [Number(p.v1), Number(p.v2), Number(p.v3)];
        if (i.every((k) => Number.isInteger(k) && k >= 0 && k < n)) t.push(...i);
      }
      into.set(key, { mesh: { v, t } });
    } else {
      const comps = [];
      for (const x of body.matchAll(/<component\b([^>]*?)\/?>/g)) {
        const p = attrsOf(x[1]);
        const where = p['p:path'] || p.path || '';
        comps.push({ part: where ? where.replace(/^\//, '') : part, id: p.objectid, m: matrix(p.transform) });
      }
      into.set(key, { comps });
    }
  }
}

// The triangles of one object, flattened through its parts, as a flat list of corner points.
function flatten(objects, key, m, out, depth = 0) {
  const o = objects.get(key);
  if (!o || depth > 8) return;
  if (o.mesh) {
    const { v, t } = o.mesh;
    for (const i of t) {
      const x = v[i * 3], y = v[i * 3 + 1], z = v[i * 3 + 2];
      out.push(m[0] * x + m[3] * y + m[6] * z + m[9], m[1] * x + m[4] * y + m[7] * z + m[10], m[2] * x + m[5] * y + m[8] * z + m[11]);
    }
    return;
  }
  for (const c of o.comps) flatten(objects, `${c.part}#${c.id}`, combine(c.m, m), out, depth + 1);
}

// Bambu Studio keeps a volume's kind beside the model: a modifier, a negative part or a support
// blocker or enforcer is no solid of the object, so it comes in as a part of that kind.
const SUBTYPES = { modifier_part: 'modifier', negative_part: 'negative', support_blocker: 'blocker', support_enforcer: 'enforcer' };
const MAX_PART_VERTICES = 60000;

// The object's own triangles and, apart from them, each volume of another kind.
function flattenSplit(objects, key, m, kinds) {
  const main = [], extras = [];
  const o = objects.get(key);
  if (!o || o.mesh || !kinds || !kinds.size) { flatten(objects, key, m, main); return { main, extras }; }
  for (const c of o.comps) {
    const info = kinds.get(String(c.id));
    const pts = info ? [] : main;
    flatten(objects, `${c.part}#${c.id}`, combine(c.m, m), pts, 1);
    if (info && pts.length) extras.push({ ...info, pts });
  }
  return { main, extras };
}

// Triangle corners to an indexed mesh, moved so the object's own frame is the origin.
function indexed(pts, centre) {
  const at = new Map(), positions = [], indices = [];
  for (let j = 0; j < pts.length; j += 3) {
    const x = pts[j] - centre[0], y = pts[j + 1] - centre[1], z = pts[j + 2] - centre[2];
    const k = `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`;
    let i = at.get(k);
    if (i === undefined) { i = positions.length / 3; at.set(k, i); positions.push(x, y, z); }
    indices.push(i);
  }
  return { positions, indices };
}

// The object's frame as Prepare sets it: the middle of its footprint, at its lowest point.
function frameOf(pts) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let j = 0; j < pts.length; j += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], pts[j + k]); max[k] = Math.max(max[k], pts[j + k]); }
  return [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, min[2]];
}

function stl(points) {
  const n = points.length / 9;
  const buf = Buffer.alloc(84 + n * 50);
  buf.write('Bambu Studio Glass, from a 3MF project', 0, 'ascii');
  buf.writeUInt32LE(n, 80);
  for (let k = 0; k < n; k++) {
    const o = 84 + k * 50;
    for (let j = 0; j < 9; j++) buf.writeFloatLE(points[k * 9 + j], o + 12 + j * 4);
  }
  return buf;
}

// The plates of the project with the STL of each object on them, written into dir.
function projectBed(zip, fallback) {
  if (zip.has('Metadata/project_settings.config')) {
    try {
      const raw = JSON.parse(zip.read('Metadata/project_settings.config', { maxBytes: MAX_SETTINGS }).toString('utf8'));
      const vertices = raw.printable_area.map((s) => s.split('x').map(Number));
      const span = (axis) => {
        const values = vertices.map((v) => v[axis]);
        return Math.max(...values) - Math.min(...values);
      };
      const width = span(0), depth = span(1);
      if ([width, depth].every((v) => Number.isFinite(v) && v > 0 && v <= 4000)) return { width, depth };
    } catch { /* A generic 3MF need not include valid machine settings. */ }
  }
  return bedGeometry(fallback);
}

function plateSettings(m) {
  const sequence = (s) => s?.trim() ? s.trim().split(/\s+/).map(Number) : [];
  const other = sequence(m.other_layers_print_sequence), rows = Number(m.other_layers_print_sequence_nums);
  const stride = other.length / rows;
  const otherLayersSequence = [];
  if (rows > 0 && rows <= 1000 && Number.isInteger(stride) && stride >= 3) {
    for (let i = 0; i < rows; i++) otherLayersSequence.push(other.slice(i * stride, (i + 1) * stride));
  }
  return {
    locked: ['true', '1'].includes(m.locked), bedType: m.bed_type || '',
    printSequence: ['by layer', 'by object'].includes(m.print_sequence) ? m.print_sequence : '',
    spiralMode: m.spiral_mode == null ? null : ['true', '1'].includes(m.spiral_mode),
    chamberFirst: ['true', '1'].includes(m.glass_chamber_first),
    firstLayerSequence: sequence(m.first_layer_print_sequence), otherLayersSequence,
    inkGrouping: ['Manual', 'Nozzle Manual'].includes(m.filament_map_mode) ? sequence(m.filament_maps) : [],
  };
}

function projectToStl(file, dir, fallbackBed) {
  const zip = openZip(file);
  try {
    const saved = readGlassLayout(zip);
    const main = '3D/3dmodel.model';
    if (!zip.has(main)) throw new Error('This file has no 3D model part, so it is not a 3MF project.');
    const objects = new Map();
    const mainXml = zip.read(main, { maxBytes: saved ? MAX_XML : MAX_PART }).toString('utf8');
    readObjects(mainXml, main, objects);
    const parts = new Set();
    for (const o of objects.values()) for (const c of o.comps || []) if (c.part !== main) parts.add(c.part);
    for (const p of parts) if (zip.has(p)) readObjects(zip.read(p, { maxBytes: MAX_PART }).toString('utf8'), p, objects);

    // Build items: one per instance, in the order the file lists them.
    const items = [];
    const build = mainXml.match(/<build\b[^>]*>([\s\S]*?)<\/build>/);
    if (build) for (const x of build[1].matchAll(/<item\b([^>]*?)\/?>/g)) { const a = attrsOf(x[1]); items.push({ id: a.objectid, m: matrix(a.transform), positioned: Boolean(a.transform) }); }

    // Names and plates from the settings Bambu Studio keeps beside the model.
    const names = new Map(), slots = new Map(), partKinds = new Map(), objectSettings = new Map();
    let plates = [];
    if (zip.has('Metadata/model_settings.config')) {
      const cfg = parseXml(zip.read('Metadata/model_settings.config', { maxBytes: MAX_SETTINGS }).toString('utf8'));
      const kids = (n, tag) => (n.children || []).filter((c) => c.tag === tag);
      const meta = (n) => Object.fromEntries(kids(n, 'metadata').map((c) => [c.attrs.key, c.attrs.value]));
      const root = kids(cfg, 'config')[0] || cfg;
      for (const o of kids(root, 'object')) {
        const data = meta(o), id = String(o.attrs.id);
        names.set(id, data.name || `Object ${id}`);
        const kinds = new Map();
        for (const part of kids(o, 'part')) {
          const type = SUBTYPES[part.attrs.subtype];
          if (!type) continue;
          const pm = meta(part);
          const settings = {};
          if (type === 'modifier') for (const x of Parts.SETTINGS) {
            try { const v = Parts.settingValue(x.key, pm[x.key]); if (v != null) settings[x.key] = v; } catch { /* left to the object */ }
          }
          kinds.set(String(part.attrs.id), { type, label: String(pm.name || '').trim().slice(0, 60), settings });
        }
        if (kinds.size) partKinds.set(id, kinds);
        if (Number.isInteger(+data.extruder) && +data.extruder > 0) slots.set(id, +data.extruder);
        // The settings Bambu Studio keeps on the object itself (its own infill, walls, layer height...).
        // The full engine applies the ones that are object or region settings and reports the rest.
        const own = Object.entries(data).filter(([k, v]) => !OBJECT_META.has(k) && /^[a-z][a-z0-9_]{0,79}$/.test(k) &&
          typeof v === 'string' && v.length <= 2000 && !/[\0\r\n]/.test(v)).slice(0, 128);
        if (own.length) objectSettings.set(id, Object.fromEntries(own));
      }
      plates = kids(root, 'plate').map((p, i) => {
        const m = meta(p);
        return { index: Number(m.plater_id) || i + 1, name: (m.plater_name || '').trim(), settings: plateSettings(m),
          instances: kids(p, 'model_instance').map((x) => { const mm = meta(x); return { id: String(mm.object_id), n: Number(mm.instance_id) || 0 }; }) };
      });
    }
    const instances = new Map();
    const fallback = items.map((it) => {
      if (!instances.has(it.id)) instances.set(it.id, []);
      return { id: it.id, n: instances.get(it.id).push(it) - 1 };
    });
    if (!plates.length) plates = [{ index: 1, name: '', instances: fallback }];
    if (saved && (saved.plates.length !== plates.length || plates.some((plate, i) => plate.index !== i + 1))) throw new Error('The Glass layout does not match the 3MF plate list.');
    const bed = projectBed(zip, fallbackBed);
    if (saved && (bed.width !== saved.bed.width || bed.depth !== saved.bed.depth)) throw new Error('The Glass layout no longer matches the 3MF bed dimensions.');
    if (plates.length > 36 || plates.some((p) => p.instances.length > 64)) throw new Error('Prepare supports 36 plates and 64 objects per plate.');
    fs.mkdirSync(dir, { recursive: true });
    let triangles = 0;
    const out = [];
    for (const p of plates) {
      const objs = [];
      const savedPlate = saved?.plates[p.index - 1];
      if (saved && (!savedPlate || savedPlate.objects.length !== p.instances.length)) throw new Error('The Glass layout does not match the 3MF objects.');
      const [ox, oy] = plateOrigin(p.index - 1, plates.length, bed);
      p.instances.forEach((inst, k) => {
        const it = instances.get(inst.id)?.[inst.n] || instances.get(inst.id)?.[0];
        const savedObject = savedPlate?.objects[k];
        if (savedObject && (!it || String(savedObject.id) !== inst.id)) throw new Error('A Glass layout object does not match its 3MF mesh.');
        if (!it) return;
        let pts = [];
        let extras = [];
        // A saved Glass layout keeps its own parts, so only the solid is read from the mesh:
        // Glass writes an object with parts as components, the solid first.
        if (savedObject) {
          const o = objects.get(main + '#' + inst.id), first = o && !o.mesh && o.comps && o.comps[0];
          if (first) flatten(objects, `${first.part}#${first.id}`, combine(first.m, IDENTITY), pts, 1);
          else flatten(objects, main + '#' + inst.id, IDENTITY, pts);
        }
        else ({ main: pts, extras } = flattenSplit(objects, main + '#' + inst.id, it.m, partKinds.get(inst.id)));
        if (savedObject) {
          if (savedObject.faces !== pts.length / 9) throw new Error('A Glass layout mesh has a different triangle count.');
          const expected = layoutMatrix(savedObject, pts, [ox, oy]);
          if (!it.positioned || expected.some((number, i) => Math.abs(number - it.m[i]) > .00001)) {
            throw new Error('A 3MF mesh transform differs from the saved Glass layout.');
          }
        }
        if (!pts.length) return;
        triangles += (pts.length + extras.reduce((n, x) => n + x.pts.length, 0)) / 9;
        if (triangles > MAX_TRIANGLES) throw new Error('This project holds more triangles than Prepare can open here.');
        const name = savedObject?.name || names.get(inst.id) || `Object ${inst.id}`;
        const safe = name.replace(/[^\w .()-]+/g, '_').slice(0, 60).trim() || 'Object';
        // A folder for each instance keeps the file name the object's own, which Prepare shows.
        const where = path.join(dir, `plate-${p.index}`, String(k + 1), `${safe}.stl`);
        fs.mkdirSync(path.dirname(where), { recursive: true });
        fs.writeFileSync(where, stl(pts));
        let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
        for (let j = 0; j < pts.length; j += 3) {
          left = Math.min(left, pts[j]); right = Math.max(right, pts[j]);
          bottom = Math.min(bottom, pts[j + 1]); top = Math.max(top, pts[j + 1]);
        }
        const baseline = { name, path: where, objectId: inst.id, instanceId: inst.n, inkSlot: slots.get(inst.id) };
        if (objectSettings.has(inst.id)) baseline.objectSettings = { ...objectSettings.get(inst.id) };
        if (extras.length) {
          const centre = frameOf(pts);
          const parts = extras.slice(0, Parts.MAX).map((x) => ({ type: x.type, shape: 'mesh', settings: x.settings, label: x.label || undefined, mesh: indexed(x.pts, centre) }))
            .filter((x) => x.mesh.positions.length / 3 <= MAX_PART_VERTICES);
          if (parts.length) baseline.parts = parts;
          const left = extras.length - parts.length;
          if (left > 0) baseline.partsLeftOut = left;
        }
        if (savedObject) {
          const { id, faces, ...editable } = savedObject;
          objs.push({ ...baseline, ...editable });
        } else {
          objs.push({ ...baseline, ...(it.positioned ? { x: (left + right) / 2 - ox, y: (bottom + top) / 2 - oy } : {}) });
        }
      });
      out.push({ index: p.index, name: savedPlate?.name ?? p.name, settings: savedPlate?.settings ?? p.settings, objects: objs });
    }
    if (saved) {
      const { plates: storedPlates, format, version, ...layout } = saved;
      Object.defineProperty(out, 'layout', { value: layout });
    } else if (zip.has('Metadata/project_settings.config')) {
      // A Bambu Studio project: the presets and changed settings it was sliced with.
      let presets = null;
      try { presets = projectPresets(JSON.parse(zip.read('Metadata/project_settings.config', { maxBytes: MAX_SETTINGS }).toString('utf8'))); }
      catch { /* a project without readable settings opens with the presets chosen here */ }
      if (presets) Object.defineProperty(out, 'presets', { value: presets });
    }
    return out.sort((a, b) => a.index - b.index);
  } finally { zip.close(); }
}

// A plate picture for projects that carry none (Glass-saved files, for one): each plate's
// triangles turned to a three-quarter view, shaded by how much they face the light, farthest
// first. At most maxTris triangles per plate; a denser plate keeps every nth triangle.
// Returns [{ index, tris: [x1,y1,x2,y2,x3,y3,shade, ...], box: [minX, minY, maxX, maxY] }].
function plateShapes(file, maxTris = 40000) {
  const zip = openZip(file);
  try {
    const main = '3D/3dmodel.model';
    if (!zip.has(main)) return [];
    const objects = new Map();
    const mainXml = zip.read(main, { maxBytes: MAX_PART }).toString('utf8');
    readObjects(mainXml, main, objects);
    const parts = new Set();
    for (const o of objects.values()) for (const c of o.comps || []) if (c.part !== main) parts.add(c.part);
    for (const p of parts) if (zip.has(p)) readObjects(zip.read(p, { maxBytes: MAX_PART }).toString('utf8'), p, objects);
    const items = [];
    const build = mainXml.match(/<build\b[^>]*>([\s\S]*?)<\/build>/);
    if (build) for (const x of build[1].matchAll(/<item\b([^>]*?)\/?>/g)) { const a = attrsOf(x[1]); items.push({ id: a.objectid, m: matrix(a.transform) }); }
    const byId = new Map();
    for (const it of items) { if (!byId.has(it.id)) byId.set(it.id, []); byId.get(it.id).push(it); }
    let plates = [];
    if (zip.has('Metadata/model_settings.config')) {
      const cfg = parseXml(zip.read('Metadata/model_settings.config', { maxBytes: MAX_SETTINGS }).toString('utf8'));
      const kids = (n, tag) => (n.children || []).filter((c) => c.tag === tag);
      const meta = (n) => Object.fromEntries(kids(n, 'metadata').map((c) => [c.attrs.key, c.attrs.value]));
      const root = kids(cfg, 'config')[0] || cfg;
      plates = kids(root, 'plate').map((p, i) => ({ index: Number(meta(p).plater_id) || i + 1,
        instances: kids(p, 'model_instance').map((x) => { const mm = meta(x); return { id: String(mm.object_id), n: Number(mm.instance_id) || 0 }; }) }));
    }
    if (!plates.length) plates = [{ index: 1, instances: items.map((it) => ({ id: it.id, n: byId.get(it.id).indexOf(it) })) }];
    const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6);
    const out = [];
    for (const p of plates.slice(0, 36)) {
      const pts = [];
      for (const inst of p.instances.slice(0, 64)) {
        const it = byId.get(inst.id)?.[inst.n] || byId.get(inst.id)?.[0];
        if (it) flatten(objects, main + '#' + inst.id, it.m, pts);
      }
      const total = pts.length / 9;
      if (!total) { out.push({ index: p.index, tris: [], box: [0, 0, 0, 0] }); continue; }
      const step = Math.max(1, Math.ceil(total / maxTris));
      const faces = [];
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (let t = 0; t < total; t += step) {
        const o = t * 9;
        const [ax, ay, az, bx, by, bz, cx, cy, cz] = pts.slice(o, o + 9);
        // Normal for shading: light from above and slightly in front.
        const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const len = Math.hypot(nx, ny, nz) || 1;
        const shade = Math.max(0, Math.min(1, 0.35 + 0.65 * Math.abs((nz * 0.8 - ny * 0.45 - nx * 0.35) / len)));
        const proj = (x, y, z) => [(x - y) * c, -(x + y) * s - z];
        const a = proj(ax, ay, az), b = proj(bx, by, bz), d = proj(cx, cy, cz);
        for (const [x, y] of [a, b, d]) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
        faces.push({ depth: (ax + bx + cx) + (ay + by + cy) - 0.2 * (az + bz + cz), v: [...a, ...b, ...d, Math.round(shade * 100) / 100] });
      }
      // Farthest first, so nearer faces paint over them.
      faces.sort((f, g) => g.depth - f.depth);
      const tris = [];
      for (const f of faces) for (const n of f.v) tris.push(Math.round(n * 100) / 100);
      out.push({ index: p.index, tris, box: [minX, minY, maxX, maxY] });
    }
    return out;
  } finally { zip.close(); }
}

function registerProjectMeshIpc({ ipcMain, checked, allow, workDir }) {
  ipcMain.handle('project:plate-shapes', async (_e, p) => {
    try { return { ok: true, plates: plateShapes(checked(p)) }; } catch (e) { return { ok: false, error: e.message }; }
  });
  const STL = new Set(['.stl']);
  ipcMain.handle('project:to-prepare', async (_e, p, bed) => {
    try {
      const file = checked(p);
      // A second open of the same path must leave the first tab's source files intact.
      const dir = path.join(workDir(), 'from-project', crypto.randomUUID());
      const plates = projectToStl(file, dir, bed);
      for (const pl of plates) for (const o of pl.objects) o.path = allow(o.path, STL);
      return { ok: true, plates, layout: plates.layout, presets: plates.layout ? undefined : plates.presets };
    } catch (e) { return { ok: false, error: e.message }; }
  });
}

module.exports = { SUBTYPES, flattenSplit, frameOf, indexed, projectToStl, plateShapes, registerProjectMeshIpc, combine, matrix };
