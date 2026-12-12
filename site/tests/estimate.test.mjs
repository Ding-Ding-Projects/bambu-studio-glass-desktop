// The estimate of how long a person would take, on release cards and in release notes.
// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { humanTime, METHOD, personHours } from '../estimate.mjs';
import { countChanged } from '../lines.mjs';
import { releaseLines } from '../../scripts/release-lines.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');

test('basic COCOMO, organic mode, in working hours', () => {
  assert.equal(personHours(0), 0);
  assert.equal(personHours(-5), 0);
  assert.equal(personHours('many'), 0);
  assert.ok(Math.abs(personHours(1000) - 2.4 * 152) < 1e-9, 'a thousand lines is 2.4 person-months');
  assert.ok(Math.abs(personHours(10000) - 2.4 * Math.pow(10, 1.05) * 152) < 1e-6);
  assert.ok(personHours(20000) > 2 * personHours(10000), 'effort grows a little faster than size');
  assert.match(METHOD, /COCOMO/);
});

test('the time reads in hours, days, weeks, months or years', () => {
  assert.equal(humanTime(0), 'no time');
  assert.equal(humanTime(0.5), 'under an hour');
  assert.equal(humanTime(3), 'about 3 working hours');
  assert.equal(humanTime(8), 'about 1 working day');
  assert.equal(humanTime(36), 'about 4.5 working days');
  assert.equal(humanTime(120), 'about 3 working weeks');
  assert.equal(humanTime(152 * 7.5), 'about 7.5 person-months');
  assert.equal(humanTime(152 * 30), 'about 2.5 person-years');
  assert.equal(humanTime(152 * 12 * 18), 'about 18 person-years');
});

test('changed lines count code only, added and taken away', () => {
  const c = countChanged('10\t4\tapp/a.js\n3\t3\tREADME.md\n-\t-\tdocs/p.png\n2\t0\tengine/x.cpp\n5\t5\tdesign/b.html\n');
  assert.deepEqual(c, { changed: 16, files: 2 });
});

test('the release notes lines name the count, the change and the method', () => {
  const head = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const prev = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD~3'], { encoding: 'utf8' }).trim();
  const lines = releaseLines(repo, head, 'v0.0.0-test', prev);
  assert.match(lines[0], /^Lines of code: [\d,]+ at this commit \(JavaScript [\d,]+/);
  assert.ok(lines.some((l) => /^Changed since v0\.0\.0-test: [\d,]+ lines of code added or taken away, in [\d,]+ files\.$/.test(l)));
  assert.ok(lines.some((l) => /^Estimate: a person would take about .+ to write this code from scratch, and .+ for the changes since v0\.0\.0-test\. .*COCOMO/.test(l)));
  assert.deepEqual(releaseLines(repo, 'not-a-commit'), [], 'nothing when git cannot count');
  assert.equal(releaseLines(repo, head).filter((l) => l.startsWith('Changed since')).length, 0, 'no change line without a previous release');
});

test('the publishing script adds the lines to the notes and never fails the release for them', () => {
  const ps = readFileSync(join(repo, '.github', 'scripts', 'publish-release.ps1'), 'utf8');
  assert.match(ps, /node scripts\/release-lines\.mjs \$sha/);
  assert.match(ps, /catch \{ Write-Host "Line counts unavailable/);
  assert.match(ps, /if \(\$linesText\.Count\) \{ \$n \+= \$linesText/);
  assert.ok(!/'',\s*\)/.test(ps), 'no comma before a closing bracket');
});

test('release cards show the estimate beside the line count', { skip: !existsSync(join(here, '..', 'dist', 'changes.html')) }, () => {
  const page = readFileSync(join(here, '..', 'dist', 'changes.html'), 'utf8');
  if (!page.includes('data-lines')) return;
  assert.match(page, /<p class="estimate" data-estimate data-hours="\d+">.*A person would take about [^<]+ to write this code from scratch/);
  assert.match(page, /basic COCOMO, organic mode/);
});
