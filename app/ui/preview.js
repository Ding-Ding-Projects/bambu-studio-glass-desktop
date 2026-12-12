// Layer preview: draws the moves of a G-code file layer by layer, from above, coloured
// by line type, speed, height, width, flow, fan, temperature, layer time or Ink.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

(function () {
  const View = window.BsgGcodeView;
  const TRAVEL = View.TRAVEL;
  // Room the stage's floating panels take, in CSS pixels: left, top, right, bottom.
  const SAFE = [24, 100, 100, 116];

  class LayerPreview {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.cache = document.createElement('canvas');
      this.cacheCtx = this.cache.getContext('2d');
      this.cacheKey = '';
      this.cacheUpTo = 0;
      this.data = null;
      this.dataId = 0;
      this.layer = 0;
      this.move = Infinity;        // how many moves of the current layer are drawn
      this.scheme = 'feature';
      this.hidden = new Set();     // line types switched off
      this.showTravel = false;
      this.onlyCurrent = false;
      this.showNozzle = true;
      this.bed = 256;
      this.zoom = 1;
      this.centre = null;          // the point of the plate in the middle of the view; null means fitted
      this.ranges = {};
      this.onView = null;
      this.zoomSign = 1;           // -1 when the zoom direction is inverted in Preferences
      this.frame = 0;
      new ResizeObserver(() => this.draw()).observe(canvas);
      this.bindPointer();
    }

    set(data) {
      this.data = data;
      this.fitBox = View.printBounds(data);
      this.dataId += 1;
      this.ranges = {};
      this.layer = Math.max(0, ((data && data.layers) || []).length - 1);
      this.move = Infinity;
      this.resetView(false);
      this.draw();
    }

    range(id) {
      if (!(id in this.ranges)) this.ranges[id] = View.range(this.data, id);
      return this.ranges[id];
    }

    resetView(draw = true) { this.zoom = 1; this.centre = null; if (draw) this.draw(); if (this.onView) this.onView(); }

    // ---------- view ----------
    fit(w, h, dpr) {
      let [x0, y0, x1, y1] = [0, 0, this.bed, this.bed];
      // With a print open, the print fills the view, with a margin; the plate is still drawn around it.
      if (this.data && this.fitBox && this.data.layers.length) {
        const b = this.fitBox;
        const span = Math.max(40, b[2] - b[0], b[3] - b[1]);
        const pad = span * 0.08;
        const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
        const hw = Math.max(20, (b[2] - b[0]) / 2) + pad, hh = Math.max(20, (b[3] - b[1]) / 2) + pad;
        [x0, y0, x1, y1] = [cx - hw, cy - hh, cx + hw, cy + hh];
      }
      // Keep clear of the floating panels where the stage is big enough to afford it.
      const roomy = w / dpr > 520 && h / dpr > 420;
      const [pl, pt, pr, pb] = (roomy ? SAFE : [16, 16, 16, 16]).map((v) => v * dpr);
      const aw = Math.max(40, w - pl - pr), ah = Math.max(40, h - pt - pb);
      const s0 = Math.min(aw / (x1 - x0), ah / (y1 - y0));
      return { s0, mx: pl + aw / 2, my: pt + ah / 2, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
    }

    transform(w, h, dpr) {
      const f = this.fit(w, h, dpr);
      const s = f.s0 * this.zoom;
      const c = this.centre || { x: f.cx, y: f.cy };
      return { s, ox: f.mx - c.x * s, oy: f.my + c.y * s, f };
    }

    size() {
      const c = this.canvas, dpr = window.devicePixelRatio || 1;
      return { w: Math.max(1, Math.round(c.clientWidth * dpr)), h: Math.max(1, Math.round(c.clientHeight * dpr)), dpr };
    }

    zoomAt(px, py, factor) {
      const { w, h, dpr } = this.size();
      const t = this.transform(w, h, dpr);
      const wx = (px * dpr - t.ox) / t.s, wy = (t.oy - py * dpr) / t.s;
      const zoom = Math.min(60, Math.max(0.2, this.zoom * factor));  // zooming out shows the whole plate
      if (zoom === this.zoom) return;
      const s = t.f.s0 * zoom;
      this.zoom = zoom;
      // Keep the point under the pointer where it is.
      this.centre = zoom === 1 ? null : { x: wx - (px * dpr - t.f.mx) / s, y: wy + (py * dpr - t.f.my) / s };
      this.requestDraw();
      if (this.onView) this.onView();
    }

    zoomBy(factor) { const c = this.canvas; this.zoomAt(c.clientWidth / 2, c.clientHeight / 2, factor); }

    bindPointer() {
      const c = this.canvas;
      c.addEventListener('wheel', (e) => {
        if (!this.data) return;
        e.preventDefault();
        const r = c.getBoundingClientRect();
        this.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0016 * this.zoomSign));
      }, { passive: false });
      let drag = null;
      c.addEventListener('pointerdown', (e) => {
        if (!this.data || e.button !== 0) return;
        const { w, h, dpr } = this.size();
        const t = this.transform(w, h, dpr);
        drag = { x: e.clientX, y: e.clientY, cx: (t.f.mx - t.ox) / t.s, cy: (t.oy - t.f.my) / t.s, s: t.s, dpr };
        c.setPointerCapture(e.pointerId);
      });
      c.addEventListener('pointermove', (e) => {
        if (!drag) return;
        this.centre = { x: drag.cx - (e.clientX - drag.x) * drag.dpr / drag.s, y: drag.cy + (e.clientY - drag.y) * drag.dpr / drag.s };
        this.requestDraw();
      });
      const end = () => { if (drag) { drag = null; if (this.onView) this.onView(); } };
      c.addEventListener('pointerup', end);
      c.addEventListener('pointercancel', end);
      c.addEventListener('dblclick', () => this.resetView());
    }

    requestDraw() {
      if (this.frame) return;
      this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw(); });
    }

    // ---------- drawing ----------
    batchesFor(L) {
      const r = this.range(this.scheme);
      const key = `${this.scheme}|${r ? `${r.lo}:${r.hi}` : ''}`;
      if (!L.drawn || L.drawn.key !== key) L.drawn = { key, list: View.batches(this.data, L, this.scheme, r) };
      return L.drawn.list;
    }

    strokeLayer(ctx, L, upTo, width) {
      const xy = L.xy;
      for (const b of this.batchesFor(L)) {
        if (b.kind === TRAVEL || this.hidden.has(b.kind)) continue;
        ctx.strokeStyle = b.color;
        ctx.lineWidth = width;
        ctx.beginPath();
        const idx = b.idx;
        for (let n = 0; n < idx.length; n++) {
          const i = idx[n];
          if (i >= upTo) break;
          const k = i * 4;
          ctx.moveTo(xy[k], xy[k + 1]); ctx.lineTo(xy[k + 2], xy[k + 3]);
        }
        ctx.stroke();
      }
    }

    draw() {
      const c = this.canvas, ctx = this.ctx;
      const { w, h, dpr } = this.size();
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const dark = document.body.dataset.theme === 'dark';
      const { s, ox, oy } = this.transform(w, h, dpr);
      ctx.setTransform(s, 0, 0, -s, ox, oy);
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)';
      ctx.fillRect(0, 0, this.bed, this.bed);
      ctx.lineWidth = 1 / s;
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
      ctx.beginPath();
      for (let v = 0; v <= this.bed; v += 10) { ctx.moveTo(v, 0); ctx.lineTo(v, this.bed); ctx.moveTo(0, v); ctx.lineTo(this.bed, v); }
      ctx.stroke();
      if (!this.data || !this.data.layers.length) return;

      const layers = this.data.layers;
      const top = Math.min(this.layer, layers.length - 1);
      // The layers under the current one are kept on a second canvas, so moving through
      // one layer, or playing the build, never redraws the whole print.
      const key = [w, h, s, ox, oy, this.scheme, this.dataId, [...this.hidden].sort().join('.')].join('|');
      const cc = this.cacheCtx;
      if (this.cache.width !== w || this.cache.height !== h) { this.cache.width = w; this.cache.height = h; this.cacheKey = ''; }
      if (this.cacheKey !== key || this.cacheUpTo > top) {
        cc.setTransform(1, 0, 0, 1, 0, 0);
        cc.clearRect(0, 0, w, h);
        this.cacheKey = key;
        this.cacheUpTo = 0;
      }
      if (this.cacheUpTo < top) {
        cc.setTransform(s, 0, 0, -s, ox, oy);
        cc.lineCap = 'round';
        const under = Math.max(0.3, 0.8 / s);
        for (let i = this.cacheUpTo; i < top; i++) this.strokeLayer(cc, layers[i], Infinity, under);
        this.cacheUpTo = top;
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = this.onlyCurrent ? 0.07 : 0.3;
      ctx.drawImage(this.cache, 0, 0);
      ctx.globalAlpha = 1;

      const L = layers[top];
      const upTo = Math.max(0, Math.min(L.moves, this.move));
      ctx.setTransform(s, 0, 0, -s, ox, oy);
      ctx.lineCap = 'round';
      this.strokeLayer(ctx, L, upTo, Math.max(0.42, 1.2 / s));
      if (this.showTravel) {
        ctx.strokeStyle = View.TRAVEL_COLOR; ctx.lineWidth = Math.max(0.12, 0.7 / s); ctx.globalAlpha = 0.75;
        ctx.beginPath();
        for (let i = 0; i < upTo; i++) {
          if (L.kind[i] !== TRAVEL) continue;
          const k = i * 4;
          ctx.moveTo(L.xy[k], L.xy[k + 1]); ctx.lineTo(L.xy[k + 2], L.xy[k + 3]);
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if (this.showNozzle && upTo > 0) {
        const k = (upTo - 1) * 4;
        const px = ox + L.xy[k + 2] * s, py = oy - L.xy[k + 3] * s;
        const acc = getComputedStyle(document.body).getPropertyValue('--acc').trim() || '#8bd89b';
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = acc; ctx.globalAlpha = 0.25;
        ctx.beginPath(); ctx.arc(px, py, 13 * dpr, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.arc(px, py, 5.5 * dpr, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = 2 * dpr; ctx.strokeStyle = dark ? '#0b0d13' : '#ffffff';
        ctx.stroke();
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
  }

  window.LayerPreview = LayerPreview;
  window.featureColor = View.featureColor;
})();
