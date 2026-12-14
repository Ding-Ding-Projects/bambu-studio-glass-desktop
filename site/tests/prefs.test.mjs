// Tests for the website's language, voice and comfort settings. Run with: node --test site/tests/
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { after, before, test } from 'node:test';
import { build } from '../build.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const src = (f) => readFile(join(here, '..', 'src', f), 'utf8');
let out;
const page = (f) => readFile(join(out, f), 'utf8');

// The same file visitors run, loaded with nothing but the language itself.
async function core() {
  const box = { TextEncoder };
  runInNewContext(await src('prefs-core.js'), box);
  return box.BSG_CORE;
}

before(async () => {
  out = await mkdtemp(join(tmpdir(), 'bsg-prefs-'));
  await build({ repo, out, release: { state: 'none', reason: 'No release has been published yet.' }, commit: '0123456789abcdef0123456789abcdef01234567', builtAt: '2026-12-12T07:00:00Z' });
});
after(async () => { await rm(out, { recursive: true, force: true }); });

test('a words file is read strictly, and a bad one is refused with a reason', async () => {
  const { checkWords } = await core();
  const ok = checkWords('{"schemaVersion": 1, "entries": {"printer": "my box", "Ink": "paint"}}');
  assert.equal(ok.printer, 'my box');
  assert.equal(ok.Ink, 'paint');
  const refuse = (text, why) => assert.throws(() => checkWords(text), (e) => e.message.includes(why), why);
  refuse('{"schemaVersion": 2, "entries": {"a": "b"}}', 'schemaVersion is not 1');
  refuse('{"schemaVersion": 1, "entries": {"a": "b", "a": "c"}}', 'listed twice');
  refuse('{"schemaVersion": 1, "entries": {"__proto__": "x"}}', 'cannot be used');
  refuse('{"schemaVersion": 1, "entries": {"a": 3}}', 'not text');
  refuse('{"schemaVersion": 1, "entries": {}}', 'lists no words');
  refuse('{"schemaVersion": 1, "entries": {"a": "b"}, "extra": 1}', 'fields other than');
  refuse(`{"schemaVersion": 1, "entries": {"${'k'.repeat(161)}": "b"}}`, 'longer than 160');
  refuse(`{"schemaVersion": 1, "entries": {"a": "${'v'.repeat(1001)}"}}`, 'longer than 1000');
  refuse('{"schemaVersion": 1, "entries": {"a": "b"}', 'not valid JSON');
  refuse('{"schemaVersion": 1, "entries": {"a": [[[[[[[[["deep"]]]]]]]]]}}', 'nests deeper');
  refuse(`{"schemaVersion": 1, "entries": {"a": "${'x'.repeat(262145)}"}}`, 'larger than 256 KiB');
});

test('a schedule rule is on only between its times, also past midnight, and on its days', async () => {
  const { ruleOn, validRule } = await core();
  const at = (s) => new Date(s);
  const evening = { id: 'r1', enabled: true, label: '', setting: 'theme', value: 'dark', from: '19:00', to: '07:00', days: 'every' };
  assert.ok(validRule(evening));
  assert.equal(ruleOn(evening, at('2026-12-14T20:00:00')), true);
  assert.equal(ruleOn(evening, at('2026-12-15T06:59:00')), true, 'runs on past midnight');
  assert.equal(ruleOn(evening, at('2026-12-15T07:00:00')), false, 'the end time is not part of it');
  assert.equal(ruleOn(evening, at('2026-12-15T12:00:00')), false);
  // Mondays only: a Monday-night window still covers early Tuesday, never early Monday
  const monday = Object.assign({}, evening, { days: [1] });
  assert.equal(ruleOn(monday, at('2026-12-14T23:00:00')), true);
  assert.equal(ruleOn(monday, at('2026-12-15T03:00:00')), true);
  assert.equal(ruleOn(monday, at('2026-12-14T03:00:00')), false);
  assert.equal(ruleOn(Object.assign({}, evening, { enabled: false }), at('2026-12-14T20:00:00')), false, 'a switched-off rule never runs');
  assert.equal(ruleOn(Object.assign({}, evening, { end: '2026-12-13' }), at('2026-12-14T20:00:00')), false, 'past its last date');
  assert.equal(validRule(Object.assign({}, evening, { setting: 'password' })), false, 'only the listed settings');
  assert.equal(validRule(Object.assign({}, evening, { value: 'pink' })), false, 'only the listed values');
  assert.equal(validRule(Object.assign({}, evening, { from: '25:00' })), false);
  assert.equal(validRule(Object.assign({}, evening, { days: [] })), false);
});

