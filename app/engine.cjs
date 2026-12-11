// Finds and runs the C++ engine. Every engine command prints one JSON object.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const exeName = process.platform === 'win32' ? 'bsg-engine.exe' : 'bsg-engine';

function candidates(resourcesPath) {
  const list = [];
  if (process.env.BSG_ENGINE) list.push(process.env.BSG_ENGINE);
  if (resourcesPath) list.push(path.join(resourcesPath, 'engine', exeName));
  list.push(path.join(__dirname, 'resources', 'engine', exeName));
  list.push(path.join(__dirname, '..', 'build', exeName));
  list.push(path.join(__dirname, '..', 'build', 'Release', exeName));
  return list;
}

function findEngine(resourcesPath) {
  return candidates(resourcesPath).find((p) => {
    try { return fs.statSync(p).isFile(); } catch { return false; }
  }) || null;
}

function parseOutput(stdout) {
  const text = String(stdout || '').trim();
  if (!text) throw new Error('The engine printed nothing.');
  const line = text.split(/\r?\n/).pop();
  return JSON.parse(line);
}

function runEngine(enginePath, args, { timeoutMs = 300000 } = {}) {
  return new Promise((resolve) => {
    if (!enginePath) {
      resolve({ ok: false, error: 'The engine was not found. Build it with CMake first (see README).' });
      return;
    }
    execFile(enginePath, args, { maxBuffer: 1024 * 1024 * 1024, timeout: timeoutMs, windowsHide: true },
      (err, stdout) => {
        try {
          resolve(parseOutput(stdout));
        } catch (parseErr) {
          resolve({ ok: false, error: err ? `The engine stopped: ${err.message}` : `The engine answer could not be read: ${parseErr.message}` });
        }
      });
  });
}

function sliceArgs(modelPath, outPath, opts = {}) {
  const num = (v, lo, hi, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= lo && n <= hi ? String(n) : String(fallback);
  };
  return [
    'slice', modelPath, '--out', outPath,
    '--layer-height', num(opts.layerHeight, 0.04, 1, 0.2),
    '--first-layer', num(opts.firstLayer, 0.04, 1, 0.2),
    '--bed', num(opts.bed, 50, 1000, 256),
    '--nozzle', num(opts.nozzle, 0.1, 2, 0.4),
    '--speed', num(opts.speed, 5, 1000, 60),
    '--nozzle-temp', num(opts.nozzleTemp, 0, 350, 220),
    '--bed-temp', num(opts.bedTemp, 0, 130, 55),
  ];
}

module.exports = { findEngine, runEngine, sliceArgs, parseOutput, exeName };
