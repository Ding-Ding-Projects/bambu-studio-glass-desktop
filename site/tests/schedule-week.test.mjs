// Tests for the week chart and the in-force line of Settings on a schedule. Run with: node --test site/tests/
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const src = (f) => readFile(join(here, '..', 'src', f), 'utf8');
async function core() {
  const box = { TextEncoder };
  runInNewContext(await src('prefs-core.js'), box);
  return box.BSG_CORE;
}
const rule = (o) => Object.assign({ id: 'r', setting: 'theme', value: 'dark', from: '09:00', to: '17:00', days: 'every', start: '', end: '', label: '', enabled: true }, o);

test('the week starts on Monday and a rule past midnight finishes on the next day', async () => {
  const C = await core();
  const w = JSON.parse(JSON.stringify(C.weekBars([rule({ from: '22:00', to: '07:00', days: [5] })])));
  assert.deepEqual(w.map((d) => d.day), [1, 2, 3, 4, 5, 6, 0]);
  const fri = w.find((d) => d.day === 5).bars;
  const sat = w.find((d) => d.day === 6).bars;
  assert.deepEqual(fri.map((b) => [b.x, b.y]), [[1320, 1440]]);
  assert.deepEqual(sat.map((b) => [b.x, b.y]), [[0, 420]]);
  assert.equal(w.find((d) => d.day === 4).bars.length, 0);
});

test('a whole day, chosen days and switched-off rules', async () => {
  const C = await core();
  const w = JSON.parse(JSON.stringify(C.weekBars([rule({ id: 'a', from: '00:00', to: '00:00', days: [0, 6] }), rule({ id: 'b', enabled: false }), rule({ id: 'c', days: [1] })])));
  const sun = w.find((d) => d.day === 0).bars;
  assert.deepEqual(sun.map((b) => [b.i, b.k, b.x, b.y]), [[0, 0, 0, 1440]]);
  const mon = w.find((d) => d.day === 1).bars;
  // the switched-off rule draws nothing, and the third rule keeps its own colour number 2 but takes band 1
  assert.deepEqual(mon.map((b) => [b.i, b.k, b.x, b.y]), [[2, 1, 540, 1020]]);
});

test('the in-force line names what the rules set now, later rules winning', async () => {
  const C = await core();
  const now = new Date(2026, 11, 14, 10, 30); // a Monday, 10:30 on this machine's clock
  const rules = [rule({ id: 'a', value: 'light' }), rule({ id: 'b', value: 'dark', from: '10:00', to: '11:00' }), rule({ id: 'c', setting: 'lang', value: 'yue', from: '00:00', to: '00:00' })];
  assert.equal(C.forceNow(rules, now), 'In force now: Theme: Dark, Language: Cantonese. Your saved settings stay as they are.');
  assert.equal(C.forceNow(rules, now, { school: true }), 'In force now: Theme: Dark. Your saved settings stay as they are.');
  assert.equal(C.forceNow([rule({ enabled: false })], now), 'No rule is in force now. Your saved settings are in use.');
  assert.equal(C.forceNow([], now), 'No rule is in force now. Your saved settings are in use.');
});

test('the Settings page draws the chart and the line, and claims no outside schedule source', async () => {
  const [b, p, css] = await Promise.all([readFile(join(here, '..', 'build.mjs'), 'utf8'), src('prefs.js'), src('site.css')]);
  assert.match(b, /data-rule-week/);
  assert.match(b, /data-rule-force/);
  assert.doesNotMatch(b, /Schedules from a web service or Home Assistant/);
  assert.match(p, /weekBars\(prefs\.rules\)/);
  assert.match(p, /forceNow\(prefs\.rules/);
  // the colours match the app's six rule colours, and the bars only grow in when motion is full
  for (const c of ['#5aa8ff', '#c084fc', '#ffb547', '#ff7aa8', '#3dd6c6']) assert.ok(css.includes(`--c:${c}`));
  assert.match(css, /html\[data-motion=full\] \.rweek\.is-new \.rwbar\{animation:rwgrow/);
});
