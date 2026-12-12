'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { projectToStl, combine, matrix } = require('../project-meshes.cjs');
const { makeProject, SAMPLE, zip } = require('./make-3mf.cjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-meshes-'));
const triangles = (file) => fs.readFileSync(file).readUInt32LE(80);
const corners = (file) => { const b = fs.readFileSync(file); const out = []; for (let k = 0; k < b.readUInt32LE(80); k++) for (let j = 0; j < 9; j++) out.push(b.readFloatLE(84 + k * 50 + 12 + j * 4)); return out; };

test('each object instance on each plate becomes its own STL, named after the object', () => {
  const dir = tmp();
  const file = makeProject(path.join(dir, 'Hinge.3mf'), SAMPLE);
  const before = fs.readFileSync(file);
  const plates = projectToStl(file, path.join(dir, 'out'));
  assert.deepEqual(plates.map((p) => p.index), [1, 2, 3, 4]);
  assert.deepEqual(plates.map((p) => p.objects.length), SAMPLE.plates.map((p) => p.objects.length));
  assert.equal(plates[0].name, 'Brackets');
  assert.equal(plates[1].objects[0].name, 'Hinge leaf');
  for (const p of plates) for (const o of p.objects) assert.equal(triangles(o.path), 4);
  assert.deepEqual(fs.readFileSync(file), before, 'the project file is only read');
});

test('parts in other model files and the build and part transforms are followed', () => {
  const dir = tmp();
  const tri = '<mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh>';
  const file = path.join(dir, 'Parts.3mf');
  fs.writeFileSync(file, zip([
    ['3D/3dmodel.model', `<model><resources><object id="5" type="model"><components><component p:path="/3D/Objects/object_1.model" objectid="1" transform="2 0 0 0 2 0 0 0 2 0 0 0"/></components></object></resources><build><item objectid="5" transform="1 0 0 0 1 0 0 0 1 10 20 30"/></build></model>`],
    ['3D/Objects/object_1.model', `<model><resources><object id="1" type="model">${tri}</object></resources></model>`],
  ]));
  const plates = projectToStl(file, path.join(dir, 'out'));
  assert.equal(plates.length, 1);
  assert.equal(plates[0].objects.length, 1);
  assert.equal(plates[0].objects[0].name, 'Object 5');
  assert.deepEqual(corners(plates[0].objects[0].path), [10, 20, 30, 12, 20, 30, 10, 22, 30]);
});

test('transforms combine in order and a bad one counts as none', () => {
  const scale = matrix('2 0 0 0 2 0 0 0 2 0 0 0');
  const move = matrix('1 0 0 0 1 0 0 0 1 5 0 0');
  assert.deepEqual(combine(scale, move), [2, 0, 0, 0, 2, 0, 0, 0, 2, 5, 0, 0]);
  assert.deepEqual(combine(move, scale), [2, 0, 0, 0, 2, 0, 0, 0, 2, 10, 0, 0]);
  assert.deepEqual(matrix('1 2 three'), [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
});

test('a file with no model part is refused', () => {
  const dir = tmp();
  const file = path.join(dir, 'Empty.3mf');
  fs.writeFileSync(file, zip([['Metadata/x.txt', 'x']]));
  assert.throws(() => projectToStl(file, path.join(dir, 'out')), /no 3D model part/);
});

test('the Project page opens its plates in Prepare', () => {
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  assert.match(read('ui/project.js'), /'Open in Prepare'/);
  assert.match(read('ui/project.js'), /'Add a plate'/);
  assert.match(read('ui/project.js'), /'Open plate'/);
  assert.match(read('ui/app.js'), /ui\.openProjectInPrepare = /);
  assert.match(read('main.cjs'), /registerProjectMeshIpc\(/);
});

test('translated instances keep independent positions, plate settings and names on a rectangular bed', () => {
  const dir = tmp(), file = path.join(dir, 'Plates.3mf');
  const item = (x, y) => `<item objectid="1" transform="1 0 0 0 1 0 0 0 1 ${x} ${y} 0"/>`;
  const instance = (n) => `<model_instance><metadata key="object_id" value="1"/><metadata key="instance_id" value="${n}"/></model_instance>`;
  fs.writeFileSync(file, zip([
    ['3D/3dmodel.model', `<model><resources><object id="1"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="2" y="0" z="0"/><vertex x="0" y="4" z="0"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object></resources><build>${item(23, 30)}${item(411, 29)}${item(70, -305)}</build></model>`],
    ['Metadata/project_settings.config', JSON.stringify({ printable_area: ['0x0', '330x0', '330x320', '0x320'] })],
    ['Metadata/model_settings.config', `<config><object id="1"><metadata key="name" value="A &amp; B"/><metadata key="extruder" value="2"/></object>
      <plate>${instance(0)}</plate><plate><metadata key="locked" value="true"/><metadata key="other_layers_print_sequence_nums" value="2"/><metadata key="other_layers_print_sequence" value="2 10 2 1 11 30 1 2"/>${instance(1)}</plate><plate>${instance(2)}</plate><plate></plate></config>`],
  ]));
  const plates = projectToStl(file, path.join(dir, 'out'));
  assert.deepEqual(plates.flatMap((p) => p.objects.map((o) => [o.x, o.y])), [[24, 32], [16, 31], [71, 81]]);
  assert.equal(plates[0].objects[0].name, 'A & B');
  assert.equal(plates[1].objects[0].inkSlot, 2);
  assert.equal(plates[1].settings.locked, true);
  assert.deepEqual(plates[1].settings.otherLayersSequence, [[2, 10, 2, 1], [11, 30, 1, 2]]);
  assert.equal(plates[3].objects.length, 0);
  const generic = path.join(dir, 'Generic.3mf');
  const source = require('../cloud/unzip.cjs').openZip(file);
  try { fs.writeFileSync(generic, zip([['3D/3dmodel.model', source.read('3D/3dmodel.model').toString()]])); } finally { source.close(); }
  assert.deepEqual(projectToStl(generic, path.join(dir, 'generic'))[0].objects.map((o) => o.x), [24, 412, 71]);
});
