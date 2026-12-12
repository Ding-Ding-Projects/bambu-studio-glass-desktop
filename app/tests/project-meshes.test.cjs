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
