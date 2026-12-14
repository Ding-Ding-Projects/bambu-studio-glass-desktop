// SPDX-License-Identifier: AGPL-3.0-only
// Sanitized instruction mirror: the core matches the website's, the sample generalizes every detail
// and leaves the private word list out, a missed detail is found, a mirror with a detail is not saved,
// a repository folder is read for the scan, and the wording rules lock is checked.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { readFolder, readStaged, checkLock, canSave, readSource } = require('../mirror.cjs');

const M = globalThis.BSG_MIRROR;
const strip = (s) => s.split('\n').filter((l) => !l.startsWith('//')).join('\n');

test('the mirror core is the website\'s, apart from its header', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'ui', 'lib', 'mirror-core.js'), 'utf8');
  const site = fs.readFileSync(path.join(__dirname, '..', '..', 'site', 'src', 'mirror-core.js'), 'utf8');
  assert.strictEqual(strip(app), strip(site));
});

test('the sample mirror keeps every rule and generalizes every detail', () => {
  const s = M.sanitize(M.SAMPLE, M.SAMPLE_WORDS);
  const text = s.lines.map((l) => l.text).join('\n');
  for (const k of ['machines', 'accounts', 'hosts', 'paths', 'addresses', 'credentials']) assert.strictEqual(s.counts[k], 1, k);
  assert.strictEqual(s.omitted, 4);
  assert.match(text, /Plain English in every file/);
  assert.doesNotMatch(text, /lantern|workshop-pc-07|x1c-workshop|tok_SAMPLE/);
  assert.strictEqual(M.scan([{ name: 'README.md', text }], M.SAMPLE_WORDS).state, 'clear');
  assert.strictEqual(canSave(text, M.SAMPLE_WORDS), null);
  assert.match(canSave(`${text}\nPrinter host: ${M.MISSED}`, M.SAMPLE_WORDS), /still in the mirror/);
});

test('a repository folder is read for the scan, and the wording rules lock is checked', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-mr-'));
  const md = '# Rules\n\n## Agent conversation vocabulary\nPlain words only.\n\n## Next\nmore\n';
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), md);
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'Printer host: x1c-workshop.local\n');
  fs.mkdirSync(path.join(dir, 'node_modules'));
  fs.writeFileSync(path.join(dir, 'node_modules', 'x.md'), 'workshop-pc-07');
  const r = readFolder(dir);
  assert.deepStrictEqual(r.files.map((f) => f.name).sort(), ['AGENTS.md', 'notes.txt']);
  const s = M.scan(r.files, []);
  assert.strictEqual(s.state, 'blocked');
  assert.strictEqual(s.findings[0].name, 'notes.txt');
  assert.strictEqual(checkLock(dir).state, 'none');
  const sec = M.ruleSection(md, 'Agent conversation vocabulary');
  const sha = crypto.createHash('sha256').update(sec, 'utf8').digest('hex');
  fs.writeFileSync(path.join(dir, 'wording-rules.lock.json'), JSON.stringify({ file: 'AGENTS.md', section: 'Agent conversation vocabulary', sha256: sha, changes: [{ sha256: sha }] }));
  assert.strictEqual(checkLock(dir).state, 'ok');
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), md.replace('Plain words only.', 'Any words.'));
  assert.strictEqual(checkLock(dir).state, 'changed');
  assert.strictEqual(readSource(path.join(dir, 'notes.txt')).name, 'notes.txt');
  assert.throws(() => readStaged(dir), /not a git repository/);
});

test('the mirror page sends nothing over the network', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'ui', 'mirror.js'), 'utf8');
  assert.doesNotMatch(page, /fetch\(|XMLHttpRequest|WebSocket|https?:\/\//);
});
