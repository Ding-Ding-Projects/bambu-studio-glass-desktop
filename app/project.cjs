'use strict';
// Reads a 3MF project file the way Bambu Studio writes it, without changing it: the title and
// description, the print profile, the plates with their pictures and estimates, and the files stored in it.
// Nothing here writes to the project file.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const { openZip } = require('./cloud/unzip.cjs');
const { hotendsUsed } = require('./gcode-reader.cjs');
const { randomUUID } = require('node:crypto');
const { exportProject, readGlassLayout, layoutFilename, writeNewProject, replaceSavedProject } = require('./project-export.cjs');

const PICTURE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp' };
const MAX_CONFIG = 16 * 1024 * 1024;
const MAX_THUMB = 2 * 1024 * 1024;
const MAX_PICTURE = 12 * 1024 * 1024;
const MAX_ATTACHMENT = 256 * 1024 * 1024;
const MAX_PLATES = 64;

// The XML ones, and the HTML ones that descriptions copied from a model site often carry
// (a project's description read "&nbsp;" word for word without them).
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ', ndash: '-', mdash: '-', hellip: '...', lsquo: "'", rsquo: "'", ldquo: '"', rdquo: '"',
  laquo: '«', raquo: '»', bull: '•', middot: '·', deg: '°', times: '×', divide: '÷', plusmn: '±', micro: 'µ', copy: '©', reg: '®', trade: '™',
  euro: '€', pound: '£', cent: '¢', yen: '¥', sect: '§', para: '¶', frac12: '½', frac14: '¼', frac34: '¾', sup2: '²', sup3: '³' };
function decode(s) {
  return String(s).replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (all, name) => {
    if (name[0] === '#') {
      const n = name[1] === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    }
    return ENTITIES[name] ?? all;
  });
}

// A small reader for the settings files inside a project: elements, attributes and text, nothing else.
function parseXml(text) {
  const root = { tag: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(text))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[3]) {
      if (m[2]) { if (stack.length > 1) stack.pop(); continue; }
      const node = { tag: m[3], attrs: {}, children: [], text: '' };
      for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) node.attrs[a[1]] = decode(a[2] ?? a[3]);
      top.children.push(node);
      if (!m[5]) stack.push(node);
      if (stack.length > 64) throw new Error('The settings in the project are nested too deeply');
    } else if (m[6]) top.text += decode(m[6]);
  }
  return root;
}
const kids = (node, tag) => node.children.filter((c) => c.tag === tag);
const first = (node, tag) => node.children.find((c) => c.tag === tag) || null;
// <metadata key="a" value="b"/> pairs of one element.
function meta(node) {
  const out = {};
  for (const c of kids(node, 'metadata')) if (c.attrs.key !== undefined) out[c.attrs.key] = c.attrs.value ?? c.text;
  return out;
}

// Descriptions can hold markup from the site they were written on. Only the words are kept.
function plainText(s) {
  const strip = (t) => t.replace(/<(br|\/p|\/div|\/li|\/h\d)\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '');
  // Markup is often stored escaped, sometimes twice, so it is unescaped and stripped until none is left.
  let text = String(s ?? '');
  for (let i = 0; i < 3; i++) text = strip(decode(strip(text)));
  return text
    .replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// The <metadata name="Title">...</metadata> entries at the top of the main model file.
function modelMetadata(head) {
  const out = {};
  for (const m of head.matchAll(/<metadata\s+name\s*=\s*"([^"]+)"[^>]*?(?:\/>|>([\s\S]*?)<\/metadata>)/g)) {
    if (!(m[1] in out)) out[m[1]] = decode(m[2] ?? '');
  }
  return out;
}

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
const list = (v) => (Array.isArray(v) ? v.map(String) : v === undefined || v === null || v === '' ? [] : [String(v)]);
const colour = (v) => (/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(String(v || '')) ? String(v).slice(0, 7).toUpperCase() : null);

function readSettings(zip, notes) {
  if (!zip.has('Metadata/project_settings.config')) return {};
  try { return JSON.parse(zip.read('Metadata/project_settings.config', { maxBytes: MAX_CONFIG }).toString('utf8')); }
  catch { notes.push('The print settings stored in the project could not be read.'); return {}; }
}

function readXml(zip, name, notes, what) {
  if (!zip.has(name)) return null;
  try { return parseXml(zip.read(name, { maxBytes: MAX_CONFIG }).toString('utf8')); }
  catch { notes.push(`${what} stored in the project could not be read.`); return null; }
}

