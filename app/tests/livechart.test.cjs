// The Device page's live charts: progress kept per job, the pace, and the lines' shapes.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const C = require('../ui/lib/livechart.js');

test('progress is kept per job, merges close readings and starts over when it goes back', () => {
  let l = C.track(null, { t: 0, percent: 1, job: 'Lamp' });
  l = C.track(l, { t: 2000, percent: 2, job: 'Lamp' });
  assert.deepStrictEqual(l.points, [{ t: 2000, v: 2 }], 'a reading within 4 s replaces the last');
  l = C.track(l, { t: 10000, percent: 5, job: 'Lamp' });
  assert.strictEqual(l.points.length, 2);
  assert.strictEqual(C.track(l, { t: 20000, percent: 6, job: 'Vase' }).points.length, 1, 'a new job starts a new line');
  assert.strictEqual(C.track(l, { t: 20000, percent: 0, job: 'Lamp' }).points.length, 1, 'progress going back starts over');
  assert.strictEqual(C.track(l, { t: 20000, percent: 'x', job: 'Lamp' }), l, 'a bad reading changes nothing');
  assert.strictEqual(C.track(l, { t: 20000, percent: 150, job: 'Lamp' }).points.at(-1).v, 100);
  let long = null;
  for (let i = 0; i < 1000; i++) long = C.track(long, { t: i * 5000, percent: i / 10, job: 'J' });
  assert.ok(long.points.length <= C.MAX_POINTS && long.points[0].t === 0 && long.points.at(-1).t === 999 * 5000, 'a long line is thinned, keeping both ends');
});

test('the pace compares the last 10 minutes with the time before', () => {
  const min = 60000;
  const steady = [0, 5, 10, 15, 20, 25].map((m) => ({ t: m * min, v: m }));
  assert.strictEqual(C.paceText(C.pace(steady, 25 * min)), 'Steady pace over the last 10 min');
  const faster = [{ t: 0, v: 0 }, { t: 10 * min, v: 10 }, { t: 15 * min, v: 17 }, { t: 20 * min, v: 23 }];
  const p = C.pace(faster, 20 * min);
  assert.strictEqual(p.change, 30);
  assert.strictEqual(C.paceText(p), 'Speeding up: 30% in the last 10 min');
  const slower = [{ t: 0, v: 0 }, { t: 10 * min, v: 10 }, { t: 20 * min, v: 15 }];
  assert.strictEqual(C.paceText(C.pace(slower, 20 * min)), 'Slowing down: 50% in the last 10 min');
  assert.strictEqual(C.pace(steady.slice(0, 2), 5 * min), null, 'too few readings say nothing');
  assert.strictEqual(C.paceText(null), '');
});

test('the progress line runs from the start to now, then dashed to 100% at the finish', () => {
  const g = C.progressGeometry([{ t: 0, v: 0 }, { t: 60000, v: 50 }], 120000, { w: 200, h: 100 });
  assert.strictEqual(g.line, 'M0 100 L100 50');
  assert.deepStrictEqual(g.head, { x: 100, y: 50, v: 50 });
  assert.strictEqual(g.ahead, 'M100 50 L200 0');
  assert.strictEqual(g.area, 'M0 100 L100 50 L100 100 L0 100 Z');
  assert.strictEqual(C.progressGeometry([], 0), null);
  const noFinish = C.progressGeometry([{ t: 0, v: 0 }, { t: 60000, v: 10 }], NaN, { w: 200, h: 100 });
  assert.strictEqual(noFinish.end, 120000, 'with no finish time the chart leaves as much room again');
});

test('a temperature line marks its newest reading and its target', () => {
  const g = C.sparkGeometry([{ t: 0, v: 20 }, { t: 1000, v: 40 }], 60, { w: 100, h: 40 });
  assert.strictEqual(g.head.x, 100);
  assert.ok(g.target < g.head.y, 'the target sits above a cooler reading');
  assert.ok(g.area.endsWith('L100 40 L0 40 Z'));
  const one = C.sparkGeometry([{ t: 0, v: 30 }], 0, { w: 100, h: 40 });
  assert.strictEqual(one.target, null);
  assert.strictEqual(one.head.x, 100);
  assert.strictEqual(C.sparkGeometry([], 0), null);
});
