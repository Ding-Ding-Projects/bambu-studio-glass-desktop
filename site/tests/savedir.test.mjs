// Saving into a chosen folder on the Tools page: safe names, numbered copies, nothing overwritten.
// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const SD = require(join(here, '..', 'src', 'savedir-core.js'));

// A folder handle that keeps files in memory, shaped like the browser's.
function fakeDir(start = {}) {
  const files = { ...start };
  return {
    files,
    async getFileHandle(name, opts) {
      if (!(opts && opts.create) && !(name in files)) { const e = new Error('not found'); e.name = 'NotFoundError'; throw e; }
      return { async createWritable() { let data; return { async write(b) { data = b; }, async close() { files[name] = data; }, async abort() {} }; } };
    },
  };
}

test('names are made safe for any folder', () => {
  assert.equal(SD.safeName('a/b\\c:d*e?.txt'), 'a-b-c-d-e-.txt');
  assert.equal(SD.safeName('  ..report.json.. '), 'report.json');
  assert.equal(SD.safeName(''), 'file');
  assert.equal(SD.safeName(null), 'file');
  assert.equal(SD.safeName('CON.txt'), '_CON.txt');
  assert.ok(SD.safeName('x'.repeat(400)).length <= 180);
});

test('other names are numbered the way a downloads folder does it', () => {
  assert.equal(SD.numbered('report.json', 1), 'report.json');
  assert.equal(SD.numbered('report.json', 2), 'report (2).json');
  assert.equal(SD.numbered('notes', 3), 'notes (3)');
  assert.equal(SD.numbered('.hidden', 2), '.hidden (2)');
});

test('a file of the same name is kept and the new one gets a number', async () => {
  const dir = fakeDir({ 'frame.png': 'old', 'frame (2).png': 'older' });
  const used = await SD.write(dir, 'frame.png', 'new');
  assert.equal(used, 'frame (3).png');
  assert.equal(dir.files['frame.png'], 'old');
  assert.equal(dir.files['frame (2).png'], 'older');
  assert.equal(dir.files['frame (3).png'], 'new');
  assert.equal(await SD.write(dir, 'other.txt', 'x'), 'other.txt');
});

test('a folder that refuses a look is reported, not overwritten', async () => {
  const dir = { async getFileHandle() { const e = new Error('no'); e.name = 'NotAllowedError'; throw e; } };
  await assert.rejects(SD.write(dir, 'a.txt', 'x'), /no/);
});

test('picking needs the browser picker in a secure page', () => {
  assert.equal(SD.canPick(null), false);
  assert.equal(SD.canPick({}), false);
  assert.equal(SD.canPick({ showDirectoryPicker() {}, isSecureContext: false }), false);
  assert.equal(SD.canPick({ showDirectoryPicker() {}, isSecureContext: true }), true);
});

test('the saver keeps nothing and sends nothing', () => {
  const src = readFileSync(join(here, '..', 'src', 'savedir-core.js'), 'utf8');
  for (const bad of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon(', 'localStorage', 'indexedDB', 'import(']) assert.ok(!src.includes(bad), bad);
});
