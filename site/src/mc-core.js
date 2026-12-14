// The working parts behind the Minecraft rule examples: the offline-mode player id a server gives a
// name, one-time approval codes with every refusal the rule asks for, whitelist.json read and written
// in the server's own format, and server.properties for a pre-generated world of a chosen size.
// Nothing here talks to a server or the network; the app this website is for hosts no game server.
// SPDX-License-Identifier: AGPL-3.0-only
(function (g) {
  'use strict';

  // ---- MD5 (RFC 1321), only for the name-based player id below.
  function md5(bytes) {
    const K = new Uint32Array(64), S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
    for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0;
    const n = bytes.length, words = ((n + 8) >>> 6) + 1, M = new Uint32Array(words * 16);
    for (let i = 0; i < n; i++) M[i >> 2] |= bytes[i] << ((i % 4) * 8);
    M[n >> 2] |= 0x80 << ((n % 4) * 8);
    M[words * 16 - 2] = (n * 8) >>> 0; M[words * 16 - 1] = Math.floor(n / 0x20000000);
    let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
    for (let o = 0; o < M.length; o += 16) {
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let F, j;
        if (i < 16) { F = (B & C) | (~B & D); j = i; } else if (i < 32) { F = (D & B) | (~D & C); j = (5 * i + 1) % 16; } else if (i < 48) { F = B ^ C ^ D; j = (3 * i + 5) % 16; } else { F = C ^ (B | ~D); j = (7 * i) % 16; }
        const s = S[(i >> 4) * 4 + (i % 4)];
        F = (F + A + K[i] + M[o + j]) >>> 0;
        A = D; D = C; C = B; B = (B + ((F << s) | (F >>> (32 - s)))) >>> 0;
      }
      a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
    }
    const out = new Uint8Array(16);
    [a0, b0, c0, d0].forEach((w, i) => { for (let k = 0; k < 4; k++) out[i * 4 + k] = (w >>> (8 * k)) & 255; });
    return out;
  }
  const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  const utf8 = (s) => new TextEncoder().encode(s);

  // The id an offline-mode server gives a player name: a version 3 UUID of "OfflinePlayer:" + name.
  // Online-mode servers use the account's own id instead, which only Mojang can say.
  function offlineUuid(name) {
    const b = md5(utf8(`OfflinePlayer:${name}`));
    b[6] = (b[6] & 0x0f) | 0x30; b[8] = (b[8] & 0x3f) | 0x80;
    const h = hex(b);
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  const validName = (n) => /^[A-Za-z0-9_]{3,16}$/.test(n);

  // whitelist.json as the server writes it: a list of { uuid, name }.
  function readWhitelist(text) {
    let v;
    try { v = JSON.parse(text); } catch { throw new Error('This is not JSON.'); }
    if (!Array.isArray(v)) throw new Error('A whitelist file is a list of players.');
    return v.map((e, i) => {
      if (!e || typeof e.name !== 'string' || typeof e.uuid !== 'string') throw new Error(`Entry ${i + 1} needs a name and a uuid.`);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(e.uuid)) throw new Error(`Entry ${i + 1} has a uuid in the wrong shape.`);
      return { uuid: e.uuid.toLowerCase(), name: e.name };
    });
  }
  const writeWhitelist = (list) => `${JSON.stringify(list.map((e) => ({ uuid: e.uuid, name: e.name })), null, 2)}\n`;

  // ---- One-time approval codes. A code is for one server and one profile, works once, and expires.
  const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  function makeCode(rand) {
    const r = rand || ((n) => { const a = new Uint8Array(n); (g.crypto || globalThis.crypto).getRandomValues(a); return a; });
    const b = r(6);
    const c = Array.from(b, (x) => ALPHA[x % ALPHA.length]).join('');
    return `${c.slice(0, 3)}-${c.slice(3)}`;
  }
  function newGate() { return { codes: [], tries: [], whitelist: [], bans: [], ops: [] }; }
  // The disconnect message the server shows a player who is not listed. It holds no link.
  function issue(gate, { server, name, now, lifeMin, rand }) {
    const code = makeCode(rand);
    gate.codes.push({ code, server, name: name.toLowerCase(), until: now + lifeMin * 60000, used: false });
    return { code, message: `You are not on this server's whitelist. Your approval code is ${code}. It works once, for ${name} on this server, for ${lifeMin} minute${lifeMin === 1 ? '' : 's'}.` };
  }
  // The visitor page: every refusal the rule names, checked before anything is written.
  function approve(gate, { server, name, code, now, settings }) {
    const s = settings || {};
    if (!s.whitelist) return { ok: false, why: 'off', text: 'The whitelist is off on this server, so anyone can join and no code is needed.' };
    if (!s.visitor) return { ok: false, why: 'closed', text: 'The visitor page is turned off for this server. Only an operator can add players.' };
    gate.tries = gate.tries.filter((t) => now - t < 60000);
    if (gate.tries.length >= 5) return { ok: false, why: 'rate', text: 'Too many tries in the last minute. Wait a minute and try again.' };
    gate.tries.push(now);
    if (!validName(name)) return { ok: false, why: 'name', text: 'A player name is 3 to 16 letters, digits or underscores.' };
    if (gate.bans.some((b) => b.toLowerCase() === name.toLowerCase())) return { ok: false, why: 'banned', text: 'This player is banned on this server. A code never lifts a ban.' };
    const c = gate.codes.find((x) => x.code === String(code || '').trim().toUpperCase());
    if (!c) return { ok: false, why: 'unknown', text: 'That code was not issued by this server.' };
    if (c.used) return { ok: false, why: 'used', text: 'That code was used already. Join again to get a fresh code in the disconnect message.' };
    if (now > c.until) return { ok: false, why: 'expired', text: 'That code has expired. Join again to get a fresh one.' };
    if (c.server !== server) return { ok: false, why: 'server', text: 'That code belongs to another server.' };
    if (c.name !== name.toLowerCase()) return { ok: false, why: 'profile', text: 'That code was issued to another player.' };
    c.used = true;
    const uuid = offlineUuid(name);
    const had = gate.whitelist.some((e) => e.uuid === uuid);
    if (!had) gate.whitelist.push({ uuid, name });
    const back = gate.whitelist.find((e) => e.uuid === uuid);
    return { ok: !!back, why: 'ok', uuid, added: !had, text: back ? `Read back from whitelist.json: ${back.name}, ${back.uuid}. Reconnect to join.` : 'The entry did not read back, so nothing is approved.' };
  }

  // ---- World generation: server.properties and the size of a pre-generated square of chunks.
  const VERSIONS = [
    { id: '1.21.4', types: ['minecraft:normal', 'minecraft:flat', 'minecraft:large_biomes', 'minecraft:amplified'] },
    { id: '1.21.1', types: ['minecraft:normal', 'minecraft:flat', 'minecraft:large_biomes', 'minecraft:amplified'] },
    { id: '1.20.1', types: ['minecraft:normal', 'minecraft:flat', 'minecraft:large_biomes', 'minecraft:amplified'] },
  ];
  function worldPlan({ chunks, shape }) {
    const side = Math.max(1, Math.round(chunks));
    const total = shape === 'circle' ? Math.round(Math.PI * (side / 2) ** 2) : side * side;
    // The square is centred on spawn, so count the 32 by 32 chunk region files it touches.
    const lo = -Math.floor(side / 2), hi = lo + side - 1;
    const regionsAcross = Math.floor(hi / 32) - Math.floor(lo / 32) + 1;
    const regions = shape === 'circle' ? Math.ceil(Math.PI * (regionsAcross / 2) ** 2) : regionsAcross * regionsAcross;
    const blocks = side * 16;
    // About 6 to 10 KB a chunk on disk for a normal world, by the region files of a sample world.
    return { side, total, blocks, regions, border: blocks, mbLow: Math.round((total * 6) / 1024), mbHigh: Math.round((total * 10) / 1024) };
  }
  function properties({ seed, levelType, difficulty, structures, chunks, motd, viewDistance }) {
    const p = worldPlan({ chunks, shape: 'square' });
    const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[:=]/g, (c) => `\\${c}`);
    const rows = [
      ['level-name', 'world'], ['level-seed', esc(seed)], ['level-type', esc(levelType)],
      ['generate-structures', String(!!structures)], ['difficulty', difficulty], ['max-world-size', String(Math.ceil(p.blocks / 2))],
      ['view-distance', String(viewDistance || 10)], ['white-list', 'true'], ['enforce-whitelist', 'true'], ['online-mode', 'true'], ['motd', esc(motd || 'A world made with the generator example')],
    ];
    return `#Minecraft server properties\n${rows.map(([k, v]) => `${k}=${v}`).join('\n')}\n`;
  }
  // A preview of land and water for a seed: value noise, the same picture for the same seed.
  function seedHash(s) { let h = 2166136261; for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  function terrain(seed, n, scale) {
    const h0 = seedHash(seed);
    const rnd = (x, y) => { let h = (h0 ^ Math.imul(x, 374761393) ^ Math.imul(y, 668265263)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
    const sm = (t) => t * t * (3 - 2 * t);
    const noise = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), fx = sm(x - xi), fy = sm(y - yi);
      const a = rnd(xi, yi), b = rnd(xi + 1, yi), c = rnd(xi, yi + 1), d = rnd(xi + 1, yi + 1);
      return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy; };
    const out = new Float32Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let v = 0, amp = 1, f = scale, sum = 0;
      for (let o = 0; o < 4; o++) { v += noise(x * f, y * f) * amp; sum += amp; amp /= 2; f *= 2; }
      out[y * n + x] = v / sum;
    }
    return out;
  }


  // ---- Game server manager: versions by edition and channel, which server flavour has a build for
  // which version, the Java a version needs, the start files for each place a server can run, and a
  // console that answers the usual commands on a sample server.
  const SM = {
    java: { Release: ['1.21.4', '1.21.3', '1.21.1', '1.20.6', '1.20.4'], Preview: ['25w02a', '24w46a', '24w45a'], Older: ['1.16.5', '1.12.2', '1.8.9', '1.7.10', 'Beta 1.7.3'] },
    bedrock: { Release: ['1.21.50', '1.21.44', '1.21.40'], Preview: ['Preview 1.21.60.24', 'Preview 1.21.60.21'], Older: ['1.20.81', '1.19.83', '1.18.33'] },
    flavours: { java: ['Vanilla', 'Paper', 'Fabric', 'Forge', 'NeoForge', 'Purpur'], bedrock: ['Vanilla Bedrock server'] },
    places: ['This PC', 'Docker', 'SSH', 'SSH Docker'],
  };
  const minorOf = (v) => { const m = /^1\.(\d+)(?:\.(\d+))?/.exec(v); return m ? [+m[1], +(m[2] || 0)] : [0, 0]; };
  function availability({ edition, channel, version, flavour }) {
    if (edition !== 'java') return '';
    const [mj, mn] = minorOf(version);
    if (channel === 'Preview' && flavour !== 'Vanilla' && flavour !== 'Fabric') return `${flavour} has no build for snapshot ${version}. Vanilla and Fabric do.`;
    if (version.startsWith('Beta') && flavour !== 'Vanilla') return `${flavour} has no build for ${version}. Only the original server exists.`;
    if (flavour === 'Fabric' && channel === 'Older' && mj < 14) return `Fabric starts at 1.14, so ${version} is unavailable with it.`;
    if (flavour === 'NeoForge' && (channel === 'Older' || mj < 20 || (mj === 20 && mn < 2))) return `NeoForge starts at 1.20.2, so ${version} is unavailable with it.`;
    if (flavour === 'Purpur' && channel === 'Older' && mj < 14) return `Purpur starts at 1.14, so ${version} is unavailable with it.`;
    if (flavour === 'Paper' && version.startsWith('1.7')) return `Paper starts at 1.8, so ${version} is unavailable with it.`;
    return '';
  }
  function javaFor({ edition, channel, version }) {
    if (edition !== 'java') return 0;
    const [mj, mn] = minorOf(version);
    if (channel === 'Preview' || mj > 20 || (mj === 20 && mn >= 5)) return 21;
    if (mj >= 18) return 17;
    if (mj === 17) return 16;
    return 8;
  }
  const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'server';
  function startFiles(sv) {
    const name = slug(sv.name);
    const java = sv.edition === 'java';
    const port = java ? 25565 : 19132;
    const mem = `${sv.memory || 2}G`;
    const files = [{ name: 'server.properties', text: properties({ seed: sv.seed || '', levelType: 'minecraft:normal', difficulty: sv.difficulty, structures: true, chunks: 100, motd: sv.name, viewDistance: sv.view })
      .replace('max-world-size=800\n', '').replace(/white-list=true\nenforce-whitelist=true\n/, sv.whitelist ? (java ? 'white-list=true\nenforce-whitelist=true\n' : 'allow-list=true\n') : (java ? 'white-list=false\n' : 'allow-list=false\n'))
      .replace('online-mode=true\n', `online-mode=true\nmax-players=${sv.players}\nserver-port=${port}\n`) }];
    const eulaNote = 'The server needs you to accept the Minecraft EULA yourself before it starts.';
    if (sv.place === 'Docker' || sv.place === 'SSH Docker') {
      const image = java ? 'itzg/minecraft-server' : 'itzg/minecraft-bedrock-server';
      const type = { Vanilla: 'VANILLA', Paper: 'PAPER', Fabric: 'FABRIC', Forge: 'FORGE', NeoForge: 'NEOFORGE', Purpur: 'PURPUR' }[sv.flavour] || 'VANILLA';
      const env = java ? [['TYPE', type], ['VERSION', sv.version], ['MEMORY', mem], ['DIFFICULTY', sv.difficulty], ['VIEW_DISTANCE', String(sv.view)], ['MAX_PLAYERS', String(sv.players)], ['ENFORCE_WHITELIST', String(!!sv.whitelist).toUpperCase()]]
        : [['VERSION', sv.version.replace(/^Preview /, '')], ['DIFFICULTY', sv.difficulty], ['VIEW_DISTANCE', String(sv.view)], ['MAX_PLAYERS', String(sv.players)], ['ALLOW_LIST', String(!!sv.whitelist)]];
      files.push({ name: 'compose.yaml', text: `# ${eulaNote}\n# Change EULA to "TRUE" only once you have read and accepted it.\nservices:\n  ${name}:\n    image: ${image}\n    restart: unless-stopped\n    ports:\n      - "${port}:${port}${java ? '' : '/udp'}"\n    environment:\n      EULA: "FALSE"\n${env.map(([k, v]) => `      ${k}: "${v}"`).join('\n')}\n    volumes:\n      - ./data:/data\n` });
    } else if (sv.place === 'SSH') {
      const exec = java ? `/usr/bin/java -Xms1G -Xmx${mem} -jar server.jar nogui` : '/opt/' + name + '/bedrock_server';
      files.push({ name: `${name}.service`, text: `# A systemd unit for the server's own machine. ${eulaNote}\n[Unit]\nDescription=Minecraft server ${sv.name}\nAfter=network-online.target\n\n[Service]\nUser=minecraft\nWorkingDirectory=/opt/${name}\nExecStart=${exec}\nRestart=on-failure\nSuccessExitStatus=0 143\n\n[Install]\nWantedBy=multi-user.target\n` });
    } else {
      files.push({ name: 'start.bat', text: `@echo off\r\nrem ${eulaNote}\r\ncd /d "%~dp0"\r\n${java ? `java -Xms1G -Xmx${mem} -jar server.jar nogui` : 'bedrock_server.exe'}\r\npause\r\n` });
    }
    return files;
  }
  // The console of a sample server: what a server prints back for the usual commands.
  function consoleRun(sv, line, clock) {
    const t = `[${clock}]`;
    const cmd = String(line || '').trim().replace(/^\//, '');
    if (!cmd) return [];
    if (!sv.running) return [[`${t} The server is stopped, so nothing was sent.`, 1]];
    const [verb, ...rest] = cmd.split(/\s+/);
    const arg = rest.join(' ');
    const out = (s, k) => [[`${t} ${s}`, k || 0]];
    switch (verb.toLowerCase()) {
      case 'help': return out('Commands here: help, list, say, op, deop, whitelist add, whitelist remove, whitelist list, time set, weather, stop');
      case 'list': return out(`There are ${sv.online.length} of a max of ${sv.players} players online: ${sv.online.join(', ')}`);
      case 'say': return arg ? out(`[Server] ${arg}`) : out('Say what? Type say and a message.', 1);
      case 'op': if (!validName(arg)) return out('Op whom? Type op and a player name.', 1); if (!sv.ops.includes(arg)) sv.ops.push(arg); return out(`Made ${arg} a server operator`, 2);
      case 'deop': sv.ops = sv.ops.filter((x) => x !== arg); return out(`Made ${arg} no longer a server operator`);
      case 'whitelist': {
        const [sub, who] = rest;
        if (sub === 'list') return out(sv.wl.length ? `There are ${sv.wl.length} whitelisted players: ${sv.wl.join(', ')}` : 'There are no whitelisted players');
        if (!validName(who || '')) return out('Type whitelist add, remove or list, then a player name.', 1);
        if (sub === 'add') { if (sv.wl.includes(who)) return out('Player is already whitelisted', 1); sv.wl.push(who); return out(`Added ${who} to the whitelist`, 2); }
        if (sub === 'remove') { if (!sv.wl.includes(who)) return out('Player is not whitelisted', 1); sv.wl = sv.wl.filter((x) => x !== who); return out(`Removed ${who} from the whitelist`); }
        return out('Type whitelist add, remove or list, then a player name.', 1);
      }
      case 'time': return /^set (day|night|noon|midnight|\d+)$/.test(arg) ? out(`Set the time to ${arg.slice(4)}`) : out('Type time set day, night or a number.', 1);
      case 'weather': return /^(clear|rain|thunder)$/.test(arg) ? out(`Set the weather to ${arg}`) : out('Type weather clear, rain or thunder.', 1);
      case 'stop': sv.running = false; sv.online = []; return [[`${t} Stopping the server`, 1], [`${t} Saving worlds`, 0], [`${t} Server stopped cleanly`, 2]];
      default: return out(`Unknown or incomplete command: ${verb}. Type help for the list.`, 1);
    }
  }
  g.BSG_MC = Object.freeze({ md5: (s) => hex(md5(utf8(s))), offlineUuid, validName, readWhitelist, writeWhitelist, makeCode, newGate, issue, approve, VERSIONS, worldPlan, properties, terrain, seedHash, SM, availability, javaFor, startFiles, consoleRun });
}(typeof window !== 'undefined' ? window : globalThis));