test('the Settings page carries every language, voice and comfort part, each button with its icon', async () => {
  const html = await page('settings.html');
  for (const id of ['language', 'words', 'school', 'narrator', 'schedule', 'focus', 'surprises']) assert.match(html, new RegExp(`<section class="card rows" id="${id}"`), id);
  assert.match(html, /data-pref="lang"[^>]*>(?:(?!<\/div>).)*data-value="yue"(?:(?!<\/div>).)*data-value="both"/s);
  for (const attr of ['data-fun="En"', 'data-fun="Yue"', 'data-pref="emoji"', 'data-words-file', 'data-school-switch', 'data-pref="narr"', 'data-rule-add', 'data-dimsum-now', 'data-mess-now']) assert.ok(html.includes(attr), attr);
  const settings = html.slice(html.indexOf('data-prefs'));
  for (const m of settings.matchAll(/<button\b[^>]*>(.*?)<\/button>/gs)) assert.ok(m[1].includes('<svg'), `a button with no icon: ${m[0].slice(0, 100)}`);
  // School mode leaves the Cantonese parts out rather than greying them
  for (const id of ['language', 'words']) assert.match(html, new RegExp(`id="${id}"[^>]*data-school-hide`), id);
  assert.match(html, /<div data-school-hide>[^]*?Cantonese voice/);
});

test('every page loads the wording data and the settings scripts, in order', async () => {
  const html = await page('index.html');
  const at = (f) => html.indexOf(`src="${f}?v=`);
  assert.ok(at('site.js') > 0 && at('site.js') < at('words.js') && at('words.js') < at('prefs-core.js') && at('prefs-core.js') < at('prefs.js'));
  const words = await page('words.js');
  const box = { window: {} };
  runInNewContext(words, box);
  const yue = box.window.BSG_WORDS.yue;
  assert.equal(yue.Settings, '設定');
  assert.ok(Object.keys(yue).length > 3000);
  for (const p of box.window.BSG_WORDS.patterns) assert.doesNotThrow(() => new RegExp(p.re));
  for (const k of ['Fold the filters', 'Three language modes', 'Search articles', 'Tools and hand-off']) assert.ok(yue[k], k);
  assert.ok(box.window.BSG_DIMSUM && Array.isArray(box.window.BSG_DIMSUM.dishes));
  for (const t of [JSON.stringify(box.window.BSG_WORDS), await src('prefs.js'), await src('prefs-core.js')]) {
    assert.doesNotMatch(t, /\bAMS\b/);
    assert.doesNotMatch(t, /\bfilament\b/i);
  }
});

