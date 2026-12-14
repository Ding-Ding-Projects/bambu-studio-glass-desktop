// Tests for the Minecraft rule examples page: the whitelist approval rule (codes that work once, for
// one server and one player, with every refusal the rule names) and the world generator's files.
// Run with: node --test site/tests/
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src');
const dist = join(here, '..', 'dist');
const box = { crypto: globalThis.crypto, TextEncoder, Uint8Array, Math, JSON };
box.window = box;
runInNewContext(readFileSync(join(src, 'mc-core.js'), 'utf8'), box);
const M = box.BSG_MC;

test('md5 and offline ids match the ones a server makes', () => {
  for (const s of ['', 'a', 'OfflinePlayer:Notch', 'x'.repeat(200)]) assert.equal(M.md5(s), createHash('md5').update(s).digest('hex'));
  assert.equal(M.offlineUuid('Notch'), 'b50ad385-829d-3141-a216-7e7d7539ba7f');
  assert.ok(M.validName('Steve_1') && !M.validName('ab') && !M.validName('bad name'));
});

test('a code works once, for its own server and player, and every refusal is named', () => {
  const settings = { whitelist: true, visitor: true };
  const g = M.newGate();
  g.bans = ['Griefer'];
  let t = 1_000_000;
  const a = M.issue(g, { server: 's1', name: 'Steve', now: t, lifeMin: 5 });
  assert.match(a.code, /^[A-Z2-9]{3}-[A-Z2-9]{3}$/);
  assert.ok(!/https?:|www\.|\.com|\//i.test(a.message), 'the disconnect message holds no link');
  assert.equal(M.approve(g, { server: 's1', name: 'Steve', code: a.code, now: t, settings: { whitelist: true, visitor: false } }).why, 'closed');
  assert.equal(M.approve(g, { server: 's1', name: 'Steve', code: a.code, now: t, settings: { whitelist: false, visitor: true } }).why, 'off');
  assert.equal(M.approve(g, { server: 's1', name: 'Alex', code: a.code, now: t, settings }).why, 'profile');
  assert.equal(M.approve(g, { server: 's2', name: 'Steve', code: a.code, now: t, settings }).why, 'server');
  assert.equal(M.approve(g, { server: 's1', name: 'Griefer', code: a.code, now: t, settings }).why, 'banned');
  t += 61_000;
  const ok = M.approve(g, { server: 's1', name: 'Steve', code: a.code, now: t, settings });
  assert.ok(ok.ok && ok.added);
  assert.equal(g.whitelist[0].uuid, M.offlineUuid('Steve'));
  assert.equal(M.approve(g, { server: 's1', name: 'Steve', code: a.code, now: t, settings }).why, 'used');
  const b = M.issue(g, { server: 's1', name: 'Alex', now: t, lifeMin: 1 });
  assert.equal(M.approve(g, { server: 's1', name: 'Alex', code: b.code, now: t + 61_000, settings }).why, 'expired');
  t += 200_000;
  for (let i = 0; i < 5; i++) M.approve(g, { server: 's1', name: 'Zed1', code: 'AAA-AAA', now: t, settings });
  assert.equal(M.approve(g, { server: 's1', name: 'Zed1', code: 'AAA-AAA', now: t, settings }).why, 'rate');
});

test('whitelist.json reads back and the world files carry the chosen settings', () => {
  const list = [{ uuid: M.offlineUuid('Steve'), name: 'Steve' }];
  assert.deepEqual(JSON.parse(JSON.stringify(M.readWhitelist(M.writeWhitelist(list)))), list);
  assert.throws(() => M.readWhitelist('{}'));
  assert.throws(() => M.readWhitelist('[{"name":"x","uuid":"nope"}]'));
  const p = M.worldPlan({ chunks: 100, shape: 'square' });
  assert.deepEqual({ ...p }, { side: 100, total: 10000, blocks: 1600, regions: 16, border: 1600, mbLow: 59, mbHigh: 98 });
  assert.ok(M.worldPlan({ chunks: 100, shape: 'circle' }).total < p.total);
  const props = M.properties({ seed: 'a:b=c', levelType: 'minecraft:flat', difficulty: 'hard', structures: false, chunks: 100, motd: 'Hi', viewDistance: 12 });
  for (const line of ['level-seed=a\\:b\\=c', 'level-type=minecraft\\:flat', 'difficulty=hard', 'generate-structures=false', 'max-world-size=800', 'view-distance=12', 'white-list=true']) assert.ok(props.includes(`\n${line}\n`), line);
  assert.ok(!/eula/i.test(props));
});

test('the page runs nothing, sends nothing and leaves the EULA to the person', { skip: !existsSync(join(dist, 'minecraft.html')) && 'the website is not built' }, () => {
  const html = readFileSync(join(dist, 'minecraft.html'), 'utf8');
  assert.ok(html.includes('id="whitelist"') && html.includes('id="worldgen"'));
  assert.ok(/<input type="checkbox" data-mc-eula>/.test(html), 'the EULA box starts unticked');
  const js = readFileSync(join(src, 'mc.js'), 'utf8') + readFileSync(join(src, 'mc-core.js'), 'utf8');
  assert.ok(!/localStorage|fetch\(|XMLHttpRequest|WebSocket|sendBeacon|eula\.txt'/.test(js));
  assert.ok(!/\bAMS\b|filament/i.test(html));
});

test('the server manager refuses versions a flavour has no build for and picks the Java a version needs', () => {
  assert.equal(M.availability({ edition: 'java', channel: 'Release', version: '1.21.4', flavour: 'Paper' }), '');
  assert.match(M.availability({ edition: 'java', channel: 'Older', version: '1.7.10', flavour: 'Paper' }), /Paper starts at 1\.8/);
  assert.match(M.availability({ edition: 'java', channel: 'Preview', version: '25w02a', flavour: 'Forge' }), /no build for snapshot/);
  assert.equal(M.availability({ edition: 'java', channel: 'Preview', version: '25w02a', flavour: 'Fabric' }), '');
  assert.match(M.availability({ edition: 'java', channel: 'Older', version: '1.16.5', flavour: 'NeoForge' }), /NeoForge starts at 1\.20\.2/);
  assert.equal(M.availability({ edition: 'bedrock', channel: 'Release', version: '1.21.50', flavour: 'Vanilla Bedrock server' }), '');
  const j = (version, channel = 'Release') => M.javaFor({ edition: 'java', channel, version });
  assert.deepEqual([j('1.21.4'), j('1.20.6'), j('1.20.4'), j('1.18.2'), j('1.17.1'), j('1.12.2'), j('25w02a', 'Preview')], [21, 21, 17, 17, 16, 8, 21]);
  assert.equal(M.javaFor({ edition: 'bedrock', channel: 'Release', version: '1.21.50' }), 0);
});

test('start files match the place a server runs and never accept the EULA for the person', () => {
  const base = { name: 'Kids world', edition: 'java', channel: 'Release', version: '1.21.4', flavour: 'Paper', view: 10, difficulty: 'easy', players: 10, whitelist: true };
  const docker = M.startFiles({ ...base, place: 'Docker' });
  assert.deepEqual([...docker.map((f) => f.name)], ['server.properties', 'compose.yaml']);
  const compose = docker[1].text;
  assert.ok(compose.includes('itzg/minecraft-server') && compose.includes('TYPE') && compose.includes('PAPER'));
  assert.ok(/EULA[^\n]*FALSE/.test(compose) && !/EULA[^\n]*"TRUE"\s*$/m.test(compose.split('\n').filter((l) => !l.startsWith('#')).join('\n')));
  assert.ok(docker[0].text.includes('max-players=10') && docker[0].text.includes('server-port=25565') && docker[0].text.includes('white-list=true'));
  const bedrock = M.startFiles({ ...base, edition: 'bedrock', version: '1.21.50', flavour: 'Vanilla Bedrock server', place: 'SSH Docker' });
  assert.ok(bedrock[0].text.includes('allow-list=true') && !bedrock[0].text.includes('white-list') && bedrock[0].text.includes('server-port=19132'));
  assert.ok(bedrock[1].text.includes('itzg/minecraft-bedrock-server'));
  const ssh = M.startFiles({ ...base, place: 'SSH' });
  assert.equal(ssh[1].name, 'kids-world.service');
  assert.ok(ssh[1].text.includes('[Service]') && ssh[1].text.includes('server.jar nogui'));
  const pc = M.startFiles({ ...base, place: 'This PC' });
  assert.equal(pc[1].name, 'start.bat');
  assert.ok(pc[1].text.includes('\r\n') && pc[1].text.includes('java -Xms1G'));
  for (const set of [docker, bedrock, ssh, pc]) for (const f of set) assert.ok(!/eula=true/i.test(f.text), `${f.name} leaves the EULA to the person`);
});

test('the console answers the usual commands and a stopped server gets nothing', () => {
  const sv = { running: true, players: 20, online: ['maker_ana', 'bench_kai'], ops: [], wl: [] };
  const first = (line) => M.consoleRun(sv, line, '12:00:00')[0][0];
  assert.match(first('list'), /There are 2 of a max of 20 players online: maker_ana, bench_kai/);
  assert.match(first('/say hello'), /\[Server\] hello/);
  assert.match(first('whitelist add Steve'), /Added Steve/);
  assert.match(first('whitelist add Steve'), /already whitelisted/);
  assert.match(first('whitelist list'), /1 whitelisted players: Steve/);
  assert.match(first('op Steve'), /Made Steve a server operator/);
  assert.match(first('time set day'), /Set the time to day/);
  assert.match(first('weather snow'), /clear, rain or thunder/);
  assert.match(first('fly'), /Unknown or incomplete command/);
  assert.equal(M.consoleRun(sv, '   ', '12:00:00').length, 0);
  assert.equal(M.consoleRun(sv, 'stop', '12:00:01').length, 3);
  assert.equal(sv.running, false);
  assert.equal(sv.online.length, 0);
  assert.match(first('list'), /nothing was sent/);
});
