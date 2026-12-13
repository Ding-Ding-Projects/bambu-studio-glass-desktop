// Tests for the instruction mirror: the sanitized copy of private instructions, the leak scan
// before a push, and the wording rules lock worked out in the browser.
// Run with: node --test site/tests/
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { ruleSection as lockSection, sha256 as lockSha } from '../../scripts/wording-lock.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const dist = join(here, '..', 'dist');
await import('../src/mirror-core.js');
const M = globalThis.BSG_MIRROR;

test('the sample mirror keeps every rule, generalizes each detail and leaves the private word list out', () => {
  const r = M.sanitize(M.SAMPLE, M.SAMPLE_WORDS);
  const text = r.lines.map((l) => l.text).join('\n');
  assert.match(r.lines[0].text, /sanitized mirror$/, 'the label stays at the top');
  for (const v of ['workshop-pc-07', 'maker.sample@example.com', 'D:\\work\\bsg', 'x1c-workshop.local', 'tok_SAMPLE_NOT_REAL', 'studio-team-sample', 'lantern', 'pebble', 'teapot']) assert.ok(!text.includes(v), `${v} is gone`);
  for (const p of ['<build machine>', '<maintainer address>', '<project folder>', '<printer host>', '<credential in the secret store>', '<team account>']) assert.ok(text.includes(p), `${p} stands in`);
  assert.ok(text.includes('Plain English in every file, no em dashes.'), 'rules are kept as they are');
  assert.equal(r.omitted, 4, 'the private word list heading and its three lines are left out');
  for (const k of ['machines', 'accounts', 'hosts', 'paths', 'addresses', 'credentials']) assert.equal(r.counts[k], 1, k);
  assert.equal(M.scan([{ name: 'mirror', text }], M.SAMPLE_WORDS).state, 'clear', 'the mirror passes its own scan');
});

test('the leak scan finds each kind of detail and lets public no-reply addresses through', () => {
  const t = 'Host 192.168.4.20 and box.lan\nKey ghp_abcdefghijklmnop1234\nPath /home/alice/work and C:\\Users\\alice\nMail someone@example.org\nCo-Authored-By: A <noreply@anthropic.com>\nOn the bench-pc-3 machine\nUse the lantern';
  const r = M.scan([{ name: 'x', text: t }], ['lantern']);
  assert.equal(r.state, 'blocked');
  for (const k of ['hosts', 'credentials', 'paths', 'addresses', 'machines', 'words']) assert.ok(r.by[k] > 0, k);
  assert.ok(!r.findings.some((f) => /noreply/.test(f.text)), 'the commit trailer address is public');
  assert.equal(M.scan([{ name: 'y', text: 'The bambu-studio-glass-desktop repository, %LOCALAPPDATA%\\BambuStudioGlass and <project folder>.' }], []).state, 'clear', 'names, environment placeholders and placeholders are not details');
});

test('the browser cuts the wording rules section the same way as the lock script', () => {
  const md = readFileSync(join(repo, 'AGENTS.md'), 'utf8');
  const lock = JSON.parse(readFileSync(join(repo, 'wording-rules.lock.json'), 'utf8'));
  const a = M.ruleSection(md, lock.section);
  assert.equal(a, lockSection(md, lock.section));
  assert.equal(createHash('sha256').update(a, 'utf8').digest('hex'), lockSha(a));
  assert.equal(lockSha(a), lock.sha256, 'the lock holds');
});

test('every published instruction file and the recent commit messages pass the scan', () => {
  const files = ['AGENTS.md', 'README.md', 'docs/operations.md', 'CLOSEOUT_PROMPT.md', 'HANDOFF.md'].filter((f) => existsSync(join(repo, f)));
  const r = M.scan(files.map((f) => ({ name: f, text: readFileSync(join(repo, f), 'utf8') })), []);
  assert.deepEqual(r.findings, []);
});

test('the built page shows the sample, both real files, the lock and the scan, and keeps nothing', { skip: !existsSync(join(dist, 'mirror.html')) }, () => {
  const html = readFileSync(join(dist, 'mirror.html'), 'utf8');
  for (const s of ['data-mr-src', 'data-mr-mir', 'data-mr-lock', 'data-mr-run', 'data-mr-sim', 'data-mr-scope', 'data-mr-words', 'data-mr-hl', 'Never published. Invented sample values.']) assert.ok(html.includes(s), s);
  for (const t of ['sample', 'AGENTS.md', 'README.md']) assert.ok(html.includes(`data-value="${t}"`), `target ${t}`);
  const data = JSON.parse(html.match(/<script type="application\/json" id="mr-data">([\s\S]*?)<\/script>/)[1]);
  assert.equal(data.files['AGENTS.md'], readFileSync(join(repo, 'AGENTS.md'), 'utf8').replace(/\r\n/g, '\n'));
  assert.ok(data.commits.length > 0 && data.commits.length <= 50);
  assert.match(data.lock.sha256, /^[0-9a-f]{64}$/);
  assert.equal((html.match(/<li data-item data-kind=/g) || []).length, M.KINDS.length);
  assert.ok(/mirror-core\.js[^"]*"[^>]*><\/script>\s*<script src="[^"]*mirror\.js/.test(html), 'the core loads before the page script');
  const js = readFileSync(join(here, '..', 'src', 'mirror.js'), 'utf8') + readFileSync(join(here, '..', 'src', 'mirror-core.js'), 'utf8');
  assert.ok(!/localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest|sendBeacon/.test(js), 'nothing is kept and nothing is sent');
  assert.ok(!/class="top"/.test(html.slice(html.indexOf('data-mirror'))), 'no clash with the page header class');
});
