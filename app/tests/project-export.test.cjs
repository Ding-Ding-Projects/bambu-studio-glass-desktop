// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { test } = require('node:test');
const { exportProject, readGlassLayout, writeNewProject } = require('../project-export.cjs');
const { openZip } = require('../cloud/unzip.cjs');
const { readProject, registerProjectIpc } = require('../project.cjs');
const { projectToStl } = require('../project-meshes.cjs');
const { zip } = require('../zip.cjs');
const Plate = require('../ui/lib/plate.js');

const shape = {
  name: 'Object "&"', x: 55, y: 70, rot: [45, 0, 16], scale: [1.5, .8, 2], shown: false, inkSlot: 3,
  mesh: { positions: new Float32Array([-5,-4,0,5,-4,0,5,4,0,-5,4,0,0,0,5]), indices: new Uint32Array([0,1,4,1,2,4,2,3,4,3,0,4,0,3,2,0,2,1]) },
  paint: { supports: new Uint8Array([1,0,0,2,1,0]), seam: new Uint8Array([0,1,1,0,0,2]), colour: new Uint8Array([1,2,3,4,0,16]) },
  text: { text: '文字 & ready', font: 'sans', size: 12, depth: 1.5, bold: true, italic: false },
};
const input = {
  title: 'Prototype <A> & B', bed: { width: 330, depth: 320 }, activePlate: 36, selectedObject: 0,
  presets: { printer: 'Bambu Lab H2C 0.4 nozzle', process: '0.20 mm Standard', inks: ['Basic PLA', '', 'PETG'] },
  plates: Array.from({ length: 36 }, (_, i) => ({ name: 'Named plate ' + (i + 1), settings: {}, objects: [] })),
};
input.plates[0].objects.push({ ...shape, name: 'First object', shown: true, text: null });
input.plates[35].objects.push(shape, { ...shape, name: 'Second object', shown: true, x: 80, y: 90 });
input.plates[35].settings = {
  locked: true, bedType: 'Textured PEI Plate', printSequence: 'by object', spiralMode: false,
  firstLayerSequence: [3, 1], otherLayersSequence: [[2, 5, 3, 1], [8, 9, 1]], inkGrouping: [1, 2, 2],
};

