// Tests for the Workspace page: the rich text cleaner, the notes record, the G-code editors' starting
// points and the dock layout record, all from the same file visitors run, and the built page itself.
// Run with: node --test site/tests/
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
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
let K;
const page = (f) => readFile(join(out, f), 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));
const MACHINE = join(repo, 'app', 'tests', 'fixtures', 'slicer-resources', 'profiles', 'BBL', 'machine');

before(async () => {
  const box = {};
  runInNewContext(await src('workspace-core.js'), box);
  K = box.BSG_WS_CORE;
  out = await mkdtemp(join(tmpdir(), 'bsg-workspace-'));
  await build({ repo, out, release: { state: 'none', reason: 'No release has been published yet.' }, commit: '0123456789abcdef0123456789abcdef01234567', builtAt: '2026-12-12T08:00:00Z' });
});
after(async () => { await rm(out, { recursive: true, force: true }); });

async function printers() {
  const files = {};
  for (const f of (await readdir(MACHINE)).filter((x) => x.endsWith('.json'))) { const j = JSON.parse(await readFile(join(MACHINE, f), 'utf8')); files[j.name] = j; }
  return Object.keys(files).filter((n) => n.startsWith('Bambu Lab ')).map((name) => {
    const r = K.resolveProfile(name, files);
    const values = {};
    for (const f of K.GCODE_FIELDS) { const v = r.values[f.key]; values[f.key] = K.shownGcode(Array.isArray(v) ? v.join('\n') : String(v ?? '')); }
    return { id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), name, values, from: r.from, files };
  });
}

test('the cleaner keeps plain formatting and drops scripts, styles, handlers and unsafe links', () => {
  const dirty = '<div onclick="steal()">Hello <b>bold</b> <i>it</i><script>alert(1)</script><style>p{}</style></div><h5>Small</h5><a href="javascript:alert(1)">bad</a> <a href="https://example.org/x" style="color:red">good</a><img src=x onerror=alert(1)><iframe src="https://example.org"></iframe>';
  const html = K.cleanHtml(dirty);
  assert.equal(html, '<p>Hello <strong>bold</strong> <em>it</em></p><h3>Small</h3>bad <a href="https://example.org/x" rel="noopener noreferrer" target="_blank">good</a>');
  for (const bad of ['script', 'style', 'onclick', 'onerror', 'javascript:', 'iframe', '<img']) assert.ok(!html.includes(bad), bad);
});

test('the cleaner keeps lists, quotes, code and tables, and closes what a paste left open', () => {
  assert.equal(K.cleanHtml('<ul><li>one<li>two</ul>'), '<ul><li>one</li><li>two</li></ul>');
  assert.equal(K.cleanHtml('<blockquote>quoted'), '<blockquote>quoted</blockquote>');
  assert.equal(K.cleanHtml('<table><tr><th>Plate</th><td>1</td></tr></table>'), '<table><tr><th>Plate</th><td>1</td></tr></table>');
  assert.equal(K.cleanHtml('<pre><code>G28\nM104</code></pre>'), '<pre><code>G28\nM104</code></pre>');
  assert.equal(K.cleanHtml('<p><a href="#top">top</a></p>'), '<p><a href="#top">top</a></p>', 'a place on the page opens in place');
  assert.equal(K.cleanHtml('<p><a href="mailto:me@example.org">mail</a></p>'), '<p><a href="mailto:me@example.org" rel="noopener noreferrer" target="_blank">mail</a></p>');
  assert.equal(K.cleanHtml('<p></p><strong></strong>text &lt;b&gt; &amp; more'), 'text &lt;b&gt; &amp; more', 'empty tags go and text stays text');
  assert.equal(K.cleanHtml('<svg><text>drawn</text></svg>kept'), 'kept');
  assert.equal(K.safeHref(' JavaScript:alert(1)'), '');
  assert.equal(K.safeHref('data:text/html,x'), '');
});

test('words, titles and a stored notes record are cleaned before they are used', () => {
  assert.equal(K.words('<p>Dry the Ink at 65 degrees for 6 hours.</p>'), 9);
  assert.equal(K.words(''), 0);
  assert.equal(K.cleanTitle('  Print\n\tnotes  '), 'Print notes');
  assert.equal(K.cleanTitle('x'.repeat(200)).length, 80);
  const notes = plain(K.cleanNotes([
    { id: 'good01', title: '', html: '<p onclick="x()">ok</p>', edited: 5, versions: [{ at: 1, html: '<script>x</script><p>old</p>', why: 'Saved' }] },
    { id: 'BAD ID', title: 'nope', html: '' },
    { id: 'good01', title: 'duplicate', html: '' },
    'not a note',
  ]));
  assert.equal(notes.length, 1);
  assert.equal(notes[0].title, 'Untitled note');
  assert.equal(notes[0].html, '<p>ok</p>');
  assert.equal(notes[0].versions[0].html, '<p>old</p>');
  assert.equal(K.cleanNotes(Array.from({ length: 90 }, (_, i) => ({ id: `note${i}x`, title: 't', html: '' }))).length, K.NOTE_MAX);
});

