// Tests for the visual realism inspection rule (src/rbxreal-core.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const V = require('../src/rbxreal-core.js');

test('nothing is inspected without a native capture', () => {
  const r = V.judge(V.start(), 0, 'pass');
  assert.equal(r.ok, false);
  assert.match(r.reason, /capture/);
  assert.equal(V.decide(V.start()).state, 'open');
});

test('checks go one by one, in order', () => {
  let st = V.addCapture(V.start(), 'mill.png');
  assert.equal(V.judge(st, 2, 'pass').ok, false);
  for (let i = 0; i < V.CHECKS.length; i++) { const r = V.judge(st, i, 'pass'); assert.equal(r.ok, true); st = r.st; }
  assert.equal(V.decide(st).state, 'accepted');
  assert.match(V.report(st, 'Sawmill'), /# Sawmill: Accepted/);
});

test('one failed check rejects, and clearing a check clears the ones after it', () => {
  let st = V.addCapture(V.start(), 'mill.png');
  st = V.judge(st, 0, 'pass').st; st = V.judge(st, 1, 'pass').st; st = V.judge(st, 2, 'fail').st;
  const d = V.decide(st);
  assert.equal(d.state, 'rejected');
  assert.deepEqual(d.reasons, ['Structural connections failed']);
  st = V.judge(st, 1, null).st;
  assert.deepEqual(st.verdicts, ['pass', null, null, null, null]);
});

test('removing the last capture clears every verdict', () => {
  let st = V.addCapture(V.start(), 'a.png');
  st = V.judge(st, 0, 'pass').st;
  st = V.removeCapture(st, 0);
  assert.deepEqual(st.verdicts, [null, null, null, null, null]);
  assert.equal(V.STANDINS.length, 4);
  assert.equal(V.FOCUS.length, 4);
});
