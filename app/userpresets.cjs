// Process presets of your own, made with Save as on the Process settings page. Each one is a
// printer's process preset (the base) plus the values you changed, kept in user-presets.json in
// the profile folder. The slicing engine still gets the base preset and the changed values, so
// nothing new has to be taught to it. The last one picked on each printer is remembered.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { STARTUP } = require('./ui/lib/prepare.js');

const MAX_PRESETS = 200;
const MAX_VALUES = 400;
const MAX_TEXT = 200;
const BAD_CHARS = /[\u0000-\u001f\u007f\u2028\u2029]/;

function cleanName(name) {
  const s = String(name == null ? '' : name).trim().replace(/\s+/g, ' ');
  if (!s) throw new Error('Give the preset a name.');
  if (s.length > 80) throw new Error('A preset name can be at most 80 characters.');
  if (BAD_CHARS.test(s)) throw new Error('A preset name cannot hold line breaks or control characters.');
  return s;
}

function cleanValues(values) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('The values to keep are missing.');
  const out = {};
  const keys = Object.keys(values);
  if (keys.length > MAX_VALUES) throw new Error('Too many values to keep in one preset.');
  for (const k of keys) {
    if (!/^[a-z0-9_]{1,64}$/.test(k)) throw new Error(`"${k.slice(0, 40)}" is not a setting name.`);
    const v = String(values[k]);
    if (v.length > MAX_TEXT || BAD_CHARS.test(v)) throw new Error(`The value of ${k} cannot be kept.`);
    out[k] = v;
  }
  return out;
}

function createUserPresets(file) {
  let data = null;
  function load() {
    if (data) return data;
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      data = { presets: Array.isArray(raw.presets) ? raw.presets.filter((p) => p && typeof p.name === 'string' && typeof p.printer === 'string' && typeof p.base === 'string') : [],
        selected: raw.selected && typeof raw.selected === 'object' ? raw.selected : {} };
    } catch { data = { presets: [], selected: {} }; }
    return data;
  }
  function write() {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
  }
  const copy = () => JSON.parse(JSON.stringify(load()));

  function list() { return { ok: true, ...copy() }; }

  // Saving under a name already used on the same printer replaces that one, as Save does in the source app.
  function save({ name, printer, base, values, startupMode = 'normal' } = {}) {
    try {
      const d = load();
      if (!STARTUP.choices.some((c) => c.value === startupMode)) throw new Error('Unknown print preparation mode.');
      const entry = { startupMode, name: cleanName(name), printer: cleanName(printer), base: cleanName(base), values: cleanValues(values), saved: new Date().toISOString() };
      const at = d.presets.findIndex((p) => p.printer === entry.printer && p.name === entry.name);
      if (at < 0 && d.presets.length >= MAX_PRESETS) return { ok: false, error: `You already have ${MAX_PRESETS} presets of your own. Remove one first.` };
      if (at >= 0) d.presets[at] = entry; else d.presets.push(entry);
      d.selected[entry.printer] = entry.name;
      write();
      return { ok: true, preset: entry, replaced: at >= 0 };
    } catch (e) { return { ok: false, error: e.message }; }
  }

  function remove({ name, printer } = {}) {
    const d = load();
    const before = d.presets.length;
    d.presets = d.presets.filter((p) => !(p.printer === printer && p.name === name));
    if (d.selected[printer] === name) delete d.selected[printer];
    if (d.presets.length === before) return { ok: false, error: 'That preset is not saved.' };
    try { write(); } catch (e) { return { ok: false, error: e.message }; }
    return { ok: true };
  }

  // name null: the printer's own presets are in use again.
  function select({ printer, name } = {}) {
    const d = load();
    if (typeof printer !== 'string' || !printer) return { ok: false, error: 'No printer given.' };
    if (name == null) delete d.selected[printer];
    else if (d.presets.some((p) => p.printer === printer && p.name === name)) d.selected[printer] = name;
    else return { ok: false, error: 'That preset is not saved.' };
    try { write(); } catch (e) { return { ok: false, error: e.message }; }
    return { ok: true };
  }

  return { list, save, remove, select };
}

function registerUserPresetIpc({ ipcMain, app }) {
  const store = createUserPresets(path.join(app.getPath('userData'), 'user-presets.json'));
  ipcMain.handle('userPresets:list', () => store.list());
  ipcMain.handle('userPresets:save', (_e, q) => store.save(q || {}));
  ipcMain.handle('userPresets:remove', (_e, q) => store.remove(q || {}));
  ipcMain.handle('userPresets:select', (_e, q) => store.select(q || {}));
  return store;
}

module.exports = { createUserPresets, registerUserPresetIpc, cleanName, cleanValues };
