'use strict';
// Slicing on a machine the person reaches over SSH with their own keys:
//   docker-ssh  a Linux host with Docker, which runs the slice service's image
//               with the engine as its entry point (engine/slice-service/Dockerfile)
//   windows-vm  a Windows computer or virtual machine with OpenSSH Server and
//               the engine's Windows package unpacked in a folder
// Every slice: make a job folder there, copy the model and an args file in,
// run the engine, check the result, copy the sliced file back, check its
// checksum, then remove the job folder, whether the slice worked or not.
// The app never sees a password: ssh and scp use the person's own keys and
// run with BatchMode, so they fail instead of asking.
// SPDX-License-Identifier: AGPL-3.0-only
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const {
  DEFAULT_WAIT_MS, failure, partOf, finishDownload, discard, progress, argsFileText, saneResult, sliceProtocolMatches,
} = require('./job.cjs');

const JOBS = '.bsg-jobs';
// The image the person built on the host from engine/slice-service/Dockerfile.
const DEFAULT_IMAGE = 'bsg-slice-service:latest';
const DEFAULT_EXE = 'C:\\bsg\\bsg-slicer.exe';
const DEFAULT_RESOURCES = 'C:\\bsg\\resources';
const CONNECT_SECONDS = 15;
const SHORT_MS = 120000;

// Every part of a remote command is checked here, so no part needs quoting.
const okHost = (v) => typeof v === 'string' && /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,252})$|^\[[0-9A-Fa-f:.]{2,45}\]$/.test(v);
const okUser = (v) => typeof v === 'string' && /^[A-Za-z0-9._][A-Za-z0-9._-]{0,63}$/.test(v);
const okImage = (v) => typeof v === 'string' && /^[a-z0-9][a-z0-9._/:@-]{0,254}$/.test(v) && !v.includes('..');
// A Windows path with no spaces or shell characters works the same in cmd and in PowerShell.
const okWinPath = (v) => typeof v === 'string' && /^[A-Za-z]:\\(?:[A-Za-z0-9_.-]+\\)*[A-Za-z0-9_.-]+$/.test(v) && !v.includes('..');
const okKeyFile = (v) => typeof v === 'string' && path.isAbsolute(v) && !/[\0\r\n]/.test(v);

// The settings of one SSH destination, checked. Returns { ok, conf } or { ok: false, error }.
function settings(dest) {
  const d = { ...((dest && dest.settings) || {}), kind: dest && dest.kind };
  const kind = d.kind;
  if (kind !== 'docker-ssh' && kind !== 'windows-vm') return { ok: false, error: 'This is not an SSH destination.' };
  const host = String(d.host || '').trim();
  if (!okHost(host)) return { ok: false, error: 'The host name is not valid.' };
  const user = String(d.user || '').trim();
  if (!okUser(user)) return { ok: false, error: 'The user name is not valid.' };
  const port = d.port === undefined || d.port === '' ? 22 : Number(d.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, error: 'The port must be a number from 1 to 65535.' };
  const keyFile = d.keyFile ? String(d.keyFile) : '';
  if (keyFile && !okKeyFile(keyFile)) return { ok: false, error: 'The key file must be a full path.' };
  const conf = { kind, host, user, port, keyFile };
  if (kind === 'docker-ssh') {
    conf.image = String(d.image || DEFAULT_IMAGE).trim();
    if (!okImage(conf.image)) return { ok: false, error: 'The image name is not valid.' };
  } else {
    conf.exe = String(d.exe || DEFAULT_EXE).trim();
    conf.resources = String(d.resources || DEFAULT_RESOURCES).trim();
    if (!okWinPath(conf.exe) || !/\.exe$/i.test(conf.exe)) return { ok: false, error: 'The engine must be a full path to bsg-slicer.exe in a folder with no spaces, such as C:\\bsg\\bsg-slicer.exe.' };
    if (!okWinPath(conf.resources)) return { ok: false, error: 'The profiles folder must be a full path with no spaces, such as C:\\bsg\\resources.' };
  }
  return { ok: true, conf };
}

function common(conf) {
  const a = ['-o', 'BatchMode=yes', '-o', `ConnectTimeout=${CONNECT_SECONDS}`, '-o', 'ServerAliveInterval=30'];
  if (conf.keyFile) a.push('-i', conf.keyFile, '-o', 'IdentitiesOnly=yes');
  return a;
}
const target = (conf) => `${conf.user}@${conf.host}`;

