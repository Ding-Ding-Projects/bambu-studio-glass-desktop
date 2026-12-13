// Tests for the website's Activity page: exports, the change history and the notification record.
// Run with: node --test site/tests/
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { after, before, test } from 'node:test';
import { build } from '../build.mjs';

const here = dirname(fileURLToPath(import.meta.url));

test('history Restore keeps its accessible name when the phone layout hides the caption', async () => {
  const text = await readFile(join(here, '..', 'src', 'activity.js'), 'utf8');
  const button = text.match(/<button [^>]*data-h-act="restore"[^>]*>/)?.[0];
  assert.ok(button);
  assert.match(button, /aria-label="Restore"/);
  assert.match(button, /title="Restore"/);
});

test('the history text has its own column and narrow actions have an independent row', async () => {
  const css = await readFile(join(here, '..', 'src', 'site.css'), 'utf8');
  const narrow = css.match(/@media \(max-width:36rem\) \{\s*\.actcard \.arow \{[\s\S]+?\n\}/)?.[0];
  assert.ok(narrow);
  assert.match(narrow, /grid-template-areas:"pick mark text" "actions actions actions"/);
  assert.match(narrow, /\.arow>\.atext\{grid-area:text/);
  assert.match(narrow, /\.arow>\.rowacts\{grid-area:actions;flex-wrap:wrap/);
  assert.match(narrow, /\.rowacts button\{min-width:48px;min-height:48px/);
  assert.doesNotMatch(narrow, /\.rowacts .*span\{display:none/);
});
const repo = join(here, '..', '..');
const src = (f) => readFile(join(here, '..', 'src', f), 'utf8');
let out;
const page = (f) => readFile(join(out, f), 'utf8');

before(async () => {
  out = await mkdtemp(join(tmpdir(), 'bsg-activity-'));
  await build({ repo, out, release: { state: 'none', reason: 'No release has been published yet.' }, commit: '0123456789abcdef0123456789abcdef01234567', builtAt: '2026-12-12T07:00:00Z' });
});
after(async () => { await rm(out, { recursive: true, force: true }); });

async function exporter() {
  const box = { TextEncoder, TextDecoder, Uint8Array, DataView, ArrayBuffer, Uint32Array };
  runInNewContext(await src('exports-core.js'), box);
  return box.BSG_EXPORT;
}

const COLS = [{ key: 'id', label: 'ID', type: 'text' }, { key: 'n', label: 'Count', type: 'number' }, { key: 'on', label: 'On', type: 'bool' },
  { key: 'note', label: 'Note', type: 'textnull' }, { key: 'extra', label: 'Extra', type: 'json' }];
const ROWS = [
  { id: 'a1', n: 3, on: true, note: 'plain', extra: { x: 1 } },
  { id: 'b, "quoted"', n: -2.5, on: false, note: 'two\nlines\tand a tab, a | pipe & <tag>', extra: [1, 'two'] },
  { id: 'c3', n: 0, on: true, note: null, extra: null },
  { id: 'd4 é中😀', n: 12, on: false, note: 'unicode ✓', extra: { deep: { y: [true] } } },
];
const DOC = { title: 'Test rows', source: 'test', file: 'test', columns: COLS, rows: ROWS, filter: 'none', omitted: [], at: '2026-12-12T08:00:00.000Z' };

test('every export format that can be read back gives the same rows, types included', async () => {
  const X = await exporter();
  for (const f of X.FORMATS.filter((f) => f.back && f.id !== 'zip')) {
    const text = X.write(f.id, DOC);
    const back = X.read(text, COLS, f.ext);
    assert.deepEqual(JSON.parse(JSON.stringify(back.items)), JSON.parse(JSON.stringify(ROWS)), f.id);
  }
});

test('every format says in words what it loses, and a JSON export carries its schema, encoding and source', async () => {
  const X = await exporter();
  for (const f of X.FORMATS) assert.ok(f.loss && f.loss.length > 10, f.id);
  const j = JSON.parse(X.write('json', DOC));
  assert.equal(j.schema, 'bsg-export/1');
  assert.equal(j.encoding, 'UTF-8');
  assert.equal(j.source, 'test');
  assert.equal(j.items.length, 4);
});

test('a ZIP export holds every format and a manifest, and the zip tool finds no fault in it', async () => {
  const X = await exporter();
  const z = X.build('zip', DOC);
  assert.match(z.name, /^test-2026-12-12-08-00-00\.zip$/);
  const names = X.unzip(z.bytes).map((f) => f.name);
  for (const f of X.FORMATS.filter((f) => f.id !== 'zip')) assert.ok(names.includes(`test/test.${f.ext}`), f.ext);
  assert.ok(names.includes('test/manifest.json'));
  const back = X.unzip(z.bytes).find((f) => f.name === 'test/test.json');
  assert.equal(JSON.parse(new TextDecoder().decode(back.data)).items.length, 4);
  let unzipTool = true;
  try { execFileSync('unzip', ['-v'], { stdio: 'ignore' }); } catch { unzipTool = false; }
  if (unzipTool) {
    const dir = await mkdtemp(join(tmpdir(), 'bsg-zip-'));
    try {
      await writeFile(join(dir, 'x.zip'), z.bytes);
      const said = execFileSync('unzip', ['-t', join(dir, 'x.zip')], { encoding: 'utf8' });
      assert.match(said, /No errors detected/);
    } finally { await rm(dir, { recursive: true, force: true }); }
  }
});

// A browser's storage, enough for record.js.
function browser() {
  class Storage {
    constructor() { this.m = new Map(); }
    getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
    setItem(k, v) { this.m.set(k, String(v)); }
    removeItem(k) { this.m.delete(k); }
  }
  const localStorage = new Storage();
  const events = [];
  const box = { Storage, localStorage, document: { title: 'Settings · Test' }, location: { reload() { box.reloads = (box.reloads || 0) + 1; } },
    setTimeout: (fn) => fn(), dispatchEvent: (e) => events.push(e.type), CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o?.detail; } }, reloads: 0 };
  box.window = box;
  return { box, localStorage, events };
}

test('history records each change to what the website saves, and a restore is a new entry, not an edit', async () => {
  const { box, localStorage } = browser();
  runInNewContext(await src('record.js'), box);
  const R = box.BSG_REC;
  localStorage.setItem('bsg-site-settings', JSON.stringify({ theme: 'dark', accent: 'mint' }));
  localStorage.setItem('bsg-site-settings', JSON.stringify({ theme: 'light', accent: 'mint' }));
  localStorage.setItem('unrelated', 'x');
  let h = R.history();
  assert.equal(h.length, 2);
  assert.equal(h[0].action, 'added');
  assert.equal(h[1].action, 'changed');
  assert.match(h[1].summary, /Theme: dark to light/);
  const r = R.restore(h[1].id);
  assert.equal(r.ok, true);
  assert.equal(JSON.parse(localStorage.getItem('bsg-site-settings')).theme, 'dark');
  h = R.history();
  assert.equal(h.length, 3);
  assert.equal(h[2].action, 'restored');
  assert.equal(h[2].from, h[1].id);
  assert.equal(R.restore(h[1].id).ok, false, 'restoring the value already in use says so');
});

test('cleared notifications can be put back, and a prune is recorded and cannot be undone', async () => {
  const { box } = browser();
  runInNewContext(await src('record.js'), box);
  const R = box.BSG_REC;
  R.logNotice({ text: 'One', kind: 'ok' });
  R.logNotice({ text: 'Two', kind: 'warn' });
  const ids = R.notices().map((n) => n.id);
  assert.equal(R.unread(), 2);
  R.markRead([ids[0]]);
  assert.equal(R.unread(), 1);
  assert.equal(R.clearNotices(ids), 2);
  assert.equal(R.notices().length, 0);
  const cleared = R.history().find((e) => e.action === 'cleared-notices');
  assert.equal(R.restore(cleared.id).ok, true);
  assert.equal(R.notices().length, 2);
  const n = R.prune(Date.now() + 1000);
  assert.ok(n >= 2);
  const pruned = R.history().at(-1);
  assert.equal(pruned.action, 'pruned');
  assert.equal(R.restore(pruned.id).ok, false);
});

test('a settings export leaves out the School mode check value and says so; history import only adds', async () => {
  const { box, localStorage } = browser();
  runInNewContext(await src('record.js'), box);
  const R = box.BSG_REC;
  localStorage.setItem('bsg-school', JSON.stringify({ on: true, name: 'Class', lock: 'pbkdf2$abc' }));
  const { rows, omitted } = R.settingsRows();
  const school = rows.find((r) => r.key === 'bsg-school');
  assert.equal(school.value.lock, undefined);
  assert.ok(omitted.length === 1);
  assert.ok(!R.history().some((e) => R.diff(e.key, e.before, e.after).some((d) => String(d.after).includes('pbkdf2'))), 'the diff never shows the check value');
  const had = R.history().length;
  const first = R.history()[0];
  const res = R.importHistory([first, { id: 'new1', at: 1, key: 'bsg-site-settings', action: 'changed', before: null, after: '{}' }, { id: 'bad', at: 2, action: 'deleted-everything' }]);
  assert.equal(res.done, 1);
  assert.equal(R.history().length, had + 1);
});

test('the Activity page is built with its notification centre, history, selection bar and export, and a bell on every page', async () => {
  const html = await page('activity.html');
  for (const hook of ['data-activity', 'data-notes', 'data-hist', 'data-selbar', 'data-prune-date', 'data-set-export', 'data-import']) assert.ok(html.includes(hook), hook);
  assert.match(html, /exports-core\.js/);
  assert.match(html, /activity\.js/);
  for (const f of ['index.html', 'settings.html', 'activity.html']) {
    const h = await page(f);
    assert.match(h, /data-bell[^>]*href="[^"]*activity\.html"/, f);
    assert.ok(h.indexOf('record.js') > -1 && h.indexOf('record.js') < h.indexOf('site.js'), `record.js loads before site.js on ${f}`);
  }
  const buttons = [...html.matchAll(/<button\b[\s\S]*?<\/button>/g)].map((m) => m[0]);
  assert.ok(buttons.length > 10);
  for (const b of buttons) assert.ok(b.includes('<svg'), b.slice(0, 120));
  const iconsJs = await page('icons.js');
  const act = await src('activity.js');
  const named = [...act.matchAll(/const (?:KINDS|ACTIONS) = ([^;]+);/g)].flatMap((m) => [...m[1].matchAll(/'([a-z]+)'\]/g)].map((x) => x[1]));
  named.push(...[...(await src('exports-core.js')).matchAll(/icon: '([a-z]+)'/g)].map((m) => m[1]));
  assert.ok(named.length >= 19);
  for (const n of named) assert.ok(iconsJs.includes(`"${n}":`), `the browser has the ${n} icon a chip draws`);
  for (const f of ['activity.js', 'record.js', 'exports-core.js']) {
    const s = await src(f);
    assert.doesNotMatch(s, /\bAMS\b|filament/i, f);
    assert.doesNotMatch(s, /fetch\(/, f);
  }
});