test('the note starting points are clean rich text that the cleaner leaves as they are', () => {
  assert.equal(K.NOTE_STARTS.length, 4);
  for (const s of K.NOTE_STARTS) {
    assert.equal(K.cleanHtml(s.html), s.html, s.id);
    assert.ok(s.title && s.sum, s.id);
  }
  assert.ok(!JSON.stringify(K.NOTE_STARTS).match(/\bAMS\b|filament/i));
});

test('the printer presets resolve through their inherits chain', async () => {
  const ps = await printers();
  assert.equal(ps.length, 4);
  const x1 = ps.find((p) => p.id === 'bambu-lab-x1-carbon-0-4-nozzle');
  assert.ok(x1, 'the X1 Carbon preset is there');
  const r = K.resolveProfile('Bambu Lab X1 Carbon 0.4 nozzle', x1.files);
  assert.equal(r.chain[0], 'fdm_machine_common');
  assert.equal(r.chain[r.chain.length - 1], 'Bambu Lab X1 Carbon 0.4 nozzle');
  assert.ok(x1.values.machine_start_gcode.length > 100);
  assert.equal(x1.values.before_layer_change_gcode, '', 'this preset leaves Before layer change empty');
});

test('an empty editor offers the exact Reset value first, then other printers, the pause template and a comment', async () => {
  const ps = await printers();
  for (const p of ps) {
    for (const f of K.GCODE_FIELDS) {
      const pts = plain(K.startingPoints(f.key, p.id, ps));
      assert.equal(pts[0].id, 'default');
      assert.equal(pts[0].text, p.values[f.key], `${p.name} ${f.key}: Printer default is the Reset value`);
      assert.equal(pts[0].empty, !p.values[f.key]);
      assert.equal(pts[pts.length - 1].id, 'comment');
      assert.ok(pts[pts.length - 1].text.startsWith(`; ${f.label}`));
      assert.equal(new Set(pts.map((x) => x.text)).size, pts.length, 'no two cards hold the same text');
      const pause = pts.find((x) => x.id === 'pause');
      if (f.key === 'layer_change_gcode' || f.key === 'before_layer_change_gcode') {
        assert.ok(pause.text.includes('{if layer_num == 42}') && pause.text.includes(p.values.machine_pause_gcode || 'M400 U1'));
        if (p.values[f.key]) assert.ok(pause.text.startsWith(p.values[f.key].replace(/\n+$/, '')));
      } else assert.equal(pause, undefined);
      for (const x of pts.filter((y) => y.id.startsWith('printer:'))) {
        const other = ps.find((q) => `printer:${q.id}` === x.id);
        assert.equal(x.text, other.values[f.key]);
      }
    }
  }
});

test('printer comments use the house words and leave every command and placeholder alone', () => {
  const g = 'M620 S255 ; pull back filament to AMS\nG1 E2 F{new_filament_e_feedrate} ;Compensate for filament spillage\n; Filament change\nM400 U1';
  assert.equal(K.shownGcode(g), 'M620 S255 ; pull back ink to Ink Dispenser\nG1 E2 F{new_filament_e_feedrate} ;Compensate for ink spillage\n; Ink change\nM400 U1');
});

test('stored G-code edits keep only known printers and fields', () => {
  const g = plain(K.cleanGcode({ a: { layer_change_gcode: 'G1\r\nG2', nope: 'x', machine_end_gcode: 5 }, ghost: { layer_change_gcode: 'x' } }, ['a']));
  assert.deepEqual(g, { a: { layer_change_gcode: 'G1\nG2' } });
  assert.equal(K.lines(''), 0);
  assert.equal(K.lines('G28\nG29\n'), 2);
});

