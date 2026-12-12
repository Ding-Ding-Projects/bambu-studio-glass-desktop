// Tests for slicing on GitHub Actions: the guided sign-in, setting up the
// slicing repository, the sealed files, a whole slice, and every failure the
// window has to show, the "Actions disabled" 422 above all. A stand-in for gh
// and for GitHub (tests/fake-gh.cjs) runs the real sealing script.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const github = require('../destinations/github.cjs');
const crypt = require('../destinations/github-template/crypt.cjs');
const { createDestinations } = require('../destinations/index.cjs');
const { partOf } = require('../destinations/job.cjs');

const ENGINE = { tag: 'bsg-slicer-c97a7f6e-r9', sha256: 'e'.repeat(64) };
const keyStore = {
  canEncrypt: async () => true,
  encrypt: async (t) => Buffer.from(`enc:${t}`).toString('base64'),
  decrypt: async (c) => Buffer.from(c, 'base64').toString().slice(4),
};

function setup(trouble = '') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-gh-test-'));
  fs.mkdirSync(path.join(dir, 'resources'));
  const gh = path.join(dir, 'gh');
  fs.writeFileSync(gh, `#!/bin/sh\nexec "${process.execPath}" "${path.join(__dirname, 'fake-gh.cjs')}" "$@"\n`);
  fs.chmodSync(gh, 0o755);
  process.env.FAKE_GH_DIR = dir;
  process.env.FAKE_GH_TROUBLE = trouble;
  const tools = { gh };
  const state = () => JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
  const calls = () => fs.readFileSync(path.join(dir, 'calls.log'), 'utf8');
  const model = (text) => { const f = path.join(dir, 'Bracket.stl'); fs.writeFileSync(f, text); return f; };
  return { dir, tools, state, calls, model };
}

// A place in the list, set up through the app's own steps, with the stand-in gh.
async function ready(trouble = '') {
  const t = setup('');
  await github.signIn({ tools: t.tools });
  const transports = {
    'github-actions': {
      validate: () => null,
      setUp: (d, o) => github.setUp(d, { ...o, tools: t.tools }),
      check: (d) => github.check(d, { tools: t.tools }),
      slice: (d, m, out, s, p, o) => github.slice(d, m, out, s, p, { ...o, tools: t.tools, pollMs: 10, engine: ENGINE }),
    },
  };
  const dests = createDestinations({ file: path.join(t.dir, 'destinations.json'), keyStore, transports });
  const saved = await dests.save({ kind: 'github-actions', label: 'GitHub Actions', settings: { repo: 'bsg-slicing', owner: 'someone-else', key: 'typed' } });
  assert.equal(saved.ok, true);
  assert.equal(saved.destination.settings.owner, undefined, 'the owner is never typed');
  dests.select(saved.destination.id);
  const up = await dests.setUp(saved.destination.id);
  assert.equal(up.ok, true, JSON.stringify(up));
  process.env.FAKE_GH_TROUBLE = trouble;
  return { ...t, dests, id: saved.destination.id };
}

test('sealed files open only with the same key, job and direction', () => {
  const key = crypto.randomBytes(32);
  const sealed = crypt.seal(key, '0123456789abcdef', 'in', { model: 'model.stl', args: 'x' }, Buffer.from('solid'));
  assert.equal(sealed.subarray(0, 5).toString(), 'BSGE1');
  assert.equal(sealed.includes(Buffer.from('solid')), false, 'the model is not readable in the sealed file');
  const back = crypt.open(key, '0123456789abcdef', 'in', sealed);
  assert.equal(back.body.toString(), 'solid');
  assert.equal(back.header.model, 'model.stl');
  assert.throws(() => crypt.open(crypto.randomBytes(32), '0123456789abcdef', 'in', sealed), /does not open/);
  assert.throws(() => crypt.open(key, 'fedcba9876543210', 'in', sealed), /does not open/);
  assert.throws(() => crypt.open(key, '0123456789abcdef', 'out', sealed), /does not open/);
  const bent = Buffer.from(sealed); bent[bent.length - 1] ^= 1;
  assert.throws(() => crypt.open(key, '0123456789abcdef', 'in', bent), /does not open/);
  assert.throws(() => crypt.keyFrom('short'), /32-byte/);
  assert.throws(() => crypt.seal(key, '../x', 'in', {}, Buffer.alloc(0)), /job id/);
});