// Runs ssh or scp. Never throws; gives { code, out, err, timedOut }.
function run(exe, args, { timeoutMs = SHORT_MS, signal, onErrLine } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      resolve({ code: -1, out: '', err: String(err.message), missing: true });
      return;
    }
    let out = ''; let err = ''; let pending = ''; let done = false; let timedOut = false;
    const finish = (res) => { if (!done) { done = true; clearTimeout(timer); resolve(res); } };
    const stop = () => { try { child.kill(); } catch { /* already gone */ } };
    // On a time-out or a stop, answer at once: a stuck child may hold its pipes open.
    const giveUp = () => { stop(); finish({ code: -1, out, err, timedOut }); };
    const timer = setTimeout(() => { timedOut = true; giveUp(); }, timeoutMs);
    if (signal) signal.addEventListener('abort', giveUp, { once: true });
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { out = (out + d).slice(-200000); });
    child.stderr.on('data', (d) => {
      pending += d;
      const lines = pending.split(/\r?\n/);
      pending = lines.pop();
      for (const line of lines) {
        if (onErrLine && onErrLine(line)) continue;
        err = (err + line + '\n').slice(-4000);
      }
    });
    child.on('error', (e) => finish({ code: -1, out, err: String(e.message), missing: e.code === 'ENOENT' }));
    child.on('close', (code) => finish({ code: code === null ? -1 : code, out, err: err + pending, timedOut }));
  });
}

// What went wrong with ssh itself, in words the person can act on.
function sshTrouble(r, tools) {
  const e = r.err || '';
  if (r.missing) return { code: 'no-ssh', error: `${tools} is not installed on this computer.` };
  // ssh itself fails with 255; any other code came from the command on the host.
  if (tools === 'ssh' && r.code !== 255) return null;
  if (/Host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED/i.test(e)) {
    return { code: 'host-key', error: 'This computer does not trust the host yet. Connect to it once with ssh in a terminal and check its key, then try again.' };
  }
  if (/Permission denied|Too many authentication failures/i.test(e)) return { code: 'unauthorized', error: 'The host did not accept the SSH key.' };
  if (/Could not resolve hostname|Name or service not known|No such host/i.test(e)) return { code: 'unreachable', error: 'The host name could not be found.' };
  if (/Connection refused|timed out|No route to host|Network is unreachable|Connection closed|Connection reset/i.test(e)) {
    return { code: 'unreachable', error: 'The host could not be reached.' };
  }
  return null;
}

// The engine's progress lines arrive on stderr, the result on the last line of stdout.
function progressReader(onProgress) {
  return (line) => {
    if (!line.startsWith('{')) return false;
    let msg;
    try { msg = JSON.parse(line); } catch { return false; }
    if (!msg || typeof msg.percent !== 'number') return false;
    progress(onProgress, 'slice', 20 + msg.percent * 0.6, String(msg.text || 'Slicing'));
    return true;
  };
}
function lastJson(text) {
  const lines = String(text || '').trim().split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return null;
  try { return JSON.parse(lines.pop()); } catch { return null; }
}

// Remote commands, one set for each kind. Paths are relative to the SSH user's
// home folder, where every SSH session starts.
function commands(conf, id) {
  if (conf.kind === 'docker-ssh') {
    const dir = `${JOBS}/${id}`;
    return {
      dir, sep: '/',
      make: `umask 077 && mkdir -p ${dir}`,
      slice: `docker run --rm --name bsg-${id} --network none --user "$(id -u):$(id -g)" -e HOME=/job `
        + `-v "$HOME/${dir}:/job" --entrypoint /opt/bsg/bin/bsg-slicer ${conf.image} --args-file /job/job.args`,
      stop: `docker rm -f bsg-${id}`,
      hash: `sha256sum ${dir}/out.gcode`,
      remove: `rm -rf ${dir}`,
      check: `docker run --rm --network none --entrypoint /opt/bsg/bin/bsg-slicer ${conf.image} version`,
      paths: (modelName) => ({
        model: `/job/${modelName}`, out: '/job/out.gcode', resources: '/opt/bsg/resources', dataDir: '/job/data',
      }),
    };
  }
  const dir = `${JOBS}\\${id}`;
  return {
    dir, sep: '\\',
    make: `cmd /c mkdir ${dir}`,
    slice: `${conf.exe} --args-file ${dir}\\job.args`,
    stop: null,
    hash: `certutil -hashfile ${dir}\\out.gcode SHA256`,
    remove: `cmd /c rmdir /s /q ${dir}`,
    check: `${conf.exe} version`,
    paths: (modelName) => ({
      model: `${dir}\\${modelName}`, out: `${dir}\\out.gcode`, resources: conf.resources, dataDir: `${dir}\\data`,
    }),
  };
}

