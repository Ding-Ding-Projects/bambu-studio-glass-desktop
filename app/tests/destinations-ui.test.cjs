'use strict';
// The window's side of slice destinations: the wording in ui/lib/destinations.js and the
// wiring of the Where to slice chip, Slice places and the failure card.
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const D = require('../ui/lib/destinations.js');
const { KINDS } = require('../destinations/job.cjs');

const ui = (f) => fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8');

test('every kind the main process knows has a form, an icon and words', () => {
  for (const kind of Object.keys(KINDS)) {
    assert.ok(D.KINDS[kind], kind);
    assert.ok(D.ORDER.includes(kind), kind);
    if (kind !== 'local') assert.ok(D.NEEDS[kind], kind);
  }
});

test('a place counts as ready only when what it needs is filled in', () => {
  assert.equal(D.filledIn({ kind: 'local' }), true);
  assert.equal(D.filledIn({ kind: 'docker-ssh', settings: { host: 'nas', user: 'me' }, secrets: [] }), true);
  assert.equal(D.filledIn({ kind: 'docker-ssh', settings: { host: 'nas' }, secrets: [] }), false);
  assert.equal(D.filledIn({ kind: 'docker-service', settings: { url: 'http://x:1' }, secrets: [] }), false);
  assert.equal(D.filledIn({ kind: 'docker-service', settings: { url: 'http://x:1' }, secrets: ['key'] }), true);
  assert.equal(D.filledIn({ kind: 'github-actions', settings: { repo: 'bsg-slicing' }, secrets: [] }), false);
  assert.equal(D.filledIn({ kind: 'github-actions', settings: { repo: 'r', owner: 'o' }, secrets: ['key'] }), true);
});

test('settings to save leave out empty fields, keep numbers as numbers and never invent a secret', () => {
  assert.deepEqual(D.settingsFrom('docker-ssh', { host: ' nas ', user: 'me', port: '2222', keyFile: '', image: '' }), { host: 'nas', user: 'me', port: 2222 });
  assert.deepEqual(D.settingsFrom('docker-service', { url: 'http://x:1', key: '' }), { url: 'http://x:1' });
  assert.deepEqual(D.settingsFrom('docker-service', { url: 'http://x:1', key: 'abc' }), { url: 'http://x:1', key: 'abc' });
});

test('the remote steps follow the phases the routes report', () => {
  assert.deepEqual(D.REMOTE_STEPS.map((s) => s.id), ['send', 'slice', 'download']);
  assert.equal(D.remoteStepIndex('download'), 2);
  assert.equal(D.remoteStepIndex('anything else'), 0);
  assert.equal(D.sliceLabel({ kind: 'local' }), 'Slice this plate');
  assert.equal(D.sliceLabel({ kind: 'aws', label: 'Print farm' }), 'Slice on Print farm');
});

test('a failure says where and offers the way on', () => {
  const v = D.failureView({ ok: false, code: 'unreachable', error: 'Ssh is not installed on this computer.', destination: { kind: 'docker-ssh', label: 'Studio NAS' }, stepLabel: 'Sending the model', canRetry: true, canFallBack: true });
  assert.equal(v.title, 'Studio NAS could not slice plate 1');
  assert.equal(v.text, 'ssh is not installed on this computer.');
  assert.equal(v.retry, true);
  assert.equal(v.fallBack, true);
  assert.equal(v.drumroll, false);
  const s = D.failureView({ ok: false, code: 'not-signed-in', error: 'Sign in again.', destination: { kind: 'github-actions', label: 'GitHub Actions' }, needsSignIn: true, canRetry: false });
  assert.equal(s.setUp, true);
  assert.equal(s.retry, false);
});

test('Actions turned off plays the drumroll and names only the account or repository', () => {
  const v = D.failureView({ ok: false, code: 'actions-disabled', error: 'x', destination: { kind: 'github-actions', label: 'GitHub Actions' }, disabled: { kind: 'organization', name: 'octo-org' } });
  assert.equal(v.drumroll, true);
  assert.equal(v.name, 'octo-org');
  assert.match(v.text, /organization octo-org/);
  assert.match(D.disabledWords({ kind: 'repository', name: 'a/b' }).line, /repository a\/b/);
  // Any other HTTP 422 stays an ordinary failure.
  assert.equal(D.failureView({ ok: false, code: 'failed', error: 'HTTP 422', destination: { kind: 'github-actions', label: 'GitHub Actions' } }).drumroll, false);
});

test('a slice that fell back to this computer says so', () => {
  assert.equal(D.fellBackLine({ destination: { label: 'AWS' }, error: 'It timed out.' }), 'AWS could not slice it (It timed out), so this computer sliced it instead.');
  assert.equal(D.fellBackLine(null), '');
});

test('the window wires the chip, Slice places and the failure card', () => {
  const html = ui('index.html');
  for (const id of ['btn-slice-where', 'slice-where-label', 'slice-fail', 'slice-cancel-row', 'btn-slice-cancel']) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.ok(html.indexOf('lib/destinations.js') < html.indexOf('preparepanel.js'));
  assert.ok(html.indexOf('src="destinations.js"') < html.indexOf('src="app.js"'));
  const js = ui('destinations.js');
  for (const call of ['api.list()', 'api.select(', 'api.save(', 'api.remove(', 'api.check(', 'api.signIn(', 'api.setUp(', 'api.options(', 'api.cancel()']) assert.ok(js.includes(call), call);
  assert.match(js, /confirmTwoKey\(\{ title: `Remove /);
  assert.match(ui('app.js'), /ui\.destinations\.showFailure\(res\)/);
  assert.match(ui('app.js'), /opts\.destination = 'local'/);
});
