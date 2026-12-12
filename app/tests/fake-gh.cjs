// A stand-in for the GitHub CLI and for GitHub itself, kept in a folder
// (FAKE_GH_DIR), so the GitHub Actions route can be tested end to end on one
// machine. "Running the workflow" opens the job with the real sealing script,
// runs the stand-in engine, seals the result and puts it on the release, as
// the real workflow does. FAKE_GH_TROUBLE picks a failure to play.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const crypt = require('../destinations/github-template/crypt.cjs');

const dir = process.env.FAKE_GH_DIR;
const trouble = process.env.FAKE_GH_TROUBLE || '';
const stateFile = path.join(dir, 'state.json');
const load = () => (fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : { signedIn: false, scopes: [], login: 'maker-one', repos: {}, nextRun: 100 });
const save = (s) => fs.writeFileSync(stateFile, JSON.stringify(s, null, 2));
const args = process.argv.slice(2);
fs.appendFileSync(path.join(dir, 'calls.log'), `${args.join(' ')}\n`);
const out = (t) => process.stdout.write(t);
const fail = (t, code = 1) => { process.stderr.write(`${t}\n`); process.exit(code); };
const flag = (name) => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1]; };
const fields = () => { const o = {}; args.forEach((a, i) => { if ((a === '-f' || a === '-F') && args[i + 1]) { const [k, ...v] = args[i + 1].split('='); o[k] = v.join('='); } }); return o; };
const s = load();
const repoOf = (full) => { const [o, r] = String(full).split('/'); return o === s.login ? s.repos[r] : null; };
const needSignIn = () => { if (!s.signedIn) fail('To get started with GitHub CLI, please run:  gh auth login', 4); };

const [a0, a1] = args;
if (a0 === '--version') { out('gh version 2.80.0 (stand-in)\n'); process.exit(0); }

if (a0 === 'auth' && a1 === 'status') {
  if (!s.signedIn) fail('You are not logged into any GitHub hosts. To log in, run: gh auth login');
  process.stderr.write(`github.com\n  ✓ Logged in to github.com account ${s.login} (keyring)\n  - Token scopes: ${s.scopes.map((x) => `'${x}'`).join(', ')}\n`);
  process.exit(0);
}
if (a0 === 'auth' && (a1 === 'login' || a1 === 'refresh')) {
  process.stderr.write('! First copy your one-time code: WXYZ-1234\nOpen this URL to continue in your web browser: https://evil.example/login\n');
  const until = Date.now() + 300; while (Date.now() < until) { /* the person is on GitHub */ }
  if (trouble === 'login-abandoned') fail('authentication was not completed');
  s.signedIn = true;
  s.scopes = trouble === 'no-workflow-scope' ? ['gist', 'read:org', 'repo'] : ['gist', 'read:org', 'repo', 'workflow'];
  save(s);
  process.stderr.write('✓ Authentication complete.\n');
  process.exit(0);
}

if (a0 === 'api') {
  needSignIn();
  const method = flag('-X') || 'GET';
  const name = args.find((x, i) => i > 0 && !x.startsWith('-') && !['-X', '-f', '-F', '--jq'].includes(args[i - 1]));
  const jq = flag('--jq');
  if (name === 'user') { out(`${s.login}\n`); process.exit(0); }
  if (name === 'user/repos' && method === 'POST') {
    const f = fields();
    s.repos[f.name] = { private: f.private === 'true', files: { 'README.md': 'init' }, secrets: {}, actions: true, allowed: 'all', releases: {}, runs: [] };
    save(s); out('{}'); process.exit(0);
  }
  let m = /^repos\/([^/]+)\/([^/]+)(\/.*)?$/.exec(name || '');
  if (!m) fail('gh: Not Found (HTTP 404)');
  const repo = repoOf(`${m[1]}/${m[2]}`);
  if (!repo) fail('gh: Not Found (HTTP 404)');
  const rest = m[3] || '';
  if (!rest) { out(JSON.stringify({ full_name: `${m[1]}/${m[2]}`, private: repo.private })); process.exit(0); }
  if ((m = /^\/contents\/(.+)$/.exec(rest))) {
    const file = m[1];
    if (method === 'PUT') { repo.files[file] = Buffer.from(fields().content, 'base64').toString('utf8'); save(s); out('{}'); process.exit(0); }
    if (!(file in repo.files)) fail('gh: Not Found (HTTP 404)');
    out(jq === '.sha' ? `${'a'.repeat(40)}\n` : `${path.basename(file)}\n`); process.exit(0);
  }
  if (rest === '/actions/permissions') {
    if (method === 'PUT') { const f = fields(); repo.allowed = f.allowed_actions; save(s); out('{}'); process.exit(0); }
    out(`${repo.actions}\n`); process.exit(0);
  }
  if (rest === '/actions/permissions/workflow') { repo.defaultPermissions = fields().default_workflow_permissions; save(s); process.exit(0); }
  fail('gh: Not Found (HTTP 404)');
}

if (a0 === 'secret' && a1 === 'set') {
  needSignIn();
  const repo = repoOf(flag('--repo'));
  if (!repo) fail('HTTP 404: Not Found');
  repo.secrets[args[2]] = fs.readFileSync(0, 'utf8');
  save(s); process.exit(0);
}

const R = flag('-R');
const repo = R ? repoOf(R) : null;

