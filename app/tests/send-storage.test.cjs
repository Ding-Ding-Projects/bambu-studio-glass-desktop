// Offline Send print with the real dialog callbacks and a synthetic local peer.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const rules = require('../ui/lib/sendprint.js');
const source = fs.readFileSync(path.join(__dirname, '../ui/sendprint.js'), 'utf8');
const device = { id: 'one', serial: 'one', name: 'Bench', host: '192.0.2.1' };
const ignore = () => {};
const unreachable = () => { throw Error('Internal storage detail'); };

async function fixture(replies, connected = true, sendResult = () => ({ ok: true, name: 'bench' })) {
  const nodes = {}, alerts = [], sent = [], opens = [];
  let output;
  function el(tag, props = {}, ...children) {
    const n = { ...props, isConnected: true, textContent: props.text, children, events: {},
      classList: { add: ignore, toggle: ignore }, style: { setProperty: ignore },
      focus: ignore, setAttribute: ignore, querySelector: () => el('span'),
      append: ignore, replaceChildren: ignore, addEventListener(key, fn) { this.events[key] = fn; } };
    if (props.id) nodes[props.id] = n;
    if (props.class === 'g-sp-banner-txt') output = children[0];
    return n;
  }
  const Kit = { el, icon: ignore, celebrate: ignore, enhance: ignore, search: () => ({ el: el('div') }),
    dialog({ body }) { body(ignore, el('section')); return Promise.resolve(); } };
  const printers = {
    list() { const x = replies.shift(); return typeof x === 'function' ? x() : x; },
    send(id, file, opts) { sent.push({ id, file, opts }); return sendResult(); },
  };
  const ui = { gcodePath: ignore, problems: { resolve: ignore }, toast: (...args) => alerts.push(args),
    showWorkspace: (id) => opens.push(id), device: { isConnected: () => connected,
      async connect() { connected = true; return true; } } };
  const window = { bsg: { printers }, bsgUi: ui, BsgSend: rules, Kit, addEventListener: ignore, removeEventListener: ignore };
  vm.runInNewContext(source, { window, document: { createElementNS: () => el('svg'),
    addEventListener: ignore, removeEventListener: ignore }, setTimeout: (fn) => fn(), setInterval: () => 0, clearInterval: ignore });
  await ui.sendPrint.open({ path: 'cube.gcode' });
  return { alerts, opens, sent, nodes, output, click: () => nodes['sp-send'].events.click() };
}

test('empty storage opens Quick add, unavailable storage keeps Send stopped without disclosing details', async () => {
  const blank = await fixture([[]]);
  assert.equal(blank.nodes['sp-send'].disabled, true);
  assert.equal(blank.nodes['sp-add-printer'].disabled, false);
  for (const reply of [unreachable, null, {}, [null], [{ id: 'one' }], [device, device]]) {
    const f = await fixture([reply]);
    // The window stays open with Send stopped and Refresh printers offered; nothing about storage leaks.
    assert.equal(f.nodes['sp-send'].disabled, true);
    assert.equal(f.nodes['sp-add-printer'].disabled, true);
    assert.equal(f.nodes['sp-refresh'].hidden, false);
    assert.match(f.output.textContent, /Cannot read saved printers/);
    assert.doesNotMatch(f.output.textContent, /Internal storage detail/);
    assert.equal(f.alerts.length, 0);
  }
});

test('a disappearing, replaced or busy target stops Send while retaining the draft', async () => {
  for (const reply of [[], [{ ...device, host: '192.0.2.2' }], [{ ...device, serial: 'changed' }],
    [{ ...device, status: { state: 'RUNNING' } }], unreachable]) {
    const f = await fixture([[device], reply]);
    const input = f.nodes['sp-job'];
    input.value = 'Draft job';
    input.events.input();
    await f.click();
    assert.equal(f.sent.length, 0);
    assert.equal(input.value, 'Draft job');
    assert.match(f.output.textContent, /changed|printing|Cannot read/);
  }
});

test('both connection refreshes fail closed and a fresh explicit retry can succeed', async () => {
  for (const sequence of [[unreachable], [[device], unreachable]]) {
    const f = await fixture([[device], [device], ...sequence, [device], [device]], false);
    await f.click();
    assert.equal(f.sent.length, 0);
    assert.equal(f.nodes['sp-send'].disabled, true);
    // Refresh printers reads the list again before Send is offered.
    await f.nodes['sp-refresh'].onclick();
    assert.equal(f.nodes['sp-send'].disabled, false);
    await f.click();
    assert.equal(f.sent.length, 1);
    assert.equal(f.sent[0].id, device.id);
  }
});

test('unknown upload outcome prompts device inspection and never retries on its own', async () => {
  const f = await fixture([[device], [device]], true, unreachable);
  await f.click();
  assert.equal(f.sent.length, 1);
  assert.match(f.output.textContent, /Upload status unknown/);
  assert.doesNotMatch(f.output.textContent, /Internal storage detail/);
});
