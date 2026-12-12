// Layer preview: draws the moves of a G-code file layer by layer, coloured by line type, speed,
// height, width, flow, fan, temperature, layer time or Ink. Two views: the layer stack in 3D on the
// plate (drag to turn it, Shift and drag to move it), and the plate from above.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

(function () {
  const View = window.BsgGcodeView;
  const TRAVEL = View.TRAVEL;
  // Room the stage's floating panels take, in CSS pixels: left, top, right, bottom.
  const SAFE = [24, 100, 100, 116];

  class LayerPreview {
    get bedDepth() {
      const active = window.bsgUi?.plate?.bed?.();
      if (active?.width === this.bed && active.depth > 0) return active.depth;
      return this.bed === 330 || this.bed === 350 ? 320 : this.bed;
    }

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
      this.mode = '3d';            // '3d': the stack on the plate, turned; 'top': the plate from above
      this.yaw = Math.PI / 4;      // how far the 3D view is turned round the plate
      this.elev = 0.62;            // how far above the plate it looks from, in radians
      this.pan = { x: 0, y: 0 };   // how far the 3D view was moved, in device pixels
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

    resetView(draw = true) {
      this.zoom = 1; this.centre = null; this.pan = { x: 0, y: 0 }; this.yaw = Math.PI / 4; this.elev = 0.62;
      if (draw) this.draw(); if (this.onView) this.onView();
    }

    setMode(mode) {
      this.mode = mode === 'top' ? 'top' : '3d';
      this.zoom = 1; this.centre = null; this.pan = { x: 0, y: 0 }; this.cacheKey = '';
      this.draw();
      if (this.onView) this.onView();
    }

    // ---------- 3D view: a turned, tilted view of the plate; each layer is flat, so it is one affine map ----------
    // P(x, y, z) at scale 1: [x cos - y sin, -((x sin + y cos) sin(elev) + z cos(elev))]
    unit(x, y, z) {
      const c = Math.cos(this.yaw), sn = Math.sin(this.yaw), se = Math.sin(this.elev), ce = Math.cos(this.elev);
      return [x * c - y * sn, -((x * sn + y * c) * se + z * ce)];
    }

    // The box the 3D view fits: the print with room round it, or the whole plate.
    box3d() {
      const layers = (this.data && this.data.layers) || [];
      const zTop = layers.length ? layers[layers.length - 1].z || 0 : 0;
      if (!layers.length || !this.fitBox) return [0, 0, this.bed, this.bedDepth, 0, 0];
      const b = this.fitBox;
      const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
      const half = Math.max(24, (b[2] - b[0]) * 0.62, (b[3] - b[1]) * 0.62, zTop * 0.6);
      return [cx - half, cy - half, cx + half, cy + half, 0, zTop];
    }

    transform3d(w, h, dpr) {
      const [x0, y0, x1, y1, z0, z1] = this.box3d();
      let lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
      for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) {
        const p = this.unit(x, y, z);
        lo = [Math.min(lo[0], p[0]), Math.min(lo[1], p[1])]; hi = [Math.max(hi[0], p[0]), Math.max(hi[1], p[1])];
      }
      const roomy = w / dpr > 520 && h / dpr > 420;
      const [pl, pt, pr, pb] = (roomy ? SAFE : [16, 16, 16, 16]).map((v) => v * dpr);
      const aw = Math.max(40, w - pl - pr), ah = Math.max(40, h - pt - pb);
      const s0 = Math.min(aw / Math.max(1, hi[0] - lo[0]), ah / Math.max(1, hi[1] - lo[1]));
      const s = s0 * this.zoom;
      const mx = pl + aw / 2, my = pt + ah / 2;
      const ox = mx - s * (lo[0] + hi[0]) / 2 + this.pan.x, oy = my - s * (lo[1] + hi[1]) / 2 + this.pan.y;
      const c = Math.cos(this.yaw), sn = Math.sin(this.yaw), se = Math.sin(this.elev), ce = Math.cos(this.elev);
      // canvas setTransform(a, b, c, d, e, f) for the plane at height z
      const at = (z) => [s * c, -s * sn * se, -s * sn, -s * c * se, ox, oy - s * z * ce];
      const pt3 = (x, y, z) => { const p = this.unit(x, y, z); return [ox + s * p[0], oy + s * p[1]]; };
      return { s, ox, oy, at, pt: pt3, ce, mx, my };
    }

    // ---------- view ----------
    fit(w, h, dpr) {
      let [x0, y0, x1, y1] = [0, 0, this.bed, this.bedDepth];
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
      if (this.mode === '3d') {
        const zoom = Math.min(60, Math.max(0.3, this.zoom * factor));
        if (zoom === this.zoom) return;
        const t = this.transform3d(w, h, dpr), f = zoom / this.zoom;
        // keep the point under the pointer where it is
        const ox2 = px * dpr - (px * dpr - t.ox) * f, oy2 = py * dpr - (py * dpr - t.oy) * f;
        this.zoom = zoom;
        const t2 = this.transform3d(w, h, dpr);
        this.pan = { x: this.pan.x + ox2 - t2.ox, y: this.pan.y + oy2 - t2.oy };
        if (zoom === 1) this.pan = { x: 0, y: 0 };
        this.requestDraw();
        if (this.onView) this.onView();
        return;
      }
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
        if (this.mode === '3d') {
          drag = { three: true, pan: e.shiftKey, x: e.clientX, y: e.clientY, yaw: this.yaw, elev: this.elev, px: this.pan.x, py: this.pan.y, dpr: window.devicePixelRatio || 1 };
          c.setPointerCapture(e.pointerId);
          return;
        }
        const { w, h, dpr } = this.size();
        const t = this.transform(w, h, dpr);
        drag = { x: e.clientX, y: e.clientY, cx: (t.f.mx - t.ox) / t.s, cy: (t.oy - t.f.my) / t.s, s: t.s, dpr };
        c.setPointerCapture(e.pointerId);
      });
      c.addEventListener('pointermove', (e) => {
        if (!drag) return;
        if (drag.three) {
          const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
          if (drag.pan) this.pan = { x: drag.px + dx * drag.dpr, y: drag.py + dy * drag.dpr };
          else { this.yaw = drag.yaw - dx * 0.008; this.elev = Math.min(1.45, Math.max(0.12, drag.elev + dy * 0.006)); }
          this.requestDraw();
          return;
        }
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
      if (this.mode === '3d') { this.draw3d(); return; }
      const c = this.canvas, ctx = this.ctx;
      const { w, h, dpr } = this.size();
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const dark = document.body.dataset.theme === 'dark';
      const { s, ox, oy } = this.transform(w, h, dpr);
      ctx.setTransform(s, 0, 0, -s, ox, oy);
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)';
      ctx.fillRect(0, 0, this.bed, this.bedDepth);
      ctx.lineWidth = 1 / s;
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
      ctx.beginPath();
      for (let x = 0; x <= this.bed; x += 10) { ctx.moveTo(x, 0); ctx.lineTo(x, this.bedDepth); }
      for (let y = 0; y <= this.bedDepth; y += 10) { ctx.moveTo(0, y); ctx.lineTo(this.bed, y); }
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

    // Builds the layer's lines under the plane's map, then strokes them in device pixels, so a
    // line is as thick seen from any side.
    strokeLayer3d(ctx, L, upTo, at, px) {
      const xy = L.xy, m = at(L.z || 0);
      ctx.lineWidth = px;
      for (const b of this.batchesFor(L)) {
        if (b.kind === TRAVEL || this.hidden.has(b.kind)) continue;
        ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
        ctx.beginPath();
        const idx = b.idx;
        for (let n = 0; n < idx.length; n++) {
          const i = idx[n];
          if (i >= upTo) break;
          const k = i * 4;
          ctx.moveTo(xy[k], xy[k + 1]); ctx.lineTo(xy[k + 2], xy[k + 3]);
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.strokeStyle = b.color;
        ctx.stroke();
      }
    }

    layerPx(L, t, dpr) { return Math.max(0.9 * dpr, Math.min(t.s * 0.6, (L.height || 0.2) * t.s * t.ce * 1.15)); }

    draw3d() {
      const c = this.canvas, ctx = this.ctx;
      const { w, h, dpr } = this.size();
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const dark = document.body.dataset.theme === 'dark';
      const css = getComputedStyle(document.body);
      const acc = css.getPropertyValue('--acc').trim() || '#8bd89b';
      const t = this.transform3d(w, h, dpr);
      const B = this.bed;

      // the plate: faint all over, with the grid and a glow round the part of it the view is fitted to
      const [fx0, fy0, fx1, fy1] = this.box3d();
      const mid = t.pt((fx0 + fx1) / 2, (fy0 + fy1) / 2, 0), corner = t.pt(fx0, fy0, 0);
      const rx = Math.max(40, Math.hypot(corner[0] - mid[0], corner[1] - mid[1]) * 1.2);
      ctx.save();
      ctx.translate(mid[0], mid[1]); ctx.scale(1, Math.max(0.2, Math.sin(this.elev)));
      const g = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
      g.addColorStop(0, dark ? 'rgba(255,255,255,0.11)' : 'rgba(0,0,0,0.07)');
      g.addColorStop(0.75, dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.035)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, rx, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      const plate = t.at(0);
      const onPlate = (draw) => { ctx.setTransform(plate[0], plate[1], plate[2], plate[3], plate[4], plate[5]); ctx.beginPath(); draw(); ctx.setTransform(1, 0, 0, 1, 0, 0); };
      onPlate(() => ctx.rect(0, 0, B, this.bedDepth));
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.02)'; ctx.fill();
      ctx.lineWidth = 1 * dpr; ctx.strokeStyle = dark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)'; ctx.stroke();
      const gx0 = Math.max(0, fx0), gy0 = Math.max(0, fy0), gx1 = Math.min(B, fx1), gy1 = Math.min(this.bedDepth, fy1);
      if (gx1 > gx0 && gy1 > gy0) {
        let step = 5; while (step * t.s < 34 * dpr && step < B) step *= 2;
        onPlate(() => ctx.rect(gx0, gy0, gx1 - gx0, gy1 - gy0));
        ctx.fillStyle = dark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.035)'; ctx.fill();
        ctx.lineWidth = 1.4 * dpr; ctx.strokeStyle = dark ? 'rgba(255,255,255,0.34)' : 'rgba(0,0,0,0.26)'; ctx.stroke();
        onPlate(() => {
          for (let v = Math.ceil(gx0 / step) * step; v < gx1; v += step) { ctx.moveTo(v, gy0); ctx.lineTo(v, gy1); }
          for (let v = Math.ceil(gy0 / step) * step; v < gy1; v += step) { ctx.moveTo(gx0, v); ctx.lineTo(gx1, v); }
        });
        ctx.lineWidth = 1 * dpr; ctx.strokeStyle = dark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.11)'; ctx.stroke();
      }
      if (!this.data || !this.data.layers.length) return;

      const layers = this.data.layers;
      const top = Math.min(this.layer, layers.length - 1);
      const zTop = layers[layers.length - 1].z || 0;
      // a faint glass box shows the height still to print
      if (this.fitBox && top < layers.length - 1) {
        const b = this.fitBox, zNow = layers[top].z || 0;
        const quad = (pts) => { ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); };
        const lid = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];
        ctx.fillStyle = dark ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.035)';
        ctx.strokeStyle = dark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.12)'; ctx.lineWidth = 1 * dpr;
        for (let i = 0; i < 4; i++) {
          const a = lid[i], e = lid[(i + 1) % 4];
          quad([t.pt(a[0], a[1], zNow), t.pt(e[0], e[1], zNow), t.pt(e[0], e[1], zTop), t.pt(a[0], a[1], zTop)]);
          ctx.fill();
        }
        quad(lid.map((p) => t.pt(p[0], p[1], zTop))); ctx.fill(); ctx.stroke();
      }

      // the layers under the current one, kept on the second canvas as in the view from above
      const key = ['3d', w, h, t.s, t.ox, t.oy, this.yaw, this.elev, this.scheme, this.dataId, [...this.hidden].sort().join('.')].join('|');
      const cc = this.cacheCtx;
      if (this.cache.width !== w || this.cache.height !== h) { this.cache.width = w; this.cache.height = h; this.cacheKey = ''; }
      if (this.cacheKey !== key || this.cacheUpTo > top) {
        cc.setTransform(1, 0, 0, 1, 0, 0); cc.clearRect(0, 0, w, h);
        this.cacheKey = key; this.cacheUpTo = 0;
      }
      if (this.cacheUpTo < top) {
        cc.lineCap = 'round'; cc.lineJoin = 'round';
        for (let i = this.cacheUpTo; i < top; i++) this.strokeLayer3d(cc, layers[i], Infinity, t.at, this.layerPx(layers[i], t, dpr));
        this.cacheUpTo = top;
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = this.onlyCurrent ? 0.1 : 0.92;
      ctx.drawImage(this.cache, 0, 0);
      ctx.globalAlpha = 1;

      const L = layers[top];
      const upTo = Math.max(0, Math.min(L.moves, this.move));
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      this.strokeLayer3d(ctx, L, upTo, t.at, this.layerPx(L, t, dpr) * 1.35);
      if (this.showTravel) {
        const m = t.at(L.z || 0);
        ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
        ctx.beginPath();
        for (let i = 0; i < upTo; i++) {
          if (L.kind[i] !== TRAVEL) continue;
          const k = i * 4;
          ctx.moveTo(L.xy[k], L.xy[k + 1]); ctx.lineTo(L.xy[k + 2], L.xy[k + 3]);
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.strokeStyle = View.TRAVEL_COLOR; ctx.lineWidth = 1 * dpr; ctx.globalAlpha = 0.75; ctx.stroke(); ctx.globalAlpha = 1;
      }
      if (this.showNozzle && upTo > 0) {
        const k = (upTo - 1) * 4;
        const [px, py] = t.pt(L.xy[k + 2], L.xy[k + 3], L.z || 0);
        ctx.fillStyle = acc; ctx.globalAlpha = 0.25;
        ctx.beginPath(); ctx.arc(px, py, 12 * dpr, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
        // the nozzle: a small point coming down onto the move
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - 8 * dpr, py - 15 * dpr); ctx.lineTo(px + 8 * dpr, py - 15 * dpr); ctx.closePath();
        ctx.fillStyle = dark ? '#f4f6fb' : '#ffffff'; ctx.fill();
        ctx.lineWidth = 1.5 * dpr; ctx.strokeStyle = dark ? '#0b0d13' : 'rgba(0,0,0,0.5)'; ctx.stroke();
      }
    }
  }

  window.LayerPreview = LayerPreview;
  window.featureColor = View.featureColor;
})();
