// Finds and runs bsg-slicer, the full slicing engine: the source fork's slicing
// library with its printer, process and Ink profiles. Each command prints one
// JSON object on its last line and reports progress as JSON lines on stderr.
// When the program is not there, callers fall back to the small bsg-engine.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { plateSliceArgs, requiresFullSlice, sliceProtocolMatches } = require('./plate-slice.cjs');
const { projectSettingArgs } = require('./project-presets.cjs');

const exeName = process.platform === 'win32' ? 'bsg-slicer.exe' : 'bsg-slicer';
const DEFAULT_PRINTER = 'Bambu Lab A1 0.4 nozzle';
const DEFAULT_VENDOR = 'BBL';
const MAX_OVERRIDES = 64;

function isFile(p) { try { return fs.statSync(p).isFile(); } catch { return false; } }
function hasProfiles(dir) { try { return fs.statSync(path.join(dir, 'profiles')).isDirectory(); } catch { return false; } }

// Where the program and its resources folder (the one that holds profiles/) may be.
function candidates(resourcesPath) {
  const list = [];
  if (process.env.BSG_SLICER) {
    list.push({ exe: process.env.BSG_SLICER, resources: process.env.BSG_SLICER_RESOURCES || path.join(path.dirname(process.env.BSG_SLICER), 'resources') });
  }
  const homes = [];
  if (resourcesPath) homes.push(path.join(resourcesPath, 'engine', 'slicer'));
  homes.push(path.join(__dirname, 'resources', 'engine', 'slicer'));
  for (const home of homes) list.push({ exe: path.join(home, exeName), resources: path.join(home, 'resources') });
  return list;
}

function findSlicer(resourcesPath) {
  return candidates(resourcesPath).find((c) => isFile(c.exe) && hasProfiles(c.resources)) || null;
}

function parseOutput(stdout) {
  const text = String(stdout || '').trim();
  if (!text) throw new Error('The slicing engine printed nothing.');
  return JSON.parse(text.split(/\r?\n/).pop());
}

// Runs one command. Progress lines on stderr go to onProgress as { percent, text }.
function runSlicer(exe, args, { timeoutMs = 1800000, onProgress } = {}) {
  return new Promise((resolve) => {
    if (!exe) { resolve({ ok: false, error: 'The full slicing engine is not installed.' }); return; }
    let child;
    try {
      child = spawn(exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      resolve({ ok: false, error: `The slicing engine could not start: ${err.message}` });
      return;
    }
    let out = '';
    let errTail = '';
    let pending = '';
    let done = false;
    const finish = (res) => { if (!done) { done = true; clearTimeout(timer); resolve(res); } };
    const timer = setTimeout(() => {
      child.kill();
      finish({ ok: false, error: 'The slicing engine took too long and was stopped.' });
    }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => {
      pending += d;
      const lines = pending.split(/\r?\n/);
      pending = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        let msg = null;
        if (line.startsWith('{')) { try { msg = JSON.parse(line); } catch { msg = null; } }
        if (msg && typeof msg.percent === 'number') {
          if (onProgress) onProgress({ percent: msg.percent, text: String(msg.text || '') });
        } else {
          errTail = (errTail + line + '\n').slice(-2000);
        }
      }
    });
    child.on('error', (err) => finish({ ok: false, error: `The slicing engine could not start: ${err.message}` }));
    child.on('close', (code) => {
      try {
        finish(parseOutput(out));
      } catch {
        const last = errTail.trim().split('\n').pop() || '';
        finish({ ok: false, error: `The slicing engine stopped${code === null ? '' : ` with code ${code}`}${last ? `: ${last}` : '.'}` });
      }
    });
  });
}

const cleanName = (v) => (typeof v === 'string' && v.length > 0 && v.length <= 200 && !/[\r\n\0]/.test(v) ? v : null);

