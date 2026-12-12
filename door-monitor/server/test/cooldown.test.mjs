import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CooldownSession, TIMEOUT_MS, coolEnough, fansGcode } from '../src/cooldown.mjs';
import { readTemperatures } from '../src/temperatures.mjs';

const hot = (gcodeState) => ({ gcodeState, bed: 65, chamber: 45 });

test('a print that ends turns the fans on, and off once bed and chamber are cool', () => {
  const s = new CooldownSession();
  assert.equal(s.observe(hot('RUNNING'), 0, true), null);
  assert.equal(s.observe(hot('FINISH'), 1000, true), 'on');
  assert.equal(s.phase, 'cooling');
  assert.equal(s.observe({ gcodeState: 'FINISH', bed: 39, chamber: 41 }, 2000, true), null);
  assert.equal(s.observe({ gcodeState: 'FINISH', bed: 39, chamber: 40 }, 3000, true), 'off');
  assert.equal(s.phase, 'cooled');
});

test('the fans never run longer than five minutes', () => {
  const s = new CooldownSession();
  s.observe(hot('RUNNING'), 0, true);
  assert.equal(s.observe(hot('FAILED'), 0, true), 'on');
  assert.equal(s.remainingMs(1000), TIMEOUT_MS - 1000);
  assert.equal(s.observe(hot('FAILED'), TIMEOUT_MS - 1, true), null);
  assert.equal(s.observe(hot('FAILED'), TIMEOUT_MS, true), 'off');
  assert.equal(s.phase, 'timed-out');
  assert.equal(s.remainingMs(TIMEOUT_MS), 0);
});

test('only an end that was seen happening starts a cool down', () => {
  const s = new CooldownSession();
  assert.equal(s.observe(hot('FINISH'), 0, true), null);
  assert.equal(s.observe(hot('IDLE'), 1, true), null);
  assert.equal(s.observe(hot('FINISH'), 2, true), null);
});

test('switching on during a print counts, switching on after it ended does not', () => {
  const during = new CooldownSession();
  during.observe(hot('RUNNING'), 0, false);
  assert.equal(during.observe(hot('FINISH'), 1, true), 'on');
  const after = new CooldownSession();
  after.observe(hot('RUNNING'), 0, false);
  assert.equal(after.observe(hot('FINISH'), 1, false), null);
  assert.equal(after.observe(hot('FINISH'), 2, true), null);
});

test('switching off stops the fans, and a new print takes them over', () => {
  const off = new CooldownSession();
  off.observe(hot('RUNNING'), 0, true);
  off.observe(hot('FINISH'), 1, true);
  assert.equal(off.observe(hot('FINISH'), 2, false), 'off');
  const next = new CooldownSession();
  next.observe(hot('RUNNING'), 0, true);
  next.observe(hot('FINISH'), 1, true);
  assert.equal(next.observe(hot('PREPARE'), 2, true), null);
  assert.equal(next.phase, 'idle');
});

test('a missing chamber sensor leaves the bed to decide, an unknown bed is never cool', () => {
  assert.ok(coolEnough(40, null));
  assert.ok(coolEnough(40, 0));
  assert.ok(!coolEnough(41, null));
  assert.ok(!coolEnough(null, 20));
});

test('the fan commands cover the three fans', () => {
  assert.equal(fansGcode(true), 'M106 P1 S255\nM106 P2 S255\nM106 P3 S255\n');
  assert.equal(fansGcode(false), 'M106 P1 S0\nM106 P2 S0\nM106 P3 S0\n');
});

test('temperatures are read from plain and packed reports', () => {
  assert.deepEqual(readTemperatures({ bed_temper: 55.5, chamber_temper: 31 }), { bed: 55.5, chamber: 31 });
  const target = 60 * 65536;
  assert.deepEqual(readTemperatures({ device: { bed: { info: { temp: target + 58 } }, ctc: { info: { temp: target + 44 } } } }), { bed: 58, chamber: 44 });
  assert.deepEqual(readTemperatures({ device: { bed_temp: 37 } }), { bed: 37, chamber: null });
  assert.deepEqual(readTemperatures({ gcode_state: 'RUNNING' }), { bed: null, chamber: null });
});
