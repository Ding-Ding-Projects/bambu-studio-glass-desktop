// SPDX-License-Identifier: AGPL-3.0-only
// Publish to a forge, against a small stand-in for the GitHub, GitLab and Forgejo REST calls it makes.
// Nothing here reaches a real forge.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeForge, profileFiles, checkName, checkUpstream } = require('../forge.cjs');

const { standIn, TOKENS } = require('./fixtures/forge-stand-in.cjs');

const fakeStore = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from([...s].reverse().join('')), decryptString: (b) => [...b.toString()].reverse().join('') };
const PROFILES = { project: 'Hinge set', printer: 'Bambu Lab P1S 0.4 nozzle', process: '0.20mm Standard @BBL X1C', changes: { wall_loops: 3, sparse_infill_density: '20%' },
  inks: [{ name: 'Bambu PLA Basic @BBL X1C', colour: '#FF0000' }, { name: 'Bambu PETG HF @BBL X1C', colour: '#00AA00' }, { name: 'Bambu PLA Basic @BBL X1C', colour: '#0000FF' }] };

async function setup(t) {
  const s = standIn();
  await new Promise((r) => s.server.listen(0, '127.0.0.1', r));
  t.after(() => s.server.close());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-forge-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const port = s.server.address().port;
  const forge = makeForge({ dir, safeStorage: fakeStore, apiBase: (a) => `http://127.0.0.1:${port}/${a.kind}`, wait: () => Promise.resolve() });
  return { ...s, dir, forge };
}

test('profiles become Bambu Studio user presets with only the changed values', () => {
  const f = profileFiles(PROFILES);
  const names = f.map((x) => x.path);
  assert.deepStrictEqual(names, ['printers/bambu-lab-p1s-0-4-nozzle.json', 'processes/0-20mm-standard-bbl-x1c.json', 'inks/bambu-pla-basic-bbl-x1c.json', 'inks/bambu-petg-hf-bbl-x1c.json', 'README.md', '.gitattributes']);
  const proc = JSON.parse(f[1].data);
  assert.strictEqual(proc.inherits, '0.20mm Standard @BBL X1C');
  assert.strictEqual(proc.from, 'User');
  assert.strictEqual(proc.wall_loops, '3');
  assert.strictEqual(proc.sparse_infill_density, '20%');
  assert.deepStrictEqual(proc.compatible_printers, ['Bambu Lab P1S 0.4 nozzle']);
  assert.deepStrictEqual(JSON.parse(f[2].data).filament_colour, ['#FF0000']);
  assert.match(f[4].data, /Hinge set: printer and Ink profiles/);
  assert.deepStrictEqual(profileFiles({}), []);
});

test('repository names follow each forge\'s rules', () => {
  assert.strictEqual(checkName('github', 'bsg-printer-profiles'), '');
  assert.match(checkName('github', ''), /name/);
  assert.match(checkName('github', 'a b'), /letters/);
  assert.match(checkName('forgejo', 'x.git'), /\.git/);
  assert.match(checkName('gitlab', 'feed.atom'), /\.atom/);
  assert.match(checkName('gitlab', '-x'), /GitLab names start/);
  assert.deepStrictEqual(checkUpstream('print-commons/glass-profiles'), { owner: 'print-commons', name: 'glass-profiles' });
  assert.deepStrictEqual(checkUpstream('group/sub/repo'), { owner: 'group/sub', name: 'repo' });
  assert.strictEqual(checkUpstream('no-slash'), null);
});

