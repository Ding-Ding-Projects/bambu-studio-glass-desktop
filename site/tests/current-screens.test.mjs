// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = file => readFileSync(new URL('../../' + file, import.meta.url));
const photos = JSON.parse(read('docs/capture-inventory.json')).records;
const gallery = JSON.parse(read('site/src/screens.json'));
const readme = read('README.md').toString();
const required = [
  'prepare-h2c-overview', 'prepare-compact-tools', 'prepare-phone-tools',
  'send-super-express', 'send-quick-add', 'discover-offline', 'preview-native-cube'
];

function verify(records, article, group = required) {
  const visible = article.replace(/<!--[\s\S]*?-->/g, '');
  const source = new Set(), build = new Set();
  for (const id of group) {
    const matches = records.filter(r => r.id === id && r.active === true);
    assert.equal(matches.length, 1, id);
    const r = matches[0], file = id + '.png';
    const entries = gallery.captures.filter(c => c.file === file);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].source, r.sourceCommit);
    assert.equal(r.path, 'docs/screenshots/' + file);
    assert.equal(r.inspectionStatus, 'inspected');
    assert.ok(r.alt && r.alt === entries[0].alt);
    assert.equal(visible.split('![' + r.alt + '](' + r.path + ')').length, 2, id);
    assert.match(r.sourceCommit, /^[a-f0-9]{40}$/);
    for (const hash of [r.artifactSha256, r.applicationArchiveSha256, r.interactionReceiptSha256]) assert.match(hash, /^[a-f0-9]{64}$/);
    source.add(r.sourceCommit);
    build.add(r.artifactSha256);
    const bytes = read(r.path);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), r.captureSha256);
    assert.equal(bytes.readUInt32BE(16), r.viewportWidth * r.scale);
    assert.equal(bytes.readUInt32BE(20), r.viewportHeight * r.scale);
  }
  assert.equal(source.size, 1);
  assert.equal(build.size, 1);
  assert.equal(gallery.lead, required[0] + '.png');
}

test('the current workspace, review and send views have inspected and linked source records', () => {
  verify(photos, readme);
});

test('the hosted transfer example has its own verified desktop build and 100-layer picture', () => {
  const group = ['preview-h2c-100'];
  verify(photos, readme, group);
  assert.throws(() => verify(photos.filter(r => r.id !== group[0]), readme, group));
  assert.throws(() => verify(photos.map(r => r.id === group[0] ? { ...r, captureSha256: '0'.repeat(64) } : r), readme, group));
});

test('a similar name, hidden image or changed digest cannot stand in for a required view', () => {
  const photo = photos.find(r => r.id === 'prepare-h2c-overview');
  const link = '![' + photo.alt + '](' + photo.path + ')';
  assert.throws(() => verify(photos.map(r => r === photo ? { ...r, id: r.id + '-old' } : r), readme));
  assert.throws(() => verify(photos, readme.replace(link, '<!-- ' + link + ' -->')));
  assert.throws(() => verify(photos.map(r => r === photo ? { ...r, captureSha256: '0'.repeat(64) } : r), readme));
});
