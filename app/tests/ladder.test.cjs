// The unlock ladder: waits that double after each lockout, each rung's grading, moving down on a
// wrong answer, the one-use and two minute rules, the hourly cap, School mode, what a win does and
// does not give back, and the page's wiring.
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const L = require('../locks.cjs');
const LD = require('../ladder.cjs');

const root = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
function setup() {
  const clock = { t: 5_000_000 };
  const now = () => clock.t;
  const locks = L.createLocks({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-ladder-')), now });
  locks.make('ws-prepare', 'Tab: Prepare', { kinds: ['pin'], pin: '4821' });
  const lockOut = () => { let r; for (let i = 0; i < L.TRIES; i += 1) r = locks.tryOpen('ws-prepare', { pin: '0000' }); return r; };
  let seed = 7;
  const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const ladder = LD.createLadder({ locks, now, random });
  return { clock, locks, lockOut, ladder };
}

test('waits double with each lockout, up to eight minutes', () => {
  const { clock, locks, lockOut } = setup();
  const waits = [];
  for (let i = 0; i < 5; i += 1) { const r = lockOut(); waits.push(r.waitMs); clock.t += r.waitMs + 1; }
  assert.deepStrictEqual(waits, [1, 2, 4, 8, 8].map((m) => m * 60000));
  assert.match(locks.tryOpen('ws-prepare', { pin: '0000' }).error, /then a 8 minute wait/);
  assert.ok(locks.tryOpen('ws-prepare', { pin: '4821' }).ok);
});

test('there is nothing to play without a wait', () => {
  const { ladder } = setup();
  assert.match(ladder.state('ws-prepare').error, /no wait/);
  assert.match(ladder.start('ws-prepare', 'dish').error, /no wait/);
});

test('naming the dish ends the wait and leaves one try, never five', () => {
  const { locks, lockOut, ladder } = setup();
  lockOut();
  const s = ladder.start('ws-prepare', 'dish');
  assert.ok(s.ok && s.challenge && s.options.length === 4);
  assert.deepStrictEqual([...s.options].sort(), [...LD.DISHES].sort());
  assert.deepStrictEqual(ladder.answer(s.challenge, { name: LD.DISHES[s.dish] }), { ok: true, won: true });
  const l = locks.list()[0];
  assert.strictEqual(l.waitMs, 0);
  assert.strictEqual(l.triesLeft, 1);
  assert.strictEqual(l.open, false, 'winning never opens the lock');
  // The next wrong try locks out again, for the doubled wait.
  assert.strictEqual(locks.tryOpen('ws-prepare', { pin: '0000' }).waitMs, 120000);
  // A used challenge is refused.
  assert.match(ladder.answer(s.challenge, { name: LD.DISHES[s.dish] }).error, /already used/);
});

test('a wrong answer moves down a rung and closes the rungs above', () => {
  const { lockOut, ladder } = setup();
  lockOut();
  const s = ladder.start('ws-prepare', 'dish');
  const wrong = LD.DISHES.find((d) => d !== LD.DISHES[s.dish]);
  const r = ladder.answer(s.challenge, { name: wrong });
  assert.ok(r.down && r.rung === 'sums' && r.floor === 1);
  assert.match(r.error, /Moved down to the sums/);
  assert.match(ladder.start('ws-prepare', 'dish').error, /closed/);
  // Sums: in order, one wrong answer moves down to the moles.
  const t = ladder.start('ws-prepare', 'sums');
  assert.strictEqual(t.sums.length, 10);
  const sum = (i) => t.sums[i].text.split(' + ').map(Number).reduce((a, b) => a + b);
  assert.match(ladder.answer(t.challenge, { index: 1, value: sum(1) }).error, /in order/);
  assert.deepStrictEqual(ladder.answer(t.challenge, { index: 0, value: sum(0) }), { ok: true, won: false, next: 1 });
  const d = ladder.answer(t.challenge, { index: 1, value: sum(1) + 1 });
  assert.ok(d.down && d.rung === 'moles');
  assert.strictEqual(ladder.state('ws-prepare').floor, 2);
});

test('ten right sums end the wait', () => {
  const { locks, lockOut, ladder } = setup();
  lockOut();
  const t = ladder.start('ws-prepare', 'sums');
  let r;
  for (let i = 0; i < 10; i += 1) r = ladder.answer(t.challenge, { index: i, value: t.sums[i].text.split(' + ').map(Number).reduce((a, b) => a + b) });
  assert.ok(r.won);
  assert.strictEqual(locks.list()[0].waitMs, 0);
});

test('the mole round cannot end early, and only moles hit while up count', () => {
  const { clock, locks, lockOut, ladder } = setup();
  lockOut();
  const m = ladder.start('ws-prepare', 'moles');
  assert.strictEqual(m.moles.length, 10);
  assert.ok(ladder.answer(m.challenge, { hits: [] }).early);
  clock.t += LD.ROUND_MS + 10;
  // Hits outside a mole's time, or the same mole twice, do not count.
  const fake = ladder.answer(m.challenge, { hits: [{ mole: 0, at: m.moles[0].at + 5000 }, { mole: 1, at: m.moles[1].at + 100 }, { mole: 1, at: m.moles[1].at + 200 }] });
  assert.ok(fake.down && fake.rung === 'clock');
  assert.match(fake.error, /Only 1 of 3 moles/);
  assert.match(ladder.start('ws-prepare', 'moles').error, /closed/);
  assert.ok(ladder.start('ws-prepare', 'clock').ok, 'the clock is always open');
  assert.ok(locks.list()[0].waitMs > 0);
});

test('three moles hit in time win', () => {
  const { clock, lockOut, ladder } = setup();
  lockOut();
  const m = ladder.start('ws-prepare', 'moles');
  clock.t += LD.ROUND_MS + 10;
  const r = ladder.answer(m.challenge, { hits: [0, 1, 2].map((i) => ({ mole: i, at: m.moles[i].at + 300 })) });
  assert.ok(r.won);
});

test('a challenge runs out after two minutes', () => {
  const { clock, locks, ladder } = setup();
  for (let w = 0; w < 3; w += 1) { for (let i = 0; i < L.TRIES; i += 1) locks.tryOpen('ws-prepare', { pin: '0' }); if (w < 2) clock.t += 10 * 60000; }
  const s = ladder.start('ws-prepare', 'dish');   // a 4 minute wait, longer than the challenge
  clock.t += LD.CHALLENGE_MS + 1;
  assert.ok(ladder.answer(s.challenge, { name: LD.DISHES[s.dish] }).expired);
});

test('the ladder is capped at three uses an hour, and School mode skips the dish', () => {
  const { clock, locks, lockOut, ladder } = setup();
  for (let i = 0; i < LD.USES_PER_HOUR; i += 1) {
    lockOut();
    const s = ladder.start('ws-prepare', 'sums');
    assert.ok(s.ok);
    assert.strictEqual(s.uses, i + 1);
    // Starting another rung in the same wait is the same use.
    ladder.answer(s.challenge, { index: 0, value: -1 });
    assert.strictEqual(ladder.state('ws-prepare').uses, i + 1);
    clock.t += 10 * 60000;
  }
  lockOut();
  const c = ladder.start('ws-prepare', 'sums');
  assert.ok(c.capped);
  clock.t += 61 * 60000;
  locks.tryOpen('ws-prepare', { pin: '4821' });
  lockOut();
  assert.strictEqual(ladder.state('ws-prepare', { school: true }).floor, 1);
  assert.match(ladder.start('ws-prepare', 'dish', { school: true }).error, /School mode/);
  assert.ok(ladder.start('ws-prepare', 'sums', { school: true }).ok);
});

test('the ladder is wired into the locks, the preload and the page', () => {
  assert.match(read('app/locks.cjs'), /registerLadderIpc\(\{ ipcMain, locks \}\)/);
  const pre = read('app/preload.cjs');
  for (const ch of ['ladder:state', 'ladder:start', 'ladder:answer']) assert.ok(pre.includes(`'${ch}'`), ch);
  const html = read('app/ui/index.html');
  assert.ok(html.indexOf('locks.js') < html.indexOf('ladder.js'));
  const page = read('app/ui/ladder.js');
  assert.ok(!/\.answer\s*[=!]==?|\ba\s*\+\s*b\b/.test(page), 'the window never grades an answer');
  assert.match(read('app/ui/locks.js'), /Play to shorten the wait/);
});
