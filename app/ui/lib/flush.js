// SPDX-License-Identifier: AGPL-3.0-only
// Purge between Inks: the tables a slice uses, one per nozzle, read and shown in plain words.
// The slicing engine works the real tables out (bsg-slicer flush), as Bambu Studio does from
// the two colours, measured data and the nozzle. colourGuess is Bambu Studio's colour formula
// alone (FlushVolCalculator::calc_flush_vol_rgb), for when no engine is there to ask.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgFlush = factory();
})(this, function () {
  'use strict';
  const MAX = 900;
  const MAX_MANUAL = 2000;
  const rgb = (hex) => {
    const m = /^#?([0-9a-f]{6})/i.exec(String(hex || ''));
    if (!m) return [255, 255, 255];
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const lumi = (r, g, b) => r * 0.3 + g * 0.59 + b * 0.11;
  function hsv(r, g, b) {
    const max = Math.max(r, g, b);
    const d = max - Math.min(r, g, b);
    let h = 0;
    if (Math.abs(d) >= 0.001) {
      if (max === r) h = 60 * (((g - b) / d) % 6);
      else if (max === g) h = 60 * ((b - r) / d + 2);
      else h = 60 * ((r - g) / d + 4);
    }
    return [h, Math.abs(max) < 0.001 ? 0 : d / max, max];
  }
  function colourGuess(from, to, extra = 0) {
    const [a, b] = [rgb(from).map((x) => x / 255), rgb(to).map((x) => x / 255)];
    const [h1, s1, v1] = hsv(...a);
    const [h2, s2, v2] = hsv(...b);
    const rad = (x) => (x / 180) * Math.PI;
    const dx = Math.cos(rad(h1)) * s1 * v1 - Math.cos(rad(h2)) * s2 * v2;
    const dy = Math.sin(rad(h1)) * s1 * v1 - Math.sin(rad(h2)) * s2 * v2;
    let hs = Math.min(1.2, Math.hypot(dx, dy));
    const l1 = lumi(...a);
    const l2 = lumi(...b);
    let lf;
    if (l2 >= l1) lf = Math.pow(l2 - l1, 0.7) * 560;
    else {
      lf = (l1 - l2) * 80;
      hs = Math.min(0.67 * v2 + 0.33 * v1, hs);
    }
    const hf = 230 * hs;
    const v = Math.max(Math.sqrt(hf * hf + lf * lf - 2 * hf * lf * Math.cos(rad(120))), 60);
    return Math.min(Math.trunc(v + extra), MAX);
  }
  // A table for n Inks from their colours, 0 on the diagonal.
  function guessTable(colours) {
    const n = colours.length;
    const t = new Array(n * n).fill(0);
    for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) if (i !== j) t[i * n + j] = colourGuess(colours[i], colours[j]);
    return t;
  }
  const size = (table) => Math.round(Math.sqrt((table || []).length));
  // The changes worth naming: the dearest and the cheapest pair, from Ink to Ink (1-based).
  function extremes(table) {
    const n = size(table);
    let hi = null;
    let lo = null;
    for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) {
      if (i === j) continue;
      const v = Number(table[i * n + j]) || 0;
      if (!hi || v > hi.value) hi = { from: i + 1, to: j + 1, value: v };
      if (!lo || v < lo.value) lo = { from: i + 1, to: j + 1, value: v };
    }
    return { hi, lo };
  }
  // The setting text the slicing library reads: every nozzle's table, one after the other.
  const setting = (tables) => tables.flat().map((v) => String(Math.max(0, Math.min(MAX_MANUAL, Math.round(Number(v) || 0))))).join(',');
  // What a slice reported: the grams flushed and in the prime tower, and the number of changes.
  function summary(report) {
    if (!report || typeof report !== 'object') return null;
    const g = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);
    return { changes: Math.max(0, Math.round(g(report.changes))), flushed: g(report.flushed_g), tower: g(report.tower_g), auto: report.auto !== false };
  }
  // Which slots, printer and colours a hand-set table was made for; a change sends it back to auto.
  const key = (printer, slots, colours) => JSON.stringify([printer || '', (slots || []).length, (colours || []).map((c) => String(c || '').toUpperCase())]);
  // How the cell reads: 0 for the same Ink, the amount, or a hand change marked.
  const tone = (v) => (v >= 600 ? 'hi' : v >= 300 ? 'mid' : 'lo');
  // Where purged Ink can go instead of the prime tower, as Bambu Studio's Flush options name them.
  const INTO = [
    { key: 'flush_into_infill', label: 'Into infill', about: 'Hidden inside the parts, so less is wasted', fallback: false },
    { key: 'flush_into_support', label: 'Into supports', about: 'They come off, so their colour does not matter', fallback: true },
    { key: 'flush_into_objects', label: 'Into whole objects', about: 'Prints a whole part in purged Ink, for a part whose colour does not matter', fallback: false },
  ];
  const on = (v, fallback) => (v === undefined || v === null || v === '' ? fallback : [].concat(v)[0] === true || ['1', 'true'].includes(String([].concat(v)[0])));
  // The choice as it stands: the person's pick, else the process preset's, else the library's default.
  const into = (picked, preset) => Object.fromEntries(INTO.map((d) => [d.key, picked && d.key in picked ? !!picked[d.key] : on(preset && preset[d.key], d.fallback)]));
  // The settings to send: only the picks that differ from the process preset.
  function intoOverrides(picked, preset) {
    const out = {};
    for (const d of INTO) if (picked && d.key in picked && !!picked[d.key] !== on(preset && preset[d.key], d.fallback)) out[d.key] = picked[d.key] ? '1' : '0';
    return out;
  }
  return { INTO, into, intoOverrides, MAX, MAX_MANUAL, colourGuess, guessTable, size, extremes, setting, summary, key, tone };
});
