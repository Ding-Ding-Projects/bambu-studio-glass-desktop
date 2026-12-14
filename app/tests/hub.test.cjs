// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { makeHub, cleanView, cleanAnswer, cleanPresence } = require('../hub.cjs');
const View = require('../ui/lib/hubview.js');

const ui = (f) => fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8');
const sample = () => ({
  project: 'Twisted vase',
  queues: [{ name: 'File operations', failed: { id: 3, label: 'Save Twisted vase.3mf', error: 'the disk was full' }, waiting: 1 }, { name: 'Slicing', running: { label: 'Slice plate 1' } }],
  printers: [{ id: 'a1', name: 'Big Box', on: true, status: { state: 'RUNNING', job: 'Vase', percent: 42.4, layer: 30, totalLayers: 120 } }, { id: 'b2', name: 'Spare', on: false }],
});

test('sessions come from the job queues, the printers and the app, and a paused job asks a question', () => {
  const s = View.sessionsFrom(sample());
  assert.deepEqual(s.map((x) => x.id), ['app', 'queue-file-operations', 'queue-slicing', 'printer-a1', 'printer-b2']);
  assert.equal(s[1].state, 'question');
  assert.deepEqual(s[1].question, { id: 'job-3', text: 'Save Twisted vase.3mf paused. Try it again or cancel it?', options: ['Try again', 'Cancel'] });
  assert.equal(s[3].sub, 'Printing Vase, 42%');
  assert.equal(s[3].steps, 120);
  assert.equal(s[4].sub, 'Not connected');
});

test('the Discord message fits the limits, writes steps as a count and never mentions anyone', () => {
  const v = { project: 'Twisted vase', at: '2026-12-14T20:30:00.000Z', sessions: View.sessionsFrom(sample()) };
  const m = View.message(v);
  assert.deepEqual(View.problems(m), []);
  assert.deepEqual(m.allowed_mentions, { parse: [] });
  assert.equal(m.embeds[0].title, 'Twisted vase: Needs an answer');
  assert.match(m.embeds[0].fields.find((f) => f.name === 'Big Box').value, /Step 30 of 120/);
  assert.match(m.embeds[0].fields.find((f) => f.name === 'File operations').value, /Reply in this thread with Try again or Cancel\./);
  const many = { sessions: Array.from({ length: 40 }, (_, i) => ({ id: `s${i}`, name: `Session ${i}`, state: 'idle', sub: 'x' })) };
  const big = View.message(many);
  assert.equal(big.embeds[0].fields.length, 25);
  assert.equal(big.embeds[0].fields[24].value, '16 more not shown here');
  assert.deepEqual(View.problems(big), []);
});

test('an answer is matched to an offered choice without case, and a gone question is stale', () => {
  const v = { sessions: View.sessionsFrom(sample()) };
  assert.equal(View.answerFor(v, { session: 'queue-file-operations', question: 'job-3', text: 'try again' }).option, 0);
  assert.equal(View.answerFor(v, { session: 'queue-file-operations', question: 'job-3', text: 'CANCEL, thanks' }).option, 1);
  assert.equal(View.answerFor(v, { session: 'queue-file-operations', question: 'job-3', text: 'maybe later' }).option, -1);
  assert.equal(View.answerFor(v, { session: 'queue-file-operations', question: 'job-9', text: 'try again' }).stale, true);
});

test('the session view keeps only known fields, and answers and presence are checked', () => {
  const v = cleanView({ project: 'P', sessions: [{ id: 'ok-1', name: 'A', state: 'nonsense', sub: 'x\u0007y', token: 'secret', stepsDone: 9, steps: 4 }, { id: '../bad', name: 'B' }] });
  assert.equal(v.schema, 'session-view.v1');
  assert.deepEqual(v.sessions, [{ id: 'ok-1', name: 'A', state: 'idle', sub: 'x y', stepsDone: 4, steps: 4 }]);
  assert.equal(cleanAnswer({ session: 'a', question: 'b', text: '   ' }, 'f'), null);
  assert.equal(cleanAnswer({ session: 'A B', question: 'b', text: 'hi' }, 'f'), null);
  assert.deepEqual(cleanPresence({ bridge: { present: true, permissions: 'read-reply', separate: true, token: 'abc' } }), { present: true, readReplyOnly: true, separate: true, setAt: '' });
  assert.equal(cleanPresence({ token: 'abc' }), null);
});

test('publish, a sample reply, the inbox and taking an answer work on a real folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-hub-'));
  try {
    const hub = makeHub({ folder: dir });
    const r = hub.publish({ project: 'Twisted vase', sessions: View.sessionsFrom(sample()) });
    assert.equal(r.sessions, 5);
    assert.equal(hub.read().sessions[1].question.id, 'job-3');
    assert.deepEqual(hub.answers(), []);
    fs.mkdirSync(path.join(dir, 'inbox'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'inbox', 'junk.json'), '{not json');
    fs.writeFileSync(path.join(dir, 'inbox', 'notes.txt'), 'hello');
    const file = hub.sample({ session: 'queue-file-operations', question: 'job-3', text: 'Try again' });
    const a = hub.answers();
    assert.equal(a.length, 1);
    assert.equal(a[0].file, file);
    assert.equal(a[0].via, 'sample');
    assert.throws(() => hub.take('../hub.json'));
    assert.equal(hub.take(file), true);
    assert.deepEqual(hub.answers(), []);
    assert.ok(fs.existsSync(path.join(dir, 'inbox', 'read', file)));
    assert.equal(hub.presence(), null);
    fs.writeFileSync(path.join(dir, 'hub.json'), JSON.stringify({ bridge: { present: true, permissions: 'read-reply', separate: false } }));
    assert.equal(hub.presence().separate, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the page is wired in, holds no Discord token and the core matches the website', () => {
  assert.match(ui('index.html'), /lib\/statusout-core\.js[\s\S]*lib\/hubview\.js[\s\S]*hub\.js/);
  assert.match(ui('shell.js'), /'wordlock', 'hub'[,\]]/);
  assert.match(ui('workspacetabs.js'), /'wordlock', 'hub'[,\]]/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'preload.cjs'), 'utf8'), /hub: \{/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8'), /registerHubIpc\(/);
  const main = fs.readFileSync(path.join(__dirname, '..', 'hub.cjs'), 'utf8');
  assert.doesNotMatch(main, /require\(['"](https?|net|electron)['"]\)|fetch\(/);
  const strip = (s) => s.replace(/^(\/\/.*\n)+/, '');
  const site = path.join(__dirname, '..', '..', 'site', 'src', 'statusout-core.js');
  if (fs.existsSync(site)) assert.equal(strip(ui('lib/statusout-core.js')), strip(fs.readFileSync(site, 'utf8')));
});
