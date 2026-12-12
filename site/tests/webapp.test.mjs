import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const W = createRequire(import.meta.url)('../src/webapp-core.js');
const X = createRequire(import.meta.url)('../src/exports-core.js');
const appJs = await readFile(join(here, '..', 'src', 'webapp-app.js'), 'utf8');
const ids = (p) => W.flatten(p).map((f) => f.item.id + (f.depth ? '>' : ''));

test('the sample page has every part the board shows and passes its own check', () => {
  const p = W.sample();
  assert.equal(W.check(p).items.length, 5);
  assert.deepEqual(W.flatten(p).map((f) => f.item.type), ['heading', 'text', 'cards', 'section', 'table', 'button']);
  assert.equal(W.ELEMENTS.length, 8);
  assert.deepEqual(W.label(p.items[2]), 'Card grid, Printers');
  for (const e of W.ELEMENTS) W.check({ v: 1, name: 'x', items: [W.make(e.type, 'e1')] });
});

test('add, duplicate, wrap, move, place and remove keep every element once', () => {
  let p = W.sample();
  let r = W.add(p, 'image', 'e3');
  assert.equal(r.id, 'e7');
  assert.deepEqual(ids(r.page), ['e1', 'e2', 'e3', 'e7', 'e4', 'e5>', 'e6']);
  r = W.add(r.page, 'text', 'e4');
  assert.deepEqual(ids(r.page), ['e1', 'e2', 'e3', 'e7', 'e4', 'e5>', 'e8>', 'e6'], 'adding on a section goes inside it');
  p = r.page;
  r = W.duplicate(p, 'e4');
  assert.deepEqual(ids(r.page), ['e1', 'e2', 'e3', 'e7', 'e4', 'e5>', 'e8>', 'e9', 'e10>', 'e11>', 'e6'], 'a section copies with new names inside');
  r = W.wrap(W.sample(), 'e2');
  assert.deepEqual(ids(r.page), ['e1', 'e7', 'e2>', 'e3', 'e4', 'e5>', 'e6']);
  assert.equal(W.wrap(r.page, 'e2').id, null, 'a section does not go inside a section');
  let m = W.move(W.sample(), 'e3', 1);
  assert.deepEqual(ids(m.page), ['e1', 'e2', 'e4', 'e3>', 'e5>', 'e6'], 'moving down into a section goes to its top');
  m = W.move(m.page, 'e3', -1);
  assert.deepEqual(ids(m.page), ['e1', 'e2', 'e3', 'e4', 'e5>', 'e6'], 'and up out of it');
  assert.equal(W.move(W.sample(), 'e1', -1).page.items[0].id, 'e1');
  m = W.place(W.sample(), 'e6', 'e4', 'inside');
  assert.deepEqual(ids(m.page), ['e1', 'e2', 'e3', 'e4', 'e5>', 'e6>']);
  m = W.place(W.sample(), 'e4', 'e5', 'before');
  assert.deepEqual(ids(m.page), ids(W.sample()), 'a section cannot go inside itself');
  m = W.place(W.sample(), 'e1', 'e3', 'after');
  assert.deepEqual(ids(m.page), ['e2', 'e3', 'e1', 'e4', 'e5>', 'e6']);
  const gone = W.remove(W.sample(), 'e5');
  assert.deepEqual(ids(gone.page), ['e1', 'e2', 'e3', 'e4', 'e6']);
  assert.equal(gone.id, 'e4', 'the section is selected when its last element goes');
  const s = W.sample();
  W.add(s, 'text');
  assert.deepEqual(s, W.sample(), 'a change never touches the old page');
});

test('update and copy style', () => {
  let p = W.update(W.sample(), 'e3', { cols: { phone: 2 }, radius: 4, tone: 'amber' });
  assert.deepEqual(W.find(p, 'e3').item.cols, { desktop: 3, tablet: 2, phone: 2 });
  const st = W.styleOf(W.find(p, 'e3').item);
  assert.deepEqual(st, { radius: 4, tone: 'amber', cols: { desktop: 3, tablet: 2, phone: 2 }, hidePhone: false });
  p = W.pasteStyle(p, 'e6', st);
  const b = W.find(p, 'e6').item;
  assert.equal(b.radius, 4);
  assert.equal(b.tone, 'amber');
  assert.equal(b.cols, undefined, 'a button takes only the style it has');
});

