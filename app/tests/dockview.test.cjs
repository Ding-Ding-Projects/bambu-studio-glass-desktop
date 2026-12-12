// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const dir = path.join(__dirname, '../ui/vendor/dockview');
const pin = require('../ui/vendor/dockview/provenance.json');

test('the offline workspace ships the pinned MIT core, theme, material controllers and licence', () => {
  assert.equal(pin.source, 'https://github.com/Ding-Ding-Projects/dockview-material');
  assert.equal(pin.revision, '020974734536782fcd1b5cf2d4b1d5200360e303');
  assert.equal(pin.license, 'MIT');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['LICENCE.md', 'dockview-core.min.js', 'provenance.json']);
  for (const file of ['dockview-core.min.js', 'LICENCE.md']) {
    const body = fs.readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n');
    assert.equal(createHash('sha256').update(body).digest('hex'), pin.sha256[file]);
  }
  const core = require('../ui/vendor/dockview/dockview-core.min.js');
  for (const key of ['createMaterialDockview', 'createNamedTabGroup', 'MaterialLayoutStore']) assert.equal(typeof core[key], 'function');
  assert.ok(require('../package.json').build.files.includes('ui/**'));
});
