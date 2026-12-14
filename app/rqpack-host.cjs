'use strict';
// The PC side of Quick pack on a hosted machine: the GitHub CLI (gh), signed in
// as the person on this computer, makes a temporary public repository for one
// job, runs the Pack workflow on a hosted Windows runner and deletes the
// repository afterwards, whatever happened. See rqpack.cjs for the stream.
// SPDX-License-Identifier: AGPL-3.0-only
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const R = require('./rqpack.cjs');
const V = require('./vdisk.cjs');

const HOST = 'github.com';
const DEVICE_PAGE = 'https://github.com/login/device';
const WORKFLOW = 'rqpack.yml';
const TEMPLATE = path.join(__dirname, 'rqpack-template');
const SHORT_MS = 120000;
const okLogin = (v) => typeof v === 'string' && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(v);
const sleep = (ms, signal) => new Promise((res) => { const t = setTimeout(res, ms); if (signal) signal.addEventListener('abort', () => { clearTimeout(t); res(); }, { once: true }); });

// The files the runner needs, by their place in the repository.
const REPO_FILES = [
  ['README.md', path.join(TEMPLATE, 'README.md')],
  ['.github/rqpack/runner.cjs', path.join(TEMPLATE, 'runner.cjs')],
  ['.github/rqpack/rqpack.cjs', path.join(__dirname, 'rqpack.cjs')],
  ['.github/rqpack/vdisk.cjs', path.join(__dirname, 'vdisk.cjs')],
  ['.github/rqpack/ui/lib/vdisk-core.js', path.join(__dirname, 'ui', 'lib', 'vdisk-core.js')],
  [`.github/workflows/${WORKFLOW}`, path.join(TEMPLATE, WORKFLOW)],
];

// Runs gh. Never throws; gives { code, out, err, timedOut, missing }.
function gh(args, { tools = {}, input, timeoutMs = SHORT_MS, signal } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(tools.gh || 'gh', [...(tools.ghPre || []), ...args], {
        windowsHide: true, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
        env: { ...process.env, ...(tools.env || {}), GH_PROMPT_DISABLED: '1', NO_COLOR: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_PAGER: '', CLICOLOR: '0' },
      });
    } catch (err) { resolve({ code: -1, out: '', err: String(err.message), missing: true }); return; }
    let out = ''; let err = ''; let done = false; let timedOut = false;
    const finish = (r) => { if (!done) { done = true; clearTimeout(timer); resolve(r); } };
    const giveUp = () => { try { child.kill(); } catch { /* gone */ } finish({ code: -1, out, err, timedOut }); };
    const timer = setTimeout(() => { timedOut = true; giveUp(); }, timeoutMs);
    if (signal) signal.addEventListener('abort', giveUp, { once: true });
    child.stdout.on('data', (d) => { out = (out + d).slice(-400000); });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => { err = (err + d).slice(-8000); if (tools.onErr) tools.onErr(err); });
    child.on('error', (e) => finish({ code: -1, out, err: String(e.message), missing: e.code === 'ENOENT' }));
    child.on('close', (code) => finish({ code: code === null ? -1 : code, out, err, timedOut }));
    if (input !== undefined) { child.stdin.on('error', () => {}); child.stdin.end(input); }
  });
}
const json = (r) => { try { return JSON.parse(r.out); } catch { return null; } };
function trouble(r, fallback) {
  const e = `${r.err || ''}\n${r.out || ''}`;
  if (r.missing) return 'The GitHub CLI (gh) is not installed on this computer.';
  if (/gh auth login|not logged in|HTTP 401|Bad credentials/i.test(e)) return 'The GitHub CLI is not signed in, or its sign-in ran out. Sign in again.';
  if (/HTTP 422/.test(e) && /disabled/i.test(e)) return 'GitHub Actions is turned off for this account.';
  if (/rate limit/i.test(e)) return 'GitHub asked to slow down. Try again in a few minutes.';
  if (/HTTP 403/.test(e)) return 'GitHub refused the request. The sign-in may lack a permission; sign in again.';
  if (r.timedOut) return 'GitHub did not answer in time.';
  if (/could not resolve|dial tcp|connection refused|no such host/i.test(e)) return 'GitHub could not be reached.';
  return fallback;
}

