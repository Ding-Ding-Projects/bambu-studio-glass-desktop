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
  const saved = process.env.BSG_SLICER;
  delete process.env.BSG_SLICER;
  try {
    assert.equal(findSlicer(path.join(dir, 'nothing')), null);
    const s = createSlicer({ resourcesPath: path.join(dir, 'nothing'), userDataDir: dir });
    if (s.available) return; // a developer copy sits in app/resources
    const st = await s.state();
    assert.equal(st.available, false);
    assert.equal(st.mode, 'walls-only');
    assert.equal(await s.slice('m.stl', 'o.gcode'), null);
    assert.equal((await s.profiles()).ok, false);
    assert.deepEqual(s.select({ printer: 'P' }), { ok: true, selection: { printer: 'P' } });
  } finally {
    if (saved !== undefined) process.env.BSG_SLICER = saved;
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
