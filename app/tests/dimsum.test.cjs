// Dim sum surprise: the draw at each start, the dishes from release notes, the catalogue's words,
// pictures fetched only from the public catalogue, and how the card and page are wired in.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const DS = require('../dimsum.cjs');

const ROOT = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const PHOTO_URL = 'https://github.com/Ding-Ding-Projects/dim-sum-photos/releases/download/catalog-v1/hk-dish-0001-har-gow.png';
const body = (en, zh, url) => `Some notes.\nCode name: ${en} · ${zh}${url ? ` ([photo](${url}), from the [public catalogue](https://github.com/Ding-Ding-Projects/dim-sum-photos))` : ''}.\nMore.`;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]);

test('photos follow the same rule as the website: the catalogue\'s release assets only', () => {
  const site = /export const PHOTO = (\/.+\/);\n/.exec(read('site/release.mjs'))[1];
  assert.strictEqual(String(DS.PHOTO), site);
  assert.ok(DS.PHOTO.test(`([photo](${PHOTO_URL}))`));
  assert.ok(!DS.PHOTO.test('([photo](https://example.com/catalog-v1/x.png))'));
  assert.ok(!DS.PHOTO.test('([photo](https://github.com/Ding-Ding-Projects/dim-sum-photos/raw/main/x.png))'));
});

test('dishes come from the releases\' code name lines, each once', () => {
  const notes = [
    { id: 'v3', body: body('Har Gow', '蝦餃', PHOTO_URL) },
    { id: 'v2', body: body('Har Gow', '蝦餃', PHOTO_URL) },
    { id: 'v1', body: body('Siu Mai', '燒賣', null) },
    { id: 'v0', body: 'No code name here.' },
    { id: 'bad', body: body('Bad', '壞', 'https://example.com/x.png') },
  ];
  const d = DS.dishesFromNotes(notes);
  assert.deepStrictEqual(d.map((x) => x.en), ['Har Gow', 'Siu Mai', 'Bad']);
  assert.strictEqual(d[0].photo, PHOTO_URL);
  assert.strictEqual(d[0].release, 'v3');
  assert.strictEqual(d[1].photo, null);
  assert.strictEqual(d[2].photo, null, 'a link outside the catalogue is never used');
  assert.deepStrictEqual(DS.dishesFromNotes(null), []);
});

test('the catalogue gives jyutping, description and picture text for the wanted dishes only', () => {
  const cat = { dishes: [
    { name: { en: 'Har Gow', zhHant: '蝦餃' }, jyutping: 'haa1 gaau2', description: { en: 'Shrimp dumplings.', yue: '蝦餃。' }, image: { alt: { en: 'Photo of har gow', yue: '蝦餃相' } } },
    { name: { en: 'Other', zhHant: '其他' }, jyutping: 'x' },
  ] };
  const w = DS.catalogFor(cat, [{ en: 'Har Gow', zh: '蝦餃' }, { en: 'Missing', zh: '冇' }]);
  assert.deepStrictEqual(Object.keys(w), ['Har Gow']);
  assert.strictEqual(w['Har Gow'].jyutping, 'haa1 gaau2');
  assert.strictEqual(w['Har Gow'].descYue, '蝦餃。');
});

test('a picture is known by its first bytes', () => {
  assert.strictEqual(DS.imageKind(PNG), 'png');
  assert.strictEqual(DS.imageKind(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(20)])), 'jpeg');
  assert.strictEqual(DS.imageKind(Buffer.from('RIFF....WEBPVP8 ', 'latin1')), 'webp');
  assert.strictEqual(DS.imageKind(Buffer.from('<html>not a picture</html>')), null);
});

test('never on the first start, then about one start in ten', () => {
  assert.deepStrictEqual(DS.draw(0, 1), { k: 1, roll: 1, first: true, drawn: false });
  assert.strictEqual(DS.draw(1, 10).drawn, true);
  assert.strictEqual(DS.draw(1, 11).drawn, false);
  assert.strictEqual(DS.draw(5, 100).drawn, false);
  assert.strictEqual(DS.outcomeOk({ k: 2, kind: 'shown', out: 'Shown: Har Gow', dish: 'Har Gow' }).kind, 'shown');
  assert.strictEqual(DS.outcomeOk({ k: 2, kind: 'deleted' }), null);
  assert.strictEqual(DS.outcomeOk({ k: 0, kind: 'none' }), null);
});

function fakeFetch(routes, calls) {
  return async (url) => {
    calls.push(url);
    const r = routes[url.split('?')[0]];
    if (!r) return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) };
    const buf = Buffer.isBuffer(r) ? r : Buffer.from(JSON.stringify(r));
    return { ok: true, status: 200, headers: { get: () => String(buf.length) }, json: async () => JSON.parse(buf.toString('utf8')), arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) };
  };
}

