'use strict';
// The shapes inside a 3MF project, for opening it in Prepare: each object instance on each plate is
// written out as its own STL, turned and scaled the way the project file has it. Where it sits on the
// plate is left to Prepare, which puts each one in a free spot. The project file is only read.
// SPDX-License-Identifier: AGPL-3.0-only
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { openZip } = require('./cloud/unzip.cjs');
const { parseXml } = require('./project.cjs');

const MAX_PART = 512 * 1024 * 1024;      // one model part inside the 3MF
const MAX_TRIANGLES = 8 * 1000 * 1000;   // over every object written out
const MAX_SETTINGS = 16 * 1024 * 1024;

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
function projectToStl(file, dir) {
  const zip = openZip(file);
  try {
    const main = '3D/3dmodel.model';
    if (!zip.has(main)) throw new Error('This file has no 3D model part, so it is not a 3MF project.');
    const objects = new Map();
    const mainXml = zip.read(main, { maxBytes: MAX_PART }).toString('utf8');
    readObjects(mainXml, main, objects);
    const parts = new Set();
    for (const o of objects.values()) for (const c of o.comps || []) if (c.part !== main) parts.add(c.part);
    for (const p of parts) if (zip.has(p)) readObjects(zip.read(p, { maxBytes: MAX_PART }).toString('utf8'), p, objects);

    // Build items: one per instance, in the order the file lists them.
    const items = [];
    const build = mainXml.match(/<build\b[^>]*>([\s\S]*?)<\/build>/);
    if (build) for (const x of build[1].matchAll(/<item\b([^>]*?)\/?>/g)) { const a = attrsOf(x[1]); items.push({ id: a.objectid, m: matrix(a.transform) }); }

    // Names and plates from the settings Bambu Studio keeps beside the model.
    const names = new Map();
    let plates = [];
    if (zip.has('Metadata/model_settings.config')) {
      const cfg = parseXml(zip.read('Metadata/model_settings.config', { maxBytes: MAX_SETTINGS }).toString('utf8'));
      const kids = (n, tag) => (n.children || []).filter((c) => c.tag === tag);
      const meta = (n) => Object.fromEntries(kids(n, 'metadata').map((c) => [c.attrs.key, c.attrs.value]));
      const root = kids(cfg, 'config')[0] || cfg;
      for (const o of kids(root, 'object')) names.set(String(o.attrs.id), meta(o).name || `Object ${o.attrs.id}`);
      plates = kids(root, 'plate').map((p, i) => {
        const m = meta(p);
        return { index: Number(m.plater_id) || i + 1, name: (m.plater_name || '').trim(),
          instances: kids(p, 'model_instance').map((x) => { const mm = meta(x); return { id: String(mm.object_id), n: Number(mm.instance_id) || 0 }; }) };
      });
    }
    if (!plates.length) plates = [{ index: 1, name: '', instances: items.map((it) => ({ id: String(it.id), n: 0 })) }];

    const itemFor = (id, n) => { const all = items.filter((it) => String(it.id) === id); return all[n] || all[0] || null; };
    fs.mkdirSync(dir, { recursive: true });
    let triangles = 0;
    const out = [];
    for (const p of plates) {
      const objs = [];
      p.instances.forEach((inst, k) => {
        const it = itemFor(inst.id, inst.n);
        if (!it) return;
        const pts = [];
        flatten(objects, `${main}#${inst.id}`, it.m, pts);
        if (!pts.length) return;
        triangles += pts.length / 9;
        if (triangles > MAX_TRIANGLES) throw new Error('This project holds more triangles than Prepare can open here.');
        const name = names.get(inst.id) || `Object ${inst.id}`;
        const safe = name.replace(/[^\w .()-]+/g, '_').slice(0, 60).trim() || 'Object';
        // A folder for each instance keeps the file name the object's own, which Prepare shows.
        const where = path.join(dir, `plate-${p.index}`, String(k + 1), `${safe}.stl`);
        fs.mkdirSync(path.dirname(where), { recursive: true });
        fs.writeFileSync(where, stl(pts));
        objs.push({ name, path: where });
      });
      out.push({ index: p.index, name: p.name, objects: objs });
    }
    return out.sort((a, b) => a.index - b.index);
  } finally { zip.close(); }
}

function registerProjectMeshIpc({ ipcMain, checked, allow, workDir }) {
  const STL = new Set(['.stl']);
  ipcMain.handle('project:to-prepare', async (_e, p) => {
    try {
      const file = checked(p);
      const dir = path.join(workDir(), 'from-project', crypto.createHash('sha256').update(path.resolve(file)).digest('hex').slice(0, 16));
      fs.rmSync(dir, { recursive: true, force: true });
      const plates = projectToStl(file, dir);
      for (const pl of plates) for (const o of pl.objects) o.path = allow(o.path, STL);
      return { ok: true, plates };
    } catch (e) { return { ok: false, error: e.message }; }
  });
}

module.exports = { projectToStl, registerProjectMeshIpc, combine, matrix };
