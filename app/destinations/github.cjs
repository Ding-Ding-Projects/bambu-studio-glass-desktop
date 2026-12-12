'use strict';
// Slicing on GitHub Actions, through the GitHub CLI (gh) signed in as the
// person on their own computer.
//
// Setting up (only when the person asks for it in the app):
//   1. Sign in with "gh auth login --web": the app shows the one-time code and
//      opens GitHub's device page; the token stays in gh's own store and the
//      app never sees it.
//   2. Make the public slicing repository on the person's account, put the
//      workflow and its sealing script in it, allow no outside actions, make a
//      32-byte key on this computer, give it to the repository as the BSG_KEY
//      secret and keep it here in the system key store.
// Each slice:
//   seal the model and settings -> draft release "job-<id>" -> start the Slice
//   workflow -> wait -> download the sealed sliced file -> open and check it ->
//   delete the release and the run.
// A run refused with "HTTP 422 ... disabled" means GitHub Actions is turned off
// for the account or the repository; the failure says which, by name, so the
// window can play the drumroll and then show it.
// SPDX-License-Identifier: AGPL-3.0-only
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const crypt = require('./github-template/crypt.cjs');
const {
  DEFAULT_WAIT_MS, sleep, failure, partOf, finishDownload, discard, progress, argsFileText, saneResult, sliceProtocolMatches,
} = require('./job.cjs');

const HOST = 'github.com';
const DEVICE_PAGE = 'https://github.com/login/device';
const DEFAULT_REPO = 'bsg-slicing';
const WORKFLOW = 'slice.yml';
const TEMPLATE = path.join(__dirname, 'github-template');
const SHORT_MS = 120000;
const okRepoName = (v) => typeof v === 'string' && /^[A-Za-z0-9._-]{1,100}$/.test(v) && !/^\.+$/.test(v);
const okLogin = (v) => typeof v === 'string' && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(v);

// The engine package the runner downloads: the same pinned Windows package the
// app's own build uses (engine/slicer, published by the Slicer workflow).
function engineRelease() {
  try {
    const e = JSON.parse(fs.readFileSync(path.join(__dirname, 'engine-release.json'), 'utf8'));
    if (/^bsg-slicer-[0-9a-f]{8}-r[0-9]{1,4}$/.test(e.tag) && /^[0-9a-f]{64}$/.test(e.sha256)) return e;
  } catch { /* not published yet */ }
  return null;
}

// Runs gh. Never throws; gives { code, out, err, timedOut, missing }.
function gh(args, { tools = {}, input, timeoutMs = SHORT_MS, signal, onErr } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(tools.gh || 'gh', args, {
        windowsHide: true, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
        // No prompts, no colour, no pager: the app reads what gh prints.
        env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_PAGER: '', CLICOLOR: '0' },
      });
    } catch (err) { resolve({ code: -1, out: '', err: String(err.message), missing: true }); return; }
    let out = ''; let err = ''; let done = false; let timedOut = false;
    const finish = (r) => { if (!done) { done = true; clearTimeout(timer); resolve(r); } };
    const giveUp = () => { try { child.kill(); } catch { /* gone */ } finish({ code: -1, out, err, timedOut }); };
    const timer = setTimeout(() => { timedOut = true; giveUp(); }, timeoutMs);
    if (signal) signal.addEventListener('abort', giveUp, { once: true });
    child.stdout.on('data', (d) => { out = (out + d).slice(-400000); });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => { err = (err + d).slice(-8000); if (onErr) onErr(err); });
    child.on('error', (e) => finish({ code: -1, out, err: String(e.message), missing: e.code === 'ENOENT' }));
    child.on('close', (code) => finish({ code: code === null ? -1 : code, out, err, timedOut }));
    if (input !== undefined) { child.stdin.on('error', () => {}); child.stdin.end(input); }
  });
}
const json = (r) => { try { return JSON.parse(r.out); } catch { return null; } };

// GitHub turned Actions off: "HTTP 422: Actions has been disabled for this
// user." or "... disabled for this repository". Gives who it was turned off for.
function actionsDisabled(text, owner, repo) {
  const t = String(text || '');
  if (!/HTTP 422/.test(t) || !/disabled/i.test(t)) return null;
  if (/repositor/i.test(t)) return { kind: 'repository', name: `${owner}/${repo}` };
  if (/organi[sz]ation/i.test(t)) return { kind: 'organization', name: owner };
  return { kind: 'user', name: owner };
}