function readProject(file) {
  const stat = fs.statSync(file);
  const zip = openZip(file);
  try {
    const names = zip.list();
    if (!zip.has('3D/3dmodel.model')) throw new Error('This file has no 3D model part, so it is not a 3MF project.');
    const notes = [];

    // The main model file can be large; its metadata sits at the top.
    let md = {};
    try { md = modelMetadata(zip.readHead('3D/3dmodel.model').subarray(0, 1024 * 1024).toString('utf8')); }
    catch { notes.push('The title and description stored in the project could not be read.'); }

    const settings = readSettings(zip, notes);
    const inkTypes = list(settings.filament_type);
    const inkColours = list(settings.filament_colour);
    const inkNames = list(settings.filament_settings_id);
    const inks = Array.from({ length: Math.max(inkTypes.length, inkColours.length, inkNames.length) }, (_, i) => ({
      slot: i + 1, type: inkTypes[i] || '', colour: colour(inkColours[i]), name: inkNames[i] || '',
    }));

    // Objects and plates.
    const model = readXml(zip, 'Metadata/model_settings.config', notes, 'The list of plates');
    const config = model && (first(model, 'config') || model);
    const objectNames = new Map();
    if (config) for (const o of kids(config, 'object')) objectNames.set(String(o.attrs.id), meta(o).name || `Object ${o.attrs.id}`);

    // Which extruder of a two-extruder printer feeds each Ink (filament_map: 1 left, 2 right).
    const inkMap = list(settings.filament_map);
    const twoExtruders = list(settings.nozzle_diameter).length > 1;
    const slice = readXml(zip, 'Metadata/slice_info.config', notes, 'The print estimates');
    const sliceConfig = slice && (first(slice, 'config') || slice);
    const sliced = new Map();
    if (sliceConfig) for (const p of kids(sliceConfig, 'plate')) {
      const m = meta(p);
      const index = num(m.index);
      if (index === null) continue;
      sliced.set(index, {
        seconds: num(m.prediction), grams: num(m.weight), supportUsed: m.support_used === 'true',
        inks: kids(p, 'filament').map((f) => {
          const slot = num(f.attrs.id);
          const map = twoExtruders && slot >= 1 ? Number(inkMap[slot - 1]) : NaN;
          return { slot, type: f.attrs.type || '', colour: colour(f.attrs.color), grams: num(f.attrs.used_g), metres: num(f.attrs.used_m),
            idx: /^[A-Za-z0-9_-]{1,16}$/.test(f.attrs.tray_info_idx || '') ? f.attrs.tray_info_idx : '',
            ...(map === 1 || map === 2 ? { map } : {}) };
        }),
      });
    }

    // The hotends each plate needs, worked out as Bambu Studio does before it sends a print.
    const nums = (v) => list(v).flatMap((x) => x.split(/[;,\s]+/)).map(Number).filter(Number.isFinite);
    const hotendBase = { nozzles: nums(settings.nozzle_diameter), volumeTypes: list(settings.nozzle_volume_type),
      physicalMap: nums(settings.physical_extruder_map).map(Math.round), filamentMap: nums(settings.filament_map).map(Math.round),
      hrc: nums(settings.required_nozzle_HRC).map(Math.round), types: list(settings.filament_type) };
    const plates = [];
    if (config) for (const p of kids(config, 'plate')) {
      if (plates.length >= MAX_PLATES) { notes.push(`Only the first ${MAX_PLATES} plates are shown.`); break; }
      const m = meta(p);
      const index = num(m.plater_id) ?? plates.length + 1;
      const counts = new Map();
      for (const inst of kids(p, 'model_instance')) {
        const name = objectNames.get(String(meta(inst).object_id)) || 'Object';
        counts.set(name, (counts.get(name) || 0) + 1);
      }
      const est = sliced.get(index) || null;
      let thumb = null;
      const thumbName = m.thumbnail_file && zip.has(m.thumbnail_file) ? m.thumbnail_file : `Metadata/plate_${index}.png`;
      if (zip.has(thumbName) && path.extname(thumbName).toLowerCase() === '.png') {
        try { thumb = `data:image/png;base64,${zip.read(thumbName, { maxBytes: MAX_THUMB }).toString('base64')}`; } catch { /* the plate shows without a picture */ }
      }
      plates.push({
        index, name: (m.plater_name || '').trim(), locked: m.locked === 'true',
        objects: [...counts].map(([name, count]) => ({ name, count })),
        seconds: est ? est.seconds : null, grams: est ? est.grams : null, supportUsed: est ? est.supportUsed : false,
        inks: est ? est.inks : [], sliced: zip.has(`Metadata/plate_${index}.gcode`), thumb,
        hotends: hotendsUsed({ ...hotendBase, filamentMap: nums(m.filament_maps).length ? nums(m.filament_maps).map(Math.round) : hotendBase.filamentMap },
          (est ? est.inks : []).map((i) => ({ slot: i.slot, mm: (i.metres || 0) * 1000, grams: i.grams || 0 }))),
      });
    }

    // Files and pictures stored with the project.
    const files = names.filter((e) => e.name.startsWith('Auxiliaries/') && !e.name.endsWith('/')).map((e) => {
      const rest = e.name.slice('Auxiliaries/'.length);
      const cut = rest.lastIndexOf('/');
      const ext = path.extname(rest).toLowerCase();
      return { entry: e.name, name: cut < 0 ? rest : rest.slice(cut + 1), folder: cut < 0 ? '' : rest.slice(0, cut), size: e.size, picture: ext in PICTURE_TYPES && e.size <= MAX_PICTURE };
    }).sort((a, b) => a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name));

    const known = plates.filter((p) => p.seconds !== null);
    const saved = readGlassLayout(zip);
    return {
      ok: true,
      path: file, fileName: path.basename(file), size: stat.size, modifiedAt: stat.mtimeMs,
      title: saved?.title || plainText(md.Title) || path.basename(file, path.extname(file)),
      titleFromFile: !plainText(md.Title),
      designer: plainText(md.Designer), description: plainText(md.Description), license: plainText(md.License),
      created: plainText(md.CreationDate), modified: plainText(md.ModificationDate), application: plainText(md.Application),
      printer: String(settings.printer_settings_id || settings.printer_model || ''),
      process: String(settings.print_settings_id || ''),
      layerHeight: num(settings.layer_height),
      plateType: String(settings.curr_bed_type || ''),
      inks, plates, files, notes,
      objectCount: objectNames.size,
      totals: { seconds: known.reduce((a, p) => a + p.seconds, 0), grams: known.reduce((a, p) => a + (p.grams || 0), 0), platesWithEstimate: known.length },
    };
  } finally { zip.close(); }
}

