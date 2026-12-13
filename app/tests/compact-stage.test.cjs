// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = (file) => fs.readFileSync(path.join(__dirname, '../ui', file), 'utf8');

function workspace() {
  const elements = new Map();
  const document = { getElementById: (id) => elements.get(id) };
  function el(tag, props = {}, ...children) {
    const classes = new Set((props.class || '').split(' '));
    const node = {
      tag, ...props, dataset: {}, children, clientWidth: 1320, clientHeight: 710, tabIndex: 0,
      addEventListener(event, callback) { this[event] = callback; },
      classList: {
        toggle(key, on) { if (on) classes.add(key); else classes.delete(key); },
        contains: key => classes.has(key), add: key => classes.add(key), remove: key => classes.delete(key),
      },
      prepend(child) { this.children.unshift(child); },
      append(child) { this.children.push(child); },
      after(child) { this.next = child; },
      querySelector(query) { return this.children.find((item) => item.classList.contains(query.slice(1))); },
      querySelectorAll() { return this.children; },
      setAttribute(key, value) { this[key] = value; },
      removeAttribute(key) { delete this[key]; },
      focus() { document.activeElement = this; },
      contains(item) { return this.children.includes(item); },
      getClientRects: () => [{}],
    };
    if (props.id) elements.set(props.id, node);
    return node;
  }
  for (const id of ['ws-prepare', 'ws-preview', 'prepare-stage', 'preview-stage', 'tools-3d', 'scene',
    'prep-objects', 'prep-settings', 'legend', 'pv-totals', 'btn-open-gcode']) el('div', { id });
  class Observer {
    constructor(update) { this.update = update; }
    observe(panel) { panel.resize = this.update; }
  }
  const window = { Kit: { el, icon: () => el('svg') }, bsgUi: {} };
  vm.runInNewContext(read('compact-stage.js'), { window, document, ResizeObserver: Observer, MutationObserver: Observer });
  return { get: document.getElementById, document, el };
}

test('each pane responds to its own measured width and restores the original controls on widening', () => {
  const { get } = workspace();
  const prepare = get('ws-prepare'), preview = get('ws-preview');
  get('prep-settings').scrollTop = 77;
  for (const width of [980, 360, 320]) {
    prepare.clientWidth = width;
    prepare.resize();
    assert.equal(get('scene').dataset.stageLayout, width < 630 ? 'narrow' : 'compact');
    assert.equal(get('tools-3d')['aria-orientation'], width < 630 ? 'horizontal' : 'vertical');
    assert.equal(preview.classList.contains('stage-compact'), false);
    get('toggle-prep-settings').click();
    assert.ok(get('prepare-stage').inert);
    assert.equal(get('prep-settings')['aria-modal'], 'true');
    assert.equal(get('toggle-prep-settings')['aria-expanded'], 'true');
    prepare.clientWidth = 1320;
    prepare.resize();
    assert.equal(get('scene').dataset.stageLayout, 'wide');
    assert.equal(get('prepare-stage').inert, false);
    assert.equal(get('prep-settings')['aria-modal'], undefined);
    assert.equal(get('prep-settings').scrollTop, 77);
  }
});

test('each sheet cycles focus, closes with Escape or backdrop and returns focus to its opener', () => {
  const { get, document, el } = workspace();
  for (const [name, ids] of [['prepare', ['prep-objects', 'prep-settings']], ['preview', ['pv-totals', 'legend']]]) {
    const page = get('ws-' + name);
    page.clientWidth = 360;
    page.resize();
    for (const id of ids) {
      const panel = get(id), opener = get('toggle-' + id), close = get('close-' + id);
      const last = el('button');
      panel.append(last);
      opener.click();
      assert.equal(document.activeElement, close);
      const press = (target, key, shiftKey) => page.keydown({ target, key, shiftKey, preventDefault() {}, stopPropagation() {} });
      press(close, 'Tab', true);
      assert.equal(document.activeElement, last);
      press(last, 'Tab', false);
      assert.equal(document.activeElement, close);
      press(close, 'Escape');
      assert.equal(document.activeElement, opener);
      assert.equal(panel.classList.contains('stage-open'), false);
      opener.click();
      get(name + '-stage').next.click();
      assert.equal(document.activeElement, opener);
      opener.click();
      page.hidden = true;
      page.resize();
      assert.equal(get(name + '-stage').inert, false);
      page.hidden = false;
      page.resize();
    }
  }
});

test('compact Preview reuses the real open action, and Add plate is outside the scrolling numbers', () => {
  const { get } = workspace();
  let count = 0;
  get('btn-open-gcode').click = () => count++;
  get('ws-preview').querySelector('.stage-sections').children.at(-1).click();
  assert.equal(count, 1);
  const plate = read('plate.js');
  assert.match(plate, /strip\.replaceChildren\(numbers, choose, addPlateBtn\)/);
  assert.match(plate, /numbers\.replaceChildren\(\.\.\.chips\)/);
  assert.match(read('plate-controls.css'), /\.plate-numbers\s*\{[^}]*overflow-x: auto/);
});