test('a start draws once, keeps a log, and a dish arrives with its words and picture, kept for next time', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-dimsum-'));
  const calls = [];
  const routes = {
    'https://api.github.com/repos/Ding-Ding-Projects/bambu-studio-glass-desktop/releases': [{ tag_name: 'v9', name: 'v9', body: body('Har Gow', '蝦餃', PHOTO_URL) }],
    [DS.CATALOG]: { dishes: [{ name: { en: 'Har Gow', zhHant: '蝦餃' }, jyutping: 'haa1 gaau2', description: { en: 'Shrimp dumplings.' }, image: { alt: { en: 'Photo of har gow' } } }] },
    [PHOTO_URL]: PNG,
  };
  const rolls = [50, 7];
  const make = () => DS.createDimSum({ dir, notesFile: path.join(dir, 'release-notes.json'), fetchFn: fakeFetch(routes, calls), rand: () => rolls.shift() });
  const a = make();
  const first = a.launch();
  assert.strictEqual(first.first, true);
  assert.strictEqual(a.launch(), first, 'one draw per start');
  const b = make();
  const second = b.launch();
  assert.deepStrictEqual([second.k, second.drawn], [2, true]);
  assert.deepStrictEqual(b.outcome({ k: 2, kind: 'shown', out: 'Shown: Har Gow', dish: 'Har Gow' }), { ok: true });
  const log = b.launches().log;
  assert.deepStrictEqual(log.map((l) => [l.k, l.kind]), [[2, 'shown'], [1, 'first']]);

  const d = await b.dish();
  assert.strictEqual(d.en, 'Har Gow');
  assert.strictEqual(d.zh, '蝦餃');
  assert.strictEqual(d.jyutping, 'haa1 gaau2');
  assert.ok(d.photo.startsWith('data:image/png;base64,'));
  assert.deepStrictEqual(await b.list(), [{ en: 'Har Gow', zh: '蝦餃', release: 'v9', hasPhoto: true }]);
  assert.ok((await b.thumb('Har Gow')).startsWith('data:image/png;base64,'));
  assert.strictEqual(await b.thumb('Not a dish'), null);
  const before = calls.length;
  const again = await b.dish();
  assert.ok(again.photo);
  assert.strictEqual(calls.length, before, 'notes, words and picture are all kept on this computer');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a picture that cannot be fetched, or is not a picture, is never made up', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-dimsum-'));
  const routes = {
    'https://api.github.com/repos/Ding-Ding-Projects/bambu-studio-glass-desktop/releases': [{ tag_name: 'v9', body: body('Har Gow', '蝦餃', PHOTO_URL) }],
    [PHOTO_URL]: Buffer.from('<html>login</html>'),
  };
  const ds = DS.createDimSum({ dir, notesFile: path.join(dir, 'release-notes.json'), fetchFn: fakeFetch(routes, []) });
  const d = await ds.dish();
  assert.strictEqual(d.photo, null);
  assert.match(d.why, /could not be fetched/);
  assert.strictEqual(d.alt, 'Photograph of Har Gow');
  const none = DS.createDimSum({ dir: path.join(dir, 'b'), notesFile: path.join(dir, 'b', 'n.json'), fetchFn: fakeFetch({}, []) });
  assert.strictEqual((await none.dish()).none, true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the card, the page and the springing switch are wired in, and School mode leaves them out', () => {
  assert.match(read('app/main.cjs'), /registerDimSumIpc\(\{ ipcMain, app, net, nativeImage \}\)/);
  const pre = read('app/preload.cjs');
  for (const ch of ['dimsum:launch', 'dimsum:outcome', 'dimsum:log', 'dimsum:dish', 'dimsum:list', 'dimsum:thumb']) assert.ok(pre.includes(`'${ch}'`), ch);
  const html = read('app/ui/index.html');
  assert.match(html, /<section id="ws-dimsum"/);
  assert.ok(html.indexOf('<script src="dimsum.js">') > html.indexOf('<script src="voice.js">'));
  assert.match(read('app/ui/shell.js'), /'dimsum'[,\]]/);
  assert.match(read('app/ui/shell.js'), /label: 'Dim sum surprise', icon: 'spark', run: \(\) => showWorkspace\('dimsum'\)/);
  assert.match(read('app/ui/workspacetabs.js'), /'dimsum'[,\]]/);
  assert.match(read('app/ui/workspacetabs.js'), /id === 'dimsum' && ui\.inForce\(\)\.school/);
  const prefs = read('app/ui/lib/prefs.js');
  assert.match(prefs, /key: 'dimSum', .*type: 'switch', spring: true/);
  assert.match(read('app/ui/preferences.js'), /if \(row\.spring\)/);
  const C = require('../ui/lib/comfort.js');
  for (const k of ['dimSum', 'dimSumNow', 'dimSumPage']) assert.ok(C.SCHOOL_HIDES.includes(k), k);
  const ui = read('app/ui/dimsum.js');
  assert.match(ui, /role: 'status', 'aria-live': 'polite'/);
  assert.ok(!/\.focus\(\)/.test(ui), 'the card never takes focus');
  assert.match(ui, /const SHOW_MS = 8000;/);
});
