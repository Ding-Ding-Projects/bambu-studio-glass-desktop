// Reads a G-code file for the Preview workspace: every move in print order, with the
// line type, speed, line width, flow, fan, nozzle temperature and Ink slot it was made
// with, the time of each layer, and the totals the slicer wrote into the file.
// It only reads. Nothing here is sent to a printer.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const fs = require('node:fs');
const { StringDecoder } = require('node:string_decoder');

const MAX_MOVES = 1500000;
const TRAVEL = 0;
const MAX_FEATURES = 250;
const MAX_TOOLS = 64;
const PLA_DENSITY = 1.24;

// Cura writes line types as short codes. The other slicers write plain names.
const CURA_NAMES = {
  'WALL-OUTER': 'Outer wall', 'WALL-INNER': 'Inner wall', FILL: 'Sparse infill', SKIN: 'Top surface',
  SUPPORT: 'Support', 'SUPPORT-INTERFACE': 'Support interface', SKIRT: 'Skirt', 'PRIME-TOWER': 'Prime tower',
};

// "1d 2h 3m 4s", "2h 14m", "45s" or a plain number of seconds.
function parseDuration(text) {
  const s = String(text).trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  let total = 0, hit = false;
  for (const m of s.matchAll(/(\d+(?:\.\d+)?)\s*([dhms])/gi)) {
    hit = true;
    total += Number(m[1]) * { d: 86400, h: 3600, m: 60, s: 1 }[m[2].toLowerCase()];
  }
  return hit ? total : 0;
}

const splitList = (v) => String(v).split(/[;,]/).map((x) => x.trim().replace(/^"|"$/g, '')).filter((x) => x !== '');
const numList = (v) => splitList(v).map(Number).filter((n) => Number.isFinite(n));

class GcodeParser {
  constructor({ maxMoves = MAX_MOVES } = {}) {
    this.maxMoves = maxMoves;
    this.lines = 0;
    this.stored = 0;
    this.truncated = false;
    this.x = 0; this.y = 0; this.z = 0; this.e = 0; this.f = 1800;
    this.absPos = true; this.absE = true; this.seenXY = false;
    this.feature = 'Extrusion';
    this.widthNote = 0; this.heightNote = 0;
    this.fan = 0; this.temp = 0; this.tool = 0;
    this.layers = [];
    this.current = null;
    this.marked = false;       // the file marks its layer changes with comments
    this.carry = null;         // moves made before the first marked layer
    this.pending = false;      // a layer change was marked and the layer has no height yet
    this.featureNames = ['Travel'];
    this.featureIndex = new Map([['Travel', TRAVEL]]);
    this.featureStats = [{ seconds: 0, length: 0, ink: 0 }];
    this.toolMm = [];
    this.toolChanges = 0;
    this.lastInkTool = null;
    this.movesSeconds = 0;
    this.orphanSeconds = 0;    // time spent before the first layer starts
    this.bounds = null;
    this.stated = {};
    this.slicer = '';
  }

  // ---------- layers ----------
  newLayer(z) {
    const L = {
      z, height: 0, time: 0, extruded: 0,
      xy: [], kind: [], speed: [], width: [], flow: [], fan: [], temp: [], tool: [],
    };
    if (this.carry) {
      for (const old of this.carry) {
        for (const k of ['xy', 'kind', 'speed', 'width', 'flow', 'fan', 'temp', 'tool']) for (const v of old[k]) L[k].push(v);
        L.time += old.time; L.extruded += old.extruded;
      }
      this.carry = null;
    }
    L.time += this.orphanSeconds;
    this.orphanSeconds = 0;
    this.layers.push(L);
    this.current = L;
    return L;
  }