// What else went wrong with gh, in words the person can act on.
function ghTrouble(r) {
  const e = `${r.err || ''}\n${r.out || ''}`;
  if (r.missing) return { code: 'no-gh', error: 'The GitHub CLI (gh) is not installed on this computer.', needsSetUp: true };
  if (/gh auth login|not logged in|HTTP 401|authentication required|Bad credentials/i.test(e)) {
    return { code: 'not-signed-in', error: 'The GitHub CLI is not signed in, or its sign-in ran out. Sign in again.', needsSignIn: true };
  }
  if (/rate limit/i.test(e)) return { code: 'rate-limited', error: 'GitHub asked to slow down. Try again in a few minutes.' };
  if (/HTTP 404|Not Found|could not find|release not found/i.test(e)) {
    return { code: 'no-repo', error: 'The slicing repository or its job was not found. Set it up again.', needsSetUp: true };
  }
  if (/HTTP 403/.test(e)) return { code: 'forbidden', error: 'GitHub refused the request. The sign-in may lack the workflow permission; sign in again.', needsSignIn: true };
  if (r.timedOut) return { code: 'unreachable', error: 'GitHub did not answer in time.' };
  if (/could not resolve|dial tcp|connection refused|no such host|timeout/i.test(e)) return { code: 'unreachable', error: 'GitHub could not be reached.' };
  return null;
}

// Is gh there and signed in, as whom, and may it change workflows?
async function signInState({ tools } = {}) {
  const v = await gh(['--version'], { tools });
  if (v.missing || v.code !== 0) return { ok: true, installed: false, signedIn: false };
  const s = await gh(['auth', 'status', '--hostname', HOST], { tools });
  if (s.code !== 0) return { ok: true, installed: true, signedIn: false };
  const scopesLine = `${s.out}\n${s.err}`.split('\n').find((l) => /Token scopes/i.test(l)) || '';
  const u = await gh(['api', 'user', '--jq', '.login'], { tools });
  const login = u.out.trim();
  if (u.code !== 0 || !okLogin(login)) return { ok: true, installed: true, signedIn: false };
  return { ok: true, installed: true, signedIn: true, login, canWriteWorkflows: /\bworkflow\b/.test(scopesLine) };
}

// The guided sign-in. onCode gets { code, url } as soon as gh prints the
// one-time code; openPage opens GitHub's device page (always the fixed address,
// never one read from gh's output). Resolves when the person has finished on
// GitHub, or gives up after 15 minutes.
async function signIn({ tools, onCode, openPage, signal, timeoutMs = 15 * 60000 } = {}) {
  const before = await signInState({ tools });
  if (!before.installed) return { ok: false, code: 'no-gh', error: 'The GitHub CLI (gh) is not installed on this computer.' };
  if (before.signedIn && before.canWriteWorkflows) return { ok: true, ...before, already: true };
  const args = before.signedIn
    ? ['auth', 'refresh', '--hostname', HOST, '--scopes', 'workflow']
    : ['auth', 'login', '--hostname', HOST, '--git-protocol', 'https', '--web', '--scopes', 'workflow'];
  let shown = false;
  const r = await gh(args, {
    tools, timeoutMs, signal,
    onErr: (text) => {
      if (shown) return;
      const m = /one-time code:\s*([A-Z0-9]{4}-[A-Z0-9]{4})/.exec(text);
      if (!m) return;
      shown = true;
      if (onCode) onCode({ code: m[1], url: DEVICE_PAGE });
      if (openPage) openPage(DEVICE_PAGE);
    },
  });
  if (r.timedOut) return { ok: false, code: 'timeout', error: 'The sign-in was not finished on GitHub in time. Start it again.' };
  if (signal && signal.aborted) return { ok: false, code: 'cancelled', error: 'The sign-in was stopped.' };
  const after = await signInState({ tools });
  if (!after.signedIn) return { ok: false, code: 'not-signed-in', error: 'The sign-in did not finish. Start it again.' };
  if (!after.canWriteWorkflows) return { ok: false, code: 'no-workflow-scope', error: 'GitHub did not give the workflow permission. Start the sign-in again and allow it.' };
  return { ok: true, ...after };
}

async function putFile(owner, repo, file, content, tools) {
  const name = `repos/${owner}/${repo}/contents/${file}`;
  const now = await gh(['api', name, '--jq', '.sha'], { tools });
  const sha = now.code === 0 ? now.out.trim() : '';
  const args = ['api', '-X', 'PUT', name, '-f', `message=Set up ${file}`, '-f', `content=${Buffer.from(content).toString('base64')}`];
  if (/^[0-9a-f]{40}$/.test(sha)) args.push('-f', `sha=${sha}`);
  return gh(args, { tools });
}

