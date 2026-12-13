// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const read = (name) => fs.readFileSync(path.join(__dirname, '../ui', name), 'utf8');

// Reuse the actual strip controller. The rectangles are measurements and boundary fixtures,
// not a substitute for exercising the rendered application at each display scale.
function fixture({ start, size, vertical = false, entries }) {
  const document = { activeElement: null };
  const window = { Kit: {}, bsgUi: { look: () => ({ language: 'en' }) } };
  vm.runInNewContext(read('workspacetabs.js'), { document, window, Event,
    ResizeObserver: class { observe() {} }, MutationObserver: class { observe() {} } });
  const rect = (at, extent) => vertical
    ? { left: 0, right: 164, width: 164, height: extent, top: at, bottom: at + extent }
    : { left: at, right: at + extent, width: extent, height: 42, top: 0, bottom: 42 };
  function element(classes) {
    const attributes = new Map();
    return {
      style: { getPropertyValue: () => '', setProperty() {} },
      classList: { contains: (name) => classes.includes(name) },
      getAttribute: (name) => attributes.get(name),
      setAttribute: (name, value) => attributes.set(name, value),
      toggleAttribute: (name, set) => set ? attributes.set(name, '') : attributes.delete(name),
      hasAttribute: (name) => attributes.has(name),
      matches: (selector) => classes.some((c) => selector.split(', ').includes('.' + c)),
      closest(selector) { return this.matches(selector) ? this : null; },
      contains(node) { return node === this; },
    };
  }
  const strip = element(['dv-tabs-container', vertical ? 'dv-tabs-container-vertical' : 'dv-horizontal']);
  strip.getBoundingClientRect = () => rect(start, size);
  strip.scrollLeft = strip.scrollTop = 0;
  const handlers = {};
  strip.dispatchEvent = (event) => handlers[event.type]({ target: strip });
  strip.children = entries.map(([id, at, extent]) => ({
    ...element(['dv-tab']), dataset: { tabPanelId: id },
    getBoundingClientRect: () => rect(at - (vertical ? strip.scrollTop : strip.scrollLeft), extent),
    closest: (s) => s === '.dv-tabs-container' ? strip : null,
  }));
  const button = { ...element(['dv-tabs-overflow-dropdown-root']), textContent: '1', focus() {},
    closest: (s) => s === '.dv-tabs-and-actions-container' ? { querySelectorAll: () => strip.children } : button };
  const host = {
    querySelectorAll: (selector) => selector === '.dv-tabs-container' ? [strip]
      : selector === '.dv-tabs-overflow-dropdown-root' ? [button] : [strip, ...strip.children],
    addEventListener: (name, listener) => { handlers[name] = listener; },
  };
  const results = {};
  window.BsgTabStrip(host, { overflow: (ids) => { results.ids = [...ids]; }, close: (id) => { results.closed = id; } });
  const key = (target, value) => handlers.keydown({ target, key: value, preventDefault() {}, stopImmediatePropagation() {} });
  const focus = (target) => { document.activeElement = target; handlers.focusin({ target }); };
  const hidden = (tab) => tab.hasAttribute('data-overflow-only');
  return { strip, button, results, key, focus, hidden };
}

test('the 1440 wide strip keeps Preferences in keyboard overflow instead of painting one letter', () => {
  const { strip, button, results, key, focus, hidden } = fixture({
    start: 108, size: 1204, entries: [['process', 1140, 145], ['preferences', 1285, 116]],
  });
  const [process, prefs] = strip.children;
  assert.equal(hidden(process), false);
  assert.equal(hidden(prefs), true);
  assert.equal(button.tabIndex, 0);
  assert.equal(button.getAttribute('aria-haspopup'), 'dialog');
  key(button, 'Enter');
  assert.deepEqual(results.ids, ['preferences']);
  focus(prefs);
  assert.equal(strip.scrollLeft, 89);
  assert.equal(hidden(prefs), false);
  key(prefs, 'Delete');
  assert.equal(results.closed, 'preferences');
});

for (const [size, vertical] of [[836, false], [144, false], [213, true]]) {
  test('focus reveals an edge tab without losing its neighbour at extent ' + size, () => {
    const { strip, button, results, focus, key, hidden } = fixture({
      start: 0, size, vertical, entries: [['before', -20, 52], ['inside', 32, 64], ['after', size - 8, 60]],
    });
    const [before, middle, after] = strip.children;
    assert.ok(hidden(before));
    assert.ok(!hidden(middle));
    assert.ok(hidden(after));
    key(button, ' ');
    assert.deepEqual(results.ids, ['before', 'after']);
    focus(after);
    assert.equal(vertical ? strip.scrollTop : strip.scrollLeft, 52);
    assert.ok(!hidden(after));
    key(after, 'Backspace');
    assert.equal(results.closed, 'after');
  });
}

test('hidden overlay defaults do not create a second page below the dock', () => {
  const css = read('tabs.css');
  assert.match(css, /\.g-workspace-tabs \.dv-render-overlay \{ top: 0; left: 0; \}/);
  assert.match(css, /body:has\(\.g-workspace-tabs\)[^{]+\{ overflow: clip;/);
  assert.match(css, /\.g-workspace-panel \{[^}]*overflow: auto;/);
  assert.doesNotMatch(css, /min-width: 740px|min-height: 600px/);
  assert.match(css, /\[data-overflow-only\] \{ opacity: 0; pointer-events: none;/);
  assert.match(css, /\.dv-tabs-container-vertical \{ writing-mode: horizontal-tb;/);
});

test('restore a selected member of a collapsed named group without stealing the focused split pane', () => {
  const window = { Kit: {} };
  vm.runInNewContext(read('workspacetabs.js'), { window });
  const groups = [{ id: 'left' }, { id: 'right' }, { id: 'floating' }];
  const api = { groups, getPanel: (id) => groups.flatMap((group) => group.panels).find((p) => p.id === id) };
  const panel = (id, group) => ({
    id, api: { setActive() { group.activePanel = api.activePanel = api.getPanel(id); } },
  });
  const [left, right, floating] = groups;
  left.panels = [panel('device', left), panel('project', left)];
  right.panels = [panel('preview', right)];
  floating.panels = [panel('farm', floating), panel('home', floating)];
  left.activePanel = left.panels[1];
  floating.activePanel = floating.panels[1];
  right.activePanel = api.activePanel = right.panels[0];
  window.BsgTabStrip.restoreSelection(api, {
    activeGroup: 'right',
    grid: { root: { type: 'branch', data: [
      { type: 'leaf', data: { id: 'left', activeView: 'device', tabGroups: [{ label: 'Hardware', collapsed: true }] } },
      { type: 'leaf', data: { id: 'right', activeView: 'preview' } },
    ] } },
    floatingGroups: [{ data: { id: 'floating', activeView: 'farm' } }],
  });
  assert.equal(left.activePanel.id, 'device');
  assert.equal(floating.activePanel.id, 'farm');
  assert.equal(api.activePanel.id, 'preview');
});
