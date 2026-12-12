// Tests for the controls on every page: the menu on each part, restyling, colours, folds, locks, the logo and the keys.
// Run with: node --test site/tests/
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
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
// Values made inside the test sandbox have its own prototypes, so they are compared as plain data.
const plain = (x) => JSON.parse(JSON.stringify(x));
const same = (a, b, msg) => assert.deepEqual(plain(a), plain(b), msg);

before(async () => {
  out = await mkdtemp(join(tmpdir(), 'bsg-controls-'));
  await build({ repo, out, release: { state: 'none', reason: 'No release has been published yet.' }, commit: '0123456789abcdef0123456789abcdef01234567', builtAt: '2026-12-12T08:00:00Z' });
});
after(async () => { await rm(out, { recursive: true, force: true }); });

async function core() {
  const box = { crypto: webcrypto, TextEncoder, TextDecoder, Uint8Array, btoa, atob, Date, Math };
  runInNewContext(await src('controls-core.js'), box);
  return box.BSG_CTRL_CORE;
}

test('colours are read in every notation and written back the same', async () => {
  const C = await core();
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not near ${b}`);
  for (const text of ['#3d8', '#33dd88', 'rgb(51 221 136)', 'rgb(51, 221, 136)', 'mediumseagreen', 'hsl(150 71% 53%)', 'oklch(79% 0.17 155)', 'device-cmyk(77% 0% 38% 13%)']) {
    assert.ok(C.parse(text), `${text} can be read`);
  }
  const c = C.parse('#33dd88');
  for (const [kind] of C.FORMATS) {
    if (kind === 'name' || kind === 'cmyk') continue;
    const back = C.parse(C.format(c, kind));
    assert.ok(back, `${kind} can be read back`);
    near(back.r, c.r); near(back.g, c.g); near(back.b, c.b);
  }
  assert.equal(C.hex({ ...c, a: 0.5 }).length, 9, 'a see-through colour keeps its alpha in the hex');
  assert.equal(C.format(C.parse('#ff0000'), 'name'), 'red');
  const hsv = C.rgbToHsv(c); const rgb = C.hsvToRgb(hsv.h, hsv.s, hsv.v);
  near(rgb.r, c.r); near(rgb.g, c.g); near(rgb.b, c.b);
  near(C.contrast(C.parse('#000'), C.parse('#fff')), 21);
  assert.equal(C.parse('not a colour'), null);
  assert.equal(C.parse('rgb(1 2)'), null);
  const v = C.accentVars('#e0457b');
  assert.match(v.dark, /^--acc:#[0-9a-f]{6};/);
  assert.match(v.light, /--acc-rgb:\d+,\d+,\d+$/);
  assert.equal(C.accentVars('nope'), null);
});

test('a saved look can only ever carry its own properties into the page styles', async () => {
  const C = await core();
  const sel = 'body:nth-of-type(1)>main:nth-of-type(1)>section:nth-of-type(2)';
  const css = C.cssFor(sel, { color: '#ff0000', radius: 12, size: 120, weight: '800', shadow: 'glow', motion: 'dramatic' });
  assert.match(css, /^body:nth-of-type\(1\)>main/);
  assert.match(css, /color:#ff0000 !important/);
  assert.match(css, /border-radius:12px !important/);
  assert.match(css, /look-drama/);
  assert.equal(C.cssFor('body}*{display:none', { color: '#f00' }), '', 'a bad place is refused');
  assert.equal(C.cssFor('.x', { color: '#f00' }), '', 'classes are not a place');
  const bad = C.cssFor(sel, { color: 'red;}body{display:none', radius: 999, size: 'big', weight: '100', shadow: 'url(x)', other: 'x' });
  assert.doesNotMatch(bad, /display|url|999|100|other/);
  const looks = C.cleanLooks({ parts: { [`index.html|${sel}`]: { name: 'Panel', look: { color: '#123456' } }, 'bad|key': { look: { color: '#fff' } }, 'index.html|#x': { look: { nope: 1 } } } });
  same(Object.keys(looks.parts), [`index.html|${sel}`]);
  assert.ok(C.validKey('tools/colour.html|#tool-colour'));
  assert.ok(!C.validKey('../x.html|#a'));
  assert.ok(!C.validKey('index.html|body script'));
  assert.equal(C.cleanName('<b>Panel</b> name'.repeat(20)).includes('<'), false);
});

test('logos and folds are read strictly', async () => {
  const C = await core();
  same(C.cleanLogo({ kind: 'ring' }), { kind: 'ring' });
  same(C.cleanLogo({ kind: 'nope' }), { kind: 'wheel' });
  same(C.cleanLogo({ kind: 'own', img: 'javascript:alert(1)' }), { kind: 'wheel' });
  same(C.cleanLogo({ kind: 'own', img: 'data:image/svg+xml;base64,AAAA' }), { kind: 'wheel' }, 'no pictures that can run code');
  assert.equal(C.cleanLogo({ kind: 'own', img: 'data:image/png;base64,iVBORw0KGgo=' }).kind, 'own');
  assert.equal(C.cleanLogo({ kind: 'own', img: 'data:image/png;base64,' + 'A'.repeat(70000) }).kind, 'wheel', 'too big a picture is dropped');
  const f = C.cleanFolds({ parts: { 'features.html|#filters': { name: 'Filters' }, 'x|y': {} } });
  same(Object.keys(f.parts), ['features.html|#filters']);
});

test('a lock opens only when every chosen way is answered, and keeps no secret in its listing', async () => {
  const C = await core();
  assert.equal(C.checkNew('pin', '12', '12'), 'A PIN is 4 to 8 digits.');
  assert.equal(C.checkNew('pin', '1234', '1235'), 'The two PINs do not match.');
  assert.equal(C.checkNew('password', 'abcdefg', 'abcdefg'), '');
  const secret = C.base32(C.randomBytes(20));
  same([...C.unbase32(secret)].length, 20);
  const lock = await C.makeLock('Panel: One-time codes', { pin: '2468', otp: secret });
  same(lock.methods.map((m) => m.kind), ['pin', 'otp']);
  assert.ok(!JSON.stringify(lock).includes('2468'), 'the PIN itself is never kept');
  const now = 1_800_000_000;
  const code = await C.totp(C.unbase32(secret), now);
  same(await C.openLock(lock, { pin: '2468', otp: code }, now), { ok: true, wrong: [] });
  same(await C.openLock(lock, { pin: '2468', otp: await C.totp(C.unbase32(secret), now - 30) }, now), { ok: true, wrong: [] }, 'one step late is fine');
  same((await C.openLock(lock, { pin: '1111', otp: code }, now)).wrong, ['pin']);
  same((await C.openLock(lock, { pin: '2468', otp: '000000' === code ? '111111' : '000000' }, now)).wrong, ['otp']);
  same((await C.openLock(lock, { pin: '2468' }, now)).wrong, ['otp'], 'a missing answer does not open it');
  const listed = C.publicLock(lock);
  same(listed.kinds, ['pin', 'otp']);
  assert.ok(!JSON.stringify(listed).includes(secret) && !JSON.stringify(listed).includes(lock.methods[0].hash));
  const saved = C.cleanLocks({ parts: { 'tools.html|#tool-otp': lock, 'bad': lock } });
  same(Object.keys(saved.parts), ['tools.html|#tool-otp']);
  assert.match(C.otpAddress(secret, 'Panel'), /^otpauth:\/\/totp\//);
  await assert.rejects(C.makeLock('x', {}), /at least one/);
});

test('one-time codes match the published test values', async () => {
  const C = await core();
  const key = new TextEncoder().encode('12345678901234567890');
  assert.equal(await C.totp(key, 59), '287082');
  assert.equal(await C.totp(key, 1111111109), '081804');
  assert.equal(await C.totp(key, 2000000000), '279037');
});

test('every key is listed once and is read the same way the menu shows it', async () => {
  const C = await core();
  const ids = C.SHORTCUTS.map((s) => s.id);
  same([...new Set(ids)], ids);
  for (const id of ['menu', 'search', 'copy', 'restyle', 'fold', 'lock', 'info']) assert.ok(ids.includes(id));
  assert.ok(C.matches({ key: 'F10', shiftKey: true }, 'menu'));
  assert.ok(C.matches({ key: 'ContextMenu' }, 'menu'));
  assert.ok(C.matches({ key: 'F', code: 'KeyF', ctrlKey: true, shiftKey: true }, 'search'));
  assert.ok(C.matches({ key: 'Ç', code: 'KeyC', altKey: true, shiftKey: true }, 'copy'), 'Alt on a Mac changes the letter, not the key');
  assert.ok(!C.matches({ key: 'c', code: 'KeyC', altKey: true }, 'copy'));
  assert.ok(!C.matches({ key: 'a', code: 'KeyA' }, 'restyle'));
  assert.equal(C.keysOf('lock'), 'Alt+Shift+L');
});

test('every page loads the controls, and Settings and Tools carry their parts with icons', async () => {
  const html = await page('index.html');
  const at = (f) => html.indexOf(`src="${f}?v=`);
  assert.ok(at('prefs.js') > 0 && at('prefs.js') < at('controls-core.js') && at('controls-core.js') < at('qr-core.js') && at('qr-core.js') < at('controls.js'));
  for (const f of ['features.html', 'tools.html', 'settings.html', 'changes.html']) assert.ok((await page(f)).includes('controls.js?v='), `${f} loads the controls`);
  const settings = await page('settings.html');
  for (const want of ['data-parts', 'data-logo', 'data-logo-file', 'data-own-accent', 'id="ownbox"']) assert.ok(settings.includes(want), `Settings has ${want}`);
  const tools = await page('tools.html');
  assert.ok(tools.includes('data-col-in'));
  const icons = await page('icons.js');
  for (const name of ['palette', 'lock', 'password', 'dialpad', 'newtab', 'motion', 'blur', 'bolt']) assert.ok(icons.includes(`"${name}"`) || icons.includes(`'${name}'`) || icons.includes(`${name}:`), `icon ${name} is built`);
  for (const t of [await src('controls.js'), await src('controls-core.js')]) {
    assert.doesNotMatch(t, /\bAMS\b/);
    assert.doesNotMatch(t, /\bfilament\b/i);
    assert.doesNotMatch(t, /\bfetch\(/);
  }
});

test('locks never go into history or an export', async () => {
  const rec = await src('record.js');
  assert.doesNotMatch(rec, /'bsg-locks'/);
  assert.match(rec, /'bsg-looks'/);
});

test('the menu, the restyle panel and the unlock dialog carry what their boards show', async () => {
  const js = await src('controls.js');
  for (const want of ['Filter this menu', 'Read this part aloud', 'Light theme', 'Copy style', 'Ten easy sums', 'Whack-a-mole', 'The clock', 'Open the help desk', 'Quick hues', 'Step 1 of 2', 'Step 2 of 2', 'Password, PIN and one-time code', 'What happened?', 'Get help', 'I forgot the PIN', 'BSG_QR']) assert.ok(js.includes(want), `controls carry ${want}`);
  assert.match(js, /never the lock/);
});
