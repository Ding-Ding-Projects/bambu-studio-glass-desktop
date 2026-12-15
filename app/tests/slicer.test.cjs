// Tests for the bridge between the window and the full slicing engine.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  findSlicer, runSlicer, parseOutput, profileArgs, sliceArgs, overrideArgs,
  createSelectionStore, createSlicer, DEFAULT_PRINTER,
} = require('../slicer.cjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-slicer-test-'));

// A stand-in for the real program: it reports progress, then prints one answer.
const FAKE = `
const args = process.argv.slice(2);
process.stderr.write('a plain note\\n');
process.stderr.write(JSON.stringify({ percent: 40, text: 'Generating walls' }) + '\\n');
if (args[0] === 'boom') { process.stderr.write('it broke\\n'); process.exit(3); }
if (args[0] === 'hang') { setTimeout(() => {}, 60000); return; }
process.stdout.write('first line\\n' + JSON.stringify({ ok: true, args }) + '\\n');
`;
function fakeScript(dir) {
  const file = path.join(dir, 'fake-slicer.cjs');
  fs.writeFileSync(file, FAKE);
  return file;
}

test('parseOutput reads the last line as JSON', () => {
  assert.deepEqual(parseOutput('note\n{"ok":true,"n":2}\n'), { ok: true, n: 2 });
  assert.throws(() => parseOutput(''), /printed nothing/);
});

test('profileArgs asks for one vendor and, when named, one printer', () => {
  assert.deepEqual(profileArgs('/r'), ['profiles', '--resources', '/r', '--vendor', 'BBL']);
  const a = profileArgs('/r', { vendor: 'BBL', printer: 'Bambu Lab A1 0.4 nozzle' });
  assert.deepEqual(a.slice(-2), ['--printer', 'Bambu Lab A1 0.4 nozzle']);
  assert.equal(profileArgs('/r', { printer: 'bad\nname' }).includes('--printer'), false);
});

test('sliceArgs passes the chosen presets and falls back to a default printer', () => {
  const a = sliceArgs('/r', 'm.stl', 'o.gcode', { printer: 'P', process: 'Q', inks: ['A', 'B', 7] });
  const val = (flag) => a[a.indexOf(flag) + 1];
  assert.equal(a[0], 'slice');
  assert.equal(val('--printer'), 'P');
  assert.equal(val('--process'), 'Q');
  assert.deepEqual(a.filter((_, i) => a[i - 1] === '--filament'), ['A', 'B']);
  const b = sliceArgs('/r', 'm.stl', 'o.gcode');
  assert.equal(b[b.indexOf('--printer') + 1], DEFAULT_PRINTER);
  assert.equal(b.includes('--process'), false);
});

test('overrideArgs keeps plain settings and drops anything else', () => {
  const a = overrideArgs({ layer_height: 0.12, sparse_infill_density: '20%', 'Bad Key': 1, nested: { a: 1 }, empty: null, '--out': 'x' });
  assert.deepEqual(a, ['--set', 'layer_height=0.12', '--set', 'sparse_infill_density=20%']);
  assert.deepEqual(overrideArgs(null), []);
  assert.deepEqual(overrideArgs('layer_height=1'), []);
});

test('the selection store remembers presets and clears the old ones on a new printer', () => {
  const dir = tmp();
  const store = createSelectionStore(path.join(dir, 'deep', 'presets.json'));
  assert.deepEqual(store.get(), {});
  store.set({ printer: 'P1', process: 'Q1', inks: ['A'] });
  assert.deepEqual(store.get(), { printer: 'P1', process: 'Q1', inks: ['A'] });
  store.set({ process: 'Q2' });
  assert.deepEqual(store.get(), { printer: 'P1', process: 'Q2', inks: ['A'] });
  store.set({ printer: 'P2' });
  assert.deepEqual(store.get(), { printer: 'P2' });
  store.set({ printer: 'bad\nname', inks: ['ok', 5, ''] });
  assert.deepEqual(store.get(), { printer: 'P2', inks: ['ok'] });
  fs.rmSync(dir, { recursive: true, force: true });
});

