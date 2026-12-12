// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { targetOf, entriesFor, review, create } = require('../ui/approved-devices.js');

test('only literal private IPv4 destinations can be reviewed', () => {
  for (const addr of ['10.0.0.1', '172.16.0.1', '172.31.255.254', '192.168.1.25']) {
    assert.equal(targetOf('printer', addr), addr);
    assert.equal(targetOf('monitor', 'https://' + addr), 'https://' + addr + ':443');
    assert.equal(targetOf('monitor', 'https://' + addr + ':8443/'), 'https://' + addr + ':8443');
  }
  for (const addr of ['localhost', '127.0.0.1', '169.254.8.2', '0.0.0.0', '8.8.8.8', '172.15.1.2', '172.32.1.2',
    '192.168.1.0', '192.168.1.255', '10.1.256.1', '10.1.1.01', '10.1.1.*', '10.1.1.1/24', '10.1.1.1:80',
    '10.1.1', '0x0a000001', '167772161', '::1', '192.168.1.1\n192.168.1.2']) {
    assert.equal(targetOf('printer', addr), null, addr);
  }
  for (const invalid of ['http://10.1.2.3:1234', 'https://10.1.2.3/path', 'https://10.1.2.3:443?query',
    'https://10.1.2.3:443/#part', 'https://example.org', 'https://*.local', 'https://name@10.1.2.3',
    'https://127.0.0.1', 'https://10.1.2.3:0', 'https://10.1.2.3:65536', 'https://10.1.2.3:00080']) {
    assert.equal(targetOf('monitor', invalid), null, invalid);
  }
  assert.equal(targetOf('unlisted', '10.1.1.1'), null);
});

test('review freezes the displayed target, protects managed entries and rejects duplicates', () => {
  const address = '192.168.1.100';
  const url = 'https://10.10.1.9';
  const rows = entriesFor({ ok: true, printers: [{ address, managed: true }, { address: '10.1.1.1' }], monitors: [{ url, managed: false }] });
  assert.equal(review(rows, 'remove', 'printer', address), null);
  assert.equal(review(rows, 'remove', 'printer', '10.1.1.1'), null);
  assert.equal(review(rows, 'remove', 'printer', '10.1.1.2'), null);
  assert.equal(review(rows, 'save', 'monitor', url + ':443/'), null);
  assert.equal(review(rows, 'replace', 'monitor', url), null);
  assert.deepEqual(review(rows, 'remove', 'monitor', url), { kind: 'monitor', target: url + ':443', action: 'remove' });
  const change = review(rows, 'save', 'printer', '10.1.1.9');
  assert.ok(Object.isFrozen(change));
  assert.equal(change.target, '10.1.1.9');
  assert.equal(entriesFor({ ok: false, printers: [], monitors: [] }), null);
  assert.equal(entriesFor({ printers: [{ address: '*' }], monitors: [] }), null);
  assert.equal(entriesFor({ printers: [] }), null);
});

test('the desktop does not mount hosted controls and all approval actions have Cantonese wording', () => {
  assert.equal(create({ bsg: {} }), null);
  assert.equal(create({ bsg: { hosted: false, targets: {} } }), null);
  const words = require('../ui/i18n/yue-HK.json').strings;
  for (const label of ['Approved devices', 'Confirm approval', 'Confirm removal', 'Review address', 'Managed by operator',
    'This host does not support device approvals.', 'As owner, I confirm this change for the exact address shown.']) {
    assert.match(words[label], /[㐀-鿿]/);
  }
});
