// Tests for the slice service and for both ways of using it: the calls its own
// web page makes, and the app's route (send the model, wait, download, check).
// A stand-in takes the slicing engine's place, so no real slicing is needed.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const service = require('../../engine/slice-service/server.cjs');
const logic = require('../../engine/slice-service/web/logic.js');
const viaService = require('../destinations/http.cjs');
const { jobSettings, finishDownload, partOf, failure, saneResult, argsFileText, KINDS } = require('../destinations/job.cjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-service-test-'));
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// The stand-in engine. It understands "version", "profiles" and "--args-file",
// and the first word of the model decides how the slice ends.
const FAKE = (modern) => `
const fs = require('node:fs');
const args = process.argv.slice(2);
const say = (o) => process.stdout.write('a line before the answer\\n' + JSON.stringify(o) + '\\n');
if (args[0] === 'version') { say({ ok: true, engine_version: '02.09.02.65', fork_commit: 'test', mode: 'full', plate_protocol: ${modern ? 1 : 0} }); return; }
if (args[0] === 'profiles') {
  const i = args.indexOf('--printer');
  if (i < 0) { say({ ok: true, printers: [{ name: 'Test Printer 0.4 nozzle', default_process: 'Fine', default_filaments: ['Test Ink'] }] }); return; }
  say({ ok: true, printer: args[i + 1], default_process: 'Fine', default_filament: 'Test Ink', filaments: [{ name: 'Test Ink' }], processes: [{ name: 'Fine' }] });
  return;
}
if (args[0] !== '--args-file') { say({ ok: false, error: 'unexpected call' }); process.exit(2); }
const words = fs.readFileSync(args[1], 'utf8').split('\\n').filter(Boolean);
const opt = (k) => { const i = words.indexOf(k); return i < 0 ? '' : words[i + 1]; };
const model = fs.readFileSync(words[1], 'utf8');
const sets = words.filter((w, i) => words[i - 1] === '--set');
process.stderr.write('a plain note\\n' + JSON.stringify({ percent: 40, text: 'Generating walls' }) + '\\n');
const finish = () => {
  if (model.startsWith('FAIL')) { say({ ok: false, code: 'bad-model', error: 'could not read the model' }); process.exit(1); }
  const out = opt('--out');
  fs.writeFileSync(out, '; sliced for ' + opt('--printer') + '\\n; ' + sets.join(' ') + '\\n' + model.toUpperCase() + '\\n');
  const odd = model.startsWith('ODD');
  say({ ok: true, gcode: out, printer: opt('--printer'), process: opt('--process') || 'Fine', filaments: ['Test Ink'],
    estimated_seconds: odd ? 6273455255191552 : 1231.9, estimated_time: odd ? '-2147483648s' : '20m 31s', filament_g: 3.72, layers: 100, mode: 'full', plate_protocol: ${modern ? 1 : 0},
    positioned_plate: words[1].endsWith('.bsgp'), startup_mode: opt('--startup-mode') || 'normal', plate_name: opt('--plate-name'), plate_settings: opt('--plate-settings') });
};
if (model.startsWith('HANG')) setTimeout(() => {}, 60000);
else if (model.startsWith('SLOW')) setTimeout(finish, 600);
else finish();
`;

async function start({ modern = false, ...options } = {}) {
  const dir = tmp();
  const fake = path.join(dir, 'fake-slicer.cjs');
  fs.writeFileSync(fake, FAKE(modern));
  const svc = service.createService({
    dataDir: path.join(dir, 'data'), slicerCommand: [process.execPath, fake], resources: path.join(dir, 'res'),
    key: 'test-key-0123456789', parallel: 2, ...options,
  });
  const addr = await svc.listen(0, '127.0.0.1');
  const url = `http://127.0.0.1:${addr.port}/`;
  const model = (name, text) => { const f = path.join(dir, name); fs.writeFileSync(f, text); return f; };
  return { svc, url, dir, model, dest: { id: 'd1', kind: 'docker-service', label: 'Workshop server', settings: { url, key: svc.key } } };
}