async function room(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'glass-layout-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

test('round-trips 36 plates, empty named plates, local geometry, and editable object and plate fields', async (t) => {
  const dir = await room(t);
  const file = path.join(dir, 'fixture.3mf');
  await fs.writeFile(file, await exportProject(input));
  const project = readProject(file);
  assert.equal(project.title, input.title);
  assert.equal(project.plates.length, 36);
  assert.equal(project.plates[1].name, 'Named plate 2');
  assert.deepEqual(project.plates[1].objects, []);
  assert.equal(project.plates[35].locked, true);
  assert.equal(project.plates[35].objects.length, 2);
  assert.equal(project.plates[35].sliced, false);
  const restored = projectToStl(file, path.join(dir, 'objects'));
  assert.equal(restored.layout.activePlate, 36);
  assert.equal(restored.layout.selectedObject, 0);
  assert.deepEqual(restored.layout.presets, input.presets);
  assert.deepEqual(restored[35].settings, { ...input.plates[35].settings, chamberFirst: false, name: 'Named plate 36' });
  const item = restored[35].objects[0];
  for (const key of ['name', 'x', 'y', 'rot', 'scale', 'shown', 'inkSlot', 'text']) assert.deepEqual(item[key], shape[key], key);
  assert.deepEqual(item.paint.colour, Array.from(shape.paint.colour));
  const mesh = await fs.readFile(item.path);
  const points = [];
  for (let corner = 0; corner < shape.mesh.indices.length; corner++) {
    const triangle = Math.floor(corner / 3);
    for (let axis = 0; axis < 3; axis++) points.push(mesh.readFloatLE(84 + triangle * 50 + 12 + ((corner % 3) * 3 + axis) * 4));
  }
  assert.deepEqual(points, Array.from(shape.mesh.indices).flatMap((vertex) => Array.from(shape.mesh.positions.slice(vertex * 3, vertex * 3 + 3))));
  assert.notEqual(restored[0].objects[0].path, item.path);
  const archive = openZip(file);
  try {
    assert.equal(readGlassLayout(archive).version, 1);
    const paths = archive.list().map((entry) => entry.name);
    assert.ok(paths.every((name) => !name.endsWith('.gcode')));
    const standard = path.join(dir, 'standard.3mf');
    await fs.writeFile(standard, zip(paths.filter((name) => name !== 'Metadata/glass_layout.json').map((name) => [name, archive.read(name)])));
    const other = projectToStl(standard, path.join(dir, 'standard'));
    const edited = path.join(dir, 'edited.3mf');
    await fs.writeFile(edited, zip(paths.map((name) => [name, name === '3D/3dmodel.model' ? archive.read(name).toString().replace(/transform="[^"]+"/, 'transform="1 0 0 0 1 0 0 0 1 0 0 0"') : archive.read(name)])));
    assert.throws(() => projectToStl(edited, path.join(dir, 'edited')), /transform differs/);
    const expected = Plate.placed(Plate.cleanItem(shape), shape.mesh.positions);
    assert.ok(Math.abs(other[35].objects[0].x - (expected.min[0] + expected.max[0]) / 2) < .01);
    assert.ok(Math.abs(other[35].objects[0].y - (expected.min[1] + expected.max[1]) / 2) < .01);
  } finally { archive.close(); }
});

test('refuses invalid edits, injection-shaped identifiers, and existing destinations', async (t) => {
  const dir = await room(t);
  await assert.rejects(exportProject({ ...input, startupMode: 'super-express' }), /cannot be saved/);
  await assert.rejects(exportProject({ ...input, plates: [...input.plates, input.plates[0]] }), /36 plates/);
  await assert.rejects(exportProject({ ...input, presets: { ...input.presets, printer: 'C:\\Users\\person\\local.json' } }), /profile name is invalid/);
  const single = (item) => ({ ...input, activePlate: 1, plates: [{ name: 'P', objects: [item] }] });
  await assert.rejects(exportProject(single({ ...shape, mesh: { ...shape.mesh, indices: [0,1,7777] } })), /invalid mesh/);
  await assert.rejects(exportProject(single({ ...shape, mesh: { ...shape.mesh, indices: [0,1,2] } })), /unused vertices/);
  await assert.rejects(exportProject(single({ ...shape, paint: { ...shape.paint, colour: [1] } })), /paint assignments/);
  const original = path.join(dir, 'existing.3mf');
  await fs.writeFile(original, 'original');
  await assert.rejects(writeNewProject(original, Buffer.from('new')), /already exists/);
  assert.equal(await fs.readFile(original, 'utf8'), 'original');
  assert.deepEqual(await fs.readdir(dir), ['existing.3mf']);
});

test('native layout dialog writes a new reusable project and leaves cancelled saves untouched', async (t) => {
  const dir = await room(t);
  const handlers = new Map();
  const original = path.join(dir, 'new.3mf');
  let canceled = true;
  registerProjectIpc({
    ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    getWin: () => null, allow: (ref) => ref, checked: (ref) => ref,
    ext: new Set(['.3mf']), folder: () => dir,
    dialog: { showSaveDialog: async () => ({ canceled, filePath: original }) },
  });
  const save = handlers.get('project:save-layout');
  assert.deepEqual(await save(null, input), { ok: false, canceled: true });
  assert.deepEqual(await fs.readdir(dir), []);
  canceled = false;
  const result = await save(null, input);
  assert.equal(result.path, original);
  assert.equal(readProject(result.path).plates.length, 36);
  assert.equal((await save(null, input)).ok, false);
});

test('hosted save yields an authenticated, reopenable download', async (t) => {
  const dir = await room(t);
  const { createServer } = require('../../hosted/server.cjs');
  const server = await createServer({ dataDir: dir });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const post = (route, body, headers = {}) => fetch(origin + route, {
    method: 'POST', headers: { ...headers, Origin: origin, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const owner = await post('/api/register', { username: 'fixture', password: 'fixture-password-3mf' });
  const token = (await owner.json()).csrf;
  const credentials = { Cookie: owner.headers.get('set-cookie').split(';')[0], 'x-csrf-token': token };
  const jsonInput = JSON.parse(JSON.stringify(input, (_key, value) => ArrayBuffer.isView(value) ? Array.from(value) : value));
  assert.equal((await post('/api/actions', { action: 'project:save-layout', args: [jsonInput] })).status, 401);
  const saved = await post('/api/actions', { action: 'project:save-layout', args: [jsonInput] }, credentials);
  const response = await saved.json();
  assert.equal(saved.status, 200, response.error);
  const reference = response.result.path;
  const download = origin + '/api/files/' + encodeURIComponent(reference);
  assert.equal((await fetch(download)).status, 401);
  assert.equal((await fetch(download, { headers: credentials })).status, 200);
  const reopened = await post('/api/actions', { action: 'project:to-prepare', args: [reference, 330] }, credentials);
  const { result } = await reopened.json();
  assert.equal(result.layout.activePlate, 36);
  assert.equal(result.plates[35].objects[0].shown, false);
  assert.notEqual(result.plates[35].objects[0].path, reference);
});

test('parts are written the way Bambu Studio writes them, and read back by Glass and as a plain Bambu project', async (t) => {
  const dir = await room(t);
  const cube = { positions: new Float32Array([-10,-10,0,10,-10,0,10,10,0,-10,10,0,-10,-10,20,10,-10,20,10,10,20,-10,10,20]),
    indices: new Uint32Array([0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7]) };
  const parts = [
    { type: 'modifier', shape: 'box', size: [8, 8, 8], at: [0, 0, 10], settings: { sparse_infill_density: '60%', wall_loops: '4' } },
    { type: 'negative', shape: 'cylinder', size: [4, 4, 6], at: [3, 3, 17], settings: {} },
    { type: 'blocker', shape: 'mesh', label: 'No supports here', settings: {}, mesh: { positions: [0,0,0,2,0,0,0,2,0,0,0,2], indices: [0,1,2,0,1,3,0,2,3,1,2,3] } },
  ];
  const layout = { title: 'Parts', bed: { width: 256, depth: 256 }, activePlate: 1, selectedObject: 0, presets: { printer: '', process: '', inks: [] },
    plates: [{ name: '', settings: {}, objects: [{ name: 'Box', x: 128, y: 128, rot: [0, 0, 0], scale: [1, 1, 1], shown: true, inkSlot: 1, mesh: cube, parts }] }] };
  const bytes = await exportProject(layout);
  const file = path.join(dir, 'parts.3mf');
  await fs.writeFile(file, bytes);

  const archive = openZip(file);
  const config = archive.read('Metadata/model_settings.config').toString('utf8');
  const model = archive.read('3D/3dmodel.model').toString('utf8');
  archive.close?.();
  for (const subtype of ['normal_part', 'modifier_part', 'negative_part', 'support_blocker']) assert.match(config, new RegExp(`subtype="${subtype}"`));
  assert.match(config, /<metadata key="sparse_infill_density" value="60%"\/>/);
  assert.match(model, /<object id="1" type="model" name="Box"><components><component objectid="2"\/><component objectid="3"\/><component objectid="4"\/><component objectid="5"\/><\/components><\/object>/);
  assert.match(model, /<item objectid="1" /);

  // Glass reads its own layout back, parts and all, and the solid alone.
  const own = projectToStl(file, path.join(dir, 'own'));
  const back = own[0].objects[0];
  assert.deepEqual(back.parts.map((p) => [p.type, p.shape]), [['modifier', 'box'], ['negative', 'cylinder'], ['blocker', 'mesh']]);
  assert.deepEqual(back.parts[0].settings, { sparse_infill_density: '60%', wall_loops: '4' });
  assert.equal(back.x, 128);

  // Without the Glass layout, as Bambu Studio or any other reader sees it: the parts come
  // from the components and their subtypes, with the solid alone in the STL.
  const entries = [];
  const plain = openZip(file);
  for (const name of ['[Content_Types].xml', '_rels/.rels', '3D/3dmodel.model', 'Metadata/model_settings.config', 'Metadata/project_settings.config']) entries.push([name, plain.read(name)]);
  plain.close?.();
  const other = path.join(dir, 'plain.3mf');
  await fs.writeFile(other, zip(entries));
  const read = projectToStl(other, path.join(dir, 'plain'))[0].objects[0];
  assert.equal(read.name, 'Box');
  assert.equal((await fs.stat(read.path)).size, 84 + 50 * 12, 'the solid alone');
  assert.deepEqual(read.parts.map((p) => p.type), ['modifier', 'negative', 'blocker']);
  assert.equal(read.parts[2].label, 'No supports here');
  assert.ok(read.parts.every((p) => p.label), 'every part has a name');
  assert.deepEqual(read.parts[0].settings, { sparse_infill_density: '60%', wall_loops: '4' });
  const zs = read.parts[0].mesh.positions.filter((_, i) => i % 3 === 2);
  assert.deepEqual([Math.min(...zs), Math.max(...zs)], [6, 14], 'the modifier stays where it was in the object');
  assert.equal(read.x, 128);
});
