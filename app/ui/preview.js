// Layer preview: draws the engine's G-code reading layer by layer, from above.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

(function () {
  // Line type colours follow Bambu Studio's preview, so they are never tinted.
  const FEATURE_COLORS = {
    'Outer wall': '#ff7d38', 'Inner wall': '#ffe64d', 'Overhang wall': '#0000ff',
    'Sparse infill': '#b03029', 'Internal solid infill': '#9654cc', 'Top surface': '#f04040',
    'Bottom surface': '#668cff', 'Bridge': '#4d80ba', 'Gap infill': '#ffffff',
    'Support': '#00ff00', 'Support interface': '#008000', 'Skirt': '#00876e', 'Brim': '#00876e',
    'Prime tower': '#e6c3b4', 'Custom': '#5d5d5d',
    // PrusaSlicer and Orca names
    'Perimeter': '#ffe64d', 'External perimeter': '#ff7d38', 'Solid infill': '#9654cc', 'Internal infill': '#b03029',
  };

  function colorFor(name) {
    if (FEATURE_COLORS[name]) return FEATURE_COLORS[name];
    let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return `hsl(${h} 70% 55%)`;
  }

  class LayerPreview {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.data = null;
      this.layer = 0;
      this.showTravel = false;
      this.bed = 256;
      new ResizeObserver(() => this.draw()).observe(canvas);
    }

    set(data) { this.data = data; this.layer = Math.max(0, (data.layers || []).length - 1); this.draw(); }

    totals() {
      const t = new Map();
      if (!this.data) return t;
      for (const L of this.data.layers) for (const [k, v] of Object.entries(L.features)) {
        let len = 0; for (let i = 0; i < v.length; i += 4) len += Math.hypot(v[i + 2] - v[i], v[i + 3] - v[i + 1]);
        t.set(k, (t.get(k) || 0) + len);
      }
      return t;
    }

    draw() {
      const c = this.canvas, ctx = this.ctx, dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(c.clientWidth * dpr)), h = Math.max(1, Math.round(c.clientHeight * dpr));
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const dark = document.body.dataset.theme === 'dark';
      // Fit the bed, or the print if it reaches past the bed.
      let [x0, y0, x1, y1] = [0, 0, this.bed, this.bed];
      if (this.data && this.data.bounds) {
        const b = this.data.bounds;
        x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]);
      }
      const pad = 90 * dpr;
      const s = Math.min((w - pad * 2) / (x1 - x0), (h - pad * 2) / (y1 - y0));
      const ox = (w - (x1 - x0) * s) / 2 - x0 * s, oy = (h + (y1 - y0) * s) / 2 + y0 * s;
      ctx.setTransform(s, 0, 0, -s, ox, oy);
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)';
      ctx.fillRect(0, 0, this.bed, this.bed);
      ctx.lineWidth = 1 / s;
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
      ctx.beginPath();
      for (let v = 0; v <= this.bed; v += 10) { ctx.moveTo(v, 0); ctx.lineTo(v, this.bed); ctx.moveTo(0, v); ctx.lineTo(this.bed, v); }
      ctx.stroke();
      if (!this.data) return;
      const layers = this.data.layers;
      ctx.lineCap = 'round';
      for (let i = 0; i <= this.layer && i < layers.length; i++) {
        const L = layers[i], current = i === this.layer;
        ctx.globalAlpha = current ? 1 : 0.18;
        ctx.lineWidth = current ? Math.max(0.42, 1.2 / s) : Math.max(0.3, 0.8 / s);
        for (const [name, seg] of Object.entries(L.features)) {
          ctx.strokeStyle = colorFor(name);
          ctx.beginPath();
          for (let k = 0; k < seg.length; k += 4) { ctx.moveTo(seg[k], seg[k + 1]); ctx.lineTo(seg[k + 2], seg[k + 3]); }
          ctx.stroke();
        }
        if (current && this.showTravel && L.travels) {
          ctx.strokeStyle = '#3da5ff'; ctx.lineWidth = 0.6 / s; ctx.globalAlpha = 0.7;
          ctx.beginPath();
          for (let k = 0; k < L.travels.length; k += 4) { ctx.moveTo(L.travels[k], L.travels[k + 1]); ctx.lineTo(L.travels[k + 2], L.travels[k + 3]); }
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    }
  }

  window.LayerPreview = LayerPreview;
  window.featureColor = colorFor;
})();