function profileArgs(resources, { vendor, printer } = {}) {
  const args = ['profiles', '--resources', resources, '--vendor', cleanName(vendor) || DEFAULT_VENDOR];
  if (cleanName(printer)) args.push('--printer', cleanName(printer));
  return args;
}

// Setting changes on top of the chosen presets. Keys are the slicing library's
// own setting names; values are passed as text for the library to check.
function overrideArgs(overrides) {
  const args = [];
  if (!overrides || typeof overrides !== 'object') return args;
  let count = 0;
  for (const [key, value] of Object.entries(overrides)) {
    if (count >= MAX_OVERRIDES) break;
    if (!/^[a-z][a-z0-9_]{0,80}$/.test(key)) continue;
    if (value === null || value === undefined || typeof value === 'object') continue;
    const text = String(value);
    if (text.length > 2000 || /[\0]/.test(text)) continue;
    args.push('--set', `${key}=${text}`);
    count += 1;
  }
  return args;
}

// The purge table for each nozzle these presets and settings give, without a slice.
function flushArgs(resources, sel = {}, overrides) {
  const args = ['flush', '--resources', resources, '--vendor', cleanName(sel.vendor) || DEFAULT_VENDOR,
    '--printer', cleanName(sel.printer) || DEFAULT_PRINTER];
  for (const ink of Array.isArray(sel.inks) ? sel.inks.slice(0, 32) : []) {
    if (cleanName(ink)) args.push('--filament', cleanName(ink));
  }
  return args.concat(overrideArgs(overrides));
}

function sliceArgs(resources, modelPath, outPath, sel = {}, opts = {}) {
  const args = ['slice', modelPath, '--out', outPath, '--resources', resources,
    '--vendor', cleanName(sel.vendor) || DEFAULT_VENDOR,
    '--printer', cleanName(sel.printer) || DEFAULT_PRINTER];
  if (cleanName(sel.process)) args.push('--process', cleanName(sel.process));
  for (const ink of Array.isArray(sel.inks) ? sel.inks.slice(0, 32) : []) {
    if (cleanName(ink)) args.push('--filament', cleanName(ink));
  }
  if (opts.dataDir) args.push('--data-dir', opts.dataDir);
  // Also the print file Bambu Studio sends, beside the G-code; newer printers need it to start.
  // An engine without --export-3mf ignores it and Send falls back to its own wrapper.
  if (/\.gcode$/i.test(outPath)) args.push('--export-3mf', outPath.replace(/\.gcode$/i, '.gcode.3mf'));
  return args.concat(projectSettingArgs(opts.projectSettings), overrideArgs(opts.overrides), plateSliceArgs(opts));
}

// The printer, process and Ink presets the person last chose, kept in one small file.
function createSelectionStore(file) {
  const read = () => {
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      return j && typeof j === 'object' ? j : {};
    } catch { return {}; }
  };
  const tidy = (sel) => {
    const out = {};
    if (cleanName(sel.vendor)) out.vendor = sel.vendor;
    if (cleanName(sel.printer)) out.printer = sel.printer;
    if (cleanName(sel.process)) out.process = sel.process;
    if (Array.isArray(sel.inks)) out.inks = sel.inks.filter(cleanName).slice(0, 32);
    return out;
  };
  return {
    get: () => tidy(read()),
    set: (sel) => {
      const before = tidy(read());
      const change = tidy(sel && typeof sel === 'object' ? sel : {});
      const next = { ...before, ...change };
      // A new printer keeps the old process and Ink only when they were sent with it.
      if (change.printer && change.printer !== before.printer) {
        if (!change.process) delete next.process;
        if (!change.inks) delete next.inks;
      }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(next, null, 2));
      return next;
    },
  };
}

