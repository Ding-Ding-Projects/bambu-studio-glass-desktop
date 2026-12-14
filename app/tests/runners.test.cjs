// SPDX-License-Identifier: AGPL-3.0-only
// Choosing a build machine: the core matches the website's, the choice follows the inventory, a
// pull_request on a public repository never lands on a self-hosted runner, and only the page's own
// workflow file can be saved.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const R = require('../ui/lib/runners-core.js');
const { readRunners, isWorkflow } = require('../runners.cjs');

const strip = (s) => s.split('\n').filter((l) => !l.startsWith('//')).join('\n');

test('the runner core is the website\'s, apart from its header', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'ui', 'lib', 'runners-core.js'), 'utf8');
  const site = fs.readFileSync(path.join(__dirname, '..', '..', 'site', 'src', 'runners-core.js'), 'utf8');
  assert.strictEqual(strip(app), strip(site));
});

test('a free runner with every label is chosen, and the hosted image otherwise', () => {
  const list = R.parse(R.SAMPLE);
  assert.strictEqual(R.decide(list, 'push', 'build-installer').runner.name, 'workshop-win-01');
  const down = list.map((r) => (r.name === 'workshop-win-01' ? { ...r, online: false } : r));
  const d = R.decide(down, 'push', 'build-installer');
  assert.strictEqual(d.where, 'hosted');
  assert.match(d.reason, /2 offline/);
});

test('a pull_request on a public repository goes to the hosted image', () => {
  const d = R.decide(R.parse(R.SAMPLE), 'pull_request', 'package');
  assert.strictEqual(d.where, 'hosted');
  assert.ok(d.rules.find((r) => r.id === 'pr').warn);
  assert.strictEqual(R.decide(R.parse(R.SAMPLE), 'pull_request', 'package', { publicRepo: false }).where, 'self');
});

test('a saved runner list is read and checked, and only the page\'s workflow can be saved', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-rn-'));
  fs.writeFileSync(path.join(dir, 'runners.json'), JSON.stringify(R.SAMPLE));
  assert.strictEqual(R.parse(readRunners(path.join(dir, 'runners.json')).text).length, 4);
  fs.writeFileSync(path.join(dir, 'bad.json'), '{"nope":1}');
  assert.throws(() => readRunners(path.join(dir, 'bad.json')), /No runners list/);
  assert.ok(isWorkflow(R.workflow('package')));
  assert.ok(!isWorkflow('name: something else\n'));
});

test('the page is wired in and never calls GitHub', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'ui', 'runners.js'), 'utf8');
  assert.ok(!/fetch\(|XMLHttpRequest|WebSocket|sendBeacon|child_process/.test(page));
  const html = fs.readFileSync(path.join(__dirname, '..', 'ui', 'index.html'), 'utf8');
  assert.match(html, /id="ws-runners"/);
  assert.ok(html.indexOf('lib/runners-core.js') < html.indexOf('runners.js"></script>\n'.replace('\n', '')) || html.includes('<script src="lib/runners-core.js"></script>\n  <script src="runners.js">'));
});
