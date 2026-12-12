// SPDX-License-Identifier: AGPL-3.0-only
// Prepare's plate: the objects on it and the 3D tools. Open model starts a new plate, Add
// model and a dropped file put another object beside the others. Move, Rotate and Scale work on
// the picked object, by dragging it on the plate or by typing values; Lay on face puts a clicked
// face down and Auto orient the biggest flat side; Measure gives the distance between two
// clicked points; Paint marks faces for supports, the seam or an Ink slot; Text adds raised
// letters as an object; Cut splits an object flat at a height into two closed parts; Arrange all spaces every
// object out in the middle of the plate. Undo and Redo cover every change. The rules (turns,
// bounds, arranging, picking) are in lib/plate.js; the main process writes the plate as one STL
// file for the engines when it holds more than one object, or one that was moved, turned or scaled.
'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const P = window.BsgPlate;
  const C = window.BsgCut;
  const Pt = window.BsgPaint;
  const Tx = window.BsgText;
  const el = Kit.el;

  // all: every object on every plate; objects: the ones on the plate shown now. Plates are kept by
  // id in the order they show; a plate's number is its place in that order, as in Bambu Studio.
  const state = {
    all: [], plates: [1], plate: 1, nextPlate: 2, selected: null, tool: null, bed: 256, past: [], future: [], nextId: 1,
    get objects() { return this.all.filter((o) => o.plate === this.plate); },
  };
  // The painting tool: what is painted (supports, seam or colour), with which value, how wide.
  const paintState = { kind: 'supports', value: 1, radius: 4, stroke: null };
  const MAX_PLATES = 36;
  const plateNo = (id = state.plate) => state.plates.indexOf(id) + 1;
  const HISTORY = 100;
  let drag = null; // an object being dragged on the plate
  const COLOUR = [0.0, 0.68, 0.26];
  const COLOUR_PICKED = [0.2, 0.86, 0.5];
  const COLOUR_OFF = [0.88, 0.3, 0.3];

  const find = (id) => state.all.find((o) => o.id === id) || null;
  const picked = () => { const o = find(state.selected); return o && o.plate === state.plate ? o : null; };
  const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
  const fmt = (n, d = 1) => Number(n).toLocaleString(undefined, { maximumFractionDigits: d });

  // Bounds once turned and scaled are worked out over every point, so they are kept until the
  // turn or the scale changes; moving only shifts them.
  function bounds(o) {
    const key = `${o.rot.join(',')}|${o.scale.join(',')}`;
    if (o.lbKey !== key) { o.lb = P.localBounds(o, o.mesh.positions); o.lbKey = key; }
    const lift = -o.lb.min[2];
    const min = [o.lb.min[0] + o.x, o.lb.min[1] + o.y, 0];
    const max = [o.lb.max[0] + o.x, o.lb.max[1] + o.y, o.lb.max[2] + lift];
    return { id: o.id, min, max, lift, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] };
  }

  // ---------- Undo and redo ----------
  const snapshot = () => ({ all: state.all.map((o) => ({ ...o, rot: [...o.rot], scale: [...o.scale], paint: Pt.copy(o.paint) })), plates: [...state.plates], plate: state.plate, selected: state.selected });
  function commit(before = snapshot()) {
    state.past.push(before);
    if (state.past.length > HISTORY) state.past.shift();
    state.future = [];
  }
  function restore(s) {
    state.all = s.all.map((o) => ({ ...o, rot: [...o.rot], scale: [...o.scale], paint: Pt.copy(o.paint) }));
    state.plates = [...s.plates];
    state.plate = s.plate;
    state.selected = find(s.selected) ? s.selected : (state.objects[0] || {}).id || null;
  }
  function undo() {
    if (!state.past.length) return;
    state.future.push(snapshot());
    restore(state.past.pop());
    render();
  }
  function redo() {
    if (!state.future.length) return;
    state.past.push(snapshot());
    restore(state.future.pop());
    render();
  }

  // ---------- Drawing ----------
  function drawView() {
    const v = ui.plateViewer;
    if (!v) return;
    const boxes = state.objects.map(bounds);
    const off = new Set(P.checks(boxes, state.bed).outside);
    v.setObjects(state.objects.filter((o) => o.shown).map((o, i) => {
      const b = boxes[state.objects.indexOf(o)] || boxes[i];
      const on = o.id === state.selected;
      return {
        positions: o.mesh.positions, indices: o.mesh.indices,
        matrix: P.matrix(o, b.lift), normal: P.normalMatrix(o),
        color: off.has(o.id) ? COLOUR_OFF : on && state.objects.length > 1 ? COLOUR_PICKED : COLOUR,
        box: on ? { min: [b.min[0], b.min[1], 0.05], max: b.max } : null,
        layers: layersOf(o),
      };
    }));
  }

  // Painting drawn over an object: colour painting always, support and seam painting while that
  // kind is being painted.
  function layersOf(o) {
    if (!o.paint) return [];
    const out = [];
    const inks = ui.preparePanel && ui.preparePanel.inks ? ui.preparePanel.inks() : [];
    for (const v of Object.keys(Pt.counts(o.paint.colour)).map(Number)) {
      out.push({ indices: Pt.indicesOf(o.mesh.indices, o.paint.colour, v), color: inks[v - 1] ? Pt.rgb(inks[v - 1].colour) : [0.5, 0.5, 0.5] });
    }
    if (state.tool === 'paint' && paintState.kind !== 'colour') {
      for (const x of Pt.KINDS[paintState.kind].values) out.push({ indices: Pt.indicesOf(o.mesh.indices, o.paint[paintState.kind], x.value), color: x.color });
    }
    return out;
  }

  // The plate line, the problems for objects off the plate, the objects list and the Selected card.
  function render({ changed = true } = {}) {
    drawView();
    const boxes = state.objects.map(bounds);
    const { outside, overlaps } = P.checks(boxes, state.bed);
    // A problem is shown as a toast when it first comes up, then kept quietly up to date.
    const big = state.objects.find((o, i) => boxes[i].size[0] > state.bed || boxes[i].size[1] > state.bed);
    const bigKey = big ? `${big.id}` : '';
    if (big) { const b = bounds(big); ui.problems.report('model-too-big', { name: big.name, x: b.size[0], y: b.size[1], bed: state.bed }, { toast: bigKey !== state.bigKey }); }
    else ui.problems.resolve('model-too-big');
    state.bigKey = bigKey;
    const off = state.objects.filter((o) => outside.includes(o.id) && o !== big);
    const offKey = off.map((o) => o.id).join(',');
    if (off.length) ui.problems.report('off-plate', { names: off.map((o) => o.name).join(', '), count: off.length, bed: state.bed }, { toast: offKey !== state.offKey && !drag });
    else ui.problems.resolve('off-plate');
    if (!drag) state.offKey = offKey;
    let note = '';
    if (outside.length) note = outside.length === 1 ? 'One object is past the edge of the plate' : `${outside.length} objects are past the edge of the plate`;
    else if (overlaps.length) note = overlaps.length === 1 ? 'Two objects overlap, so they print joined' : `${overlaps.length} pairs of objects overlap, so they print joined`;
    ui.preparePanel.setObjects(state.objects.map((o, i) => ({ id: o.id, name: o.name, size: boxes[i].size, shown: o.shown })), state.selected, { changed, note });
    renderSelected();
    renderTools();
    renderPlates();
    $('ws-prepare').classList.toggle('is-empty', state.objects.length === 0);
    $('project-name').textContent = title();
    if (ui.slicePlateReady) ui.slicePlateReady();
  }

  function renderSelected() {
    const o = picked();
    $('object-empty').hidden = !!o;
    $('object-info').hidden = !o;
    if (!o) return;
    const b = bounds(o);
    $('obj-name').textContent = o.name;
    $('obj-size').textContent = `${fmt(b.size[0])} x ${fmt(b.size[1])} x ${fmt(b.size[2])} mm`;
    $('obj-size').title = $('obj-size').textContent;
    $('obj-volume').textContent = `${fmt((o.volume * o.scale[0] * o.scale[1] * o.scale[2]) / 1000, 2)} cm³`;
    $('obj-tris').textContent = fmt(o.triangles, 0);
  }

  function title() {
    if (!state.all.length) return 'No model open';
    const first = state.all[0].name;
    return state.all.length === 1 ? first : `${first} and ${state.all.length - 1} more`;
  }

  // ---------- Changes ----------
  // Where a footprint of w by d mm fits without touching the others, nearest the middle first.
  function freeSpot(w, d, skip) {
    const others = state.objects.filter((o) => o !== skip).map(bounds);
    const g = P.GAP, step = 4, mid = state.bed / 2, spots = [];
    for (let x = w / 2; x <= state.bed - w / 2; x += step) for (let y = d / 2; y <= state.bed - d / 2; y += step) spots.push([x, y]);
    spots.sort((a, b) => Math.hypot(a[0] - mid, a[1] - mid) - Math.hypot(b[0] - mid, b[1] - mid));
    for (const [x, y] of spots) {
      if (others.every((b) => x + w / 2 + g <= b.min[0] || x - w / 2 - g >= b.max[0] || y + d / 2 + g <= b.min[1] || y - d / 2 - g >= b.max[1])) return [x, y];
    }
    return null;
  }

  // model: { path, name, positions, indices, size, volume, triangles } from the engine.
  function load(model, { add = false } = {}) {
    commit();
    const local = P.localize(model.positions);
    const o = {
      id: state.nextId++, path: model.path, name: model.name,
      mesh: { positions: local.positions, indices: Uint32Array.from(model.indices) },
      volume: Number(model.volume) || 0, triangles: Number(model.triangles) || model.indices.length / 3,
      x: state.bed / 2, y: state.bed / 2, rot: [0, 0, 0], scale: [1, 1, 1], shown: true,
    };
    if (!add) { state.all = []; state.plates = [1]; state.plate = 1; state.nextPlate = 2; }
    o.plate = state.plate;
    state.all.push(o);
    if (add) {
      const b = bounds(o);
      const spot = freeSpot(b.size[0], b.size[1], o);
      if (spot) { o.x = spot[0] - (b.min[0] + b.max[0]) / 2 + o.x; o.y = spot[1] - (b.min[1] + b.max[1]) / 2 + o.y; }
      else arrangeAll({ record: false });
    }
    state.selected = o.id;
    render();
    // Undo of the first model on an empty plate is not offered: there is nothing to go back to.
    if (!add && state.past.length && !state.past[state.past.length - 1].all.length) state.past.pop();
  }

  function change(fn, { record = true } = {}) {
    const o = picked();
    if (!o) return;
    if (record) commit();
    fn(o);
    Object.assign(o, P.cleanItem(o));
    render();
  }

  function arrangeAll({ record = true } = {}) {
    if (!state.objects.length) return;
    if (record) commit();
    const boxes = state.objects.map(bounds);
    const { places, fits } = P.arrange(boxes.map((b) => ({ id: b.id, w: b.size[0], d: b.size[1] })), state.bed);
    for (const [i, o] of state.objects.entries()) {
      const b = boxes[i], p = places[o.id];
      o.x = round(p.x - (b.min[0] + b.max[0]) / 2 + o.x, 2);
      o.y = round(p.y - (b.min[1] + b.max[1]) / 2 + o.y, 2);
    }
    if (record) {
      render();
      if (!fits) Kit.toast('The objects do not all fit on one plate. Make some smaller or take some off.', { error: true });
    }
  }

  function centre() {
    change((o) => {
      const b = bounds(o);
      o.x += state.bed / 2 - (b.min[0] + b.max[0]) / 2;
      o.y += state.bed / 2 - (b.min[1] + b.max[1]) / 2;
    });
  }

  function duplicate() {
    const o = picked();
    if (!o) return;
    if (state.objects.length >= P.MAX_OBJECTS) { Kit.toast(`A plate holds up to ${P.MAX_OBJECTS} objects here.`, { error: true }); return; }
    commit();
    const copy = { ...o, id: state.nextId++, rot: [...o.rot], scale: [...o.scale], paint: Pt.copy(o.paint), shown: true };
    state.all.push(copy);
    const b = bounds(copy);
    const spot = freeSpot(b.size[0], b.size[1], copy);
    if (spot) { copy.x += spot[0] - (b.min[0] + b.max[0]) / 2; copy.y += spot[1] - (b.min[1] + b.max[1]) / 2; }
    else { copy.x += b.size[0] + P.GAP; }
    state.selected = copy.id;
    render();
  }

  function remove() {
    const o = picked();
    if (!o) return;
    commit();
    const i = state.objects.indexOf(o);
    state.all.splice(state.all.indexOf(o), 1);
    const left = state.objects;
    state.selected = (left[Math.min(i, left.length - 1)] || {}).id || null;
    if (!state.objects.length) setTool(null);
    render();
    Kit.toast(`Took ${o.name} off the plate.`, { action: { label: 'Undo', icon: 'undo', run: undo } });
  }

  // ---------- Plates ----------
  // Add plate starts an empty plate and shows it; Delete plate takes a plate and its objects off,
  // with Undo. An object moves to another plate into a free spot there.
  function addPlate({ show = true, record = true } = {}) {
    if (state.plates.length >= MAX_PLATES) { Kit.toast(`A project holds up to ${MAX_PLATES} plates.`, { error: true }); return null; }
    if (record) commit();
    const id = state.nextPlate++;
    state.plates.push(id);
    if (show) { state.plate = id; state.selected = null; render(); }
    return id;
  }
  function showPlate(id) {
    if (!state.plates.includes(id) || id === state.plate) return;
    state.plate = id;
    const first = state.objects[0];
    state.selected = first ? first.id : null;
    if (state.tool === 'measure') clearMeasure();
    if (!first) setTool(null);
    render();
  }
  function deletePlate(id) {
    if (state.plates.length < 2 || !state.plates.includes(id)) return;
    commit();
    const n = plateNo(id);
    const gone = state.all.filter((o) => o.plate === id).length;
    const i = state.plates.indexOf(id);
    state.plates.splice(i, 1);
    state.all = state.all.filter((o) => o.plate !== id);
    if (state.plate === id) { state.plate = state.plates[Math.min(i, state.plates.length - 1)]; state.selected = (state.objects[0] || {}).id || null; }
    render();
    Kit.toast(`Deleted plate ${n}${gone ? ` and its ${gone === 1 ? 'object' : `${gone} objects`}` : ''}.`, { action: { label: 'Undo', icon: 'undo', run: undo } });
  }
  function moveToPlate(target) {
    const o = picked();
    if (!o) return;
    if (target !== 'new' && (!state.plates.includes(target) || target === state.plate)) return;
    commit();
    const to = target === 'new' ? addPlate({ show: false, record: false }) : target;
    if (!to) { state.past.pop(); return; }
    if (state.all.filter((x) => x.plate === to).length >= P.MAX_OBJECTS) { state.past.pop(); Kit.toast(`A plate holds up to ${P.MAX_OBJECTS} objects here.`, { error: true }); return; }
    const i = state.objects.indexOf(o);
    const from = state.plate;
    o.plate = to;
    // A free spot on the new plate, worked out while that plate is the one looked at.
    state.plate = to;
    const b = bounds(o);
    const spot = freeSpot(b.size[0], b.size[1], o);
    if (spot) { o.x += spot[0] - (b.min[0] + b.max[0]) / 2; o.y += spot[1] - (b.min[1] + b.max[1]) / 2; }
    state.plate = from;
    const left = state.objects;
    state.selected = (left[Math.min(i, left.length - 1)] || {}).id || null;
    if (!left.length) setTool(null);
    render();
    Kit.toast(`Moved ${o.name} to plate ${plateNo(to)}.`, { action: { label: `Show plate ${plateNo(to)}`, icon: 'arrow', run: () => { showPlate(to); state.selected = o.id; render({ changed: false }); } } });
  }

  // The plate strip under the view: one button for each plate, then Add plate.
  const strip = document.querySelector('#prepare-stage .g-plates');
  const addPlateBtn = el('button', { type: 'button', class: 'g-plate g-plate-add', id: 'btn-add-plate', 'aria-label': 'Add plate', title: 'Add plate' }, Kit.icon('plus', 18));
  addPlateBtn.addEventListener('click', () => addPlate());
  function plateMenu(id, x, y) {
    const n = plateNo(id);
    Kit.menu(x, y, [
      { label: `Show plate ${n}`, run: () => showPlate(id) },
      { label: 'Add plate', run: () => addPlate() },
      { sep: true },
      { label: `Delete plate ${n}`, danger: true, disabled: state.plates.length < 2, run: () => deletePlate(id) },
    ], { label: `Plate ${n}` });
  }
  function renderPlates() {
    if (!strip) return;
    const chips = state.plates.map((id, i) => {
      const n = state.all.filter((o) => o.plate === id).length;
      const b = el('button', {
        type: 'button', class: 'g-plate', dataset: { plate: String(id) }, 'aria-current': String(id === state.plate),
        'aria-label': `Plate ${i + 1}, ${n === 1 ? '1 object' : `${n} objects`}`, title: `Plate ${i + 1}, ${n === 1 ? '1 object' : `${n} objects`}. Right-click for more.`,
      }, el('span', { text: String(i + 1) }), n ? el('i', { class: 'g-plate-dot', 'aria-hidden': 'true' }) : null);
      b.addEventListener('click', () => showPlate(id));
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); plateMenu(id, e.clientX, e.clientY); });
      return b;
    });
    strip.replaceChildren(...chips, addPlateBtn);
    strip.classList.toggle('is-many', state.plates.length > 1);
    // With several plates the strip needs the room, so Print plate shows as its icon.
    const bar = strip.closest('.g-actions');
    if (bar) bar.classList.toggle('has-plates', state.plates.length > 1);
    addPlateBtn.disabled = state.plates.length >= MAX_PLATES || !state.all.length;
    const cur = strip.querySelector('[aria-current=true]');
    if (cur && cur.scrollIntoView && state.plates.length > 4) cur.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // ---------- The plate toolbar ----------
  const toolbar = document.querySelector('#prepare-stage .g-toolbar');
  const addBtn = el('button', { type: 'button', class: 'g-ibtn', id: 'btn-add-model', 'aria-label': 'Add model', title: 'Add model' }, Kit.icon('plus', 20));
  const arrangeBtn = el('button', { type: 'button', class: 'g-ibtn', id: 'btn-arrange', 'aria-label': 'Arrange all', title: 'Arrange all (A)' }, Kit.icon('grid', 20));
  const undoBtn = el('button', { type: 'button', class: 'g-ibtn', id: 'btn-undo', 'aria-label': 'Undo', title: 'Undo (Ctrl+Z)' }, Kit.icon('undo', 20));
  const redoBtn = el('button', { type: 'button', class: 'g-ibtn g-flip', id: 'btn-redo', 'aria-label': 'Redo', title: 'Redo (Ctrl+Y)' }, Kit.icon('undo', 20));
  $('btn-open-model').after(addBtn, arrangeBtn, el('span', { class: 'g-vsep' }), undoBtn, redoBtn);
  addBtn.addEventListener('click', () => ui.addModel && ui.addModel());
  arrangeBtn.addEventListener('click', () => arrangeAll());
  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);
  if (toolbar) toolbar.classList.add('g-plate-tools');

  // ---------- The 3D tools ----------
  const TOOLS = [
    { id: 'move', icon: 'move', label: 'Move', key: 'M', help: 'Drag the object on the plate, or type where its middle goes.' },
    { id: 'rotate', icon: 'rotate', label: 'Rotate', key: 'R', help: 'Type an angle for each axis. The object then rests on the plate again.' },
    { id: 'scale', icon: 'scale', label: 'Scale', key: 'S', help: 'Type a percentage or a size. Lock keeps the proportions.' },
    { id: 'face', icon: 'layflat', label: 'Lay on face', key: 'F', help: 'Click a face of an object and that face goes flat on the plate.' },
    { id: 'measure', icon: 'ruler', label: 'Measure', key: 'U', help: 'Click two points on the objects or the plate to see how far apart they are.' },
    { id: 'cut', icon: 'cut', label: 'Cut', key: 'C', help: 'Pick a height, then Cut. Each part is closed with a flat face where the cut went.' },
    { id: 'paint', icon: 'brush', label: 'Paint', key: 'P', help: 'Pick what to paint, then drag over an object. Hold Shift to rub out.' },
    { id: 'text', icon: 'text', label: 'Text', key: 'T', help: 'Type the text and pick a font. It stands on the plate as its own object.' },
  ];
  const KEYS = Object.fromEntries(TOOLS.map((t) => [t.key.toLowerCase(), t.id]));
  const toolButtons = {
    move: el('button', { type: 'button', class: 'g-ibtn g-tool3d', id: 'tool-move', 'aria-pressed': 'false', 'aria-label': 'Move', title: 'Move (M)' }, Kit.icon('move', 22)),
    rotate: el('button', { type: 'button', class: 'g-ibtn g-tool3d', id: 'tool-rotate', 'aria-pressed': 'false', 'aria-label': 'Rotate', title: 'Rotate (R)' }, Kit.icon('rotate', 22)),
    scale: el('button', { type: 'button', class: 'g-ibtn g-tool3d', id: 'tool-scale', 'aria-pressed': 'false', 'aria-label': 'Scale', title: 'Scale (S)' }, Kit.icon('scale', 22)),
    face: el('button', { type: 'button', class: 'g-ibtn g-tool3d', id: 'tool-face', 'aria-pressed': 'false', 'aria-label': 'Lay on face', title: 'Lay on face (F)' }, Kit.icon('layflat', 22)),
    measure: el('button', { type: 'button', class: 'g-ibtn g-tool3d', id: 'tool-measure', 'aria-pressed': 'false', 'aria-label': 'Measure', title: 'Measure (U)' }, Kit.icon('ruler', 22)),
    cut: el('button', { type: 'button', class: 'g-ibtn g-tool3d', id: 'tool-cut', 'aria-pressed': 'false', 'aria-label': 'Cut', title: 'Cut (C)' }, Kit.icon('cut', 22)),
    paint: el('button', { type: 'button', class: 'g-ibtn g-tool3d', id: 'tool-paint', 'aria-pressed': 'false', 'aria-label': 'Paint', title: 'Paint (P)' }, Kit.icon('brush', 22)),
    text: el('button', { type: 'button', class: 'g-ibtn g-tool3d', id: 'tool-text', 'aria-pressed': 'false', 'aria-label': 'Text', title: 'Text (T)' }, Kit.icon('text', 22)),
  };
  const rail = el('div', { class: 'g-hud g-tools3d', id: 'tools-3d', role: 'toolbar', 'aria-label': '3D tools', 'aria-orientation': 'vertical', dataset: { g: 'hud' } },
    toolButtons.move, toolButtons.rotate, toolButtons.scale, el('span', { class: 'g-hsep' }), toolButtons.face, toolButtons.measure, toolButtons.cut, toolButtons.paint, toolButtons.text);
  for (const t of TOOLS) toolButtons[t.id].addEventListener('click', () => setTool(state.tool === t.id ? null : t.id));

  const num = (id, label, unit, attrs = {}) => {
    const input = el('input', { class: 'g-field g-num-in', id, type: 'number', step: attrs.step || '1', 'aria-label': label, ...attrs });
    return { input, row: el('label', { class: 'g-tp-field' }, el('span', { class: 'g-tp-axis', text: label.split(' ')[0] }), input, el('span', { class: 'g-tp-unit', text: unit })) };
  };
  const moveX = num('mv-x', 'X position', 'mm', { step: '1' });
  const moveY = num('mv-y', 'Y position', 'mm', { step: '1' });
  const rotX = num('rt-x', 'X angle', '°', { step: '15' });
  const rotY = num('rt-y', 'Y angle', '°', { step: '15' });
  const rotZ = num('rt-z', 'Z angle', '°', { step: '15' });
  const scX = num('sc-x', 'X scale', '%', { step: '5', min: '1' });
  const scY = num('sc-y', 'Y scale', '%', { step: '5', min: '1' });
  const scZ = num('sc-z', 'Z scale', '%', { step: '5', min: '1' });
  const szX = num('sz-x', 'X size', 'mm', { step: '1', min: '0.1' });
  const szY = num('sz-y', 'Y size', 'mm', { step: '1', min: '0.1' });
  const szZ = num('sz-z', 'Z size', 'mm', { step: '1', min: '0.1' });
  const lock = el('input', { type: 'checkbox', id: 'sc-lock', checked: true });

  const centreBtn = el('button', { type: 'button', class: 'g-btn is-tonal', id: 'mv-centre' }, Kit.icon('pin', 18), 'Centre on plate');
  const turnBtn = el('button', { type: 'button', class: 'g-btn is-tonal', id: 'rt-turn' }, Kit.icon('rotate', 18), 'Turn 90°');
  const flatBtn = el('button', { type: 'button', class: 'g-btn is-text', id: 'rt-reset' }, Kit.icon('undo', 18), 'Upright again');
  const scaleReset = el('button', { type: 'button', class: 'g-btn is-text', id: 'sc-reset' }, Kit.icon('undo', 18), 'Back to 100%');
  const autoBtn = el('button', { type: 'button', class: 'g-btn is-filled', id: 'lf-auto', dataset: { g: 'cta' } }, Kit.icon('spark', 18), 'Auto orient');
  const faceNote = el('p', { class: 'g-cap', id: 'lf-note', 'aria-live': 'polite', text: 'Auto orient puts the object\'s biggest flat side down.' });
  const msLength = el('strong', { class: 'g-tp-big', id: 'ms-length', text: 'Pick the first point' });
  const msAxes = el('div', { class: 'g-tp-axes', id: 'ms-axes' });
  const msClear = el('button', { type: 'button', class: 'g-btn is-text', id: 'ms-clear' }, Kit.icon('refresh', 18), 'Start again');
  const cutH = num('ct-h', 'Height above the plate', 'mm', { step: '0.5', min: '0' });
  const cutRange = el('input', { type: 'range', class: 'g-range', id: 'ct-range', min: '0', max: '100', step: '0.1', 'aria-label': 'Cut height' });
  const keepTop = el('input', { type: 'checkbox', id: 'ct-keep-top', checked: true });
  const keepBottom = el('input', { type: 'checkbox', id: 'ct-keep-bottom', checked: true });
  const flipTop = el('input', { type: 'checkbox', id: 'ct-flip', checked: true });
  const cutBtn = el('button', { type: 'button', class: 'g-btn is-filled', id: 'ct-go', dataset: { g: 'cta' } }, Kit.icon('cut', 18), 'Cut');
  const cutNote = el('p', { class: 'g-cap', id: 'ct-note', 'aria-live': 'polite' });
  const check = (input, text) => el('label', { class: 'g-tp-lock' }, input, el('span', { text }));
  // Paint
  const kindSeg = el('div', { class: 'g-seg', id: 'pt-kind', role: 'group', 'aria-label': 'What to paint' },
    ...Object.entries(Pt.KINDS).map(([k, d]) => el('button', { type: 'button', id: `pt-kind-${k}`, 'aria-pressed': String(k === paintState.kind), dataset: { kind: k }, text: d.label })));
  const paintValues = el('div', { class: 'g-pt-values', id: 'pt-values', role: 'group', 'aria-label': 'Paint with' });
  const paintR = num('pt-r', 'Brush size', 'mm', { step: '0.5', min: String(Pt.MIN_RADIUS), max: String(Pt.MAX_RADIUS) });
  const paintRange = el('input', { type: 'range', class: 'g-range', id: 'pt-range', min: String(Pt.MIN_RADIUS), max: '20', step: '0.5', 'aria-label': 'Brush size' });
  const paintCount = el('p', { class: 'g-cap', id: 'pt-count', 'aria-live': 'polite' });
  const paintNote = el('p', { class: 'g-cap g-tp-warn', id: 'pt-note' });
  const paintClear = el('button', { type: 'button', class: 'g-btn is-text', id: 'pt-clear' }, Kit.icon('trash', 18), 'Clear this painting');
  // Text
  const textIn = el('input', { class: 'g-field', id: 'tx-text', type: 'text', maxlength: String(Tx.MAX_CHARS), 'aria-label': 'Text', placeholder: 'Type the text', spellcheck: 'false' });
  const fontSel = el('select', { id: 'tx-font', 'aria-label': 'Font' }, ...Tx.FONTS.map((f) => el('option', { value: f, text: f === 'sans-serif' ? 'Sans serif (the system\'s)' : f === 'serif' ? 'Serif (the system\'s)' : f === 'monospace' ? 'Monospace (the system\'s)' : f })));
  const txSize = num('tx-size', 'Letter height', 'mm', { step: '1', min: String(Tx.LIMITS.size[0]), max: String(Tx.LIMITS.size[1]) });
  const txDepth = num('tx-depth', 'Depth', 'mm', { step: '0.5', min: String(Tx.LIMITS.depth[0]), max: String(Tx.LIMITS.depth[1]) });
  const txBold = el('input', { type: 'checkbox', id: 'tx-bold' });
  const txItalic = el('input', { type: 'checkbox', id: 'tx-italic' });
  const txGo = el('button', { type: 'button', class: 'g-btn is-filled', id: 'tx-go', dataset: { g: 'cta' } }, Kit.icon('plus', 18), 'Add text');
  const txNote = el('p', { class: 'g-cap', id: 'tx-note', 'aria-live': 'polite' });

  const panels = {
    move: el('div', { class: 'g-tp-body', id: 'tp-move' }, el('div', { class: 'g-tp-grid' }, moveX.row, moveY.row), el('div', { class: 'g-tp-acts' }, centreBtn)),
    rotate: el('div', { class: 'g-tp-body', id: 'tp-rotate' }, el('div', { class: 'g-tp-grid' }, rotX.row, rotY.row, rotZ.row), el('div', { class: 'g-tp-acts' }, turnBtn, flatBtn)),
    scale: el('div', { class: 'g-tp-body', id: 'tp-scale' },
      el('div', { class: 'g-tp-grid g-tp-two' }, scX.row, szX.row, scY.row, szY.row, scZ.row, szZ.row),
      el('label', { class: 'g-tp-lock' }, lock, Kit.icon('lock', 16), el('span', { text: 'Keep proportions' })),
      el('div', { class: 'g-tp-acts' }, scaleReset)),
    face: el('div', { class: 'g-tp-body', id: 'tp-face' }, faceNote, el('div', { class: 'g-tp-acts' }, autoBtn)),
    measure: el('div', { class: 'g-tp-body', id: 'tp-measure' }, el('div', { class: 'g-tp-readout', 'aria-live': 'polite' }, msLength, msAxes), el('div', { class: 'g-tp-acts' }, msClear)),
    cut: el('div', { class: 'g-tp-body', id: 'tp-cut' },
      el('label', { class: 'g-tp-field g-tp-wide' }, el('span', { class: 'g-tp-axis', text: 'Z' }), cutH.input, el('span', { class: 'g-tp-unit', text: 'mm' })),
      cutRange,
      check(keepTop, 'Keep the top part'),
      check(keepBottom, 'Keep the bottom part'),
      check(flipTop, 'Turn the top part over onto its cut face'),
      cutNote,
      el('div', { class: 'g-tp-acts' }, cutBtn)),
    paint: el('div', { class: 'g-tp-body', id: 'tp-paint' },
      kindSeg, paintValues,
      el('label', { class: 'g-tp-field g-tp-wide' }, el('span', { class: 'g-tp-axis' }, Kit.icon('brush', 16)), paintR.input, el('span', { class: 'g-tp-unit', text: 'mm' })),
      paintRange, paintCount, paintNote,
      el('div', { class: 'g-tp-acts' }, paintClear)),
    text: el('div', { class: 'g-tp-body', id: 'tp-text' },
      textIn, fontSel,
      el('div', { class: 'g-tp-grid g-tp-two' },
        el('label', { class: 'g-tp-field' }, el('span', { class: 'g-tp-axis' }, Kit.icon('text', 16)), txSize.input, el('span', { class: 'g-tp-unit', text: 'mm' })),
        el('label', { class: 'g-tp-field' }, el('span', { class: 'g-tp-axis' }, Kit.icon('layers', 16)), txDepth.input, el('span', { class: 'g-tp-unit', text: 'mm' }))),
      check(txBold, 'Bold'), check(txItalic, 'Italic'),
      txNote,
      el('div', { class: 'g-tp-acts' }, txGo)),
  };
  const panelTitle = el('h3', { id: 'tp-title', text: 'Move' });
  const panelIcon = el('span', { class: 'g-tp-ic', id: 'tp-icon' });
  const panelHelp = el('p', { class: 'g-cap', id: 'tp-help' });
  const panelClose = el('button', { type: 'button', class: 'g-ibtn', id: 'tp-close', 'aria-label': 'Close the tool', title: 'Close (Esc)' }, Kit.icon('x', 18));
  const panelNone = el('p', { class: 'g-cap', id: 'tp-none', text: 'Pick an object on the plate or in the list first.', hidden: true });
  const panel = el('section', { class: 'g-hud g-toolpanel', id: 'tool-panel', 'aria-labelledby': 'tp-title', hidden: true, dataset: { g: 'hud' } },
    el('div', { class: 'g-tp-head' }, panelIcon, panelTitle, el('span', { class: 'g-spacer' }), panelClose),
    panelHelp, panelNone, panels.move, panels.rotate, panels.scale, panels.face, panels.measure, panels.cut, panels.paint, panels.text);
  panelClose.addEventListener('click', () => setTool(null));
  $('prepare-stage').append(rail, panel);
  Kit.dropdown(fontSel);

  function setTool(id) {
    if (state.tool === 'measure' && id !== 'measure') clearMeasure();
    if (state.tool === 'cut' && id !== 'cut' && ui.plateViewer && ui.plateViewer.setMarks) ui.plateViewer.setMarks([]);
    const wasPaint = state.tool === 'paint';
    state.tool = id;
    if (wasPaint !== (id === 'paint')) drawView();
    if (id === 'text') textFor();
    renderTools();
    if (id) {
      const t = TOOLS.find((x) => x.id === id);
      panelTitle.textContent = t.label;
      panelIcon.replaceChildren(Kit.icon(t.icon, 20));
      panelHelp.textContent = t.help;
    }
  }

  // Number fields show the picked object's values, except the one being typed in.
  function show(input, v) { if (document.activeElement !== input) input.value = String(v); }
  function renderTools() {
    const o = picked();
    for (const t of TOOLS) {
      const on = state.tool === t.id;
      toolButtons[t.id].setAttribute('aria-pressed', String(on));
      toolButtons[t.id].disabled = !state.objects.length && t.id !== 'text';
    }
    undoBtn.disabled = !state.past.length;
    redoBtn.disabled = !state.future.length;
    arrangeBtn.disabled = !state.objects.length;
    panel.hidden = !state.tool;
    if (!state.tool) return;
    // Measure works without a picked object; the other tools work on the picked one.
    const free = state.tool === 'measure' || state.tool === 'text';
    panelNone.hidden = !!o || free;
    for (const [id, body] of Object.entries(panels)) body.hidden = id !== state.tool || (!o && !free);
    renderMeasure();
    renderCut();
    renderPaint();
    renderText();
    if (!o) return;
    const b = bounds(o);
    show(moveX.input, round((b.min[0] + b.max[0]) / 2));
    show(moveY.input, round((b.min[1] + b.max[1]) / 2));
    show(rotX.input, round(o.rot[0])); show(rotY.input, round(o.rot[1])); show(rotZ.input, round(o.rot[2]));
    show(scX.input, round(o.scale[0] * 100)); show(scY.input, round(o.scale[1] * 100)); show(scZ.input, round(o.scale[2] * 100));
    show(szX.input, round(b.size[0])); show(szY.input, round(b.size[1])); show(szZ.input, round(b.size[2]));
  }

  const val = (input) => (input.value.trim() === '' || !Number.isFinite(Number(input.value)) ? null : Number(input.value));
  // Moving by the middle of the footprint, which is where the fields say the object is.
  function moveTo(axis, v) {
    change((o) => { const b = bounds(o); o[axis] += v - (b.min[axis === 'x' ? 0 : 1] + b.max[axis === 'x' ? 0 : 1]) / 2; });
  }
  moveX.input.addEventListener('change', () => { const v = val(moveX.input); if (v !== null) moveTo('x', v); });
  moveY.input.addEventListener('change', () => { const v = val(moveY.input); if (v !== null) moveTo('y', v); });
  [rotX, rotY, rotZ].forEach((f, k) => f.input.addEventListener('change', () => {
    const v = val(f.input);
    if (v !== null) change((o) => { o.rot[k] = P.angle(v); });
  }));
  function setScale(k, factor) {
    change((o) => {
      const f = Math.min(P.MAX_SCALE, Math.max(P.MIN_SCALE, factor));
      if (lock.checked) { const r = f / o.scale[k]; o.scale = o.scale.map((s) => s * r); } else o.scale[k] = f;
    });
  }
  [scX, scY, scZ].forEach((f, k) => f.input.addEventListener('change', () => {
    const v = val(f.input);
    if (v !== null && v > 0) setScale(k, v / 100);
  }));
  [szX, szY, szZ].forEach((f, k) => f.input.addEventListener('change', () => {
    const v = val(f.input), o = picked();
    if (v === null || v <= 0 || !o) return;
    const now = bounds(o).size[k];
    if (now > 0) setScale(k, o.scale[k] * (v / now));
  }));
  centreBtn.addEventListener('click', centre);
  turnBtn.addEventListener('click', () => change((o) => { o.rot[2] = P.angle(o.rot[2] + 90); }));
  flatBtn.addEventListener('click', () => change((o) => { o.rot = [0, 0, 0]; }));
  scaleReset.addEventListener('click', () => change((o) => { o.scale = [1, 1, 1]; }));

  // Lay on face and Auto orient keep the object where it was on the plate: only its turn changes,
  // and the middle of its footprint stays put.
  function turnTo(o, rot, record = true) {
    const b = bounds(o);
    const mx = (b.min[0] + b.max[0]) / 2, my = (b.min[1] + b.max[1]) / 2;
    if (record) commit();
    o.rot = rot.map((a) => round(a, 3));
    Object.assign(o, P.cleanItem(o));
    const n = bounds(o);
    o.x += mx - (n.min[0] + n.max[0]) / 2;
    o.y += my - (n.min[1] + n.max[1]) / 2;
    render();
  }
  autoBtn.addEventListener('click', () => {
    const o = picked();
    if (!o) return;
    const rot = P.orient(o, o.mesh.positions, o.mesh.indices);
    if (!rot) { faceNote.textContent = `${o.name} already sits on its biggest flat side.`; return; }
    turnTo(o, rot);
    faceNote.textContent = `${o.name} now sits on its biggest flat side.`;
  });

  // ---------- Measure ----------
  const measureState = { a: null, b: null };
  function clearMeasure() {
    measureState.a = null; measureState.b = null;
    if (ui.plateViewer && ui.plateViewer.setMarks) ui.plateViewer.setMarks([]);
    renderMeasure();
  }
  msClear.addEventListener('click', clearMeasure);
  const cross3 = (p, r = 4) => [[[p[0] - r, p[1], p[2]], [p[0] + r, p[1], p[2]]], [[p[0], p[1] - r, p[2]], [p[0], p[1] + r, p[2]]], [[p[0], p[1], p[2] - r], [p[0], p[1], p[2] + r]]];
  function renderMeasure() {
    const { a, b } = measureState;
    if (!a) { msLength.textContent = 'Pick the first point'; msAxes.replaceChildren(); }
    else if (!b) { msLength.textContent = 'Now pick the second point'; msAxes.replaceChildren(); }
    else {
      const m = P.measure(a, b);
      msLength.textContent = `${fmt(m.length, 2)} mm`;
      msAxes.replaceChildren(...[['X', m.dx], ['Y', m.dy], ['Z', m.dz]].map(([k, v]) =>
        el('span', { class: `g-tp-ax is-${k.toLowerCase()}` }, el('b', { text: k }), el('span', { text: `${fmt(v, 2)} mm` }))));
    }
    if (state.tool === 'measure' && ui.plateViewer && ui.plateViewer.setMarks) {
      const segs = [];
      if (a) segs.push(...cross3(a));
      if (b) segs.push(...cross3(b), [a, b]);
      ui.plateViewer.setMarks(segs);
    }
  }
  // ---------- Cut ----------
  // The cut goes flat across the picked object at a height above the plate. The parts become new
  // objects with their turn and scale baked in; the bottom part stays where it was, the top part
  // goes into a free spot, turned over onto its cut face unless that is switched off.
  const cutState = { key: '', h: 0 };
  function renderCut() {
    const o = picked();
    const marks = ui.plateViewer && ui.plateViewer.setMarks;
    if (state.tool !== 'cut' || !o) { if (state.tool === 'cut' && marks) ui.plateViewer.setMarks([]); return; }
    const b = bounds(o);
    const top = b.size[2];
    const key = `${o.id}|${o.lbKey}`;
    if (cutState.key !== key) { cutState.key = key; cutState.h = round(top / 2, 1); }
    cutState.h = Math.min(Math.max(cutState.h, 0), top);
    cutRange.max = String(round(top, 1));
    cutH.input.max = String(round(top, 1));
    show(cutH.input, round(cutState.h, 2));
    if (document.activeElement !== cutRange) cutRange.value = String(cutState.h);
    const inside = cutState.h > 0 && cutState.h < top;
    cutBtn.disabled = !inside || (!keepTop.checked && !keepBottom.checked);
    cutNote.textContent = !inside ? `Pick a height between 0 and ${fmt(top)} mm.`
      : !keepTop.checked && !keepBottom.checked ? 'Keep at least one of the two parts.'
        : `Cuts ${o.name} ${fmt(cutState.h)} mm above the plate.`;
    if (marks) {
      const m = 6, z = cutState.h;
      const x0 = b.min[0] - m, x1 = b.max[0] + m, y0 = b.min[1] - m, y1 = b.max[1] + m;
      ui.plateViewer.setMarks([
        [[x0, y0, z], [x1, y0, z]], [[x1, y0, z], [x1, y1, z]], [[x1, y1, z], [x0, y1, z]], [[x0, y1, z], [x0, y0, z]],
        [[x0, y0, z], [x1, y1, z]], [[x1, y0, z], [x0, y1, z]],
      ]);
    }
  }
  function setCutHeight(v) {
    if (v === null || !Number.isFinite(v)) return;
    cutState.h = v;
    renderCut();
  }
  cutH.input.addEventListener('change', () => setCutHeight(val(cutH.input)));
  cutRange.addEventListener('input', () => setCutHeight(Number(cutRange.value)));
  for (const c of [keepTop, keepBottom, flipTop]) c.addEventListener('change', renderCut);

  // One part of a cut as a new object, placed where that part was in the old object.
  function partOf(o, part, label) {
    const local = P.localize(part.positions);
    return {
      id: state.nextId++, path: o.path, name: `${o.name} (${label})`, made: true,
      mesh: { positions: local.positions, indices: part.indices },
      volume: C.volume(part.positions, part.indices), triangles: part.indices.length / 3,
      x: o.x + local.centre[0], y: o.y + local.centre[1], rot: [0, 0, 0], scale: [1, 1, 1], shown: true, plate: o.plate,
      paint: Pt.follow(o.paint, part.source),
    };
  }
  function cutPicked() {
    const o = picked();
    if (!o || cutBtn.disabled) return;
    const b = bounds(o);
    const room = (keepTop.checked ? 1 : 0) + (keepBottom.checked ? 1 : 0) - 1;
    if (state.objects.length + room > P.MAX_OBJECTS) { Kit.toast(`A plate holds up to ${P.MAX_OBJECTS} objects here.`, { error: true }); return; }
    const baked = C.bake(o.mesh.positions, P.linear(o));
    const r = C.cut(baked, o.mesh.indices, o.lb.min[2] + cutState.h);
    if (!r.lower || !r.upper) { Kit.toast('The cut misses the object. Pick a height inside it.', { error: true }); return; }
    commit();
    const i = state.all.indexOf(o);
    const made = [];
    if (keepBottom.checked) made.push(partOf(o, r.lower, 'bottom'));
    const top = keepTop.checked ? partOf(o, r.upper, 'top') : null;
    if (top) {
      if (flipTop.checked) top.rot = [180, 0, 0];
      made.push(top);
    }
    state.all.splice(i, 1, ...made);
    if (top && keepBottom.checked) {
      const tb = bounds(top);
      const spot = freeSpot(tb.size[0], tb.size[1], top);
      if (spot) { top.x += spot[0] - (tb.min[0] + tb.max[0]) / 2; top.y += spot[1] - (tb.min[1] + tb.max[1]) / 2; }
      else { top.x = b.max[0] + P.GAP + tb.size[0] / 2 - (tb.min[0] + tb.max[0]) / 2 + top.x; }
    }
    state.selected = made[0].id;
    cutState.key = '';
    render();
    const what = made.length === 2 ? `Cut ${o.name} into two parts.` : `Cut ${o.name} and kept the ${top ? 'top' : 'bottom'} part.`;
    if (r.open) Kit.toast(`${what} The model has gaps, so the cut faces may have holes.`, { tone: 'warn', action: { label: 'Undo', icon: 'undo', run: undo } });
    else Kit.toast(what, { action: { label: 'Undo', icon: 'undo', run: undo } });
  }
  cutBtn.addEventListener('click', cutPicked);

  // ---------- Painting ----------
  // A round brush paints the triangles of an object whose middle it reaches, with the value
  // picked: supports here or none, the seam here or not, or an Ink slot. Shift rubs out.
  const inksNow = () => (ui.preparePanel && ui.preparePanel.inks ? ui.preparePanel.inks() : []);
  function renderPaint() {
    if (state.tool !== 'paint') return;
    for (const b of kindSeg.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.kind === paintState.kind));
    const inks = inksNow();
    const choices = paintState.kind === 'colour'
      ? inks.map((ink) => ({ value: ink.slot, label: `${ink.slot} ${ink.short}`, swatch: ink.colour }))
      : Pt.KINDS[paintState.kind].values.map((x) => ({ value: x.value, label: x.label, icon: x.icon, dot: x.color }));
    if (!choices.some((c) => c.value === paintState.value) && paintState.value !== 0) paintState.value = choices.length ? choices[0].value : 0;
    const key = `${paintState.kind}|${choices.map((c) => `${c.value}${c.label}${c.swatch || ''}`).join(',')}|${paintState.value}`;
    if (paintValues.dataset.key !== key) {
      paintValues.dataset.key = key;
      paintValues.replaceChildren(...choices.map((c) => el('button', { type: 'button', class: 'g-pt-value', 'aria-pressed': String(c.value === paintState.value), dataset: { value: String(c.value) }, title: c.label },
        c.swatch ? el('i', { class: 'g-pt-swatch', style: { background: c.swatch } }) : el('i', { class: 'g-pt-swatch', style: { background: `rgb(${c.dot.map((v) => Math.round(v * 255)).join(',')})` } }),
        el('span', { text: c.label }))),
      el('button', { type: 'button', class: 'g-pt-value', id: 'pt-erase', 'aria-pressed': String(paintState.value === 0), dataset: { value: '0' }, title: 'Rub out' }, Kit.icon('eraser', 16), el('span', { text: 'Rub out' })));
    }
    show(paintR.input, paintState.radius);
    if (document.activeElement !== paintRange) paintRange.value = String(Math.min(paintState.radius, 20));
    const o = picked();
    const shown = state.objects.filter((x) => x.paint && Pt.painted(x.paint, paintState.kind));
    paintClear.disabled = !(o && o.paint && Pt.painted(o.paint, paintState.kind));
    if (!o) { paintCount.textContent = 'Drag over an object to paint it.'; }
    else if (!o.paint || !Pt.painted(o.paint, paintState.kind)) paintCount.textContent = `Nothing on ${o.name} is painted for ${Pt.KINDS[paintState.kind].label.toLowerCase()} yet.`;
    else {
      const c = Pt.counts(o.paint[paintState.kind]);
      const names = paintState.kind === 'colour' ? Object.fromEntries(inks.map((i) => [i.slot, `Ink ${i.slot}`]))
        : Object.fromEntries(Pt.KINDS[paintState.kind].values.map((x) => [x.value, x.label.toLowerCase()]));
      paintCount.textContent = `${o.name}: ${Object.entries(c).map(([v, n]) => `${fmt(n, 0)} faces ${names[v] || `Ink ${v}`}`).join(', ')}.`;
    }
    const missing = [...new Set(state.objects.flatMap((x) => Pt.missingInks(x.paint, inks.length)))];
    paintNote.textContent = missing.length
      ? `Ink ${missing.join(', ')} is painted but not set up in Prepare's Ink card. Add the slot there.`
      : shown.length ? 'The painting stays with the plate. The slicing engines do not use it yet.' : '';
    paintNote.hidden = !paintNote.textContent;
  }
  kindSeg.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-kind]');
    if (!b) return;
    paintState.kind = b.dataset.kind;
    paintState.value = paintState.kind === 'colour' ? 1 : 1;
    drawView();
    renderPaint();
  });
  paintValues.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-value]');
    if (!b) return;
    paintState.value = Number(b.dataset.value);
    renderPaint();
  });
  const setRadius = (v) => { if (v !== null && Number.isFinite(v)) { paintState.radius = Pt.clampRadius(v); renderPaint(); } };
  paintR.input.addEventListener('change', () => setRadius(val(paintR.input)));
  paintRange.addEventListener('input', () => setRadius(Number(paintRange.value)));
  paintClear.addEventListener('click', () => {
    const o = picked();
    if (!o || !o.paint) return;
    commit();
    o.paint[paintState.kind].fill(0);
    if (!Pt.anyPainted(o.paint)) o.paint = null;
    render();
    Kit.toast(`Cleared the ${Pt.KINDS[paintState.kind].label.toLowerCase()} painting on ${o.name}.`, { action: { label: 'Undo', icon: 'undo', run: undo } });
  });
  // The middles of an object's triangles once turned and scaled, kept until those change.
  function mids(o) {
    bounds(o);
    if (o.midsKey !== o.lbKey) { o.mids = Pt.centroids(o.mesh.positions, o.mesh.indices, P.linear(o)); o.midsKey = o.lbKey; }
    return o.mids;
  }
  function paintAt(o, hit, rubOut) {
    const b = bounds(o);
    if (!o.paint) o.paint = Pt.empty(o.mesh.indices.length / 3);
    const p = [hit.point[0] - o.x, hit.point[1] - o.y, hit.point[2] - b.lift];
    const tris = Pt.reach(mids(o), p, paintState.radius);
    tris.push(hit.tri);
    return Pt.apply(o.paint[paintState.kind], tris, rubOut ? 0 : paintState.value);
  }

  // ---------- Text ----------
  // Text is drawn in the font on a hidden canvas, traced and raised into a solid object. A picked
  // text object shows its own settings, and Update text makes it again in place.
  const PX = 128; // the height the letters are drawn at, in pixels
  function textFor() {
    const o = picked();
    const t = Tx.clean(o && o.text ? o.text : { text: textIn.value || 'Bambu', font: fontSel.value, size: val(txSize.input) || 10, depth: val(txDepth.input) || 2, bold: txBold.checked, italic: txItalic.checked });
    textIn.value = t.text;
    fontSel.value = t.font;
    txSize.input.value = String(t.size); txDepth.input.value = String(t.depth);
    txBold.checked = t.bold; txItalic.checked = t.italic;
  }
  function renderText() {
    if (state.tool !== 'text') return;
    const o = picked();
    const editing = !!(o && o.text);
    txGo.replaceChildren(Kit.icon(editing ? 'refresh' : 'plus', 18), el('span', { text: editing ? 'Update text' : 'Add text' }));
    txGo.disabled = !textIn.value.trim();
    if (!txNote.dataset.busy) txNote.textContent = editing ? `Changes ${o.name} in place.` : 'Adds the text as a new object on this plate.';
  }
  textIn.addEventListener('input', renderText);
  async function draw(t) {
    const font = `${t.italic ? 'italic ' : ''}${t.bold ? '700' : '500'} ${PX}px ${/^(sans-serif|serif|monospace)$/.test(t.font) ? t.font : `"${t.font}"`}`;
    if (document.fonts && document.fonts.load) await document.fonts.load(font, t.text).catch(() => {});
    const c = document.createElement('canvas');
    const g = c.getContext('2d', { willReadFrequently: true });
    g.font = font;
    const pad = Math.ceil(PX * 0.3);
    const w = Math.min(16000, Math.ceil(g.measureText(t.text).width) + pad * 2);
    const h = Math.ceil(PX * 1.5) + pad;
    c.width = w; c.height = h;
    g.font = font;
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#fff';
    g.fillText(t.text, pad, pad + PX);
    const data = g.getImageData(0, 0, w, h).data;
    const alpha = new Uint8Array(w * h);
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
    // Letter height: the font's size, as the em the text was drawn at.
    return Tx.solid(alpha, w, h, t.size / PX, t.depth);
  }
  async function placeText() {
    const t = Tx.clean({ text: textIn.value, font: fontSel.value, size: val(txSize.input), depth: val(txDepth.input), bold: txBold.checked, italic: txItalic.checked });
    if (!t.text.trim()) return;
    const o = picked();
    const editing = !!(o && o.text);
    if (!editing && state.objects.length >= P.MAX_OBJECTS) { Kit.toast(`A plate holds up to ${P.MAX_OBJECTS} objects here.`, { error: true }); return; }
    txGo.disabled = true;
    txNote.dataset.busy = '1';
    txNote.textContent = 'Making the letters';
    let mesh = null;
    try { mesh = await draw(t); } finally { delete txNote.dataset.busy; txGo.disabled = false; }
    if (!mesh || !mesh.indices.length) { txNote.textContent = 'That text has no letters to raise. Try other characters or another font.'; return; }
    const local = P.localize(mesh.positions);
    const name = `Text "${t.text.trim().length > 24 ? `${t.text.trim().slice(0, 24)}…` : t.text.trim()}"`;
    commit();
    const made = {
      id: editing ? o.id : state.nextId++, path: null, name, made: true, text: t,
      mesh: { positions: local.positions, indices: mesh.indices },
      volume: C.volume(local.positions, mesh.indices), triangles: mesh.indices.length / 3,
      x: state.bed / 2, y: state.bed / 2, rot: [0, 0, 0], scale: [1, 1, 1], shown: true, plate: state.plate,
    };
    if (editing) {
      const b = bounds(o);
      Object.assign(made, { x: o.x, y: o.y, rot: [...o.rot], scale: [...o.scale], shown: o.shown });
      state.all.splice(state.all.indexOf(o), 1, made);
      const n = bounds(made);
      made.x += (b.min[0] + b.max[0]) / 2 - (n.min[0] + n.max[0]) / 2;
      made.y += (b.min[1] + b.max[1]) / 2 - (n.min[1] + n.max[1]) / 2;
    } else {
      state.all.push(made);
      const b = bounds(made);
      const spot = freeSpot(b.size[0], b.size[1], made);
      if (spot) { made.x += spot[0] - (b.min[0] + b.max[0]) / 2; made.y += spot[1] - (b.min[1] + b.max[1]) / 2; }
    }
    state.selected = made.id;
    render();
    txNote.textContent = editing ? `Updated ${name}.` : `Added ${name} to the plate.`;
    if (!editing) Kit.toast(`Added ${name} to the plate.`, { action: { label: 'Undo', icon: 'undo', run: undo } });
  }
  txGo.addEventListener('click', () => { placeText().catch((err) => Kit.toast(`The text could not be made: ${err.message || err}`, { error: true })); });
  textIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); txGo.click(); } });

  // The nearest face of a shown object under the pointer: { o, hit }, or null.
  function faceUnder(ray) {
    let best = null;
    for (const o of state.objects) {
      if (!o.shown) continue;
      const b = bounds(o);
      if (P.hitBox(ray, b.min, b.max) === null) continue;
      const hit = P.hitFace(ray, o, b.lift, o.mesh.positions, o.mesh.indices);
      if (hit && (!best || hit.t < best.hit.t)) best = { o, hit };
    }
    return best;
  }

  // ---------- Pointer on the 3D view ----------
  function hooks() {
    return {
      down(ray, e) {
        if (!ray) return false;
        if (state.tool === 'paint') {
          const f = faceUnder(ray);
          if (!f) return false;
          if (state.selected !== f.o.id) state.selected = f.o.id;
          paintState.stroke = { before: snapshot(), o: f.o, changed: 0, rubOut: !!(e && e.shiftKey) };
          paintState.stroke.changed += paintAt(f.o, f.hit, paintState.stroke.rubOut);
          drawView();
          return true;
        }
        if (state.tool === 'face') {
          const f = faceUnder(ray);
          if (!f) return false;
          state.selected = f.o.id;
          turnTo(f.o, P.layDown(f.o, f.hit.normal));
          faceNote.textContent = `That face of ${f.o.name} is now flat on the plate.`;
          return true;
        }
        if (state.tool === 'measure') {
          const f = faceUnder(ray);
          const ground = P.hitPlane(ray, 0);
          const point = f ? f.hit.point : ground ? [ground[0], ground[1], 0] : null;
          if (!point) return false;
          if (!measureState.a || measureState.b) { measureState.a = point; measureState.b = null; } else measureState.b = point;
          renderMeasure();
          return true;
        }
        const id = P.pick(ray, state.objects.filter((o) => o.shown).map(bounds));
        if (id === null) return false;
        if (state.selected !== id) { state.selected = id; render({ changed: false }); }
        const o = picked();
        const at = P.hitPlane(ray, 0);
        if (!at) return false;
        drag = { before: snapshot(), dx: o.x - at[0], dy: o.y - at[1], moved: false };
        return true;
      },
      move(ray) {
        const st = paintState.stroke;
        if (st) {
          const b = ray && bounds(st.o);
          const hit = b && P.hitBox(ray, b.min, b.max) !== null ? P.hitFace(ray, st.o, b.lift, st.o.mesh.positions, st.o.mesh.indices) : null;
          if (hit) { const n = paintAt(st.o, hit, st.rubOut); if (n) { st.changed += n; drawView(); } }
          return;
        }
        const o = picked();
        const at = ray && P.hitPlane(ray, 0);
        if (!drag || !o || !at) return;
        o.x = round(at[0] + drag.dx, 2);
        o.y = round(at[1] + drag.dy, 2);
        drag.moved = true;
        drawView();
        renderTools();
      },
      up() {
        const st = paintState.stroke;
        paintState.stroke = null;
        if (st) {
          if (st.changed) commit(st.before);
          if (st.o.paint && !Pt.anyPainted(st.o.paint)) st.o.paint = null;
          render({ changed: !!st.changed });
          return;
        }
        const d = drag;
        drag = null;
        if (d && d.moved) { commit(d.before); render(); }
      },
      click(ray) {
        if (state.tool === 'face' || state.tool === 'measure' || state.tool === 'paint') return;
        const id = ray ? P.pick(ray, state.objects.filter((o) => o.shown).map(bounds)) : null;
        if (id !== state.selected) { state.selected = id; render({ changed: false }); }
      },
    };
  }
  if (ui.plateViewer) ui.plateViewer.hooks = hooks();

  // ---------- Keys ----------
  document.addEventListener('keydown', (e) => {
    if ($('ws-prepare').hidden || e.defaultPrevented) return;
    const t = e.target;
    if (t && (t.closest('input, textarea, select, [contenteditable=true]') || t.closest('dialog, .g-dialog'))) return;
    if (document.querySelector('dialog[open]')) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    let done = true;
    if (ctrl && k === 'z' && !e.shiftKey) undo();
    else if (ctrl && (k === 'y' || (k === 'z' && e.shiftKey))) redo();
    else if (ctrl && k === 'd') duplicate();
    else if (ctrl && e.shiftKey && k === 'c') centre();
    else if (ctrl || e.altKey) done = false;
    else if (k === 'delete' || k === 'backspace') remove();
    else if (KEYS[k]) { if (state.objects.length || KEYS[k] === 'text') setTool(state.tool === KEYS[k] ? null : KEYS[k]); }
    else if (k === 'a') arrangeAll();
    else if (k === 'escape' && state.tool) setTool(null);
    else if (state.tool === 'move' && picked() && e.key.startsWith('Arrow')) {
      const step = e.shiftKey ? 10 : 1;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
      change((o) => { o.x += d[0]; o.y += d[1]; });
    } else done = false;
    if (done) e.preventDefault();
  });

  ui.addCommand({ label: 'Arrange all objects on the plate', when: () => state.objects.length > 0, run: () => { ui.showWorkspace('prepare'); arrangeAll(); } });
  ui.addCommand({ label: 'Move the picked object', when: () => !!picked(), run: () => { ui.showWorkspace('prepare'); setTool('move'); } });
  ui.addCommand({ label: 'Rotate the picked object', when: () => !!picked(), run: () => { ui.showWorkspace('prepare'); setTool('rotate'); } });
  ui.addCommand({ label: 'Scale the picked object', when: () => !!picked(), run: () => { ui.showWorkspace('prepare'); setTool('scale'); } });
  ui.addCommand({ label: 'Lay the picked object on a face', when: () => !!picked(), run: () => { ui.showWorkspace('prepare'); setTool('face'); } });
  ui.addCommand({ label: 'Auto orient the picked object', when: () => !!picked(), run: () => { ui.showWorkspace('prepare'); setTool('face'); autoBtn.click(); } });
  ui.addCommand({ label: 'Cut the picked object', when: () => !!picked(), run: () => { ui.showWorkspace('prepare'); setTool('cut'); } });
  ui.addCommand({ label: 'Paint supports on the plate', when: () => state.objects.length > 0, run: () => { ui.showWorkspace('prepare'); paintState.kind = 'supports'; setTool('paint'); } });
  ui.addCommand({ label: 'Paint the seam on the plate', when: () => state.objects.length > 0, run: () => { ui.showWorkspace('prepare'); paintState.kind = 'seam'; setTool('paint'); } });
  ui.addCommand({ label: 'Paint colours with the Ink slots', when: () => state.objects.length > 0, run: () => { ui.showWorkspace('prepare'); paintState.kind = 'colour'; setTool('paint'); } });
  ui.addCommand({ label: 'Add text to the plate', run: () => { ui.showWorkspace('prepare'); setTool('text'); } });
  ui.addCommand({ label: 'Measure on the plate', when: () => state.objects.length > 0, run: () => { ui.showWorkspace('prepare'); setTool('measure'); } });
  ui.addCommand({ label: 'Add a plate', when: () => state.all.length > 0 && state.plates.length < MAX_PLATES, run: () => { ui.showWorkspace('prepare'); addPlate(); } });
  ui.addCommand({ label: 'Move the picked object to a new plate', when: () => !!picked(), run: () => { ui.showWorkspace('prepare'); moveToPlate('new'); } });
  ui.addCommand({ label: 'Delete the plate shown now', when: () => state.plates.length > 1, run: () => { ui.showWorkspace('prepare'); deletePlate(state.plate); } });
  ui.addCommand({ label: 'Show the next plate', when: () => state.plates.length > 1, run: () => { ui.showWorkspace('prepare'); showPlate(state.plates[(state.plates.indexOf(state.plate) + 1) % state.plates.length]); } });
  ui.addCommand({ label: 'Undo the last change on the plate', when: () => state.past.length > 0, run: undo });
  ui.addCommand({ label: 'Redo on the plate', when: () => state.future.length > 0, run: redo });

  // ---------- What the other scripts ask ----------
  ui.plate = {
    max: P.MAX_OBJECTS,
    load, undo, redo, centre, duplicate, remove, setTool,
    arrange: () => arrangeAll(),
    count: () => state.objects.length,
    total: () => state.all.length,
    // The number of the plate shown now (1 for the first), for the plate line and the slice card.
    number: () => plateNo(),
    plateCount: () => state.plates.length,
    // The other plates an object can move to: [{ id, number }].
    others: () => state.plates.filter((id) => id !== state.plate).map((id) => ({ id, number: plateNo(id) })),
    moveTo: (id) => moveToPlate(id),
    // Prepare's Ink slots changed: colour painting is drawn in the slots' colours.
    inksChanged: () => { drawView(); renderPaint(); },
    addPlate: () => addPlate(),
    showPlate: (id) => showPlate(id),
    // Where each object is on the plate, for the pictures and the tests.
    boxes: () => state.objects.map(bounds),
    full: () => state.objects.length >= P.MAX_OBJECTS,
    title,
    select(id) { state.selected = find(id) ? id : null; render({ changed: false }); },
    toggleShown(id) { const o = find(id); if (o) { o.shown = !o.shown; render({ changed: false }); } },
    setBed(size) {
      const s = Number(size) || 256;
      if (s === state.bed) return;
      // The objects keep their places relative to the middle of the plate.
      const shift = (s - state.bed) / 2;
      for (const o of state.all) { o.x += shift; o.y += shift; }
      state.bed = s;
      render();
    },
    // For a slice: the file to name the result after, and the objects when the main process has
    // to write the plate as one file (more than one object, or one that was moved off the middle,
    // turned or scaled). The engines centre what they are given on the bed.
    layout() {
      // A cut part has no file of its own, so its points go along with it.
      const items = state.objects.map((o) => ({ path: o.path, ...P.cleanItem(o), ...(o.made ? { mesh: { positions: o.mesh.positions, indices: o.mesh.indices } } : {}) }));
      // The painting stays with the plate for now: the engines are given an STL file, which holds none.
      const baked = items.length > 1 || (items.length === 1 && (!P.isPlain(items[0]) || !!items[0].mesh));
      return { path: (items.find((i) => i.path) || {}).path || null, baked, items };
    },
  };
  render({ changed: false });
})();