test('runSlicer returns the answer and passes progress on', async () => {
  const dir = tmp();
  const seen = [];
  const r = await runSlicer(process.execPath, [fakeScript(dir), 'slice', 'x'], { onProgress: (m) => seen.push(m) });
  assert.equal(r.ok, true);
  assert.deepEqual(r.args, ['slice', 'x']);
  assert.deepEqual(seen, [{ percent: 40, text: 'Generating walls' }]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('runSlicer reports a crash, a hang and a missing program in words', async () => {
  const dir = tmp();
  const crash = await runSlicer(process.execPath, [fakeScript(dir), 'boom']);
  assert.equal(crash.ok, false);
  assert.match(crash.error, /code 3: it broke/);
  const hang = await runSlicer(process.execPath, [fakeScript(dir), 'hang'], { timeoutMs: 300 });
  assert.equal(hang.ok, false);
  assert.match(hang.error, /too long/);
  const none = await runSlicer(null, ['version']);
  assert.equal(none.ok, false);
  const gone = await runSlicer(path.join(dir, 'not-there'), ['version']);
  assert.equal(gone.ok, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('without the program the slicer says so and slice falls through', async () => {
  const dir = tmp();
  const { withoutInstalledSlicer } = require('./cli-fixtures.cjs');
  try {
    const s = withoutInstalledSlicer(() => {
      assert.equal(findSlicer(path.join(dir, 'nothing')), null);
      return createSlicer({ resourcesPath: path.join(dir, 'nothing'), userDataDir: dir });
    });
    const st = await s.state();
    assert.equal(st.available, false);
    assert.equal(st.mode, 'walls-only');
    assert.equal(await s.slice('m.stl', 'o.gcode'), null);
    assert.equal((await s.profiles()).ok, false);
    assert.deepEqual(s.select({ printer: 'P' }), { ok: true, selection: { printer: 'P' } });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('findSlicer needs both the program and its profiles folder', () => {
  const dir = tmp();
  const home = path.join(dir, 'engine', 'slicer');
  fs.mkdirSync(home, { recursive: true });
  const exe = path.join(home, process.platform === 'win32' ? 'bsg-slicer.exe' : 'bsg-slicer');
  fs.writeFileSync(exe, '');
  const saved = process.env.BSG_SLICER;
  delete process.env.BSG_SLICER;
  try {
    const before = findSlicer(dir);
    assert.notEqual(before && before.exe, exe);
    fs.mkdirSync(path.join(home, 'resources', 'profiles'), { recursive: true });
    assert.equal(findSlicer(dir).exe, exe);
  } finally {
    if (saved !== undefined) process.env.BSG_SLICER = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// The real program, when BSG_SLICER (and BSG_SLICER_RESOURCES) point at a build.
const real = process.env.BSG_SLICER ? findSlicer() : null;
test('the real slicing engine lists profiles and slices a cube', { skip: !real && 'bsg-slicer not built (set BSG_SLICER)' }, async () => {
  const dir = tmp();
  const s = createSlicer({ userDataDir: dir });
  const st = await s.state();
  assert.equal(st.available, true, st.error);
  assert.equal(st.mode, 'full');

  const all = await s.profiles();
  assert.equal(all.ok, true, all.error);
  assert.ok(all.printers.some((p) => p.name === DEFAULT_PRINTER));

  const one = await s.profiles({ printer: DEFAULT_PRINTER });
  assert.equal(one.ok, true, one.error);
  assert.ok(one.processes.length > 0);
  assert.ok(one.filaments.length > 0);

  const cube = path.join(__dirname, '..', '..', 'engine', 'slicer', 'fixtures', 'cube-20mm.stl');
  const out = path.join(dir, 'cube.gcode');
  const seen = [];
  const res = await s.slice(cube, out, { overrides: { layer_height: 0.2 } }, (m) => seen.push(m));
  assert.equal(res.ok, true, res.error);
  assert.equal(res.mode, 'full');
  assert.equal(res.layers, 100);
  assert.ok(res.filament_mm > 0);
  assert.ok(seen.length > 0);
  const text = fs.readFileSync(out, 'utf8');
  assert.match(text, /; FEATURE: Sparse infill/);
  assert.match(text, /; FEATURE: Outer wall/);

  const bad = await s.slice(cube, out, { presets: { printer: 'No such printer' } });
  assert.equal(bad.ok, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('plate settings stay typed and cannot smuggle malformed sequences into a slice', () => {
  const { plateSliceArgs, requiresFullSlice, sliceProtocolMatches } = require('../plate-slice.cjs');
  const opts = {
    positionedPlate: true, startupMode: 'super-express',
    plateSettings: { name: '  Lower shelf 試  ', locked: true, bedType: 'Textured PEI Plate', printSequence: 'by layer',
      spiralMode: false, firstLayerSequence: [2, 1], otherLayersSequence: [[2, 5, 1, 2], [6, 8, 2, 1]], inkGrouping: [1, 1] },
  };
  const args = plateSliceArgs(opts);
  assert.deepEqual(args.slice(0, 6), ['--startup-mode', 'super-express', '--set', 'lubricate_mode=0', '--plate-name', 'Lower shelf 試']);
  assert.deepEqual(JSON.parse(args[7]), {
    bedType: 'Textured PEI Plate', printSequence: 'by layer', spiralMode: false,
    firstLayerSequence: [2, 1], otherLayersSequence: [[2, 5, 1, 2], [6, 8, 2, 1]], inkGrouping: [1, 1],
  });
  assert.equal(requiresFullSlice(opts), true);
  assert.equal(requiresFullSlice({ plateSettings: { name: 'Named plate', locked: true, spiralMode: null } }), false);
  assert.equal(requiresFullSlice({ plateSettings: { spiralMode: false } }), true);
  assert.equal(sliceProtocolMatches({ plate_protocol: 1, startup_mode: 'super-express', plate_name: 'Lower shelf 試' }, opts), false);
  assert.equal(sliceProtocolMatches({
    plate_protocol: 1, startup_mode: 'super-express', plate_name: 'Lower shelf 試', positioned_plate: true,
  }, opts), true);
  assert.throws(() => plateSliceArgs({ plateSettings: { firstLayerSequence: [1, 1] } }), /first-layer/);
  assert.throws(() => plateSliceArgs({ plateSettings: { otherLayersSequence: [[2, 9, 1], [9, 10, 1]] } }), /without overlaps/);
  assert.throws(() => plateSliceArgs({ plateSettings: { inkGrouping: [0] } }), /Ink grouping/);
  assert.throws(() => plateSliceArgs({ startupMode: 'anything' }), /Choose Normal/);
  assert.throws(() => plateSliceArgs({ startupMode: 'express', overrides: { lubricate_mode: '1' } }), /Turn off Lubricate/);
  assert.deepEqual(plateSliceArgs({ startupMode: 'express', overrides: { lubricate_mode: false } }), ['--startup-mode', 'express', '--set', 'lubricate_mode=0']);
  assert.deepEqual(plateSliceArgs({ startupMode: 'normal', overrides: { lubricate_mode: true } }), []);
});

test('the positioned plate writer carries each object name, Ink slot and absolute bed coordinates', async () => {
  const { writePlate } = require('../plate.cjs');
  const dir = tmp();
  const model = { positions: [0, 0, 0, 2, 0, 0, 0, 2, 0], indices: [0, 1, 2] };
  const options = { checked: () => { throw new Error('No source file expected'); }, dir, format: 'full', plateName: 'LPT1' };
  try {
    const file = await writePlate([
      { name: 'A', x: 20, y: 30, mesh: model },
      { name: '試', x: 80, y: 100, scale: [2, 3, 1], inkSlot: 2, mesh: model },
    ], options);
    assert.equal(path.basename(file), 'Plate LPT1.bsgp');
    const b = fs.readFileSync(file);
    assert.equal(b.subarray(0, 8).toString(), 'BSGPLT01');
    assert.equal(b.readUInt32LE(8), 2);
    let offset = 12;
    const readObject = () => {
      const [bytes, vertices, faces, slot] = [0, 4, 8, 12].map((n) => b.readUInt32LE(offset + n));
      const end = offset + 16 + bytes;
      const name = b.toString('utf8', offset + 16, end);
      const first = [0, 4, 8].map((n) => b.readFloatLE(end + n));
      offset = end + (vertices + faces) * 12;
      return { name, slot, first };
    };
    assert.deepEqual(readObject(), { name: 'A', slot: 1, first: [19, 29, 0] });
    assert.deepEqual(readObject(), { name: '試', slot: 2, first: [78, 97, 0] });
    assert.equal(offset, b.length);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the protocol-1 engine exports Super Express from the reviewed A1 template', { skip: !real && 'set BSG_SLICER to a protocol-1 build' }, async (t) => {
  const dir = tmp();
  try {
    const s = createSlicer({ userDataDir: dir });
    if ((await s.state()).plateProtocol !== 1) { t.skip('the installed engine predates plate protocol 1'); return; }
    const profiles = await s.profiles({ printer: DEFAULT_PRINTER });
    assert.deepEqual(profiles.startup_modes, ['normal', 'express', 'super-express']);
    const cube = path.resolve(__dirname, '../../engine/slicer/fixtures/cube-20mm.stl');
    const out = path.join(dir, 'express.gcode');
    const bad = await s.slice(cube, out, {
      startupMode: 'super-express', overrides: { machine_start_gcode: 'M105' },
    });
    assert.equal(bad.code, 'unsupported-startup-mode');
    const result = await s.slice(cube, out, { startupMode: 'super-express', plateSettings: { name: 'First sample' } });
    assert.equal(result.ok, true, result.error);
    assert.equal(result.startup_mode, 'super-express');
    assert.equal(result.plate_name, 'First sample');
    const code = fs.readFileSync(out, 'utf8');
    const start = code.slice(0, code.indexOf('; FEATURE: Outer wall'));
    assert.match(start, /^G28\b/m);
    assert.match(start, /^M190\b/m);
    assert.match(start, /^M109\b/m);
    assert.match(start, /^M620 S\d+/m);
    assert.match(start, /^M621 S\d+/m);
    assert.match(start, /^M412 S1/m);
    assert.match(start, /^M620\.3 W1/m);
    assert.match(start, /Super Express: separate purge line omitted/);
    assert.doesNotMatch(start, /^(?:M1006|M983|G2814)\b/m);
    assert.doesNotMatch(start, /^\s*G29 A/m);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('native quick startup validates the reviewed profiles and keeps the required commands', { skip: !real && 'set BSG_SLICER to a protocol-1 build' }, async (t) => {
  const dir = tmp();
  try {
    const slicer = createSlicer({ userDataDir: dir });
    if ((await slicer.state()).plateProtocol !== 1) { t.skip('the installed engine predates plate protocol 1'); return; }
    const cube = path.resolve(__dirname, '../../engine/slicer/fixtures/cube-20mm.stl');
    const models = ['A1', 'A1 mini', 'P1S', 'X1 Carbon', 'H2C'];
    const startOf = (file) => fs.readFileSync(file, 'utf8').split('; FEATURE: Outer wall')[0];
    for (const model of models) {
      const printer = `Bambu Lab ${model} 0.4 nozzle`;
      const profile = await slicer.profiles({ printer });
      assert.deepEqual(profile.startup_modes, ['A1', 'H2C'].includes(model) ? ['normal', 'express', 'super-express'] : ['normal', 'express']);
      const out = path.join(dir, `${model}.gcode`);
      const result = await slicer.slice(cube, out, { presets: { printer }, startupMode: 'express' });
      assert.equal(result.ok, true, result.error);
      assert.equal(result.startup_mode, 'express');
      const start = startOf(out);
      assert.match(start, /^\s*G28\b/m, model);
      assert.match(start, /^\s*M109\b/m, model);
      assert.match(start, /^\s*M190\b/m, model);
      assert.match(start, /^\s*M620 S\d+/m, model);
      assert.match(start, /^\s*M621 S\d+/m, model);
      if (model === 'H2C') {
        for (const code of [14, 19, 24, 34, 35, 41, 46]) assert.match(start, new RegExp(`^\\s*M972 S${code}\\b`, 'm'));
        assert.match(start, /^M211 Z1/m);
        // Super Express keeps every protection and the load line's calibration records, and drops
        // only the purge extrusion (G1 X290 E10).
        const superOut = path.join(dir, 'H2C-super.gcode');
        const fast = await slicer.slice(cube, superOut, { presets: { printer }, startupMode: 'super-express' });
        assert.equal(fast.ok, true, fast.error);
        assert.equal(fast.startup_mode, 'super-express');
        const quick = startOf(superOut);
        for (const code of [14, 19, 24, 34, 35, 41, 46]) assert.match(quick, new RegExp(`^\\s*M972 S${code}\\b`, 'm'));
        assert.match(quick, /Super Express: separate purge line omitted/);
        assert.doesNotMatch(quick, /^\s*G1 X290 E10\b/m);
        for (const kept of [/^\s*G28\.14 R0\b/m, /^\s*M1026\b/m, /^\s*G29\.9\b/m, /^\s*G3 Z0\.4\b/m, /^\s*M109\b/m]) assert.match(quick, kept);
      }
      if (model === 'A1') {
        assert.match(start, /^G2814\b/m);
        assert.match(start, /^\s*G0 X128 E8\b/m);
        assert.doesNotMatch(start, /^M970\.3\b/m);
      }
    }
    const normalOut = path.join(dir, 'normal.gcode');
    const normal = await slicer.slice(cube, normalOut);
    assert.equal(normal.ok, true, normal.error);
    assert.equal(normal.startup_mode, 'normal');
    assert.match(startOf(normalOut), /^M970\.3\b/m);
    assert.match(startOf(normalOut), /^G2814\b/m);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const nativeCubeMesh = {
  positions: [0, 0, 0, 20, 0, 0, 20, 20, 0, 0, 20, 0, 0, 0, 20, 20, 0, 20, 20, 20, 20, 0, 20, 20],
  indices: [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7],
};

test('native H2C slice preserves both positioned objects, process controls and a compatible Ink group', { skip: !real && 'set BSG_SLICER to a protocol-1 build' }, async (t) => {
  const dir = tmp();
  const { writePlate } = require('../plate.cjs');
  try {
    const slicer = createSlicer({ userDataDir: dir });
    if ((await slicer.state()).plateProtocol !== 1) { t.skip('the installed engine predates plate protocol 1'); return; }
    const name = 'Off-centre placement';
    const mesh = nativeCubeMesh;
    const model = await writePlate([
      { name: 'Front cube', mesh, x: 65, y: 90, inkSlot: 1 },
      { name: 'Back cube', mesh, x: 235, y: 90, inkSlot: 2 },
    ], { dir, format: 'full', plateName: name });
    const opts = {
      presets: { printer: 'Bambu Lab H2C 0.4 nozzle', inks: ['Bambu PLA Basic @BBL H2C', 'Bambu PLA Matte @BBL H2C'] },
      overrides: { layer_height: 0.25, sparse_infill_density: '18%' },
      positionedPlate: true,
      plateSettings: { name, bedType: 'Textured PEI Plate', printSequence: 'by layer', spiralMode: false,
        firstLayerSequence: [2, 1], otherLayersSequence: [[2, 80, 1, 2]], inkGrouping: [1, 1] },
    };
    const out = path.join(dir, 'positioned.gcode');
    const result = await slicer.slice(model, out, opts);
    assert.equal(result.ok, true, result.error);
    assert.equal(result.positioned_plate, true);
    assert.equal(result.plate_name, name);
    assert.equal(result.layers, 80);
    assert.ok(result.toolchanges > 0);
    const gcode = fs.readFileSync(out, 'utf8');
    assert.match(gcode, /^; filament_map_mode = Manual/m);
    assert.match(gcode, /^; filament_map = 1,1/m);
    assert.match(gcode, /^; curr_bed_type = Textured PEI Plate/m);
    assert.match(gcode, /^; sparse_infill_density = 18%/m);
    assert.match(gcode, /^; first_layer_print_sequence = 2,1/m);
    assert.match(gcode, /^; other_layers_print_sequence = 2,80,1,2/m);
    const firstLayer = gcode.split('; CHANGE_LAYER')[1];
    const walls = Array.from(firstLayer.matchAll(/; FEATURE: Outer wall[^;]+?\nG1 X(\d+(?:\.\d+)?) Y(\d+(?:\.\d+)?) E/g), ([, x, y]) => [Number(x), Number(y)]);
    assert.ok(walls.some(([x, y]) => x > 55 && x < 75 && y > 80 && y < 100));
    assert.ok(walls.some(([x, y]) => x > 225 && x < 245 && y > 80 && y < 100));
    const ids = [...firstLayer.matchAll(/^; start printing object, unique label id: (\d+)/gm)].map((m) => m[1]);
    assert.ok(new Set(ids).size >= 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// Reported on 2026-12-14: on the H2C with 0.6 mm nozzles, Auto Ink grouping stopped with "No valid
// nozzle found" while choosing each nozzle by hand worked. Bambu Studio sets up the nozzles of the
// picked printer preset before every slice, so Auto groups the Inks itself on any nozzle size.
test('native H2C 0.6 mm slice groups the Inks itself when grouping is Auto', { skip: !real && 'set BSG_SLICER to the pinned native build' }, async () => {
  const dir = tmp();
  const { writePlate } = require('../plate.cjs');
  try {
    const slicer = createSlicer({ userDataDir: dir });
    const model = await writePlate([
      { name: 'PETG cube', mesh: nativeCubeMesh, x: 175, y: 160, inkSlot: 2 },
      { name: 'PETG HF cube', mesh: nativeCubeMesh, x: 115, y: 160, inkSlot: 4 },
    ], { dir, format: 'full' });
    const out = path.join(dir, 'auto-group.gcode');
    const result = await slicer.slice(model, out, {
      presets: { printer: 'Bambu Lab H2C 0.6 nozzle', process: '0.30mm Standard @BBL H2C 0.6 nozzle',
        inks: ['Bambu PC @BBL H2C 0.6 nozzle', 'Bambu PETG Translucent @BBL H2C', 'Bambu ABS @BBL H2C 0.6 nozzle', 'Bambu PETG HF @BBL H2C 0.6 nozzle'] },
      positionedPlate: true,
    });
    assert.equal(result.ok, true, result.error);
    const gcode = fs.readFileSync(out, 'utf8');
    assert.match(gcode, /^; filament_map_mode = Auto For Flush/m);
    assert.match(gcode, /^; filament_map = [12],[12],[12],[12]$/m);
    assert.match(gcode, /^; nozzle_diameter = 0\.6,0\.6/m);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('native H2C slice reports what Bambu Studio checks after a slice and writes its first-layer boxes', { skip: !real && 'set BSG_SLICER to a native build' }, async (t) => {
  const dir = tmp();
  const { writePlate } = require('../plate.cjs');
  const { unzip } = require('../extensions.cjs');
  try {
    const slicer = createSlicer({ userDataDir: dir });
    const model = await writePlate([
      { name: 'PETG cube', mesh: nativeCubeMesh, x: 175, y: 160, inkSlot: 2 },
      { name: 'PETG HF cube', mesh: nativeCubeMesh, x: 115, y: 160, inkSlot: 4 },
    ], { dir, format: 'full' });
    const out = path.join(dir, 'checks.gcode');
    const result = await slicer.slice(model, out, {
      presets: { printer: 'Bambu Lab H2C 0.6 nozzle', process: '0.30mm Standard @BBL H2C 0.6 nozzle',
        inks: ['Bambu PC @BBL H2C 0.6 nozzle', 'Bambu PETG Translucent @BBL H2C', 'Bambu ABS @BBL H2C 0.6 nozzle', 'Bambu PETG HF @BBL H2C 0.6 nozzle'] },
      positionedPlate: true,
    });
    assert.equal(result.ok, true, result.error);
    if (!Array.isArray(result.filament_maps)) { t.skip('this engine predates the slice checks'); return; }
    // The Ink map the slice was made with, as Plater stores it after Auto grouping.
    assert.equal(result.filament_maps.length, 4);
    assert.ok(result.filament_maps.every((m) => m === 1 || m === 2));
    const header = fs.readFileSync(out, 'utf8').match(/^; filament_map = (.*)$/m)[1];
    assert.equal(header, result.filament_maps.join(','));
    for (const key of ['step_warnings', 'slice_warnings', 'unprintable_filaments', 'gcode_check_area', 'gcode_check_height']) assert.ok(Array.isArray(result[key]), key);
    assert.equal(typeof result.gcode_check, 'number');
    assert.equal(typeof result.toolpath_outside, 'boolean');
    assert.ok(result.first_layer_seconds > 0);
    if ('plate_checks' in result) {
      assert.ok(Array.isArray(result.plate_checks));
    }
    const files = unzip(fs.readFileSync(out.replace(/\.gcode$/, '.gcode.3mf')));
    const entry = files.find ? files.find((f) => f.name === 'Metadata/plate_1.json') : files['Metadata/plate_1.json'];
    assert.ok(entry, 'the print file carries Metadata/plate_1.json');
    const boxes = JSON.parse(Buffer.from(entry.data || entry).toString('utf8'));
    const names = boxes.bbox_objects.map((o) => o.name);
    assert.ok(names.includes('PETG cube') && names.includes('PETG HF cube'), names.join(', '));
    assert.ok(Math.abs(boxes.nozzle_diameter - 0.6) < 1e-4);
    // The plate pictures Bambu Studio puts in a print file, 512 x 512 PNGs.
    if (files.some((f) => f.name === 'Metadata/pick_1.png')) {
      for (const name of ['plate_1', 'plate_no_light_1', 'top_1', 'pick_1']) {
        const png = files.find((f) => f.name === `Metadata/${name}.png`);
        assert.ok(png, name);
        const data = Buffer.from(png.data);
        assert.equal(data.subarray(1, 4).toString('latin1'), 'PNG', name);
        assert.deepEqual([data.readUInt32BE(16), data.readUInt32BE(20)], [512, 512], name);
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('native H2C slice names the plate notes Bambu Studio shows beside the 3D view', { skip: !real && 'set BSG_SLICER to a native build' }, async (t) => {
  const dir = tmp();
  const { writePlate } = require('../plate.cjs');
  try {
    const slicer = createSlicer({ userDataDir: dir });
    const model = await writePlate([
      { name: 'PC cube', mesh: nativeCubeMesh, x: 175, y: 160, inkSlot: 1 },
      { name: 'PLA cube', mesh: nativeCubeMesh, x: 115, y: 160, inkSlot: 2 },
    ], { dir, format: 'full' });
    const result = await slicer.slice(model, path.join(dir, 'notes.gcode'), {
      presets: { printer: 'Bambu Lab H2C 0.6 nozzle', process: '0.30mm Standard @BBL H2C 0.6 nozzle',
        inks: ['Bambu PC @BBL H2C 0.6 nozzle', 'Bambu PLA Basic @BBL H2C 0.6 nozzle'] },
      positionedPlate: true,
    });
    assert.equal(result.ok, true, result.error);
    if (!Array.isArray(result.plate_checks)) { t.skip('this engine predates the plate notes'); return; }
    const ids = result.plate_checks.map((c) => c.id);
    // The H2C has clumping detection, off by default, and PC is a high-temperature Ink.
    assert.deepEqual(result.plate_checks.find((c) => c.id === 'high-temp-wrapping').params.types, ['PC']);
    assert.ok(!ids.includes('mix-pla-petg') && !ids.includes('no-prime-tower'), ids.join(', '));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the native H2C driver applies a dual-tool preset and refuses unreachable positioned geometry', {
  skip: !real && 'set BSG_SLICER to the pinned native build',
}, async () => {
  const dir = tmp();
  const { writePlate } = require('../plate.cjs');
  try {
    const slicer = createSlicer({ userDataDir: dir });
    const placed = (x, z = 1) => writePlate([
      { name: 'First cube', mesh: nativeCubeMesh, x, y: 90, scale: [1, 1, z], inkSlot: 1 },
      { name: 'Second cube', mesh: nativeCubeMesh, x: 235, y: 90, inkSlot: 2 },
    ], { dir, format: 'full' });
    const opts = {
      presets: { printer: 'Bambu Lab H2C 0.4 nozzle', inks: ['Bambu PLA Basic @BBL H2C', 'Bambu PLA Matte @BBL H2C'] },
      overrides: { layer_height: 0.25 },
      positionedPlate: true,
    };
    const positive = path.join(dir, 'dual-tool.gcode');
    const result = await slicer.slice(await placed(65), positive, {
      ...opts, plateSettings: { inkGrouping: [1, 2] },
    });
    assert.equal(result.ok, true, result.error);
    const gcode = fs.readFileSync(positive, 'utf8');
    assert.match(gcode, /^; filament_map = 1,2/m);
    assert.match(gcode, /^; filament_map_mode = Manual/m);
    assert.match(gcode, /^T0(?: |$)/m);
    assert.match(gcode, /^T1(?: |$)/m);
    const out = path.join(dir, 'unreachable.gcode');
    for (const [x, z, groups] of [[15, 1, [2, 1]], [65, 16.1, [1, 2]]]) {
      const attempt = await slicer.slice(await placed(x, z), out, {
        ...opts, plateSettings: { inkGrouping: groups },
      });
      assert.equal(attempt.ok, false);
      assert.match(attempt.error, new RegExp(`First cube is outside the printable area or height of tool ${groups[0]}`));
      assert.equal(fs.existsSync(out), false);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