test('signing in seals the token and the page only sees the account', async (t) => {
  const { forge, dir } = await setup(t);
  const v = await forge.add({ kind: 'github', token: TOKENS.github });
  assert.strictEqual(v.added.user, 'maker-one');
  assert.strictEqual(v.added.key, 'bambu-studio-glass/forge/github.com/maker-one');
  assert.deepStrictEqual(v.added.owners.map((o) => o.name), ['maker-one', 'print-lab']);
  assert.ok(v.added.active);
  const everything = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  assert.ok(!everything.includes(TOKENS.github), 'the token is never kept in the clear');
  assert.ok(!JSON.stringify(forge.list()).includes(TOKENS.github), 'the list never carries a token');
  await assert.rejects(forge.add({ kind: 'gitlab', token: 'wrong' }), /did not accept the token/);
  assert.strictEqual(forge.list().accounts.length, 1);
  await assert.rejects(forge.add({ kind: 'forgejo', host: 'evil.example/path', token: 'x' }), /server as its name/);
  await assert.rejects(forge.add({ kind: 'github', host: 'example.org', token: 'x' }), /github\.com/);
  const noStore = makeForge({ dir, safeStorage: { isEncryptionAvailable: () => false } });
  await assert.rejects(noStore.add({ kind: 'github', token: TOKENS.github }), /no key store/);
});

test('Copy and push on GitHub makes a private repository and pushes the profiles', async (t) => {
  const { forge, repos } = await setup(t);
  const a = (await forge.add({ kind: 'github', token: TOKENS.github })).added;
  assert.deepStrictEqual(await forge.check({ account: a.id, owner: 'maker-one', name: 'bsg-printer-profiles' }), { bad: '', taken: false });
  const steps = [];
  const files = profileFiles(PROFILES);
  const r = await forge.publish({ account: a.id, owner: 'maker-one', name: 'bsg-printer-profiles', visibility: 'private', route: 'copy', files }, (i, text) => steps.push([i, text]));
  assert.strictEqual(r.route, 'copy');
  assert.match(r.reason, /Copy and push was picked/);
  assert.deepStrictEqual(steps.map((s) => s[1]), ['Token read from the key store', 'Repository created on github.com', '6 files pushed', 'Route recorded in the publish history']);
  const rep = repos.get('github:maker-one/bsg-printer-profiles');
  assert.ok(rep.private);
  for (const f of files) assert.strictEqual(rep.files.get(f.path).data, f.data);
  assert.ok(rep.files.has('README.md'));
  assert.strictEqual(r.url, 'https://github.test/maker-one/bsg-printer-profiles');
  assert.ok(forge.published(r.url));
  assert.ok(!forge.published('https://example.org/elsewhere'));
  assert.strictEqual(forge.list().history.length, 1);
  assert.deepStrictEqual(await forge.check({ account: a.id, owner: 'maker-one', name: 'bsg-printer-profiles' }), { bad: '', taken: true });
  await assert.rejects(forge.publish({ account: a.id, owner: 'maker-one', name: 'bsg-printer-profiles', visibility: 'private', route: 'copy', files }), /already exists.*nothing is overwritten/);
  await assert.rejects(forge.publish({ account: a.id, owner: 'someone-else', name: 'x', visibility: 'private', route: 'copy', files }), /cannot publish into someone-else/);
  await assert.rejects(forge.publish({ account: a.id, owner: 'maker-one', name: 'y', visibility: 'private', route: 'copy', files: [{ path: '../x', data: 'x' }] }), /no profiles/);
});

test('Fork on GitHub forks into an organisation and pushes on top; a private fork of a public source is refused', async (t) => {
  const { forge, repos, make } = await setup(t);
  make('github', 'print-commons', 'glass-profiles', { priv: false, files: { 'README.md': 'upstream\n', 'inks/old.json': '{}\n' } });
  const a = (await forge.add({ kind: 'github', token: TOKENS.github })).added;
  const files = profileFiles(PROFILES);
  await assert.rejects(forge.publish({ account: a.id, owner: 'print-lab', name: 'glass-profiles', visibility: 'private', route: 'fork', upstream: 'print-commons/glass-profiles', files }), /stays public/);
  await assert.rejects(forge.publish({ account: a.id, owner: 'print-lab', name: 'glass-profiles', visibility: 'public', route: 'fork', upstream: 'nobody/none', files }), /is not on github\.com/);
  const r = await forge.publish({ account: a.id, owner: 'print-lab', name: 'glass-profiles', visibility: 'public', route: 'fork', upstream: 'print-commons/glass-profiles', files });
  assert.strictEqual(r.route, 'fork');
  assert.strictEqual(r.upstream, 'print-commons/glass-profiles');
  const rep = repos.get('github:print-lab/glass-profiles');
  assert.strictEqual(rep.files.get('inks/old.json').data, '{}\n', 'the upstream files stay');
  assert.strictEqual(rep.files.get('README.md').data, files.find((f) => f.path === 'README.md').data, 'the profiles go on top');
});

