// A stand-in for the docker command, for tests and screenshots only. It answers "version" and
// "compose ... up/down/stop/logs/exec" with made-up output and starts nothing. FAKE_DOCKER_LOG gets one line of
// arguments per call; FAKE_DOCKER_MISSING makes it act as if the daemon is not running;
// FAKE_DOCKER_FAIL makes compose up fail; FAKE_TOOL_DELAY slows each printed line.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs');

const args = process.argv.slice(2);
if (process.env.FAKE_DOCKER_LOG) fs.appendFileSync(process.env.FAKE_DOCKER_LOG, JSON.stringify({ args, cwd: process.cwd() }) + '\n');
const wait = Number(process.env.FAKE_TOOL_DELAY) || 0;
const say = (line) => { process.stdout.write(line + '\n'); if (wait) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait); };

const rest = args[0] === '-H' ? args.slice(2) : args;
(() => {
if (rest[0] === 'version') {
  if (process.env.FAKE_DOCKER_MISSING) { process.stderr.write('Cannot connect to the Docker daemon. Is the docker daemon running?\n'); process.exit(1); }
  say('27.4.1');
  process.exit(0);
}
if (rest[0] === 'compose') {
  const p = rest[rest.indexOf('-p') + 1];
  if (rest.includes('up')) {
    if (!fs.existsSync('compose.yaml')) { process.stderr.write('no configuration file provided: not found\n'); process.exit(14); }
    say('#1 [internal] load build definition from Dockerfile');
    say('#2 [internal] load metadata for docker.io/library/nginx:1.27-alpine');
    say('#5 [2/6] COPY nginx.conf /etc/nginx/conf.d/default.conf');
    say('#8 exporting to image');
    if (process.env.FAKE_DOCKER_FAIL) { process.stderr.write('failed to solve: process did not complete successfully\n'); process.exit(17); }
    say(` Container ${p}-${p}-1  Started`);
    process.exit(0);
  }
  if (rest.includes('down')) { say(` Container ${p}-${p}-1  Removed`); process.exit(0); }
  if (rest.includes('stop')) { say(` Container ${p}-${p}-1  Stopped`); process.exit(0); }
  // A game server's log follower and its console, for the Game servers page.
  if (rest.includes('logs')) {
    say(`${p}-1  | [Server] Starting minecraft server version ${process.env.FAKE_MC_VERSION || '1.21.4'}`);
    say(`${p}-1  | [Server] Preparing level "world"`);
    say(`${p}-1  | [Server] Done (4.1s)! For help, type "help"`);
    for (const n of String(process.env.FAKE_MC_JOINS || '').split(',').filter(Boolean)) say(`${p}-1  | [Server thread/INFO]: ${n} joined the game`);
    for (const n of String(process.env.FAKE_MC_TURNED || '').split(',').filter(Boolean)) say(`${p}-1  | [Server thread/INFO]: Disconnecting ${n} (/192.168.1.40:51022): You are not white-listed on this server!`);
    setInterval(() => {}, 1000);
    process.on('SIGTERM', () => process.exit(0));
    return;
  }
  if (rest.includes('exec')) {
    const cmd = rest.slice(rest.indexOf('rcon-cli') + 1).join(' ');
    const add = /^whitelist add ([A-Za-z0-9_]{3,16})$/.exec(cmd);
    if (add && fs.existsSync('data')) {
      require(require('node:path').join(__dirname, '..', '..', 'ui', 'lib', 'mc-core.js'));
      const M = globalThis.BSG_MC;
      let list = []; try { list = M.readWhitelist(fs.readFileSync('data/whitelist.json', 'utf8')); } catch { /* new */ }
      if (!list.some((e) => e.name === add[1])) list.push({ uuid: M.offlineUuid(add[1]), name: add[1] });
      fs.writeFileSync('data/whitelist.json', M.writeWhitelist(list));
      say(`Added ${add[1]} to the whitelist`);
    } else if (cmd === 'list') say('There are 0 of a max of 20 players online: ');
    else say(`Ran ${cmd}`);
    process.exit(0);
  }
}
process.stderr.write(`fake docker: ${args.join(' ')} is not something it knows\n`);
process.exit(2);
})();
