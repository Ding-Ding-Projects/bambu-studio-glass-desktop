// Website as a desktop app: the rule, the content list, the routes, the offline check and the wrapper.
// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const P = require('../src/privapp-core.js');
const loadIndex = () => {
  const box = { window: {} };
  vm.runInNewContext(readFileSync(new URL('../dist/search-index.js', import.meta.url), 'utf8'), box);
  return box.window.BSG_INDEX;
};

test('the content list is every page, docs article and feature article, once each', () => {
  const rows = P.inventory(loadIndex());
  const c = P.counts(rows);
  assert.ok(c.Page >= 10 && c['Docs article'] >= 5 && c['Feature article'] >= 100, JSON.stringify(c));
  const urls = rows.map((r) => r.url);
  assert.equal(new Set(urls).size, urls.length);
  assert.ok(urls.every((u) => !u.includes('#') && !/^https?:/.test(u)));
  assert.ok(!rows.some((r) => r.kind === 'Docs article' && r.name.includes(':')));
});

test('the rule is out of scope while public and checked when private', () => {
  assert.match(P.decide(false, {}).title, /public/);
  const met = P.decide(true, { content: 'ok', offline: 'ok', launch: 'ok' });
  assert.equal(met.bad, 0);
  assert.match(met.title, /desktop app/);
  assert.deepEqual(met.rules.map((r) => r.state), ['ok', 'ok', 'acc', 'acc', 'ok']);
  const not = P.decide(true, { offline: 'bad' });
  assert.equal(not.bad, 1);
  assert.match(not.title, /1 of 5 rules not met/);
});

test('each visibility has its own route, and private never goes to a public host', () => {
  const pub = P.steps(false).map((s) => s.title).join(' ');
  const priv = P.steps(true).map((s) => `${s.title} ${s.sub}`).join(' ');
  assert.match(pub, /GitHub Pages/);
  assert.doesNotMatch(priv, /GitHub Pages/);
  assert.match(priv, /never put somewhere public/);
  assert.deepEqual(P.ROUTES.map((r) => r.path), ['index.html', 'docs/building.html', 'features.html']);
  for (const r of P.ROUTES) readFileSync(new URL(`../dist/${r.path}`, import.meta.url));
});

test('the offline check counts files from another site', () => {
  const o = 'http://127.0.0.1:4173';
  const r = P.offline([{ name: `${o}/a.css` }, { name: 'data:image/png;base64,AA' }, { name: 'https://cdn.example.com/x.js' }, { name: 'file:///C:/app/site/b.js' }], o);
  assert.equal(r.files.length, 3);
  assert.equal(r.remote, 1);
});

test('the wrapper refuses every remote request and its files are sound', () => {
  const files = Object.fromEntries(P.wrapperFiles().map((f) => [f.name, f.data]));
  assert.deepEqual(Object.keys(files).sort(), ['private-app/README.md', 'private-app/build-private-app.bat', 'private-app/check-offline.cjs', 'private-app/main.js', 'private-app/package.json']);
  const pkg = JSON.parse(files['private-app/package.json']);
  assert.equal(pkg.main, 'main.js');
  assert.ok(pkg.private);
  const app = JSON.parse(readFileSync(new URL('../../app/package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.devDependencies.electron, (app.devDependencies || app.dependencies).electron);
  for (const f of ['private-app/main.js', 'private-app/check-offline.cjs']) {
    new vm.Script(files[f]);
    assert.match(files[f], /cancel: !local\(d\.url\)|cancel: true/);
    assert.match(files[f], /setSpellCheckerEnabled\(false\)/);
    assert.match(files[f], /sandbox: true/);
  }
  assert.ok(files['private-app/build-private-app.bat'].includes('\r\n'));
  assert.match(files['private-app/build-private-app.bat'], /check-offline\.cjs \|\| exit \/b 1/);
});

test('a page in a preview window keeps storage writes in memory', () => {
  const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  const head = html.match(/<script>(\(function\(\)\{try\{var fe=window\.frameElement[\s\S]*?)<\/script>/);
  assert.ok(head, 'the inline head script starts with the preview guard');
  const real = new Map([['bsg-tabs', 'real']]);
  class Storage { getItem(k) { return real.has(k) ? real.get(k) : null; } setItem(k, v) { real.set(k, String(v)); } removeItem(k) { real.delete(k); } clear() { real.clear(); } }
  const store = new Storage();
  const de = { dataset: {}, classList: { add() {} }, style: {} };
  const box = { Storage, localStorage: store, window: { frameElement: { hasAttribute: (a) => a === 'data-preview' }, addEventListener() {}, matchMedia: () => ({ matches: false }) }, document: { documentElement: de }, setTimeout() {} };
  box.window.matchMedia = box.window.matchMedia;
  box.matchMedia = box.window.matchMedia;
  vm.runInNewContext(head[1], box);
  assert.equal(de.dataset.preview, 'true');
  store.setItem('bsg-tabs', 'framed');
  store.removeItem('other');
  store.clear();
  assert.equal(store.getItem('bsg-tabs'), 'framed');
  assert.equal(real.get('bsg-tabs'), 'real');
  assert.equal(real.size, 1);
});
