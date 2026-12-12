// SPDX-License-Identifier: AGPL-3.0-only
// Exercise the Prepare controller with synthetic rays and generated triangles, without a display.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const fs = require('node:fs');
const P = require('../ui/lib/plate.js');
const source = (name) => fs.readFileSync(path.join(__dirname, '../ui', name + '.js'), 'utf8');
const noop = () => {};
function workspace() {
  const nodes = new Map();
  const el = (_, props = {}) => ({
    ...props, style: {}, dataset: {}, value: '', firstElementChild: { style: {} }, lastElementChild: {},
    querySelector: () => null, closest: () => null, setAttribute: noop, getAttribute: (name) => props[name],
    classList: { add: noop, toggle: noop }, addEventListener: noop, after: noop, append: noop, replaceChildren: noop,
  });
  const document = { querySelector: el, addEventListener: noop, getElementById(id) {
    if (!nodes.has(id)) nodes.set(id, el());
    return nodes.get(id);
  } };
  const viewer = {
    setPlates(plates) { this.plates = plates; }, setObjects(objects) { this.objects = objects; },
    setBed: noop, resetView: noop, camera: () => ({ dist: 480 }), restoreCamera(c) { this.saved = c; },
  };
  const ui = { plateViewer: viewer, addCommand: noop, problems: { report: noop, resolve: noop },
    preparePanel: { inks: () => [{ slot: 1, colour: '#006655' }], setObjects: noop } };
  const window = {
    bsgUi: ui, BsgPlate: P, BsgCut: require('../ui/lib/cut.js'), BsgPaint: require('../ui/lib/paint.js'),
    BsgText: require('../ui/lib/text.js'), Kit: { el, icon: el, dropdown: noop, toast: noop },
    BsgPlateControls: { overlays(_canvas, commands) { ui.commands = commands; } },
  };
  vm.runInNewContext(source('plate'), { window, document, structuredClone });
  ui.plate.setBed({ width: 330, depth: 320, model: 'H2C' });
  return { plate: ui.plate, viewer, command: (id, key) => ui.commands(id).find((c) => c.key === key) };
}
const triangle = { name: 'Sample', path: 'sample.stl', positions: [0,0,0, 4,0,0, 0,4,2], indices: [0,1,2] };
const ray = (x, y) => ({ origin: [x,y,500], dir: [0,0,-1] });

test('all 36 plates render simultaneously and their local coordinates survive a switch', () => {
  const { plate, viewer } = workspace();
  plate.importProject(Array.from({ length: 36 }, (_, i) => ({
    name: 'Build ' + i, index: i + 1, objects: [{ ...triangle, x: 40 + i, y: 90 }],
  })), 36, false);
  assert.equal(viewer.objects.length, 36);
  assert.equal(plate.number(), 36);
  assert.equal(plate.addPlate(), null);
  assert.equal(viewer.objects[35].matrix[12], 1980 + 75);
  assert.equal(viewer.objects[35].matrix[13], -1920 + 90);
  assert.equal(plate.layout().items[0].x, 75);
  assert.equal(plate.layout().plateSettings.name, 'Build 35');
  viewer.hooks.click(ray(43, 90));
  assert.equal(plate.number(), 1);
  assert.equal(plate.layout().items[0].x, 40);
});

test('dragging across plates, undo, redo, lock, removal and tab restoration preserve the project', () => {
  const { plate, viewer, command } = workspace();
  plate.load(triangle);
  plate.addPlate();
  assert.equal(viewer.hooks.down(ray(165, 160)), true);
  viewer.hooks.move(ray(396 + 105, 99));
  viewer.hooks.up(ray(396 + 105, 99));
  assert.equal(plate.number(), 2);
  assert.equal(plate.layout().items[0].x, 105);
  assert.equal(plate.layout().items[0].y, 99);
  plate.undo();
  assert.equal(plate.number(), 1);
  assert.equal(plate.layout().items[0].x, 165);
  plate.redo();
  command(2, 'lock').run();
  plate.remove();
  plate.duplicate();
  plate.moveTo(1);
  assert.equal(plate.count(), 1);
  assert.equal(viewer.hooks.down(ray(501, 99)), false);
  assert.equal(command(2, 'delete').disabled, true);
  assert.equal(command(1, 'group').disabled, false);
  const saved = plate.snapshotProject();
  plate.restoreProject(null);
  assert.equal(plate.total(), 0);
  assert.equal(plate.plateCount(), 1);
  plate.restoreProject(saved);
  assert.equal(viewer.saved.dist, 480);
  assert.equal(plate.layout().plateSettings.locked, true);
  plate.undo();
  assert.equal(plate.layout().plateSettings.locked, false);
  command(2, 'delete').run();
  assert.equal(plate.plateCount(), 1);
  assert.equal(plate.total(), 0);
  plate.undo();
  assert.equal(plate.total(), 1);
  assert.equal(plate.plateCount(), 2);
  assert.equal(plate.layout().items[0].x, 105);
});

test('a locked destination and a cancelled gesture roll the drag back', () => {
  const { plate, viewer, command } = workspace();
  plate.load(triangle);
  plate.addPlate();
  command(2, 'lock').run();
  viewer.hooks.down(ray(165, 160));
  viewer.hooks.move(ray(410, 90));
  viewer.hooks.up(ray(410, 90));
  assert.equal(plate.number(), 1);
  assert.equal(plate.layout().items[0].x, 165);
  viewer.hooks.down(ray(165, 160));
  viewer.hooks.move(ray(23, 90));
  viewer.hooks.cancel();
  assert.equal(plate.layout().items[0].x, 165);
  plate.setBed(256);
  assert.equal(command(1, 'group').disabled, true);
  assert.equal(plate.layout().items[0].y, 128);
});
