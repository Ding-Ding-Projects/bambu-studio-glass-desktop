'use strict';
// Writes a small 3MF project the way Bambu Studio lays one out, for tests and for the pictures of the
// Project screen. The models in it are tiny; the pictures are drawn here, not taken from anywhere.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const zlib = require('node:zlib');
const { crc32 } = require('../cloud/unzip.cjs');

// A zip writer: deflated entries (or stored, with { store: true }).
function zip(entries) {
  const parts = [];
  const dir = [];
  let at = 0;
  for (const [name, data, opts = {}] of entries) {
    const raw = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
    const body = opts.store ? raw : zlib.deflateRawSync(raw);
    const n = Buffer.from(name, 'utf8');
    const crc = opts.badCrc ? 1 : crc32(raw);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(opts.store ? 0 : 8, 8);
    head.writeUInt32LE(crc, 14); head.writeUInt32LE(body.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(opts.store ? 0 : 8, 10);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(head, n, body); dir.push(c, n);
    at += 30 + n.length + body.length;
  }
  const d = Buffer.concat(dir);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(d.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, d, end]);
}

// A PNG from a function that gives the colour of each pixel.
function png(w, h, pixel) {
  const rows = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b, a = 255] = pixel(x, y);
    const i = y * (w * 4 + 1) + 1 + x * 4;
    rows[i] = r; rows[i + 1] = g; rows[i + 2] = b; rows[i + 3] = a;
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
// A plate seen from above: a dark bed with a grid and a few rounded parts in the Ink's colour.
function platePicture(colour, parts, size = 256) {
  const [r, g, b] = hex(colour);
  return png(size, size, (x, y) => {
    const u = x / size, v = y / size;
    for (const [cx, cy, rx, ry] of parts) {
      const dx = Math.abs(u - cx) - rx + 0.03, dy = Math.abs(v - cy) - ry + 0.03;
      const d = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - 0.03;
      if (d < 0) { const lit = 1 - 0.45 * (v - cy + ry) / (2 * ry) - 0.15 * (u - cx + rx) / (2 * rx); return [r * lit, g * lit, b * lit]; }
      if (d < 0.012) return [r * 0.35, g * 0.35, b * 0.35];
    }
    const edge = u < 0.05 || u > 0.95 || v < 0.05 || v > 0.95;
    if (edge) return [14, 16, 24, 0];
    const line = (Math.round(u * size) % 23 === 0) || (Math.round(v * size) % 23 === 0);
    return line ? [58, 64, 84] : [30, 34, 46];
  });
}
// A photograph stand-in: soft diagonal bands of colour.
function photo(a, b, size = 320) {
  const [r1, g1, b1] = hex(a), [r2, g2, b2] = hex(b);
  return png(size, Math.round(size * 0.66), (x, y) => {
    const t = Math.min(1, Math.max(0, (x + y * 0.8) / (size * 1.5) + 0.12 * Math.sin((x - y) / 24)));
    return [r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t];
  });
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const SAMPLE = {
  title: 'Hinge bracket set',
  designer: 'Workshop notes',
  description: '<p>A wall bracket with two printed hinges and pins.</p><p>Prints without supports on the textured plate, and the hinges print in place.</p>',
  license: 'CC BY-SA 4.0',
  printer: 'Bambu Lab X1 Carbon 0.4 nozzle',
  process: '0.20mm Standard @BBL X1C',
  layerHeight: '0.2',
  inks: [{ type: 'PLA', colour: '#00AE42', name: 'Bambu PLA Basic @BBL X1C' }, { type: 'PLA', colour: '#F4F4F4', name: 'Bambu PLA Basic @BBL X1C' }, { type: 'PETG', colour: '#2B2B2B', name: 'Bambu PETG HF @BBL X1C' }],
  objects: ['Bracket body', 'Hinge leaf', 'Hinge pin', 'Wall spacer'],
  plates: [
    { name: 'Brackets', objects: [0, 0], seconds: 6720, grams: 58.2, ink: 0, parts: [[0.32, 0.5, 0.16, 0.26], [0.68, 0.5, 0.16, 0.26]] },
    { name: 'Hinge leaves', objects: [1, 1, 1, 1], seconds: 7500, grams: 38.4, ink: 0, parts: [[0.3, 0.32, 0.14, 0.12], [0.7, 0.32, 0.14, 0.12], [0.3, 0.68, 0.14, 0.12], [0.7, 0.68, 0.14, 0.12]] },
    { name: 'Hinge pins', objects: [2, 2, 2, 2, 2, 2], seconds: 2460, grams: 9.1, ink: 1, parts: [[0.2, 0.5, 0.04, 0.3], [0.32, 0.5, 0.04, 0.3], [0.44, 0.5, 0.04, 0.3], [0.56, 0.5, 0.04, 0.3], [0.68, 0.5, 0.04, 0.3], [0.8, 0.5, 0.04, 0.3]] },
    { name: '', objects: [3, 3, 3, 3], seconds: null, grams: null, ink: 2, parts: [[0.3, 0.3, 0.1, 0.1], [0.7, 0.3, 0.1, 0.1], [0.3, 0.7, 0.1, 0.1], [0.7, 0.7, 0.1, 0.1]] },
  ],
  files: [
    ['Model Pictures/printed-set.png', () => photo('#1FA84F', '#0AA6A6')],
    ['Model Pictures/mounted-on-wall.png', () => photo('#6C5CE7', '#0AA6A6')],
    ['Assembly Guide/assembly-guide.txt', () => 'Press the pins in from the top.\nNo glue is needed.\n'],
    ['Others/hardware-list.csv', () => 'Part,Count\nM4 x 30 screw,4\nWall plug,4\n'],
  ],
};

function projectEntries(p = SAMPLE) {
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
 <metadata name="Application">BambuStudio-01.10.01.50</metadata>
 <metadata name="BambuStudio:3mfVersion">1</metadata>
 <metadata name="CreationDate">2026-11-02</metadata>
 <metadata name="Description">${esc(p.description || '')}</metadata>
 <metadata name="Designer">${esc(p.designer || '')}</metadata>
 <metadata name="License">${esc(p.license || '')}</metadata>
 <metadata name="ModificationDate">2026-12-01</metadata>
 <metadata name="Title">${esc(p.title || '')}</metadata>
 <resources>
${p.objects.map((_, i) => `  <object id="${i + 2}" type="model"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/><vertex x="0" y="10" z="0"/><vertex x="0" y="0" z="10"/></vertices><triangles><triangle v1="0" v2="2" v3="1"/><triangle v1="0" v2="1" v3="3"/><triangle v1="1" v2="2" v3="3"/><triangle v1="2" v2="0" v3="3"/></triangles></mesh></object>`).join('\n')}
 </resources>
 <build>
${p.objects.map((_, i) => `  <item objectid="${i + 2}" printable="1"/>`).join('\n')}
 </build>
</model>
`;
  let id = 100;
  const modelSettings = `<?xml version="1.0" encoding="UTF-8"?>
<config>
${p.objects.map((name, i) => `  <object id="${i + 2}">\n    <metadata key="name" value="${esc(name)}"/>\n    <metadata key="extruder" value="1"/>\n    <part id="1" subtype="normal_part">\n      <metadata key="name" value="${esc(name)}"/>\n    </part>\n  </object>`).join('\n')}
${p.plates.map((pl, i) => `  <plate>\n    <metadata key="plater_id" value="${i + 1}"/>\n    <metadata key="plater_name" value="${esc(pl.name)}"/>\n    <metadata key="locked" value="false"/>\n    <metadata key="thumbnail_file" value="Metadata/plate_${i + 1}.png"/>\n${pl.objects.map((o, k) => `    <model_instance>\n      <metadata key="object_id" value="${o + 2}"/>\n      <metadata key="instance_id" value="${k}"/>\n      <metadata key="identify_id" value="${id++}"/>\n    </model_instance>`).join('\n')}\n  </plate>`).join('\n')}
</config>
`;
  const sliceInfo = `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <header>
    <header_item key="X-BBL-Client-Type" value="slicer"/>
    <header_item key="X-BBL-Client-Version" value="01.10.01.50"/>
  </header>
${p.plates.map((pl, i) => (pl.seconds === null ? '' : `  <plate>\n    <metadata key="index" value="${i + 1}"/>\n    <metadata key="prediction" value="${pl.seconds}"/>\n    <metadata key="weight" value="${pl.grams}"/>\n    <metadata key="support_used" value="false"/>\n    <filament id="${pl.ink + 1}" type="${esc(p.inks[pl.ink].type)}" color="${p.inks[pl.ink].colour}" used_m="${(pl.grams / 2.98).toFixed(2)}" used_g="${pl.grams}" />\n  </plate>`)).filter(Boolean).join('\n')}
</config>
`;
  const settings = JSON.stringify({
    printer_settings_id: p.printer, print_settings_id: p.process, layer_height: p.layerHeight,
    filament_settings_id: p.inks.map((k) => k.name), filament_type: p.inks.map((k) => k.type), filament_colour: p.inks.map((k) => k.colour),
  }, null, 4);
  return [
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="png" ContentType="image/png"/></Types>\n'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>\n'],
    ['3D/3dmodel.model', model],
    ['Metadata/model_settings.config', modelSettings],
    ['Metadata/slice_info.config', sliceInfo],
    ['Metadata/project_settings.config', settings],
    ...p.plates.map((pl, i) => [`Metadata/plate_${i + 1}.png`, platePicture(p.inks[pl.ink].colour, pl.parts), { store: true }]),
    ...p.plates.map((pl, i) => (pl.seconds === null ? null : [`Metadata/plate_${i + 1}.gcode`, `; plate ${i + 1}\nG28\n`])).filter(Boolean),
    ...(p.files || []).map(([name, make]) => [`Auxiliaries/${name}`, make()]),
  ];
}

function makeProject(file, p) {
  fs.writeFileSync(file, zip(projectEntries(p)));
  return file;
}

module.exports = { zip, png, makeProject, projectEntries, SAMPLE };