test('dim sum photos come only from the public catalogue release, with the source kept', async () => {
  const f = await src('../fetch-dimsum.mjs');
  assert.match(f, /import \{ PHOTO \} from '\.\/release\.mjs'/, 'photos pass the same address check as the Changes page');
  const { PHOTO } = await import('../release.mjs');
  assert.ok(PHOTO.test('([photo](https://github.com/Ding-Ding-Projects/dim-sum-photos/releases/download/catalog-v1/a.png))'));
  assert.ok(!PHOTO.test('([photo](https://example.com/a.png))'));
  const box = { window: {} };
  runInNewContext(await page('words.js'), box);
  for (const d of box.window.BSG_DIMSUM.dishes) {
    assert.match(d.url, /^https:\/\/github\.com\/Ding-Ding-Projects\/dim-sum-photos\/releases\/download\/catalog-v1[^/]*\//);
    assert.ok(d.en && d.zh && d.file, 'each dish has both names and a kept photo');
  }
});

test('School mode can leave out every Cantonese, words file and dim sum part, wherever it shows', async () => {
  const list = await page('features.html');
  for (const id of ['language', 'personal-vocabulary', 'dim-sum', 'dim-sum-photo-source']) assert.match(list, new RegExp(`href="features/${id}\\.html" data-school-hide data-item`), id);
  assert.doesNotMatch(list, /href="features\/narration\.html" data-school-hide/, 'the narrator stays');
  assert.match(await page('features/dim-sum.html'), /<body data-school-page>/);
  assert.match(await page('features/narration.html'), /<body>/);
  const box = { window: {} };
  runInNewContext(await page('search-index.js'), box);
  const marked = box.window.BSG_INDEX.filter((r) => r.s).map((r) => r.u);
  assert.ok(marked.includes('features/dim-sum.html') && marked.includes('settings.html#language'));
  assert.ok(!marked.includes('settings.html#school'));
});

test('a name of your own, action sounds and a dropped words file are on the Settings page and need nothing from outside', async () => {
  const html = await page('settings.html');
  for (const id of ['name', 'sounds']) assert.match(html, new RegExp(`<section class="card rows" id="${id}"`), id);
  for (const k of ['saved', 'problem', 'confirm', 'celebrate']) assert.match(html, new RegExp(`data-sound-test="${k}"><svg`), k);
  for (const a of ['data-name-new', 'data-name-save', 'data-name-ship', 'data-name-recent', 'data-pref="sound"', 'data-sound-vol']) assert.ok(html.includes(a), a);
  const js = await src('prefs.js');
  // Sounds are made on the spot: no audio file, no network.
  assert.doesNotMatch(js, /\.(mp3|ogg|wav|m4a)\b|new Audio\(|fetch\(/);
  assert.match(js, /createOscillator/);
  // Low stimulation keeps the sounds quiet; one switch turns them all off.
  assert.match(js, /soundOn = \(\) => prefs\.sound\.on && !prefs\.focus\.low/);
  // The window takes a dropped file only when no other drop area did.
  assert.match(js, /if \(e\.defaultPrevented\) \{ showVeil\(false\); return; \}/);
  assert.match(js, /if \(e\.defaultPrevented \|\| !hasFiles\(e\)\) return;/);
});

test('the setup guide is on the Settings page and writes the same records Settings reads', async () => {
  const html = await page('settings.html');
  assert.match(html, /<section class="card rows" id="setup"/);
  assert.match(html, /data-setup-run><svg/);
  assert.match(html, /data-setup-fresh hidden><svg/);
  assert.match(html, /data-setup-state>Not run yet in this browser\.</);
  const js = await src('prefs.js');
  // It can be skipped, paused at a step and picked up again: one small record says where.
  assert.match(js, /const SETUP = 'bsg-setup';/);
  for (const s of ["'open'", "'skipped'", "'done'"]) assert.ok(js.includes(`setupSave(${s}`) || js.includes(`[${s}`) || js.includes(s), s);
  // Each choice uses the same writes as Settings: the look through BSG.set, the rest through savePrefs.
  assert.match(js, /B\.set\(\{ \[g\.dataset\.suSet\]: sb\.dataset\.value \}\)/);
  assert.match(js, /savePrefs\(\{ lang: lb\.dataset\.value \}\)/);
  // School mode leaves out the language and name steps, and never shows the invite.
  assert.match(js, /school\.on && \(s\.id === 'lang' \|\| s\.id === 'name'\)/);
  assert.match(js, /if \(S \|\| school\.on \|\| \/404\/\.test\(document\.title\)/);
  // Every icon a step draws by name is in the page's icon set.
  const box = { window: {} };
  runInNewContext(await page('icons.js'), box);
  for (const i of ['translate', 'palette', 'calm', 'label', 'okcircle', 'english', 'both', 'focusmode', 'wand']) assert.ok(box.window.BSG_ICONS[i], i);
});
