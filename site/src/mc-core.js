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

  g.BSG_MC = Object.freeze({ md5: (s) => hex(md5(utf8(s))), offlineUuid, validName, readWhitelist, writeWhitelist, makeCode, newGate, issue, approve, VERSIONS, worldPlan, properties, terrain, seedHash });
}(typeof window !== 'undefined' ? window : globalThis));
