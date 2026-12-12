// The print queue: jobs sent from Bambu Studio while the printer was busy. The monitor keeps
// each print file in its data directory and sends the next job as soon as the printer is free,
// retrying with a growing wait after an upload or start failure.
//
// queue/queue.json holds the job list and the queue settings; queue/files/<id>.3mf holds the
// print files of jobs that have not finished.

import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const MAX_ATTEMPTS = 20;
export const FIRST_RETRY_MS = 20 * 1000;
export const MAX_RETRY_MS = 10 * 60 * 1000;
// After sending, the printer has this long to report that it started.
export const START_TIMEOUT_MS = 3 * 60 * 1000;
// The printer must stay free this long before a job is sent, so a state that flickers
// between reports does not start a print.
export const SETTLE_MS = 10 * 1000;

const ACTIVE = ['waiting', 'retrying', 'sending', 'starting', 'printing'];

const upper = (s) => String(s || '').toUpperCase();
export const printerBusy = (gcodeState) => ['RUNNING', 'PAUSE', 'PREPARE', 'SLICING', 'INIT'].includes(upper(gcodeState));
export const printerFree = (gcodeState) => ['IDLE', 'FINISH', 'FAILED'].includes(upper(gcodeState));

export function retryDelay(attempts) {
  return Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** Math.max(0, attempts - 1));
}

// A safe remote file name for the printer's storage: letters, digits, dot, dash, underscore.
export function remoteName(id, name) {
  const base = String(name || 'print').replace(/\.gcode\.3mf$|\.3mf$/i, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 60) || 'print';
  return `queue_${id}_${base}.3mf`;
}

// The project_file command Bambu Studio sends for a LAN print, with the options it chose.
export function projectFileCommand(job, sequence) {
  const p = job.params || {};
  const plate = Number.isInteger(job.plate) && job.plate > 0 ? job.plate : 1;
  const print = {
    // Options chosen in Bambu Studio come first; the fields that tie the command to this
    // upload always win.
    ...(p.print && typeof p.print === 'object' ? p.print : {}),
    sequence_id: String(sequence),
    command: 'project_file',
    param: `Metadata/plate_${plate}.gcode`,
    subtask_name: job.name,
    url: `file:///sdcard/${job.remote}`,
    md5: job.md5,
  };
  for (const [key, value] of Object.entries({ project_id: '0', profile_id: '0', task_id: '0', subtask_id: '0', timelapse: false, bed_leveling: true, bed_levelling: true, flow_cali: false, vibration_cali: false, layer_inspect: false, use_ams: false, bed_type: 'auto' }))
    if (print[key] === undefined) print[key] = value;
  return { print };
}

// Decides what the runner should do now. `world` is { connected, gcodeState, freeSinceMs,
// cooling, plateClear, now }. Returns { send: job } or { wait: reason }.
export function nextAction(queue, world) {
  if (queue.settings.paused) return { wait: 'paused' };
  if (queue.jobs.some((j) => ['sending', 'starting', 'printing'].includes(j.state))) return { wait: 'busy' };
  const ready = queue.jobs.filter((j) => j.state === 'waiting' || j.state === 'retrying');
  if (!ready.length) return { wait: 'empty' };
  if (!world.connected) return { wait: 'offline' };
  if (!printerFree(world.gcodeState)) return { wait: 'printer-busy' };
  if (world.now - world.freeSinceMs < SETTLE_MS) return { wait: 'settling' };
  if (world.cooling) return { wait: 'cooling' };
  if (queue.settings.waitForClear && !world.plateClear) return { wait: 'plate' };
  const due = ready.find((j) => !j.nextTryAt || Date.parse(j.nextTryAt) <= world.now);
  if (!due) return { wait: 'retry-later' };
  return { send: due };
}

export class PrintQueue {
  constructor(dir) {
    this.dir = path.join(dir, 'queue');
    this.files = path.join(this.dir, 'files');
    this.file = path.join(this.dir, 'queue.json');
    this.jobs = [];
    this.settings = { paused: false, waitForClear: true };
    this.pending = Promise.resolve();
  }

  async load() {
    await mkdir(this.files, { recursive: true });
    try {
      const saved = JSON.parse(await readFile(this.file, 'utf8'));
      this.jobs = Array.isArray(saved.jobs) ? saved.jobs : [];
      this.settings = { ...this.settings, ...(saved.settings || {}) };
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    // A job caught mid-send by a restart is tried again; one that was printing is left to the
    // printer's own state, which the runner follows.
    for (const job of this.jobs) if (job.state === 'sending' || job.state === 'starting') { job.state = 'retrying'; job.lastError = 'The monitor restarted while sending'; }
    await this.save();
  }

  async save() {
    const snapshot = JSON.stringify({ jobs: this.jobs, settings: this.settings }, null, 2);
    const write = this.pending.then(async () => {
      const tmp = this.file + '.tmp';
      await writeFile(tmp, snapshot, { mode: 0o600 });
      await rename(tmp, this.file);
    });
    this.pending = write.catch(() => {});
    await write;
  }

  newId() { return randomBytes(6).toString('hex'); }
  filePath(id) { return path.join(this.files, `${id}.3mf`); }

  find(id) { return this.jobs.find((j) => j.id === id); }

  active() { return this.jobs.filter((j) => ACTIVE.includes(j.state)); }

  async add(job) {
    this.jobs.push(job);
    // Keep the finished list from growing forever; the history keeps the full record.
    const finished = this.jobs.filter((j) => !ACTIVE.includes(j.state));
    if (finished.length > 100) {
      const drop = new Set(finished.slice(0, finished.length - 100).map((j) => j.id));
      this.jobs = this.jobs.filter((j) => !drop.has(j.id));
    }
    await this.save();
  }

  async finish(job, state, detail) {
    job.state = state;
    job.finishedAt = new Date().toISOString();
    if (detail) job.lastError = detail;
    // A failed job keeps its file so it can be tried again by hand.
    if (state === 'done' || state === 'cancelled') await rm(this.filePath(job.id), { force: true });
    await this.save();
  }

  async move(id, delta) {
    const order = this.jobs.filter((j) => j.state === 'waiting' || j.state === 'retrying');
    const i = order.findIndex((j) => j.id === id);
    const k = i + delta;
    if (i < 0 || k < 0 || k >= order.length) return false;
    const a = this.jobs.indexOf(order[i]);
    const b = this.jobs.indexOf(order[k]);
    [this.jobs[a], this.jobs[b]] = [this.jobs[b], this.jobs[a]];
    await this.save();
    return true;
  }

  publicJobs() {
    return this.jobs.map(({ params, ...rest }) => rest);
  }
}
