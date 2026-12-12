'use strict';
// Slicing on a Windows server on Amazon Web Services, through the AWS CLI
// signed in as the person on their own computer (a named profile; for single
// sign-on the person runs "aws sso login" themselves).
//
// What the person sets up once (docs/slicing/destinations.md): an S3 bucket,
// and a Windows EC2 instance with the engine package unpacked in C:\bsg, the
// AWS CLI, the Systems Manager agent, and a role that may read and write that
// bucket's bsg-jobs/ folder.
// Each slice: copy the model and an args file to s3://<bucket>/bsg-jobs/<id>/,
// run the engine on the instance with Systems Manager Run Command, wait, copy
// the answer, the sliced file and its SHA-256 back, check it, then delete the
// job's objects, whether the slice worked or not.
// SPDX-License-Identifier: AGPL-3.0-only
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const {
  DEFAULT_WAIT_MS, sleep, failure, partOf, finishDownload, discard, progress, argsFileText, saneResult, sliceProtocolMatches,
} = require('./job.cjs');

const DEFAULT_EXE = 'C:\\bsg\\bsg-slicer.exe';
const DEFAULT_RESOURCES = 'C:\\bsg\\resources';
const SHORT_MS = 120000;
const okWinPath = (v) => typeof v === 'string' && /^[A-Za-z]:\\(?:[A-Za-z0-9_.-]+\\)*[A-Za-z0-9_.-]+$/.test(v) && !v.includes('..');

function settings(dest) {
  const d = (dest && dest.settings) || {};
  const conf = {
    profile: String(d.profile || 'default').trim(),
    region: String(d.region || '').trim(),
    bucket: String(d.bucket || '').trim(),
    instance: String(d.instance || '').trim(),
    exe: String(d.exe || DEFAULT_EXE).trim(),
    resources: String(d.resources || DEFAULT_RESOURCES).trim(),
  };
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(conf.profile)) return { ok: false, error: 'The AWS CLI profile name is not valid.' };
  if (!/^[a-z]{2}(?:-[a-z]+)+-\d{1,2}$/.test(conf.region)) return { ok: false, error: 'The region must look like us-east-1.' };
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(conf.bucket) || conf.bucket.includes('..')) return { ok: false, error: 'The bucket name is not valid.' };
  if (!/^i-[0-9a-f]{8,17}$/.test(conf.instance)) return { ok: false, error: 'The instance ID must look like i-0123456789abcdef0.' };
  if (!okWinPath(conf.exe) || !/\.exe$/i.test(conf.exe)) return { ok: false, error: 'The engine must be a full path to bsg-slicer.exe in a folder with no spaces.' };
  if (!okWinPath(conf.resources)) return { ok: false, error: 'The profiles folder must be a full path with no spaces.' };
  return { ok: true, conf };
}

function aws(args, conf, { tools = {}, timeoutMs = SHORT_MS, signal } = {}) {
  return new Promise((resolve) => {
    let child;
    const all = [...args, '--profile', conf.profile, '--region', conf.region, '--no-cli-pager'];
    try {
      child = spawn(tools.aws || 'aws', all, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, AWS_PAGER: '' } });
    } catch (err) { resolve({ code: -1, out: '', err: String(err.message), missing: true }); return; }
    let out = ''; let err = ''; let done = false; let timedOut = false;
    const finish = (r) => { if (!done) { done = true; clearTimeout(timer); resolve(r); } };
    const giveUp = () => { try { child.kill(); } catch { /* gone */ } finish({ code: -1, out, err, timedOut }); };
    const timer = setTimeout(() => { timedOut = true; giveUp(); }, timeoutMs);
    if (signal) signal.addEventListener('abort', giveUp, { once: true });
    child.stdout.on('data', (d) => { out = (out + d).slice(-200000); });
    child.stderr.on('data', (d) => { err = (err + d).slice(-8000); });
    child.on('error', (e) => finish({ code: -1, out, err: String(e.message), missing: e.code === 'ENOENT' }));
    child.on('close', (code) => finish({ code: code === null ? -1 : code, out, err, timedOut }));
  });
}
const json = (r) => { try { return JSON.parse(r.out); } catch { return null; } };

function awsTrouble(r, conf) {
  const e = `${r.err || ''}`;
  if (r.missing) return { code: 'no-aws', error: 'The AWS CLI is not installed on this computer.' };
  if (/Unable to locate credentials|could not be found|ExpiredToken|InvalidClientTokenId|SSO session|Token has expired|sso login/i.test(e)) {
    return { code: 'not-signed-in', error: `The AWS CLI profile ${conf.profile} is not signed in, or its sign-in ran out. Sign in with the AWS CLI and try again.`, needsSignIn: true };
  }
  if (/NoSuchBucket/i.test(e)) return { code: 'no-bucket', error: `The bucket ${conf.bucket} was not found.` };
  if (/InvalidInstanceId|not in a valid state|TargetNotConnected/i.test(e)) {
    return { code: 'instance-not-ready', error: `The instance ${conf.instance} is not running or not connected to Systems Manager.` };
  }
  if (/AccessDenied|UnauthorizedOperation|not authorized/i.test(e)) return { code: 'forbidden', error: 'AWS refused the request. The profile may lack the permission it needs.' };
  if (r.timedOut) return { code: 'unreachable', error: 'AWS did not answer in time.' };
  if (/Could not connect|EndpointConnectionError|Connection was closed/i.test(e)) return { code: 'unreachable', error: 'AWS could not be reached.' };
  return null;
}

