// Print preparation on the process and Send surfaces. SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const P = require('../ui/lib/prepare.js');
const S = require('../ui/lib/sendprint.js');
const { createUserPresets } = require('../userpresets.cjs');
const words = require('../ui/i18n/yue-HK.json').strings;

test('a faster start needs both the protocol and explicit support from the active profile', () => {
  const all = ['normal', 'express', 'super-express'];
  for (const protocol of [undefined, 0, '1', 2]) assert.deepEqual(P.startupModes(protocol, all), ['normal']);
  for (const offered of [undefined, [], 'express', ['unsafe']]) assert.deepEqual(P.startupModes(1, offered), ['normal']);
  assert.deepEqual(P.startupModes(1, [...all, 'unsafe', 'express']), all);
  const partial = P.startupModes(1, ['express']);
  assert.equal(P.startupMode('super-express', partial), 'normal');
  assert.equal(P.startupMode('express', partial), 'express');
  assert.match(P.startupHelp('normal', ['normal']), /Use Normal/);
  assert.ok(P.PROCESS_ROWS.includes(P.STARTUP));
  assert.ok(!P.SETTINGS.includes(P.STARTUP));
  assert.deepEqual(P.overrides({ startupMode: 'express' }, {}), {});
  for (const mode of all) {
    assert.ok(words[P.startupHelp(mode, all)]);
    assert.ok(words[P.display(P.STARTUP, mode)]);
  }
});

test('only Save as stores the mode, separately from engine overrides and per printer', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glass-startup-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'presets.json');
  const input = { name: 'My preset', printer: 'Model A', base: 'Stock', values: {} };
  const presets = createUserPresets(file);
  assert.equal(presets.save({ ...input, startupMode: 'unlisted' }).ok, false);
  assert.ok(!fs.existsSync(file));
  assert.equal(presets.save(input).preset.startupMode, 'normal');
  assert.equal(presets.save({ ...input, startupMode: 'express' }).replaced, true);
  assert.equal(presets.save({ ...input, printer: 'Model B', startupMode: 'super-express' }).ok, true);
  const stored = createUserPresets(file).list().presets;
  assert.deepEqual(stored.map((p) => p.startupMode), ['express', 'super-express']);
  for (const entry of stored) assert.deepEqual(entry.values, {});
});

test('Send uses only the mode exported with a generated job and locks incompatible switches', () => {
  const values = { levelling: true, flowCali: true };
  for (const from of ['file', 'walls-only', undefined]) {
    assert.deepEqual(S.setupOptions(S.preparation(from, 'super-express'), true, values), values);
  }
  assert.deepEqual(S.setupOptions(S.preparation('full', 'unknown'), true, values), values);
  assert.deepEqual(S.setupOptions(S.preparation('full', 'normal'), true, values), { ...values, startupMode: 'normal' });
  for (const startupMode of ['express', 'super-express']) {
    for (const three of [false, true]) {
      assert.deepEqual(S.setupOptions(S.preparation('full', startupMode), three, values), { startupMode, levelling: false, flowCali: false });
    }
  }
});
