// A stand-in for java running a Minecraft server, for tests and screenshots only. "-version" answers
// like Java 21. Otherwise it reads server.properties, makes a small world folder, prints the lines a
// server prints and answers list, say, whitelist add/remove/on/off, save-all and stop on its input.
// It downloads nothing and opens no port. FAKE_MC_JOINS and FAKE_MC_TURNED are comma lists of players
// who join, or are turned away by the whitelist, once it is ready. FAKE_TOOL_DELAY slows each line.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs');
const path = require('node:path');
require(path.join(__dirname, '..', '..', 'ui', 'lib', 'mc-core.js'));
const M = globalThis.BSG_MC;

const args = process.argv.slice(2);
if (args.includes('-version')) { process.stderr.write('openjdk version "21.0.5" 2024-10-15 LTS\n'); process.exit(0); }
const wait = Number(process.env.FAKE_TOOL_DELAY) || 0;
const t = () => new Date().toTimeString().slice(0, 8);
const say = (s) => process.stdout.write(`[${t()}] [Server thread/INFO]: ${s}\n`);
const props = fs.existsSync('server.properties') ? fs.readFileSync('server.properties', 'utf8') : '';
const prop = (k) => ((new RegExp(`^${k}=(.*)$`, 'm').exec(props) || [])[1] || '');
const online = new Set();
let wl = prop('white-list') === 'true';
const readWl = () => { try { return M.readWhitelist(fs.readFileSync('whitelist.json', 'utf8')); } catch { return []; } };
const steps = [
  () => say(`Starting minecraft server version ${process.env.FAKE_MC_VERSION || '1.21.4'}`),
  () => say('Loading properties'),
  () => say(`Starting Minecraft server on *:${prop('server-port') || 25565}`),
  () => say(`Preparing level "${prop('level-name') || 'world'}"`),
  () => { const w = prop('level-name') || 'world'; fs.mkdirSync(path.join(w, 'region'), { recursive: true }); fs.writeFileSync(path.join(w, 'level.dat'), `seed=${prop('level-seed')}\n`); fs.writeFileSync(path.join(w, 'region', 'r.0.0.mca'), Buffer.alloc(4096, 1)); },
  () => say('Done (6.2s)! For help, type "help"'),
  ...String(process.env.FAKE_MC_JOINS || '').split(',').filter(Boolean).map((n) => () => { online.add(n); say(`${n} joined the game`); }),
  ...String(process.env.FAKE_MC_TURNED || '').split(',').filter(Boolean).map((n) => () => say(`Disconnecting ${n} (/192.168.1.40:51022): You are not white-listed on this server!`)),
];
let i = 0;
const next = () => { if (i < steps.length) { steps[i++](); setTimeout(next, wait || 20); } };
next();
let buf = '';
process.stdin.on('data', (d) => {
  buf += d;
  let nl;
  while ((nl = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
    const [verb, ...rest] = line.split(/\s+/);
    if (verb === 'stop') { say('Stopping the server'); say('Saving worlds'); process.exit(0); }
    else if (verb === 'list') say(`There are ${online.size} of a max of ${prop('max-players') || 20} players online: ${[...online].join(', ')}`);
    else if (verb === 'say') say(`[Server] ${rest.join(' ')}`);
    else if (verb === 'save-all') say('Saved the game');
    else if (verb === 'whitelist' && (rest[0] === 'on' || rest[0] === 'off')) { wl = rest[0] === 'on'; say(`Whitelist is now turned ${rest[0]}`); }
    else if (verb === 'whitelist' && rest[0] === 'add' && M.validName(rest[1] || '')) {
      const list = readWl();
      if (list.some((e) => e.name.toLowerCase() === rest[1].toLowerCase())) say('Player is already whitelisted');
      else { list.push({ uuid: M.offlineUuid(rest[1]), name: rest[1] }); fs.writeFileSync('whitelist.json', M.writeWhitelist(list)); say(`Added ${rest[1]} to the whitelist`); }
    } else if (verb === 'whitelist' && rest[0] === 'remove') {
      fs.writeFileSync('whitelist.json', M.writeWhitelist(readWl().filter((e) => e.name.toLowerCase() !== String(rest[1]).toLowerCase())));
      say(`Removed ${rest[1]} from the whitelist`);
    } else say(`Unknown or incomplete command, see below for error`);
  }
});
process.stdin.on('end', () => process.exit(0));
void wl;