// Is gh there, signed in, as whom, and may it change workflows and delete repositories?
async function signInState({ tools } = {}) {
  const v = await gh(['--version'], { tools });
  if (v.missing || v.code !== 0) return { installed: false, signedIn: false };
  const s = await gh(['auth', 'status', '--hostname', HOST], { tools });
  if (s.code !== 0) return { installed: true, signedIn: false };
  const scopes = (`${s.out}\n${s.err}`.split('\n').find((l) => /Token scopes/i.test(l)) || '');
  const u = await gh(['api', 'user', '--jq', '.login'], { tools });
  const login = u.out.trim();
  if (u.code !== 0 || !okLogin(login)) return { installed: true, signedIn: false };
  return { installed: true, signedIn: true, login, ready: /\bworkflow\b/.test(scopes) && /\bdelete_repo\b/.test(scopes) };
}
// The guided sign-in: onCode gets the one-time code as soon as gh prints it,
// and the app opens GitHub's device page (always the fixed address).
async function signIn({ tools = {}, onCode, openPage, signal } = {}) {
  const before = await signInState({ tools });
  if (!before.installed) return { ok: false, error: 'The GitHub CLI (gh) is not installed on this computer.' };
  if (before.signedIn && before.ready) return { ok: true, ...before, already: true };
  const args = before.signedIn
    ? ['auth', 'refresh', '--hostname', HOST, '--scopes', 'workflow,delete_repo']
    : ['auth', 'login', '--hostname', HOST, '--git-protocol', 'https', '--web', '--scopes', 'workflow,delete_repo'];
  let shown = false;
  const r = await gh(args, {
    timeoutMs: 15 * 60000, signal,
    tools: { ...tools, onErr: (text) => {
      if (shown) return;
      const m = /one-time code:\s*([A-Z0-9]{4}-[A-Z0-9]{4})/.exec(text);
      if (!m) return;
      shown = true;
      if (onCode) onCode({ code: m[1], url: DEVICE_PAGE });
      if (openPage) openPage(DEVICE_PAGE);
    } },
  });
  if (r.timedOut) return { ok: false, error: 'The sign-in was not finished on GitHub in time. Start it again.' };
  const after = await signInState({ tools });
  if (!after.signedIn) return { ok: false, error: 'The sign-in did not finish. Start it again.' };
  if (!after.ready) return { ok: false, error: 'GitHub did not give the workflow and delete repository permissions. Start the sign-in again and allow them.' };
  return { ok: true, ...after };
}

async function putFile(R_, file, content, tools) {
  return gh(['api', '-X', 'PUT', `repos/${R_}/contents/${file}`, '-f', `message=Add ${file}`, '-f', `content=${Buffer.from(content).toString('base64')}`], { tools });
}

// Which stage the run is at, by the step GitHub says is running.
const RUN_STEPS = { 'Check and decrypt': 3, 'Pack the VHDX': 3, 'Encrypt again': 4, 'Hand the parts back': 4 };
function runStage(run) {
  const steps = (((run && run.jobs) || [])[0] || {}).steps || [];
  let at = 3;
  for (const s of steps) if (s.name in RUN_STEPS && s.status !== 'pending' && s.status !== 'queued') at = RUN_STEPS[s.name];
  return at;
}

