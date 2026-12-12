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

module.exports = { requireWithCliFixtures };
