// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
// tools/slice-match/compare.cjs takes out only the start sequence, read from each side's own
// figures, never the difference of the whole print.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { zip } = require('../zip.cjs');
const { startSequences, timeFigures } = require('../../tools/slice-match/compare.cjs');

test('the start sequence of the sliced project is read from its own G-code header', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-start-'));
  const file = path.join(dir, 'sliced.3mf');
  const gcode = '; HEADER_BLOCK_START\n; model printing time: 11h 31m 5s; total estimated time: 11h 49m 54s\n' + 'G1 X1 Y1\n'.repeat(50000);
  fs.writeFileSync(file, zip([['Metadata/plate_1.gcode', gcode]]));
  const starts = startSequences(file);
  try {
    assert.equal(starts.of(1), 1129);
    assert.equal(starts.of(2), null);
  } finally {
    starts.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a plate whose model time is wrong still differs once the start sequence is taken out', () => {
  // One plate: the print is 4811 s longer and only 1 s of that is the start sequence.
  const x = timeFigures({ seconds: 47405, prepareSeconds: 1128, theirSeconds: 42594, theirStartSeconds: 1129 });
  assert.equal(x.timeDiffWithoutStart, 11.3);
  assert.equal(x.modelDiff, 11.6);
  const unknown = timeFigures({ seconds: 47405, prepareSeconds: 1128, theirSeconds: 42594, theirStartSeconds: null });
  assert.equal(unknown.timeDiffWithoutStart, 11.3);
  assert.equal(unknown.modelDiff, null);
});
