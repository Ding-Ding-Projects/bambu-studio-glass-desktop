// Tests for the list of slice destinations: saving, secrets kept encrypted,
// choosing, removing, and handing a slice to the chosen route.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createDestinations, sanitize } = require('../destinations/index.cjs');
const { createSlicer } = require('../slicer.cjs');
const { failure } = require('../destinations/job.cjs');

// A stand-in key store: "encrypts" by reversing and marking, so a test can tell
// that what is on disk is not the plain secret.
const keyStore = (works = true) => ({
  canEncrypt: async () => works,
  encrypt: async (t) => Buffer.from(`enc:${[...t].reverse().join('')}`).toString('base64'),
  decrypt: async (c) => { const t = Buffer.from(c, 'base64').toString(); if (!t.startsWith('enc:')) throw new Error('bad'); return [...t.slice(4)].reverse().join(''); },
});

function setup(opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-dest-test-'));
  const calls = [];
  const transport = {
    validate: (d) => (d.settings.url && /^https?:\/\//.test(d.settings.url) ? null : 'The address must start with http:// or https://.'),
    check: async (d) => ({ ok: true, saw: d.settings.key }),
    slice: async (d, model, out, settings, onProgress, o) => {
      calls.push({ d, model, out, settings, o });
      if (d.settings.url.includes('broken')) return failure(d, 'slice', 'engine-failed', 'it broke');
      onProgress({ percent: 50, text: 'Slicing', phase: 'slice' });
      return { ok: true, gcode: out, destination: { id: d.id, kind: d.kind, label: d.label } };
    },
  };
  const dests = createDestinations({ file: path.join(dir, 'destinations.json'), keyStore: keyStore(opts.works !== false), transports: { 'docker-service': transport } });
  return { dir, dests, calls };
}

test('This computer is always first, chosen at the start and cannot be removed', () => {
  const { dests } = setup();
  const l = dests.list();
  assert.equal(l.selected, 'local');
  assert.equal(l.list[0].id, 'local');
  assert.equal(l.list[0].remote, false);
  assert.equal(l.waitMinutes, 20);
  assert.equal(l.fallBack, 'ask');
  assert.ok(l.kinds.find((k) => k.kind === 'docker-service').ready);
  assert.equal(l.kinds.find((k) => k.kind === 'github-actions').ready, false, 'a route not built yet shows as not ready');
  assert.equal(dests.remove('local').ok, false);
});

test('a secret is kept encrypted, never shown, and kept when left out of a change', async () => {
  const { dests, dir } = setup();
  const r = await dests.save({ kind: 'docker-service', label: 'Workshop server', settings: { url: 'http://10.0.0.5:8791/', key: 'plain-key-123' } });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.destination.secrets, ['key']);
  assert.equal(r.destination.settings.key, undefined);
  const disk = fs.readFileSync(path.join(dir, 'destinations.json'), 'utf8');
  assert.equal(disk.includes('plain-key-123'), false, 'the plain key is not on disk');
  assert.equal(JSON.stringify(dests.list()).includes('plain-key-123'), false, 'the window never gets it');
  const c = await dests.check(r.destination.id);
  assert.equal(c.saw, 'plain-key-123', 'the route gets it decrypted');
  const again = await dests.save({ id: r.destination.id, kind: 'docker-service', label: 'Renamed', settings: { url: 'http://10.0.0.6:8791/' } });
  assert.equal(again.ok, true);
  assert.equal((await dests.check(r.destination.id)).saw, 'plain-key-123');
  assert.equal(dests.list().list[1].label, 'Renamed');
});

test('saving refuses what cannot work', async () => {
  const { dests } = setup();
  assert.equal((await dests.save({ kind: 'local' })).ok, false);
  assert.equal((await dests.save({ kind: 'spaceship' })).ok, false);
  assert.match((await dests.save({ kind: 'github-actions', settings: {} })).error, /cannot be used yet/);
  assert.match((await dests.save({ kind: 'docker-service', settings: { url: 'ftp://x' } })).error, /http/);
  assert.equal((await dests.save({ kind: 'docker-service', settings: { url: 'http://x/', note: 'a\nb' } })).ok, false);
  assert.equal((await dests.save({ id: 'd-missing0000', kind: 'docker-service', settings: { url: 'http://x/' } })).ok, false);
  const noStore = setup({ works: false }).dests;
  assert.match((await noStore.save({ kind: 'docker-service', settings: { url: 'http://x/', key: 'k' } })).error, /secure key store/);
});