// Makes (or brings up to date) the slicing repository and its key. Only called
// when the person presses Set up in the app.
async function setUp(dest, { tools, keep, onStep } = {}) {
  const step = (n, text) => { if (onStep) onStep({ step: n, of: 5, text }); };
  const repo = String((dest.settings && dest.settings.repo) || DEFAULT_REPO);
  if (!okRepoName(repo)) return { ok: false, code: 'bad-settings', error: 'The repository name may use letters, digits, dots, dashes and underscores.' };
  step(1, 'Checking the GitHub sign-in');
  const who = await signInState({ tools });
  if (!who.installed) return { ok: false, code: 'no-gh', error: 'The GitHub CLI (gh) is not installed on this computer.' };
  if (!who.signedIn || !who.canWriteWorkflows) return { ok: false, code: 'not-signed-in', error: 'Sign in to GitHub first.', needsSignIn: true };
  const owner = who.login;

  step(2, 'Making the public slicing repository');
  const there = await gh(['api', `repos/${owner}/${repo}`], { tools });
  if (there.code === 0) {
    const ours = await gh(['api', `repos/${owner}/${repo}/contents/.github/workflows/${WORKFLOW}`, '--jq', '.name'], { tools });
    if (ours.code !== 0) return { ok: false, code: 'name-taken', error: `${owner}/${repo} already exists and is not a slicing repository. Choose another name.` };
  } else {
    const made = await gh(['api', '-X', 'POST', 'user/repos', '-f', `name=${repo}`, '-F', 'private=false', '-F', 'auto_init=true',
      '-F', 'has_issues=false', '-F', 'has_projects=false', '-F', 'has_wiki=false',
      '-f', 'description=Slicing on GitHub Actions for Bambu Studio Glass. Files are sealed before they arrive.'], { tools });
    if (made.code !== 0) { const t = ghTrouble(made); return { ok: false, ...(t || { code: 'setup-failed', error: 'The repository could not be made.' }) }; }
  }

  step(3, 'Putting the slicing workflow in it');
  for (const [file, src] of [['README.md', 'README.md'], ['.github/slice/crypt.cjs', 'crypt.cjs'], [`.github/workflows/${WORKFLOW}`, 'slice.yml']]) {
    const r = await putFile(owner, repo, file, fs.readFileSync(path.join(TEMPLATE, src)), tools);
    if (r.code !== 0) { const t = ghTrouble(r); return { ok: false, ...(t || { code: 'setup-failed', error: `${file} could not be put in the repository.` }) }; }
  }
  // No outside actions at all: the workflow only uses its own script and the runner's tools.
  const perm = await gh(['api', '-X', 'PUT', `repos/${owner}/${repo}/actions/permissions`, '-F', 'enabled=true', '-f', 'allowed_actions=local_only'], { tools });
  const off = actionsDisabled(perm.err, owner, repo);
  if (off) return { ...failure(dest, 'send', 'actions-disabled', `GitHub Actions is turned off for ${off.name}.`), disabled: off, drumroll: true, ok: false };
  await gh(['api', '-X', 'PUT', `repos/${owner}/${repo}/actions/permissions/workflow`, '-f', 'default_workflow_permissions=read', '-F', 'can_approve_pull_request_reviews=false'], { tools });

  step(4, 'Making the key on this computer');
  const key = crypto.randomBytes(32).toString('base64');
  const sec = await gh(['secret', 'set', 'BSG_KEY', '--repo', `${owner}/${repo}`, '--app', 'actions'], { tools, input: key });
  if (sec.code !== 0) { const t = ghTrouble(sec); return { ok: false, ...(t || { code: 'setup-failed', error: 'The key could not be given to the repository.' }) }; }
  step(5, 'Keeping the key in this computer\'s key store');
  const kept = await keep('key', key);
  if (!kept || !kept.ok) return { ok: false, code: 'no-key-store', error: (kept && kept.error) || 'The key could not be kept on this computer.' };
  return { ok: true, settings: { owner, repo }, url: `https://github.com/${owner}/${repo}` };
}

// Progress through the run, by the step GitHub says is running.
const STEP_AT = [
  ['Set up job', 22, 'Starting on GitHub Actions'], ['Check the job', 24], ['Get the sealing script', 26],
  ['Get the slicing engine', 30, 'Getting the slicing engine'], ['Get the job', 42, 'Getting the job'], ['Open the job', 46, 'Opening the job'],
  ['Slice', 50, 'Slicing on GitHub Actions'], ['Seal the sliced file', 74, 'Sealing the sliced file'], ['Hand the sliced file back', 78, 'Handing the sliced file back'],
];
function runProgress(run) {
  const steps = (((run && run.jobs) || [])[0] || {}).steps || [];
  let at = [20, 'Waiting for GitHub Actions'];
  for (const s of steps) {
    const hit = STEP_AT.find(([n]) => n === s.name);
    if (hit && s.status !== 'pending' && s.status !== 'queued') at = [hit[1], hit[2] || at[1]];
  }
  return at;
}

