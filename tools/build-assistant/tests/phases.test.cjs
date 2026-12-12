'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPhases, kindOf, elapsed } = require('../ui/phases.js');

test('tells the kinds of line apart', () => {
  assert.equal(kindOf('== Building the C++ engine'), 'phase');
  assert.equal(kindOf('FAILED: The working copy has uncommitted changes'), 'failed');
  assert.equal(kindOf('> build.bat /s'), 'command');
  assert.equal(kindOf('   took 41.7s'), 'took');
  assert.equal(kindOf('[ 12%] Building CXX object'), 'plain');
  assert.equal(kindOf('=== not a step'), 'plain');
  assert.equal(kindOf('  FAILED: indented text is ordinary output'), 'plain');
});

test('follows the steps the scripts print, in order, with their times', () => {
  const p = createPhases();
  p.feed('> build.bat /s\n== Checking rights\n   ok\n== Fetching dependencies\n   took 0.2s\n');
  assert.deepEqual(p.list(), [
    { name: 'Checking rights', state: 'done', took: null },
    { name: 'Fetching dependencies', state: 'now', took: '0.2 s' },
  ]);
  p.feed('== Done\n   took 1.1s\n');
  p.end({ ok: true });
  assert.deepEqual(p.list().map((s) => s.state), ['done', 'done', 'done']);
  assert.equal(p.failure(), null);
});

test('puts a line back together when it arrives in pieces', () => {
  const p = createPhases();
  assert.deepEqual(p.feed('== Build'), []);
  assert.deepEqual(p.feed('ing the C++ en'), []);
  const lines = p.feed('gine\r\nnext line\rlast');
  assert.deepEqual(lines, [{ text: '== Building the C++ engine', kind: 'phase' }, { text: 'next line', kind: 'plain' }]);
  assert.deepEqual(p.end({ ok: true }), [{ text: 'last', kind: 'plain' }]);
  assert.deepEqual(p.list(), [{ name: 'Building the C++ engine', state: 'done', took: null }]);
});

test('marks the running step as failed and keeps the reason', () => {
  const p = createPhases();
  p.feed('== Checking the source\nFAILED: The working copy has uncommitted changes\n');
  assert.equal(p.failure(), 'The working copy has uncommitted changes');
  assert.equal(p.list()[0].state, 'failed');
  const q = createPhases();
  q.feed('== Packaging the app\n');
  q.end({ ok: false });
  assert.equal(q.list()[0].state, 'failed', 'a build that stops with no reason still ends its step');
  assert.equal(q.failure(), null);
});

test('never invents a step and forgets everything on reset', () => {
  const p = createPhases();
  p.feed('plain output\n   took 3.0s\nFAILED: before any step\n');
  assert.deepEqual(p.list(), []);
  assert.equal(p.failure(), 'before any step');
  p.feed('== One\nhalf a li');
  p.reset();
  assert.deepEqual(p.list(), []);
  assert.equal(p.failure(), null);
  assert.deepEqual(p.end({ ok: true }), [], 'the half line is gone too');
});

test('writes how long a build took', () => {
  assert.equal(elapsed(0), '0 s');
  assert.equal(elapsed(12999), '12 s');
  assert.equal(elapsed(65000), '1 min 05 s');
  assert.equal(elapsed(3725000), '1 h 02 min');
  assert.equal(elapsed(-5), '0 s');
});
