// The walk-through that tools/recording/record.mjs films: the steps of plan.cjs from the first
// start up to the connected printer on Device, with no pictures saved, one window size and a
// little more time on each screen so the film can be followed.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const full = require('./plan.cjs');

const SIZE = { width: 1280, height: 800 };
const last = full.steps.findIndex((s) => s.name === 'device');
if (last < 0) throw new Error('plan.cjs has no step named device');

module.exports = {
  ...full,
  size: SIZE,
  steps: [
    ...full.steps.slice(0, last + 1).map(({ name, size, ...step }) => ({ ...step, wait: Math.max(step.wait ?? 1100, name ? 1500 : 400) })),
    { wait: 2500 },
  ],
};