async function slice(dest, modelPath, outPath, sliceSettings, onProgress, { waitMs = DEFAULT_WAIT_MS, pollMs = 5000, signal, tools = {}, engine: pinned } = {}) {
  const st = dest.settings || {};
  const owner = st.owner; const repo = st.repo;
  if (!okLogin(owner) || !okRepoName(repo) || !st.key) return failure(dest, 'send', 'not-set-up', 'GitHub Actions is not set up yet. Press Set up.', { canRetry: false, needsSetUp: true });
  let key;
  try { key = crypt.keyFrom(st.key); } catch { return failure(dest, 'send', 'not-set-up', 'The key for GitHub Actions cannot be read. Set it up again.', { canRetry: false, needsSetUp: true }); }
  const engine = pinned === undefined ? engineRelease() : pinned;
  if (!engine) return failure(dest, 'send', 'no-engine-release', 'The slicing engine package for GitHub Actions is not published yet.', { canRetry: false });
  if (!fs.existsSync(modelPath)) return failure(dest, 'send', 'no-model', 'The model file could not be read.', { canRetry: false, canFallBack: false });

  const R = `${owner}/${repo}`;
  const job = crypto.randomBytes(8).toString('hex');
  const tag = `job-${job}`;
  const local = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-gh-'));
  let released = false; let runId = null;
  const give = (step, code, error, extra) => failure(dest, step, code, error, extra);
  const trouble = (step, r, fallbackCode, fallbackText) => {
    const off = actionsDisabled(r.err, owner, repo);
    if (off) return give(step, 'actions-disabled', `GitHub Actions is turned off for ${off.name}.`, { disabled: off, drumroll: true });
    const t = ghTrouble(r);
    return t ? give(step, t.code, t.error, { needsSignIn: !!t.needsSignIn, needsSetUp: !!t.needsSetUp, canRetry: !t.needsSetUp }) : give(step, fallbackCode, fallbackText);
  };
  const end = async (res) => {
    if (!res.ok) discard(outPath);
    try { fs.rmSync(local, { recursive: true, force: true }); } catch { /* best effort */ }
    let cleaned = true;
    if (released) cleaned = (await gh(['release', 'delete', tag, '-R', R, '--yes'], { tools })).code === 0;
    if (runId) await gh(['run', 'delete', String(runId), '-R', R], { tools });
    return { ...res, cleaned };
  };

  try {
    progress(onProgress, 'send', 2, 'Sealing the model');
    const ext = path.extname(modelPath).toLowerCase();
    const modelName = `model${/^\.[a-z0-9]{1,5}$/.test(ext) ? ext : '.stl'}`;
    const args = argsFileText({
      model: `job\\${modelName}`, out: 'job\\out.gcode', resources: 'engine\\resources', dataDir: 'job\\data', settings: sliceSettings,
    });
    const sealed = path.join(local, 'job.bin');
    fs.writeFileSync(sealed, crypt.seal(key, job, 'in', { model: modelName, args }, fs.readFileSync(modelPath)));

    progress(onProgress, 'send', 8, 'Sending the sealed model to GitHub');
    let r = await gh(['release', 'create', tag, sealed, '-R', R, '--draft', '--title', 'Slice job', '--notes', 'A sealed slice job. The app deletes it when the slice is back.'], { tools, timeoutMs: waitMs, signal });
    if (r.code !== 0) return end(trouble('send', r, 'send-failed', 'The sealed model could not be put on GitHub.'));
    released = true;

    progress(onProgress, 'slice', 18, 'Starting the slice on GitHub Actions');
    r = await gh(['workflow', 'run', WORKFLOW, '-R', R, '-f', `job=${job}`, '-f', `engine_tag=${engine.tag}`, '-f', `engine_sha256=${engine.sha256}`], { tools, signal });
    if (r.code !== 0) return end(trouble('slice', r, 'run-refused', 'GitHub Actions did not start the slice.'));

    const deadline = Date.now() + waitMs;
    let run = null;
    while (Date.now() < deadline && !(signal && signal.aborted)) {
      if (!runId) {
        r = await gh(['run', 'list', '-R', R, '--workflow', WORKFLOW, '--json', 'databaseId,displayTitle,status,conclusion', '-L', '30'], { tools, signal });
        const hit = (json(r) || []).find((x) => x.displayTitle === `slice ${job}`);
        if (hit) runId = hit.databaseId;
      }
      if (runId) {
        r = await gh(['run', 'view', String(runId), '-R', R, '--json', 'status,conclusion,jobs'], { tools, signal });
        run = json(r);
        if (run) {
          const [p, text] = runProgress(run);
          progress(onProgress, 'slice', p, text);
          if (run.status === 'completed') break;
        }
      }
      await sleep(pollMs, signal);
    }
    if (signal && signal.aborted) {
      if (runId) await gh(['run', 'cancel', String(runId), '-R', R], { tools });
      return end(give('slice', 'cancelled', 'The slice was stopped.'));
    }
    if (!run || run.status !== 'completed') {
      if (runId) await gh(['run', 'cancel', String(runId), '-R', R], { tools });
      return end(give('slice', 'timeout', `The slice took longer than ${Math.round(waitMs / 60000)} minutes on GitHub Actions and was stopped.`));
    }

    progress(onProgress, 'download', 82, 'Downloading the sealed sliced file');
    r = await gh(['release', 'download', tag, '-R', R, '--pattern', 'done.bin', '--dir', local], { tools, timeoutMs: waitMs, signal });
    const doneFile = path.join(local, 'done.bin');
    if (r.code !== 0 || !fs.existsSync(doneFile)) {
      const failed = (((run.jobs || [])[0] || {}).steps || []).find((s) => s.conclusion === 'failure');
      return end(give('slice', 'run-failed', `The slice run on GitHub Actions failed${failed ? ` at "${failed.name}"` : ''}.`));
    }
    let opened;
    try { opened = crypt.open(key, job, 'out', fs.readFileSync(doneFile)); } catch (err) { return end(give('download', 'unsealed', `${err.message} It was thrown away.`)); }
    const res = opened.header || {};
    if (!res.ok) return end(give('slice', res.code || 'slice-failed', res.error || 'The model could not be sliced.', { canRetry: res.code !== 'bad-model' }));
    if (!saneResult(res)) return end(give('slice', 'bad-result', 'The slicing engine gave a result that cannot be right. Try again.'));
    if (!sliceProtocolMatches(res, sliceSettings)) return end(give('slice', 'plate-protocol', 'Update this destination’s slicing engine so it can confirm the plate settings.'));
    discard(outPath);
    fs.writeFileSync(partOf(outPath), opened.body);
    const fin = await finishDownload(outPath, res.gcode_sha256);
    if (!fin.ok) return end(give('download', fin.code, fin.error));
    progress(onProgress, 'download', 100, 'Done');
    const { gcode_sha256: _sha, ...rest } = res;
    return end({ ...rest, ok: true, gcode: outPath, sha256: fin.sha256, bytes: fin.bytes, destination: { id: dest.id, kind: dest.kind, label: dest.label } });
  } catch (err) {
    return end(give('send', 'failed', err && err.message ? err.message : 'The slice did not finish.'));
  }
}