test('GitLab makes the project in a group and commits the files', async (t) => {
  const { forge, repos, seen } = await setup(t);
  const a = (await forge.add({ kind: 'gitlab', token: TOKENS.gitlab })).added;
  assert.deepStrictEqual(a.owners.map((o) => o.name), ['workshop-two', 'bench-group']);
  const files = profileFiles(PROFILES);
  const r = await forge.publish({ account: a.id, owner: 'bench-group', name: 'ink-profiles', visibility: 'public', route: 'copy', files });
  assert.strictEqual(r.host, 'gitlab.com');
  const made = seen.find((s) => s.kind === 'gitlab' && s.method === 'POST' && s.p === '/projects');
  assert.strictEqual(made.body.namespace_id, 7);
  assert.strictEqual(made.body.visibility, 'public');
  const rep = repos.get('gitlab:bench-group/ink-profiles');
  assert.strictEqual(rep.files.size, files.length);
  assert.strictEqual(rep.commits, 1);
});

test('Forgejo forks, then updates the files that are already there and adds the rest', async (t) => {
  const { forge, repos, make } = await setup(t);
  make('forgejo', 'print-commons', 'glass-profiles', { priv: false, files: { 'README.md': 'upstream\n', '.gitattributes': '* text\n' } });
  const a = (await forge.add({ kind: 'forgejo', host: 'codeberg.org', token: TOKENS.forgejo })).added;
  const files = profileFiles(PROFILES);
  const r = await forge.publish({ account: a.id, owner: 'studio-three', name: 'my-profiles', visibility: 'public', route: 'fork', upstream: 'print-commons/glass-profiles', files });
  assert.strictEqual(r.route, 'fork');
  const rep = repos.get('forgejo:studio-three/my-profiles');
  assert.strictEqual(rep.files.get('.gitattributes').data, '*.json text eol=lf\n');
  assert.strictEqual(rep.files.size, files.length);
  const copy = await forge.publish({ account: a.id, owner: 'studio-three', name: 'more', visibility: 'private', route: 'copy', files });
  assert.strictEqual(copy.route, 'copy');
  assert.ok(repos.get('forgejo:studio-three/more').private);
});

test('signing out removes the token, and accounts switch and refresh', async (t) => {
  const { forge, dir } = await setup(t);
  const gh = (await forge.add({ kind: 'github', token: TOKENS.github })).added;
  const gl = (await forge.add({ kind: 'gitlab', token: TOKENS.gitlab })).added;
  assert.strictEqual(forge.list().accounts.filter((x) => x.active).length, 1);
  forge.setActive(gl.id);
  assert.ok(forge.list().accounts.find((x) => x.id === gl.id).active);
  const r = await forge.refresh();
  assert.deepStrictEqual(r.failed, []);
  forge.signOut(gl.id);
  assert.ok(forge.list().accounts.find((x) => x.id === gh.id).active, 'the other account becomes active');
  const keys = JSON.parse(fs.readFileSync(path.join(dir, 'tokens.json'), 'utf8'));
  assert.deepStrictEqual(Object.keys(keys), ['bambu-studio-glass/forge/github.com/maker-one']);
  assert.throws(() => forge.signOut(gl.id), /already signed out/);
});