// What the page does, with fetch standing in for the browser.
const page = (url, key) => {
  const auth = key ? { Authorization: `Bearer ${key}` } : {};
  return {
    get: (p) => fetch(url + p, { headers: auth }),
    send: (name, body, settings = {}) => fetch(`${url}v1/jobs`, {
      method: 'POST', headers: { ...auth, 'X-Bsg-Job': logic.encodeJob({ name, ...settings }) }, body,
    }),
    post: (p) => fetch(url + p, { method: 'POST', headers: auth }),
    remove: (p) => fetch(url + p, { method: 'DELETE', headers: auth }),
    async until(id, states = ['done', 'failed']) {
      for (let i = 0; i < 200; i += 1) {
        const j = (await (await this.get(`v1/jobs/${id}`)).json()).job;
        if (states.includes(j.state)) return j;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error('the job did not finish');
    },
  };
};

test('names from an upload are made safe and keep letters of any language', () => {
  assert.equal(service.safeFileName('../../etc/passwd'), 'passwd');
  assert.equal(service.safeFileName('Cübe 20 mm.stl'), 'Cübe 20 mm.stl');
  assert.equal(service.safeFileName('a<b>:c|d?.stl'), 'a_b__c_d_.stl');
  assert.equal(service.safeFileName('...'), 'model');
  assert.equal(service.safeFileName('x'.repeat(300)).length, 120);
  assert.equal(service.gcodeName('Desk globe.STL'), 'Desk globe.gcode');
});

test('the engine arguments carry presets and only well formed overrides', () => {
  const args = service.jobArgs({
    resources: '/res', model: '/job/model.stl', out: '/job/out.gcode', dataDir: '/job/engine',
    settings: { printer: 'P 1', process: 'Fine', inks: ['A', 'B'], overrides: { sparse_infill_density: '25%', 'Bad Key': 1, nested: {} } },
  });
  assert.deepEqual(args.slice(0, 4), ['slice', '/job/model.stl', '--out', '/job/out.gcode']);
  assert.ok(args.join('\n').includes('--printer\nP 1\n--process\nFine\n--filament\nA\n--filament\nB'));
  assert.ok(args.includes('sparse_infill_density=25%'));
  assert.ok(!args.join(' ').includes('Bad Key') && !args.join(' ').includes('nested'));
});

test('a result with an impossible print time is not accepted', () => {
  for (const check of [service.saneResult, saneResult]) {
    assert.equal(check({ estimated_seconds: 1231.9, estimated_time: '20m 31s', filament_g: 3.7 }), true);
    assert.equal(check({ ok: true }), true);
    assert.equal(check({ estimated_seconds: 6273455255191552, estimated_time: '-2147483648s' }), false);
    assert.equal(check({ estimated_seconds: Number.NaN }), false);
    assert.equal(check({ estimated_seconds: -1 }), false);
    assert.equal(check({ estimated_time: '-5s' }), false);
  }
});

test('the page logic words, sorts and searches the lists', () => {
  assert.equal(logic.fmtBytes(1300), '1.3 KB');
  assert.equal(logic.fmtBytes(2211116), '2.1 MB');
  assert.equal(logic.fmtAgo(0, 30000), 'just now');
  assert.equal(logic.fmtAgo(0, 120000), '2 min ago');
  assert.equal(logic.resultLine({ estimated_time: '20m 31s', filament_g: 3.72, layers: 100 }), 'Prints in 20m 31s, 3.7 g of Ink, 100 layers');
  const jobs = [
    { id: 'a', state: 'done', created: 1, finished: 5, gcodeName: 'Cube.gcode', printer: 'P1', inks: ['PLA'] },
    { id: 'b', state: 'slicing', created: 3, percent: 40, text: 'Generating walls' },
    { id: 'c', state: 'waiting', created: 2 },
    { id: 'd', state: 'failed', created: 4, finished: 9, name: 'Bad.stl', error: 'Could not read the model' },
  ];
  const split = logic.splitJobs(jobs);
  assert.deepEqual(split.now.map((j) => j.id), ['c', 'b']);
  assert.deepEqual(split.done.map((j) => j.id), ['d', 'a']);
  assert.match(logic.jobText(jobs[0]), /Cube\.gcode.*P1.*PLA.*sliced/);
  assert.equal(logic.stateWords(jobs[1]), 'Generating walls 40%');
  assert.equal(logic.stateWords(jobs[2]), 'Waiting for a free slot');
  assert.equal(logic.modelAllowed('Thing.STL'), true);
  assert.equal(logic.modelAllowed('notes.txt'), false);
  assert.deepEqual(logic.newlySliced([{ id: 'b', state: 'slicing' }], [{ id: 'b', state: 'done' }, { id: 'z', state: 'done' }]), ['b']);
  const round = JSON.parse(Buffer.from(logic.encodeJob({ name: 'Cübe 模型.stl' }), 'base64url').toString('utf8'));
  assert.equal(round.name, 'Cübe 模型.stl');
});

test('the page and its kit are served with a strict content policy, everything else is refused', async () => {
  const { svc, url } = await start();
  try {
    for (const p of ['', 'index.html', 'app.css', 'app.js', 'logic.js', 'kit.css', 'kit.js', 'lib/match.js']) {
      const r = await fetch(url + p);
      assert.equal(r.status, 200, p);
      assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
    }
    const html = await (await fetch(url)).text();
    assert.ok(html.includes('Drop models here') && html.includes('Sliced files'));
    assert.ok(!/<script(?![^>]*\bsrc=)/.test(html), 'no inline script');
    for (const p of ['nope', 'server.cjs', '..%2fserver.cjs', 'v1/unknown']) assert.ok([401, 404].includes((await fetch(url + p)).status), p);
    assert.equal((await fetch(`${url}v1/health`)).status, 200);
  } finally { await svc.close(); }
});

test('nothing but the health check answers without the access key', async () => {
  const { svc, url } = await start();
  try {
    const anon = page(url, '');
    for (const p of ['v1/info', 'v1/jobs', 'v1/profiles', 'v1/jobs/0123456789abcdef01234567', 'v1/jobs/0123456789abcdef01234567/gcode']) {
      assert.equal((await anon.get(p)).status, 401, p);
    }
    assert.equal((await anon.send('a.stl', 'solid')).status, 401);
    assert.equal((await page(url, 'wrong-key').get('v1/info')).status, 401);
    assert.ok(!fs.readdirSync(path.join(svc.dataDir, 'jobs')).length, 'nothing was stored');
  } finally { await svc.close(); }
});

test('the page route: drop, list, search text, download with a checksum, try again, remove', async () => {
  const { svc, url } = await start();
  try {
    const p = page(url, svc.key);
    const info = await (await p.get('v1/info')).json();
    assert.equal(info.engine.version, '02.09.02.65');
    assert.deepEqual(info.models, ['.stl', '.obj']);
    const printers = await (await p.get('v1/profiles')).json();
    assert.equal(printers.printers[0].name, 'Test Printer 0.4 nozzle');
    const presets = await (await p.get(`v1/profiles?printer=${encodeURIComponent('Test Printer 0.4 nozzle')}`)).json();
    assert.equal(presets.default_process, 'Fine');

    const sent = await p.send('Desk glöbe.stl', 'solid globe', { printer: 'Test Printer 0.4 nozzle', overrides: { sparse_infill_density: '25%' } });
    assert.equal(sent.status, 201);
    const made = (await sent.json()).job;
    assert.equal(made.gcodeName, 'Desk glöbe.gcode');
    const done = await p.until(made.id);
    assert.equal(done.state, 'done');
    assert.equal(done.result.estimated_time, '20m 31s');
    assert.equal(done.process, 'Fine', 'a preset left out is filled in from the engine');
    assert.match(logic.jobText(done), /Desk glöbe\.gcode.*Test Printer.*Test Ink/);

    const file = await p.get(`v1/jobs/${made.id}/gcode`);
    assert.equal(file.status, 200);
    const body = Buffer.from(await file.arrayBuffer());
    assert.equal(file.headers.get('x-bsg-sha256'), sha(body));
    assert.equal(done.sha256, sha(body));
    assert.equal(Number(file.headers.get('content-length')), body.length);
    assert.match(file.headers.get('content-disposition'), /filename\*=UTF-8''Desk%20gl%C3%B6be\.gcode/);
    assert.ok(body.toString().includes('sparse_infill_density=25%') && body.toString().includes('SOLID GLOBE'));

    const bad = (await (await p.send('Broken.stl', 'FAIL please')).json()).job;
    const failed = await p.until(bad.id);
    assert.equal(failed.state, 'failed');
    assert.equal(failed.code, 'bad-model');
    assert.equal(failed.error, 'Could not read the model');
    assert.equal((await p.get(`v1/jobs/${bad.id}/gcode`)).status, 409);
    const again = await p.post(`v1/jobs/${bad.id}/retry`);
    assert.equal(again.status, 200);
    assert.equal((await p.until(bad.id)).state, 'failed');

    const list = await (await p.get('v1/jobs')).json();
    assert.deepEqual(list.jobs.map((j) => j.id).sort(), [made.id, bad.id].sort());
    assert.equal((await p.remove(`v1/jobs/${made.id}`)).status, 200);
    assert.equal((await p.get(`v1/jobs/${made.id}`)).status, 404);
    assert.ok(!fs.existsSync(path.join(svc.dataDir, 'jobs', made.id)), 'the files are gone too');
  } finally { await svc.close(); }
});

test('the page route refuses what cannot be sliced and says why', async () => {
  const { svc, url } = await start({ maxMb: 1 });
  try {
    const p = page(url, svc.key);
    const codes = async (r) => [r.status, (await r.json()).code];
    assert.deepEqual(await codes(await p.send('notes.txt', 'hello')), [415, 'bad-model']);
    assert.deepEqual(await codes(await fetch(`${url}v1/jobs`, { method: 'POST', headers: { Authorization: `Bearer ${svc.key}`, 'X-Bsg-Job': '%%%' }, body: 'x' })), [400, 'bad-job']);
    assert.deepEqual(await codes(await p.send('big.stl', Buffer.alloc(1048577))), [413, 'too-large']);
    const odd = (await (await p.send('odd.stl', 'ODD numbers')).json()).job;
    const res = await p.until(odd.id);
    assert.equal(res.state, 'failed');
    assert.equal(res.code, 'bad-result');
    assert.ok(!fs.existsSync(path.join(svc.dataDir, 'jobs', odd.id, 'engine')), 'the engine work folder is removed');
  } finally { await svc.close(); }
});

test('a slice that hangs is stopped and reported, and old slices are swept away', async () => {
  const { svc, url } = await start({ sliceTimeoutMs: 300 });
  try {
    const p = page(url, svc.key);
    const hang = (await (await p.send('hang.stl', 'HANG forever')).json()).job;
    const res = await p.until(hang.id);
    assert.equal(res.state, 'failed');
    assert.equal(res.code, 'timeout');
    svc.cleanup(Date.now() + 25 * 3600000);
    assert.equal((await p.get(`v1/jobs/${hang.id}`)).status, 404);
  } finally { await svc.close(); }
});

test('the app route: send, wait, download, check, and nothing is left on the service', async () => {
  const { svc, dir, model, dest } = await start();
  try {
    const seen = [];
    const out = path.join(dir, 'out', 'Cube.gcode');
    const res = await viaService.slice(dest, model('Cube.stl', 'SLOW cube'), out,
      jobSettings({ printer: 'Test Printer 0.4 nozzle', inks: ['Test Ink'] }, { overrides: { wall_loops: 3 } }),
      (m) => seen.push(m), { pollMs: 20 });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(res.gcode, out);
    assert.equal(res.estimated_time, '20m 31s');
    assert.equal(res.printer, 'Test Printer 0.4 nozzle');
    assert.deepEqual(res.destination, { id: 'd1', kind: 'docker-service', label: 'Workshop server' });
    const body = fs.readFileSync(out);
    assert.equal(res.sha256, sha(body));
    assert.ok(body.toString().includes('wall_loops=3') && body.toString().includes('SLOW CUBE'));
    assert.ok(!fs.existsSync(partOf(out)), 'no half file is left');
    assert.deepEqual([...new Set(seen.map((m) => m.phase))], ['send', 'slice', 'download']);
    assert.ok(seen.every((m) => m.percent >= 0 && m.percent <= 100 && typeof m.text === 'string'));
    assert.equal(res.cleaned, true);
    assert.deepEqual(fs.readdirSync(path.join(svc.dataDir, 'jobs')), [], 'the service keeps nothing');
  } finally { await svc.close(); }
});

test('the app route names the step when something goes wrong, and cleans up', async () => {
  const { svc, dir, model, dest } = await start();
  try {
    const out = path.join(dir, 'Bad.gcode');
    const failed = await viaService.slice(dest, model('Bad.stl', 'FAIL'), out, jobSettings(), null, { pollMs: 20 });
    assert.equal(failed.ok, false);
    assert.equal(failed.step, 'slice');
    assert.equal(failed.code, 'bad-model');
    assert.equal(failed.error, 'Could not read the model');
    assert.equal(failed.destination.label, 'Workshop server');
    assert.equal(failed.canFallBack, true);
    assert.equal(failed.cleaned, true);
    assert.ok(!fs.existsSync(out) && !fs.existsSync(partOf(out)));

    const slow = await viaService.slice(dest, model('Hang.stl', 'HANG'), out, jobSettings(), null, { pollMs: 20, waitMs: 200 });
    assert.equal(slow.step, 'slice');
    assert.equal(slow.code, 'timeout');
    assert.deepEqual(fs.readdirSync(path.join(svc.dataDir, 'jobs')), [], 'failed and timed out slices are removed from the service');

    const key = await viaService.slice({ ...dest, settings: { ...dest.settings, key: 'nope' } }, model('A.stl', 'a'), out, jobSettings(), null, {});
    assert.equal(key.step, 'send');
    assert.equal(key.code, 'unauthorized');

    const odd = await viaService.slice(dest, model('Odd.stl', 'ODD'), out, jobSettings(), null, { pollMs: 20 });
    assert.equal(odd.code, 'bad-result');

    const text = await viaService.slice(dest, model('notes.txt', 'a'), out, jobSettings(), null, {});
    assert.equal(text.step, 'send');
    assert.equal(text.code, 'bad-model');

    const address = await viaService.slice({ ...dest, settings: { url: 'ftp://example.invalid/' } }, model('B.stl', 'b'), out, jobSettings(), null, {});
    assert.equal(address.code, 'bad-address');
  } finally { await svc.close(); }
  const closed = await start();
  await closed.svc.close();
  const off = await viaService.slice(closed.dest, closed.model('C.stl', 'c'), path.join(closed.dir, 'C.gcode'), jobSettings(), null, {});
  assert.equal(off.step, 'send');
  assert.equal(off.code, 'unreachable');
});

test('the app route throws a download away when its checksum is wrong', async () => {
  // A stand-in service that hands out a different file than the one it sliced.
  const id = 'a'.repeat(24);
  let removed = 0;
  const real = Buffer.from('; the sliced file\n');
  const server = http.createServer((req, res) => {
    const json = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    const job = { id, state: 'done', percent: 100, sha256: sha(real), result: { ok: true, estimated_seconds: 60, estimated_time: '1m' } };
    req.resume();
    req.on('end', () => {
      if (req.method === 'POST' && req.url === '/v1/jobs') return json(201, { ok: true, job: { ...job, state: 'waiting' } });
      if (req.method === 'GET' && req.url === `/v1/jobs/${id}`) return json(200, { ok: true, job });
      if (req.method === 'GET' && req.url === `/v1/jobs/${id}/gcode`) { res.writeHead(200, { 'X-Bsg-Sha256': sha(real) }); return res.end('; something else\n'); }
      if (req.method === 'DELETE') { removed += 1; return json(200, { ok: true }); }
      return json(404, { ok: false });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const dir = tmp();
    const model = path.join(dir, 'm.stl'); fs.writeFileSync(model, 'm');
    const out = path.join(dir, 'm.gcode');
    fs.writeFileSync(out, 'an older slice');
    const res = await viaService.slice({ id: 'x', kind: 'docker-service', label: 'Stand-in', settings: { url: `http://127.0.0.1:${server.address().port}`, key: 'k' } },
      model, out, jobSettings(), null, { pollMs: 10 });
    assert.equal(res.ok, false);
    assert.equal(res.step, 'download');
    assert.equal(res.code, 'checksum');
    assert.ok(!fs.existsSync(partOf(out)), 'the wrong file is thrown away');
    assert.equal(fs.readFileSync(out, 'utf8'), 'an older slice', 'and never takes the place of a good one');
    assert.equal(removed, 1, 'the service is still asked to remove the slice');
  } finally { await new Promise((r) => server.close(r)); }
});

test('testing a destination tells a slice service from any other address', async () => {
  const { svc, dest } = await start();
  try {
    const ok = await viaService.check(dest);
    assert.equal(ok.ok, true);
    assert.equal(ok.engine.version, '02.09.02.65');
    const wrongKey = await viaService.check({ ...dest, settings: { ...dest.settings, key: 'x' } });
    assert.equal(wrongKey.code, 'unauthorized');
  } finally { await svc.close(); }
  const other = http.createServer((_q, res) => { res.writeHead(200); res.end('hello'); });
  await new Promise((r) => other.listen(0, '127.0.0.1', r));
  try {
    const no = await viaService.check({ kind: 'docker-service', settings: { url: `http://127.0.0.1:${other.address().port}` } });
    assert.equal(no.ok, false);
    assert.equal(no.code, 'not-a-service');
  } finally { await new Promise((r) => other.close(r)); }
  assert.equal(viaService.baseUrl('javascript:alert(1)'), null);
  assert.equal(viaService.baseUrl('http://user:pw@host/'), null);
  assert.equal(String(viaService.baseUrl('https://slice.example/base')), 'https://slice.example/base/');
});

test('shared destination helpers: failures, settings, argument files and the checksum rule', async () => {
  assert.deepEqual(Object.keys(KINDS), ['local', 'github-actions', 'aws', 'docker-service', 'windows-vm', 'docker-ssh']);
  const f = failure({ id: 'a', kind: 'aws', label: 'Cloud' }, 'download', 'checksum', 'the file is wrong');
  assert.deepEqual([f.ok, f.step, f.stepLabel, f.error, f.canFallBack], [false, 'download', 'Downloading the sliced file', 'The file is wrong', true]);
  const s = jobSettings({ printer: 'P', process: 'F', inks: ['A', '', 'bad\nname'] }, { overrides: { a: 1, 'B c': 2, d: { e: 1 }, f: 'x\ny' } });
  assert.deepEqual(s, { printer: 'P', process: 'F', inks: ['A'], overrides: { a: '1' } });
  assert.equal(argsFileText({ model: '/j/model.stl', out: '/j/out.gcode', resources: '/r', dataDir: '/j/e', settings: s }),
    'slice\n/j/model.stl\n--out\n/j/out.gcode\n--resources\n/r\n--vendor\nBBL\n--printer\nP\n--process\nF\n--filament\nA\n--data-dir\n/j/e\n--set\na=1\n');
  const dir = tmp();
  const out = path.join(dir, 'x.gcode');
  fs.writeFileSync(partOf(out), 'good');
  assert.equal((await finishDownload(out, 'not a checksum')).code, 'no-checksum');
  fs.writeFileSync(partOf(out), 'good');
  assert.equal((await finishDownload(out, sha('bad'))).code, 'checksum');
  assert.ok(!fs.existsSync(partOf(out)) && !fs.existsSync(out));
  fs.writeFileSync(partOf(out), 'good');
  const ok = await finishDownload(out, sha('good').toUpperCase());
  assert.deepEqual([ok.ok, ok.bytes, fs.readFileSync(out, 'utf8')], [true, 4, 'good']);
});

test('positioned plate settings reach the full service or fail before upload on an older engine', async () => {
  for (const modern of [false, true]) {
    const { svc, dir, model, dest } = await start({ modern });
    try {
      const plateSettings = { name: 'Plate 2 試', printSequence: 'by layer', firstLayerSequence: [2, 1], spiralMode: false };
      const settings = jobSettings({ inks: ['Test A', 'Test B'] }, { startupMode: 'express', positionedPlate: true, plateSettings });
      const out = path.join(dir, 'from-server.gcode');
      const result = await viaService.slice(dest, model('positioned.bsgp', 'plate'), out, settings, undefined, { pollMs: 25 });
      assert.equal(result.ok, modern);
      if (!modern) {
        assert.equal(result.code, 'plate-protocol');
        assert.equal(fs.existsSync(out), false);
      } else {
        assert.equal(result.plate_protocol, 1);
        assert.equal(result.positioned_plate, true);
        assert.equal(result.startup_mode, 'express');
        assert.equal(result.plate_name, plateSettings.name);
        assert.deepEqual(JSON.parse(result.plate_settings), {
          printSequence: 'by layer', spiralMode: false, firstLayerSequence: [2, 1],
        });
        assert.ok(fs.existsSync(out));
      }
    } finally {
      await svc.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});
