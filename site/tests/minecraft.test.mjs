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
