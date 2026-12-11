// Writes a small sample model (a twisted, tapered vase shape) for the pictures.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs');

function sampleStl(file, { sides = 48, rings = 40, height = 90, radius = 34 } = {}) {
  const ring = (k) => {
    const t = k / rings;
    const r = radius * (0.62 + 0.38 * Math.sin(Math.PI * (0.15 + 0.8 * t))) * (1 + 0.08 * Math.cos(6 * 2 * Math.PI * 0));
    const twist = t * 1.4;
    const pts = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * 2 * Math.PI + twist;
      const lobes = 1 + 0.1 * Math.cos(6 * (a - twist * 2));
      pts.push([128 + r * lobes * Math.cos(a), 128 + r * lobes * Math.sin(a), t * height]);
    }
    return pts;
  };
  const tris = [];
  const all = Array.from({ length: rings + 1 }, (_, k) => ring(k));
  for (let k = 0; k < rings; k++) for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    tris.push([all[k][i], all[k][j], all[k + 1][j]], [all[k][i], all[k + 1][j], all[k + 1][i]]);
  }
  const bottom = [128, 128, 0], top = [128, 128, height];
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    tris.push([bottom, all[0][j], all[0][i]], [top, all[rings][i], all[rings][j]]);
  }
  const v = (p) => `vertex ${p[0].toFixed(4)} ${p[1].toFixed(4)} ${p[2].toFixed(4)}`;
  const body = tris.map((t) => `facet normal 0 0 0\nouter loop\n${v(t[0])}\n${v(t[1])}\n${v(t[2])}\nendloop\nendfacet`).join('\n');
  fs.writeFileSync(file, `solid sample\n${body}\nendsolid sample\n`);
  return file;
}

module.exports = { sampleStl };
