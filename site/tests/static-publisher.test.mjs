// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { publicUrl, verifyTree } from '../../.github/pages-publish/deploy.mjs';

test('the extra publisher accepts only the project production domain', () => {
  assert.equal(publicUrl('bambu-studio-glass-desktop.pages.dev'), 'https://bambu-studio-glass-desktop.pages.dev/');
  for (const name of ['other.pages.dev', 'bambu-studio-glass-desktop.pages.dev.test', 'example.com', '../project']) {
    assert.throws(() => publicUrl(name));
  }
});

test('the static publisher requires the built commit, documentation, PDF and new screenshot', t => {
  const dir = mkdtempSync(join(tmpdir(), 'glass-publication-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const commit = 'a'.repeat(40);
  writeFileSync(join(dir, 'build.json'), JSON.stringify({ commit }));
  for (const name of ['index.html', 'docs.html', 'docs/hosted-glass.html', 'screens.html', 'features.html',
    'img/prepare-h2c-overview.png', 'bambu-studio-glass-docs-mobile.pdf']) {
    const file = join(dir, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, name);
  }
  assert.equal(verifyTree(dir, commit).checks.length, 8);
  assert.throws(() => verifyTree(dir, 'b'.repeat(40)));
  writeFileSync(join(dir, '_worker.js'), 'unexpected');
  assert.throws(() => verifyTree(dir, commit));
  rmSync(join(dir, '_worker.js'));
  rmSync(join(dir, 'img', 'prepare-h2c-overview.png'));
  assert.throws(() => verifyTree(dir, commit));
});

test('the secondary publication reuses the original archive after the primary deployment', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/pages.yml', import.meta.url), 'utf8');
  const secondary = workflow.slice(workflow.indexOf('  cloudflare:'));
  assert.match(secondary, /needs: \[build, deploy\]/);
  assert.match(secondary, /name: github-pages/);
  assert.match(secondary, /actions\/download-artifact@v4/);
  assert.doesNotMatch(secondary, /node site\/build|pull_request_target/);
  assert.match(secondary, /npm ci .*--ignore-scripts/);
});
