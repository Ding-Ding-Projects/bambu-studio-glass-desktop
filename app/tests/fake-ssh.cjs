// Stand-ins for ssh, scp, docker and the slicing engine, so the SSH routes can
// be tested on one machine. The "host" is a folder (FAKE_HOME). With
// FAKE_KIND=windows the stand-in ssh turns the Windows commands the app sends
// into their Linux equivalents first.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const role = process.argv[2];
const args = process.argv.slice(3);
const home = process.env.FAKE_HOME;
const log = (line) => fs.appendFileSync(path.join(process.env.FAKE_LOG_DIR, 'calls.log'), `${role} ${line}\n`);
const trouble = process.env.FAKE_TROUBLE || '';

// Options that take a value, for both ssh and scp.
const WITH_VALUE = new Set(['-o', '-i', '-p', '-P']);
function plain(list) {
  const rest = [];
  for (let i = 0; i < list.length; i += 1) {
    if (WITH_VALUE.has(list[i])) { i += 1; continue; }
    if (list[i] === '-q' || list[i] === '-B') continue;
    rest.push(list[i]);
  }
  return rest;
}

function engine(argList) {
  const r = spawnSync(process.execPath, [path.join(__dirname, 'fake-ssh.cjs'), 'engine', ...argList], { encoding: 'utf8', cwd: home, env: process.env });
  process.stdout.write(r.stdout); process.stderr.write(r.stderr);
  return r.status === null ? 1 : r.status;
}

// Rewrites an args file made for the far side so its paths point into FAKE_HOME.
function hostArgs(file, swap) {
  const text = fs.readFileSync(file, 'utf8').split('\n').map(swap).join('\n');
  const copy = `${file}.local`;
  fs.writeFileSync(copy, text);
  return copy;
}

if (role === 'ssh') {
  const rest = plain(args);
  const command = rest.slice(1).join(' ');
  log(command);
  if (trouble === 'denied') { process.stderr.write('user@host: Permission denied (publickey).\n'); process.exit(255); }
  if (trouble === 'hostkey') { process.stderr.write('Host key verification failed.\n'); process.exit(255); }
  if (trouble === 'down') { process.stderr.write('ssh: connect to host h port 22: Connection refused\n'); process.exit(255); }
  if (process.env.FAKE_KIND === 'windows') {
    const cmd = command.replace(/\\/g, '/');
    let m;
    if ((m = /^cmd \/c mkdir (\S+)$/.exec(cmd))) { fs.mkdirSync(path.join(home, m[1]), { recursive: true }); process.exit(0); }
    if ((m = /^cmd \/c rmdir \/s \/q (\S+)$/.exec(cmd))) { fs.rmSync(path.join(home, m[1]), { recursive: true, force: true }); process.exit(0); }
    if ((m = /^certutil -hashfile (\S+) SHA256$/.exec(cmd))) {
      const file = path.join(home, m[1]);
      if (!fs.existsSync(file)) { process.stdout.write('CertUtil: -hashfile command FAILED\r\n'); process.exit(2); }
      const hex = require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex');
      // Older Windows writes the hash with a space between bytes.
      process.stdout.write(`SHA256 hash of ${m[1]}:\r\n${hex.match(/../g).join(' ')}\r\nCertUtil: -hashfile command completed successfully.\r\n`);
      process.exit(0);
    }
    if ((m = /^C:\/bsg\/bsg-slicer\.exe (.*)$/.exec(cmd))) {
      const parts = m[1].split(' ');
      if (parts[0] === '--args-file') {
        const file = path.join(home, parts[1]);
        const swapped = hostArgs(file, (w) => (w === 'C:\\bsg\\resources' ? path.join(home, 'resources') : w.replace(/\\/g, '/')));
        process.exit(engine(['--args-file', swapped]));
      }
      process.exit(engine(parts));
    }
    process.stderr.write(`'${cmd.split(' ')[0]}' is not recognized as an internal or external command\r\n`);
    process.exit(1);
  }
  let m;
  if ((m = /^umask 077 && mkdir -p (\.bsg-jobs\/[0-9a-f]{16})$/.exec(command))) { fs.mkdirSync(path.join(home, m[1]), { recursive: true }); process.exit(0); }
  if ((m = /^rm -rf (\.bsg-jobs\/[0-9a-f]{16})$/.exec(command))) { fs.rmSync(path.join(home, m[1]), { recursive: true, force: true }); process.exit(0); }
  if ((m = /^sha256sum (\.bsg-jobs\/[0-9a-f]{16})\/out\.gcode$/.exec(command))) {
    const file = path.join(m[1], 'out.gcode');
    const hex = require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(home, file))).digest('hex');
    process.stdout.write(`${hex}  ${file}\n`);
    process.exit(0);
  }
  if ((m = /^docker rm -f (bsg-[0-9a-f]{16})$/.exec(command))) docker(['rm', '-f', m[1]]);
  if ((m = /^docker run --rm --network none --entrypoint (\S+) (\S+) version$/.exec(command))) {
    docker(['run', '--rm', '--network', 'none', '--entrypoint', m[1], m[2], 'version']);
  }
  if ((m = /^docker run --rm --name (bsg-[0-9a-f]{16}) --network none --user "\$\(id -u\):\$\(id -g\)" -e HOME=\/job -v "\$HOME\/(\.bsg-jobs\/[0-9a-f]{16}):\/job" --entrypoint (\S+) (\S+) --args-file \/job\/job\.args$/.exec(command))) {
    docker(['run', '--rm', '--name', m[1], '--network', 'none', '--user', '1000:1000', '-e', 'HOME=/job',
      '-v', `${path.join(home, m[2])}:/job`, '--entrypoint', m[3], m[4], '--args-file', '/job/job.args']);
  }
  process.stderr.write(`stand-in ssh does not know: ${command}\n`);
  process.exit(1);
}