test('the HTML escapes every text, keeps only safe links, and binds data', () => {
  let p = W.update(W.sample(), 'e1', { text: '<img src=x onerror=alert(1)>' });
  p = W.update(p, 'e6', { href: 'javascript:alert(1)' });
  const h = W.html(p, { ids: true });
  assert.ok(!h.includes('<img src=x'));
  assert.ok(h.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(h.includes('href="#"'));
  assert.ok(h.includes('data-id="e3"'));
  assert.ok(h.includes('X1 Carbon, workshop'));
  assert.ok(h.includes('aria-valuenow="62"'));
  assert.equal(W.safeHref('https://example.org/a'), 'https://example.org/a');
  assert.equal(W.safeHref('../secret'), '#');
  assert.equal(W.safeHref('data:text/html,x'), '#');
  assert.ok(!W.html(W.sample()).includes('data-id='), 'the project has no builder ids');
  assert.match(W.CSS, /@container page \(max-width:599px\)[^\n]*\.wa-nophone\{display:none\}/);
  assert.ok(!/\bAMS\b|filament/i.test(JSON.stringify(W.SAMPLE) + W.CSS + appJs));
});

test('the check refuses broken or unsafe pages and names why', () => {
  const p = W.sample();
  assert.throws(() => W.check({ v: 2, name: 'x', items: [] }), /not a page/);
  assert.throws(() => W.check({ v: 1, name: '', items: [] }), /name/);
  const bad = (patch, why) => { const q = JSON.parse(JSON.stringify(p)); Object.assign(q.items[2], patch); assert.throws(() => W.check(q), why); };
  bad({ type: 'script' }, /does not know/);
  bad({ id: 'e1' }, /share a name/);
  bad({ cols: { desktop: 9, tablet: 1, phone: 1 } }, /Columns/);
  bad({ refresh: 1 }, /Refresh/);
  bad({ bind: 'secrets' }, /bound/);
  bad({ radius: 'big' }, /wrong kind/);
  const img = { v: 1, name: 'x', items: [Object.assign(W.make('image', 'e1'), { src: 'javascript:alert(1)' })] };
  assert.throws(() => W.check(img), /PNG, JPEG/);
  const deep = { v: 1, name: 'x', items: [Object.assign(W.make('section', 'e1'), { children: [W.make('section', 'e2')] })] };
  assert.throws(() => W.check(deep), /section cannot hold/);
  assert.equal(W.check(Object.assign({}, p, { next: 0 })).next, 6, 'new names start past the highest one');
});

test('the project has a Dockerfile, Compose file, data, pictures and its own page back', () => {
  const pic = 'data:image/png;base64,' + Buffer.from([137, 80, 78, 71, 1, 2, 3]).toString('base64');
  let p = W.add(W.sample(), 'image', 'e2').page;
  p = W.update(p, 'e7', { src: pic, alt: 'The workshop' });
  const out = W.project(p, 'ssh', 3, null, appJs);
  assert.equal(out.name, 'print-farm-v3.zip');
  const names = out.files.map((f) => f.name);
  for (const n of ['index.html', 'styles.css', 'app.js', '404.html', 'data/printers.json', 'data/queue.json', 'data/ink.json', 'nginx.conf', 'Dockerfile', 'compose.yaml', '.dockerignore', 'project.json', 'README.md', 'images/picture-1.png']) assert.ok(names.includes(n), n);
  const get = (n) => out.files.find((f) => f.name === n).data;
  assert.deepEqual([...get('images/picture-1.png')], [137, 80, 78, 71, 1, 2, 3]);
  assert.ok(get('index.html').includes('src="images/picture-1.png"'));
  assert.ok(!get('index.html').includes('data:image'));
  assert.match(get('Dockerfile'), /^FROM nginx:[\d.]+-alpine/);
  assert.match(get('Dockerfile'), /COPY images/);
  assert.match(get('Dockerfile'), /HEALTHCHECK/);
  assert.match(get('compose.yaml'), /image: print-farm:v3/);
  assert.match(get('README.md'), /docker context create/);
  assert.equal(W.check(JSON.parse(get('project.json'))).items.length, 6, 'the project opens back in the builder');
  assert.equal(get('app.js'), appJs);
  const zipped = X.unzip(X.zip(out.files));
  assert.equal(zipped.length, out.files.length);
  assert.ok(!W.project(W.sample(), 'local', 1, null, appJs).files.some((f) => f.name.startsWith('images/')));
  assert.doesNotMatch(W.project(W.sample(), 'local', 1, null, appJs).files.find((f) => f.name === 'Dockerfile').data, /images/);
  assert.match(W.project(W.sample(), 'appliance', 1, null, appJs).files.find((f) => f.name === 'README.md').data, /made by the desktop app, not by the website/);
});

test('the generated script redraws bound elements from the data files', async () => {
  const calls = [];
  const els = [{ dataset: { bind: 'printers', refresh: '5', tone: 'amber' }, classList: { contains: () => false }, innerHTML: '' }, { dataset: { bind: 'queue', refresh: '30' }, classList: { contains: () => true }, innerHTML: '' }];
  const timers = [];
  const ctx = {
    document: { querySelectorAll: (q) => (q === '[data-bind]' ? els : []) },
    setInterval: (fn, ms) => timers.push([fn, ms]),
    fetch: async (u) => { calls.push(u); return { ok: true, json: async () => (u.includes('printers') ? [{ name: 'Z <1>', status: 'ok', progress: 140, state: 'busy' }] : [{ job: 'A', left: '2 min' }]) }; },
  };
  vm.runInNewContext(appJs, ctx);
  assert.deepEqual(timers.map((t) => t[1]), [5000, 30000]);
  for (const [fn] of timers) await fn();
  assert.deepEqual(calls, ['data/printers.json', 'data/queue.json']);
  assert.ok(els[0].innerHTML.includes('Z &lt;1&gt;'));
  assert.ok(els[0].innerHTML.includes('width:100%;background:#e09b00'));
  assert.ok(els[1].innerHTML.includes('<th scope="col">Job</th>'));
});

test('the data folder path is checked and lands in the Compose file and README', () => {
  assert.equal(W.dataPath(''), './data');
  for (const ok of ['./printdata', '../shared/farm', '/srv/farm data', '~/farm', 'C:\\farm\\data', 'D:/farm']) assert.equal(W.dataPath(ok), ok);
  const refuse = (v, why) => assert.throws(() => W.dataPath(v), (e) => e.message.includes(why), v);
  refuse('farm', 'starts with ./');
  refuse('/a:b', 'colon');
  refuse("./it's", 'quote');
  refuse('./$HOME', '$ sign');
  refuse('./a\nb', 'line break');
  refuse('/' + 'x'.repeat(200), 'longer than 200');
  const files = (dir) => Object.fromEntries(W.project(W.sample(), 'local', 2, null, '', { dataDir: dir }).files.map((f) => [f.name, f.data]));
  const plain = files('');
  assert.match(plain['compose.yaml'], /- '\.\/data:\/usr\/share\/nginx\/html\/data:ro'/);
  assert.doesNotMatch(plain['README.md'], /Copy the data folder/);
  const win = files('C:\\farm\\data');
  // single quotes in YAML keep backslashes as they are
  assert.match(win['compose.yaml'], /- 'C:\\farm\\data:\/usr\/share\/nginx\/html\/data:ro'/);
  assert.match(win['README.md'], /Compose reads the data from C:\\farm\\data on the host/);
  assert.throws(() => W.project(W.sample(), 'local', 2, null, '', { dataDir: 'farm' }), /starts with/);
});

test('the builder menu adds beside, hides, locks and keeps components that are checked on the way back', () => {
  const p = W.sample();
  const before = W.addNear(p, 'text', 'e3', 'before');
  assert.deepEqual(ids(before.page).slice(0, 4), ['e1', 'e2', before.id, 'e3']);
  const after = W.addNear(p, 'text', 'e5', 'after');
  assert.ok(ids(after.page).includes(`${after.id}>`), 'added beside an element inside a section, so inside it too');
  assert.equal(W.addNear(p, 'section', 'e5', 'after').id, null, 'never a section inside a section');
  const hid = W.flag(p, 'e1', 'hidden', true);
  assert.doesNotMatch(W.html(hid), /id="e1"/, 'a hidden element is left out of the page it makes');
  assert.match(W.html(hid, { ids: true }), /wa-hidden/, 'and shown faded in the builder');
  const locked = W.flag(p, 'e1', 'locked', true);
  assert.equal(W.check(locked).items[0].locked, true);
  assert.throws(() => W.check(W.update(p, 'e1', { hidden: 'yes' })), /wrong kind of value in hidden/);
  const sec = W.flatten(p).find((f) => f.item.type === 'section').item;
  const comp = W.component(W.flag(p, sec.id, 'locked', true), sec.id);
  assert.equal(comp.item.locked, undefined, 'a component does not carry a lock');
  const back = W.insertComponent(p, JSON.parse(JSON.stringify(comp)), null);
  assert.equal(W.flatten(back.page).length, W.flatten(p).length + 2);
  assert.equal(new Set(ids(back.page).map((i) => i.replace('>', ''))).size, W.flatten(back.page).length, 'fresh names for every element');
  assert.equal(W.insertComponent(p, { name: 'x', item: { type: 'script' } }, null).id, null);
  assert.equal(W.insertComponent(p, { name: 'x', item: Object.assign(W.make('text', 'e1'), { text: 'x'.repeat(3000) }) }, null).id, null);
});