// Bambu Studio's own list of Ink presets renamed for each printer, kept beside the profiles.
function inkRenames(resources, vendor, printer) {
  try {
    const folder = /^[A-Za-z0-9_-]{1,40}$/.test(String(vendor || '')) ? vendor : DEFAULT_VENDOR;
    const file = path.join(resources, 'profiles', folder, 'filament', 'filament_name_map.json');
    const map = JSON.parse(fs.readFileSync(file, 'utf8'));
    const own = map && typeof map === 'object' ? map[printer] : null;
    if (!own || typeof own !== 'object') return {};
    return Object.fromEntries(Object.entries(own).filter(([from, to]) => cleanName(from) && cleanName(to)).slice(0, 2000));
  } catch { return {}; }
}

// One object the main process uses for everything about the full slicing engine.
// destinations: where a slice can run besides this computer (destinations/index.cjs).
// Given safeStorage instead, the list is made here and kept in the user data folder.
function createSlicer({ resourcesPath, userDataDir, safeStorage, destinations, installation } = {}) {
  const found = installation ? (isFile(installation.exe) && hasProfiles(installation.resources) ? installation : null) : findSlicer(resourcesPath);
  const base = userDataDir || path.join(os.tmpdir(), 'bambu-studio-glass');
  const store = createSelectionStore(path.join(base, 'slicer-presets.json'));
  if (!destinations && safeStorage) {
    const d = require('./destinations/index.cjs');
    destinations = d.createDestinations({ file: d.file(base), keyStore: d.safeKeyStore(safeStorage) });
  }
  const dataDir = path.join(base, 'slicer-data');
  let versionInfo = null;
  let versionProbe;
  const engineVersion = () => versionProbe ||= runSlicer(found.exe, ['version'], { timeoutMs: 30000 })
    .then((result) => { if (!result.ok) versionProbe = null; return result; });

  async function state() {
    if (!found) return { ok: true, available: false, mode: 'walls-only', selection: store.get() };
    if (!versionInfo) versionInfo = await engineVersion();
    if (!versionInfo.ok) {
      const error = versionInfo.error;
      versionInfo = null;
      return { ok: false, available: false, mode: 'walls-only', error, path: found.exe, selection: store.get() };
    }
    return {
      ok: true, available: true, mode: 'full', path: found.exe,
      engine: versionInfo.engine, engineVersion: versionInfo.engine_version, forkCommit: versionInfo.fork_commit,
      defaultPrinter: DEFAULT_PRINTER, selection: store.get(), plateProtocol: versionInfo.plate_protocol || 0,
      platePaint: versionInfo.plate_paint || 0,
      plateObjectSettings: versionInfo.plate_object_settings || 0,
    };
  }

  async function profiles(query = {}) {
    if (!found) return { ok: false, available: false, error: 'The full slicing engine is not installed.' };
    const result = await runSlicer(found.exe, profileArgs(found.resources, query), { timeoutMs: 120000 });
    // Older Ink preset names Bambu Studio renames for this printer when it opens a project.
    if (result && result.ok && typeof result.printer === 'string') result.ink_renames = inkRenames(found.resources, query.vendor, result.printer);
    return result;
  }

  async function flush(query = {}) {
    if (!found) return { ok: false, available: false, error: 'The full slicing engine is not installed.' };
    const sel = { ...store.get(), ...(query.presets && typeof query.presets === 'object' ? query.presets : {}) };
    return runSlicer(found.exe, flushArgs(found.resources, sel, query.overrides), { timeoutMs: 60000 });
  }

  function select(sel) {
    try { return { ok: true, selection: store.set(sel) }; } catch (err) { return { ok: false, error: `The choice could not be saved: ${err.message}` }; }
  }

  // Returns null when the full engine is not installed, so the caller can fall back.
  async function sliceHere(modelPath, outPath, sel, opts, onProgress) {
    if (!found) return null;
    fs.mkdirSync(dataDir, { recursive: true });
    const protocolRequired = requiresFullSlice(opts) || plateSliceArgs(opts).length > 0;
    if (protocolRequired && (await engineVersion()).plate_protocol !== 1) {
      return { ok: false, code: 'plate-protocol', error: 'Update the full slicing engine to use positioned plates, plate settings or startup modes.' };
    }
    if (opts.painted && (await engineVersion()).plate_paint !== 1) {
      return { ok: false, code: 'plate-paint', error: 'Update the full slicing engine to slice painted supports, seams or colours.' };
    }
    if (opts.objectSettings && (await engineVersion()).plate_object_settings !== 1) {
      return { ok: false, code: 'plate-object-settings', error: 'Update the full slicing engine to slice the settings this project keeps on its objects.' };
    }
    const projectKeys = projectSettingArgs(opts.projectSettings).length / 2;
    const projectReady = !projectKeys || (await engineVersion()).project_settings === 1;
    const args = sliceArgs(found.resources, modelPath, outPath, sel, { ...opts, dataDir, projectSettings: projectReady ? opts.projectSettings : null });
    const result = await runSlicer(found.exe, args, { onProgress });
    if (result && result.ok && !projectReady) {
      result.warnings = [...(Array.isArray(result.warnings) ? result.warnings : []),
        'This slicing engine is older than the project settings it was given. Update it to slice with the settings the project changed.'];
    }
    if (result.ok && !sliceProtocolMatches(result, opts)) {
      return { ok: false, code: 'plate-protocol', error: 'The slicing engine did not confirm the applied plate settings.' };
    }
    return result;
  }

  // Slices on the chosen place: sent away, sliced there and fetched back, or
  // here. Returns null when nothing here can do it (the walls-only engine then).
  async function slice(modelPath, outPath, opts = {}, onProgress) {
    try { plateSliceArgs(opts); } catch (err) {
      return { ok: false, code: 'plate-settings', error: err.message };
    }
    const sel = { ...store.get(), ...(opts.presets && typeof opts.presets === 'object' ? opts.presets : {}) };
    if (destinations) {
      const res = await destinations.slice(modelPath, outPath, sel, opts, onProgress);
      if (res && !res.ok && res.fallBack === 'always' && res.canFallBack && found) {
        // The person chose to slice here whenever a place fails; the failure still shows.
        const here = await sliceHere(modelPath, outPath, sel, opts, onProgress);
        return { ...here, fellBackFrom: res };
      }
      if (res) return res;
    }
    if (!found && requiresFullSlice(opts)) {
      return { ok: false, code: 'full-slicer-needed', error: 'These plate settings need the full slicing engine.' };
    }
    return sliceHere(modelPath, outPath, sel, opts, onProgress);
  }

  return { available: Boolean(found), paths: found, state, profiles, flush, select, slice, destinations: destinations || null };
}

