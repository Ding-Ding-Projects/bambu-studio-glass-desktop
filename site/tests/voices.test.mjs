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
