'use strict';
// Game servers: Minecraft servers made, started and watched from this app. Each server is a folder
// with the start files the website's examples make (server.properties, compose.yaml or a start
// script), a whitelist.json and an eula.txt that stays false until the person accepts the Minecraft
// EULA themselves. A server on this PC runs as a java process; a Docker one runs with docker compose,
// on this PC or on another machine over SSH. The visitor approval page and the world generator work
// on the same folders. The server program itself is the person's own download.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
require('./ui/lib/mc-core.js');
const { asTool, run } = require('./testvm.cjs');
const { zip } = require('./zip.cjs');

const M = globalThis.BSG_MC;
const DIFFICULTIES = ['peaceful', 'easy', 'normal', 'hard'];
const MODES = ['survival', 'creative', 'adventure', 'spectator'];
const LEVEL_TYPES = ['minecraft:normal', 'minecraft:flat', 'minecraft:large_biomes', 'minecraft:amplified'];
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'server';
const isDocker = (sv) => sv.place === 'Docker' || sv.place === 'SSH Docker';
const clean = (s, n) => String(s == null ? '' : s).replace(/[\r\n\t\0]/g, ' ').trim().slice(0, n);
const clamp = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

// A host for docker -H ssh:// or a plain ssh target: user@name or name, with an optional port.
function cleanHost(h) {
  const s = String(h || '').trim();
  if (!/^([A-Za-z0-9._-]{1,32}@)?[A-Za-z0-9.-]{1,253}(:\d{1,5})?$/.test(s) || s.startsWith('-')) throw new Error('Type the machine as name or user@name, like pi@workshop.local.');
  return s;
}