// The window's side of it. Slicing itself stays on the model:slice channel.
function registerSlicerIpc({ ipcMain, slicer }) {
  ipcMain.handle('slicer:state', () => slicer.state());
  ipcMain.handle('slicer:profiles', (_e, query) => slicer.profiles(query && typeof query === 'object' ? query : {}));
  ipcMain.handle('slicer:select', (_e, sel) => slicer.select(sel));
  ipcMain.handle('slicer:flush', (_e, query) => (slicer.flush ? slicer.flush(query && typeof query === 'object' ? query : {}) : { ok: false, error: 'The full slicing engine is not installed.' }));
  if (slicer.destinations) {
    require('./destinations/index.cjs').registerDestinationsIpc({
      ipcMain, destinations: slicer.destinations,
      // Only GitHub's own device page is ever opened here (see destinations/github.cjs).
      openPage: (url) => { if (url === 'https://github.com/login/device') require('electron').shell.openExternal(url); },
    });
  }
}

module.exports = {
  findSlicer, runSlicer, parseOutput, profileArgs, flushArgs, sliceArgs, overrideArgs, projectSettingArgs, inkRenames,
  createSelectionStore, createSlicer, registerSlicerIpc, requiresFullSlice, exeName, DEFAULT_PRINTER, DEFAULT_VENDOR,
};
