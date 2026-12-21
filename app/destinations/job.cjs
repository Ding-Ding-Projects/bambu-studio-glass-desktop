'use strict';
// What every slice destination shares: the list of kinds, the shape of a
// failure, and the rule that a downloaded file only counts as sliced once its
// checksum matches.
// SPDX-License-Identifier: AGPL-3.0-only
const crypto = require('node:crypto');
const fs = require('node:fs');
const { plateSliceArgs, sliceProtocolMatches } = require('../plate-slice.cjs');
const { projectSettingArgs } = require('../project-presets.cjs');

// A slice can run on this computer or be sent away, sliced there and fetched back.
const KINDS = Object.freeze({
  local: { label: 'This computer', remote: false },
  'github-actions': { label: 'GitHub Actions', remote: true },
  aws: { label: 'Amazon Web Services', remote: true },
  'docker-service': { label: 'Slice service', remote: true },
  'windows-vm': { label: 'Windows virtual machine', remote: true },
  'docker-ssh': { label: 'Docker host over SSH', remote: true },
});

// The three things a remote slice does, in order. Progress and failures name one.
const STEPS = Object.freeze({ send: 'Sending the model', slice: 'Slicing', download: 'Downloading the sliced file' });

const DEFAULT_WAIT_MS = 20 * 60 * 1000;

const sleep = (ms, signal) => new Promise((resolve) => {
  const t = setTimeout(resolve, ms);
  if (signal) signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
});

const brief = (dest) => ({
  id: dest && dest.id ? String(dest.id) : 'local',
  kind: dest && dest.kind ? String(dest.kind) : 'local',
  label: dest && dest.label ? String(dest.label) : (KINDS[dest && dest.kind] || KINDS.local).label,
});

// One shape for every failure, so the window can always say where and at which
// step it went wrong and offer "Try again" and "Slice on this computer".
function failure(dest, step, code, error, extra = {}) {
  const text = String(error || 'The slice did not finish.').trim();
  return {
    ok: false, code: code || 'failed', error: text.charAt(0).toUpperCase() + text.slice(1),
    destination: brief(dest), step, stepLabel: STEPS[step] || step, canRetry: true, canFallBack: true, ...extra,
  };
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', (d) => hash.update(d)).on('error', reject).on('end', () => resolve(hash.digest('hex')));
  });
}

const partOf = (out) => `${out}.part`;

// The sliced file arrives as "<out>.part". It becomes "<out>" only when its
// checksum is the one the destination gave, so a half download is never shown
// as a finished slice.
async function finishDownload(out, expectedSha) {
  const part = partOf(out);
  const want = String(expectedSha || '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(want)) { discard(out); return { ok: false, code: 'no-checksum', error: 'The destination gave no checksum for the sliced file.' }; }
  let got;
  try { got = await sha256File(part); } catch { discard(out); return { ok: false, code: 'download-broken', error: 'The sliced file did not arrive.' }; }
  if (got !== want) { discard(out); return { ok: false, code: 'checksum', error: 'The sliced file that arrived is not the one that was sliced. It was thrown away.' }; }
  fs.rmSync(out, { force: true });
  fs.renameSync(part, out);
  return { ok: true, sha256: got, bytes: fs.statSync(out).size };
}

function discard(out) {
  try { fs.rmSync(partOf(out), { force: true }); } catch { /* nothing to remove */ }
}

// Progress as the window gets it: the usual percent and text, plus which step.
function progress(onProgress, step, percent, text) {
  if (typeof onProgress !== 'function') return;
  const p = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
  try { onProgress({ percent: p, text: text || STEPS[step], phase: step }); } catch { /* the window may be gone */ }
}

const cleanName = (v) => (typeof v === 'string' && v.length > 0 && v.length <= 200 && !/[\0\r\n]/.test(v) ? v : '');

// The presets and overrides of one slice, as a destination needs them.
function jobSettings(sel = {}, opts = {}) {
  const out = {};
  if (cleanName(sel.vendor)) out.vendor = sel.vendor;
  if (cleanName(sel.printer)) out.printer = sel.printer;
  if (cleanName(sel.process)) out.process = sel.process;
  out.inks = Array.isArray(sel.inks) ? sel.inks.filter(cleanName).slice(0, 32) : [];
  out.overrides = {};
  const o = opts.overrides && typeof opts.overrides === 'object' ? opts.overrides : {};
  for (const [key, value] of Object.entries(o)) {
    if (!/^[a-z][a-z0-9_]{0,80}$/.test(key)) continue;
    if (value === null || value === undefined || typeof value === 'object') continue;
    const text = String(value);
    if (text.length > 2000 || /[\0\r\n]/.test(text)) continue;
    out.overrides[key] = text;
  }
  // The settings a Bambu Studio project changed from its presets, kept as their JSON text.
  const project = projectSettingArgs(opts.projectSettings);
  if (project.length) {
    out.projectSettings = {};
    for (let i = 1; i < project.length; i += 2) {
      const at = project[i].indexOf('=');
      out.projectSettings[project[i].slice(0, at)] = JSON.parse(project[i].slice(at + 1));
    }
  }
  const plate = plateSliceArgs(opts);
  const value = (name) => plate.includes(name) ? plate[plate.indexOf(name) + 1] : null;
  if (opts.positionedPlate) out.positionedPlate = true;
  // Painting travels in the plate file; the far engine has to confirm that it read it.
  if (opts.painted) out.painted = true;
  if (opts.objectSettings) out.objectSettings = true;
  const mode = value('--startup-mode');
  if (mode) out.startupMode = mode;
  const name = value('--plate-name');
  const config = value('--plate-settings');
  if (name || config) out.plateSettings = { ...(config ? JSON.parse(config) : {}), ...(name ? { name } : {}) };
  return out;
}

// The slicing program's arguments, one per line, for a machine that reads them
// from a file ("--args-file"). Paths are the far machine's own.
function argsFileText({ model, out, resources, dataDir, settings }) {
  const s = settings || {};
  const args = ['slice', model, '--out', out, '--resources', resources,
    '--vendor', cleanName(s.vendor) || 'BBL', '--printer', cleanName(s.printer) || 'Bambu Lab A1 0.4 nozzle'];
  if (cleanName(s.process)) args.push('--process', s.process);
  for (const ink of s.inks || []) if (cleanName(ink)) args.push('--filament', ink);
  if (dataDir) args.push('--data-dir', dataDir);
  args.push(...projectSettingArgs(s.projectSettings));
  for (const [key, value] of Object.entries(s.overrides || {})) args.push('--set', `${key}=${value}`);
  return `${args.concat(plateSliceArgs(s)).join('\n')}\n`;
}

// A slice is not handed over when its numbers cannot be right.
function saneResult(res) {
  if (!res || typeof res !== 'object') return false;
  if ('estimated_seconds' in res) {
    const s = res.estimated_seconds;
    if (typeof s !== 'number' || !Number.isFinite(s) || s < 0 || s > 366 * 24 * 3600) return false;
  }
  if (typeof res.estimated_time === 'string' && res.estimated_time.trim().startsWith('-')) return false;
  return true;
}

module.exports = {
  KINDS, STEPS, DEFAULT_WAIT_MS, sleep, brief, failure, sha256File, partOf, finishDownload, discard,
  progress, cleanName, jobSettings, argsFileText, saneResult, sliceProtocolMatches,
};
