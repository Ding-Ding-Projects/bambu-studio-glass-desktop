// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Wording = require('../ui/lib/wording.js');
const words = Wording.load(require('../ui/i18n/yue-HK.json')).words;
const source = fs.readFileSync(path.join(__dirname, '../ui/plate-controls.js'), 'utf8');

function stage() {
  const calls = [];
  const document = {
    addEventListener(key, handler) { this[key] = handler; },
    getElementById(id) { return id === 'btn-plate-menu' ? menu : save; },
  };
  function el(tag, props = {}, ...kids) {
    const classes = new Set((props.class || '').split(' '));
    return {
      tag, style: {}, dataset: {}, ...props, children: kids.flat(),
      get lastElementChild() { return this.children.at(-1); },
      classList: { toggle(k, enabled) { if (enabled) classes.add(k); else classes.delete(k); }, contains: (k) => classes.has(k) },
      setAttribute(k, v) { this[k] = v; },
      append(...items) { this.children.push(...items); },
      prepend(...items) { this.children.unshift(...items); },
      after(next) { this.next = next; },
      replaceChildren(...items) { this.children = items; },
      querySelector(selector) { return this.children.find((item) => item.classList.contains(selector.slice(1))); },
      addEventListener(event, fn) { this[event] = fn; },
      contains(item) { return this.children.includes(item); },
      click() { if (!this.disabled) this.onclick?.(); },
      focus() { document.activeElement = this; },
      remove() {},
    };
  }
  const menu = el('button'), save = el('button');
  const state = { language: 'both' };
  const window = { Kit: { el, icon: (name) => el('svg', { name }), enhance() {},
    dialog(options) { state.dialog = options; return new Promise((done) => { state.done = done; }); } },
    bsgUi: { look: () => state }, BsgPrepare: require('../ui/lib/prepare.js') };
  vm.runInNewContext(source, { document, window });
  document.DOMContentLoaded();
  const canvas = el('canvas', { clientWidth: 860, clientHeight: 405, dataset: { stageLayout: 'compact' } });
  const viewer = {
    bed: { width: 330, depth: 320, toolAreas: [], exclusions: [] }, scale: .24, rightShift: 0,
    project(x, y, z = 0) { return [340 + x * this.scale + this.rightShift * z, 194 - y * this.scale]; },
    plates: Array.from({ length: 4 }, (_, i) => ({ id: i + 1, number: i + 1, name: 'Fixture ' + i,
      height: 24, active: !i, locked: false, origin: [396 * (i % 2), -384 * Math.floor(i / 2)],
      rename() { calls.push([i + 1, 'rename']); } })),
  };
  const actions = ['delete', 'orient', 'arrange', 'lock', 'custom', 'group'];
  const draw = window.BsgPlateControls.overlays(canvas, (id) => actions.map((key) => ({
    key, label: key + ' ' + id, icon: key, disabled: key !== 'lock' && viewer.plates[id - 1].locked,
    run: () => calls.push([id, key]),
  })));
  const render = () => { draw(viewer); return canvas.next.querySelector('.plate-active-tools'); };
  return { viewer, canvas, menu, render, calls, state, actions, document, save, controls: window.BsgPlateControls };
}

test('a compact desktop routes rename and six bilingual actions to the current plate only', () => {
  const { viewer, render, calls, actions, state, document } = stage();
  const rail = render();
  assert.equal(rail.hidden, false);
  assert.equal(rail.children.length, 7);
  for (const b of rail.children) {
    if (b.dataset.action !== 'rename') assert.match(b.lastElementChild.text, /[A-Za-z]+.*\n.*[\u3400-\u9fff]/);
    b.click();
  }
  assert.deepEqual(calls, ['rename', ...actions].map((key) => [1, key]));
  viewer.plates[0].active = false;
  viewer.plates[3].active = true;
  state.language = 'yue';
  render();
  assert.equal(rail.dataset.plateId, '4');
  rail.children[0].click();
  assert.deepEqual(calls.at(-1), [4, 'rename']);
  const toggle = rail.children.find((b) => b.dataset.action === 'lock');
  toggle.focus();
  viewer.plates[3].locked = true;
  render();
  assert.equal(document.activeElement.dataset.action, 'lock');
  assert.equal(document.activeElement.lastElementChild.text, '解鎖');
  assert.equal(rail.children.filter((b) => !b.disabled).length, 1);
});

test('full strips, projected model space and phone widths suppress the extra rail', () => {
  const { viewer, canvas, menu, render } = stage();
  canvas.clientWidth = 1240;
  viewer.scale = .59;
  assert.equal(render().hidden, true);
  canvas.clientWidth = 860;
  viewer.scale = .24;
  assert.equal(render().hidden, false);
  viewer.rightShift = 7;
  assert.equal(render().hidden, true);
  viewer.rightShift = 0;
  canvas.clientWidth = 360;
  canvas.dataset.stageLayout = 'narrow';
  assert.equal(render().hidden, true);
  assert.equal(menu['aria-haspopup'], 'menu');
  const label = menu.querySelector('.plate-menu-label').text;
  assert.equal(label, 'Plate actions');
  assert.equal(Wording.yueOf(words, label), '打印板操作');
});

test('compact editor keeps the plate-local controls usable and validates an Ink sequence before saving', async () => {
  const { controls, viewer, state, save } = stage();
  const current = { name: 'Assembly', bedType: '', printSequence: '', spiralMode: null, firstLayerSequence: [],
    otherLayersSequence: [], inkGrouping: [] };
  const result = controls.edit(current, 2, 'custom', [{ slot: 1 }, { slot: 2 }], viewer.bed);
  assert.equal(Wording.yueOf(words, state.dialog.title), '自訂第 2 塊板');
  const form = state.dialog.body;
  const fields = form.children.filter((item) => item.tag === 'label');
  assert.equal(fields.length, 7);
  for (const field of fields) assert.ok(Wording.yueOf(words, field.children[0].text));
  const [name, type, sequence, spiral, chamber, first, others] = fields.map((item) => item.lastElementChild);
  name.value = 'Bracket';
  type.value = 'Cool Plate';
  sequence.value = 'by layer';
  spiral.value = 'false';
  chamber.value = 'true';
  first.value = '2,1';
  others.value = '2-4: 1,1';
  form.input();
  assert.ok(save.disabled);
  others.value = '2-4: 1,2';
  form.input();
  assert.equal(save.disabled, false);
  state.done(true);
  assert.deepEqual(structuredClone(await result), { name: 'Bracket', bedType: 'Cool Plate', printSequence: 'by layer',
    spiralMode: false, chamberFirst: true, firstLayerSequence: [2,1], otherLayersSequence: [[2,4,1,2]] });
});
