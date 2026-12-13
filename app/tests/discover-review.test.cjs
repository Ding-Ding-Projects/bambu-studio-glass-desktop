// The dialog is exercised with a synthetic profile. No account service runs.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../ui/cloud.js'), 'utf8');

async function launch({ declined = false, hosted = false, language = 'en' } = {}) {
  const nodes = new Map(), writes = [];
  const document = { getElementById: id => nodes.get(id) };
  function el(tag, props = {}, ...children) {
    const node = {
      tag, ...props, children, dataset: {}, listeners: {},
      focus() { document.activeElement = this; },
      addEventListener(name, action) { this.listeners[name] = action; },
      remove() { nodes.delete(this.id); },
      before(child) { nodes.set(child.id, child); },
      classList: { add() {}, remove() {} }
    };
    return node;
  }
  for (const id of ['terms', 'terms-decline', 'terms-accept', 'btn-cloud', 'btn-cloud-label', 'cloud-state']) nodes.set(id, el('button', { id }));
  const terms = nodes.get('terms');
  const firstLink = el('a');
  terms.hidden = true;
  terms.querySelectorAll = () => [firstLink, nodes.get('terms-review-close'), nodes.get('terms-decline'), nodes.get('terms-accept')].filter(Boolean);
  const trigger = document.activeElement = el('button');
  const st = Object.freeze({ termsAccepted: false, termsDeclined: declined, available: !hosted });
  const cloud = {
    state: async () => st, acceptTerms: () => writes.push('accept'), declineTerms: () => writes.push('decline'),
    onAccount() {}, onError() {}, onPlugin() {}
  };
  const bsgUi = { wording: { mode: () => language } };
  const window = { bsg: { cloud, hosted }, bsgUi, Kit: { el, icon: () => el('svg') } };
  vm.runInNewContext(source, { document, window });
  await bsgUi.cloud.ready;
  const key = (key, shiftKey = false) => {
    let prevented = false;
    terms.listeners.keydown({ key, shiftKey, preventDefault() { prevented = true; }, stopPropagation() {} });
    return prevented;
  };
  return { nodes, document, trigger, firstLink, key, terms, writes, ui: bsgUi.cloud };
}

test('Close and Escape preserve the unanswered and local-only choices and restore focus', async () => {
  for (const declined of [false, true]) {
    const view = await launch({ declined, language: 'yue' });
    const { document, nodes, terms, key, ui } = view;
    ui.reviewTerms();
    const close = nodes.get('terms-review-close');
    assert.equal(terms.hidden, false);
    assert.equal(document.activeElement, close);
    assert.equal(close.children.at(-1), '保持原設定並關閉');
    view.firstLink.focus();
    assert.equal(key('Tab', true), true);
    assert.equal(document.activeElement, nodes.get('terms-accept'));
    assert.equal(key('Tab'), true);
    assert.equal(document.activeElement, view.firstLink);
    assert.equal(key('Escape'), true);
    assert.equal(document.activeElement, view.trigger);
    assert.equal(terms.hidden, true);
    assert.equal(nodes.has('terms-review-close'), false);
    ui.reviewTerms();
    nodes.get('terms-review-close').onclick();
    assert.equal(document.activeElement, view.trigger);
    assert.equal(terms.hidden, true);
    assert.equal(ui.state().termsDeclined, declined);
    assert.deepEqual(view.writes, []);
  }
});

test('the standard flow keeps its own focus and hosted mode cannot open the desktop review', async () => {
  const native = await launch();
  native.ui.showTerms();
  assert.equal(native.document.activeElement, native.nodes.get('terms-decline'));
  assert.equal(native.nodes.has('terms-review-close'), false);
  assert.equal(native.key('Escape'), false);
  assert.equal(native.terms.hidden, false);
  const hosted = await launch({ hosted: true });
  hosted.ui.reviewTerms();
  assert.equal(hosted.terms.hidden, true);
  assert.equal(hosted.nodes.has('terms-review-close'), false);
  assert.deepEqual(hosted.writes, []);
});
