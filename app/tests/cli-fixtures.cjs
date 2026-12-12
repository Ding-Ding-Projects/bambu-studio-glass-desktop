'use strict';
// Load a module with a subprocess fixture that uses Node directly on every platform.
// SPDX-License-Identifier: AGPL-3.0-only
const { mock } = require('node:test');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function requireWithCliFixtures(modulePath, fixtures) {
  const spawn = childProcess.spawn;
  const intercept = mock.method(childProcess, 'spawn', (exe, args, options) => {
    if (!Object.hasOwn(fixtures, exe)) {
      // Exercise native ENOENT for explicitly missing executables, without a PATH search.
      if (path.isAbsolute(exe) && !fs.existsSync(exe)) return spawn(exe, args, options);
      throw new Error(`Unexpected subprocess in fixture: ${exe}`);
    }
    return spawn(process.execPath, [...fixtures[exe], ...args], options);
  });
  try {
    return require(modulePath);
  } finally {
    intercept.mock.restore();
  }
}

// A local build also stages an engine under app/resources. Hide only that
// fallback during discovery so a missing-engine test exercises the same code
// on a fresh checkout and immediately after building.
function withoutInstalledSlicer(discover) {
  const saved = process.env.BSG_SLICER;
  const stat = fs.statSync;
  const home = path.join(__dirname, '..', 'resources', 'engine', 'slicer');
  const intercept = mock.method(fs, 'statSync', (file, ...args) => {
    if (typeof file === 'string' && path.dirname(file) === home) {
      throw Object.assign(new Error('Missing test engine'), { code: 'ENOENT' });
    }
    return stat(file, ...args);
  });
  delete process.env.BSG_SLICER;
  try { return discover(); }
  finally {
    intercept.mock.restore();
    if (saved !== undefined) process.env.BSG_SLICER = saved;
  }
}

module.exports = { requireWithCliFixtures, withoutInstalledSlicer };
