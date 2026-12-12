// Writes a small sample G-code file the way Bambu Studio writes one: marked layers, line
// types, line widths, arcs, fan and temperature changes, two Ink slots and the totals in
// the header. Used by the tests and by the picture runner. It is not sent to a printer.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const fs = require('node:fs');

const AREA = Math.PI * (1.75 / 2) ** 2;
const f3 = (v) => Number(v).toFixed(3).replace(/\.?0+$/, '') || '0';
const f5 = (v) => Number(v).toFixed(5);

function makeGcode(opts = {}) {
  const layers = opts.layers || 30;
  const height = 0.2;
  const out = [];
  let x = 0, y = 0, tool = 0, feed = 0;
  const used = [0, 0];
  let seconds = 0;
  const emit = (line) => out.push(line);
  const setFeed = (mmPerS) => { const f = Math.round(mmPerS * 60); const text = f !== feed ? ` F${f}` : ''; feed = f; return text; };
  const travel = (nx, ny) => {
    const len = Math.hypot(nx - x, ny - y);
    if (len < 1e-6) return;
    seconds += len / 500;
    emit(`G1 X${f3(nx)} Y${f3(ny)}${setFeed(500)}`);
    x = nx; y = ny;
  };
  const line = (nx, ny, width, speed) => {
    const len = Math.hypot(nx - x, ny - y);
    const e = len * width * height / AREA;
    used[tool] += e; seconds += len / speed;
    emit(`G1 X${f3(nx)} Y${f3(ny)} E${f5(e)}${setFeed(speed)}`);
    x = nx; y = ny;
  };
  // A quarter or half circle, written as one arc move.
  const arc = (nx, ny, cx, cy, width, speed, clockwise = false) => {
    const r = Math.hypot(x - cx, y - cy);
    let sweep = Math.atan2(ny - cy, nx - cx) - Math.atan2(y - cy, x - cx);
    if (clockwise) { if (sweep >= 0) sweep -= Math.PI * 2; } else if (sweep <= 0) sweep += Math.PI * 2;
    const len = Math.abs(sweep) * r;
    const e = len * width * height / AREA;
    used[tool] += e; seconds += len / speed;
    emit(`${clockwise ? 'G2' : 'G3'} X${f3(nx)} Y${f3(ny)} I${f3(cx - x)} J${f3(cy - y)} E${f5(e)}${setFeed(speed)}`);
    x = nx; y = ny;
  };
  const feature = (name, width) => { emit(`; FEATURE: ${name}`); emit(`; LINE_WIDTH: ${width}`); };
  const roundedRect = (x0, y0, x1, y1, r, width, speed) => {
    travel(x0 + r, y0);
    line(x1 - r, y0, width, speed); arc(x1, y0 + r, x1 - r, y0 + r, width, speed);
    line(x1, y1 - r, width, speed); arc(x1 - r, y1, x1 - r, y1 - r, width, speed);
    line(x0 + r, y1, width, speed); arc(x0, y1 - r, x0 + r, y1 - r, width, speed);
    line(x0, y0 + r, width, speed); arc(x0 + r, y0, x0 + r, y0 + r, width, speed);
  };
  const circle = (cx, cy, r, width, speed) => {
    travel(cx + r, cy);
    arc(cx - r, cy, cx, cy, width, speed); arc(cx + r, cy, cx, cy, width, speed);
  };
  const hatch = (x0, y0, x1, y1, gap, alongX, width, speed) => {
    let flip = false;
    if (alongX) {
      for (let v = y0; v <= y1 + 1e-6; v += gap) { travel(flip ? x1 : x0, v); line(flip ? x0 : x1, v, width, speed); flip = !flip; }
    } else {
      for (let v = x0; v <= x1 + 1e-6; v += gap) { travel(v, flip ? y1 : y0); line(v, flip ? y0 : y1, width, speed); flip = !flip; }
    }
  };
  const swap = (t) => {
    if (t === tool) return;
    emit('G1 E-.8 F1800'); emit(`T${t}`); emit('G1 E.8 F1800'); feed = 1800; seconds += 9;
    tool = t;
  };

  emit('M73 P0 R0'); emit('G90'); emit('M83'); emit('M140 S55'); emit('M109 S220'); emit('G28'); emit('M106 P1 S0');
  // The purge line a printer draws before the first layer.
  emit('G1 X18 Y1 Z0.8 F18000'); x = 18; y = 1; feed = 18000;
  emit('G1 X120 E12 F1200'); used[0] += 12; seconds += 102 / 20; x = 120; feed = 1200;

  const box = [98, 108, 158, 148];
  const pin = { x: 178, y: 128, r: 9 };
  for (let n = 1; n <= layers; n++) {
    const z = n * height, first = n === 1;
    const slow = (v) => (first ? Math.min(v, 50) : v);
    emit('; CHANGE_LAYER'); emit(`; Z_HEIGHT: ${f3(z)}`); emit(`; LAYER_HEIGHT: ${height}`);
    emit('G1 E-.8 F1800'); emit(`G1 Z${f3(z + 0.4)} F30000`); feed = 30000;
    if (n === 2) { emit('M106 P1 S153'); emit('M104 S215'); }
    if (n === 4) emit('M106 P1 S255');
    travel(box[0] + 4, box[1]);
    emit(`G1 Z${f3(z)}`); emit('G1 E.8 F1800'); feed = 1800;
    swap(0);
    const wall = first ? 0.5 : 0.42;
    feature('Inner wall', 0.45);
    roundedRect(box[0] + 0.45, box[1] + 0.45, box[2] - 0.45, box[3] - 0.45, 3.55, 0.45, slow(200));
    feature('Outer wall', wall);
    roundedRect(box[0], box[1], box[2], box[3], 4, wall, slow(120));
    const inner = [box[0] + 1.2, box[1] + 1.2, box[2] - 1.2, box[3] - 1.2];
    if (n <= 3) { feature('Bottom surface', 0.5); hatch(...inner, 0.9, n % 2 === 0, 0.5, 50); }
    else if (n > layers - 3) { feature('Top surface', 0.42); hatch(...inner, 0.8, n % 2 === 0, 0.42, 150); }
    else if (n === Math.ceil(layers / 2)) { feature('Bridge', 0.4); hatch(inner[0], inner[1], inner[2], inner[1] + 8, 0.8, true, 0.4, 50); feature('Sparse infill', 0.45); hatch(inner[0], inner[1] + 10, inner[2], inner[3], 5, n % 2 === 0, 0.45, 270); }
    else { feature('Sparse infill', 0.45); hatch(...inner, 5, n % 2 === 0, 0.45, 270); }
    if (n <= 8) { feature('Support', 0.42); hatch(box[0], box[3] + 6, box[2], box[3] + 14, 2.5, true, 0.42, slow(150)); }
    // The pin is printed in the second Ink for the top third of the print.
    const second = n > Math.floor(layers * 2 / 3);
    if (second) {
      swap(1);
      feature('Prime tower', 0.5);
      roundedRect(208, 118, 222, 138, 2, 0.5, 90);
    }
    feature('Inner wall', 0.45); circle(pin.x, pin.y, pin.r - 0.45, 0.45, slow(200));
    feature('Outer wall', wall); circle(pin.x, pin.y, pin.r, wall, slow(120));
    if (n <= 3 || n > layers - 3) { feature(n <= 3 ? 'Bottom surface' : 'Top surface', 0.45); hatch(pin.x - 5.5, pin.y - 5.5, pin.x + 5.5, pin.y + 5.5, 0.9, n % 2 === 0, 0.45, first ? 50 : 150); }
  }
  emit('G1 E-.8 F1800'); emit('M104 S0'); emit('M140 S0'); emit('M106 P1 S0'); emit('M84');

  const grams = used.map((mm) => mm * AREA * 1.26 / 1000);
  const total = Math.round(seconds * 1.32 + 420);
  const clock = (s) => `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m ${s % 60}s`.replace(/^0h /, '');
  const header = [
    '; HEADER_BLOCK_START',
    '; BambuStudio 02.00.00.95',
    `; model printing time: ${clock(total - 420)}; total estimated time: ${clock(total)}`,
    `; total layer number: ${layers}`,
    `; total filament length [mm] : ${used.map((v) => v.toFixed(2)).join(',')}`,
    `; total filament weight [g] : ${grams.map((v) => v.toFixed(2)).join(',')}`,
    '; filament_density: 1.26,1.26',
    '; filament_diameter: 1.75,1.75',
    '; max_z_height: ' + f3(layers * height),
    '; HEADER_BLOCK_END',
    '',
    '; CONFIG_BLOCK_START',
    '; filament_colour = #2E9E5B;#D9D9DE',
    '; filament_cost = 24.99,24.99',
    '; filament_settings_id = "Bambu PLA Basic @BBL X1C";"Bambu PLA Basic @BBL X1C"',
    '; filament_type = PLA;PLA',
    '; layer_height = 0.2',
    '; nozzle_diameter = 0.4',
    '; print_settings_id = 0.20mm Standard @BBL X1C',
    '; printer_model = Bambu Lab X1 Carbon',
    '; CONFIG_BLOCK_END',
    '',
  ];
  return { text: header.concat(out).join('\n') + '\n', layers, used, grams, seconds: total };
}

function writeGcode(file, opts) {
  const made = makeGcode(opts);
  fs.writeFileSync(file, made.text);
  return file;
}

module.exports = { makeGcode, writeGcode };

if (require.main === module) {
  const file = process.argv[2];
  if (!file) { console.error('Give the path of the file to write.'); process.exit(1); }
  writeGcode(file);
  console.log(file);
}