// sha256sum prints "<hex>  <name>"; certutil prints a header line, the hash
// (older Windows puts spaces between its bytes), then a closing line.
function hashFrom(text) {
  for (const line of String(text || '').split(/\r?\n/)) {
    const hex = line.trim().split(/\s{2}|\t/)[0].replace(/\s+/g, '').toLowerCase();
    if (/^[a-f0-9]{64}$/.test(hex)) return hex;
  }
  return null;
}

const modelNameOf = (modelPath) => {
  const ext = path.extname(String(modelPath)).toLowerCase();
  return `model${/^\.[a-z0-9]{1,5}$/.test(ext) ? ext : '.stl'}`;
};

// Remote path as scp wants it: relative to home, always with forward slashes.
const scpPath = (conf, rel) => `${target(conf)}:${rel.replace(/\\/g, '/')}`;

async function check(dest, { tools = {}, signal } = {}) {
  const s = settings(dest);
  if (!s.ok) return { ok: false, code: 'bad-settings', error: s.error };
  const { conf } = s;
  const cmd = commands(conf, 'check');
  const sshExe = tools.ssh || 'ssh';
  const r = await run(sshExe, [...common(conf), '-p', String(conf.port), target(conf), cmd.check], { timeoutMs: SHORT_MS, signal });
  if (r.code !== 0) {
    const t = sshTrouble(r, 'ssh');
    if (t) return { ok: false, ...t };
    if (conf.kind === 'docker-ssh') {
      if (/command not found|not recognized|No such file/i.test(r.err)) return { ok: false, code: 'no-docker', error: 'Docker is not installed on the host.' };
      if (/permission denied.*docker|docker\.sock/i.test(r.err)) return { ok: false, code: 'no-docker-access', error: 'The SSH user may not use Docker on the host. Add the user to the docker group.' };
      if (/pull access denied|manifest unknown|not found/i.test(r.err)) return { ok: false, code: 'no-image', error: 'The host could not get the slice image.' };
    } else if (/not recognized|cannot find|No such file/i.test(r.err)) {
      return { ok: false, code: 'no-engine', error: `The engine was not found at ${conf.exe}.` };
    }
    return { ok: false, code: 'not-ready', error: 'The host did not run the slicing engine.' };
  }
  const v = lastJson(r.out);
  if (!v || !v.ok) return { ok: false, code: 'not-ready', error: 'The host did not run the slicing engine.' };
  return { ok: true, engine: { version: v.engine_version || null, fork: v.fork_commit || null, mode: v.mode || null } };
}