async function check(dest, { tools } = {}) {
  const who = await signInState({ tools });
  if (!who.installed) return { ok: false, code: 'no-gh', error: 'The GitHub CLI (gh) is not installed on this computer.' };
  if (!who.signedIn) return { ok: false, code: 'not-signed-in', error: 'The GitHub CLI is not signed in.', needsSignIn: true };
  const st = dest.settings || {};
  if (!okLogin(st.owner) || !okRepoName(st.repo) || !st.key) return { ok: false, code: 'not-set-up', error: 'GitHub Actions is not set up yet.', needsSetUp: true, login: who.login };
  const r = await gh(['api', `repos/${st.owner}/${st.repo}/actions/permissions`, '--jq', '.enabled'], { tools });
  if (r.code === 0 && r.out.trim() === 'false') {
    const name = `${st.owner}/${st.repo}`;
    return { ok: false, code: 'actions-disabled', error: `GitHub Actions is turned off for ${name}.`, disabled: { kind: 'repository', name }, drumroll: true };
  }
  if (r.code !== 0) { const t = ghTrouble(r); return { ok: false, ...(t || { code: 'not-ready', error: 'The slicing repository could not be read.' }) }; }
  return { ok: true, login: who.login, repository: `${st.owner}/${st.repo}`, engine: engineRelease() };
}

module.exports = { slice, check, setUp, signIn, signInState, actionsDisabled, engineRelease, runProgress, DEVICE_PAGE, DEFAULT_REPO };