// server.properties as key and value pairs, keeping comments and order, and back.
function readProps(text) {
  const rows = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^([^#!=:\s][^=:]*)[=:](.*)$/.exec(line);
    rows.push(m ? { k: m[1].trim(), v: m[2] } : { line });
  }
  while (rows.length && rows[rows.length - 1].line === '') rows.pop();
  return rows;
}
function setProps(text, values) {
  const rows = readProps(text);
  const seen = new Set();
  for (const r of rows) if (r.k && r.k in values) { r.v = String(values[r.k]); seen.add(r.k); }
  for (const [k, v] of Object.entries(values)) if (!seen.has(k)) rows.push({ k, v: String(v) });
  return `${rows.map((r) => (r.k ? `${r.k}=${r.v}` : r.line)).join('\n')}\n`;
}
const propValue = (text, key) => (readProps(text).find((r) => r.k === key) || {}).v;

// What a server line means: ready, a player in or out, a player the whitelist turned away.
function readLine(line) {
  const s = String(line);
  if (/\bDone \([\d.,]+s\)!/.test(s)) return { kind: 'ready' };
  let m = /: ([A-Za-z0-9_]{3,16}) joined the game/.exec(s);
  if (m) return { kind: 'join', name: m[1] };
  m = /: ([A-Za-z0-9_]{3,16}) left the game/.exec(s);
  if (m) return { kind: 'leave', name: m[1] };
  m = /: (?:Disconnecting )?(?:com\.mojang\.authlib\.GameProfile.*name=)?([A-Za-z0-9_]{3,16})[ ,].*(?:not white-?listed|whitelisted)/i.exec(s);
  if (m) return { kind: 'turned-away', name: m[1] };
  return null;
}

function makeServers({ dir, env = process.env, now = () => Date.now(), rand } = {}) {
  const java = asTool(env.BSG_JAVA || 'java');
  const docker = asTool(env.BSG_DOCKER || 'docker');
  const metaFile = path.join(dir, 'game-servers.json');
  const live = new Map();
  const gates = new Map();
  const listeners = new Set();
  const emit = (ev) => { for (const f of listeners) { try { f(ev); } catch { /* a closed window */ } } };

  fs.mkdirSync(dir, { recursive: true });
  const readMeta = () => { try { const m = JSON.parse(fs.readFileSync(metaFile, 'utf8')); return { servers: Array.isArray(m.servers) ? m.servers : [] }; } catch { return { servers: [] }; } };
  const writeMeta = (m) => fs.writeFileSync(metaFile, `${JSON.stringify(m, null, 1)}\n`);
  const find = (id) => { const sv = readMeta().servers.find((s) => s.id === id); if (!sv) throw new Error('There is no server by that name here.'); return sv; };
  const save = (sv) => { const m = readMeta(); const i = m.servers.findIndex((s) => s.id === sv.id); if (i < 0) m.servers.push(sv); else m.servers[i] = sv; writeMeta(m); return sv; };
  const folder = (sv) => path.join(dir, sv.id);
  const dataDir = (sv) => (isDocker(sv) ? path.join(folder(sv), 'data') : folder(sv));
  const dockerArgs = (sv, ...rest) => [...(sv.place === 'SSH Docker' ? ['-H', `ssh://${sv.host}`] : []), 'compose', '-p', sv.id, ...rest];
  const tool = (sv, t) => Object.assign({}, t, { cwd: folder(sv) });
  const gate = (sv) => { if (!gates.has(sv.id)) gates.set(sv.id, M.newGate()); return gates.get(sv.id); };
  const clock = () => { const d = new Date(now()); return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':'); };

  function state(sv) {
    const l = live.get(sv.id);
    let eula = false;
    try { eula = /^eula=true$/m.test(fs.readFileSync(path.join(folder(sv), 'eula.txt'), 'utf8')); } catch { /* not written */ }
    const jar = !isDocker(sv) ? fs.existsSync(path.join(folder(sv), sv.edition === 'java' ? 'server.jar' : 'bedrock_server')) : true;
    return {
      ...sv, folder: folder(sv), eula, jar,
      running: !!l, ready: !!(l && l.ready), online: l ? [...l.online] : [], started: l ? l.started : 0,
      log: l ? l.log.slice(-200) : [], waiting: gate(sv).waiting || [],
    };
  }
  const list = () => readMeta().servers.map(state);

  function create(spec = {}) {
    const edition = spec.edition === 'bedrock' ? 'bedrock' : 'java';
    const channel = ['Release', 'Preview', 'Older'].includes(spec.channel) ? spec.channel : 'Release';
    const versions = M.SM[edition][channel];
    const version = versions.includes(spec.version) ? spec.version : versions[0];
    const flavours = M.SM.flavours[edition];
    const flavour = flavours.includes(spec.flavour) ? spec.flavour : flavours[0];
    const why = M.availability({ edition, channel, version, flavour });
    if (why) throw new Error(why);
    const place = M.SM.places.includes(spec.place) ? spec.place : 'This PC';
    const name = clean(spec.name, 40);
    if (!name) throw new Error('Give the server a name.');
    const sv = {
      id: '', name, edition, channel, version, flavour, place,
      host: place.startsWith('SSH') ? cleanHost(spec.host) : '',
      view: clamp(spec.view, 2, 32, 10), players: clamp(spec.players, 1, 200, 20), memory: clamp(spec.memory, 1, 32, 2),
      difficulty: DIFFICULTIES.includes(spec.difficulty) ? spec.difficulty : 'easy',
      whitelist: !!spec.whitelist, visitor: false, codeLife: 5, bans: [], created: now(),
    };
    const taken = new Set(readMeta().servers.map((s) => s.id));
    let id = slug(name); for (let n = 2; taken.has(id); n++) id = `${slug(name)}-${n}`;
    sv.id = id;
    const f = folder(sv);
    fs.mkdirSync(isDocker(sv) ? path.join(f, 'data') : f, { recursive: true });
    for (const file of M.startFiles(sv)) {
      const into = file.name === 'server.properties' && isDocker(sv) ? path.join(f, 'data', file.name) : path.join(f, file.name);
      fs.writeFileSync(into, file.text);
    }
    fs.writeFileSync(path.join(f, 'eula.txt'), '#The Minecraft EULA: https://aka.ms/MinecraftEULA\neula=false\n');
    if (!fs.existsSync(path.join(dataDir(sv), 'whitelist.json'))) fs.writeFileSync(path.join(dataDir(sv), 'whitelist.json'), '[]\n');
    return state(save(sv));
  }

  // The person's own answer to the EULA question. Nothing else in this app writes eula=true.
  function eula(id, accepted) {
    const sv = find(id);
    const on = accepted === true;
    fs.writeFileSync(path.join(folder(sv), 'eula.txt'), `#The Minecraft EULA: https://aka.ms/MinecraftEULA\neula=${on}\n`);
    if (isDocker(sv)) {
      const c = path.join(folder(sv), 'compose.yaml');
      fs.writeFileSync(c, fs.readFileSync(c, 'utf8').replace(/EULA: "(TRUE|FALSE)"/, `EULA: "${on ? 'TRUE' : 'FALSE'}"`));
    }
    return state(sv);
  }

  // The server program, picked by the person from their own downloads.
  function setJar(id, file) {
    const sv = find(id);
    if (isDocker(sv)) throw new Error('A Docker server downloads its own program.');
    const st = fs.statSync(file);
    if (!st.isFile() || st.size < 16) throw new Error('That file is empty.');
    const head = Buffer.alloc(4); const fd = fs.openSync(file, 'r'); fs.readSync(fd, head, 0, 4, 0); fs.closeSync(fd);
    if (sv.edition === 'java' && !(head[0] === 0x50 && head[1] === 0x4b)) throw new Error('A Java server is a .jar file, and this one is not.');
    fs.copyFileSync(file, path.join(folder(sv), sv.edition === 'java' ? 'server.jar' : 'bedrock_server'));
    return state(sv);
  }

  function update(id, patch = {}) {
    const sv = find(id);
    if ('whitelist' in patch) sv.whitelist = !!patch.whitelist;
    if ('visitor' in patch) sv.visitor = !!patch.visitor;
    if ('codeLife' in patch) sv.codeLife = clamp(patch.codeLife, 1, 30, 5);
    if ('bans' in patch) sv.bans = (Array.isArray(patch.bans) ? patch.bans : []).filter(M.validName).slice(0, 200);
    if ('view' in patch) sv.view = clamp(patch.view, 2, 32, sv.view);
    if ('players' in patch) sv.players = clamp(patch.players, 1, 200, sv.players);
    if ('difficulty' in patch && DIFFICULTIES.includes(patch.difficulty)) sv.difficulty = patch.difficulty;
    save(sv);
    const p = path.join(dataDir(sv), 'server.properties');
    if (fs.existsSync(p)) {
      const keys = sv.edition === 'java' ? { 'white-list': sv.whitelist, 'enforce-whitelist': sv.whitelist } : { 'allow-list': sv.whitelist };
      fs.writeFileSync(p, setProps(fs.readFileSync(p, 'utf8'), { ...keys, 'view-distance': sv.view, 'max-players': sv.players, difficulty: sv.difficulty }));
    }
    gate(sv).bans = sv.bans;
    const l = live.get(sv.id);
    if (l && 'whitelist' in patch) send(sv.id, sv.whitelist ? 'whitelist on' : 'whitelist off').catch(() => {});
    return state(sv);
  }

  function remember(sv, l, text, kind = 0) {
    for (const raw of String(text).split(/\r?\n/)) {
      const line = raw.replace(/\x1b\[[0-9;]*m/g, '').replace(/^[^|]*\|\s?/, (m) => (isDocker(sv) ? '' : m));
      if (!line.trim()) continue;
      const seen = readLine(line);
      let k = kind;
      if (seen && seen.kind === 'ready') { l.ready = true; k = 2; }
      if (seen && seen.kind === 'join') l.online.add(seen.name);
      if (seen && seen.kind === 'leave') l.online.delete(seen.name);
      if (seen && seen.kind === 'turned-away') turnedAway(sv, seen.name);
      l.log.push([line, k]);
      if (l.log.length > 2000) l.log.splice(0, l.log.length - 2000);
      emit({ id: sv.id, line, kind: k });
    }
  }

  async function start(id) {
    const sv = find(id);
    if (live.has(id)) return state(sv);
    if (sv.place === 'SSH') throw new Error(`The start files are saved for ${sv.host}. Copy the folder there and start the service, or pick SSH Docker to start it from here.`);
    if (!state(sv).eula) throw new Error('The server starts once you accept the Minecraft EULA yourself.');
    const l = { child: null, log: [], online: new Set(), ready: false, started: now() };
    if (isDocker(sv)) {
      const up = await run(tool(sv, docker), dockerArgs(sv, 'up', '-d'), { timeoutMs: 600000 });
      if (up.code !== 0) throw new Error(`Docker could not start ${sv.name}: ${(up.err || up.out).trim().split('\n').pop()}`);
      live.set(id, l);
      const t = tool(sv, docker);
      l.child = spawn(t.cmd, [...t.pre, ...dockerArgs(sv, 'logs', '-f', '--no-color', '--tail', '50')], { cwd: t.cwd, env: { ...process.env, ...t.env }, windowsHide: true });
    } else {
      if (!state(sv).jar) throw new Error(sv.edition === 'java' ? 'Pick the server .jar you downloaded first.' : 'Pick the Bedrock server program you downloaded first.');
      const t = sv.edition === 'java' ? tool(sv, java) : tool(sv, { cmd: path.join(folder(sv), 'bedrock_server'), pre: [], env: {} });
      const args = sv.edition === 'java' ? [...t.pre, '-Xms1G', `-Xmx${sv.memory}G`, '-jar', 'server.jar', 'nogui'] : t.pre;
      live.set(id, l);
      try { l.child = spawn(t.cmd, args, { cwd: t.cwd, env: { ...process.env, ...t.env }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); }
      catch (e) { live.delete(id); throw new Error(`The server could not start: ${e.message}`); }
    }
    l.child.stdout.on('data', (d) => remember(sv, l, d, 0));
    l.child.stderr.on('data', (d) => remember(sv, l, d, 1));
    l.child.on('error', (e) => { remember(sv, l, `The server could not start: ${e.message}`, 1); });
    l.child.on('close', (code) => {
      if (live.get(id) !== l) return;
      if (!isDocker(sv) || !l.stopping) { live.delete(id); emit({ id, stopped: true, code }); }
    });
    emit({ id, started: true });
    return state(sv);
  }

  async function send(id, text) {
    const sv = find(id);
    const l = live.get(id);
    const line = clean(text, 256).replace(/^\//, '');
    if (!line) return state(sv);
    if (!l) throw new Error('The server is stopped, so nothing was sent.');
    remember(sv, l, `[${clock()}] > ${line}`, 3);
    if (isDocker(sv)) {
      const svc = slug(sv.name);
      const r = await run(tool(sv, docker), dockerArgs(sv, 'exec', '-T', svc, 'rcon-cli', ...line.split(' ')), { timeoutMs: 30000 });
      if (r.out.trim()) remember(sv, l, r.out, 0);
      if (r.code !== 0) remember(sv, l, (r.err || 'The command did not reach the server.').trim(), 1);
    } else if (l.child && l.child.stdin.writable) l.child.stdin.write(`${line}\n`);
    return state(sv);
  }

  function stop(id, { waitMs = 30000 } = {}) {
    const sv = find(id);
    const l = live.get(id);
    if (!l) return Promise.resolve(state(sv));
    l.stopping = true;
    if (isDocker(sv)) {
      return run(tool(sv, docker), dockerArgs(sv, 'stop'), { timeoutMs: 120000 }).then(() => {
        try { l.child.kill(); } catch { /* gone */ }
        live.delete(id); emit({ id, stopped: true, code: 0 });
        return state(sv);
      });
    }
    return new Promise((resolve) => {
      const done = () => { clearTimeout(timer); live.delete(id); resolve(state(sv)); };
      const timer = setTimeout(() => { try { l.child.kill(); } catch { /* gone */ } }, waitMs);
      l.child.once('close', done);
      try { l.child.stdin.write('stop\n'); } catch { try { l.child.kill(); } catch { /* gone */ } }
    });
  }

  // A zip of the world folder, kept beside the server. A running server saves first.
  async function backup(id) {
    const sv = find(id);
    const world = path.join(dataDir(sv), propValue(readProp(sv), 'level-name') || 'world');
    if (!fs.existsSync(world)) throw new Error('This server has no world yet. Start it once to make one.');
    if (live.has(id)) { await send(id, 'save-all flush'); await new Promise((r) => setTimeout(r, 1500)); }
    const entries = [];
    const walk = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); const r = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) walk(p, r); else if (e.isFile() && e.name !== 'session.lock') entries.push([`world/${r}`, fs.readFileSync(p)]); } };
    walk(world, '');
    const d = new Date(now());
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
    fs.mkdirSync(path.join(folder(sv), 'backups'), { recursive: true });
    const file = path.join(folder(sv), 'backups', `world-${stamp}.zip`);
    const buf = zip(entries);
    fs.writeFileSync(file, buf);
    return { file, files: entries.length, bytes: buf.length };
  }
  const readProp = (sv) => { try { return fs.readFileSync(path.join(dataDir(sv), 'server.properties'), 'utf8'); } catch { return ''; } };

  function whitelist(id) {
    const sv = find(id);
    try { return M.readWhitelist(fs.readFileSync(path.join(dataDir(sv), 'whitelist.json'), 'utf8')); } catch { return []; }
  }

  // A player the whitelist turned away gets a one-time code. The server's own disconnect message
  // cannot carry it without a server plugin, so the operator sees it here and passes it on.
  function turnedAway(sv0, name) {
    const sv = find(sv0.id);
    const g = gate(sv);
    g.bans = sv.bans || [];
    if (!sv.whitelist || !sv.visitor) return null;
    if (g.bans.some((b) => b.toLowerCase() === name.toLowerCase())) return null;
    g.waiting = (g.waiting || []).filter((w) => w.name.toLowerCase() !== name.toLowerCase() && w.until > now());
    const { code } = M.issue(g, { server: sv.id, name, now: now(), lifeMin: sv.codeLife || 5, rand });
    const w = { name, code, until: now() + (sv.codeLife || 5) * 60000 };
    g.waiting.push(w);
    emit({ id: sv.id, waiting: w });
    return w;
  }
  const issueFor = (id, name) => { if (!M.validName(String(name || ''))) throw new Error('A player name is 3 to 16 letters, digits or underscores.'); return turnedAway(find(id), name); };

  // The visitor page's check, then the server's own whitelist add, then a read back of whitelist.json.
  async function approve(id, { name, code } = {}) {
    const sv = find(id);
    const g = gate(sv);
    g.bans = sv.bans || [];
    const checked = M.approve(g, { server: sv.id, name: String(name || ''), code, now: now(), settings: sv });
    if (!checked.ok) return { ok: false, why: checked.why, text: checked.text };
    g.whitelist = [];
    g.waiting = (g.waiting || []).filter((w) => w.code !== String(code).trim().toUpperCase());
    if (!live.has(id)) return { ok: false, why: 'stopped', text: 'The server is stopped, so it cannot look the player up. The code is used; join again for a fresh one once the server runs.' };
    await send(id, `whitelist add ${name}`);
    for (let i = 0; i < 20; i++) {
      const back = whitelist(id).find((e) => e.name.toLowerCase() === String(name).toLowerCase());
      if (back) { emit({ id, approved: back }); return { ok: true, why: 'ok', uuid: back.uuid, text: `Read back from whitelist.json: ${back.name}, ${back.uuid}. Reconnect to join.` }; }
      await new Promise((r) => setTimeout(r, 250));
    }
    return { ok: false, why: 'readback', text: 'The server did not write the player into whitelist.json, so nothing is approved.' };
  }

  // The world generator: new world settings for a server that is stopped.
  function world(id, opts = {}) {
    const sv = find(id);
    if (live.has(id)) throw new Error('Stop the server before you change how its world is made.');
    const chunks = clamp(opts.chunks, 8, 2000, 100);
    const plan = M.worldPlan({ chunks, shape: opts.shape === 'circle' ? 'circle' : 'square' });
    const values = {
      'level-seed': clean(opts.seed, 64),
      'level-type': LEVEL_TYPES.includes(opts.levelType) ? opts.levelType : 'minecraft:normal',
      gamemode: MODES.includes(opts.gamemode) ? opts.gamemode : 'survival',
      difficulty: DIFFICULTIES.includes(opts.difficulty) ? opts.difficulty : sv.difficulty,
      'generate-structures': opts.structures !== false,
      'spawn-protection': clamp(opts.spawnProtection, 0, 64, 16),
      'max-world-size': Math.ceil(plan.blocks / 2),
    };
    const p = path.join(dataDir(sv), 'server.properties');
    const before = readProp(sv);
    const level = propValue(before, 'level-name') || 'world';
    if (fs.existsSync(path.join(dataDir(sv), level)) && !opts.replace) throw new Error('This server already has a world. Back it up first, then make the new one in its place.');
    if (opts.replace) {
      const w = path.join(dataDir(sv), level);
      fs.mkdirSync(path.join(folder(sv), 'backups'), { recursive: true });
      if (fs.existsSync(w)) fs.renameSync(w, path.join(folder(sv), 'backups', `${level}-replaced-${now()}`));
    }
    fs.writeFileSync(p, setProps(before, values));
    return { plan, properties: fs.readFileSync(p, 'utf8') };
  }

  // A copy of a world's start settings for another machine: a folder or one zip.
  function exportWorld(id, { to, zip: asZip } = {}) {
    const sv = find(id);
    const files = [['server.properties', readProp(sv)], ['eula.txt', '#The Minecraft EULA: https://aka.ms/MinecraftEULA\neula=false\n'], ['whitelist.json', fs.readFileSync(path.join(dataDir(sv), 'whitelist.json'), 'utf8')]];
    if (!to || !path.isAbsolute(to)) throw new Error('Pick a folder to put it in.');
    if (asZip) { const f = path.join(to, `${sv.id}-world-settings.zip`); fs.writeFileSync(f, zip(files.map(([n, t]) => [n, Buffer.from(t)]))); return { file: f }; }
    const d = path.join(to, `${sv.id}-world-settings`);
    fs.mkdirSync(d, { recursive: true });
    for (const [n, t] of files) fs.writeFileSync(path.join(d, n), t);
    return { file: d };
  }

  function remove(id) {
    const sv = find(id);
    if (live.has(id)) throw new Error('Stop the server first.');
    const m = readMeta(); m.servers = m.servers.filter((s) => s.id !== id); writeMeta(m);
    fs.rmSync(folder(sv), { recursive: true, force: true });
    gates.delete(id);
    return list();
  }

  // The visitor page: a small page anyone who can reach this computer can open, only while turned on.
  function visitorPage({ port = Number(env.BSG_MC_VISITOR_PORT) || 8125, host = '0.0.0.0' } = {}) {
    const page = (msg) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Join a server</title><style>body{font:16px system-ui;max-width:420px;margin:48px auto;padding:0 16px;color:#1b1f1d}input,select,button{font:inherit;padding:10px;margin:6px 0;width:100%;box-sizing:border-box}button{background:#1f9d55;color:#fff;border:0;border-radius:10px}</style><h1>Join a server</h1><p>${msg || 'Type your player name and the code the server gave you.'}</p><form method="post"><select name="server">${readMeta().servers.filter((s) => s.whitelist && s.visitor).map((s) => `<option value="${s.id}">${s.name.replace(/[<>&"]/g, '')}</option>`).join('')}</select><input name="name" placeholder="Player name" maxlength="16" autocomplete="off"><input name="code" placeholder="Code, like K7Q-4M2" maxlength="8" autocomplete="off"><button>Approve me</button></form>`;
    const srv = http.createServer((req, res) => {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('X-Frame-Options', 'DENY');
      if (req.method !== 'POST') { res.end(page()); return; }
      let body = '';
      req.on('data', (d) => { body += d; if (body.length > 2000) req.destroy(); });
      req.on('end', async () => {
        const f = new URLSearchParams(body);
        let text;
        try { text = (await approve(f.get('server'), { name: f.get('name'), code: f.get('code') })).text; } catch { text = 'That server does not take visitors.'; }
        res.end(page(text.replace(/[<>&"]/g, '')));
      });
    });
    return new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(port, host, () => resolve({ port: srv.address().port, close: () => new Promise((r) => srv.close(() => r())) })); });
  }

  const stopAll = () => Promise.all([...live.keys()].map((id) => stop(id, { waitMs: 8000 }).catch(() => {})));
  const onEvent = (f) => { listeners.add(f); return () => listeners.delete(f); };

  async function javaVersion() {
    const r = await run(java, ['-version'], { timeoutMs: 15000 });
    const m = /version "?(\d+)(?:\.(\d+))?/.exec(`${r.err}\n${r.out}`);
    if (r.code !== 0 || !m) return { found: false };
    return { found: true, major: m[1] === '1' ? Number(m[2]) : Number(m[1]) };
  }

  return { dir, list, create, eula, setJar, update, start, send, stop, backup, whitelist, issueFor, approve, world, exportWorld, remove, visitorPage, stopAll, onEvent, javaVersion, state: (id) => state(find(id)) };
}

function registerMinecraftIpc({ ipcMain, shell, dialog, app, getWin, env = process.env }) {
  const dir = env.BSG_MC_DIR || path.join(app.getPath('userData'), 'game-servers');
  const mc = makeServers({ dir, env });
  let visitor = null;
  const send = (ev) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send('mc:event', ev); };
  mc.onEvent(send);
  const visitorWanted = async () => {
    const want = mc.list().some((s) => s.whitelist && s.visitor);
    if (want && !visitor) { try { visitor = await mc.visitorPage(); } catch (e) { send({ visitorError: e.message }); } }
    if (!want && visitor) { await visitor.close(); visitor = null; }
    return visitor ? visitor.port : 0;
  };
  const h = (name, f) => ipcMain.handle(name, async (_e, ...a) => { try { return { ok: true, v: await f(...a) }; } catch (e) { return { ok: false, error: e.message }; } });
  h('mc:list', async () => ({ servers: mc.list(), java: await mc.javaVersion(), visitorPort: visitor ? visitor.port : 0, dir }));
  h('mc:create', (spec) => mc.create(spec));
  h('mc:eula', (id, on) => mc.eula(id, on === true));
  h('mc:pick-jar', async (id) => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Pick the server program you downloaded', properties: ['openFile'], filters: [{ name: 'Java server', extensions: ['jar'] }, { name: 'Any file', extensions: ['*'] }] });
    return r.canceled || !r.filePaths[0] ? null : mc.setJar(id, r.filePaths[0]);
  });
  h('mc:update', async (id, patch) => { const s = mc.update(id, patch); await visitorWanted(); return s; });
  h('mc:start', (id) => mc.start(id));
  h('mc:send', (id, line) => mc.send(id, line));
  h('mc:stop', (id) => mc.stop(id));
  h('mc:backup', (id) => mc.backup(id));
  h('mc:whitelist', (id) => mc.whitelist(id));
  h('mc:issue', (id, name) => mc.issueFor(id, name));
  h('mc:approve', (id, form) => mc.approve(id, form));
  h('mc:world', (id, opts) => mc.world(id, opts));
  h('mc:export', async (id, asZip) => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Pick where the world settings go', properties: ['openDirectory', 'createDirectory'] });
    return r.canceled || !r.filePaths[0] ? null : mc.exportWorld(id, { to: r.filePaths[0], zip: !!asZip });
  });
  h('mc:remove', (id) => mc.remove(id));
  h('mc:open-dir', async (id) => { const why = await shell.openPath(id ? mc.state(id).folder : dir); if (why) throw new Error(why); return true; });
  if (app && app.on) app.on('before-quit', () => { mc.stopAll(); if (visitor) visitor.close(); });
  visitorWanted();
  return mc;
}

module.exports = { makeServers, registerMinecraftIpc, cleanHost, readProps, setProps, readLine };