async function slice(dest, modelPath, outPath, sliceSettings, onProgress, { waitMs = DEFAULT_WAIT_MS, signal, tools = {} } = {}) {
  const s = settings(dest);
  if (!s.ok) return failure(dest, 'send', 'bad-settings', s.error, { canRetry: false });
  const { conf } = s;
  const sshExe = tools.ssh || 'ssh';
  const scpExe = tools.scp || 'scp';
  const id = crypto.randomBytes(8).toString('hex');
  const cmd = commands(conf, id);
  const sshArgs = (remote) => [...common(conf), '-p', String(conf.port), target(conf), remote];
  const scpArgs = (from, to) => ['-q', '-B', ...common(conf), '-P', String(conf.port), ...from, to];
  const local = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-ssh-'));
  let made = false;
  const give = (step, code, error, extra) => failure(dest, step, code, error, extra);

  const tidy = async () => {
    try { fs.rmSync(local, { recursive: true, force: true }); } catch { /* best effort */ }
    if (!made) return true;
    const r = await run(sshExe, sshArgs(cmd.remove), { timeoutMs: SHORT_MS });
    return r.code === 0;
  };
  const end = async (res) => {
    if (!res.ok) discard(outPath);
    const cleaned = await tidy();
    return { ...res, cleaned };
  };

  try {
    if (!fs.existsSync(modelPath)) return end(give('send', 'no-model', 'The model file could not be read.', { canRetry: false, canFallBack: false }));
    const modelName = modelNameOf(modelPath);
    progress(onProgress, 'send', 2, 'Connecting');
    let r = await run(sshExe, sshArgs(cmd.make), { timeoutMs: SHORT_MS, signal });
    if (r.code !== 0) {
      const t = sshTrouble(r, 'ssh');
      return end(give('send', t ? t.code : 'send-failed', t ? t.error : 'The job folder could not be made on the host.'));
    }
    made = true;

    const args = path.join(local, 'job.args');
    fs.writeFileSync(args, argsFileText({ ...cmd.paths(modelName), settings: sliceSettings }));
    const copy = path.join(local, modelName);
    fs.copyFileSync(modelPath, copy);
    progress(onProgress, 'send', 8, 'Sending the model');
    r = await run(scpExe, scpArgs([copy, args], scpPath(conf, `${cmd.dir}/`)), { timeoutMs: waitMs, signal });
    if (r.code !== 0) {
      const t = sshTrouble(r, 'scp');
      return end(give('send', t ? t.code : 'send-failed', t ? t.error : 'The model could not be copied to the host.'));
    }

    progress(onProgress, 'slice', 20, 'Slicing');
    const started = Date.now();
    r = await run(sshExe, sshArgs(cmd.slice), { timeoutMs: waitMs, signal, onErrLine: progressReader(onProgress) });
    if (r.timedOut || (signal && signal.aborted)) {
      if (cmd.stop) await run(sshExe, sshArgs(cmd.stop), { timeoutMs: SHORT_MS });
      return end(signal && signal.aborted
        ? give('slice', 'cancelled', 'The slice was stopped.', { canRetry: true })
        : give('slice', 'timeout', `The slice took longer than ${Math.round(waitMs / 60000)} minutes and was stopped.`));
    }
    const res = lastJson(r.out);
    if (!res) {
      const t = sshTrouble(r, 'ssh');
      if (t) return end(give('slice', t.code, t.error));
      if (conf.kind === 'docker-ssh' && /permission denied.*docker|docker\.sock/i.test(r.err)) {
        return end(give('slice', 'no-docker-access', 'The SSH user may not use Docker on the host. Add the user to the docker group.'));
      }
      if (conf.kind === 'docker-ssh' && /pull access denied|manifest unknown/i.test(r.err)) {
        return end(give('slice', 'no-image', 'The host could not get the slice image.'));
      }
      const last = r.err.trim().split('\n').pop() || '';
      return end(give('slice', 'engine-failed', `The slicing engine on the host stopped${last ? `: ${last}` : '.'}`));
    }
    if (!res.ok) return end(give('slice', res.code || 'slice-failed', res.error || 'The model could not be sliced.', { canRetry: false }));
    if (!saneResult(res)) return end(give('slice', 'bad-result', 'The slicing engine gave a result that cannot be right. Try again.'));
    if (!sliceProtocolMatches(res, sliceSettings)) return end(give('slice', 'plate-protocol', 'Update this destination’s slicing engine so it can confirm the plate settings.'));

    progress(onProgress, 'download', 82, 'Downloading the sliced file');
    r = await run(sshExe, sshArgs(cmd.hash), { timeoutMs: SHORT_MS, signal });
    const sha = r.code === 0 ? hashFrom(r.out) : null;
    if (!sha) return end(give('download', 'no-checksum', 'The host could not give a checksum for the sliced file.'));
    discard(outPath);
    r = await run(scpExe, scpArgs([scpPath(conf, `${cmd.dir}/out.gcode`)], partOf(outPath)), { timeoutMs: waitMs, signal });
    if (r.code !== 0) {
      const t = sshTrouble(r, 'scp');
      return end(give('download', t ? t.code : 'download-broken', t ? t.error : 'The sliced file did not arrive.'));
    }
    const fin = await finishDownload(outPath, sha);
    if (!fin.ok) return end(give('download', fin.code, fin.error));
    progress(onProgress, 'download', 100, 'Done');
    return end({
      ...res, ok: true, gcode: outPath, sha256: fin.sha256, bytes: fin.bytes,
      destination: { id: String(dest.id || conf.kind), kind: conf.kind, label: String(dest.label || conf.host) },
      seconds: Math.round((Date.now() - started) / 1000),
    });
  } catch (err) {
    return end(give('send', 'failed', err && err.message ? err.message : 'The slice did not finish.'));
  }
}

module.exports = { slice, check, settings, hashFrom, DEFAULT_IMAGE, DEFAULT_EXE, DEFAULT_RESOURCES };
