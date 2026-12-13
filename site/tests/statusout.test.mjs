// The Alarms and Discord tabs on the Tools page: the fixed alarm message, its fail-closed guards and
// dispatch order, and the Discord message a bridge would post from status.json. Nothing here sends.
// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const S = require(join(here, '..', 'src', 'statusout-core.js'));
const dist = join(here, '..', 'dist');

test('the guards fail closed', () => {
  const ok = (a, k = 'webhook') => S.guard(k, a).ok;
  assert.equal(ok('https://hooks.example.com/in'), true);
  assert.equal(ok('http://hooks.example.com/in'), false);
  assert.equal(ok('https://user:pw@hooks.example.com/in'), false);
  for (const a of ['https://localhost/x', 'https://127.0.0.1/x', 'https://10.0.0.5/x', 'https://192.168.1.20/x',
    'https://172.20.1.1/x', 'https://169.254.1.1/x', 'https://[::1]/x', 'https://[fd00::1]/x', 'https://[fe80::1]/x',
    'https://[::ffff:192.168.0.1]/x', 'https://printer.local/x', 'https://box.lan/x', 'https://nas/x', 'not an address', '']) {
    assert.equal(ok(a), false, a);
  }
  assert.equal(ok(S.BRIDGE, 'discord'), true);
});

test('the dispatch order is Home Assistant, the bridge, then webhooks, each in the order given', () => {
  const d = [{ name: 'w1', kind: 'webhook' }, { name: 'd', kind: 'discord' }, { name: 'w2', kind: 'webhook' }, { name: 'h', kind: 'ha' }];
  assert.deepEqual(S.order(d).map((x) => x.name), ['h', 'd', 'w1', 'w2']);
});

test('a verified alarm sends to safe destinations only, and suspicion alone holds', () => {
  const base = { dests: [...S.SAMPLE], condition: 'destroyed', at: '2026-12-13T20:00:00Z', key: 'k-0011aabbccdd' };
  const v = S.simulate({ ...base, verified: true });
  assert.deepEqual(v.rows.map((r) => r.result), ['ready', 'ready', 'ready', 'refused']);
  assert.match(v.summary, /3 ready, 1 refused\. Nothing was sent\.$/);
  assert.deepEqual(Object.keys(v.body), ['schema', 'condition', 'app', 'at', 'idempotency_key']);
  assert.ok(v.size <= S.MAX_BYTES);
  const s = S.simulate({ ...base, verified: false });
  assert.ok(s.rows.every((r) => r.result !== 'ready'));
  assert.match(s.summary, /^Suspected: 3 held, 1 refused/);
  assert.throws(() => S.simulate({ ...base, verified: true, condition: 'anything' }));
  const big = S.simulate({ ...base, verified: true, key: 'k-' + 'a'.repeat(600) });
  assert.ok(big.rows.every((r) => r.result === 'refused'));
});

test('the curl command keeps https, no redirects and the same key, and quotes safely', () => {
  const body = S.payload({ condition: 'reset', at: 'x', key: "k-it's" });
  const c = S.curl({ kind: 'webhook', address: "https://a.example.com/it's" }, body);
  assert.match(c, /--proto =https --max-redirs 0/);
  assert.match(c, /Idempotency-Key: k-it'\\''s/);
  assert.match(c, /'https:\/\/a\.example\.com\/it'\\''s'$/);
  assert.equal(S.curl({ kind: 'discord', address: S.BRIDGE }, body), '');
  assert.equal(S.keyFrom(new Uint8Array([1, 2, 255, 16, 0, 9])), 'k-0102ff100009');
});

test('the Discord message from the published status stays inside Discord limits and mentions nobody', () => {
  const p = join(dist, 'status.json');
  const status = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : { project: 'P', overall: 'ok', channel: 'ci' };
  const m = S.discordMessage(status);
  assert.deepEqual(S.discordProblems(m), []);
  assert.deepEqual(m.allowed_mentions, { parse: [] });
  const off = S.discordMessage(status, { release: false, building: false, website: false });
  assert.equal(off.embeds[0].fields.length, 0);
  const long = S.discordMessage({ project: 'x'.repeat(400), overall: 'failed', channel: 'ci' });
  assert.ok(long.embeds[0].title.length <= S.LIMITS.title);
  assert.equal(long.embeds[0].color, S.COLORS.bad);
  assert.ok(S.discordProblems({ content: 'a'.repeat(2001), embeds: [{ fields: [{ name: 'n', value: '' }] }] }).length >= 2);
});

test('nothing on these tabs reaches the network or keeps anything', () => {
  const core = readFileSync(join(here, '..', 'src', 'statusout-core.js'), 'utf8');
  const tools = readFileSync(join(here, '..', 'src', 'tools.js'), 'utf8');
  const part = (name) => { const i = tools.indexOf(`function ${name}(`); assert.ok(i > 0, name); return tools.slice(i, tools.indexOf('\n    }\n', i)); };
  for (const src of [core, part('wireAlarms'), part('wireDiscord')]) {
    for (const bad of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'sendBeacon(', 'localStorage', 'sessionStorage', 'indexedDB']) {
      assert.equal(src.includes(bad), false, bad);
    }
  }
});

test('both tabs are on the built Tools page, every button with an icon', () => {
  const p = join(dist, 'tools.html');
  if (!existsSync(p)) return;
  const html = readFileSync(p, 'utf8');
  for (const tool of ['alarms', 'discord']) {
    const i = html.indexOf(`data-tool="${tool}"`);
    assert.ok(i > 0, tool);
    const j = html.indexOf('data-tool="', i + 12);
    const panel = html.slice(i, j > 0 ? j : undefined);
    const buttons = panel.match(/<button[\s\S]*?<\/button>/g) || [];
    assert.ok(buttons.length > 3, tool);
    for (const b of buttons) assert.ok(b.includes('<svg'), b.slice(0, 80));
  }
});
