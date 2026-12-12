// Settings: a live chart of how smoothly this page draws, in frames per second.
// It counts the frames this browser paints, adds one point every half second, glides the line along
// between points and marks the newest value with a pulsing dot. It only measures while its card is on
// screen and the tab is in front, and it never sends anything. The pure parts are on BSG_LIVE so the
// tests run the same code in Node.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const N = 60; // points kept: 30 seconds at one point every half second
  const STEP_MS = 500;
  const SLOW_MS = 50; // a frame that takes longer than this is counted as slow

  const push = (list, v, n = N) => {
    const out = list.concat([Number.isFinite(v) && v >= 0 ? v : 0]);
    return out.length > n ? out.slice(out.length - n) : out;
  };
  const stats = (list) => {
    if (!list.length) return { now: 0, avg: 0, low: 0, high: 0 };
    const sum = list.reduce((a, b) => a + b, 0);
    return { now: list[list.length - 1], avg: sum / list.length, low: Math.min(...list), high: Math.max(...list) };
  };
  // The top of the scale: at least 60, otherwise the highest value rounded up to a multiple of 30,
  // so a 120 or 144 Hz screen still fits. A 60 Hz screen that reads 61 or 62 stays on 60.
  const top = (list) => Math.max(60, Math.ceil((Math.max(0, ...list) - 3) / 30) * 30);
  // Points of the line in a w by h box, newest at the right edge, one step apart.
  const points = (list, w, h, max, n = N) => {
    const step = w / (n - 1);
    const start = w - (list.length - 1) * step;
    return list.map((v, i) => [+(start + i * step).toFixed(2), +(h - (Math.min(v, max) / max) * h).toFixed(2)]);
  };
  const linePath = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ');
  const areaPath = (pts, h) => (pts.length ? `${linePath(pts)} L${pts[pts.length - 1][0]} ${h} L${pts[0][0]} ${h} Z` : '');

  const api = Object.freeze({ N, STEP_MS, SLOW_MS, push, stats, top, points, linePath, areaPath });
  (typeof window !== 'undefined' ? window : globalThis).BSG_LIVE = api;
  if (typeof document === 'undefined') return;

  const box = document.querySelector('[data-live]');
  if (!box) return;
  const W = 600, H = 160;
  const svg = box.querySelector('[data-live-svg]');
  const slide = box.querySelector('[data-live-slide]');
  const line = box.querySelector('[data-live-line]');
  const area = box.querySelector('[data-live-area]');
  const dot = box.querySelector('[data-live-dot]');
  let lastPt = null;
  const ticks = [...box.querySelectorAll('[data-live-tick]')];
  const out = (k) => box.querySelector(`[data-live-out="${k}"]`);
  const state = box.querySelector('[data-live-state]');
  const pauseBtn = box.querySelector('[data-live-pause]');
  const html = document.documentElement;
  const step = W / (N - 1);

  let list = [];
  let frames = 0, slow = 0, slowTotal = 0, last = 0, since = 0, raf = 0;
  let paused = false, seen = false;

  const smooth = () => html.dataset.motion === 'full';
  const draw = () => {
    const max = top(list);
    const pts = points(list, W, H, max);
    line.setAttribute('d', linePath(pts));
    area.setAttribute('d', areaPath(pts, H));
    lastPt = pts[pts.length - 1] || null;
    place(0);
    for (const t of ticks) t.textContent = String(Math.round((max * Number(t.dataset.liveTick)) / 100));
    const s = stats(list);
    out('now').textContent = list.length ? `${Math.round(s.now)}` : '-';
    out('avg').textContent = list.length ? `${Math.round(s.avg)}` : '-';
    out('low').textContent = list.length ? `${Math.round(s.low)}` : '-';
    out('slow').textContent = String(slowTotal);
    svg.setAttribute('aria-label', list.length
      ? `Frames per second over the last ${Math.round((list.length * STEP_MS) / 1000)} seconds: now ${Math.round(s.now)}, average ${Math.round(s.avg)}, lowest ${Math.round(s.low)}.`
      : 'Frames per second: no measurement yet.');
  };

  // The dot is drawn over the chart, so it stays round however wide the chart is.
  const place = (shift) => {
    dot.hidden = !lastPt;
    if (!lastPt) return;
    dot.style.left = `${(((lastPt[0] + shift) / W) * 100).toFixed(3)}%`;
    dot.style.top = `${((lastPt[1] / H) * 100).toFixed(3)}%`;
  };
  const tick = (t) => {
    raf = 0;
    if (!running()) return;
    if (last) { frames += 1; if (t - last > SLOW_MS) { slow += 1; } }
    last = t;
    if (!since) since = t;
    const gone = t - since;
    if (gone >= STEP_MS) {
      list = push(list, (frames * 1000) / gone);
      slowTotal += slow;
      frames = 0; slow = 0; since = t;
      slide.setAttribute('transform', 'translate(0 0)');
      draw();
    } else if (smooth() && list.length > 1) {
      // glide the line one step to the left until the next point arrives
      const shift = -(gone / STEP_MS) * step;
      slide.setAttribute('transform', `translate(${shift.toFixed(2)} 0)`);
      place(shift);
    }
    raf = requestAnimationFrame(tick);
  };
  const running = () => seen && !paused && !document.hidden;
  const say = () => {
    state.textContent = paused ? 'Paused. Press Resume to measure again.'
      : document.hidden ? 'Waiting while this tab is in the background.'
        : !seen ? 'Waiting until this card is on screen.'
          : 'Measuring. One point every half second, the last 30 seconds kept.';
    box.classList.toggle('is-live', running());
  };
  const start = () => {
    say();
    if (!running() || raf) return;
    last = 0; since = 0; frames = 0; slow = 0;
    raf = requestAnimationFrame(tick);
  };
  const stop = () => { if (raf) cancelAnimationFrame(raf); raf = 0; say(); };

  pauseBtn.addEventListener('click', () => {
    paused = !paused;
    pauseBtn.setAttribute('aria-pressed', String(paused));
    pauseBtn.querySelector('[data-when="run"]').hidden = paused;
    pauseBtn.querySelector('[data-when="paused"]').hidden = !paused;
    if (paused) stop(); else start();
  });
  box.querySelector('[data-live-clear]').addEventListener('click', () => {
    list = []; slowTotal = 0;
    slide.setAttribute('transform', 'translate(0 0)');
    draw();
    if (window.BSG && window.BSG.toast) window.BSG.toast('Cleared the chart');
  });
  document.addEventListener('visibilitychange', () => (running() ? start() : stop()));
  if ('IntersectionObserver' in window) {
    new IntersectionObserver((es) => { seen = es.some((e) => e.isIntersecting); if (running()) start(); else stop(); }).observe(box);
  } else { seen = true; }
  draw();
  start();
})();