  markLayer() {
    if (!this.marked) {
      this.marked = true;
      // Whatever was drawn before the first marked layer (a purge line, for one) joins it.
      if (this.layers.length) { this.carry = this.layers; this.layers = []; }
      this.current = null;
    }
    // A marked layer that never printed anything is dropped; its time moves on.
    if (this.current && this.pending) {
      this.orphanSeconds += this.current.time;
      this.layers.pop();
    }
    this.newLayer(NaN);
    this.pending = true;
  }

  layerFor(z) {
    if (this.marked) {
      if (!this.current) { this.newLayer(z); }
      if (this.pending) { this.current.z = z; this.pending = false; }
      return this.current;
    }
    if (!this.current || Math.abs(this.current.z - z) > 1e-4) this.newLayer(z);
    return this.current;
  }

  featureId(name) {
    let id = this.featureIndex.get(name);
    if (id !== undefined) return id;
    if (this.featureNames.length >= MAX_FEATURES) return this.featureId('Custom');
    id = this.featureNames.length;
    this.featureNames.push(name);
    this.featureIndex.set(name, id);
    this.featureStats.push({ seconds: 0, length: 0, ink: 0 });
    return id;
  }

  addTime(seconds, featureId) {
    if (!(seconds > 0) || !Number.isFinite(seconds)) return;
    this.movesSeconds += seconds;
    this.featureStats[featureId].seconds += seconds;
    if (this.current) this.current.time += seconds; else this.orphanSeconds += seconds;
  }

