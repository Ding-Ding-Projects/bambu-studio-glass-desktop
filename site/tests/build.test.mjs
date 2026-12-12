// Tests for the website build. Run with: node --test site/tests/
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { access, copyFile, cp, mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { STATES, boardId, build, checkFeatures, externalLoads, parseRoadmap, parseStages, stamp } from '../build.mjs';
import { inline, render } from '../markdown.mjs';
import { newest, parseSums, verifyRelease } from '../release.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const REPO = 'Ding-Ding-Projects/bambu-studio-glass-desktop';
const HASH = 'a'.repeat(64);
const asset = (tag, name, extra = {}) => ({ name, size: 10, state: 'uploaded', browser_download_url: `https://github.com/${REPO}/releases/download/${tag}/${name}`, ...extra });
const release = (tag, when, extra = {}) => ({
  tag_name: tag, name: `Build ${tag}`, draft: false, prerelease: false, published_at: when, html_url: `https://github.com/${REPO}/releases/tag/${tag}`,
  assets: [asset(tag, 'BambuStudio-Glass-Setup-0.1.0.exe', { digest: 'sha256:' + HASH }), asset(tag, 'SHA256SUMS.txt')], ...extra,
});
const sums = `${HASH}  BambuStudio-Glass-Setup-0.1.0.exe\n`;

test('a release passes only when every check passes', () => {
  const ok = verifyRelease([release('v1', '2026-01-01T00:00:00Z'), release('v2', '2026-01-02T00:00:00Z')], () => sums);
  assert.equal(ok.state, 'checked');
  assert.equal(ok.tag, 'v2', 'the newest published release is used, whatever the list order');
  assert.equal(ok.setup.url, `https://github.com/${REPO}/releases/download/v2/BambuStudio-Glass-Setup-0.1.0.exe`);
  assert.equal(ok.setup.sha256, HASH);
  assert.equal(ok.checks.length, 5);
});

test('a release that is not the app, such as an engine package, never hides the app download', () => {
  const engine = { tag_name: 'bsg-slicer-0a1b2c3d-r7', name: 'Engine package', draft: false, prerelease: true, published_at: '2026-01-03T00:00:00Z',
    html_url: `https://github.com/${REPO}/releases/tag/bsg-slicer-0a1b2c3d-r7`, assets: [asset('bsg-slicer-0a1b2c3d-r7', 'bsg-slicer-windows-x64.zip')] };
  const ok = verifyRelease([engine, release('v0.1.0-ci.15', '2026-01-02T00:00:00Z'), release('v0.1.0-local.abc1234', '2026-01-01T00:00:00Z')], () => sums);
  assert.equal(ok.state, 'checked');
  assert.equal(ok.tag, 'v0.1.0-ci.15', 'the newer engine package is passed over');
  assert.equal(newest([engine, release('v0.1.0-local.abc1234', '2026-01-01T00:00:00Z')]).tag_name, 'v0.1.0-local.abc1234');
  assert.equal(newest([engine]), null);
  assert.equal(verifyRelease([engine], () => sums).state, 'none', 'an engine package alone is not an app release');
});

test('no release, an unreadable list and each broken release give no download', () => {
  assert.equal(verifyRelease([], () => sums).state, 'none');
  assert.equal(verifyRelease([release('v1', '2026-01-01T00:00:00Z', { draft: true })], () => sums).state, 'none');
  assert.equal(verifyRelease(null, () => sums).state, 'failed');
  const cases = {
    'no installer': release('v1', '2026-01-01T00:00:00Z', { assets: [asset('v1', 'SHA256SUMS.txt')] }),
    'not uploaded': release('v1', '2026-01-01T00:00:00Z', { assets: [asset('v1', 'BambuStudio-Glass-Setup-0.1.0.exe', { state: 'starter' }), asset('v1', 'SHA256SUMS.txt')] }),
    'link elsewhere': release('v1', '2026-01-01T00:00:00Z', { assets: [asset('v1', 'BambuStudio-Glass-Setup-0.1.0.exe', { browser_download_url: 'https://example.com/BambuStudio-Glass-Setup-0.1.0.exe' }), asset('v1', 'SHA256SUMS.txt')] }),
    'no sums file': release('v1', '2026-01-01T00:00:00Z', { assets: [asset('v1', 'BambuStudio-Glass-Setup-0.1.0.exe')] }),
    'hash differs': release('v1', '2026-01-01T00:00:00Z', { assets: [asset('v1', 'BambuStudio-Glass-Setup-0.1.0.exe', { digest: 'sha256:' + 'b'.repeat(64) }), asset('v1', 'SHA256SUMS.txt')] }),
  };
  for (const [name, rel] of Object.entries(cases)) {
    const r = verifyRelease([rel], () => sums);
    assert.equal(r.state, 'failed', name);
    assert.ok(r.reason.length > 10, name);
    assert.equal(r.setup, undefined, name);
  }
  assert.equal(verifyRelease([release('v1', '2026-01-01T00:00:00Z')], () => 'nothing useful').state, 'failed');
  assert.equal(verifyRelease([release('v1', '2026-01-01T00:00:00Z')], () => null).state, 'failed');
});

test('SHA256SUMS lines are read with and without the binary mark', () => {
  const m = parseSums(`${HASH}  a.exe\n${'B'.repeat(64)} *dir/b.exe\nnot a line\n`);
  assert.equal(m.get('a.exe'), HASH);
  assert.equal(m.get('b.exe'), 'b'.repeat(64));
  assert.equal(m.size, 2);
});

test('the roadmap and the stage table are read as written', () => {
  const r = parseRoadmap('# Roadmap\n\n## One\n\n- [x] done thing\n- [ ] open thing\n\n## Two\n\n- [X] also done\n');
  assert.deepEqual([r.total, r.done, r.sections.length], [3, 2, 2]);
  const s = parseStages('| # | Stage | Size | Needs |\n| --- | --- | --- | --- |\n| 1 | First `thing` | S | |\n| 2 | Second | XL | 1 |\n');
  assert.deepEqual(s.map((x) => [x.n, x.title, x.size, x.needs]), [[1, 'First thing', 'S', ''], [2, 'Second', 'XL', '1']]);
});

test('Markdown is rendered and raw HTML in it is shown as text', () => {
  const r = render('# Title\n\nFirst **bold** and `<code>` with <script>alert(1)</script>.\n\n## Part\n\n- one\n- two\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```\nx < y\n```\n');
  assert.equal(r.title, 'Title');
  assert.deepEqual(r.headings, [{ id: 'part', text: 'Part' }]);
  assert.ok(r.html.includes('<strong>bold</strong>'));
  assert.ok(r.html.includes('<code>&lt;code&gt;</code>'));
  assert.ok(r.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!r.html.includes('<script>'));
  assert.ok(r.html.includes('<ul><li>one</li><li>two</li></ul>'));
  assert.ok(r.html.includes('<th scope="col">A</th>'));
  assert.ok(r.html.includes('x &lt; y'));
  assert.equal(inline('[a](b.md)', () => ({ href: 'c.html' })), '<a href="c.html">a</a>');
});

test('anything loaded from another site is found', () => {
  assert.equal(externalLoads('<a href="https://github.com/x">x</a><img src="img/a.png">', 'html').length, 0);
  assert.equal(externalLoads('<img src="https://example.com/a.png">', 'html').length, 1);
  assert.equal(externalLoads('<script src="//cdn.example.com/a.js"></script>', 'html').length, 1);
  assert.equal(externalLoads('<link rel="stylesheet" href="https://fonts.example.com/css">', 'html').length, 1);
  assert.equal(externalLoads('a{background:url(https://example.com/a.png)}', 'css').length, 1);
  assert.equal(externalLoads('@import "x.css";', 'css').length, 1);
  assert.equal(externalLoads('fetch("https://example.com")', 'js').length, 1);
});

test('the build time is written in UTC with seconds', () => {
  assert.equal(stamp('2026-12-11T23:41:07.123Z'), '11 Dec 2026, 23:41:07 UTC');
});

// ---------------------------------------------------------------- the real build, from this repository
let out;
let result;
const checked = verifyRelease([release('v9.9.9-ci.1', '2026-01-02T00:00:00Z')], () => sums);
before(async () => {
  out = await mkdtemp(join(tmpdir(), 'bsg-site-'));
  result = await build({ repo, out, release: checked, commit: '0123456789abcdef0123456789abcdef01234567', builtAt: '2026-12-11T23:41:07Z' });
});
after(async () => { await rm(out, { recursive: true, force: true }); });
const page = (name) => readFile(join(out, name), 'utf8');

test('every page is built and carries the version, the build time and the commit', async () => {
  for (const p of ['index.html', 'screens.html', 'roadmap.html', 'move-map.html', 'docs.html', 'download.html', 'settings.html', '404.html', 'docs/building.html', 'docs/move-map.html', 'features.html', 'features/regex-search.html', 'features/minecraft-world-generator.html']) {
    assert.ok(result.pages.includes(p), p);
    const html = await page(p);
    assert.ok(html.includes('11 Dec 2026, 23:41:07 UTC'), `${p} shows when it was built`);
    assert.ok(html.includes('<code>0123456</code>'), `${p} shows the commit`);
    assert.ok(html.includes(`Version ${result.version}`), `${p} shows the version`);
    const share = /<meta property="og:image" content="https:\/\/ding-ding-projects\.github\.io\/bambu-studio-glass-desktop\/(img\/[a-z0-9-]+\.png)">/.exec(html);
    assert.ok(share, `${p} has a share picture`);
    await access(join(out, share[1]));
    assert.ok(html.includes('<a class="skip" href="#main">'), `${p} has a skip link`);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `${p} has one main heading`);
  }
});