// The whole job. onStage({ n, state: 'now'|'done'|'bad', text }) for the eight
// stages, onLog(line) for the public log, onParts({ up, down }) for the part lists.
async function hostedPack(paths, { tools = {}, onStage = () => {}, onLog = () => {}, onParts = () => {}, signal, waitMs = 6 * 3600000, pollMs = 10000, clock } = {}) {
  const now = clock || (() => new Date().toLocaleTimeString('en-GB', { hour12: false, timeZone: 'America/Toronto' }));
  const lines = [];
  const log = (t) => { const l = `${now()}  ${t}`; lines.push(l); onLog(l); };
  const stage = (n, state, text) => onStage({ n, state, text });
  const c = V.collect(paths);
  if (!c.files.length) return { ok: false, error: 'There are no files to pack.' };
  if (c.total > V.PACK_LIMIT) return { ok: false, error: `The files come to ${R.gbText(c.total)}. Quick pack makes disks up to 256 GB.` };
  const who = await signInState({ tools });
  if (!who.installed) return { ok: false, error: 'The GitHub CLI (gh) is not installed on this computer.', needsSignIn: true };
  if (!who.signedIn || !who.ready) return { ok: false, error: 'Sign in to GitHub first, with the workflow and delete repository permissions.', needsSignIn: true };

  const job = crypto.randomBytes(8).toString('hex');
  const repo = `bsg-pack-${job}`;
  const RP = `${who.login}/${repo}`;
  const tag = `job-${job}`;
  const local = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-rq-'));
  const up = path.join(local, 'up'); const down = path.join(local, 'down');
  fs.mkdirSync(up); fs.mkdirSync(down);
  let made = false; let runId = null; let at = 0;
  const result = { ok: false, repository: RP };
  const fail = (n, error) => { stage(n, 'bad', 'Failed'); log(`Stopped at ${R.STAGES[n][0].toLowerCase()}.`); return Object.assign(result, { ok: false, stage: n, error }); };
  try {
    // 1 and 2: encrypt and split in one pass, with the hash of every original kept on this PC.
    stage(0, 'now', 'Working');
    log(`Job started: ${c.files.length} ${c.files.length === 1 ? 'file' : 'files'}, ${R.gbText(c.total)}.`);
    const password = R.makePassword();
    const want = new Map();
    for (const f of c.files) want.set(f.path, await R.sha256File(f.abs));
    const parts = await R.encrypt(R.bundleSource(c.files), password, R.partWriter(up, 'part'), { onStep: (p) => stage(0, 'now', `${Math.round(p * 100)}%`) });
    R.writeRecord(path.join(up, 'record.json'), parts, { files: c.files.length });
    stage(0, 'done', R.gbText(parts.reduce((s, p) => s + p.size, 0)));
    stage(1, 'done', `${parts.length} ${parts.length === 1 ? 'part' : 'parts'}`);
    log(`Encrypted and split into ${parts.length} ${parts.length === 1 ? 'part' : 'parts'}.`);
    onParts({ up: parts });
    if (signal && signal.aborted) return fail(1, 'The job was stopped.');

    // 3: the temporary repository, its scripts, its secret and the parts.
    at = 2; stage(2, 'now', 'Making the repository');
    let r = await gh(['api', '-X', 'POST', 'user/repos', '-f', `name=${repo}`, '-F', 'private=false', '-F', 'auto_init=true',
      '-F', 'has_issues=false', '-F', 'has_projects=false', '-F', 'has_wiki=false',
      '-f', 'description=Temporary: one Quick pack job for Bambu Studio Glass. Deleted when the disk is back.'], { tools, signal });
    if (r.code !== 0) return fail(2, trouble(r, 'The temporary repository could not be made.'));
    made = true;
    log('Temporary public repository made.');
    for (const [file, src] of REPO_FILES) {
      r = await putFile(RP, file, fs.readFileSync(src), tools);
      if (r.code !== 0) return fail(2, trouble(r, 'The packing scripts could not be put in the repository.'));
    }
    r = await gh(['api', '-X', 'PUT', `repos/${RP}/actions/permissions`, '-F', 'enabled=true', '-f', 'allowed_actions=local_only'], { tools });
    if (r.code !== 0) return fail(2, trouble(r, 'GitHub Actions could not be set for the repository.'));
    r = await gh(['secret', 'set', 'BSG_RQ_PASS', '--repo', RP, '--app', 'actions'], { tools, input: password });
    if (r.code !== 0) return fail(2, trouble(r, 'The job password could not be given to the repository.'));
    log('Job password set as the repository\'s Actions secret.');
    stage(2, 'now', 'Uploading the parts');
    r = await gh(['release', 'create', tag, ...parts.map((p) => path.join(up, p.name)), path.join(up, 'record.json'), '-R', RP, '--draft',
      '--title', 'Pack job', '--notes', 'Encrypted parts of one Quick pack job. The app deletes this repository when the disk is back.'], { tools, signal, timeoutMs: waitMs });
    if (r.code !== 0) return fail(2, trouble(r, 'The parts could not be uploaded.'));
    for (const p of parts) log(`${p.name} uploaded, ${R.gbText(p.size)}.`);
    stage(2, 'done', `${parts.length} uploaded`);

    // 4 and 5: the run. A new workflow can take a moment to be known, so the start is tried a few times.
    at = 3; stage(3, 'now', 'Starting');
    for (let i = 0; i < 12; i++) {
      r = await gh(['workflow', 'run', WORKFLOW, '-R', RP, '-f', `job=${job}`], { tools, signal });
      if (r.code === 0 || (signal && signal.aborted)) break;
      await sleep(5000, signal);
    }
    if (r.code !== 0) return fail(3, trouble(r, 'GitHub Actions did not start the run.'));
    log('Run started on a hosted Windows runner.');
    const deadline = Date.now() + waitMs;
    let run = null;
    while (Date.now() < deadline && !(signal && signal.aborted)) {
      if (!runId) {
        r = await gh(['run', 'list', '-R', RP, '--workflow', WORKFLOW, '--json', 'databaseId,displayTitle,status,conclusion', '-L', '20'], { tools, signal });
        const hit = (json(r) || []).find((x) => x.displayTitle === `pack ${job}`);
        if (hit) runId = hit.databaseId;
      }
      if (runId) {
        r = await gh(['run', 'view', String(runId), '-R', RP, '--json', 'status,conclusion,jobs'], { tools, signal });
        run = json(r);
        if (run) {
          const s = runStage(run);
          if (s === 4) { stage(3, 'done', 'Packed'); stage(4, 'now', 'Working'); at = 4; }
          if (run.status === 'completed') break;
        }
      }
      await sleep(pollMs, signal);
    }
    if (signal && signal.aborted) { if (runId) await gh(['run', 'cancel', String(runId), '-R', RP], { tools }); return fail(at, 'The job was stopped.'); }
    if (!run || run.status !== 'completed') { if (runId) await gh(['run', 'cancel', String(runId), '-R', RP], { tools }); return fail(at, 'The run took longer than its time limit and was stopped.'); }
    if (run.conclusion !== 'success') {
      const failed = (((run.jobs || [])[0] || {}).steps || []).find((s) => s.conclusion === 'failure');
      const n = failed && RUN_STEPS[failed.name] === 4 ? 4 : 3;
      return fail(n, `The run on the hosted runner failed${failed ? ` at "${failed.name}"` : ''}.`);
    }
    stage(3, 'done', 'Packed'); stage(4, 'done', 'Sealed');
    log('Runner packed the VHDX, checked every file and encrypted it again.');

    // 6: download and check each part against the runner's record.
    at = 5; stage(5, 'now', 'Downloading');
    r = await gh(['release', 'download', tag, '-R', RP, '--pattern', 'back-*.bin', '--pattern', 'back.json', '--dir', down], { tools, signal, timeoutMs: waitMs });
    if (r.code !== 0) return fail(5, trouble(r, 'The parts could not be downloaded.'));
    let back;
    try { back = R.readRecord(path.join(down, 'back.json'), 'back'); } catch (e) { return fail(5, e.message); }
    const bad = await R.checkParts(down, back, 'back');
    onParts({ up: parts, down: back.parts.map((p) => ({ ...p, bad: bad.find((b) => b.name === p.name) ? 'Does not match' : '' })) });
    if (bad.length) {
      for (const b of bad) log(`${b.name} ${b.why}.`);
      return fail(5, `${bad.length} of ${back.parts.length} parts failed their check. Nothing was decrypted.`);
    }
    stage(5, 'done', 'All match');
    log(`${back.parts.length} ${back.parts.length === 1 ? 'part' : 'parts'} downloaded, each matching its recorded hash.`);

    // 7: rejoin, decrypt beside the source, check every file against the originals.
    at = 6; stage(6, 'now', 'Working');
    const target = V.freeName(c.dir, c.base, 'vhdx');
    const temp = `${target}.part`;
    try {
      await R.decrypt(R.filesSource(R.partFiles(down, back)), password, R.fileWriter(temp), { onStep: (p) => stage(6, 'now', `${Math.round(p * 100)}%`) });
    } catch (e) { try { fs.rmSync(temp, { force: true }); } catch { /* gone */ } return fail(6, e.message); }
    let found;
    try { const m = V.blockMap(temp); try { found = V.fatFiles(m.readV); } finally { m.close(); } } catch (e) { fs.rmSync(temp, { force: true }); return fail(6, `The disk that came back cannot be read: ${e.message}`); }
    const differ = [];
    let matched = 0;
    for (const g of found) { if (want.get(g.path) === g.sha) matched++; else differ.push(g.path); }
    for (const p of want.keys()) if (!found.some((g) => g.path === p)) differ.push(p);
    if (fs.existsSync(target)) { fs.rmSync(temp, { force: true }); return fail(6, 'A file with the disk\'s name appeared meanwhile. Nothing was replaced.'); }
    fs.renameSync(temp, target);
    stage(6, matched === want.size && !differ.length ? 'done' : 'bad', `${matched} of ${want.size}`);
    log(`Rejoined and decrypted: ${matched} of ${want.size} files match by SHA-256.`);
    Object.assign(result, { ok: true, file: target, name: path.basename(target), files: want.size, matched, bad: differ, total: c.total, size: fs.statSync(target).size, parts: parts.length, back: back.parts.length });
    return result;
  } catch (e) {
    return fail(at, e && e.message ? e.message : 'The job did not finish.');
  } finally {
    try { fs.rmSync(local, { recursive: true, force: true }); } catch { /* best effort */ }
    // 8: the repository goes whatever happened, and is read back to make sure.
    if (made) {
      stage(7, 'now', 'Deleting');
      await gh(['api', '-X', 'DELETE', `repos/${RP}`], { tools });
      const still = await gh(['api', `repos/${RP}`, '--jq', '.full_name'], { tools });
      const gone = still.code !== 0 && /404|Not Found/i.test(`${still.err}${still.out}`);
      result.deleted = gone;
      stage(7, gone ? 'done' : 'bad', gone ? 'Gone' : 'Still there');
      log(gone ? 'Temporary repository deleted and confirmed gone.' : 'The temporary repository could not be deleted. Delete it on GitHub.');
    } else stage(7, 'done', 'Nothing made');
    result.log = lines;
    result.leaks = R.leaksNames(lines, c.files);
  }
}