  // ---------- one straight piece of a move ----------
  piece(x0, y0, x1, y1, z, de, len) {
    const speed = this.f / 60;
    const extruding = de > 1e-7 && len > 0;
    if (extruding) {
      const L = this.layerFor(z);
      const id = this.featureId(this.feature);
      const area = this.filamentArea();
      L.extruded += de;
      if (!L.height && this.heightNote > 0) L.height = this.heightNote;
      const st = this.featureStats[id];
      st.length += len; st.ink += de;
      this.addTime(len / speed, id);
      if (!this.bounds) this.bounds = [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
      else {
        const b = this.bounds;
        b[0] = Math.min(b[0], x0, x1); b[1] = Math.min(b[1], y0, y1); b[2] = Math.max(b[2], x0, x1); b[3] = Math.max(b[3], y0, y1);
      }
      if (this.lastInkTool !== null && this.lastInkTool !== this.tool) this.toolChanges += 1;
      this.lastInkTool = this.tool;
      if (this.stored < this.maxMoves) {
        L.xy.push(x0, y0, x1, y1);
        L.kind.push(id); L.speed.push(speed); L.width.push(this.widthNote);
        L.flow.push((de * area / len) * speed);
        L.fan.push(this.fan); L.temp.push(this.temp); L.tool.push(this.tool);
        this.stored += 1;
      } else {
        this.truncated = true;
      }
      return;
    }
    if (len > 0) {
      this.addTime(len / speed, TRAVEL);
      this.featureStats[TRAVEL].length += len;
      const L = this.current;
      if (L && this.seenXY) {
        if (this.stored < this.maxMoves) {
          L.xy.push(x0, y0, x1, y1);
          L.kind.push(TRAVEL); L.speed.push(speed); L.width.push(0); L.flow.push(0);
          L.fan.push(this.fan); L.temp.push(this.temp); L.tool.push(this.tool);
          this.stored += 1;
        } else {
          this.truncated = true;
        }
      }
    }
  }

  filamentArea() {
    const d = (this.stated.diameters && this.stated.diameters[this.tool]) || (this.stated.diameters && this.stated.diameters[0]) || 1.75;
    return Math.PI * (d / 2) * (d / 2);
  }

  // ---------- comments ----------
  comment(text) {
    const c = text.trim();
    if (!c) return;
    const up = c.slice(0, 14).toUpperCase();
    if (up.startsWith('FEATURE:') || up.startsWith('TYPE:')) {
      const name = c.slice(c.indexOf(':') + 1).trim();
      this.feature = CURA_NAMES[name] || name || 'Extrusion';
      return;
    }
    if (up.startsWith('LINE_WIDTH:') || up.startsWith('WIDTH:')) { const v = Number(c.slice(c.indexOf(':') + 1)); if (v > 0) this.widthNote = v; return; }
    if (up.startsWith('LAYER_HEIGHT:') || up.startsWith('HEIGHT:')) { const v = Number(c.slice(c.indexOf(':') + 1)); if (v > 0) this.heightNote = v; return; }
    // A profile's layer_change_gcode setting precedes the preparation moves.
    // Only the marker itself starts a layer, never the prefix of a setting.
    if (/^(?:CHANGE_LAYER\b|LAYER_CHANGE\b|LAYER:\s*-?\d+\b)/i.test(c)) { this.markLayer(); return; }
    if (!this.slicer) {
      const g = /generated (?:by|with)\s+(.{1,60})/i.exec(c) || /^((?:BambuStudio|OrcaSlicer|PrusaSlicer|SuperSlicer)\s+[\w.+-]{1,20})/.exec(c);
      if (g) this.slicer = g[1].trim();
    }
    if (c.includes('estimated time') || c.includes('printing time')) {
      const total = /total estimated time:\s*([^;]+)/i.exec(c);
      if (total) this.stated.seconds = parseDuration(total[1]) || this.stated.seconds;
      const model = /model printing time:\s*([^;]+)/i.exec(c);
      if (model) this.stated.modelSeconds = parseDuration(model[1]) || this.stated.modelSeconds;
    }
    const cura = /^(TIME|Filament used):\s*(.+)$/i.exec(c);
    if (cura) {
      if (cura[1].toUpperCase() === 'TIME') { const v = Number(cura[2]); if (v > 0 && !this.stated.seconds) this.stated.seconds = v; }
      else { const v = parseFloat(cura[2]); if (v > 0 && /m\s*$/.test(cura[2]) && !this.stated.mm) this.stated.mm = [v * 1000]; }
      return;
    }
    const kv = /^([A-Za-z][A-Za-z0-9_ ()\[\]^]{1,48}?)\s*[=:]\s*(.+)$/.exec(c);
    if (!kv) return;
    const key = kv[1].trim().toLowerCase(), value = kv[2].trim();
    const st = this.stated;
    switch (key) {
      // Per Ink: one figure for each tool, in tool order.
      case 'filament used [mm]': { const v = numList(value); if (v.some((n) => n > 0)) st.mm = v; break; }
      case 'filament used [g]': { const v = numList(value); if (v.some((n) => n > 0)) st.grams = v; break; }
      // Bambu Studio's header: one figure for each Ink the plate uses, in Ink order, and none for
      // an Ink it leaves out (GCodeProcessor writes them from a map of the Inks used). So with
      // only Ink 2 on the plate, the one figure is Ink 2's; the moves say which Inks those are.
      case 'total filament length [mm]': { const v = numList(value); if (v.some((n) => n > 0)) st.usedMm = v; break; }
      case 'total filament weight [g]': { const v = numList(value); if (v.some((n) => n > 0)) st.usedGrams = v; break; }
      case 'total filament used [g]': { const v = Number(value); if (v > 0) st.totalGrams = v; break; }
      case 'filament cost': case 'total filament cost': { const v = numList(value).reduce((a, b) => a + b, 0); if (v > 0) st.totalCost = v; break; }
      case 'estimated printing time (normal mode)': { const v = parseDuration(value); if (v > 0) st.seconds = v; break; }
      case 'estimated printing time [s]': { const v = Number(value); if (v > 0) st.seconds = v; break; }
      case 'filament_density': { const v = numList(value); if (v.length) st.densities = v; break; }
      case 'filament_diameter': { const v = numList(value).filter((n) => n > 0.5 && n < 5); if (v.length) st.diameters = v; break; }
      case 'filament_cost': { const v = numList(value); if (v.length) st.costsPerKg = v; break; }
      case 'filament_type': st.types = splitList(value).map((x) => x.slice(0, 24)); break;
      case 'filament_colour': st.colours = splitList(value).filter((x) => /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(x)).map((x) => x.slice(0, 7)); break;
      case 'filament_settings_id': st.names = splitList(value).map((x) => x.slice(0, 60)); break;
      case 'nozzle_diameter': { const v = numList(value); if (v[0] > 0) st.nozzle = v[0]; if (v.length) st.nozzles = v; break; }
      case 'nozzle_volume_type': st.volumeTypes = splitList(value).map((x) => x.slice(0, 24)); break;
      case 'physical_extruder_map': st.physicalMap = numList(value).map(Math.round); break;
      case 'filament_map': st.filamentMap = numList(value).map(Math.round); break;
      // The Ink class ids (GFA00 and so on) Bambu Studio matches against the Ink Dispenser's trays.
      case 'filament_ids': st.inkIds = splitList(value).map((x) => (/^[A-Za-z0-9_-]{1,16}$/.test(x) ? x : '')); break;
      case 'required_nozzle_hrc': st.hrc = numList(value).map(Math.round); break;
      case 'layer_height': { const v = Number(value); if (v > 0) st.layerHeight = v; break; }
      case 'print_settings_id': st.process = value.replace(/^"|"$/g, '').slice(0, 60); break;
      case 'printer_model': st.printer = value.replace(/^"|"$/g, '').slice(0, 60); break;
      default: break;
    }
  }

  // ---------- one line ----------
  line(raw) {
    this.lines += 1;
    let i = 0;
    const n = raw.length;
    while (i < n && (raw.charCodeAt(i) === 32 || raw.charCodeAt(i) === 9)) i += 1;
    if (i >= n) return;
    const first = raw.charCodeAt(i);
    if (first === 59) { this.comment(raw.slice(i + 1)); return; }
    const semi = raw.indexOf(';', i);
    let code = semi >= 0 ? raw.slice(i, semi) : raw.slice(i);
    if (first === 78 || first === 110) code = code.replace(/^[Nn]\d+\s*/, '');
    const head = /^([GMTgmt])\s*(\d+)/.exec(code);
    if (!head) return;
    const letter = head[1].toUpperCase(), num = Number(head[2]);
    if (letter === 'T') { if (num < MAX_TOOLS) this.tool = num; return; }
    if (letter === 'G') {
      if (num === 0 || num === 1) return this.linear(code);
      if (num === 2 || num === 3) return this.arc(code, num === 2);
      if (num === 90) { this.absPos = true; return; }
      if (num === 91) { this.absPos = false; return; }
      if (num === 92) { const w = words(code); if (w.E !== undefined) this.e = w.E; return; }
      if (num === 4) { const w = words(code); this.addTime(w.S !== undefined ? w.S : (w.P || 0) / 1000, TRAVEL); return; }
      return;
    }
    if (num === 82) { this.absE = true; return; }
    if (num === 83) { this.absE = false; return; }
    if (num === 104 || num === 109) { const w = words(code); if (w.S !== undefined || w.R !== undefined) this.temp = Math.max(0, Math.min(65535, Math.round(w.S !== undefined ? w.S : w.R))); return; }
    if (num === 106) { const w = words(code); if (w.P === undefined || w.P <= 1) this.fan = Math.max(0, Math.min(100, Math.round((w.S === undefined ? 255 : w.S) / 255 * 100))); return; }
    if (num === 107) { const w = words(code); if (w.P === undefined || w.P <= 1) this.fan = 0; }
  }

  target(w) {
    let nx = this.x, ny = this.y, nz = this.z, de = 0, hasXY = false;
    if (w.X !== undefined) { nx = this.absPos ? w.X : this.x + w.X; hasXY = true; }
    if (w.Y !== undefined) { ny = this.absPos ? w.Y : this.y + w.Y; hasXY = true; }
    if (w.Z !== undefined) nz = this.absPos ? w.Z : this.z + w.Z;
    if (w.F !== undefined && w.F > 0) this.f = w.F;
    if (w.E !== undefined) {
      // As in Marlin firmware: E is relative under M83 or while G91 is active.
      const eAbsolute = this.absE && this.absPos;
      de = eAbsolute ? w.E - this.e : w.E;
      this.e = eAbsolute ? w.E : this.e + w.E;
    }
    return { nx, ny, nz, de, hasXY };
  }

  countInk(de) {
    if (!de) return;
    this.toolMm[this.tool] = (this.toolMm[this.tool] || 0) + de;
  }

  linear(code) {
    const { nx, ny, nz, de, hasXY } = this.target(words(code));
    this.countInk(de);
    const len = Math.hypot(nx - this.x, ny - this.y);
    if (hasXY && len > 0 && this.seenXY) {
      this.piece(this.x, this.y, nx, ny, nz, de, len);
    } else {
      // A lift, a retract or the first positioning move: time only.
      const dist = Math.hypot(len, nz - this.z) || Math.abs(de);
      this.addTime(dist / (this.f / 60), TRAVEL);
    }
    if (hasXY) this.seenXY = true;
    this.x = nx; this.y = ny; this.z = nz;
  }

  arc(code, clockwise) {
    const w = words(code);
    const { nx, ny, nz, de, hasXY } = this.target(w);
    this.countInk(de);
    let cx, cy;
    if (w.I !== undefined || w.J !== undefined) { cx = this.x + (w.I || 0); cy = this.y + (w.J || 0); }
    else if (w.R !== undefined && hasXY) {
      const dx = nx - this.x, dy = ny - this.y, d = Math.hypot(dx, dy);
      if (!(d > 0)) { this.x = nx; this.y = ny; this.z = nz; return; }
      const h = Math.sqrt(Math.max(0, w.R * w.R - d * d / 4));
      const side = (clockwise ? -1 : 1) * (w.R < 0 ? -1 : 1);
      cx = this.x + dx / 2 - side * h * dy / d; cy = this.y + dy / 2 + side * h * dx / d;
    } else { this.x = nx; this.y = ny; this.z = nz; return; }
    const r = Math.hypot(this.x - cx, this.y - cy);
    const a0 = Math.atan2(this.y - cy, this.x - cx);
    let sweep = Math.atan2(ny - cy, nx - cx) - a0;
    if (clockwise) { if (sweep >= -1e-9) sweep -= Math.PI * 2; } else if (sweep <= 1e-9) sweep += Math.PI * 2;
    const arcLen = Math.abs(sweep) * r;
    if (!(arcLen > 0) || !Number.isFinite(arcLen)) { this.x = nx; this.y = ny; this.z = nz; return; }
    const steps = Math.max(2, Math.min(90, Math.ceil(arcLen / 0.6)));
    let px = this.x, py = this.y;
    for (let k = 1; k <= steps; k++) {
      const a = a0 + sweep * (k / steps);
      const qx = k === steps ? nx : cx + r * Math.cos(a), qy = k === steps ? ny : cy + r * Math.sin(a);
      if (this.seenXY) this.piece(px, py, qx, qy, nz, de / steps, Math.hypot(qx - px, qy - py));
      px = qx; py = qy;
    }
    this.seenXY = true;
    this.x = nx; this.y = ny; this.z = nz;
  }

  // ---------- totals ----------
  finish() {
    // A marked layer that never printed anything is not a layer.
    if (this.current && this.pending && this.layers.length) {
      const dropped = this.layers.pop();
      const last = this.layers[this.layers.length - 1];
      if (last) last.time += dropped.time;
    }
    if (this.carry) { this.layers = this.carry; this.carry = null; }
    const layers = this.layers.filter((L) => L.kind.some((k) => k !== TRAVEL) || L.extruded > 0);
    const st = this.stated;
    let prevZ = 0;
    const out = [];
    for (const L of layers) {
      const z = Number.isFinite(L.z) ? L.z : prevZ;
      const height = L.height > 0 ? L.height : Math.max(0, z - prevZ);
      const n = L.kind.length;
      const width = new Float32Array(L.width);
      const speed = new Float32Array(L.speed), flow = new Float32Array(L.flow);
      // Where the file gives no line width, work it out from the Ink pushed along the line.
      for (let i = 0; i < n; i++) {
        if (L.kind[i] !== TRAVEL && !(width[i] > 0) && height > 0 && speed[i] > 0) {
          width[i] = (flow[i] / speed[i]) / height + height * (1 - Math.PI / 4);
        }
      }
      out.push({
        z, height, time: L.time, extruded_mm: L.extruded, moves: n,
        xy: new Float32Array(L.xy), kind: new Uint8Array(L.kind), speed, width, flow,
        fan: new Uint8Array(L.fan), temp: new Uint16Array(L.temp), tool: new Uint8Array(L.tool),
      });
      prevZ = z;
    }

    const movesSeconds = this.movesSeconds;
    const statedSeconds = st.seconds > 0 ? st.seconds : 0;
    const factor = statedSeconds && movesSeconds > 0 ? statedSeconds / movesSeconds : 1;
    for (const L of out) L.time *= factor;
    // Moves made before the file names its first line type (a purge line, say) are custom moves.
    const unnamed = this.featureIndex.get('Extrusion');
    if (unnamed !== undefined && this.featureNames.length > 2 && !this.featureIndex.has('Custom')) this.featureNames[unnamed] = 'Custom';
    const features = this.featureNames.map((name, i) => ({
      name, seconds: this.featureStats[i].seconds * factor, length_mm: this.featureStats[i].length, ink_mm: this.featureStats[i].ink,
    }));

    // Ink: the slicer's own figures where it wrote them, the moves otherwise.
    const used = [];
    // Bambu Studio's figures for the Inks used: matched to the Inks the moves extrude with, in order.
    if (!st.mm && !st.grams && (st.usedMm || st.usedGrams)) {
      const inkOrder = [];
      for (let t = 0; t < this.toolMm.length; t++) if (this.toolMm[t] > 0) inkOrder.push(t);
      const count = (st.usedMm || st.usedGrams).length;
      // A file whose moves cannot be told apart keeps the figures on the first Inks, as before.
      const order = inkOrder.length === count ? inkOrder : count === 1 && inkOrder.length > 1 ? null : [...Array(count).keys()];
      if (order) {
        const place = (list) => { if (!list) return undefined; const out = []; order.forEach((t, k) => { out[t] = list[k]; }); return out; };
        st.mm = place(st.usedMm);
        st.grams = place(st.usedGrams);
      } else {
        // One total over several Inks: shared out by what each Ink's moves extrude.
        const all = inkOrder.reduce((a, t) => a + this.toolMm[t], 0);
        const share = (list) => list ? this.toolMm.map((v) => (v > 0 ? list[0] * v / all : 0)) : undefined;
        st.mm = share(st.usedMm);
        st.grams = share(st.usedGrams);
      }
    }
    const slots = Math.max(this.toolMm.length, st.mm ? st.mm.length : 0, st.grams ? st.grams.length : 0);
    let assumed = false;
    for (let t = 0; t < slots; t++) {
      const measured = Math.max(0, this.toolMm[t] || 0);
      const mm = st.mm && st.mm[t] > 0 ? st.mm[t] : measured;
      if (!(mm > 0) && !(st.grams && st.grams[t] > 0)) continue;
      const d = (st.diameters && (st.diameters[t] || st.diameters[0])) || 1.75;
      const density = st.densities && (st.densities[t] || st.densities[0]);
      let grams = st.grams && st.grams[t] > 0 ? st.grams[t] : null;
      if (grams === null) {
        if (!(density > 0)) assumed = true;
        grams = mm * Math.PI * (d / 2) * (d / 2) * (density > 0 ? density : PLA_DENSITY) / 1000;
      }
      const perKg = st.costsPerKg && (st.costsPerKg[t] !== undefined ? st.costsPerKg[t] : st.costsPerKg[0]);
      used.push({
        slot: t + 1, mm, grams,
        type: (st.types && st.types[t]) || '', colour: (st.colours && st.colours[t]) || '', name: (st.names && st.names[t]) || '',
        idx: (st.inkIds && st.inkIds[t]) || '',
        // Which extruder of a two-extruder printer feeds this Ink: 1 left, 2 right (filament_map).
        ...((st.nozzles || []).length > 1 && st.filamentMap && (st.filamentMap[t] === 1 || st.filamentMap[t] === 2) ? { map: st.filamentMap[t] } : {}),
        cost: perKg > 0 ? grams * perKg / 1000 : null,
      });
    }
    const filamentMm = used.reduce((a, u) => a + u.mm, 0);
    const grams = st.totalGrams > 0 ? st.totalGrams : used.reduce((a, u) => a + u.grams, 0);
    const costs = used.filter((u) => u.cost !== null);
    const cost = st.totalCost > 0 ? st.totalCost : (costs.length ? costs.reduce((a, u) => a + u.cost, 0) : null);

    return {
      ok: true, lines: this.lines, moves: this.stored, truncated: this.truncated,
      bounds: this.bounds || [0, 0, 0, 0],
      layers: out,
      features,
      inks: used, inkChanges: this.toolChanges,
      filament_mm: filamentMm, grams, gramsAssumed: assumed && !(st.totalGrams > 0), cost,
      estimated_seconds: statedSeconds || movesSeconds,
      timeSource: statedSeconds ? 'file' : 'moves',
      modelSeconds: st.modelSeconds || 0,
      meta: { layerHeight: st.layerHeight || 0, nozzle: hotendsNozzle(st, used), hotends: hotendsUsed(st, used), process: st.process || '', printer: st.printer || '', slicer: this.slicer },
    };
  }
}

// The hotends a plate was sliced for, as Bambu Studio works them out before it sends a print
// (SelectMachine, s_get_slicing_extuder_nozzles): each used Ink's extruder from filament_map
// (1-based logical extruders), that extruder's nozzle_diameter and nozzle_volume_type, and the
// physical extruder it is on from physical_extruder_map (0 is the right one on the H2 printers).
// One entry per physical extruder; an empty list when the file does not say.
function hotendsUsed(st, used) {
  const sizes = st.nozzles || [];
  if (!sizes.length) return [];
  const slots = (used || []).filter((u) => u.mm > 0 || u.grams > 0).map((u) => u.slot);
  const fmap = st.filamentMap || [];
  const logicalOf = (slot) => {
    const e = fmap.length ? fmap[slot - 1] : 1;
    return Number.isInteger(e) && e >= 1 && e <= sizes.length ? e - 1 : 0;
  };
  const logical = new Set((slots.length ? slots : [1]).map(logicalOf));
  // The hardest Ink on each logical extruder (required_nozzle_HRC), for the nozzle hardness check.
  const hard = new Map();
  for (const slot of slots) {
    const need = (st.hrc || [])[slot - 1];
    if (!(need > 0 && need < 200)) continue;
    const l = logicalOf(slot);
    if (!hard.has(l) || hard.get(l).hrc < need) hard.set(l, { hrc: need, ink: (st.types || [])[slot - 1] || `Ink ${slot}` });
  }
  const out = [];
  for (const l of [...logical].sort()) {
    const map = st.physicalMap || [];
    const physical = Number.isInteger(map[l]) && map[l] >= 0 && map[l] <= 1 ? map[l] : (sizes.length === 1 ? 0 : l);
    const diameter = sizes[l] > 0 && sizes[l] < 2 ? Math.round(sizes[l] * 100) / 100 : null;
    const vt = (st.volumeTypes || [])[l];
    const flow = vt && vt !== 'Hybrid' ? (vt === 'TPU285' ? 'TPU 285' : vt) : null;
    if (!diameter) continue;
    const h = hard.get(l);
    const have = out.find((x) => x.extruder === physical);
    if (!have) out.push(h ? { extruder: physical, diameter, flow, hrc: h.hrc, ink: h.ink } : { extruder: physical, diameter, flow });
    else if (h && !(have.hrc >= h.hrc)) Object.assign(have, { hrc: h.hrc, ink: h.ink });
  }
  return out.sort((a, b) => a.extruder - b.extruder);
}
// The one size a plate needs from the printer's main (right) hotend, else the first used one.
function hotendsNozzle(st, used) {
  const list = hotendsUsed(st, used);
  const main = list.find((h) => h.extruder === 0) || list[0];
  return (main && main.diameter) || st.nozzle || 0;
}

// The letter words of one command: { X: 1.5, Y: 2, E: 0.03 }.
function words(code) {
  const out = {};
  const n = code.length;
  let i = 0;
  while (i < n) {
    const ch = code.charCodeAt(i);
    const upper = ch >= 97 && ch <= 122 ? ch - 32 : ch;
    if (upper >= 65 && upper <= 90) {
      let j = i + 1;
      while (j < n && code.charCodeAt(j) === 32) j += 1;
      let k = j;
      while (k < n) {
        const d = code.charCodeAt(k);
        if ((d >= 48 && d <= 57) || d === 46 || d === 45 || d === 43) k += 1; else break;
      }
      if (k > j) {
        const v = Number(code.slice(j, k));
        if (Number.isFinite(v)) out[String.fromCharCode(upper)] = v;
        i = k;
        continue;
      }
    }
    i += 1;
  }
  return out;
}

function finishOrFail(parser) {
  const res = parser.finish();
  if (!res.layers.length) return { ok: false, error: 'No printing moves were found in this file.' };
  return res;
}

function parseGcode(text, opts) {
  const parser = new GcodeParser(opts);
  let start = 0;
  const s = String(text);
  for (;;) {
    const nl = s.indexOf('\n', start);
    if (nl < 0) { if (start < s.length) parser.line(s.slice(start)); break; }
    parser.line(s.charCodeAt(nl - 1) === 13 ? s.slice(start, nl - 1) : s.slice(start, nl));
    start = nl + 1;
  }
  return finishOrFail(parser);
}

// Reads the file in pieces, so a large file never sits in memory as one string.
async function readGcodeFile(file, opts) {
  let stream;
  try {
    const parser = new GcodeParser(opts);
    const decoder = new StringDecoder('utf8');
    let rest = '';
    stream = fs.createReadStream(file, { highWaterMark: 1 << 20 });
    for await (const chunk of stream) {
      opts?.onChunk?.(chunk);
      const text = rest + decoder.write(chunk);
      let start = 0;
      for (;;) {
        const nl = text.indexOf('\n', start);
        if (nl < 0) break;
        parser.line(text.charCodeAt(nl - 1) === 13 ? text.slice(start, nl - 1) : text.slice(start, nl));
        start = nl + 1;
      }
      rest = text.slice(start);
      // A line this long is not G-code.
      if (rest.length > 1 << 20) return { ok: false, error: 'This file does not look like G-code.' };
    }
    rest += decoder.end();
    if (rest) parser.line(rest);
    return finishOrFail(parser);
  } catch (err) {
    return { ok: false, error: `The file could not be read: ${err.message}` };
  } finally {
    if (stream) stream.destroy();
  }
}

module.exports = { GcodeParser, parseGcode, readGcodeFile, parseDuration, words, hotendsUsed, MAX_MOVES, TRAVEL };