test('panels move between places, float, close and come back, and every panel is always somewhere once', () => {
  const ids = (l) => [...K.PLACES.flatMap((p) => l.places[p].tabs), ...l.floats.map((f) => f.id), ...l.closed].sort();
  const all = [...K.PANELS].sort();
  let l = K.cleanLayout(K.DEFAULT_LAYOUT);
  assert.deepEqual(ids(l), all);
  l = K.movePanel(l, 'history', 'left');
  assert.equal(K.whereIs(l, 'history'), 'left');
  assert.equal(l.places.left.active, 'history');
  assert.equal(l.places.right.active, 'settings');
  l = K.movePanel(l, 'outline', 'float', { x: 10, y: 20, w: 5000, h: 10 });
  assert.equal(K.whereIs(l, 'outline'), 'float');
  assert.deepEqual(plain(l.floats[0]), { id: 'outline', x: 10, y: 20, w: 900, h: 160 });
  assert.equal(l.places.bottom.tabs.length, 0, 'the bottom is empty, so the page hides it');
  l = K.movePanel(l, 'settings', 'closed');
  assert.deepEqual(plain(l.closed), ['settings']);
  l = K.placeBefore(l, 'settings', 'note');
  assert.deepEqual(plain(l.places.center.tabs), ['settings', 'note', 'gcode']);
  assert.deepEqual(plain(l.closed), []);
  assert.deepEqual(ids(l), all);
  for (const id of ['notes', 'editors', 'note', 'gcode']) l = K.movePanel(l, id, 'float');
  assert.equal(l.floats.length, 4, 'no more than four float at once');
  assert.deepEqual(ids(l), all);
  assert.equal(K.setSize(l, 'left', 9999).sizes.left, 520);
  assert.equal(K.setSize(l, 'bottom', 1).sizes.bottom, 140);
});

test('a stored layout is cleaned: unknown panels go, missing ones come home, duplicates count once', () => {
  const l = plain(K.cleanLayout({ places: { left: { tabs: ['notes', 'notes', 'evil', 'gcode'], active: 'evil' }, center: { tabs: [] } }, floats: [{ id: 'gcode' }, { id: 'outline', x: -50, y: 'x' }], closed: ['history', 'nope'], sizes: { left: 'wide', right: 10 } }));
  assert.deepEqual(l.places.left.tabs, ['notes', 'gcode', 'editors']);
  assert.equal(l.places.left.active, 'notes');
  assert.deepEqual(l.floats.map((f) => f.id), ['outline']);
  assert.equal(l.floats[0].x, 0);
  assert.deepEqual(l.closed, ['history']);
  assert.deepEqual(l.places.center.tabs, ['note']);
  assert.deepEqual(l.sizes, { left: 300, right: 240, bottom: 210 });
  const saved = plain(K.cleanLayouts({ Default: {}, '  My   layout ': K.DEFAULT_LAYOUT, ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`L${i}`, {}])) }));
  assert.equal(Object.keys(saved).length, 8);
  assert.ok(!('Default' in saved));
  assert.ok('My layout' in saved);
});

test('the Workspace page carries the panels, the printer presets and its scripts, and loads nothing from elsewhere', async () => {
  const html = await page('workspace.html');
  for (const id of K.PANELS) assert.ok(html.includes(`data-panel="${id}"`), id);
  for (const place of K.PLACES) assert.ok(html.includes(`data-place="${place}"`), place);
  assert.ok(html.includes('src="workspace-core.js') && html.includes('src="workspace.js'));
  const data = JSON.parse(html.match(/<script type="application\/json" id="ws-printers">([^<]*)<\/script>/)[1]);
  assert.equal(data.length, 4);
  const ps = await printers();
  for (const p of ps) assert.deepEqual(data.find((d) => d.id === p.id).values, p.values, p.name);
  assert.ok(html.includes('Bundled editor, nothing loaded from another site'));
  assert.ok(html.includes('role="separator"'));
  assert.ok(!/\bAMS\b|filament/i.test(html.replace(/\w*_filament\w*|\w*filament_\w*/g, '')));
  for (const b of html.match(/<button[^>]*>[\s\S]*?<\/button>/g)) assert.ok(b.includes('<svg'), `a button without an icon: ${b.slice(0, 120)}`);
  const js = await readFile(join(out, 'workspace.js'), 'utf8');
  assert.ok(!/\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|\bimport\(/.test(js));
  const icons = await readFile(join(out, 'icons.js'), 'utf8');
  for (const k of ['note', 'code', 'edit', 'tune', 'history', 'list', 'dockleft', 'dockright', 'dockbottom', 'tab', 'float', 'okcircle', 'warn']) assert.ok(icons.includes(`"${k}":`), k);
  assert.ok((await page('index.html')).includes('href="workspace.html"'), 'the footer links the Workspace');
});
