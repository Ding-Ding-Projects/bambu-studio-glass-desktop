// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { findEngine, runEngine, sliceArgs } = require('../app/engine.cjs');
const { createSlicer, requiresFullSlice } = require('../app/slicer.cjs');
const { writePlate } = require('../app/plate.cjs');
const { createProfileBook } = require('../app/profiles.cjs');
const { readGcodeFile } = require('../app/gcode-reader.cjs');
const { readProject, readPicture, readAttachment } = require('../app/project.cjs');
const { projectToStl } = require('../app/project-meshes.cjs');
const { exportProject, layoutFilename } = require('../app/project-export.cjs');
const { createProjectHistory } = require('../app/project-history.cjs');
const { applyPrinterMelodies } = require('../app/melodies.cjs');
const { fail } = require('./auth.cjs');
const { reference } = require('./files.cjs');

function opaque(res, fallback) {
  if (!res?.ok) return { ok: false, error: fallback };
  const { path: localPath, ...rest } = res;
  return rest;
}

function createWorkspace({ dataDir, files, emit, meshEngine, printerMelodies, printJobs, slicer: injectedSlicer }) {
  const engine = meshEngine || process.env.BSG_MESH_ENGINE || findEngine();
  const slicer = injectedSlicer || createSlicer({
    userDataDir: dataDir,
    installation: process.env.BSG_ENGINE && process.env.BSG_RESOURCES
      ? { exe: process.env.BSG_ENGINE, resources: process.env.BSG_RESOURCES } : undefined,
  });
  const history = createProjectHistory(path.join(dataDir, 'project-history'));
  const profiles = slicer.paths ? createProfileBook(slicer.paths.resources) : null;
  let heavy = 0;

  async function bounded(run) {
    if (heavy >= 2) throw fail(429, 'Wait for an active workspace operation to finish.');
    heavy += 1;
    try { return await run(); } finally { heavy -= 1; }
  }

  const mesh = (local, opts) => runEngine(engine, ['info', local, '--mesh', '--bed', String(Math.max(50, Math.min(1000, Number(opts?.bed) || 256)))], { timeoutMs: 60_000 });

  async function storeOutput(name, write, kind) {
    const file = await files.create(name, kind);
    try {
      const details = await write(file.path);
      await files.finish(file);
      return { ...details, ok: true, path: reference(file), name: file.name };
    } catch (error) {
      await files.discard(file);
      if (error.status) throw error;
      return { ok: false, error: 'The output file could not be prepared.' };
    }
  }

  async function slice(modelRef, opts = {}) {
    if (opts?.destination && opts.destination !== 'local') throw fail(422, 'Select the hosted slicing engine.');
    const input = modelRef == null ? null : await files.get(modelRef, 'model');
    const estimate = ['yours', 'preset'].includes(opts?.estimate) ? opts.estimate : '';
    const plate = opts?.plate;
    const settings = opts?.plateSettings;
    const suppliedName = typeof settings?.name === 'string'
      ? settings.name.trim().replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '_').slice(0, 100)
      : '';
    const stem = suppliedName || path.basename(input?.name || 'Text plate', path.extname(input?.name || ''));
    const out = stem + (estimate ? '.estimate-' + estimate : '') + '.gcode';
    return bounded(async () => {
      const mixedInk = Array.isArray(plate) && plate.some((item) => item?.inkSlot != null && item.inkSlot !== 1);
      const extraOptions = mixedInk || (requiresFullSlice ? requiresFullSlice(opts || {}) : Boolean(settings || opts?.startupMode && opts.startupMode !== 'normal'));
      const status = await slicer.state();
      const supportsPlate = status.plateProtocol === 1;
      if (extraOptions && !supportsPlate) throw fail(422, 'This plate needs an updated full slicing engine.');
      const positionedPlate = supportsPlate && Array.isArray(plate) && plate.length > 0;
      if (opts?.positionedPlate && !positionedPlate) throw fail(422, 'A positioned slice needs its plate geometry.');
      const selectedOptions = { ...opts, positionedPlate };
      if (!supportsPlate) delete selectedOptions.plateSettings;
      const temporary = await fs.mkdtemp(path.join(dataDir, 'work-'));
      try {
        let model = input?.path;
        if (Array.isArray(plate) && plate.length) {
          if (plate.length > 128) throw fail(422, 'The plate has too many objects.');
          const paths = new Map();
          for (const item of plate) {
            if (item?.path != null) paths.set(item.path, (await files.get(item.path, 'model')).path);
          }
          try {
            model = await writePlate(plate, {
              checked: (ref) => { if (!paths.has(ref)) throw new Error('Open the model first.'); return paths.get(ref); },
              readMesh: (file) => mesh(file, opts), dir: temporary,
              format: positionedPlate ? 'full' : undefined, plateName: suppliedName,
            });
          } catch { throw fail(422, 'The plate geometry could not be prepared.'); }
        }
        if (!model) throw fail(422, 'The plate has no model.');
        return await storeOutput(out, async (output) => {
          const full = await slicer.slice(model, output, selectedOptions, (message) => {
            const progress = { percent: Number(message.percent), text: String(message.text).split(model).join('model').split(output).join('output') };
            emit(estimate ? 'slicer:estimate' : 'slicer:progress', estimate ? { ...progress, estimate } : progress);
          });
          if ((extraOptions || positionedPlate) && (!full || (full.ok && full.plate_protocol !== 1))) {
            throw fail(422, 'The full slicing engine did not confirm that it applied the plate settings.');
          }
          if (full?.code === 'plate-settings') throw fail(422, full.error);
          const result = full || await runEngine(engine, sliceArgs(model, output, opts), { timeoutMs: 120_000 });
          if (!result.ok) throw fail(422, 'The selected engine could not slice this plate. Review its geometry and print settings.');
          if (!estimate && typeof opts?.presets?.printer === 'string') {
            result.printerMelodies = await applyPrinterMelodies(output, opts.presets.printer, printerMelodies, result.startup_mode);
          }
          if (!estimate && printJobs) await printJobs.record(output, result);
          const { path: localPath, gcode, ...safe } = result;
          return { ...safe, gcode: null };
        }).then((result) => result.ok ? { ...result, gcode: result.path } : result);
      } finally { await fs.rm(temporary, { recursive: true, force: true }); }
    });
  }

  return {
    'engine:version': async () => opaque(await runEngine(engine, ['version'], { timeoutMs: 15_000 }), 'The mesh engine is unavailable.'),
    'model:info': (ref, opts) => bounded(async () => opaque(await mesh((await files.get(ref, 'model')).path, opts), 'The mesh engine could not open this model.')),
    'model:slice': slice,
    'gcode:read': (ref) => bounded(async () => opaque(await readGcodeFile((await files.get(ref, 'gcode')).path), 'The G-code could not be read.')),
    'gcode:export': async (ref) => { const file = await files.get(ref, 'gcode'); return { ok: true, path: reference(file), name: file.name }; },
    'slicer:state': async () => {
      const { path: localPath, error, ...state } = await slicer.state();
      return error ? { ...state, error: 'The full slicing engine is unavailable.' } : state;
    },
    'slicer:profiles': (query) => bounded(async () => opaque(await slicer.profiles(query || {}), 'The full slicing profiles are unavailable.')),
    'slicer:select': (selection) => slicer.select(selection),
    'presets:settings': (query) => profiles ? profiles.settings(query || {}) : { ok: false, error: 'The full slicing profiles are unavailable.' },
    'project:read': (ref) => bounded(async () => {
      const file = await files.get(ref, 'project');
      let project;
      try { project = readProject(file.path); } catch { throw fail(422, 'The 3MF project could not be read.'); }
      project.path = reference(file);
      try { project.versions = await history.record(file.path, project); } catch { project.versions = null; }
      return project;
    }),
    'project:picture': async (ref, entry) => ({ ok: true, url: readPicture((await files.get(ref, 'project')).path, entry) }),
    'project:save-file': async (ref, entry) => {
      const file = await files.get(ref, 'project');
      return storeOutput(path.basename(String(entry)), (output) => fs.writeFile(output, readAttachment(file.path, entry)));
    },
    'project:save-layout': (input) => bounded(async () => {
      let bytes;
      let name;
      try {
        name = layoutFilename(input?.title);
        bytes = await exportProject(input, { meshFor: async (ref, bed) => mesh((await files.get(ref, 'model')).path, { bed: bed.width }) });
      } catch (error) {
        if (error.status) throw error;
        throw fail(422, error.message);
      }
      return storeOutput(name, (output) => fs.writeFile(output, bytes, { flag: 'wx', mode: 0o600 }), 'project');
    }),
    'project:to-prepare': (ref, bed) => bounded(async () => {
      const file = await files.get(ref, 'project');
      const temporary = await fs.mkdtemp(path.join(dataDir, 'work-'));
      const created = [];
      try {
        const plates = projectToStl(file.path, temporary, bed);
        for (const plate of plates) {
          for (const object of plate.objects) {
            const target = await files.create(path.basename(object.path), 'model');
            created.push(target);
            await fs.copyFile(object.path, target.path);
            await files.finish(target);
            object.path = reference(target);
          }
        }
        return { ok: true, plates, layout: plates.layout };
      } catch {
        await Promise.all(created.map((file) => files.discard(file)));
        return { ok: false, error: 'The project geometry could not be opened in Prepare.' };
      } finally { await fs.rm(temporary, { recursive: true, force: true }); }
    }),
    'projectHistory:list': async (ref) => ({ ok: true, versions: history.list((await files.get(ref, 'project')).path) }),
    'projectHistory:save': async (ref, revision) => {
      const file = await files.get(ref, 'project');
      const source = history.copyOf(file.path, revision);
      if (!source) return { ok: false, error: 'This version has no saved project copy.' };
      return storeOutput(file.name, (output) => fs.copyFile(source, output), 'project');
    },
  };
}

module.exports = { createWorkspace };
