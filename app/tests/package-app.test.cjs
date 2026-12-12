// The packaged app's build stamp: version <major>.<minor>.<run>, the commit and the run number.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { stampArgs } = require('../../scripts/package-app.cjs');

const pkg = { version: '0.1.0' };
const commit = 'c'.repeat(40);

test('no stamp outside the Release workflow', () => {
  assert.deepEqual(stampArgs({}, pkg), []);
});

test('the run number becomes the patch version', () => {
  assert.deepEqual(stampArgs({ BSG_BUILD_RUN: '96', BSG_BUILD_COMMIT: commit }, pkg), [
    '-c.extraMetadata.version=0.1.96', `-c.extraMetadata.buildCommit=${commit}`, '-c.extraMetadata.buildRun=96',
  ]);
});

test('a bad run number or commit stops the build', () => {
  assert.throws(() => stampArgs({ BSG_BUILD_RUN: '9a', BSG_BUILD_COMMIT: commit }, pkg));
  assert.throws(() => stampArgs({ BSG_BUILD_RUN: '96', BSG_BUILD_COMMIT: 'abc' }, pkg));
  assert.throws(() => stampArgs({ BSG_BUILD_RUN: '96' }, pkg));
});
