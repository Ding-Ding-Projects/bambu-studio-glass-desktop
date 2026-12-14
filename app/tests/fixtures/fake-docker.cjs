// A stand-in for the docker command, for tests and screenshots only. It answers "version" and
// "compose ... up/down" with made-up output and starts nothing. FAKE_DOCKER_LOG gets one line of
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
}
process.stderr.write(`fake docker: ${args.join(' ')} is not something it knows\n`);
process.exit(2);