// The commands the instance runs. Every value in them was checked above.
function script(conf, id, prefix, waitSeconds) {
  const dir = `$env:TEMP\\bsg-${id}`;
  return [
    "$ErrorActionPreference = 'Stop'",
    `$d = "${dir}"`,
    'New-Item -ItemType Directory -Force $d | Out-Null',
    `aws s3 cp "${prefix}" $d --recursive --only-show-errors`,
    'Set-Location $d',
    `$p = Start-Process -FilePath '${conf.exe}' -ArgumentList '--args-file','job.args' -NoNewWindow -PassThru -RedirectStandardOutput stdout.txt -RedirectStandardError stderr.txt`,
    `if (-not $p.WaitForExit(${waitSeconds * 1000})) { $p.Kill(); 'timeout' | Out-File -Encoding ascii stopped.txt; aws s3 cp stopped.txt "${prefix}stopped.txt" --only-show-errors }`,
    `aws s3 cp stdout.txt "${prefix}stdout.txt" --only-show-errors`,
    `if (Test-Path out.gcode) { (Get-FileHash -Algorithm SHA256 out.gcode).Hash.ToLower() | Out-File -Encoding ascii sha.txt; aws s3 cp out.gcode "${prefix}out.gcode" --only-show-errors; aws s3 cp sha.txt "${prefix}sha.txt" --only-show-errors }`,
    'Set-Location $env:TEMP',
    'Remove-Item -Recurse -Force $d',
  ];
}

async function check(dest, { tools } = {}) {
  const s = settings(dest);
  if (!s.ok) return { ok: false, code: 'bad-settings', error: s.error };
  const { conf } = s;
  let r = await aws(['sts', 'get-caller-identity', '--output', 'json'], conf, { tools });
  if (r.code !== 0) return { ok: false, ...(awsTrouble(r, conf) || { code: 'not-ready', error: 'The AWS CLI did not answer.' }) };
  r = await aws(['s3api', 'head-bucket', '--bucket', conf.bucket], conf, { tools });
  if (r.code !== 0) return { ok: false, ...(awsTrouble(r, conf) || { code: 'no-bucket', error: `The bucket ${conf.bucket} could not be reached.` }) };
  r = await aws(['ssm', 'describe-instance-information', '--filters', `Key=InstanceIds,Values=${conf.instance}`, '--output', 'json'], conf, { tools });
  const info = json(r);
  const one = info && Array.isArray(info.InstanceInformationList) ? info.InstanceInformationList[0] : null;
  if (r.code !== 0 || !one || one.PingStatus !== 'Online') return { ok: false, code: 'instance-not-ready', error: `The instance ${conf.instance} is not running or not connected to Systems Manager.` };
  if (one.PlatformType && one.PlatformType !== 'Windows') return { ok: false, code: 'not-windows', error: `The instance ${conf.instance} is not a Windows server.` };
  return { ok: true, instance: conf.instance };
}

