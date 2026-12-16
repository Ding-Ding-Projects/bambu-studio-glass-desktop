// Live charts on the Device page: keep a print's progress over time, judge its pace, and draw lines
// whose newest reading is marked, so a chart that moves as the printer reports reads as live.
// Works in the window (window.BsgLiveChart) and in tests (require).
// SPDX-License-Identifier: AGPL-3.0-only
(function (root) {
  'use strict';
  const MAX_POINTS = 720;           // one reading every 5 s for an hour, then thinned
  const MERGE_MS = 4000;            // readings closer than this replace the last one

  // A print's progress so far. A new job name, or progress going back, starts a new line.
  function track(line, { t, percent, job }) {
    const v = Math.max(0, Math.min(100, Number(percent)));
    if (!Number.isFinite(v) || !Number.isFinite(t)) return line || { job: job || '', points: [] };
    let l = line && line.job === (job || '') ? line : { job: job || '', points: [] };
    const last = l.points[l.points.length - 1];
    if (last && v + 1 < last.v) l = { job: job || '', points: [] };
    const prev = l.points[l.points.length - 1];
    const points = prev && t - prev.t < MERGE_MS ? [...l.points.slice(0, -1), { t, v }] : [...l.points, { t, v }];
    // Thin the oldest half when the line grows long, keeping the first reading.
    const kept = points.length > MAX_POINTS ? [points[0], ...points.slice(1, MAX_POINTS / 2).filter((_, i) => i % 2), ...points.slice(MAX_POINTS / 2)] : points;
    return { job: l.job, points: kept };
  }

  // Percentage points gained per minute over the last `windowMin` minutes, against the pace before.
  function pace(points, now, windowMin = 10) {
    if (!points || points.length < 3) return null;
    const cut = now - windowMin * 60000;
    const recent = points.filter((p) => p.t >= cut), before = points.filter((p) => p.t <= cut);
    if (recent.length < 2 || before.length < 2) return null;
    const rate = (list) => { const a = list[0], b = list[list.length - 1]; return b.t > a.t ? (b.v - a.v) / ((b.t - a.t) / 60000) : null; };
    const r = rate(recent), b = rate(before);
    if (r === null || b === null || b <= 0) return null;
    const change = Math.round(((r - b) / b) * 100);
    return { recent: r, before: b, change };
  }
  function paceText(p, windowMin = 10) {
    if (!p) return '';
    if (Math.abs(p.change) < 5) return `Steady pace over the last ${windowMin} min`;
    return p.change > 0 ? `Speeding up: ${p.change}% in the last ${windowMin} min` : `Slowing down: ${-p.change}% in the last ${windowMin} min`;
  }

  // The progress chart: solid so far, dashed from now to 100% at the finish time.
  function progressGeometry(points, finishAt, { w = 540, h = 150 } = {}) {
    if (!points || !points.length) return null;
    const t0 = points[0].t, now = points[points.length - 1].t;
    const end = Number.isFinite(finishAt) && finishAt > now ? finishAt : now + Math.max(60000, now - t0);
    const span = Math.max(1, end - t0);
    const x = (t) => +(((t - t0) / span) * w).toFixed(1), y = (v) => +(h - (v / 100) * h).toFixed(1);
    const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t)} ${y(p.v)}`).join(' ');
    const head = { x: x(now), y: y(points[points.length - 1].v), v: points[points.length - 1].v };
    return { line, area: `${line} L${head.x} ${h} L${x(t0)} ${h} Z`, ahead: `M${head.x} ${head.y} L${w} 0`, head, start: t0, now, end };
  }

  // A temperature line with the area under it and its newest reading.
  function sparkGeometry(points, target, { w = 142, h = 44 } = {}) {
    if (!points || !points.length) return null;
    const vals = points.map((p) => p.v).concat(target > 0 ? [target] : []);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (hi - lo < 10) { const mid = (hi + lo) / 2; lo = mid - 5; hi = mid + 5; }
    const pad = (hi - lo) * 0.15; lo -= pad; hi += pad;
    const y = (v) => +(h - ((v - lo) / (hi - lo)) * h).toFixed(1);
    const t0 = points[0].t, span = Math.max(1, points[points.length - 1].t - t0);
    const x = (t) => +(((t - t0) / span) * w).toFixed(1);
    const line = points.length === 1 ? `M0 ${y(points[0].v)} L${w} ${y(points[0].v)}`
      : points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t)} ${y(p.v)}`).join(' ');
    const head = { x: points.length === 1 ? w : x(points[points.length - 1].t), y: y(points[points.length - 1].v) };
    return { line, area: `${line} L${w} ${h} L0 ${h} Z`, head, target: target > 0 ? y(target) : null };
  }

  const api = { MAX_POINTS, track, pace, paceText, progressGeometry, sparkGeometry };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BsgLiveChart = api;
})(typeof window !== 'undefined' ? window : globalThis);
