// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { day, clock, stamp } = require('../ui/lib/time.js');

test('the shared clock observes Toronto midnight and both sides of daylight saving changes', () => {
  assert.equal(stamp('2026-03-08T06:59:59Z', true), '2026-03-08 01:59:59 EST');
  assert.equal(stamp('2026-03-08T07:00:00Z'), '2026-03-08 03:00 EDT');
  assert.equal(clock('2026-11-01T05:15:00Z'), '01:15 EDT');
  assert.equal(clock('2026-11-01T06:15:00Z'), '01:15 EST');
  assert.equal(day('2026-12-13T03:58:00Z'), '2026-12-12');
  assert.equal(clock('2026-12-12T21:06:32-08:00', true), '00:06:32 EST');
  assert.equal(stamp('2026-10-21T22:33'), '2026-10-21T22:33 (zone unknown)');
  assert.equal(day('2026-12-13'), '2026-12-13');
  assert.equal(stamp(null), '');
  assert.equal(stamp('unavailable'), '');
});
