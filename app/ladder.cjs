// The unlock ladder: after a lockout, a person can play their way out of the wait instead of
// sitting it out. Four rungs, top first: name a dish from its picture, ten easy sums, hit three
// moles in a 30 second round, and the clock (just waiting). A wrong answer moves them down a rung;
// winning any rung ends the wait. Winning never opens the lock (the PIN, password or code is still
// needed), never gives used tries back (it leaves one), and never changes the doubling waits. The
// ladder can be used three times in any rolling hour. Every answer is graded here, in the main
// process, against a one-use challenge that runs out after two minutes; the window only shows it.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const crypto = require('node:crypto');

const RUNGS = ['dish', 'sums', 'moles', 'clock'];
const CHALLENGE_MS = 2 * 60 * 1000;
const USES_PER_HOUR = 3;
const HOUR = 60 * 60 * 1000;
const DISHES = ['Har gow', 'Siu mai', 'Char siu bao', 'Egg tart'];
const SUMS = 10;
const ROUND_MS = 30000;
const HOLES = 9;
const MOLES = 10;
const MOLE_UP_MS = 1400;
const MOLES_TO_WIN = 3;
const SLACK_MS = 350;

// createLadder({ locks, now, random }): locks is the store from locks.cjs (waitLeft and clearWait).
// random(n) gives a whole number from 0 to n - 1; tests pass their own.
function createLadder({ locks, now = () => Date.now(), random = (n) => crypto.randomInt(n) }) {
  const challenges = new Map();   // challenge id to { lock, rung, made, ... }
  const floors = new Map();       // lock id to { floor, until }: the lowest rung still open for this wait
  let uses = [];                  // times a wait was first played, for the hourly cap

  const usesNow = () => { uses = uses.filter((t) => t > now() - HOUR); return uses.length; };
  const shuffle = (list) => { const a = list.slice(); for (let i = a.length - 1; i > 0; i -= 1) { const j = random(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const floorOf = (id, school) => {
    const until = now() + locks.waitLeft(id);
    const f = floors.get(id);
    if (f && Math.abs(f.until - until) < 2000) return f;
    const fresh = { floor: school ? 1 : 0, until, counted: false };
    floors.set(id, fresh);
    return fresh;
  };
  const view = (id, f) => ({ floor: f.floor, waitMs: locks.waitLeft(id), uses: usesNow(), usesMax: USES_PER_HOUR });

  // state(id, { school }): where the ladder stands for this lock's wait.
  function state(id, { school = false } = {}) {
    if (!locks.waitLeft(id)) return { ok: false, error: 'There is no wait to shorten.' };
    return { ok: true, ...view(id, floorOf(id, school)) };
  }

  // start(id, rung, { school }): a one-use challenge for the rung. Rungs above the floor are closed.
  function start(id, rung, { school = false } = {}) {
    if (!locks.waitLeft(id)) return { ok: false, error: 'There is no wait to shorten.' };
    const r = RUNGS.indexOf(rung);
    if (r < 0) return { ok: false, error: 'There is no such rung.' };
    const f = floorOf(id, school);
    if (school && r === 0) return { ok: false, error: 'School mode leaves the dish rung out.' };
    if (r < f.floor) return { ok: false, error: 'That rung is closed for this wait. A wrong answer moved you down.' };
    if (rung === 'clock') return { ok: true, rung, ...view(id, f) };
    if (!f.counted) {
      if (usesNow() >= USES_PER_HOUR) return { ok: false, capped: true, error: `The ladder has been used ${USES_PER_HOUR} times in the last hour. Wait out the clock this time.` };
      uses.push(now());
      f.counted = true;
    }
    for (const [cid, c] of challenges) if (c.lock === id) challenges.delete(cid);
    const cid = crypto.randomBytes(12).toString('hex');
    const c = { lock: id, rung, made: now() };
    let show;
    if (rung === 'dish') {
      c.answer = DISHES[random(DISHES.length)];
      show = { dish: DISHES.indexOf(c.answer), options: shuffle(DISHES) };
    } else if (rung === 'sums') {
      c.sums = Array.from({ length: SUMS }, () => { const a = 2 + random(8), b = 2 + random(8); return { a, b, options: shuffle([a + b - 1, a + b, a + b + 1, a + b + 2]) }; });
      c.next = 0;
      show = { sums: c.sums.map((s) => ({ text: `${s.a} + ${s.b}`, options: s.options })) };
    } else {
      // A mole pops up in a hole for MOLE_UP_MS. Never two at once in the same hole.
      const slot = (ROUND_MS - MOLE_UP_MS - 1000) / MOLES;
      c.moles = Array.from({ length: MOLES }, (_, i) => ({ hole: random(HOLES), at: Math.round(600 + i * slot + random(Math.max(1, Math.round(slot / 3)))) }));
      show = { roundMs: ROUND_MS, upMs: MOLE_UP_MS, holes: HOLES, moles: c.moles, need: MOLES_TO_WIN };
    }
    challenges.set(cid, c);
    return { ok: true, rung, challenge: cid, expiresMs: CHALLENGE_MS, ...show, ...view(id, f) };
  }

  const fall = (c, f, msg) => {
    f.floor = Math.max(f.floor, RUNGS.indexOf(c.rung) + 1);
    return { ok: true, won: false, down: true, rung: RUNGS[f.floor], error: msg, floor: f.floor };
  };
  const win = (c) => {
    const r = locks.clearWait(c.lock);
    floors.delete(c.lock);
    for (const [cid, x] of challenges) if (x.lock === c.lock) challenges.delete(cid);
    return r.ok ? { ok: true, won: true } : { ok: false, error: r.error };
  };

  // answer(challenge, reply): dish { name }, sums { index, value }, moles { hits: [{ mole, at }] }.
  function answer(cid, reply = {}) {
    const c = challenges.get(cid);
    if (!c) return { ok: false, error: 'That challenge was already used or never existed. Start the rung again.' };
    if (now() - c.made > CHALLENGE_MS) { challenges.delete(cid); return { ok: false, expired: true, error: 'That challenge ran out after 2 minutes. Start the rung again.' }; }
    if (!locks.waitLeft(c.lock)) { challenges.delete(cid); return { ok: false, error: 'The wait is already over.' }; }
    const f = floors.get(c.lock) || floorOf(c.lock, false);
    if (c.rung === 'dish') {
      challenges.delete(cid);
      return reply.name === c.answer ? win(c) : fall(c, f, `Not this time: that was ${c.answer.toLowerCase()}. Moved down to the sums.`);
    }
    if (c.rung === 'sums') {
      const s = c.sums[c.next];
      if (Number(reply.index) !== c.next) return { ok: false, error: 'Answer the sums in order.' };
      if (Number(reply.value) !== s.a + s.b) { challenges.delete(cid); return fall(c, f, `Not this time: ${s.a} + ${s.b} is ${s.a + s.b}. Moved down to the moles.`); }
      c.next += 1;
      if (c.next >= SUMS) { challenges.delete(cid); return win(c); }
      return { ok: true, won: false, next: c.next };
    }
    // Moles: the round cannot end early, and each mole counts once, only while it is up.
    const elapsed = now() - c.made;
    if (elapsed < ROUND_MS) return { ok: false, early: true, error: `The round has ${Math.ceil((ROUND_MS - elapsed) / 1000)} seconds left.` };
    challenges.delete(cid);
    const got = new Set();
    for (const h of Array.isArray(reply.hits) ? reply.hits.slice(0, 50) : []) {
      const m = c.moles[Number(h && h.mole)];
      const at = Number(h && h.at);
      if (m && at >= m.at - SLACK_MS && at <= m.at + MOLE_UP_MS + SLACK_MS && at <= elapsed) got.add(Number(h.mole));
    }
    return got.size >= MOLES_TO_WIN ? win(c) : fall(c, f, `Only ${got.size} of ${MOLES_TO_WIN} moles. Moved down to the clock.`);
  }

  return { state, start, answer };
}

function registerLadderIpc({ ipcMain, locks }) {
  const ladder = createLadder({ locks });
  const str = (v, max = 80) => (typeof v === 'string' ? v.slice(0, max) : '');
  const opts = (o) => ({ school: !!(o && o.school) });
  ipcMain.handle('ladder:state', (_e, id, o) => ladder.state(str(id), opts(o)));
  ipcMain.handle('ladder:start', (_e, id, rung, o) => ladder.start(str(id), str(rung, 10), opts(o)));
  ipcMain.handle('ladder:answer', (_e, cid, reply) => {
    const r = reply && typeof reply === 'object' ? reply : {};
    return ladder.answer(str(cid, 40), { name: str(r.name, 40), index: Number(r.index), value: Number(r.value),
      hits: Array.isArray(r.hits) ? r.hits.slice(0, 50).map((h) => ({ mole: Number(h && h.mole), at: Number(h && h.at) })) : [] });
  });
  return ladder;
}

module.exports = { createLadder, registerLadderIpc, RUNGS, DISHES, CHALLENGE_MS, USES_PER_HOUR, ROUND_MS, MOLES_TO_WIN };