test('the runner refuses a job whose model name is not one it made', () => {
  const key = crypto.randomBytes(32);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-crypt-'));
  const job = 'aaaaaaaaaaaaaaaa';
  fs.writeFileSync(path.join(dir, 'job.bin'), crypt.seal(key, job, 'in', { model: '../../evil.exe', args: 'x' }, Buffer.from('MZ')));
  assert.throws(() => crypt.openJob(key, job, path.join(dir, 'job.bin'), path.join(dir, 'out')), /not valid/);
  assert.equal(fs.existsSync(path.join(dir, 'evil.exe')), false);
});

test('the workflow only runs by hand for the owner, with no outside actions and no values in its scripts', () => {
  const yml = fs.readFileSync(path.join(__dirname, '../destinations/github-template/slice.yml'), 'utf8');
  const on = yml.slice(yml.indexOf('\non:'), yml.indexOf('\npermissions:'));
  assert.match(on, /workflow_dispatch:/);
  assert.doesNotMatch(on, /push|pull_request|schedule|workflow_run|issue/);
  assert.match(yml, /if: github\.event_name == 'workflow_dispatch' && github\.actor == github\.repository_owner/);
  assert.doesNotMatch(yml, /uses:/, 'no outside actions, not even checkout');
  const runs = yml.split('\n').filter((l) => !/^\s*([\w-]+:|#|- name:|if:)/.test(l) || /run:/.test(l));
  assert.equal(runs.some((l) => /\$\{\{\s*(inputs|github\.event)/.test(l)), false, 'inputs reach scripts only through the environment');
  assert.doesNotMatch(yml, /echo .*BSG_KEY|Write-Output .*BSG_KEY/);
  assert.match(yml, /1> job\/stdout\.txt 2> job\/stderr\.txt/, 'the engine\'s output is never printed');
});

test('guided sign-in shows the one-time code and opens only GitHub\'s own device page', async () => {
  const t = setup();
  let code = null; const opened = [];
  const r = await github.signIn({ tools: t.tools, onCode: (c) => { code = c; }, openPage: (u) => opened.push(u) });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.login, 'maker-one');
  assert.deepEqual(code, { code: 'WXYZ-1234', url: 'https://github.com/login/device' });
  assert.deepEqual(opened, ['https://github.com/login/device'], 'the address gh printed is never opened');
  assert.match(t.calls(), /auth login --hostname github\.com --git-protocol https --web --scopes workflow/);
  assert.equal((await github.signIn({ tools: t.tools })).already, true, 'signed in already: nothing to do');
});

test('a sign-in left unfinished or without the workflow permission is said plainly', async () => {
  let t = setup('login-abandoned');
  assert.equal((await github.signIn({ tools: t.tools })).code, 'not-signed-in');
  t = setup('no-workflow-scope');
  assert.equal((await github.signIn({ tools: t.tools })).code, 'no-workflow-scope');
  const missing = await github.signIn({ tools: { gh: path.join(t.dir, 'no-gh-here') } });
  assert.equal(missing.code, 'no-gh');
  assert.equal((await github.signInState({ tools: { gh: path.join(t.dir, 'no-gh-here') } })).installed, false);
});

test('set up makes a public repository with the workflow, local actions only, and a key made here', async () => {
  const t = await ready();
  const repo = t.state().repos['bsg-slicing'];
  assert.equal(repo.private, false, 'public, so runs do not use paid minutes');
  assert.equal(repo.allowed, 'local_only');
  assert.equal(repo.defaultPermissions, 'read');
  assert.ok(repo.files['.github/workflows/slice.yml'].includes('workflow_dispatch'));
  assert.ok(repo.files['.github/slice/crypt.cjs'].includes('aes-256-gcm'));
  assert.ok(repo.files['README.md'].includes('Bambu Studio Glass'));
  assert.equal(Buffer.from(repo.secrets.BSG_KEY, 'base64').length, 32);
  const disk = fs.readFileSync(path.join(t.dir, 'destinations.json'), 'utf8');
  assert.equal(disk.includes(repo.secrets.BSG_KEY), false, 'the key is kept encrypted here');
  assert.doesNotMatch(t.calls(), new RegExp(repo.secrets.BSG_KEY.replace(/[+/=]/g, '.')), 'the key is never on a command line');
  const view = t.dests.find(t.id);
  assert.equal(view.settings.owner, 'maker-one');
  assert.deepEqual(view.secrets, ['key']);
  assert.equal((await t.dests.check(t.id)).ok, true);
  // Running set up again brings the files up to date and makes a new key.
  const again = await t.dests.setUp(t.id);
  assert.equal(again.ok, true);
});

test('set up will not take over a repository that is not a slicing one', async () => {
  const t = setup();
  await github.signIn({ tools: t.tools });
  const s = t.state();
  s.repos.taken = { private: false, files: { 'README.md': 'mine' }, secrets: {}, actions: true, releases: {}, runs: [] };
  fs.writeFileSync(path.join(t.dir, 'state.json'), JSON.stringify(s));
  const r = await github.setUp({ settings: { repo: 'taken' } }, { tools: t.tools, keep: async () => ({ ok: true }) });
  assert.equal(r.code, 'name-taken');
  assert.match(r.error, /maker-one\/taken already exists/);
  assert.equal((await github.setUp({ settings: { repo: '../x' } }, { tools: t.tools })).code, 'bad-settings');
});

test('a slice goes sealed, runs, comes back, opens, checks out, and leaves nothing behind', async () => {
  const t = await ready();
  const out = path.join(t.dir, 'Bracket.gcode');
  const phases = new Set(); const texts = [];
  const res = await t.dests.slice(t.model('a bracket'), out, { printer: 'Bambu Lab A1 0.4 nozzle' }, { overrides: { wall_loops: '3' } }, (p) => { phases.add(p.phase); texts.push(p.text); });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.deepEqual([...phases], ['send', 'slice', 'download']);
  assert.ok(texts.includes('Slicing on GitHub Actions'));
  assert.equal(fs.readFileSync(out, 'utf8'), '; sliced for Bambu Lab A1 0.4 nozzle\nA BRACKET\n');
  assert.equal(res.sha256, crypto.createHash('sha256').update(fs.readFileSync(out)).digest('hex'));
  assert.equal(res.gcode_sha256, undefined);
  assert.equal(res.estimated_time, '20m 31s');
  assert.equal(res.cleaned, true);
  assert.equal(fs.existsSync(partOf(out)), false);
  const repo = t.state().repos['bsg-slicing'];
  assert.deepEqual(repo.releases, {}, 'the release is deleted');
  assert.deepEqual(repo.runs, [], 'the run is deleted');
  const log = t.calls();
  assert.match(log, /release create job-[0-9a-f]{16} \S+job\.bin -R maker-one\/bsg-slicing --draft/);
  assert.match(log, /workflow run slice\.yml -R maker-one\/bsg-slicing -f job=[0-9a-f]{16} -f engine_tag=bsg-slicer-c97a7f6e-r9 -f engine_sha256=e{64}/);
  assert.doesNotMatch(log, /a bracket|A BRACKET/i, 'the model never shows in a command');
});

test('Actions turned off for the account: the 422 gives the name for the drumroll', async () => {
  const t = await ready('disabled-user');
  const out = path.join(t.dir, 'x.gcode');
  const res = await t.dests.slice(t.model('fine'), out, {}, {}, () => {});
  assert.equal(res.ok, false);
  assert.equal(res.code, 'actions-disabled');
  assert.equal(res.drumroll, true);
  assert.deepEqual(res.disabled, { kind: 'user', name: 'maker-one' });
  assert.equal(res.step, 'slice');
  assert.equal(res.canRetry, true);
  assert.equal(res.canFallBack, true);
  assert.equal(res.error, 'GitHub Actions is turned off for maker-one.');
  assert.equal(res.cleaned, true);
  assert.deepEqual(t.state().repos['bsg-slicing'].releases, {}, 'the sealed model is taken back off GitHub');
});

test('Actions turned off for the repository names the repository; other 422s stay plain failures', async () => {
  let t = await ready('disabled-repo');
  let res = await t.dests.slice(t.model('fine'), path.join(t.dir, 'x.gcode'), {}, {}, () => {});
  assert.deepEqual(res.disabled, { kind: 'repository', name: 'maker-one/bsg-slicing' });
  t = await ready('no-dispatch');
  res = await t.dests.slice(t.model('fine'), path.join(t.dir, 'x.gcode'), {}, {}, () => {});
  assert.equal(res.code, 'run-refused');
  assert.equal(res.drumroll, undefined);
  assert.equal(github.actionsDisabled('HTTP 422: Validation Failed', 'a', 'b'), null);
  assert.deepEqual(github.actionsDisabled('HTTP 422: Actions has been disabled for this organization.', 'org', 'r'), { kind: 'organization', name: 'org' });
});

test('failures on GitHub come back with the step, and nothing half done is kept', async () => {
  let t = await ready('run-fails');
  let res = await t.dests.slice(t.model('fine'), path.join(t.dir, 'x.gcode'), {}, {}, () => {});
  assert.equal(res.code, 'run-failed');
  assert.match(res.error, /"Get the slicing engine"/);
  t = await ready('');
  res = await t.dests.slice(t.model('FAIL'), path.join(t.dir, 'x.gcode'), {}, {}, () => {});
  assert.equal(res.code, 'bad-model');
  assert.equal(res.step, 'slice');
  res = await t.dests.slice(t.model('ODD'), path.join(t.dir, 'x.gcode'), {}, {}, () => {});
  assert.equal(res.code, 'bad-result');
  t = await ready('wrong-key');
  const out = path.join(t.dir, 'x.gcode');
  fs.writeFileSync(out, 'older');
  res = await t.dests.slice(t.model('fine'), out, {}, {}, () => {});
  assert.equal(res.code, 'unsealed');
  assert.equal(fs.readFileSync(out, 'utf8'), 'older');
  assert.deepEqual(t.state().repos['bsg-slicing'].releases, {});
});

test('a run that does not finish in time is cancelled and tidied up', async () => {
  const t = await ready('hang');
  t.dests.setOptions({ waitMinutes: 1 });
  const res = await github.slice({ id: 'g', kind: 'github-actions', label: 'GitHub Actions', settings: { ...t.dests.find(t.id).settings, key: t.state().repos['bsg-slicing'].secrets.BSG_KEY } },
    t.model('fine'), path.join(t.dir, 'x.gcode'), {}, null, { tools: t.tools, pollMs: 10, waitMs: 300, engine: ENGINE });
  assert.equal(res.code, 'timeout');
  assert.match(t.calls(), /run cancel \d+/);
  assert.equal(res.cleaned, true);
});

test('not set up, not signed in, and no engine package are said plainly', async () => {
  const t = setup();
  const dest = { id: 'g', kind: 'github-actions', label: 'GitHub Actions', settings: {} };
  assert.equal((await github.slice(dest, t.model('x'), path.join(t.dir, 'x.gcode'), {}, null, { tools: t.tools })).code, 'not-set-up');
  const set = { ...dest, settings: { owner: 'maker-one', repo: 'bsg-slicing', key: crypto.randomBytes(32).toString('base64') } };
  assert.equal((await github.slice(set, t.model('x'), path.join(t.dir, 'x.gcode'), {}, null, { tools: t.tools, engine: null })).code, 'no-engine-release');
  const r = await github.slice(set, t.model('x'), path.join(t.dir, 'x.gcode'), {}, null, { tools: t.tools, engine: ENGINE });
  assert.equal(r.code, 'not-signed-in');
  assert.equal(r.needsSignIn, true);
  assert.equal((await github.check(set, { tools: t.tools })).code, 'not-signed-in');
});