test('choosing, removing the chosen place and the options', async () => {
  const { dests } = setup();
  const { destination } = await dests.save({ kind: 'docker-service', settings: { url: 'http://x/' } });
  assert.equal(dests.select(destination.id).ok, true);
  assert.equal(dests.list().selected, destination.id);
  assert.equal(dests.select('d-nothere0000').ok, false);
  assert.equal(dests.remove(destination.id).ok, true);
  assert.equal(dests.list().selected, 'local', 'removing the chosen place goes back to this computer');
  assert.equal(dests.setOptions({ waitMinutes: 45, fallBack: 'always' }).ok, true);
  assert.equal(dests.list().waitMinutes, 45);
  assert.equal(dests.setOptions({ waitMinutes: 0 }).ok, false);
  assert.equal(dests.setOptions({ fallBack: 'sometimes' }).ok, false);
  assert.equal(dests.list().fallBack, 'always');
});

test('a damaged list file is set aside and the app starts with this computer', () => {
  const v = sanitize({ list: [{ id: 'x', kind: 'aws' }, { id: 'd-abcd1234', kind: 'nope' }, 'junk'], selected: 'd-gone', waitMinutes: 9999 });
  assert.deepEqual(v.list, []);
  assert.equal(v.selected, 'local');
  assert.equal(v.waitMinutes, 20);
});

test('a slice goes to the chosen place with the chosen presets, and here when asked', async () => {
  const { dests, calls, dir } = setup();
  const { destination } = await dests.save({ kind: 'docker-service', label: 'Server', settings: { url: 'http://x/', key: 'k1' } });
  dests.select(destination.id);
  // No full engine here, whatever the machine running the tests has.
  const saved = process.env.BSG_SLICER;
  delete process.env.BSG_SLICER;
  let slicer;
  try { slicer = createSlicer({ resourcesPath: path.join(dir, 'none'), userDataDir: dir, destinations: dests }); } finally { if (saved !== undefined) process.env.BSG_SLICER = saved; }
  slicer.select({ printer: 'Bambu Lab P1S 0.4 nozzle', inks: ['Bambu PLA Basic @BBL X1C'] });
  const seen = [];
  const res = await slicer.slice('/models/cube.stl', '/out/cube.gcode', { overrides: { wall_loops: '4' } }, (p) => seen.push(p));
  assert.equal(res.ok, true);
  assert.equal(res.destination.label, 'Server');
  assert.equal(typeof res.elapsedSeconds, 'number');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].d.settings.key, 'k1');
  assert.equal(calls[0].settings.printer, 'Bambu Lab P1S 0.4 nozzle');
  assert.deepEqual(calls[0].settings.inks, ['Bambu PLA Basic @BBL X1C']);
  assert.deepEqual(calls[0].settings.overrides, { wall_loops: '4' });
  assert.equal(calls[0].o.waitMs, 20 * 60000);
  assert.ok(calls[0].o.signal instanceof AbortSignal);
  assert.equal(seen[0].phase, 'slice');
  // "Slice on this computer": no full engine here in this test, so the walls-only engine takes it (null).
  assert.equal(await slicer.slice('/models/cube.stl', '/out/cube.gcode', { destination: 'local' }), null);
  assert.equal(calls.length, 1);
});

test('a failure comes back whole, with where and at which step', async () => {
  const { dests } = setup();
  const { destination } = await dests.save({ kind: 'docker-service', label: 'Broken server', settings: { url: 'http://broken/' } });
  const res = await dests.slice('/m.stl', '/o.gcode', {}, { destination: destination.id }, () => {});
  assert.equal(res.ok, false);
  assert.equal(res.destination.label, 'Broken server');
  assert.equal(res.stepLabel, 'Slicing');
  assert.equal(res.canRetry, true);
  assert.equal(res.canFallBack, true);
  assert.equal(res.fallBack, 'ask');
  const gone = await dests.slice('/m.stl', '/o.gcode', {}, { destination: 'd-gone00000000' });
  assert.equal(gone.code, 'no-destination');
});

test('a secret that cannot be read any more is a plain failure, not a crash', async () => {
  const { dests, dir } = setup();
  const { destination } = await dests.save({ kind: 'docker-service', settings: { url: 'http://x/', key: 'k' } });
  const file = path.join(dir, 'destinations.json');
  const v = JSON.parse(fs.readFileSync(file, 'utf8'));
  v.list[0].secrets.key = Buffer.from('not ours').toString('base64');
  fs.writeFileSync(file, JSON.stringify(v));
  const fresh = createDestinations({ file, keyStore: keyStore(), transports: { 'docker-service': { slice: async () => ({ ok: true }), check: async () => ({ ok: true }) } } });
  const res = await fresh.slice('/m.stl', '/o.gcode', {}, { destination: destination.id });
  assert.equal(res.code, 'secret-unreadable');
  assert.equal(res.canRetry, false);
});
