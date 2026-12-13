// Tests for the website build. Run with: node --test site/tests/
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { access, copyFile, cp, mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { STATES, boardId, build, checkFeatures, externalLoads, parseRoadmap, parseStages, roadmapTimes, stamp } from '../build.mjs';
import { inline, render } from '../markdown.mjs';
import { actionsState, changelog, newest, parseSums, releaseNotes, verifyRelease } from '../release.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const REPO = 'Ding-Ding-Projects/bambu-studio-glass-desktop';
const HASH = 'a'.repeat(64);
test('roadmap items and their history survive Windows checkout line endings', () => {
  const rows = '## New workspace\r\n- [x] First item\r\n- [ ] Next item\r\n';
  const state = parseRoadmap(rows);
  assert.equal(state.total, 2);
  assert.equal(state.done, 1);
  assert.equal(roadmapTimes('\0' + '123\r\n+- [x] First item\r\n').ticked.get('First item'), 123);
});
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

test('the build time is written in Eastern time on a 24-hour clock, with seconds and the zone', () => {
  assert.equal(stamp('2026-12-11T23:41:07.123Z'), '2026-12-11 18:41:07 EST');
  assert.equal(stamp('2026-07-01T04:05:00Z'), '2026-07-01 00:05:00 EDT');
  assert.equal(stamp('2026-12-12T09:40:00Z', 'hm'), '2026-12-12 04:40 EST');
});

// ---------------------------------------------------------------- the real build, from this repository
let out;
let result;
const SHA_A = 'a1'.repeat(20);
const SHA_B = 'b2'.repeat(20);
const SHA_C = 'c3'.repeat(20);
const commitRow = (sha, subject) => ({ sha, commit: { message: `${subject}\n\nbody`, committer: { date: '2026-01-02T00:00:00Z' } } });
const COMMITS = [commitRow(SHA_A, 'Add the door monitor page'), commitRow(SHA_B, 'Fix the slider'), commitRow(SHA_C, 'First release')];
const RELEASES = [
  release('v9.9.9-ci.2', '2026-01-02T00:00:00Z', { body: `Built, built from ${SHA_A}.\n\nCode name: Har Gow · x ([photo](https://example.invalid/p.png)).\n\nWorkflow duration: 00:12:23\n\n<script>alert(1)</script> See [bad](javascript:x) and [the run](https://github.com/x/y/actions).\n\n# Big heading\n\n\`\`\`\nabc  Setup.exe\n\`\`\`\n` }),
  release('v9.9.9-ci.1', '2026-01-01T00:00:00Z', { body: `Built, built from ${SHA_C}.\n` }),
];
const checked = { ...verifyRelease([release('v9.9.9-ci.1', '2026-01-02T00:00:00Z')], () => sums), history: changelog(RELEASES, COMMITS) };

test('the changelog lists each release with the commits it added, and never a cut-short list', () => {
  const h = changelog(RELEASES, COMMITS);
  assert.equal(h.length, 2);
  assert.equal(h[0].tag, 'v9.9.9-ci.2');
  assert.equal(h[0].codeName, 'Har Gow · x');
  assert.equal(h[0].duration, '00:12:23');
  assert.deepEqual(h[0].changes.map((c) => c.subject), ['Add the door monitor page', 'Fix the slider']);
  assert.equal(h[1].changes, null, 'the oldest release has no release before it, so its changes are not guessed');
  assert.equal(changelog(RELEASES, null)[0].changes, null, 'no commit list, no change list');
  assert.equal(changelog(RELEASES, COMMITS.slice(0, 2))[0].changes, null, 'the older end is missing, so nothing is listed');
  assert.equal(changelog([{ ...RELEASES[0], tag_name: 'engine-1' }], COMMITS).length, 0, 'other packages are not app releases');
});

test('release notes leave out the code name and every link that is not https', () => {
  const n = releaseNotes(RELEASES[0].body);
  assert.ok(!/Code name|Har Gow|example\.invalid/.test(n), 'the code name line is shown on its own, where School mode can hide it');
  assert.ok(n.includes('See bad and [the run](https://github.com/x/y/actions)'));
  assert.ok(!n.includes('javascript:'));
  assert.equal(releaseNotes('a\n```\n' + 'x\n'.repeat(40), 20).match(/^```/gm).length, 2, 'a cut never leaves a code block open');
  assert.match(releaseNotes('a\n'.repeat(4000)), /The rest of these notes is on GitHub\.$/);
  assert.equal(releaseNotes(''), '');
  assert.equal(releaseNotes('# Notes\n```\n# a comment\n```'), '#### Notes\n```\n# a comment\n```', 'headings get small, code stays as written');
});
before(async () => {
  out = await mkdtemp(join(tmpdir(), 'bsg-site-'));
  result = await build({ repo, out, release: checked, commit: '0123456789abcdef0123456789abcdef01234567', builtAt: '2026-12-11T23:41:07Z' });
});
after(async () => { await rm(out, { recursive: true, force: true }); });
const page = (name) => readFile(join(out, name), 'utf8');

test('every page is built and carries the version, the build time and the commit', async () => {
  for (const p of ['index.html', 'screens.html', 'changes.html', 'docs/door-monitor.html', 'docs/slice-places.html', 'roadmap.html', 'move-map.html', 'docs.html', 'download.html', 'settings.html', '404.html', 'docs/building.html', 'docs/move-map.html', 'features.html', 'features/regex-search.html', 'features/minecraft-world-generator.html']) {
    assert.ok(result.pages.includes(p), p);
    const html = await page(p);
    assert.ok(html.includes('2026-12-11 18:41:07 EST'), `${p} shows when it was built`);
    assert.ok(html.includes('<code>0123456</code>'), `${p} shows the commit`);
    assert.ok(html.includes(`Version ${result.version}`), `${p} shows the version`);
    const share = /<meta property="og:image" content="https:\/\/ding-ding-projects\.github\.io\/bambu-studio-glass-desktop\/(img\/[a-z0-9-]+\.png)">/.exec(html);
    assert.ok(share, `${p} has a share picture`);
    await access(join(out, share[1]));
    assert.ok(html.includes('<a class="skip" href="#main">'), `${p} has a skip link`);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `${p} has one main heading`);
  }
});

test('the Changes page lists every release and the Download page the newest changes', async () => {
  const html = await page('changes.html');
  assert.equal((html.match(/class="card rel reveal"/g) || []).length, 2);
  assert.ok(html.includes('Add the door monitor page') && html.includes('Fix the slider'));
  assert.ok(html.includes(`/commit/${SHA_A}`));
  assert.ok(html.includes('were not in the list read when this page was built'), 'a release without its commits says so');
  const notes = html.match(/<details class="relnotes">[\s\S]*?<\/details>/g) || [];
  assert.equal(notes.length, 2, 'each release has its notes, folded');
  assert.ok(notes[0].includes('&lt;script&gt;alert(1)&lt;/script&gt;') && !notes[0].includes('<script'), 'raw HTML in notes is shown as text');
  assert.ok(notes[0].includes('<a href="https://github.com/x/y/actions" rel="noopener">the run</a>') && !notes[0].includes('javascript:'));
  assert.ok(notes[0].includes('<h4>Big heading</h4>') && !/<h[1-3][ >]/.test(notes[0]) && !/<h4 id=/.test(notes[0]), 'headings in notes are small and carry no id');
  assert.ok(notes[0].includes('<pre><code>abc  Setup.exe</code></pre>'));
  assert.ok(!/Har Gow/.test(notes.join('')), 'the code name stays out of the notes');
  const dl = await page('download.html');
  assert.ok(dl.includes('What changed in v9.9.9-ci.2') && dl.includes('Fix the slider'));
  assert.ok(dl.includes('<details class="relnotes">'), 'the newest notes are on the Download page too');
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
  const files = [];
  for (const d of ['', 'door-monitor/', 'door-monitor/assistant/']) {
    files.push(...(await readdir(join(repo, 'docs', 'screenshots', d))).filter((f) => f.endsWith('.png')).map((f) => d + f));
  }
  assert.ok(files.some((f) => f.startsWith('door-monitor/assistant/')), 'the deployment assistant captures are counted');
  const html = await page('screens.html');
  // The list holds words only, so a phone decodes no picture until a screen is picked.
  assert.ok(!/<img\b/.test(html.split('<main')[1] || html), 'the list of screens shows no picture');
  const slug = (f) => f.replace(/\.png$/, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
  for (const f of files) {
    assert.ok(html.includes(`href="screens/${slug(f)}.html"`), `listed: ${f}`);
    // One screen per page: its one capture, with alt text, previous, next and the list of every screen.
    const one = await page(`screens/${slug(f)}.html`);
    const pics = (one.split('<main')[1] || '').match(/<img\b[^>]*>/g) || [];
    assert.equal(pics.length, 1, `one picture on the page of ${f}`);
    assert.match(pics[0], new RegExp(`src="\\.\\./img/${f.replace(/[.]/g, '\\.')}"[^>]* alt="[^"]{10,}"`), f);
    assert.ok(/rel="prev"/.test(one) && /rel="next"/.test(one), `previous and next on ${f}`);
    assert.equal((one.match(/<nav class="card alist"[\s\S]*?<\/nav>/)[0].match(/data-item/g) || []).length, files.length, `the list beside ${f} holds every screen`);
    await access(join(out, 'img', f));
    await access(join(out, 'img', 'thumbs', f));
  }
  assert.ok(!html.includes('img/website/'), 'the website captures stay in the README');
  assert.equal(result.shots, files.length);
  for (const s of ['Door monitor', 'Deployment assistant']) assert.ok(html.includes(`data-value="${s}"`), s);
});

test('every capture has a written title and alt text in screens.json, not one made from its file name', async () => {
  const listed = new Set(JSON.parse(await readFile(join(here, '..', 'src', 'screens.json'), 'utf8')).captures.map((c) => c.file));
  for (const d of ['', 'door-monitor/', 'door-monitor/assistant/']) {
    for (const f of (await readdir(join(repo, 'docs', 'screenshots', d))).filter((n) => n.endsWith('.png'))) assert.ok(listed.has(d + f), d + f);
  }
});

test('a capture that screens.json does not list is still shown, and a listed one that is gone is skipped', async () => {
  const copy = await mkdtemp(join(tmpdir(), 'bsg-repo-'));
  const dir = await mkdtemp(join(tmpdir(), 'bsg-site-'));
  try {
    for (const f of ['README.md', 'ROADMAP.md', 'HANDOFF.md', 'CLOSEOUT_PROMPT.md', 'AGENTS.md', 'wording-rules.lock.json']) await copyFile(join(repo, f), join(copy, f));
    await cp(join(repo, 'docs'), join(copy, 'docs'), { recursive: true });
    await cp(join(repo, 'design', 'screen-map'), join(copy, 'design', 'screen-map'), { recursive: true });
    await mkdir(join(copy, 'app'));
    await copyFile(join(repo, 'app', 'package.json'), join(copy, 'app', 'package.json'));
    const machine = join('app', 'tests', 'fixtures', 'slicer-resources', 'profiles', 'BBL', 'machine');
    await cp(join(repo, machine), join(copy, machine), { recursive: true });
    await mkdir(join(copy, 'tools', 'build-assistant'), { recursive: true });
    await copyFile(join(repo, 'tools', 'build-assistant', 'README.md'), join(copy, 'tools', 'build-assistant', 'README.md'));
    await mkdir(join(copy, 'door-monitor'), { recursive: true });
    await copyFile(join(repo, 'door-monitor', 'README.md'), join(copy, 'door-monitor', 'README.md'));
    await mkdir(join(copy, 'hosted'), { recursive: true });
    await copyFile(join(repo, 'hosted', 'README.md'), join(copy, 'hosted', 'README.md'));
    const shotsDir = join(copy, 'docs', 'screenshots');
    await copyFile(join(shotsDir, 'damaged-settings.png'), join(shotsDir, 'plate-tools-light.png'));
    await rm(join(shotsDir, 'damaged-settings.png'));
    const r = await build({ repo: copy, out: dir, release: { state: 'none', reason: 'No release has been published yet.' }, commit: 'f'.repeat(40), builtAt: '2026-12-11T23:41:07Z' });
    const html = await readFile(join(dir, 'screens.html'), 'utf8');
    assert.ok(html.includes('href="screens/plate-tools-light.html"') && html.includes('Plate tools light'));
    assert.ok(html.includes('light theme'));
    const one = await readFile(join(dir, 'screens', 'plate-tools-light.html'), 'utf8');
    assert.ok(/<img src="\.\.\/img\/plate-tools-light\.png"[^>]* alt="Screen capture of the app: Plate tools light"/.test(one));
    assert.ok(!html.includes('damaged-settings'));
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
  const waiting = list.features.filter((f) => f.noBoard).map((f) => f.id);
  assert.ok(waiting.every((id) => !ids.includes(id)), 'a feature waiting for its board has none');
  assert.equal(result.features.total, ids.length + waiting.length);
  assert.equal((html.match(/<a class="frow" /g) || []).length, result.features.total);
  for (const k of Object.keys(STATES)) assert.equal((html.match(new RegExp(`data-group="${k}"`, 'g')) || []).length, result.features[k], `the ${k} rows match the tally`);
  for (const f of list.features) {
    assert.ok(html.includes(`href="features/${f.id}.html"`), `${f.id} is on the list`);
    const a = await page(`features/${f.id}.html`);
    for (const id of ['what', 'here', 'board']) assert.ok(a.includes(`<h2 id="${id}">`), `${f.id} has the ${id} part`);
    if (f.noBoard) assert.ok(a.includes('It has no board yet.'), `${f.id} says it has no board yet`);
    else assert.ok(new RegExp(`/blob/main/design/screen-map/features-[a-z0-9-]+/Feat[A-Za-z0-9]+\\.dc\\.html"`).test(a), `${f.id} links to its board`);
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
  const tabs = list.features.find((f) => f.id === 'tabs');
  assert.throws(() => checkFeatures({ ...list, features: list.features.map((f) => (f === tabs ? { ...f, noBoard: 'Waiting for its board.' } : f)) }, ids), /it has a board now/);
  const waiting = list.features.find((f) => f.noBoard);
  assert.throws(() => checkFeatures({ ...list, features: list.features.map((f) => (f === waiting ? { ...f, noBoard: '' } : f)) }, ids), /which has no board/);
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
  const packaged = new Set(files);
  for (const m of css.matchAll(/url\(([^)]+)\)/g)) assert.ok(packaged.has(join(out, m[1].replace(/["']/g, ''))), `${m[1]} is in the build`);
  assert.ok(packaged.has(join(out, 'fonts', 'LICENSE-inter.txt')) && packaged.has(join(out, 'fonts', 'LICENSE-manrope.txt')), 'the font licences ship too');
  assert.ok(packaged.has(join(out, 'LICENSE-material-symbols.txt')), 'the icon licence ships too');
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
  const js = (await readFile(join(out, 'site.js'), 'utf8')) + (await readFile(join(out, 'tools.js'), 'utf8'));
  for (const m of js.matchAll(/<button\b[^>]*>(.*?)<\/button>/g)) assert.ok(m[1].includes('icon('), `a button the script draws has an icon: ${m[0].slice(0, 80)}`);
});

test('the wording rule holds in the website\'s own text', async () => {
  // The repository's documents may name the old words when they explain the rule. The website's own templates may not.
  for (const f of ['build.mjs', 'src/site.js', 'src/tools.js', 'src/screens.json', 'src/features.json', 'release.mjs']) {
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

// ---------------------------------------------------------------- the tools page and its sums
const T = createRequire(import.meta.url)('../src/tools.js');
const text = (s) => T.textToBytes(s);
const fails = (fn) => { try { fn(); return null; } catch (e) { assert.ok(e instanceof T.ToolError, e.message); return e.offset; } };

test('Base64 gives the RFC 4648 values in every form, whole and in pieces', () => {
  const vec = [['', ''], ['f', 'Zg=='], ['fo', 'Zm8='], ['foo', 'Zm9v'], ['foob', 'Zm9vYg=='], ['fooba', 'Zm9vYmE='], ['foobar', 'Zm9vYmFy']];
  for (const [plain, b64] of vec) {
    assert.equal(T.encode(text(plain)), b64);
    assert.equal(T.ascii(T.decode(b64)), plain);
    assert.equal(T.encode(text(plain), { pad: false }), b64.replace(/=/g, ''));
  }
  for (let n = 0; n < 300; n += 13) {
    const bytes = randomBytes(n);
    for (const variant of ['std', 'url', 'mime']) for (const wrap of [false, true]) for (const pad of [true, false]) {
      const o = { variant, wrap, pad };
      const t = T.encode(bytes, o);
      let want = bytes.toString(variant === 'url' ? 'base64url' : 'base64').replace(/=/g, '');
      if (pad || variant === 'mime') want += '='.repeat((4 - (want.length % 4)) % 4);
      assert.equal(t.replace(/\r\n/g, ''), want, JSON.stringify(o));
      if (wrap || variant === 'mime') assert.ok(t.split('\r\n').every((line) => line.length <= 76), 'lines of 76 at most');
      assert.deepEqual(Buffer.from(T.decode(t, o)), bytes);
      const e = T.makeEncoder(o);
      const parts = [];
      for (let i = 0; i < n; i += 5) parts.push(e.push(bytes.subarray(i, i + 5)).slice());
      parts.push(e.end());
      assert.equal(T.ascii(T.concat(parts)), t, 'pieces give the same text');
      const d = T.makeDecoder(o);
      const back = [];
      for (let i = 0; i < t.length; i += 7) back.push(d.push(t.slice(i, i + 7)).slice());
      back.push(d.end());
      assert.deepEqual(Buffer.from(T.concat(back)), bytes, 'pieces give the same bytes');
    }
  }
});

test('strict Base64 names the position of the first wrong character, and lenient reading skips it', () => {
  assert.equal(fails(() => T.decode('Zm9v*mFy')), 4);
  assert.equal(fails(() => T.decode('Zm9-YmFy')), 3);
  assert.equal(fails(() => T.decode('Zm9v\nYmFy')), 4, 'a line break without line breaking switched on');
  assert.equal(fails(() => T.decode('Zm9vYh==')), 5, 'bits that should be zero');
  assert.equal(fails(() => T.decode('Zm9vY')), 4, 'a lone character at the end');
  assert.equal(fails(() => T.decode('Zg==Zg==')), 4, 'text after the padding');
  assert.equal(fails(() => T.decode('Zm9vYg===')), 8, 'one = too many');
  assert.equal(fails(() => T.decode('Zm9vYg==', { pad: false })), 6);
  assert.equal(fails(() => T.decode('Zm9vYg')), 6, 'padding is expected when it is switched on');
  assert.equal(T.decode('Zm9v\r\nYmFy', { wrap: true }).length, 6);
  const d = T.makeDecoder({ strict: false });
  assert.equal(T.ascii(T.concat([d.push(' Zm9v*Ym_y'), d.end()])), 'foobo\xf2');
  assert.equal(d.skipped, 1);
});

test('text encodings, data: addresses and file types read as written', () => {
  assert.deepEqual([...T.textToBytes('é', 'utf-16le')], [0xe9, 0]);
  assert.equal(T.bytesToText(T.textToBytes('héllo ✓', 'utf-16le'), 'utf-16le'), 'héllo ✓');
  assert.equal(fails(() => T.textToBytes('aé€', 'latin1')), 2, 'a character Latin-1 lacks');
  assert.throws(() => T.bytesToText(Uint8Array.of(0xff, 0xfe, 0xfd)), T.ToolError);
  const u = T.parseDataUrl('data:text/plain;charset=utf-8;base64,SGk=');
  assert.deepEqual([u.mime, u.charset, u.base64, u.body, u.bodyOffset], ['text/plain', 'utf-8', true, 'SGk=', 37]);
  assert.equal(T.ascii(T.percentDecode('a%20b')), 'a b');
  assert.equal(T.buildDataUrl('SGk=', 'text/plain'), 'data:text/plain;base64,SGk=');
  assert.equal(T.sniff(Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)).ext, 'png');
  assert.equal(T.sniff(text('%PDF-1.7')).ext, 'pdf');
  assert.equal(T.sniff(text('BM is plain text here')), null, 'two letters alone do not make a picture');
});

test('SHA-256 matches the reference, whole and in pieces', () => {
  for (const n of [0, 1, 55, 56, 63, 64, 65, 1000, 70000]) {
    const b = randomBytes(n);
    const want = createHash('sha256').update(b).digest('hex');
    assert.equal(T.sha256(b), want);
    const h = T.makeSha256();
    for (let i = 0; i < n; i += 37) h.update(b.subarray(i, i + 37));
    assert.equal(h.hex(), want);
  }
});

test('one-time codes match every published RFC 4226 and RFC 6238 value', async () => {
  const seed = (n) => text('1234567890'.repeat(7).slice(0, n));
  const hotp = ['755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489'];
  for (let c = 0; c < 10; c++) assert.equal(await T.hotp(seed(20), c), hotp[c], `RFC 4226 count ${c}`);
  const rows = [[59, '94287082', '46119246', '90693936'], [1111111109, '07081804', '68084774', '25091201'], [1111111111, '14050471', '67062674', '99943326'],
    [1234567890, '89005924', '91819424', '93441116'], [2000000000, '69279037', '90698825', '38618901'], [20000000000, '65353130', '77737706', '47863826']];
  for (const [t, s1, s256, s512] of rows) {
    assert.equal(await T.totp(seed(20), t, { digits: 8 }), s1, `SHA-1 at ${t}`);
    assert.equal(await T.totp(seed(32), t, { digits: 8, algorithm: 'SHA256' }), s256, `SHA-256 at ${t}`);
    assert.equal(await T.totp(seed(64), t, { digits: 8, algorithm: 'SHA512' }), s512, `SHA-512 at ${t}`);
  }
  assert.equal(T.ascii(T.base32Decode(T.TEST_SECRET)), '12345678901234567890');
  assert.equal(T.ascii(T.base32Decode('mzxw 6ytb-oi')), 'foobar', 'spaces, hyphens and lower case are fine');
  assert.equal(fails(() => T.base32Decode('GEZD1')), 4, 'the digit 1 is not base32');
  assert.deepEqual(await T.selfCheck(), { total: 9, passed: 9, failed: [] });
});

test('a setup address is read, and one this tool cannot use is refused with the reason', () => {
  const a = T.parseOtpAuth('otpauth://totp/ACME%20Co:jo@example.com?secret=JBSWY3DPEHPK3PXP&issuer=ACME%20Co&algorithm=SHA256&digits=8&period=60');
  assert.deepEqual(a, { issuer: 'ACME Co', account: 'jo@example.com', secret: 'JBSWY3DPEHPK3PXP', algorithm: 'SHA256', digits: 8, period: 60 });
  assert.deepEqual(T.parseOtpAuth('otpauth://totp/plain?secret=JBSWY3DPEHPK3PXP'), { issuer: '', account: 'plain', secret: 'JBSWY3DPEHPK3PXP', algorithm: 'SHA1', digits: 6, period: 30 });
  for (const bad of ['https://example.com', 'otpauth://hotp/x?secret=JBSW', 'otpauth://totp/x', 'otpauth://totp/x?secret=JBSW&digits=9', 'otpauth://totp/x?secret=JBSW&algorithm=MD5', 'otpauth://totp/x?secret=JBSW&period=0']) {
    assert.throws(() => T.parseOtpAuth(bad), T.ToolError, bad);
  }
});

test('the Tools page carries its tools, loads its script and keeps secrets only sealed', async () => {
  const html = await page('tools.html');
  assert.match(html, /<script src="tools\.js\?v=[A-Za-z0-9]+" defer><\/script>/);
  for (const hook of ['data-tool="base64"', 'data-tool="authenticator"', 'data-b64="in"', 'data-b64="out"', 'data-otp="list"', 'role="switch"']) assert.ok(html.includes(hook), hook);
  assert.ok((await page('index.html')).includes('href="tools.html"'), 'Tools is in the navigation');
  assert.ok(!html.includes('tools.js') || (await page('tools.js')).length > 1000);
  const src = await readFile(join(here, '..', 'src', 'tools.js'), 'utf8');
  assert.ok(!/sessionStorage|indexedDB/.test(src), 'no other browser storage');
  assert.equal((src.match(/localStorage\.setItem\(/g) || []).length, 2, 'two places write to the browser');
  assert.ok(src.includes("const COMP_KEY = 'bsg-webapp-components'") && src.includes('localStorage.setItem(COMP_KEY, JSON.stringify(comps))'), 'the other keeps only the web app builder components, which hold no secret');
  assert.ok(src.includes("const VKEY = 'bsg-otp-vault'") && src.includes('localStorage.setItem(VKEY, JSON.stringify(rec))'), 'and it writes only the sealed one-time code list');
  assert.ok(/const rec = await sealVault\(/.test(src) && /store\(await sealVault\(/.test(src), 'what is stored comes straight from sealVault');
  const feats = JSON.parse(await readFile(join(here, '..', 'src', 'features.json'), 'utf8')).features;
  for (const id of ['base64-tools', 'authenticator']) assert.equal(feats.find((f) => f.id === id).link.split('#')[0], 'tools.html', id);
});

test('Reset on the Settings page takes two keys and a slide, and nothing is typed', async () => {
  const html = await page('settings.html');
  const lock = /<div class="twokey" id="twokey" data-twokey hidden>([\s\S]*?)\n    <\/div>/.exec(html);
  assert.ok(lock, 'the two-key lock is on the page');
  assert.equal((lock[1].match(/data-tk-key="/g) || []).length, 2, 'two keys');
  assert.ok(/<input type="range"[^>]*class="tk-range" disabled/.test(lock[1]), 'a slide that starts locked');
  assert.ok(!/<input type="(?:text|search)"|<textarea/.test(lock[1]), 'no box to type into');
  assert.ok(!/data-reset-confirm/.test(html), 'no one-press confirm button is left');
  const js = await readFile(join(out, 'site.js'), 'utf8');
  assert.ok(js.includes('v >= 100') && js.includes('armed()'), 'the reset waits for both keys and the very end of the slide');
});

test('no page stays blank when a script fails or never arrives', async () => {
  const html = await page('index.html');
  // the head marks the page so every hidden-until-revealed part shows if the scripts do not run
  assert.match(html, /classList\.add\('nojs'\)/);
  assert.match(html, /window\.BSG\.ready/);
  const css = await readFile(join(out, 'site.css'), 'utf8');
  assert.match(css, /html\.nojs \.reveal\{opacity:1!important;transform:none!important\}/);
  const js = await readFile(join(out, 'site.js'), 'utf8');
  // older Safari has no addEventListener on a media query list
  assert.match(js, /q\.addEventListener \? q\.addEventListener\('change', fn\) : q\.addListener\?\.\(fn\)/);
  assert.doesNotMatch(js, /(dark|calm)\.addEventListener/);
  assert.match(js, /ready: true/);
});

test('phones get drifting glows with no huge blur filter', async () => {
  const css = await readFile(join(out, 'site.css'), 'utf8');
  const phone = css.slice(css.indexOf('@media (max-width:760px),(pointer:coarse){'));
  assert.match(phone, /\.aurora span\{filter:none!important;will-change:transform\}/);
  assert.match(phone, /@keyframes rise\{from\{opacity:0;transform:translateY\(28px\) scale\(\.96\)\}\}/);
});

test('pages ask for the style sheet and scripts of their own build', async () => {
  const html = await page('index.html');
  for (const a of ['site.css', 'icons.js', 'search-index.js', 'site.js']) assert.match(html, new RegExp(`(?:href|src)="${a.replace('.', '\\.')}\\?v=[A-Za-z0-9]+"`));
  const deep = await page('docs/slicing.html');
  assert.match(deep, /href="\.\.\/site\.css\?v=[A-Za-z0-9]+"/);
});

test('only GitHub saying Actions is disabled turns the drumroll on, and names the account', async () => {
  assert.equal(actionsState(200, { total_count: 3 }).state, 'on');
  const off = actionsState(403, { message: 'Actions has been disabled for this user.' });
  same3(off, 'off', 'Ding-Ding-Projects');
  same3(actionsState(422, { message: 'GitHub Actions is disabled for the organization some-org.' }), 'off', 'some-org');
  same3(actionsState(403, { message: 'Actions is disabled for user <script>' }), 'off', 'Ding-Ding-Projects');
  same3(actionsState(404, { message: 'Not Found' }), 'unknown', 'Ding-Ding-Projects');
  same3(actionsState(500, null), 'unknown', 'Ding-Ding-Projects');
  const dir = await mkdtemp(join(tmpdir(), 'bsg-drum-'));
  try {
    const rel = { ...checked, actions: { state: 'off', account: 'example-account' } };
    await build({ repo, out: dir, release: rel, commit: '0123456789abcdef0123456789abcdef01234567', builtAt: '2026-12-12T08:00:00Z' });
    const dl = await readFile(join(dir, 'download.html'), 'utf8');
    assert.ok(dl.includes('data-drumroll data-account="example-account"') && dl.includes('drumroll.js?v='), 'the drumroll card and its script are on the Download page');
    assert.ok(dl.includes('Download the installer'), 'the checked download stays');
    await build({ repo, out: dir, release: { ...checked, actions: { state: 'off', account: '"><img src=x>' } }, commit: '0123456789abcdef0123456789abcdef01234567', builtAt: '2026-12-12T08:00:00Z' });
    assert.ok((await readFile(join(dir, 'download.html'), 'utf8')).includes('data-account="this account"'), 'a strange account name is never written into the page');
    await build({ repo, out: dir, release: { ...checked, actions: { state: 'unknown', account: 'x' } }, commit: '0123456789abcdef0123456789abcdef01234567', builtAt: '2026-12-12T08:00:00Z' });
    const plain = await readFile(join(dir, 'download.html'), 'utf8');
    assert.ok(!plain.includes('data-drumroll') && !plain.includes('drumroll.js'), 'no drumroll unless GitHub said Actions is off');
  } finally { await rm(dir, { recursive: true, force: true }); }
});
function same3(r, state, account) { assert.equal(r.state, state); assert.equal(r.account, account); }

test('each roadmap item carries when it was added or ticked, read from git, and the page says when it last changed', async () => {
  const log = '\u000010\n+- [ ] Make the thing\n+- [ ] Other\n\u000020\n-- [ ] Make the thing\n+- [x] Make the thing\n\u000030\n+- [x] Born done\n';
  const T = roadmapTimes(log);
  assert.equal(T.added.get('Make the thing'), 10);
  assert.equal(T.ticked.get('Make the thing'), 20);
  assert.equal(T.ticked.get('Born done'), 30);
  assert.equal(T.ticked.has('Other'), false);
  assert.equal(T.last, 30);
  const html = await page('roadmap.html');
  assert.match(html, /Last updated <time datetime="[^"]+" data-local>\d{4}-\d\d-\d\d \d\d:\d\d E[SD]T<\/time>, Eastern time/);
  const n = (re) => (html.match(re) || []).length;
  assert.equal(n(/class="rwhen"/g), n(/<li class="(?:done)?" data-item/g));
  assert.ok(n(/Ticked <time datetime="[^"]+" data-local>\d{4}-\d\d-\d\d \d\d:\d\d E[SD]T<\/time>/g) > 50);
  const wf = await readFile(join(repo, '.github', 'workflows', 'pages.yml'), 'utf8');
  assert.match(wf, /fetch-depth: 0/);
});
