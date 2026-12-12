// The Preview screen's own arithmetic and wording: colour schemes and their scales, the
// line type list, the time per layer chart, the totals and the build playback.
// Shared by the page and the tests. It never touches a file or the window.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgGcodeView = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TRAVEL = 0;
  const BUCKETS = 24;
  const TRAVEL_COLOR = '#3da5ff';

  // What the plate can be coloured by. "per: layer" schemes give every move of a layer one colour.
  const SCHEMES = [
    { id: 'feature', label: 'Line type' },
    { id: 'speed', label: 'Speed', unit: 'mm/s', digits: 0 },
    { id: 'height', label: 'Layer height', unit: 'mm', digits: 2, per: 'layer' },
    { id: 'width', label: 'Line width', unit: 'mm', digits: 2 },
    { id: 'flow', label: 'Flow', unit: 'mm³/s', digits: 1 },
    { id: 'fan', label: 'Fan speed', unit: '%', digits: 0 },
    { id: 'temp', label: 'Nozzle temperature', unit: '°C', digits: 0 },
    { id: 'layertime', label: 'Layer time', unit: 's', digits: 0, per: 'layer' },
    { id: 'tool', label: 'Ink' },
  ];
  const scheme = (id) => SCHEMES.find((s) => s.id === id) || SCHEMES[0];

  // Line type colours follow Bambu Studio's preview, so they are never tinted.
  const FEATURE_COLORS = {
    'Outer wall': '#ff7d38', 'Inner wall': '#ffe64d', 'Overhang wall': '#0000ff',
    'Sparse infill': '#b03029', 'Internal solid infill': '#9654cc', 'Top surface': '#f04040',
    'Bottom surface': '#668cff', 'Bridge': '#4d80ba', 'Gap infill': '#ffffff',
    'Support': '#00ff00', 'Support interface': '#008000', 'Support transition': '#004000',
    'Skirt': '#00876e', 'Brim': '#00876e', 'Prime tower': '#e6c3b4', 'Custom': '#5d5d5d',
    'Travel': TRAVEL_COLOR,
    // PrusaSlicer and Orca names
    'Perimeter': '#ffe64d', 'External perimeter': '#ff7d38', 'Overhang perimeter': '#0000ff',
    'Solid infill': '#9654cc', 'Internal infill': '#b03029', 'Top solid infill': '#f04040',
    'Bridge infill': '#4d80ba', 'Skirt/Brim': '#00876e', 'Support material': '#00ff00',
    'Support material interface': '#008000', 'Wipe tower': '#e6c3b4',
  };
  function featureColor(name) {
    if (FEATURE_COLORS[name]) return FEATURE_COLORS[name];
    let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return `hsl(${h} 70% 55%)`;
  }

  // Low to high: blue, green, yellow, red. The same order Bambu Studio's scale uses.
  const RAMP_STOPS = ['#0b2c7a', '#135985', '#1c8891', '#04d60f', '#aaf200', '#fcf903', '#f5ce0a', '#d16830', '#c2523c', '#942616'];
  const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  function rampAt(t) {
    const x = Math.min(1, Math.max(0, t)) * (RAMP_STOPS.length - 1);
    const i = Math.min(RAMP_STOPS.length - 2, Math.floor(x)), f = x - i;
    const a = hex(RAMP_STOPS[i]), b = hex(RAMP_STOPS[i + 1]);
    return `rgb(${Math.round(a[0] + (b[0] - a[0]) * f)}, ${Math.round(a[1] + (b[1] - a[1]) * f)}, ${Math.round(a[2] + (b[2] - a[2]) * f)})`;
  }
  const RAMP = Array.from({ length: BUCKETS }, (_, i) => rampAt(i / (BUCKETS - 1)));
  const rampCss = () => `linear-gradient(90deg, ${RAMP_STOPS.join(', ')})`;

  const INK_COLORS = ['#2e9e5b', '#d9d9de', '#3d7be0', '#e0a03d', '#c04a4a', '#8a5bd1', '#2bb3b3', '#d85c9e'];
  function inkColor(data, tool) {
    const ink = data && data.inks && data.inks.find((u) => u.slot === tool + 1);
    return (ink && ink.colour) || INK_COLORS[tool % INK_COLORS.length];
  }
  function inkLabel(ink) {
    const name = String(ink.name || '').replace(/\s*@.*$/, '').trim() || ink.type || '';
    return name ? `Slot ${ink.slot}: ${name}` : `Slot ${ink.slot}`;
  }

  const FIELD = { speed: 'speed', width: 'width', flow: 'flow', fan: 'fan', temp: 'temp' };

  // The lowest and highest value a scheme takes over the printing moves. Null where a scheme has no scale.
  function range(data, id) {
    const s = scheme(id);
    if (!s.unit || !data || !data.layers.length) return null;
    let lo = Infinity, hi = -Infinity;
    if (s.per === 'layer') {
      for (const L of data.layers) {
        const v = id === 'height' ? L.height : L.time;
        if (v > 0) { if (v < lo) lo = v; if (v > hi) hi = v; }
      }
    } else {
      const f = FIELD[id];
      for (const L of data.layers) {
        const arr = L[f], kind = L.kind;
        for (let i = 0; i < kind.length; i++) {
          if (kind[i] === TRAVEL) continue;
          const v = arr[i];
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
      }
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
    return { lo, hi };
  }

  function bucket(v, r) {
    if (!r || !(r.hi > r.lo)) return Math.floor(BUCKETS / 2);
    const t = (v - r.lo) / (r.hi - r.lo);
    return Math.max(0, Math.min(BUCKETS - 1, Math.round(t * (BUCKETS - 1))));
  }

  // Groups the moves of one layer by colour, in print order inside each group.
  // Each group: { kind, color, idx: Uint32Array of move numbers }.
  function batches(data, L, id, r) {
    const s = scheme(id);
    const groups = new Map();
    const kind = L.kind;
    const layerColor = s.per === 'layer' ? RAMP[bucket(id === 'height' ? L.height : L.time, r)] : null;
    const arr = FIELD[id] ? L[FIELD[id]] : null;
    for (let i = 0; i < kind.length; i++) {
      const k = kind[i];
      let key, color;
      if (k === TRAVEL) { key = -1; color = TRAVEL_COLOR; }
      else if (id === 'feature') { key = k; color = null; }
      else if (id === 'tool') { key = k * 256 + L.tool[i]; color = null; }
      else if (layerColor) { key = k; color = layerColor; }
      else { const b = bucket(arr[i], r); key = k * 256 + b; color = RAMP[b]; }
      let g = groups.get(key);
      if (!g) {
        if (color === null) color = id === 'tool' ? inkColor(data, L.tool[i]) : featureColor(data.features[k] ? data.features[k].name : 'Custom');
        g = { kind: k, color, list: [] };
        groups.set(key, g);
      }
      g.list.push(i);
    }
    return [...groups.values()].map((g) => ({ kind: g.kind, color: g.color, idx: Uint32Array.from(g.list) }));
  }

  // The area the view fits: the printed parts, leaving out the purge line a printer draws at
  // the plate's edge before the print (a "Custom" line type), unless that is all there is.
  function printBounds(data) {
    if (!data || !data.layers || !data.layers.length) return null;
    const custom = data.features.findIndex((f) => f.name === 'Custom');
    let b = null;
    for (const L of data.layers) {
      const xy = L.xy, kind = L.kind;
      for (let i = 0; i < kind.length; i++) {
        const k = kind[i];
        if (k === TRAVEL || k === custom) continue;
        const x0 = xy[i * 4], y0 = xy[i * 4 + 1], x1 = xy[i * 4 + 2], y1 = xy[i * 4 + 3];
        if (!b) b = [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
        else {
          if (x0 < b[0]) b[0] = x0; if (x1 < b[0]) b[0] = x1; if (y0 < b[1]) b[1] = y0; if (y1 < b[1]) b[1] = y1;
          if (x0 > b[2]) b[2] = x0; if (x1 > b[2]) b[2] = x1; if (y0 > b[3]) b[3] = y0; if (y1 > b[3]) b[3] = y1;
        }
      }
    }
    return b || (data.bounds ? data.bounds.slice() : null);
  }

  // ---------- wording ----------
  const num = (v, digits) => Number(v).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });

  // "45 s", "12 min", "2 h 14 min", "1 d 3 h": for totals.
  function duration(seconds) {
    const s = Number(seconds);
    if (!Number.isFinite(s) || s <= 0) return '0 s';
    if (s < 60) return `${Math.max(1, Math.round(s))} s`;
    const min = Math.round(s / 60);
    if (min < 60) return `${min} min`;
    const h = Math.floor(min / 60);
    if (h < 24) return `${h} h ${String(min % 60).padStart(2, '0')} min`;
    return `${Math.floor(h / 24)} d ${h % 24} h`;
  }

  // "4.2 s", "33 s", "1 min 12 s", "1 h 05 min": for one layer or one line type.
  function clock(seconds) {
    const s = Number(seconds);
    if (!Number.isFinite(s) || s <= 0) return '0 s';
    if (s < 9.95) return `${num(s, 1)} s`;
    if (s < 59.5) return `${Math.round(s)} s`;
    const whole = Math.round(s);
    if (whole < 3600) return whole % 60 ? `${Math.floor(whole / 60)} min ${whole % 60} s` : `${whole / 60} min`;
    return duration(s);
  }

  function grams(g, about) {
    const n = Number(g);
    if (!Number.isFinite(n) || n <= 0) return '0 g';
    const text = n >= 1000 ? `${num(n / 1000, 2)} kg` : `${num(n, n >= 100 ? 0 : 1)} g`;
    return about ? `About ${text}` : text;
  }
  const metres = (mm) => `${num((Number(mm) || 0) / 1000, 2)} m`;

  function scaleEnds(id, r) {
    const s = scheme(id);
    if (!r || !s.unit) return ['', ''];
    return [`${num(r.lo, s.digits)} ${s.unit}`, `${num(r.hi, s.digits)} ${s.unit}`];
  }

  // The line type list: the types that printed something, the longest printing first.
  function legendRows(data) {
    if (!data) return [];
    const total = data.features.reduce((a, f, i) => a + (i === TRAVEL ? 0 : f.seconds), 0);
    return data.features
      .map((f, id) => ({ id, name: f.name, color: featureColor(f.name), seconds: f.seconds, length_mm: f.length_mm, time: clock(f.seconds), share: total > 0 ? f.seconds / total : 0 }))
      .filter((row) => row.id !== TRAVEL && row.length_mm > 0)
      .sort((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name));
  }
  function travelRow(data) {
    const f = data && data.features[TRAVEL];
    return f ? { seconds: f.seconds, time: clock(f.seconds), length_mm: f.length_mm } : { seconds: 0, time: '0 s', length_mm: 0 };
  }

  // The time per layer chart: at most `maxBars` bars, each the average of a run of layers.
  function chart(data, maxBars = 24) {
    const layers = data ? data.layers : [];
    const n = layers.length;
    if (!n) return { bars: [], average: 0, peak: 0, group: 1, note: '' };
    const group = Math.max(1, Math.ceil(n / maxBars));
    const bars = [];
    let sum = 0, peak = 0;
    for (let from = 0; from < n; from += group) {
      const to = Math.min(n, from + group);
      let t = 0;
      for (let i = from; i < to; i++) t += layers[i].time;
      sum += t;
      const avg = t / (to - from);
      if (avg > peak) peak = avg;
      bars.push({ from: from + 1, to, avg, label: from + 1 === to ? `Layer ${to}, ${clock(avg)}` : `Layers ${from + 1} to ${to}, ${clock(avg)} on average` });
    }
    const note = group === 1 ? 'One bar for each layer' : `Each bar is the average of ${group} layers`;
    return { bars, average: sum / n, peak, group, note };
  }

  function summary(data) {
    if (!data) return null;
    const total = data.inks.reduce((a, u) => a + u.grams, 0);
    return {
      time: duration(data.estimated_seconds),
      timeNote: data.timeSource === 'file' ? 'The estimate the slicer wrote into the file' : 'Worked out from the moves, without acceleration',
      ink: grams(data.grams, data.gramsAssumed),
      inkNote: data.gramsAssumed ? 'The file gives no density, so this takes PLA' : '',
      length: metres(data.filament_mm),
      cost: data.cost === null || data.cost === undefined ? 'Not in the file' : num(data.cost, 2),
      changes: String(data.inkChanges || 0),
      inks: data.inks.map((u) => ({
        slot: u.slot, label: inkLabel(u), grams: grams(u.grams, false), share: total > 0 ? u.grams / total : 0, colour: inkColor(data, u.slot - 1),
      })),
    };
  }

  // The small line under the print time: what was sliced and how.
  function plateLine(name, meta) {
    const parts = [String(name || '').replace(/\.(gcode|gco|g)$/i, '')];
    if (meta && meta.layerHeight > 0) parts.push(`${num(meta.layerHeight, 2)} mm layers`);
    if (meta && meta.nozzle > 0) parts.push(`${num(meta.nozzle, 1)} mm nozzle`);
    return parts.filter(Boolean).join(', ');
  }

  // The readings for one layer and the move the slider stands on.
  function layerInfo(data, layerIndex, move) {
    const L = data && data.layers[layerIndex];
    if (!L) return { height: '0 mm', time: '0 s', speed: 'None', moves: '0 of 0' };
    const shown = Math.max(0, Math.min(L.moves, move === undefined || move === null ? L.moves : move));
    const at = shown > 0 ? shown - 1 : -1;
    return {
      height: `${num(L.z, 2)} mm`,
      time: clock(L.time),
      speed: at >= 0 ? `${num(L.speed[at], 0)} mm/s` : 'None',
      moves: `${num(shown, 0)} of ${num(L.moves, 0)}`,
    };
  }

  // Build playback: progress 0 to 1 becomes a layer and how many of its moves are drawn.
  function playFrame(data, progress) {
    const n = data ? data.layers.length : 0;
    if (!n) return { layer: 0, move: 0, done: true };
    const p = Math.min(1, Math.max(0, progress));
    if (p >= 1) return { layer: n - 1, move: data.layers[n - 1].moves, done: true };
    const x = p * n, layer = Math.min(n - 1, Math.floor(x));
    return { layer, move: Math.max(1, Math.ceil((x - layer) * data.layers[layer].moves)), done: false };
  }
  // How long the playback runs: longer for taller prints, never tedious.
  const playSeconds = (layers) => Math.min(14, Math.max(4, layers * 0.06));

  return {
    TRAVEL, BUCKETS, RAMP, SCHEMES, TRAVEL_COLOR, scheme, featureColor, rampCss, rampAt, inkColor, inkLabel, range, bucket, batches, printBounds,
    duration, clock, grams, metres, scaleEnds, legendRows, travelRow, chart, summary, plateLine, layerInfo, playFrame, playSeconds,
  };
});
