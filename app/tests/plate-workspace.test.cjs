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
  const document = { querySelector: el, querySelectorAll: () => [{ getClientRects: () => document.modal ? [{}] : [] }],
    addEventListener(type, listener) { this[type] = listener; }, getElementById(id) {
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
  return { plate: ui.plate, viewer, document, command: (id, key) => ui.commands(id).find((c) => c.key === key) };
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

test('hidden terms do not block shortcuts, but visible dialogs and editable controls isolate the scene', () => {
  const { plate, document } = workspace();
  plate.load(triangle);
  plate.duplicate();
  const press = (key, target) => {
    let handled = false;
    document.keydown({ key, ctrlKey: key === 'z', target, preventDefault() { handled = true; } });
    return handled;
  };
  for (const key of ['z', 's', 'a', 'Delete']) {
    document.modal = true;
    assert.equal(press(key), false);
    document.modal = false;
    for (const selector of ['input', 'textarea', 'select', '[contenteditable]', '[role=textbox]']) {
      assert.equal(press(key, { closest: (query) => query.split(', ').includes(selector) }), false, selector);
    }
    assert.equal(plate.count(), 2);
    assert.equal(plate.snapshotProject().tool, null);
  }
  assert.ok(press('z'));
  assert.equal(plate.count(), 1);
  assert.ok(press('s'));
  assert.equal(plate.snapshotProject().tool, 'scale');
  assert.ok(press('a'));
  assert.ok(press('Delete'));
  assert.equal(plate.count(), 0);
});

test('sequential imports replace the entire grid once and undo to the prior plate identity', () => {
  const { plate, viewer } = workspace();
  const project = (name, count) => Array.from({ length: count }, (_, i) => ({
    name: name + i, index: i + 1, objects: i ? [{ ...triangle, name, x: 44, y: 50, path: name + '.stl' }] : [],
    settings: { inkGrouping: [2], bedType: 'Cool Plate' },
  }));
  plate.importProject(project('First', 4), 4, false);
  plate.importProject(project('Second', 2), 2, false);
  assert.equal(plate.plateCount(), 2);
  assert.equal(viewer.objects.length, 1);
  assert.equal(plate.layout().path, 'Second.stl');
  plate.undo();
  assert.equal(plate.plateCount(), 4);
  assert.equal(plate.number(), 4);
  assert.equal(plate.layout().plateSettings.name, 'First3');
  assert.equal(plate.layout().path, 'First.stl');
  plate.redo();
  assert.equal(plate.layout().plateSettings.name, 'Second1');
  plate.addPlate();
  assert.equal(plate.layout().plateSettings.name, '');
});

test('all six side controls, rename, focus and plate settings have Cantonese wording', () => {
  const wording = require('../ui/lib/wording.js');
  const { words } = wording.load(require('../ui/i18n/yue-HK.json'));
  const { command } = workspace();
  const labels = ['delete', 'orient', 'arrange', 'lock', 'custom', 'group'].map((key) => command(1, key).label);
  labels.push('Rename plate 36', 'Focus plate 36', 'Unlock plate 36', 'Plate name', 'Bed type', 'First layer Ink order',
    'Print sequence', 'Spiral vase', 'Other layers · one range per line', 'Actions for plate 3', 'Fit all plates (Home)');
  for (const label of labels) assert.ok(wording.yueOf(words, label), label);
});

test('WebGL camera projects the bed grid inside narrow and wide views and ray picking reverses it', () => {
  const window = { BsgPlate: P, devicePixelRatio: 1.5 };
  const gl = new Proxy({ getShaderParameter: () => true }, { get: (obj, key) => obj[key] || noop });
  const canvas = { addEventListener: noop, getContext: () => gl, clientWidth: 900, clientHeight: 700,
    getBoundingClientRect() { return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight }; } };
  const document = { body: { dataset: { theme: 'light' } } };
  vm.runInNewContext(source('viewer'), { window, document, ResizeObserver: class { observe() {} } });
  const viewer = new window.PlateViewer(canvas);
  const bed = P.bedGeometry(330);
  viewer.setBed(bed);
  for (const count of [1, 4, 10, 36]) for (const [w,h] of [[320, 500], [360, 470], [360, 680], [980, 570], [1440, 790]]) {
    canvas.dataset = { stageLayout: w < 630 ? 'narrow' : w < 1190 ? 'compact' : 'wide' };
    canvas.clientWidth = w;
    canvas.clientHeight = h;
    const plates = Array.from({ length: count }, (_, i) => ({ id: i + 1, active: !i, origin: P.plateOrigin(i, count, bed), height: i === 1 ? 260 : 10 }));
    viewer.setPlates(plates);
    viewer.resetView();
    for (const { origin: [x,y], height } of plates) {
      for (const [u,v,z] of [[x,y,0],[x + 330,y + 320,height]]) {
        const [px,py] = viewer.project(u,v,z);
        assert.ok(px > 0 && px < w && py > 0 && py < h);
        if (count === 4 && w === 360) {
          assert.ok(py >= 165 && py <= h - 165, '2 × 2 grid leaves room for both touch toolbars and the action rows');
          assert.ok(px > 8 && px < w - 8);
        }
        const world = P.hitPlane(viewer.rayAt(px, py), z);
        assert.ok(Math.hypot(world[0] - u, world[1] - v) < .01);
      }
    }
    const distance = viewer.dist;
    viewer.fit(count);
    if (count > 1) assert.ok(viewer.dist < distance);
    const camera = viewer.camera();
    viewer.resetView();
    viewer.restoreCamera(camera);
    assert.equal(viewer.focused, count);
  }
});

test('per-plate Ink grouping checks the selected nozzle and cannot change other plates', () => {
  const { plate } = workspace();
  plate.setBed({ model: 'H2C', width: 330, depth: 320, maxHeight: 325,
    toolAreas: [{ x: 0, y: 0, width: 325, height: 320, maxHeight: 320 }, { x: 25, y: 0, width: 305, height: 320, maxHeight: 325 }] });
  plate.importProject([1,2].map((nozzle) => ({
    index: nozzle, name: 'Plate ' + nozzle, settings: { inkGrouping: [nozzle] }, objects: [{ ...triangle, x: 10, y: 100 }],
  })), 1, false);
  assert.equal(plate.layout().invalid.length, 0);
  plate.showPlate(2);
  assert.equal(plate.layout().invalid.length, 1);
  plate.arrange();
  assert.equal(plate.layout().invalid.length, 0);
  plate.showPlate(1);
  assert.equal(plate.layout().items[0].x, 10);
  assert.equal(plate.layout().plateSettings.inkGrouping[0], 1);
});
