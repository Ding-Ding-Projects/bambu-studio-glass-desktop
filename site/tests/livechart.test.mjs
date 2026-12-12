// The live chart on the Settings page: the pure parts run in Node, the page carries the chart.
// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, '..', 'src', 'livechart.js'), 'utf8');
const ctx = {}; vm.createContext(ctx); vm.runInContext(src, ctx);
const L = ctx.BSG_LIVE;

test('the chart keeps the last 60 points and refuses bad values', () => {
  let list = [];
  for (let i = 0; i < 75; i++) list = L.push(list, i);
  assert.equal(list.length, 60);
  assert.equal(list[0], 15);
  assert.equal(list[59], 74);
  assert.equal(L.push([], NaN)[0], 0);
  assert.equal(L.push([], -3)[0], 0);
});

test('stats and the scale', () => {
  const s = L.stats([60, 30, 45]);
  assert.equal(s.now, 45); assert.equal(s.avg, 45); assert.equal(s.low, 30); assert.equal(s.high, 60);
  assert.equal(L.stats([]).now, 0);
  assert.equal(L.top([10, 62]), 60);
  assert.equal(L.top([70]), 90);
  assert.equal(L.top([40]), 60);
  assert.equal(L.top([120]), 120);
  assert.equal(L.top([144]), 150);
});

test('points sit newest at the right edge and the area closes on the floor', () => {
  const pts = L.points([0, 60], 600, 160, 60);
  assert.equal(JSON.stringify(pts[1]), "[600,0]");
  assert.equal(pts[0][1], 160);
  assert.ok(Math.abs(pts[1][0] - pts[0][0] - 600 / 59) < 0.01);
  assert.match(L.linePath(pts), /^M[\d.]+ 160 L600 0$/);
  assert.match(L.areaPath(pts, 160), /L600 160 L[\d.]+ 160 Z$/);
  assert.equal(L.areaPath([], 160), '');
});

test('the script makes no network call and pauses when hidden', () => {
  assert.ok(!/\b(?:fetch|importScripts|XMLHttpRequest|WebSocket|EventSource|sendBeacon|import)\s*\(/.test(src));
  assert.match(src, /document\.hidden/);
  assert.match(src, /IntersectionObserver/);
});

test('the pulse only runs with full motion, after the motion marker', () => {
  const css = readFileSync(join(here, '..', 'src', 'site.css'), 'utf8');
  const marker = css.indexOf('/* ---------- motion');
  const at = css.indexOf('animation:livepulse');
  assert.ok(marker > 0 && at > marker);
  assert.match(css, /html\[data-motion=full\] \.live\.is-live \.lhalo\{animation:livepulse/);
});

test('Settings carries the chart with its readouts and buttons', { skip: !existsSync(join(here, '..', 'dist', 'settings.html')) }, () => {
  const html = readFileSync(join(here, '..', 'dist', 'settings.html'), 'utf8');
  assert.match(html, /<section class="card rows live" id="live"[^>]*data-live>/);
  assert.match(html, /livechart\.js\?v=/);
  for (const k of ['now', 'avg', 'low', 'slow']) assert.ok(html.includes(`data-live-out="${k}"`), k);
  assert.match(html, /data-live-pause[^>]*>.*<svg/s);
  assert.match(html, /role="img" aria-label="Frames per second/);
});