if (role === 'scp') {
  const rest = plain(args);
  const to = rest.pop();
  log(`${rest.join(' ')} -> ${to}`);
  if (trouble === 'denied') { process.stderr.write('Permission denied (publickey).\n'); process.exit(255); }
  const local = (p) => (/^[^/]+@[^:]+:/.test(p) ? path.join(home, p.replace(/^[^:]+:/, '')) : p);
  const dest = local(to);
  for (const from of rest) {
    const src = local(from);
    if (!fs.existsSync(src)) { process.stderr.write(`scp: ${from}: No such file or directory\n`); process.exit(1); }
    const target = to.endsWith('/') ? path.join(dest, path.basename(src)) : dest;
    if (!fs.existsSync(path.dirname(target))) { process.stderr.write('scp: dest open: No such file or directory\n'); process.exit(1); }
    if (process.env.FAKE_TROUBLE === 'short-download' && /out\.gcode$/.test(src)) { fs.writeFileSync(target, fs.readFileSync(src).subarray(0, 5)); continue; }
    fs.copyFileSync(src, target);
  }
  process.exit(0);
}

function docker(args) {
  fs.appendFileSync(path.join(process.env.FAKE_LOG_DIR, 'calls.log'), `docker ${args.join(' ')}\n`);
  if (trouble === 'nodocker-access') { process.stderr.write('permission denied while trying to connect to the Docker daemon socket at unix:///var/run/docker.sock\n'); process.exit(1); }
  if (args[0] === 'rm') process.exit(0);
  if (args[0] !== 'run') process.exit(1);
  const vi = args.indexOf('-v');
  const vol = vi < 0 ? null : args[vi + 1].replace(/:\/job$/, '');
  const ei = args.indexOf('--entrypoint');
  const engineArgs = args.slice(ei + 3);
  if (engineArgs[0] === '--args-file') {
    const file = path.join(vol, 'job.args');
    const swapped = hostArgs(file, (w) => (w === '/opt/bsg/resources' ? path.join(home, 'resources') : w.replace(/^\/job/, vol)));
    process.exit(engine(['--args-file', swapped]));
  }
  process.exit(engine(engineArgs));
}

if (role === 'docker') docker(args);

if (role === 'engine') {
  const say = (o) => process.stdout.write(`a line before the answer\n${JSON.stringify(o)}\n`);
  if (args[0] === 'version') { say({ ok: true, engine_version: '02.09.02.65', fork_commit: 'test', mode: 'full' }); process.exit(0); }
  const words = fs.readFileSync(args[1], 'utf8').split('\n').filter(Boolean);
  const opt = (k) => { const i = words.indexOf(k); return i < 0 ? '' : words[i + 1]; };
  const model = fs.readFileSync(words[1], 'utf8');
  if (!fs.existsSync(opt('--resources'))) { say({ ok: false, code: 'no-resources', error: 'no profiles' }); process.exit(1); }
  process.stderr.write(`a plain note\n${JSON.stringify({ percent: 40, text: 'Generating walls' })}\n`);
  if (model.startsWith('FAIL')) { say({ ok: false, code: 'bad-model', error: 'could not read the model' }); process.exit(1); }
  if (model.startsWith('HANG')) { const until = Date.now() + 5000; while (Date.now() < until) { /* hang */ } process.exit(1); }
  if (model.startsWith('CRASH')) { process.stderr.write('Segmentation fault\n'); process.exit(139); }
  fs.writeFileSync(opt('--out'), `; sliced for ${opt('--printer')}\n${model.toUpperCase()}\n`);
  const odd = model.startsWith('ODD');
  say({ ok: true, gcode: opt('--out'), printer: opt('--printer'), estimated_seconds: odd ? -5 : 1231.9, estimated_time: '20m 31s', filament_g: 3.72, mode: 'full' });
  process.exit(0);
}