// One picture stored with the project, as a data address the page can show.
function readPicture(file, entry) {
  const name = String(entry);
  const type = PICTURE_TYPES[path.extname(name).toLowerCase()];
  if (!name.startsWith('Auxiliaries/') || !type) throw new Error('That is not a picture stored with the project.');
  const zip = openZip(file);
  try { return `data:${type};base64,${zip.read(name, { maxBytes: MAX_PICTURE }).toString('base64')}`; } finally { zip.close(); }
}

// The bytes of one file stored with the project, for saving a copy somewhere else.
function readAttachment(file, entry) {
  const name = String(entry);
  if (!name.startsWith('Auxiliaries/')) throw new Error('That is not a file stored with the project.');
  const zip = openZip(file);
  try { return zip.read(name, { maxBytes: MAX_ATTACHMENT }); } finally { zip.close(); }
}

function registerProjectIpc({ ipcMain, dialog, getWin, allow, checked, ext, history = null, folder = () => '', meshFor }) {
  const guarded = (fn) => async (...args) => { try { return await fn(...args); } catch (e) { return { ok: false, error: e.message }; } };
  ipcMain.handle('project:pick', async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Open a project', defaultPath: folder() || undefined, properties: ['openFile'], filters: [{ name: '3MF projects', extensions: ['3mf'] }] });
    return r.canceled ? null : allow(r.filePaths[0], ext);
  });
  let savingLayout = false;
  // Files this app wrote through the save dialog in this run. The page gets a handle, never a
  // path it could point at another file, so Save can only replace a file the person chose here.
  const savedTargets = new Map();
  ipcMain.handle('project:save-layout', guarded(async (_event, input, options = {}) => {
    if (savingLayout) return { ok: false, error: 'Wait for the current 3MF save to finish.' };
    savingLayout = true;
    try {
      const bytes = await exportProject(input, { meshFor });
      const target = typeof options?.target === 'string' && !options.saveAs ? savedTargets.get(options.target) : null;
      if (target) {
        await replaceSavedProject(target, bytes);
        return { ok: true, path: allow(target, ext), name: path.basename(target), target: options.target, replaced: true };
      }
      const defaultName = layoutFilename(input.title);
      const dir = folder();
      const result = await dialog.showSaveDialog(getWin(), {
        title: 'Save a new 3MF project',
        defaultPath: dir ? path.join(dir, defaultName) : defaultName,
        filters: [{ name: '3MF project', extensions: ['3mf'] }],
      });
      if (result.canceled || !result.filePath) return { ok: false, canceled: true };
      const destination = /\.3mf$/i.test(result.filePath) ? result.filePath : result.filePath + '.3mf';
      await writeNewProject(destination, bytes);
      const handle = randomUUID();
      savedTargets.set(handle, destination);
      return { ok: true, path: allow(destination, ext), name: path.basename(destination), target: handle };
    } finally { savingLayout = false; }
  }));
  ipcMain.handle('project:read', guarded(async (_e, p) => {
    const file = checked(p);
    const project = readProject(file);
    // The versions kept on this computer; a failure here never stops the project from opening.
    if (history) { try { project.versions = await history.record(file, project); } catch (e) { project.versions = null; project.versionsError = e.message; } }
    return project;
  }));
  ipcMain.handle('project:picture', guarded((_e, p, entry) => ({ ok: true, url: readPicture(checked(p), entry) })));
  ipcMain.handle('project:save-file', guarded(async (_e, p, entry) => {
    const data = readAttachment(checked(p), entry);
    const r = await dialog.showSaveDialog(getWin(), { title: 'Save a copy', defaultPath: folder() ? path.join(folder(), path.basename(String(entry))) : path.basename(String(entry)) });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    await fs.promises.writeFile(r.filePath, data);
    return { ok: true, path: r.filePath };
  }));
}

module.exports = { readProject, readPicture, readAttachment, registerProjectIpc, parseXml, plainText, modelMetadata };
