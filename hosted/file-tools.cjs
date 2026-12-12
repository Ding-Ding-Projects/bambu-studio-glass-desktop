// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const B64 = require('../app/ui/lib/base64.js');
const { encodeFile, decodeFile, job, setPaused, cancel } = require('../app/tools.cjs');
const { CATEGORIES, CONVERTERS, detect, convertersFor, targetsFor, planOutput, convert } = require('../app/convert.cjs');
const { reference } = require('./files.cjs');
const { fail } = require('./auth.cjs');

const INPUT_LIMIT = 12 * 1024 * 1024;
const hostMessage = 'This conversion needs native rendering or produces a folder. Use the desktop edition.';
const supported = (converter, target) => !converter.missing && !converter.needs && !target.folder && target.id !== 'gunzip';
const catalog = CONVERTERS.map((converter) => ({
  ...converter,
  from: converter.from || [],
  missing: converter.missing || (converter.needs || converter.targets?.every((target) => !supported(converter, target)) ? hostMessage : undefined),
  targets: converter.targets?.filter((target) => supported(converter, target)),
}));

function createFileTools({ files, dataDir, emit }) {
  const base64 = new Map();
  const undone = new Set();
  const jobs = new Map();
  let paused = false;

  async function source(ref) {
    const file = await files.get(ref);
    const stats = await fs.stat(file.path);
    if (stats.size > INPUT_LIMIT) throw fail(413, 'The file exceeds the conversion limit.');
    return file;
  }

  async function base64File(id, ref, opts = {}) {
    if (typeof id !== 'string' || !/^[a-z0-9-]{1,64}$/i.test(id)) throw fail(422, 'Invalid file job.');
    if (base64.size >= 2 || base64.has(id)) throw fail(429, 'Wait for an active file operation to finish.');
    const ctl = job((progress) => emit('tools:b64-progress', { id, ...progress }));
    base64.set(id, ctl);
    let output;
    let keep = false;
    try {
      const file = await source(ref);
      const mode = opts.mode === 'decode' ? 'decode' : 'encode';
      const name = B64.outputName(file.name, mode, () => false);
      output = await files.create(name, 'data');
      const result = await (mode === 'decode' ? decodeFile : encodeFile)(file.path, output.path, opts, ctl);
      if (!result.ok) return result;
      await files.finish(output);
      keep = true;
      const out = reference(output);
      undone.add(out);
      return { ...result, name: output.name, from: file.name, out };
    } catch (error) {
      if (error.status) throw error;
      return { ok: false, cancelled: Boolean(error.cancelled), offset: error.offset ?? -1, error: 'The Base64 file could not be prepared.' };
    } finally {
      base64.delete(id);
      if (output && !keep) await files.discard(output);
    }
  }

  function base64Control(id, action) {
    const ctl = base64.get(id);
    if (ctl) action(ctl);
    return Boolean(ctl);
  }

  const list = () => ({ paused, jobs: [...jobs.values()].map(({ control, src, converterId, targetId, ...entry }) => entry) });
  const changed = () => emit('convert:queue', list());
  const pump = () => {
    if (paused || [...jobs.values()].some((entry) => entry.state === 'running')) return;
    const next = [...jobs.values()].find((entry) => entry.state === 'waiting');
    if (next) void run(next);
  };

  async function run(entry) {
    entry.state = 'running';
    let output;
    let temporary;
    let emitted = 0;
    changed();
    try {
      temporary = await fs.mkdtemp(path.join(dataDir, 'conversion-'));
      output = await files.create(entry.outName);
      const result = await convert(entry.src, entry.converterId, entry.targetId, output.path, {
        deps: {}, workDir: temporary, job: entry.control,
        progress(done, total) {
          Object.assign(entry, { done, total });
          const now = Date.now();
          if (now - emitted > 150) { emitted = now; changed(); }
        },
      });
      await files.finish(output);
      Object.assign(entry, { state: 'done', out: reference(output), note: result.note, check: result.check, done: 1, total: 1 });
    } catch (error) {
      if (output) await files.discard(output);
      entry.state = error.cancelled ? 'cancelled' : 'failed';
      if (!error.cancelled) entry.error = 'The file could not be converted with the selected settings.';
    } finally {
      if (temporary) await fs.rm(temporary, { recursive: true, force: true });
      changed();
      pump();
    }
  }

  async function convertPlan(ref, converterId, targetId) {
    const file = await source(ref);
    const src = detect(file.path);
    const converter = convertersFor(src.type).find((item) => item.id === converterId);
    const target = converter && targetsFor(converter, src.type).find((item) => item.id === targetId && supported(converter, item));
    if (!target) throw fail(422, hostMessage);
    const { path: resultPath, dir, ...plan } = planOutput(src, converter, target, null);
    return { src, converter, target, plan: { ...plan, path: plan.name, dir: 'Hosted files' } };
  }

  const actions = {
    'tools:b64-file': base64File,
    'tools:b64-pause': (id, on) => base64Control(id, (ctl) => setPaused(ctl, !!on)),
    'tools:b64-cancel': (id) => base64Control(id, cancel),
    'tools:b64-undo': async (ref) => {
      if (!undone.delete(ref)) return { ok: false, error: 'Only a file prepared in this hosted session can be removed.' };
      await files.discard(await files.get(ref, 'data'));
      return { ok: true };
    },
    'convert:catalog': () => ({ categories: CATEGORIES, converters: catalog }),
    'convert:detect': async (ref) => {
      const file = await source(ref);
      const { path: local, dir, ...type } = detect(file.path);
      return { ...type, path: reference(file), dir: 'Hosted files',
        converters: convertersFor(type.type).map((converter) => ({ id: converter.id, targets: targetsFor(converter, type.type).filter((target) => supported(converter, target)).map((target) => target.id) })).filter((item) => item.targets.length) };
    },
    'convert:plan': async (ref, c, t) => (await convertPlan(ref, c, t)).plan,
    'convert:add': async (ref, converterId, targetId) => {
      const { src, converter, target, plan } = await convertPlan(ref, converterId, targetId);
      if (jobs.size >= 24) throw fail(429, 'Clear finished jobs before adding more.');
      const id = randomUUID();
      jobs.set(id, { id, src, converterId, targetId, control: job(), name: src.name, from: src.label,
        to: target.label, converter: converter.label, short: converter.label, state: 'waiting',
        done: 0, total: 1, outName: plan.name, at: Date.now(), size: src.size });
      changed();
      pump();
      return { ok: true, job: list().jobs.find((entry) => entry.id === id) };
    },
    'convert:cancel': (id) => {
      const entry = jobs.get(id);
      if (!entry) return false;
      if (entry.state === 'waiting') { entry.state = 'cancelled'; changed(); }
      else if (entry.state === 'running') cancel(entry.control);
      return true;
    },
    'convert:pause': (on) => {
      paused = !!on;
      for (const entry of jobs.values()) if (entry.state === 'running') setPaused(entry.control, paused);
      changed();
      pump();
      return true;
    },
    'convert:clear': () => {
      for (const [id, entry] of jobs) if (['done', 'failed', 'cancelled'].includes(entry.state)) jobs.delete(id);
      changed();
      return true;
    },
    'convert:list': list,
    'convert:storage': async () => {
      const stats = await fs.statfs(dataDir);
      return { dir: 'Hosted files', free: stats.bavail * stats.bsize, total: stats.blocks * stats.bsize,
        need: [...jobs.values()].filter((entry) => entry.state === 'waiting').reduce((sum, entry) => sum + entry.size * 5, 0) };
    },
    'convert:show': (id) => {
      const entry = jobs.get(id);
      return entry?.state === 'done' ? { ok: true, path: entry.out, name: entry.outName } : { ok: false, error: 'That file is not ready.' };
    },
  };
  return actions;
}

module.exports = { createFileTools };
