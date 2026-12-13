'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Exercise the same shell as build.bat. Windows PowerShell 5.1 turns stderr
// from a missing checkout into a terminating error under the build's settings.
function inspect(dir) {
  return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-Command', '. ./scripts/common.ps1; Get-SourceState | ConvertTo-Json -Compress'],
    {cwd: dir, encoding: 'utf8', windowsHide: true, timeout: 15000});
}

test('portable builds select their own source marker without probing a parent checkout',
  {skip: process.platform !== 'win32'}, t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glass unpacked '));
    t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
    fs.mkdirSync(path.join(dir, 'scripts'));
    fs.copyFileSync(path.resolve(__dirname, '../../../scripts/common.ps1'), path.join(dir, 'scripts/common.ps1'));
    const marker = path.join(dir, 'SOURCE_COMMIT');
    fs.writeFileSync(marker, 'd'.repeat(40) + '\n');
    const result = inspect(dir);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.deepEqual(JSON.parse(result.stdout), {Kind: 'unpacked', Commit: 'd'.repeat(40), Tree: '', Index: '', Dirty: []});
    fs.writeFileSync(marker, 'HEAD\n');
    const malformed = inspect(dir);
    assert.equal(malformed.status, 1);
    assert.match(malformed.stdout, /SOURCE_COMMIT/);
    fs.unlinkSync(marker);
    assert.equal(inspect(dir).status, 1);
    fs.writeFileSync(marker, 'd'.repeat(40));
    fs.writeFileSync(path.join(dir, '.git'), 'gitdir: unavailable\n');
    assert.equal(inspect(dir).status, 1, 'a damaged checkout cannot fall back to bundled identity');
  });