if (a0 === 'release') {
  needSignIn();
  if (!repo) fail('HTTP 404: Not Found (https://api.github.com/repos/x/y/releases)');
  const tag = args[2];
  const store = path.join(dir, 'releases', tag);
  if (a1 === 'create') {
    if (!args.includes('--draft')) fail('test expects a draft');
    fs.mkdirSync(store, { recursive: true });
    fs.copyFileSync(args[3], path.join(store, path.basename(args[3])));
    repo.releases[tag] = { draft: true };
    save(s); process.exit(0);
  }
  if (!repo.releases[tag]) fail('release not found');
  if (a1 === 'download') {
    const want = path.join(store, flag('--pattern'));
    if (!fs.existsSync(want)) fail('no assets to download');
    fs.copyFileSync(want, path.join(flag('--dir'), path.basename(want)));
    process.exit(0);
  }
  if (a1 === 'delete') { delete repo.releases[tag]; fs.rmSync(store, { recursive: true, force: true }); save(s); process.exit(0); }
}

// The run, as the real workflow does it.
function runWorkflow(run, job, key) {
  const work = fs.mkdtempSync(path.join(dir, 'runner-'));
  const store = path.join(dir, 'releases', `job-${job}`);
  try {
    crypt.openJob(crypt.keyFrom(key), job, path.join(store, 'job.bin'), path.join(work, 'job'));
    const text = fs.readFileSync(path.join(work, 'job', 'job.args'), 'utf8').split('\n')
      .map((w) => (w === 'engine\\resources' ? path.join(dir, 'resources') : w.replace(/\\/g, '/'))).join('\n');
    fs.writeFileSync(path.join(work, 'job', 'local.args'), text);
    const r = spawnSync(process.execPath, [path.join(__dirname, 'fake-ssh.cjs'), 'engine', '--args-file', path.join(work, 'job', 'local.args')], { cwd: work, encoding: 'utf8' });
    fs.writeFileSync(path.join(work, 'job', 'stdout.txt'), r.stdout);
    fs.writeFileSync(path.join(work, 'job', 'stderr.txt'), r.stderr);
  } catch { /* a job that does not open: the seal step says so */ }
  try {
    crypt.sealResult(crypt.keyFrom(key), job, path.join(work, 'job'), path.join(store, 'done.bin'));
  } catch { /* no done.bin: the run fails */ }
  fs.rmSync(work, { recursive: true, force: true });
}

if (a0 === 'workflow' && a1 === 'run') {
  needSignIn();
  if (!repo) fail('HTTP 404: Not Found');
  if (trouble === 'disabled-user') fail(`could not create workflow dispatch event: HTTP 422: Actions has been disabled for this user. (https://api.github.com/repos/${R}/actions/workflows/slice.yml/dispatches)`);
  if (trouble === 'disabled-repo') fail(`could not create workflow dispatch event: HTTP 422: Actions is disabled for this repository. (https://api.github.com/repos/${R}/actions/workflows/slice.yml/dispatches)`);
  if (trouble === 'no-dispatch') fail("could not create workflow dispatch event: HTTP 422: Workflow does not have 'workflow_dispatch' trigger");
  const f = fields();
  const id = s.nextRun++;
  repo.runs.push({ databaseId: id, displayTitle: `slice ${f.job}`, status: 'queued', conclusion: '', views: 0, job: f.job, engine: f.engine_tag });
  save(s);
  process.exit(0);
}

if (a0 === 'run') {
  needSignIn();
  if (!repo) fail('HTTP 404: Not Found');
  if (a1 === 'list') { out(JSON.stringify(repo.runs.map(({ databaseId, displayTitle, status, conclusion }) => ({ databaseId, displayTitle, status, conclusion })))); process.exit(0); }
  const run = repo.runs.find((x) => String(x.databaseId) === args[2]);
  if (!run) fail('HTTP 404: Not Found');
  if (a1 === 'view') {
    run.views += 1;
    let steps = [{ name: 'Set up job', status: 'completed', conclusion: 'success' }, { name: 'Slice', status: 'in_progress', conclusion: '' }];
    if (run.status !== 'completed' && run.views >= 2 && trouble !== 'hang') {
      run.status = 'completed';
      if (trouble === 'run-fails') {
        run.conclusion = 'failure';
        steps = [{ name: 'Set up job', status: 'completed', conclusion: 'success' }, { name: 'Get the slicing engine', status: 'completed', conclusion: 'failure' }];
      } else {
        runWorkflow(run, run.job, trouble === 'wrong-key' ? Buffer.alloc(32, 7).toString('base64') : repo.secrets.BSG_KEY);
        run.conclusion = 'success';
        steps = steps.map((x) => ({ ...x, status: 'completed', conclusion: 'success' }));
      }
      run.steps = steps;
    } else if (run.status !== 'completed') run.status = 'in_progress';
    save(s);
    out(JSON.stringify({ status: run.status, conclusion: run.conclusion, jobs: [{ steps: run.steps || steps }] }));
    process.exit(0);
  }
  if (a1 === 'cancel') { run.status = 'completed'; run.conclusion = 'cancelled'; run.cancelled = true; save(s); process.exit(0); }
  if (a1 === 'delete') { repo.runs = repo.runs.filter((x) => x !== run); save(s); process.exit(0); }
}

fail(`stand-in gh does not know: ${args.join(' ')}`);
