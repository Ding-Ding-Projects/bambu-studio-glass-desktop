'use strict';
// A stand-in for the GitHub CLI, for tests of Quick pack on a hosted machine.
// It keeps repositories, secrets and draft releases in a folder (FAKE_GH_DIR),
// and "runs" the Pack workflow by running the scripts the app put in the
// repository, step by step, with the secret the app set. Nothing reaches GitHub.
// FAKE_GH_TAMPER=1 changes one byte of the first part on its way back.
// FAKE_GH_NO_DELETE=1 refuses to delete repositories.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = process.env.FAKE_GH_DIR;
const args = process.argv.slice(2);
const out = (t) => process.stdout.write(t);
const die = (t, code = 1) => { process.stderr.write(t); process.exit(code); };
const flag = (name) => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1]; };
const flags = (name) => args.flatMap((a, i) => (a === name ? [args[i + 1]] : []));
const repoDir = (full) => path.join(root, 'repos', full.replace('/', '__'));
const state = () => { try { return JSON.parse(fs.readFileSync(path.join(root, 'state.json'), 'utf8')); } catch { return { runs: [] }; } };
const keep = (s) => fs.writeFileSync(path.join(root, 'state.json'), JSON.stringify(s));
const glob = (pat) => new RegExp(`^${pat.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
const LOGIN = 'swiftie-test';

if (args[0] === '--version') { out('gh version 2.99.0 (stand-in)\n'); process.exit(0); }
if (args[0] === 'auth' && args[1] === 'status') { process.stderr.write("github.com\n  Logged in as swiftie-test\n  Token scopes: 'delete_repo', 'repo', 'workflow'\n"); process.exit(0); }

if (args[0] === 'api') {
  const method = flag('-X') || 'GET';
  const route = args.find((a, i) => i > 0 && !a.startsWith('-') && args[i - 1] !== '-X' && args[i - 1] !== '-f' && args[i - 1] !== '-F' && args[i - 1] !== '--jq');
  const field = (k) => [...flags('-f'), ...flags('-F')].map((v) => v.split('=')).find(([a]) => a === k);
  if (route === 'user') { out(`${LOGIN}\n`); process.exit(0); }
  if (route === 'user/repos' && method === 'POST') {
    const name = field('name')[1];
    const d = repoDir(`${LOGIN}/${name}`);
    if (fs.existsSync(d)) die('HTTP 422: name already exists on this account');
    fs.mkdirSync(path.join(d, 'files'), { recursive: true });
    fs.writeFileSync(path.join(d, 'repo.json'), JSON.stringify({ private: field('private')[1] === 'true' }));
    out(`{"full_name":"${LOGIN}/${name}"}`); process.exit(0);
  }
  const m = /^repos\/([^/]+\/[^/]+)(?:\/(.*))?$/.exec(route || '');
  if (!m) die(`HTTP 404: Not Found (${route})`);
  const d = repoDir(m[1]);
  if (!fs.existsSync(d)) die('HTTP 404: Not Found');
  const rest = m[2] || '';
  if (!rest && method === 'DELETE') { if (process.env.FAKE_GH_NO_DELETE) die('HTTP 403: Must have admin rights to Repository.'); fs.rmSync(d, { recursive: true, force: true }); process.exit(0); }
  if (!rest) { out(`${m[1]}\n`); process.exit(0); }
  if (rest.startsWith('contents/') && method === 'PUT') {
    const f = path.join(d, 'files', rest.slice('contents/'.length));
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, Buffer.from(field('content')[1], 'base64'));
    out('{}'); process.exit(0);
  }
  if (rest.startsWith('actions/permissions')) { out('{}'); process.exit(0); }
  die('HTTP 404: Not Found');
}

if (args[0] === 'secret' && args[1] === 'set') {
  const d = repoDir(flag('--repo'));
  const value = fs.readFileSync(0, 'utf8');
  fs.writeFileSync(path.join(d, `secret-${args[2]}`), value);
  process.exit(0);
}

if (args[0] === 'release') {
  const d = repoDir(flag('-R'));
  if (!fs.existsSync(d)) die('HTTP 404: Not Found');
  const tag = args[2];
  const rel = path.join(d, 'releases', tag);
  if (args[1] === 'create') {
    fs.mkdirSync(rel, { recursive: true });
    for (const f of args.slice(3)) { if (f.startsWith('-')) break; fs.copyFileSync(f, path.join(rel, path.basename(f))); }
    process.exit(0);
  }
  if (args[1] === 'download') {
    if (!fs.existsSync(rel)) die('release not found');
    const dir = flag('--dir'); fs.mkdirSync(dir, { recursive: true });
    const pats = flags('--pattern').map(glob);
    for (const n of fs.readdirSync(rel)) {
      if (!pats.some((p) => p.test(n))) continue;
      const to = path.join(dir, n);
      fs.copyFileSync(path.join(rel, n), to);
      if (process.env.FAKE_GH_TAMPER && n === 'back-01.bin') { const b = fs.readFileSync(to); b[b.length >> 1] ^= 1; fs.writeFileSync(to, b); }
    }
    process.exit(0);
  }
  if (args[1] === 'upload') {
    for (const f of args.slice(3)) { if (f.startsWith('-')) break; fs.copyFileSync(f, path.join(rel, path.basename(f))); }
    process.exit(0);
  }
  if (args[1] === 'delete') { fs.rmSync(rel, { recursive: true, force: true }); process.exit(0); }
}

if (args[0] === 'workflow' && args[1] === 'run') {
  // Runs the steps of the Pack workflow with the scripts in the repository.
  const full = flag('-R'); const d = repoDir(full);
  const job = flag('-f').split('=')[1];
  const s = state();
  const id = 1000 + s.runs.length;
  const work = path.join(root, `runner-${id}`);
  fs.mkdirSync(work, { recursive: true });
  const env = { ...process.env, BSG_RQ_PASS: fs.readFileSync(path.join(d, 'secret-BSG_RQ_PASS'), 'utf8') };
  const tool = path.join(d, 'files', '.github', 'rqpack', 'runner.cjs');
  const rel = path.join(d, 'releases', `job-${job}`);
  const steps = [];
  const step = (name, fn) => {
    if (steps.some((x) => x.conclusion === 'failure')) { steps.push({ name, status: 'completed', conclusion: 'skipped' }); return; }
    let ok;
    try { ok = fn(); } catch { ok = false; }
    steps.push({ name, status: 'completed', conclusion: ok ? 'success' : 'failure' });
  };
  const node = (...a) => spawnSync(process.execPath, [tool, ...a], { cwd: work, env, encoding: 'utf8' }).status === 0;
  step('Check the job', () => /^[0-9a-f]{16}$/.test(job));
  step('Get the packing scripts', () => fs.existsSync(tool));
  step('Get the parts', () => { fs.mkdirSync(path.join(work, 'in')); for (const n of fs.readdirSync(rel)) if (/^part-|^record\.json$/.test(n)) fs.copyFileSync(path.join(rel, n), path.join(work, 'in', n)); return true; });
  step('Check and decrypt', () => node('unpack', 'in', 'work/files'));
  step('Pack the VHDX', () => node('pack', 'work/files'));
  step('Encrypt again', () => node('seal', 'work/pack.vhdx', 'out'));
  step('Hand the parts back', () => { for (const n of fs.readdirSync(path.join(work, 'out'))) fs.copyFileSync(path.join(work, 'out', n), path.join(rel, n)); return true; });
  const failed = steps.some((x) => x.conclusion === 'failure');
  s.runs.push({ databaseId: id, displayTitle: `pack ${job}`, status: 'completed', conclusion: failed ? 'failure' : 'success', jobs: [{ steps }], repo: full });
  keep(s);
  fs.rmSync(work, { recursive: true, force: true });
  process.exit(0);
}
if (args[0] === 'run' && args[1] === 'list') { out(JSON.stringify(state().runs.filter((r) => r.repo === flag('-R')))); process.exit(0); }
if (args[0] === 'run' && args[1] === 'view') { const r = state().runs.find((x) => String(x.databaseId) === args[2]); if (!r) die('run not found'); out(JSON.stringify(r)); process.exit(0); }
if (args[0] === 'run') process.exit(0);
die(`The stand-in does not know: ${args.join(' ')}`);