test('the pages show the numbers that are in the repository', async () => {
  const roadmap = parseRoadmap(await readFile(join(repo, 'ROADMAP.md'), 'utf8'));
  const home = await page('index.html');
  assert.ok(home.includes(`of ${roadmap.total} items built and checked`));
  assert.ok(home.includes(`data-count-to="${roadmap.done}"`));
  const rm = await page('roadmap.html');
  assert.equal((rm.match(/ data-item /g) || []).length, roadmap.total);
  assert.equal((rm.match(/data-group="done"/g) || []).length, roadmap.done);
  const stages = parseStages(await readFile(join(repo, 'docs', 'move-map.md'), 'utf8'));
  const mm = await page('move-map.html');
  assert.equal((mm.match(/class="stop"/g) || []).length, stages.length);
  assert.equal((mm.match(/<li class="card reveal">/g) || []).length, stages.length);
});

test('every capture in docs/screenshots is on the Screens page with alt text', async () => {
  const files = (await readdir(join(repo, 'docs', 'screenshots'))).filter((f) => f.endsWith('.png'));
  const html = await page('screens.html');
  for (const f of files) assert.ok(new RegExp(`<img src="img/${f}"[^>]* alt="[^"]{10,}"`).test(html), f);
  assert.equal(result.shots, files.length);
});