// IPC. Only paths that exist on this PC are packed; the page asks the person before it starts.
function registerRqpackIpc({ ipcMain, shell, getWin, onDone = () => {}, tools }) {
  const allowed = (p) => { try { return path.isAbsolute(p) && fs.existsSync(p); } catch { return false; } };
  let busy = null;
  const send = (ch, v) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send(ch, v); };
  ipcMain.handle('rq:state', async () => ({ ...(await signInState({ tools })), busy: !!busy }));
  ipcMain.handle('rq:sign-in', async () => signIn({ tools, onCode: (c) => send('rq:code', c), openPage: (u) => { if (u === DEVICE_PAGE) shell.openExternal(u); } }));
  ipcMain.handle('rq:preflight', (_e, paths) => {
    try { const c = V.collect(paths.map(String)); return { ok: true, checks: R.preflight({ bytes: c.total }), files: c.files.length, total: c.total, target: path.basename(V.freeName(c.dir, c.base, 'vhdx')) }; } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('rq:start', async (_e, paths) => {
    if (busy) return { ok: false, error: 'A hosted pack is already running.' };
    const list = (Array.isArray(paths) ? paths : []).map(String);
    if (!list.length || !list.every((p) => allowed(p))) return { ok: false, error: 'Pick the files or folder to pack first.' };
    busy = new AbortController();
    try {
      const r = await hostedPack(list, { tools, signal: busy.signal, onStage: (s) => send('rq:stage', s), onLog: (l) => send('rq:log', l), onParts: (p) => send('rq:parts', p) });
      if (r.ok) onDone(r.file, r.bad.length ? `Packed on a hosted runner, ${r.bad.length} files differ` : 'Packed on a hosted runner and checked');
      return r;
    } finally { busy = null; }
  });
  ipcMain.handle('rq:stop', () => { if (busy) busy.abort(); return true; });
}

module.exports = { hostedPack, signIn, signInState, registerRqpackIpc, runStage, REPO_FILES, WORKFLOW, DEVICE_PAGE, gh };
