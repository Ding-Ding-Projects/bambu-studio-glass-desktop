// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../src/controls.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/site.css', import.meta.url), 'utf8');
function section(from, to) {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return source.slice(start, end);
}

test('a resize reveals the current page inside the strip without scrolling the document', () => {
  const list = { classList: { contains: (c) => c === 'pt-list' }, clientWidth: 900, scrollLeft: 0, scrollTop: 0 };
  const active = { parentElement: list, offsetLeft: 236, offsetWidth: 160, offsetTop: 640, offsetHeight: 48 };
  const events = {};
  const strip = { getAttribute: () => 'horizontal', contains: () => false };
  const context = { document: {}, strip, $: () => active, addEventListener: (name, handler) => { events[name] = handler; } };
  runInNewContext(section('function revealPageTab(', 'let tmenu = null;'), context);
  events.pageshow();
  assert.equal(list.scrollLeft, 0);
  list.clientWidth = 263;
  events.resize();
  assert.equal(list.scrollLeft, 133);
  assert.equal(list.scrollTop, 0);
  list.scrollLeft = 336;
  events.resize();
  assert.equal(list.scrollLeft, 236);
  strip.getAttribute = () => 'vertical';
  list.clientHeight = 400;
  events.resize();
  assert.equal(list.scrollTop, 288);
  assert.equal(list.scrollLeft, 236);
  assert.doesNotMatch(section('function revealPageTab(', 'function shout('), /scrollIntoView/);
  assert.match(css, /\.pt-list\{position:relative;scroll-behavior:auto/);
  assert.doesNotMatch(css, /\.pt-list\{[^}]*mask-image/);
});

test('the narrow disclosure reuses every existing article link and yields to the desktop list', () => {
  const media = { matches: true, addEventListener(_, handler) { this.fit = handler; } };
  const node = () => ({
    events: {}, children: [], attrs: {},
    addEventListener(name, handler) { this.events[name] = handler; },
    append(...children) { this.children.push(...children); },
    setAttribute(name, value) { this.attrs[name] = value; },
    contains() { return false; },
  });
  const nav = node(), input = node(), head = node();
  const items = Array.from({ length: 20 }, node);
  let focused;
  items[7].focus = () => { focused = items[7]; };
  const context = {
    document: { createElement: node }, icon: () => '', matchMedia: () => media,
    $: (selector) => selector === '.head' ? head : selector.startsWith('input') ? input : items[7],
    $$: () => items, nav,
  };
  runInNewContext(section('function wireArticleIndex(', 'const index = $(\'.docs') + 'wireArticleIndex(nav);', context);
  const [button, list] = nav.children;
  assert.equal(list.hidden, true);
  assert.equal(button.attrs['aria-expanded'], 'false');
  assert.deepEqual(list.children, items);
  input.events.input();
  assert.equal(list.hidden, false);
  button.events.click();
  assert.equal(list.hidden, true);
  nav.events.keydown({ key: 'ArrowDown', target: input, preventDefault() {} });
  assert.equal(focused, items[7]);
  media.matches = false;
  media.fit();
  assert.ok(button.hidden && !list.hidden);
  assert.match(source, /index\?\.nextElementSibling\?\.matches\('article\.reader'\)/);
  assert.match(css, /\.article-links\{max-height:min\(38dvh,21rem\);overflow:auto/);
});

test('only a viewport-size rejection on the navigation transition is handled', () => {
  const handlers = {};
  runInNewContext(section('function watchNavigation(', '// Article pages keep'), {
    addEventListener(name, handler) { handlers[name] = handler; },
  });
  for (const type of ['pagereveal', 'pageswap']) {
    let rejection;
    handlers[type]({});
    handlers[type]({ viewTransition: { ready: { catch(fn) { rejection = fn; } } } });
    const resized = new DOMException('Transition was aborted because of invalid state. Viewport size changed', 'InvalidStateError');
    assert.doesNotThrow(() => rejection(resized));
    assert.throws(() => rejection(new DOMException('Duplicate view name', 'InvalidStateError')), /Duplicate view name/);
    assert.throws(() => rejection(new Error('Viewport size changed')), /Viewport size changed/);
  }
  assert.doesNotMatch(source, /addEventListener\(['"]unhandledrejection/);
});
