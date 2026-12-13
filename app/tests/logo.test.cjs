// The logo inside the app: saved choices, the checks on a dropped file, and the page wiring.
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../ui/lib/logo.js');
const Prefs = require('../ui/lib/prefs.js');

const ui = (f) => fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8');
const png = (chunks) => {
  const out = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (const [type, len] of chunks) { out.push(0, 0, 0, len, ...Buffer.from(type), ...new Array(len).fill(0), 0, 0, 0, 0); }
  return Uint8Array.from(out);
};

test('the default logo is the app\'s own picture, and saved choices are checked whole', () => {
  assert.deepStrictEqual(Prefs.defaults().logo, L.DEFAULT);
  assert.ok(L.isDefault(L.DEFAULT));
  assert.ok(Prefs.validate('logo', { ...L.DEFAULT, preset: 'spool', fit: 'circle', bg: '#1E3A8A', zoom: 120, fx: -5, fy: 30 }).ok);
  for (const bad of [{ ...L.DEFAULT, preset: 'nope' }, { ...L.DEFAULT, zoom: 151 }, { ...L.DEFAULT, fx: 1.5 }, { ...L.DEFAULT, bg: 'red' }, { ...L.DEFAULT, extra: 1 }, null, []]) {
    assert.ok(!Prefs.validate('logo', bad).ok, JSON.stringify(bad));
  }
  assert.deepStrictEqual(L.clean({ preset: 'x' }), { ...L.DEFAULT });
  assert.ok(Prefs.validate('logoImage', '').ok);
  assert.ok(Prefs.validate('logoImage', 'data:image/png;base64,iVBORw0KGgo=').ok);
  assert.ok(!Prefs.validate('logoImage', 'data:image/svg+xml;base64,PHN2Zz4=').ok, 'only a PNG made by the window is kept');
  assert.ok(!Prefs.validate('logoImage', 'https://example.com/a.png').ok);
  assert.ok(!Prefs.validate('logoImageName', 'a<b>.png').ok);
});

test('framing: fit leaves a margin, circle rounds the mask, any colour is a background', () => {
  assert.match(L.transform({ ...L.DEFAULT, fit: 'fit' }), /scale\(0\.78\)/);
  assert.match(L.transform({ ...L.DEFAULT, zoom: 150, fx: 10, fy: -10 }), /^translate\(10%, -10%\) scale\(1\.5\)$/);
  assert.strictEqual(L.radius({ fit: 'circle' }), '50%');
  assert.strictEqual(L.backgroundFill({ bg: '#F28C28' }), '#F28C28');
  assert.strictEqual(L.backgroundFill({ bg: 'accent' }), 'var(--sel)');
  assert.strictEqual(L.displayName({ preset: 'own' }, 'badge.png'), 'badge.png');
  assert.strictEqual(L.displayName({ preset: 'nozzle' }), 'Nozzle');
});

test('a dropped file is judged by its bytes, and animation is refused', () => {
  assert.strictEqual(L.sniff(png([['IHDR', 13], ['IDAT', 4]])), 'png');
  assert.strictEqual(L.sniff(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])), 'jpeg');
  assert.strictEqual(L.sniff(Buffer.from('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"></svg>')), 'svg');
  assert.strictEqual(L.sniff(Buffer.from('<html><svg></svg></html>')), null);
  assert.ok(L.inspect(png([['IHDR', 13], ['IDAT', 4]]), 'a.png').ok);
  const apng = L.inspect(png([['IHDR', 13], ['acTL', 8], ['IDAT', 4]]), 'spin.png');
  assert.ok(!apng.ok);
  assert.match(apng.reason, /animated/);
  assert.match(apng.reason, /your current logo stays/);
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8X'), Buffer.from([10, 0, 0, 0, 0x02]), Buffer.alloc(9)]);
  assert.ok(L.webpAnimated(webp));
  // A GIF with two pictures is animated; one picture is still, and still not taken.
  const frame = [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x4c, 0x01, 0];
  const gif = (n) => Uint8Array.from([...Buffer.from('GIF89a'), 1, 0, 1, 0, 0, 0, 0, ...[].concat(...new Array(n).fill(frame)), 0x3b]);
  assert.strictEqual(L.gifFrames(gif(2)), 2);
  assert.match(L.inspect(gif(2), 'workshop-banner.gif').reason, /animated/);
  assert.strictEqual(L.inspect(gif(2), 'workshop-banner.gif').title, 'workshop-banner.gif was not used');
  assert.match(L.inspect(gif(1), 'still.gif').reason, /PNG, JPEG, WebP or SVG/);
  assert.match(L.inspect(Buffer.from('hello'), 'notes.txt').reason, /not a PNG/);
  assert.match(L.inspect(new Uint8Array(0), 'empty.png').reason, /empty/);
  assert.ok(!L.sizeOk(8, 8).ok);
  assert.ok(!L.sizeOk(9000, 20).ok);
  assert.deepStrictEqual(L.containRect(200, 100), { x: 0, y: 64, w: 256, h: 128 });
});

test('detail lost at 16 px is measured, not guessed', () => {
  const a = new Uint8ClampedArray(64).fill(255);
  assert.strictEqual(L.difference(a, a), 0);
  const b = new Uint8ClampedArray(64).fill(255);
  for (let i = 0; i < 64; i += 8) b[i] = 0;
  assert.ok(L.difference(a, b) > 0);
  assert.ok(!L.lossy(L.LOSS));
  assert.ok(L.lossy(L.LOSS + 1));
});

test('Change logo is a page, in the palette, and drawn from fixed strings only', () => {
  const html = ui('index.html');
  assert.ok(html.indexOf('lib/logo.js') < html.indexOf('lib/prefs.js'), 'the logo checks load before the settings checks');
  assert.match(html, /id="ws-logo"/);
  assert.match(html, /<script src="logo\.js"><\/script>/);
  assert.match(ui('shell.js'), /label: 'Change logo', icon: 'image', run: \(\) => showWorkspace\('logo'\)/);
  assert.match(ui('workspacetabs.js'), /logo: '/);
  const page = ui('logo.js');
  assert.match(page, /dataset: \{ g: 'cta' \}, onclick: \(\) => apply\(\)/, 'Apply logo carries the shiny highlight');
  assert.doesNotMatch(page, /fetch\(|XMLHttpRequest|window\.bsg\.\w+\.upload/, 'a picture never leaves the computer');
  assert.match(page, /s\.innerHTML = body;/);
  assert.match(page, /svg\(p\.svg\)/, 'only the preset drawings go in as markup');
  assert.match(page, /The installed app icon is unchanged/);
});