async function slice(dest, modelPath, outPath, sliceSettings, onProgress, { waitMs = DEFAULT_WAIT_MS, pollMs = 3000, signal, tools = {} } = {}) {
  const s = settings(dest);
  if (!s.ok) return failure(dest, 'send', 'bad-settings', s.error, { canRetry: false });
  const { conf } = s;
  if (!fs.existsSync(modelPath)) return failure(dest, 'send', 'no-model', 'The model file could not be read.', { canRetry: false, canFallBack: false });
  const id = crypto.randomBytes(8).toString('hex');
  const prefix = `s3://${conf.bucket}/bsg-jobs/${id}/`;
  const local = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-aws-'));
  let sent = false; let commandId = null;
  const give = (step, code, error, extra) => failure(dest, step, code, error, extra);
  const trouble = (step, r, code, text) => {
    const t = awsTrouble(r, conf);
    return t ? give(step, t.code, t.error, t.needsSignIn ? { needsSignIn: true } : {}) : give(step, code, text);
  };
  const end = async (res) => {
    if (!res.ok) discard(outPath);
    try { fs.rmSync(local, { recursive: true, force: true }); } catch { /* best effort */ }
    let cleaned = true;
    if (sent) cleaned = (await aws(['s3', 'rm', prefix, '--recursive', '--only-show-errors'], conf, { tools })).code === 0;
    return { ...res, cleaned };
  };

  try {
    const ext = path.extname(modelPath).toLowerCase();
    const modelName = `model${/^\.[a-z0-9]{1,5}$/.test(ext) ? ext : '.stl'}`;
    fs.copyFileSync(modelPath, path.join(local, modelName));
    fs.writeFileSync(path.join(local, 'job.args'), argsFileText({ model: modelName, out: 'out.gcode', resources: conf.resources, dataDir: 'data', settings: sliceSettings }));
    progress(onProgress, 'send', 4, 'Sending the model to Amazon S3');
    sent = true;
    let r = await aws(['s3', 'cp', local, prefix, '--recursive', '--only-show-errors'], conf, { tools, timeoutMs: waitMs, signal });
    if (r.code !== 0) return end(trouble('send', r, 'send-failed', 'The model could not be copied to Amazon S3.'));

    progress(onProgress, 'slice', 18, 'Starting the slice on the AWS server');
    const waitSeconds = Math.max(60, Math.round(waitMs / 1000));
    const params = JSON.stringify({ commands: script(conf, id, prefix, waitSeconds), executionTimeout: [String(waitSeconds + 300)] });
    r = await aws(['ssm', 'send-command', '--instance-ids', conf.instance, '--document-name', 'AWS-RunPowerShellScript',
      '--comment', `Bambu Studio Glass slice ${id}`, '--timeout-seconds', '600', '--parameters', params, '--output', 'json'], conf, { tools, signal });
    const sentCmd = json(r);
    commandId = sentCmd && sentCmd.Command ? sentCmd.Command.CommandId : null;
    if (r.code !== 0 || !commandId) return end(trouble('slice', r, 'run-refused', 'The AWS server did not start the slice.'));

    const deadline = Date.now() + waitMs + 60000;
    let status = 'Pending';
    while (Date.now() < deadline && !(signal && signal.aborted)) {
      await sleep(pollMs, signal);
      r = await aws(['ssm', 'get-command-invocation', '--command-id', commandId, '--instance-id', conf.instance, '--output', 'json'], conf, { tools, signal });
      const inv = json(r);
      if (inv && inv.Status) status = inv.Status;
      if (['Success', 'Failed', 'TimedOut', 'Cancelled', 'Cancelling'].includes(status)) break;
      progress(onProgress, 'slice', status === 'InProgress' ? 40 : 22, status === 'InProgress' ? 'Slicing on the AWS server' : 'Waiting for the AWS server');
    }
    if (signal && signal.aborted) {
      await aws(['ssm', 'cancel-command', '--command-id', commandId], conf, { tools });
      return end(give('slice', 'cancelled', 'The slice was stopped.'));
    }
    if (!['Success', 'Failed'].includes(status)) {
      await aws(['ssm', 'cancel-command', '--command-id', commandId], conf, { tools });
      return end(give('slice', 'timeout', `The slice took longer than ${Math.round(waitMs / 60000)} minutes on the AWS server and was stopped.`));
    }

    progress(onProgress, 'download', 80, 'Downloading the sliced file');
    const back = path.join(local, 'back');
    fs.mkdirSync(back);
    for (const name of ['stopped.txt', 'stdout.txt', 'sha.txt']) await aws(['s3', 'cp', `${prefix}${name}`, path.join(back, name), '--only-show-errors'], conf, { tools, signal });
    if (fs.existsSync(path.join(back, 'stopped.txt'))) return end(give('slice', 'timeout', `The slice took longer than ${Math.round(waitMs / 60000)} minutes on the AWS server and was stopped.`));
    const lines = fs.existsSync(path.join(back, 'stdout.txt')) ? fs.readFileSync(path.join(back, 'stdout.txt'), 'utf8').trim().split(/\r?\n/) : [];
    let res = null;
    try { res = JSON.parse(lines.pop() || ''); } catch { res = null; }
    if (!res) return end(give('slice', 'run-failed', `The engine on the AWS server gave no answer (the command ${status === 'Failed' ? 'failed' : 'ended'}). Check that the engine is in ${conf.exe}.`));
    if (!res.ok) return end(give('slice', res.code || 'slice-failed', res.error || 'The model could not be sliced.', { canRetry: res.code !== 'bad-model' }));
    if (!saneResult(res)) return end(give('slice', 'bad-result', 'The slicing engine gave a result that cannot be right. Try again.'));
    if (!sliceProtocolMatches(res, sliceSettings)) return end(give('slice', 'plate-protocol', 'Update this destination’s slicing engine so it can confirm the plate settings.'));
    const sha = fs.existsSync(path.join(back, 'sha.txt')) ? fs.readFileSync(path.join(back, 'sha.txt'), 'utf8').replace(/^\uFEFF/, '').trim() : '';
    discard(outPath);
    r = await aws(['s3', 'cp', `${prefix}out.gcode`, partOf(outPath), '--only-show-errors'], conf, { tools, timeoutMs: waitMs, signal });
    if (r.code !== 0) return end(trouble('download', r, 'download-broken', 'The sliced file did not arrive.'));
    const fin = await finishDownload(outPath, sha);
    if (!fin.ok) return end(give('download', fin.code, fin.error));
    progress(onProgress, 'download', 100, 'Done');
    return end({ ...res, ok: true, gcode: outPath, sha256: fin.sha256, bytes: fin.bytes, destination: { id: dest.id, kind: dest.kind, label: dest.label } });
  } catch (err) {
    return end(give('send', 'failed', err && err.message ? err.message : 'The slice did not finish.'));
  }
}

module.exports = { slice, check, settings, script };
