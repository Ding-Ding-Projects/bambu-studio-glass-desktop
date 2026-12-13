// Drawing on pictures: the shared drawing core, saving exports, and how the page is wired in.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const D = require('../ui/draw-core.js');
const { safeName, payload, registerDrawIpc } = require('../draw.cjs');

const ROOT = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

test('the app draws with the same core as the website', () => {
  const strip = (s) => s.split('\n').filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l) && !/BSG_DRAW|BsgDraw/.test(l)).join('\n');
  assert.strictEqual(strip(read('app/ui/draw-core.js')), strip(read('site/src/draw-core.js')));
});

test('seven pens, four shapes and an eraser, each on its own key', () => {
  assert.strictEqual(D.PENS.length, 12);
  assert.strictEqual(D.PENS.filter((p) => p.shape).length, 4);
  assert.strictEqual(new Set(D.PENS.map((p) => p.key.toLowerCase())).size, 12);
  assert.ok(D.PEN.eraser);
});

test('Shift lock straightens a stroke to a 15 degree step', () => {
  const [a, b] = D.straighten([[0, 0], [5, 3], [100, 2]]);
  assert.deepStrictEqual(a, [0, 0]);
  assert.ok(Math.abs(b[1]) < 1e-9 && Math.abs(b[0] - Math.hypot(100, 2)) < 1e-9);
});

test('the eraser takes only the part it touches and names the cut-off piece', () => {
  const s = { id: 1, pen: 'ballpoint', color: '#000', width: 2, opacity: 1, label: 'Ballpoint 1', pts: [[0, 0], [10, 0], [20, 0], [30, 0], [40, 0]] };
  let n = 1;
  const out = D.erase([s], 20, 0, 3, () => ++n);
  assert.strictEqual(out.length, 2);
  assert.deepStrictEqual(out.map((x) => x.label), ['Ballpoint 1', 'Ballpoint 1, piece 2']);
});

test('the SVG export keeps highlighters under the other strokes', () => {
  const hi = { id: 2, pen: 'highlighter', color: '#ffe14d', width: 6, opacity: 1, label: 'Band', pts: [[0, 0], [10, 0]] };
  const pen = { id: 1, pen: 'ballpoint', color: '#ff5a5f', width: 2, opacity: 1, label: 'Line', pts: [[0, 5], [10, 5]] };
  const svg = D.toSvg([pen, hi], 100, 50, null, '#f3f4f9');
  assert.ok(svg.indexOf('data-label="Band"') < svg.indexOf('data-label="Line"'));
  assert.match(svg, /^<svg xmlns/);
});

test('saving checks what it is given and keeps file names safe', () => {
  assert.strictEqual(safeName('Plate view annotated', 'png'), 'Plate view annotated.png');
  assert.strictEqual(safeName('a/b:c*?', 'svg'), 'a b c.svg');
  assert.strictEqual(safeName('', 'svg'), 'Drawing.svg');
  assert.strictEqual(payload('svg', '<svg></svg>').ext, 'svg');
  assert.throws(() => payload('svg', '<html>'), /could not be saved as SVG/);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]);
  assert.strictEqual(payload('png', png).bytes.length, 8);
  assert.throws(() => payload('png', new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])), /could not be saved as PNG/);
  assert.throws(() => payload('gif', 'x'), /SVG or PNG/);
});

test('a cancelled save writes nothing; a chosen file gets exactly the bytes', async () => {
  const handlers = {};
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'bsg-draw-'));
  let answer = { canceled: true };
  registerDrawIpc({ ipcMain: { handle: (k, f) => { handlers[k] = f; } }, dialog: { showSaveDialog: async () => answer }, getWin: () => null });
  assert.deepStrictEqual(await handlers['draw:save'](null, { kind: 'svg', name: 'x', data: '<svg/>' }), { saved: false });
  answer = { canceled: false, filePath: path.join(dir, 'out.svg') };
  const r = await handlers['draw:save'](null, { kind: 'svg', name: 'x', data: '<svg/>' });
  assert.strictEqual(r.saved, true);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'out.svg'), 'utf8'), '<svg/>');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the Draw page is wired in', () => {
  assert.match(read('app/ui/shell.js'), /'draw'[,\]]/);
  assert.match(read('app/ui/workspacetabs.js'), /draw: '/);
  const html = read('app/ui/index.html');
  assert.ok(html.indexOf('draw-core.js') < html.indexOf('"draw.js"'));
  assert.match(html, /id="ws-draw"/);
  assert.match(read('app/main.cjs'), /registerDrawIpc\(/);
  assert.match(read('app/preload.cjs'), /draw:save/);
  assert.match(read('app/ui/draw.js'), /confirmTwoKey\(/);
});
