// Every fixed notice the website shows has a voice at each playful level, in English and in Cantonese.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

const SRC = new URL('../src/', import.meta.url);
const words = JSON.parse(await readFile(new URL('yue.json', SRC), 'utf8'));

async function fixedNotices() {
  const found = new Set();
  for (const f of (await readdir(SRC)).filter((n) => n.endsWith('.js'))) {
    const text = await readFile(new URL(f, SRC), 'utf8');
    for (const m of text.matchAll(/toast\((?:sayBoth\(|say\()?'((?:[^'\\]|\\.)*)'/g)) {
      const s = m[1].replace(/\\(.)/g, '$1');
      if (/[A-Za-z]/.test(s) && !/[:]\s*$/.test(s)) found.add(s);
    }
  }
  return [...found];
}

test('every fixed notice has five voices in both languages', async () => {
  const list = await fixedNotices();
  assert.ok(list.length > 150, `found ${list.length}`);
  const missing = list.filter((s) => !words.voice[s]);
  assert.deepEqual(missing, []);
});

test('each voice keeps five levels, with the plain text at the serious end', () => {
  for (const [key, v] of Object.entries(words.voice)) {
    for (const l of ['en', 'yue']) {
      assert.equal(v[l]?.length, 5, `${key} ${l}`);
      for (const s of v[l]) assert.ok(typeof s === 'string' && s.trim(), `${key} ${l}`);
    }
    assert.ok(v.en[4].length >= v.en[0].length, key);
    assert.doesNotMatch(JSON.stringify(v), /\bAMS\b|filament/i);
  }
});

test('voice patterns compile and carry five levels', () => {
  for (const p of words.voicePatterns) {
    assert.doesNotThrow(() => new RegExp(p.re));
    assert.equal(p.en.length, 5);
    assert.equal(p.yue.length, 5);
  }
});

// Notices built from a name, a number or a message are voiced by patterns that only apply inside notices.
const BUILT = [
  'Saved notes.txt', 'Removed Old printer.', 'Removed the stroke. Undo brings it back.',
  "The website's accent colour is #3A7BFF now. Settings changes it back.", 'Page tabs are docked to the left now.',
  'New group Parts. Drag tabs onto it, or use a tab\'s options.', 'Packed app.ico with 6 frames.',
  'model.3mf is queued. It starts once plate.png is done.', 'Modelfile written: 12 lines.',
  'Read printer-1 from the QR code', 'The code matched the next step: the two clocks differ a little',
  'Image added after Hero. Undo takes it out.', 'Hero is already at the top.', 'Hero copied below itself.',
  'Card saved under Your components. Add it to any page from there.', 'Data folder set to ./prints',
  'This browser keeps up to 50 notes. Delete one to make room.', 'The SHA-256 is copied', 'Printers is copied as curl',
  'That file could not be read: bad header', 'Line 3: a second FROM. The last one is kept.', 'Inspect Ground contact first. The checks go one by one.',
  'Verified: Discord. Nothing was sent.', 'A VHDX file holds at most 64 TB.', 'app/x.exe is listed twice.', 'Downloads could not be written to, so plan.json went to Downloads.',
];

test('notices built from names and numbers match a voice pattern', () => {
  const pats = words.voicePatterns.map((p) => new RegExp(p.re));
  const missing = BUILT.filter((s) => !words.voice[s] && !pats.some((r) => r.test(s)));
  assert.deepEqual(missing, []);
  for (const p of words.voicePatterns) assert.ok(p.anywhere === undefined || p.anywhere === true, p.re);
});

test('only a few patterns voice page text, so buttons and labels never joke', () => {
  const anywhere = words.voicePatterns.filter((p) => p.anywhere).map((p) => p.re);
  assert.ok(anywhere.length <= 3, anywhere.join(' | '));
});

// Reasons a check gives reach notices too. They joke there, and stay plain when the same words are in the page.
test('reasons that checks pass into notices have notice-only voices', async () => {
  const reasons = [];
  for (const f of ['banner-core.js', 'rbxcat-core.js', 'rbxreal-core.js']) {
    const text = await readFile(new URL(f, SRC), 'utf8');
    for (const m of text.matchAll(/reason: '((?:[^'\\]|\\.)*)'/g)) reasons.push(m[1]);
  }
  const fails = reasons.filter((s) => !/heading linking the prompt edition/.test(s));
  assert.ok(fails.length >= 10, `found ${fails.length}`);
  for (const s of fails) assert.equal(words.voice[s]?.notice, true, s);
});