test('a capture that screens.json does not list is still shown, and a listed one that is gone is skipped', async () => {
  const copy = await mkdtemp(join(tmpdir(), 'bsg-repo-'));
  const dir = await mkdtemp(join(tmpdir(), 'bsg-site-'));
  try {
    for (const f of ['README.md', 'ROADMAP.md']) await copyFile(join(repo, f), join(copy, f));
    await cp(join(repo, 'docs'), join(copy, 'docs'), { recursive: true });
    await cp(join(repo, 'design', 'screen-map'), join(copy, 'design', 'screen-map'), { recursive: true });
    await mkdir(join(copy, 'app'));
    await copyFile(join(repo, 'app', 'package.json'), join(copy, 'app', 'package.json'));
    await mkdir(join(copy, 'tools', 'build-assistant'), { recursive: true });
    await copyFile(join(repo, 'tools', 'build-assistant', 'README.md'), join(copy, 'tools', 'build-assistant', 'README.md'));
    const shotsDir = join(copy, 'docs', 'screenshots');
    await copyFile(join(shotsDir, 'damaged-settings.png'), join(shotsDir, 'plate-tools-light.png'));
    await rm(join(shotsDir, 'damaged-settings.png'));
    const r = await build({ repo: copy, out: dir, release: { state: 'none', reason: 'No release has been published yet.' }, commit: 'f'.repeat(40), builtAt: '2026-12-11T23:41:07Z' });
    const html = await readFile(join(dir, 'screens.html'), 'utf8');
    assert.ok(/<img src="img\/plate-tools-light\.png"[^>]* alt="Screen capture of the app: Plate tools light"/.test(html));
    assert.ok(html.includes('light theme'));
    assert.ok(!html.includes('img/damaged-settings.png'));
    assert.equal(r.shots, result.shots);
  } finally {
    await rm(copy, { recursive: true, force: true });
    await rm(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- the feature list
const boardIds = async () => {
  const root = join(repo, 'design', 'screen-map');
  const ids = [];
  for (const dir of (await readdir(root)).filter((d) => d.startsWith('features-'))) {
    for (const f of (await readdir(join(root, dir))).filter((n) => /^Feat[A-Z0-9].*\.dc\.html$/.test(n))) ids.push(boardId(f));
  }
  return ids;
};
const featureList = async () => JSON.parse(await readFile(join(here, '..', 'src', 'features.json'), 'utf8'));

test('every feature that has a board is on the Features page, with an article of its own', async () => {
  const ids = await boardIds();
  const list = await featureList();
  assert.ok(ids.length > 100, 'the repository holds the feature boards');
  assert.equal(boardId('FeatBase64Tools.dc.html'), 'base64-tools');
  const html = await page('features.html');
  assert.equal((html.match(/<a class="frow" /g) || []).length, ids.length);
  assert.equal(result.features.total, ids.length);
  for (const k of Object.keys(STATES)) assert.equal((html.match(new RegExp(`data-group="${k}"`, 'g')) || []).length, result.features[k], `the ${k} rows match the tally`);
  for (const f of list.features) {
    assert.ok(html.includes(`href="features/${f.id}.html"`), `${f.id} is on the list`);
    const a = await page(`features/${f.id}.html`);
    for (const id of ['what', 'here', 'board']) assert.ok(a.includes(`<h2 id="${id}">`), `${f.id} has the ${id} part`);
    assert.ok(new RegExp(`/blob/main/design/screen-map/features-[a-z0-9-]+/Feat[A-Za-z0-9]+\\.dc\\.html"`).test(a), `${f.id} links to its board`);
    assert.ok(a.includes(STATES[f.state].label), `${f.id} shows its state`);
    if (f.state === 'here') assert.ok(a.includes('<h2 id="checked">'), `${f.id} works here, so it says how it was checked`);
    assert.ok(a.includes('The state on this page says what this website does.'), `${f.id} does not pass as a claim about the app`);
  }
});

test('the feature list guard stops a missing, an unknown and a broken entry', async () => {
  const ids = await boardIds();
  const list = await featureList();
  assert.doesNotThrow(() => checkFeatures(list, ids));
  const less = { ...list, features: list.features.filter((f) => f.id !== 'regex-search') };
  assert.throws(() => checkFeatures(less, ids), /misses "regex-search"/);
  assert.throws(() => checkFeatures(list, ids.filter((i) => i !== 'tabs')), /lists "tabs", which has no board/);
  const twice = { ...list, features: [...list.features, list.features[0]] };
  assert.throws(() => checkFeatures(twice, ids), /listed twice/);
  const bad = { ...list, features: list.features.map((f) => (f.id === 'motion' ? { ...f, state: 'done', checked: '' } : f)) };
  assert.throws(() => checkFeatures(bad, ids), /its state "done" is not one of/);
  const unproved = { ...list, features: list.features.map((f) => (f.id === 'motion' ? { ...f, checked: '' } : f)) };
  assert.throws(() => checkFeatures(unproved, ids), /must say how it was checked/);
  assert.throws(() => checkFeatures(list, []), /holds no feature board/);
  // the build itself stops, so a website with a gap in the list cannot be published
  const dir = await mkdtemp(join(tmpdir(), 'bsg-site-'));
  try {
    await assert.rejects(build({ repo, out: dir, release: checked, features: less, commit: 'f'.repeat(40), builtAt: '2026-12-11T23:41:07Z' }), /The feature list does not hold/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the download button shows for a checked release and for nothing else', async () => {
  const yes = await page('download.html');
  assert.ok(yes.includes(`href="https://github.com/${REPO}/releases/download/v9.9.9-ci.1/BambuStudio-Glass-Setup-0.1.0.exe"`));
  assert.ok(yes.includes(HASH));
  assert.ok((await page('index.html')).includes('Download for Windows'));
  for (const rel of [{ state: 'none', reason: 'No release has been published yet.' }, { state: 'failed', reason: 'The installer on GitHub does not match the hash in SHA256SUMS.txt.', tag: 'v1' }]) {
    const dir = await mkdtemp(join(tmpdir(), 'bsg-site-'));
    try {
      await build({ repo, out: dir, release: rel, commit: 'f'.repeat(40), builtAt: '2026-12-11T23:41:07Z' });
      const dl = await readFile(join(dir, 'download.html'), 'utf8');
      assert.ok(!dl.includes('/releases/download/'), `${rel.state}: no file link`);
      assert.ok(!dl.includes('Download the installer'), `${rel.state}: no button`);
      assert.ok(dl.includes(rel.state === 'none' ? 'There is nothing to download yet' : 'The release could not be checked'));
      assert.ok(!(await readFile(join(dir, 'index.html'), 'utf8')).includes('Download for Windows'), `${rel.state}: Home offers no download`);
    } finally { await rm(dir, { recursive: true, force: true }); }
  }
});

test('nothing in the build loads from another site, and the fonts ship with it', async () => {
  const walk = async (d, list = []) => { for (const e of await readdir(d, { withFileTypes: true })) { if (e.isDirectory()) await walk(join(d, e.name), list); else list.push(join(d, e.name)); } return list; };
  const files = await walk(out);
  for (const f of files) {
    const kind = f.endsWith('.html') ? 'html' : f.endsWith('.css') ? 'css' : f.endsWith('.js') ? 'js' : '';
    if (kind) assert.deepEqual(externalLoads(await readFile(f, 'utf8'), kind), [], f);
  }
  const css = await page('site.css');
  for (const m of css.matchAll(/url\(([^)]+)\)/g)) assert.ok(files.some((f) => f.endsWith(m[1].replace(/["']/g, ''))), `${m[1]} is in the build`);
  assert.ok(files.some((f) => f.endsWith('fonts/LICENSE-inter.txt')) && files.some((f) => f.endsWith('fonts/LICENSE-manrope.txt')), 'the font licences ship too');
  assert.ok(files.some((f) => f.endsWith('LICENSE-material-symbols.txt')), 'the icon licence ships too');
});

test('every button and button-like link on every page carries an icon', async () => {
  const walk = async (d, list = []) => { for (const e of await readdir(d, { withFileTypes: true })) { if (e.isDirectory()) await walk(join(d, e.name), list); else list.push(join(d, e.name)); } return list; };
  const bare = [];
  let seen = 0;
  for (const f of (await walk(out)).filter((x) => x.endsWith('.html'))) {
    const html = await readFile(f, 'utf8');
    for (const m of html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>|<a\b([^>]*class="[^"]*\b(?:btn|chip|ibtn)\b[^"]*"[^>]*)>([\s\S]*?)<\/a>/g)) {
      seen += 1;
      const attrs = m[1] ?? m[3];
      const body = m[2] ?? m[4];
      if (/class="[^"]*\bstop\b/.test(attrs)) continue; // a numbered marker on the route: the number is its mark
      if (!body.includes('<svg')) bare.push(`${f.slice(out.length + 1)}: ${m[0].slice(0, 90)}`);
    }
  }
  assert.ok(seen > 100, 'the pages have buttons to check');
  assert.deepEqual(bare, []);
  const js = await readFile(join(out, 'site.js'), 'utf8');
  for (const m of js.matchAll(/<button\b[^>]*>(.*?)<\/button>/g)) assert.ok(m[1].includes('icon('), `a button the script draws has an icon: ${m[0].slice(0, 80)}`);
});

test('the wording rule holds in the website\'s own text', async () => {
  // The repository's documents may name the old words when they explain the rule. The website's own templates may not.
  for (const f of ['build.mjs', 'src/site.js', 'src/screens.json', 'src/features.json', 'release.mjs']) {
    const text = await readFile(join(here, '..', f), 'utf8');
    assert.ok(!/\bAMS\b/.test(text), `${f} says AMS`);
    assert.ok(!/filament/i.test(text), `${f} says filament`);
  }
});

test('motion has a reduced path and an off switch, and search fields have a pattern builder', async () => {
  const css = await page('site.css');
  assert.ok(css.includes('html[data-motion=reduced]') && css.includes('html[data-motion=off] *'));
  assert.ok(!/^\s*(?:\.|#|[a-z])[^{@]*\{[^}]*animation:[^}]*infinite/m.test(css.split('/* ---------- motion')[0]), 'no looping animation outside the motion block');
  for (const p of ['screens.html', 'roadmap.html', 'docs.html', 'index.html']) {
    const html = await page(p);
    const fields = (html.match(/<input type="search"/g) || []).length;
    assert.ok(fields >= 1, p);
    assert.equal((html.match(/class="rx"/g) || []).length, fields, `${p}: every search field has the pattern button`);
  }
  assert.ok(!/<select\b/.test(await page('screens.html') + await page('roadmap.html') + await page('settings.html')), 'no plain dropdown');
});
