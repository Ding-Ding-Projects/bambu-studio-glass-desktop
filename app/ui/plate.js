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
  const Pa = window.BsgParts;
  const el = Kit.el;

  // all: every object on every plate; objects: the ones on the plate shown now. Plates are kept by
  // id in the order they show; a plate's number is its place in that order, as in Bambu Studio.
  const state = {
    all: [], plates: [1], plate: 1, nextPlate: 2, selected: null, tool: null, bed: P.bedGeometry(256), settings: {}, past: [], future: [], nextId: 1, nextPart: 1,
    get objects() { return this.all.filter((o) => o.plate === this.plate); },
  };
  // The painting tool: what is painted (supports, seam or colour), with which value, how wide.
  const paintState = { kind: 'supports', value: 1, radius: 4, stroke: null };
  const partState = { shape: 'box', sel: null };
  const MAX_PLATES = 36;
  const plateNo = (id = state.plate) => state.plates.indexOf(id) + 1;
  const settings = (id = state.plate) => state.settings[id] ||= {
    name: '', locked: false, bedType: '', printSequence: '', spiralMode: null, chamberFirst: false,
    firstLayerSequence: [], otherLayersSequence: [], inkGrouping: [],
  };
  const origin = (id) => P.plateOrigin(plateNo(id) - 1, state.plates.length, state.bed);
  const canGroup = () => state.bed.toolAreas.length >= 2 || /^H2(C|D)/i.test(state.bed.model);
  const slotList = () => ui.preparePanel.inks();
  function editable(id = state.plate) {
    if (!settings(id).locked) return true;
    Kit.toast(`Plate ${plateNo(id)} is locked. Unlock it to make changes.`, { tone: 'warn' });
    return false;
  }
  const HISTORY = 100;
  let drag = null; // an object being dragged on the plate
  const COLOUR = [0.0, 0.68, 0.26];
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
  const snapshot = () => ({ all: state.all.map((o) => ({ ...o, rot: [...o.rot], scale: [...o.scale], paint: Pt.copy(o.paint), parts: Pa.copy(o.parts) })), plates: [...state.plates], plate: state.plate, selected: state.selected, settings: structuredClone(state.settings), bed: state.bed });
  function commit(before = snapshot()) {
    state.past.push(before);
    if (state.past.length > HISTORY) state.past.shift();
    state.future = [];
  }
  function restore(s) {
    state.all = s.all.map((o) => ({ ...o, rot: [...o.rot], scale: [...o.scale], paint: Pt.copy(o.paint), parts: Pa.copy(o.parts) }));
    state.plates = [...s.plates];
    state.settings = structuredClone(s.settings);
    if (s.bed) for (const o of state.all) {
      o.x += (state.bed.width - s.bed.width) / 2;
      o.y += (state.bed.depth - s.bed.depth) / 2;
    }
    state.nextPlate = Math.max(state.nextPlate, ...state.plates.map((p) => p + 1));
    if (state.tool === 'measure') clearMeasure();
    state.plate = s.plate;
    state.selected = find(s.selected)?.plate === state.plate ? s.selected : null;
    if (settings().locked && state.tool !== 'measure') setTool(null);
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
    const inks = slotList();
    const plates = state.plates.map((id, i) => {
      const objects = state.all.filter((o) => o.plate === id);
      const s = settings(id);
      return { id, number: i + 1, origin: origin(id), active: id === state.plate,
        height: Math.max(0, ...objects.map((o) => bounds(o).max[2])), count: objects.length, locked: s.locked,
        customName: !!s.name, name: s.name || 'Plate ' + (i + 1), type: s.bedType || $('opt-plate').value,
        rename: () => editPlate(id, 'name'), focus: () => focus(id) };
    });
    v.setPlates(plates);
    v.setObjects(state.all.filter((o) => o.shown).map((o) => {
      const b = bounds(o), [x, y] = origin(o.plate);
      const on = o.id === state.selected, active = o.plate === state.plate;
      const ink = inks[(o.inkSlot || 1) - 1];
      const colour = ink?.colour ? Pt.rgb(ink.colour) : COLOUR;
      const off = outside(o, b);
      return {
        positions: o.mesh.positions, indices: o.mesh.indices,
        matrix: P.matrix({ ...o, x: o.x + x, y: o.y + y }, b.lift), normal: P.normalMatrix(o),
        color: off ? COLOUR_OFF : !active ? colour.map((c) => .38 + c * .34) : on ? colour.map((c) => Math.min(1, c + .1)) : colour,
        box: on ? { min: [b.min[0] + x, b.min[1] + y, 0.05], max: [b.max[0] + x, b.max[1] + y, b.max[2]] } : null,
        layers: layersOf(o),
        ghosts: (o.parts || []).map((x) => ({ ...Pa.mesh(x), color: Pa.TYPES[x.type].color, on: state.tool === 'parts' && on && x.id === partState.sel })),
      };
    }));
  }

  const nozzleFor = (o) => settings(o.plate).inkGrouping[(o.inkSlot || 1) - 1];
  function outside(o, box) {
    return P.checks([box], P.toolBed(state.bed, nozzleFor(o))).outside.length > 0;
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
    const { overlaps } = P.checks(boxes, state.bed);
    const invalid = state.objects.filter((o, i) => outside(o, boxes[i]));
    // A problem is shown as a toast when it first comes up, then kept quietly up to date.
    const big = state.objects.find((o, i) => boxes[i].size[0] > state.bed.width || boxes[i].size[1] > state.bed.depth);
    const bigKey = big ? `${big.id}` : '';
    if (big) { const b = bounds(big); ui.problems.report('model-too-big', { name: big.name, x: b.size[0], y: b.size[1], bed: state.bed.width, depth: state.bed.depth }, { toast: bigKey !== state.bigKey }); }
    else ui.problems.resolve('model-too-big');
    state.bigKey = bigKey;
    const off = invalid.filter((o) => o !== big);
    const offKey = off.map((o) => o.id).join(',');
    if (off.length) {
      const { width, depth } = state.bed;
      const limited = off.some((o) => {
        const { min, max } = bounds(o);
        return min[0] >= -.01 && min[1] >= -.01 && max[0] <= width + .01 && max[1] <= depth + .01;
      });
      ui.problems.report('off-plate', {
        names: off.map((o) => o.name).join(', '), count: off.length, bed: width, depth, limited,
      }, { toast: offKey !== state.offKey && !drag });
    } else ui.problems.resolve('off-plate');
    if (!drag) state.offKey = offKey;
    let note = '';
    if (invalid.length) note = `${invalid.length} outside the printable area, in a reserved zone or beyond nozzle reach`;
    else if (overlaps.length) note = overlaps.length === 1 ? 'Two objects overlap, so they print joined' : `${overlaps.length} pairs of objects overlap, so they print joined`;
    ui.preparePanel.setObjects(state.objects.map((o, i) => ({ id: o.id, name: o.name, size: boxes[i].size, shown: o.shown, inkSlot: o.inkSlot || 1 })), state.selected, { changed, note });
    renderSelected();
    renderTools();
    renderPlates();
    $('ws-prepare').classList.toggle('is-empty', !state.all.length && state.plates.length === 1);
    if (changed) ui.sessions?.changed();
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
    const inkSlot = o.inkSlot || 1, ink = slotList()[inkSlot - 1];
    const tray = ui.preparePanel.trays ? ui.preparePanel.trays()[inkSlot - 1] : '';
    $('sel-ink').lastElementChild.textContent = 'Ink ' + inkSlot + (ink ? ', ' + ink.name + (tray ? ' (' + tray + ')' : '') : ' · unavailable');
    $('sel-ink').firstElementChild.style.background = ink?.colour || '';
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
    return P.freeSpot(w, d, P.toolBed(state.bed, nozzleFor(skip)), others);
  }

  // model: { path, name, positions, indices, size, volume, triangles } from the engine.
  function load(model, { add = false, importing = false } = {}) {
    if (!importing && add && !editable()) return false;
    if (!importing) commit();
    const local = P.localize(model.positions);
    const o = {
      id: state.nextId++, path: model.path, name: model.name,
      mesh: { positions: local.positions, indices: Uint32Array.from(model.indices) },
      volume: Number(model.volume) || 0, triangles: Number(model.triangles) || model.indices.length / 3,
      x: state.bed.width / 2, y: state.bed.depth / 2, rot: [0, 0, 0], scale: [1, 1, 1], shown: true,
    };
    if (!add) { state.all = []; state.plates = [1]; state.plate = 1; state.nextPlate = 2; state.settings = {}; }
    o.plate = state.plate;
    state.all.push(o);
    if (importing) {
      o.inkSlot = model.inkSlot || 1;
      o.objectId = model.objectId;
      o.instanceId = model.instanceId;
      o.shown = model.shown !== false;
      if (model.text) o.text = Tx.clean(model.text);
      // Settings a Bambu Studio project keeps on this object; they go to the engine with the plate.
      if (model.objectSettings && typeof model.objectSettings === 'object') o.objectSettings = { ...model.objectSettings };
      if (Array.isArray(model.parts)) o.parts = model.parts.slice(0, Pa.MAX).map((x) => Pa.restore(x, state.nextPart++)).filter(Boolean);
      if (model.paint) {
        o.paint = Pt.empty(o.triangles);
        for (const kind of Object.keys(Pt.KINDS)) o.paint[kind].set(model.paint[kind]);
      }
      if (model.rot || model.scale) Object.assign(o, P.cleanItem(model));
    }
    if (importing && Number.isFinite(model.x) && Number.isFinite(model.y)) {
      o.x = model.x;
      o.y = model.y;
    } else if (add || state.bed.exclusions.length) {
      const b = bounds(o);
      const spot = freeSpot(b.size[0], b.size[1], o);
      if (spot) { o.x = spot[0] - (b.min[0] + b.max[0]) / 2 + o.x; o.y = spot[1] - (b.min[1] + b.max[1]) / 2 + o.y; }
      else if (!importing) arrangeAll({ record: false });
    }
    state.selected = o.id;
    if (importing) return;
    render();
    // Undo of the first model on an empty plate is not offered: there is nothing to go back to.
    if (!add && state.past.length && !state.past[state.past.length - 1].all.length) state.past.pop();
  }

  function importProject(plates, show, add, layout, activate) {
    // Validate every face channel before changing the active document or its history.
    for (const p of plates) for (const model of p.objects) {
      if (!model.paint) continue;
      for (const kind of Object.keys(Pt.KINDS)) {
        const values = model.paint[kind];
        const bytes = ArrayBuffer.isView(values) && values.BYTES_PER_ELEMENT === 1;
        if ((!Array.isArray(values) && !bytes) || values.length !== model.indices.length / 3 ||
            values.some((v) => !Number.isInteger(v) || !Pt.allowed(kind, v))) {
          throw new Error('Saved painting does not match the model. The open layout was kept.');
        }
      }
    }
    commit();
    if (activate) {
      // Reapply the trusted profile after validation, before creating its Ink assignments.
      activate();
    } else if (layout?.bed) {
      state.bed = P.bedGeometry(layout.bed);
      ui.plateViewer?.setBed(state.bed);
    }
    state.all = [];
    state.settings = {};
    state.plates = plates.map((_, i) => i + 1);
    state.nextPlate = state.plates.length + 1;
    plates.forEach((p, i) => {
      state.plate = i + 1;
      Object.assign(settings(), p.settings, { name: p.name });
      for (const model of p.objects) load(model, { add: true, importing: true });
    });
    state.plate = Math.max(1, 1 + plates.findIndex((p) => p.index === (show ?? layout?.activePlate)));
    if (add) state.plate = addPlate({ show: false, record: false }) || state.plate;
    // Only a saved Glass layout distinguishes a cleared selection from a new import.
    const selected = layout?.activePlate === state.plate ? layout.selectedObject : undefined;
    state.selected = selected === null ? null : state.objects[Number.isInteger(selected) ? selected : 0]?.id ?? null;
    setTool(null);
    render();
    ui.plateViewer?.resetView();
  }

  function change(fn, { record = true } = {}) {
    const o = picked();
    if (!o || !editable()) return;
    if (record) commit();
    fn(o);
    Object.assign(o, P.cleanItem(o));
    render();
  }

  function arrangeAll({ record = true } = {}) {
    if (!state.objects.length || !editable()) return;
    const boxes = state.objects.map(bounds);
    const { places, fits } = P.arrange(boxes.map((b) => ({ id: b.id, w: b.size[0], d: b.size[1], nozzle: nozzleFor(find(b.id)) })), state.bed);
    if (!fits) {
      if (record) Kit.toast('The objects do not all fit on this plate. Make some smaller or move them to another plate.', { error: true });
      return;
    }
    if (record) commit();
    for (const [i, o] of state.objects.entries()) {
      const b = boxes[i], p = places[o.id];
      o.x = round(p.x - (b.min[0] + b.max[0]) / 2 + o.x, 2);
      o.y = round(p.y - (b.min[1] + b.max[1]) / 2 + o.y, 2);
    }
    if (record) render();
  }

  function centre() {
    change((o) => {
      const b = bounds(o);
      o.x += state.bed.width / 2 - (b.min[0] + b.max[0]) / 2;
      o.y += state.bed.depth / 2 - (b.min[1] + b.max[1]) / 2;
    });
  }

  function duplicate() {
    if (!editable()) return;
    const o = picked();
    if (!o) return;
    if (state.objects.length >= P.MAX_OBJECTS) { Kit.toast(`A plate holds up to ${P.MAX_OBJECTS} objects here.`, { error: true }); return; }
    commit();
    const copy = { ...o, id: state.nextId++, rot: [...o.rot], scale: [...o.scale], paint: Pt.copy(o.paint), parts: Pa.copy(o.parts).map((x) => ({ ...x, id: state.nextPart++ })), shown: true };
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
    if (!o || !editable()) return;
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
    if (show) { state.plate = id; state.selected = null; setTool(null); render(); }
    return id;
  }
  function showPlate(id) {
    if (!state.plates.includes(id) || id === state.plate) return;
    state.plate = id;
    const first = state.objects[0];
    state.selected = first ? first.id : null;
    if (state.tool === 'measure') clearMeasure();
    if (!first || settings().locked) setTool(null);
    if (ui.plateViewer?.focused) ui.plateViewer.focused = id;
    render();
  }
  function deletePlate(id) {
    if (!editable(id)) return;
    if (state.plates.length < 2 || !state.plates.includes(id)) return;
    commit();
    const n = plateNo(id);
    const gone = state.all.filter((o) => o.plate === id).length;
    const i = state.plates.indexOf(id);
    state.plates.splice(i, 1);
    delete state.settings[id];
    state.all = state.all.filter((o) => o.plate !== id);
    if (state.plate === id) { state.plate = state.plates[Math.min(i, state.plates.length - 1)]; state.selected = (state.objects[0] || {}).id || null; }
    render();
    Kit.toast(`Deleted plate ${n}${gone ? ` and its ${gone === 1 ? 'object' : `${gone} objects`}` : ''}.`, { action: { label: 'Undo', icon: 'undo', run: undo } });
  }
  function moveToPlate(target) {
    const o = picked();
    if (!o) return;
    if (!editable() || (target !== 'new' && (!state.plates.includes(target) || target === state.plate || !editable(target)))) return;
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
  addPlateBtn.addEventListener('click', () => { addPlate(); addPlateBtn.focus({ preventScroll: true }); });
  const numbers = el('div', { class: 'plate-numbers' });
  const choose = el('button', { type: 'button', class: 'g-plate plate-choose', 'aria-label': 'Plates', title: 'Plates', 'aria-haspopup': 'menu' }, Kit.icon('chev', 18));
  choose.addEventListener('click', () => {
    const r = choose.getBoundingClientRect();
    Kit.menu(r.left, r.top, state.plates.map((id, i) => ({
      label: 'Plate ' + (i + 1) + (settings(id).name ? ' · ' + settings(id).name : ''),
      run: () => showPlate(id),
    })), { label: 'Plates' });
  });
  strip.replaceChildren(numbers, choose, addPlateBtn);
  function revealPlate() {
    const current = numbers.querySelector('[aria-current=true]');
    if (!current || !numbers.clientWidth) return;
    const first = numbers.getBoundingClientRect(), selected = current.getBoundingClientRect();
    if (selected.right > first.right) numbers.scrollLeft += selected.right - first.right;
    else if (selected.left < first.left) numbers.scrollLeft -= first.left - selected.left;
  }
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(revealPlate).observe(numbers);
  function focus(id) {
    showPlate(id);
    ui.plateViewer?.fit(id);
  }
  async function editPlate(id, mode) {
    if (!editable(id) || (mode === 'group' && !canGroup())) return;
    const prior = settings(id);
    const next = await window.BsgPlateControls.edit(prior, plateNo(id), mode, slotList(), state.bed);
    if (!next || !state.plates.includes(id) || settings(id) !== prior || prior.locked) return;
    commit();
    Object.assign(prior, next);
    render();
  }
  function toggleLock(id) {
    commit();
    settings(id).locked = !settings(id).locked;
    if (id === state.plate && settings(id).locked) setTool(null);
    render();
  }
  function orientPlate(id) {
    if (!editable(id)) return;
    showPlate(id);
    const turns = state.objects.filter((o) => o.shown).map((o) => [o, P.orient(o, o.mesh.positions, o.mesh.indices)]).filter(([, rot]) => rot);
    if (!turns.length) return Kit.toast('No visible objects need a new orientation.');
    commit();
    for (const [o, rot] of turns) turnTo(o, rot, false);
    render();
  }
  function plateCommands(id) {
    const n = plateNo(id), locked = settings(id).locked;
    const empty = !state.all.some((o) => o.plate === id);
    return [
      { key: 'delete', label: 'Delete plate ' + n, icon: 'x', danger: true, disabled: locked || state.plates.length < 2, run: () => deletePlate(id) },
      { key: 'orient', label: 'Auto orient objects on plate ' + n, icon: 'layflat', disabled: empty || locked, run: () => orientPlate(id) },
      { key: 'arrange', label: 'Arrange plate ' + n, icon: 'grid', disabled: empty || locked, run: () => { showPlate(id); arrangeAll(); } },
      { key: 'lock', label: (locked ? 'Unlock' : 'Lock') + ' plate ' + n, icon: locked ? 'lock' : 'key', run: () => toggleLock(id) },
      { key: 'custom', label: 'Customize plate ' + n, icon: 'gear', disabled: locked, run: () => editPlate(id, 'custom') },
      { key: 'group', label: 'Group Ink on plate ' + n + (canGroup() ? '' : ' (requires two nozzles)'), icon: 'palette', disabled: locked || !canGroup(), run: () => editPlate(id, 'group') },
    ];
  }
  function plateMenu(id, x, y) {
    const n = plateNo(id), here = id === state.plate;
    Kit.menu(x, y, [
      { label: 'Focus plate ' + n, run: () => focus(id) },
      { label: 'Rename plate ' + n, key: here ? 'F2' : undefined, disabled: settings(id).locked, run: () => editPlate(id, 'name') },
      { label: 'Add plate', disabled: state.plates.length >= MAX_PLATES, run: () => addPlate() },
      { sep: true },
      // the field named key in plateCommands is an id; only Arrange has a shortcut, and only for the plate in view
      ...plateCommands(id).map(({key, ...cmd}) => (here && key === 'arrange' ? { ...cmd, key: 'A' } : cmd)),
    ], { label: 'Plate ' + n });
  }
  if (ui.plateViewer) ui.plateViewer.overlay = window.BsgPlateControls.overlays($('scene'), plateCommands, plateMenu);
  $('opt-plate').addEventListener('change', drawView);
  function renderPlates() {
    if (!strip) return;
    const chips = state.plates.map((id, i) => {
      const n = state.all.filter((o) => o.plate === id).length;
      const b = el('button', {
        type: 'button', class: 'g-plate', dataset: { plate: String(id) }, 'aria-current': String(id === state.plate),
        'aria-label': `Plate ${i + 1}, ${n === 1 ? '1 object' : `${n} objects`}`, title: `Plate ${i + 1}, ${n === 1 ? '1 object' : `${n} objects`}. Right-click for more.`,
      }, el('span', { text: String(i + 1) }), n ? el('i', { class: 'g-plate-dot', 'aria-hidden': 'true' }) : null);
      b.classList.toggle('is-locked', settings(id).locked);
      const label = [b.getAttribute('aria-label'), settings(id).name, settings(id).locked ? 'Locked' : ''].filter(Boolean).join(', ');
      b.setAttribute('aria-label', label);
      b.title = label + '. Right-click for actions.';
      b.addEventListener('click', () => { showPlate(id); strip.querySelector('[aria-current=true]')?.focus({ preventScroll: true }); });
      b.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          const delta = e.key === 'ArrowRight' ? 1 : -1;
          const next = state.plates[(i + delta + state.plates.length) % state.plates.length];
          showPlate(next);
          numbers.querySelector('[aria-current=true]')?.focus({ preventScroll: true });
        }
        if (e.key === 'F2') { e.preventDefault(); editPlate(id, 'name'); }
        if (e.key === 'ArrowDown') { e.preventDefault(); const r = b.getBoundingClientRect(); plateMenu(id, r.left, r.top); }
      });
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); plateMenu(id, e.clientX, e.clientY); });
      return b;
    });
    numbers.replaceChildren(...chips);
    choose.hidden = state.plates.length < 2;
    strip.classList.toggle('is-overflow', state.plates.length > 4);
    strip.classList.toggle('is-many', state.plates.length > 1);
    // With several plates the strip needs the room, so Print plate shows as its icon.
    const bar = strip.closest('.g-actions');
    if (bar) bar.classList.toggle('has-plates', state.plates.length > 1);
    addPlateBtn.disabled = state.plates.length >= MAX_PLATES;
    revealPlate();
  }

  // Save a copy of the current layout. No source path or in-memory history belongs in the file.
  // Each object already owns its localized geometry, including generated and cut parts.
  function copyLayout() {
    const { printer = '', process = '', slots = [] } = ui.preparePanel.state?.() || {};
    return {
      title: ui.project?.()?.title || title(),
      activePlate: plateNo(), ...(picked() ? { selectedObject: state.objects.indexOf(picked()) } : {}),
      bed: structuredClone(state.bed), presets: { printer, process, inks: [...slots] },
      plates: state.plates.map((id) => ({
        name: settings(id).name, settings: structuredClone(settings(id)),
        objects: state.all.filter((o) => o.plate === id).map((o) => ({
          name: o.name, x: o.x, y: o.y, rot: [...o.rot], scale: [...o.scale], shown: o.shown,
          inkSlot: o.inkSlot || 1, mesh: o.mesh, paint: Pt.copy(o.paint), ...(o.text ? { text: Tx.clean(o.text) } : {}),
          ...(o.objectSettings ? { objectSettings: { ...o.objectSettings } } : {}),
          ...(o.parts && o.parts.length ? { parts: Pa.save(o.parts) } : {}),
        })),
      })),
    };
  }
  let saving = false;
  const saveButton = el('button', {
    type: 'button', id: 'btn-save-project-copy', class: 'g-btn is-tonal', 'aria-keyshortcuts': 'Control+s Meta+s',
    'aria-label': 'Save project copy', title: 'Save project copy (Ctrl+S)',
  }, Kit.icon('download', 18), el('span', { text: 'Save project copy' }));
  function updateSave() {
    saveButton.disabled = saving || !state.all.length;
    saveButton.setAttribute('aria-busy', String(saving));
  }
  // Each project tab remembers the file its first save went to, so Save writes there again.
  const saveTargets = new Map();
  const targetKey = (owner) => owner?.id || 'default';
  async function saveProjectCopy({ saveAs = false } = {}) {
    if (saving) return { ok: false, busy: true };
    const owner = ui.sessions?.owner?.();
    const target = saveAs ? null : saveTargets.get(targetKey(owner));
    const notify = (event, message, options) => {
      const notice = Kit.toast(message, options);
      if (window.bsg?.hosted) ui.transferNotice?.(owner, 'layout', event, message, notice);
    };
    const unavailable = (message) => { notify('failed', message, { error: true }); return { ok: false, error: message }; };
    if (!state.all.length) return unavailable('Add a model before saving a project copy.');
    if (drag || paintState.stroke || txNote.dataset.busy || ui.sessions?.busy?.()) {
      return unavailable('Finish the current edit or import before saving a project copy.');
    }
    const api = window.bsg?.project;
    if (typeof api?.saveLayout !== 'function') return unavailable('Saving a 3MF copy is unavailable here. Your edits are still open.');
    saving = true;
    updateSave();
    try {
      const result = target ? await api.saveLayout(copyLayout(), { target: target.handle }) : await api.saveLayout(copyLayout());
      if (result?.ok && result.target) saveTargets.set(targetKey(owner), { handle: result.target, name: result.name });
      if (result?.ok && result.replaced) {
        const stale = owner && (ui.sessions.current() !== owner.id || !ui.sessions.valid(owner));
        if (stale) notify('stale', `Saved ${result.name} with the earlier layout. Newer edits were not included.`, { tone: 'warn' });
        else Kit.toast(`Saved ${result.name}.`, { ms: 4000 });
        return stale ? { ...result, stale: true } : result;
      }
      if (result?.canceled || result?.cancelled) {
        notify('cancelled', 'Save cancelled. Your open project is unchanged.', { tone: 'warn' });
        return result;
      }
      if (!result?.ok) {
        if (result?.error) {
          notify('failed', result.error, { error: true });
          return result;
        }
        return unavailable('The project copy could not be saved. Your edits are still open.');
      }
      // The user can keep editing or change tabs while a download is in progress.
      const stale = owner && (ui.sessions.current() !== owner.id || !ui.sessions.valid(owner));
      if (stale) notify('stale', 'The copy contains the earlier layout. Newer edits were not included.', { tone: 'warn' });
      else if (window.bsg.hosted) notify('done', '3MF copy prepared for download. The original tab stays open.', { ms: 7000 });
      else Kit.toast('3MF project copy saved. The original tab stays open.', { ms: 7000 });
      return stale ? { ...result, stale: true } : result;
    } catch {
      return unavailable('The project copy could not be saved. Your edits are still open.');
    } finally {
      saving = false;
      updateSave();
    }
  }
  saveButton.addEventListener('click', () => saveProjectCopy());
  const saveProjectAs = () => saveProjectCopy({ saveAs: true });

  // ---------- The plate toolbar ----------
  const toolbar = document.querySelector('#prepare-stage .g-toolbar');
  const addBtn = el('button', { type: 'button', class: 'g-ibtn', id: 'btn-add-model', 'aria-label': 'Add model', title: 'Add model' }, Kit.icon('plus', 20));
  const arrangeBtn = el('button', { type: 'button', class: 'g-ibtn', id: 'btn-arrange', 'aria-label': 'Arrange all', title: 'Arrange all (A)' }, Kit.icon('grid', 20));
  const undoBtn = el('button', { type: 'button', class: 'g-ibtn', id: 'btn-undo', 'aria-label': 'Undo', title: 'Undo (Ctrl+Z)' }, Kit.icon('undo', 20));
  const redoBtn = el('button', { type: 'button', class: 'g-ibtn g-flip', id: 'btn-redo', 'aria-label': 'Redo', title: 'Redo (Ctrl+Y)' }, Kit.icon('undo', 20));
  $('btn-open-model').after(saveButton, addBtn, arrangeBtn, el('span', { class: 'g-vsep' }), undoBtn, redoBtn);
  addBtn.addEventListener('click', () => ui.addModel && ui.addModel());
  arrangeBtn.addEventListener('click', () => arrangeAll());
  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);
  if (toolbar) toolbar.classList.add('g-plate-tools');
  function viewButton(id, symbol, label, run) {
    const button = el('button', { id, type: 'button', class: 'g-ibtn', 'aria-label': label, title: label, onclick: run }, Kit.icon(symbol, 20));
    toolbar.append(button);
  }
  viewButton('btn-fit-plates', 'max', 'Fit all plates (Home)', () => ui.plateViewer?.fit());
  viewButton('btn-focus-plate', 'target', 'Focus active plate (End)', () => focus(state.plate));
  viewButton('btn-plate-menu', 'more', 'Plate actions', (event) => {
    const r = event.currentTarget.getBoundingClientRect();
    plateMenu(state.plate, r.left, r.bottom);
  });
  $('sel-ink').setAttribute('role', 'button');
  $('sel-ink').tabIndex = 0;
  $('sel-ink').title = 'Assign an Ink slot to the selected object';
  $('sel-ink').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('sel-ink').click(); } });
  // The Ink menu for the selected object: each slot by number, Ink and the tray it came from.
  function inkMenu(x, y) {
    const o = picked();
    if (!o || !editable()) return;
    const trays = ui.preparePanel.trays ? ui.preparePanel.trays() : [];
    Kit.menu(x, y, slotList().map(({ slot, name }) => ({
      label: 'Ink ' + slot + ' · ' + name + (trays[slot - 1] ? ' (' + trays[slot - 1] + ')' : '') + ((o.inkSlot || 1) === slot ? '  ✓' : ''),
      run: () => assignInk(slot, 'selected'),
    })), { label: 'Object Ink' });
  }
  // Put objects on one Ink slot: the selected object, or every object on this plate.
  function assignInk(slot, scope = 'selected') {
    const n = Math.floor(Number(slot));
    if (!(n >= 1 && n <= slotList().length) || !editable()) return 0;
    if (scope === 'all') {
      const list = state.objects.filter((o) => (o.inkSlot || 1) !== n);
      if (!list.length) return 0;
      commit();
      for (const o of list) o.inkSlot = n;
      render();
      return list.length;
    }
    const o = picked();
    if (!o || (o.inkSlot || 1) === n) return 0;
    change((x) => { x.inkSlot = n; });
    return 1;
  }
  $('sel-ink').addEventListener('click', () => {
    const r = $('sel-ink').getBoundingClientRect();
    inkMenu(r.left, r.bottom);
  });

  // ---------- The 3D tools ----------
  const TOOLS = [
    { id: 'move', icon: 'move', label: 'Move', key: 'M', help: 'Drag the object on the plate, or type where its middle goes.' },
    { id: 'rotate', icon: 'rotate', label: 'Rotate', key: 'R', help: 'Type an angle for each axis. The object then rests on the plate again.' },
    { id: 'scale', icon: 'scale', label: 'Scale', key: 'S', help: 'Type a percentage or a size. Lock keeps the proportions.' },
    { id: 'face', icon: 'layflat', label: 'Lay on face', key: 'F', help: 'Click a face of an object and that face goes flat on the plate.' },
    { id: 'measure', icon: 'ruler', label: 'Measure', key: 'U', help: 'Click two points on the objects or the plate to see how far apart they are.' },
    { id: 'cut', icon: 'cut', label: 'Cut', key: 'C', help: 'Pick a height, lean it on X or Y for a slanted cut, then Cut. Each part is closed with a flat face where the cut went.' },
    { id: 'paint', icon: 'brush', label: 'Paint', key: 'P', help: 'Pick what to paint, then drag over an object. Hold Shift to rub out.' },
    { id: 'text', icon: 'text', label: 'Text', key: 'T', help: 'Type the text and pick a font. It stands on the plate as its own object.' },
    { id: 'parts', icon: 'tune', label: 'Parts and modifiers', key: 'O', help: 'Add a modifier for its own settings inside a shape, a negative part to take a shape out, or a support blocker or enforcer. Each moves with the object.' },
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
    parts: el('button', { type: 'button', class: 'g-ibtn g-tool3d', id: 'tool-parts', 'aria-pressed': 'false', 'aria-label': 'Parts and modifiers', title: 'Parts and modifiers (O)' }, Kit.icon('tune', 22)),
  };
  const rail = el('div', { class: 'g-hud g-tools3d', id: 'tools-3d', role: 'toolbar', 'aria-label': '3D tools', 'aria-orientation': 'vertical', dataset: { g: 'hud' } },
    toolButtons.move, toolButtons.rotate, toolButtons.scale, el('span', { class: 'g-hsep' }), toolButtons.face, toolButtons.measure, toolButtons.cut, toolButtons.paint, toolButtons.text, toolButtons.parts);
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
  const flipTop = el('input', { type: 'checkbox', id: 'ct-flip' });
  const cutTX = num('ct-tx', 'X lean', '°', { step: '5', min: '-75', max: '75' });
  const cutTY = num('ct-ty', 'Y lean', '°', { step: '5', min: '-75', max: '75' });
  const cutFlat = el('button', { type: 'button', class: 'g-btn is-text', id: 'ct-level' }, Kit.icon('undo', 18), 'Level the cut');
  const cutBtn = el('button', { type: 'button', class: 'g-btn is-filled', id: 'ct-go', dataset: { g: 'cta' } }, Kit.icon('cut', 18), 'Cut');
  const cutNote = el('p', { class: 'g-cap', id: 'ct-note', 'aria-live': 'polite' });
  const check = (input, text) => el('label', { class: 'g-tp-lock' }, input, el('span', { text }));
  // A row of choices that shows which one is on; pick(value) runs on a press.
  const choices = (id, label, opts, pick) => {
    const box = el('div', { class: 'g-seg', id, role: 'group', 'aria-label': label },
      ...opts.map(([value, text]) => el('button', { type: 'button', id: `${id}-${value}`, 'aria-pressed': 'false', dataset: { v: String(value) }, text })));
    box.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) pick(b.dataset.v); });
    box.show = (v) => { for (const b of box.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === String(v))); };
    return box;
  };
  // Cut connectors: plugs or dowels so the two parts line up when glued.
  const connState = { kind: 'none', shape: 'round', size: 5, depth: 6, clearance: 0.2, count: 1 };
  const connKind = choices('ct-conn', 'Connectors', Object.entries(Pa.CONNECTORS), (v) => { connState.kind = v; renderCut(); });
  const connShape = choices('ct-cshape', 'Connector shape', [['round', 'Round'], ['square', 'Square']], (v) => { connState.shape = v; renderCut(); });
  const connCount = choices('ct-ccount', 'How many connectors', Pa.LAYOUTS.map((n) => [n, String(n)]), (v) => { connState.count = Number(v); renderCut(); });
  const connSize = num('ct-cs', 'Across', 'mm', { step: '0.5', min: '1', max: '50' });
  const connDepth = num('ct-cd', 'Depth', 'mm', { step: '0.5', min: '1', max: '50' });
  const connPlay = num('ct-cp', 'Play', 'mm', { step: '0.05', min: '0', max: '2' });
  const connMore = el('div', { class: 'g-ct-more', id: 'ct-conn-more' }, connShape,
    el('div', { class: 'g-tp-grid' }, connSize.row, connDepth.row, connPlay.row),
    el('span', { class: 'g-pa-lbl', text: 'How many' }), connCount);
  const connBox = el('div', { class: 'g-ct-conn', id: 'ct-connectors' }, el('span', { class: 'g-pa-lbl', text: 'Connectors' }), connKind, connMore);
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
      el('div', { class: 'g-tp-grid g-tp-two' }, cutTX.row, cutTY.row),
      check(keepTop, 'Keep the top part'),
      check(keepBottom, 'Keep the bottom part'),
      check(flipTop, 'Turn the top part upside down (it rests on its cut face otherwise)'),
      connBox,
      cutNote,
      el('div', { class: 'g-tp-acts' }, cutFlat, cutBtn)),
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
  // Parts and modifiers
  const hex = (c) => '#' + c.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
  const partShape = el('div', { class: 'g-seg', id: 'pa-shape', role: 'group', 'aria-label': 'Shape of a new part' },
    ...Object.entries(Pa.SHAPES).map(([k, label]) => el('button', { type: 'button', id: `pa-shape-${k}`, 'aria-pressed': String(k === partState.shape), dataset: { shape: k }, text: label })));
  const partAdd = el('div', { class: 'g-pa-add', id: 'pa-add', role: 'group', 'aria-label': 'Add to the object' },
    ...Pa.ADD.map((t) => el('button', { type: 'button', class: 'g-pa-addbtn', id: `pa-add-${t}`, style: { '--pa': hex(Pa.TYPES[t].color) }, title: Pa.TYPES[t].help },
      Kit.icon(Pa.TYPES[t].icon, 18), el('span', { text: Pa.TYPES[t].label }), Kit.icon('plus', 16))));
  const partList = el('div', { class: 'g-pa-list', id: 'pa-list', role: 'list', 'aria-label': 'Parts on this object' });
  const partEdit = el('div', { class: 'g-pa-edit', id: 'pa-edit' });
  const partNote = el('p', { class: 'g-cap', id: 'pa-note', 'aria-live': 'polite' });
  panels.parts = el('div', { class: 'g-tp-body', id: 'tp-parts' },
    el('span', { class: 'g-pa-lbl', text: 'Shape' }), partShape, partAdd,
    el('span', { class: 'g-pa-lbl', text: 'On this object' }), partList, partEdit, partNote);
  const panelTitle = el('h3', { id: 'tp-title', text: 'Move' });
  const panelIcon = el('span', { class: 'g-tp-ic', id: 'tp-icon' });
  const panelHelp = el('p', { class: 'g-cap', id: 'tp-help' });
  const panelClose = el('button', { type: 'button', class: 'g-ibtn', id: 'tp-close', 'aria-label': 'Close the tool', title: 'Close (Esc)' }, Kit.icon('x', 18));
  const panelNone = el('p', { class: 'g-cap', id: 'tp-none', text: 'Pick an object on the plate or in the list first.', hidden: true });
  const panel = el('section', { class: 'g-hud g-toolpanel', id: 'tool-panel', 'aria-labelledby': 'tp-title', hidden: true, dataset: { g: 'hud' } },
    el('div', { class: 'g-tp-head' }, panelIcon, panelTitle, el('span', { class: 'g-spacer' }), panelClose),
    panelHelp, panelNone, panels.move, panels.rotate, panels.scale, panels.face, panels.measure, panels.cut, panels.paint, panels.text, panels.parts);
  panelClose.addEventListener('click', () => setTool(null));
  $('prepare-stage').append(rail, panel);
  Kit.dropdown(fontSel);

  function setTool(id) {
    if (id && id !== 'measure' && !editable()) return;
    if (state.tool === 'measure' && id !== 'measure') clearMeasure();
    if (state.tool === 'cut' && id !== 'cut' && ui.plateViewer && ui.plateViewer.setMarks) ui.plateViewer.setMarks([]);
    const wasPaint = state.tool === 'paint', wasParts = state.tool === 'parts';
    state.tool = id;
    panel.dataset.tool = id || '';
    if (wasPaint !== (id === 'paint') || id === 'parts' || wasParts) drawView();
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
      toolButtons[t.id].disabled = (!state.objects.length && t.id !== 'text') || (settings().locked && t.id !== 'measure');
    }
    undoBtn.disabled = !state.past.length;
    redoBtn.disabled = !state.future.length;
    arrangeBtn.disabled = !state.objects.length || settings().locked;
    addBtn.disabled = settings().locked || state.objects.length >= P.MAX_OBJECTS;
    updateSave();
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
    renderParts();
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
    if (!editable()) return;
    const b = bounds(o);
    const mx = (b.min[0] + b.max[0]) / 2, my = (b.min[1] + b.max[1]) / 2;
    if (record) commit();
    o.rot = rot.map((a) => round(a, 3));
    Object.assign(o, P.cleanItem(o));
    const n = bounds(o);
    o.x += mx - (n.min[0] + n.max[0]) / 2;
    o.y += my - (n.min[1] + n.max[1]) / 2;
    if (record) render();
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
  const cutState = { key: '', h: 0, tx: 0, ty: 0 };
  const LEAN = 75;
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
    show(cutTX.input, cutState.tx || 0);
    show(cutTY.input, cutState.ty || 0);
    cutFlat.hidden = !cutState.tx && !cutState.ty;
    connKind.show(connState.kind); connShape.show(connState.shape); connCount.show(connState.count);
    connMore.hidden = connState.kind === 'none';
    show(connSize.input, connState.size); show(connDepth.input, connState.depth); show(connPlay.input, connState.clearance);
    if (document.activeElement !== cutRange) cutRange.value = String(cutState.h);
    const inside = cutState.h > 0 && cutState.h < top;
    cutBtn.disabled = !inside || (!keepTop.checked && !keepBottom.checked);
    cutNote.textContent = !inside ? `Pick a height between 0 and ${fmt(top)} mm.`
      : !keepTop.checked && !keepBottom.checked ? 'Keep at least one of the two parts.'
        : connState.kind !== 'none' && !(keepTop.checked && keepBottom.checked) ? 'Connectors need both parts kept, so this cut makes none.'
        : cutState.tx || cutState.ty ? `Cuts ${o.name} on a slant through ${fmt(cutState.h)} mm above the plate, leaning ${fmt(cutState.tx || 0)}° about X and ${fmt(cutState.ty || 0)}° about Y.`
          : `Cuts ${o.name} ${fmt(cutState.h)} mm above the plate.`;
    if (marks) {
      const m = 6;
      const x0 = b.min[0] - m, x1 = b.max[0] + m, y0 = b.min[1] - m, y1 = b.max[1] + m;
      const cx = (b.min[0] + b.max[0]) / 2, cy = (b.min[1] + b.max[1]) / 2;
      const at = (x, y) => [x, y, C.planeZ(cutState.h, cutState.tx || 0, cutState.ty || 0, cx, cy, x, y)];
      const A = at(x0, y0), B = at(x1, y0), Cc = at(x1, y1), D = at(x0, y1);
      ui.plateViewer.setMarks([[A, B], [B, Cc], [Cc, D], [D, A], [A, Cc], [B, D]]);
    }
  }
  function setCutHeight(v) {
    if (v === null || !Number.isFinite(v)) return;
    cutState.h = v;
    renderCut();
  }
  cutH.input.addEventListener('change', () => setCutHeight(val(cutH.input)));
  cutRange.addEventListener('input', () => setCutHeight(Number(cutRange.value)));
  const setLean = (k, input) => { const v = val(input); if (v === null || !Number.isFinite(v)) return; cutState[k] = Math.max(-LEAN, Math.min(LEAN, v)); renderCut(); };
  cutTX.input.addEventListener('change', () => setLean('tx', cutTX.input));
  cutTY.input.addEventListener('change', () => setLean('ty', cutTY.input));
  cutFlat.addEventListener('click', () => { cutState.tx = 0; cutState.ty = 0; renderCut(); });
  for (const [f, k] of [[connSize, 'size'], [connDepth, 'depth'], [connPlay, 'clearance']]) {
    f.input.addEventListener('change', () => { const v = val(f.input); if (v !== null && v >= 0) connState[k] = v; renderCut(); });
  }
  for (const c of [keepTop, keepBottom, flipTop]) c.addEventListener('change', renderCut);

  // One part of a cut as a new object, placed where that part was in the old object.
  function partOf(o, part, label, extras = []) {
    const local = P.localize(part.positions);
    const back = local.centre.map((v) => -v);
    return {
      parts: extras.map((x) => ({ ...x, id: state.nextPart++, shape: 'mesh', settings: { ...(x.settings || {}) }, mesh: Pa.shift(x.mesh, back) })),
      id: state.nextId++, path: o.path, name: `${o.name} (${label})`, made: true,
      mesh: { positions: local.positions, indices: part.indices },
      volume: C.volume(part.positions, part.indices), triangles: part.indices.length / 3,
      x: o.x + local.centre[0], y: o.y + local.centre[1], rot: [0, 0, 0], scale: [1, 1, 1], shown: true, plate: o.plate,
      inkSlot: o.inkSlot, paint: Pt.follow(o.paint, part.source),
    };
  }
  function cutPicked() {
    const o = picked();
    if (!o || cutBtn.disabled || !editable()) return;
    const b = bounds(o);
    const room = (keepTop.checked ? 1 : 0) + (keepBottom.checked ? 1 : 0) - 1;
    if (state.objects.length + room > P.MAX_OBJECTS) { Kit.toast(`A plate holds up to ${P.MAX_OBJECTS} objects here.`, { error: true }); return; }
    const baked = C.bake(o.mesh.positions, P.linear(o));
    const tx = cutState.tx || 0, ty = cutState.ty || 0;
    const r = C.cutParts(baked, o.mesh.indices, o.lb.min[2] + cutState.h, tx, ty);
    if (!r.lower || !r.upper) { Kit.toast('The cut misses the object. Pick a height inside it.', { error: true }); return; }
    // The top part comes back with the cut lying flat; the lower part is turned back to stand as it
    // stood. Connectors are made where the cut lies flat and turned with the lower part.
    const lean = C.lean(tx, ty), tilted = Boolean(tx || ty);
    const turnBack = (m) => (tilted ? { positions: C.bake(m.positions, lean), indices: m.indices } : m);
    const cutFace = Pa.face(r.upper.positions, false);
    let joins = { lower: [], upper: [], dowel: null };
    if (connState.kind !== 'none' && keepTop.checked && keepBottom.checked) {
      joins = Pa.connectors(cutFace, connState);
      if (joins.error) { Kit.toast(joins.error, { error: true }); return; }
      joins.lower = joins.lower.map((x) => ({ ...x, mesh: turnBack(x.mesh) }));
    }
    if (joins.dowel && state.objects.length + room + 1 > P.MAX_OBJECTS) { Kit.toast(`A plate holds up to ${P.MAX_OBJECTS} objects here, so there is no room for the dowels.`, { error: true }); return; }
    // The object's own parts go with the side their middle is on.
    const carried = { lower: [], upper: [] };
    const back = [lean[0], lean[3], lean[6], lean[1], lean[4], lean[7], lean[2], lean[5], lean[8]];
    for (const x of o.parts || []) {
      const pm = Pa.mesh(x), inBaked = C.bake(pm.positions, P.linear(o));
      const flat = tilted ? C.bake(inBaked, back) : inBaked;
      let sum = 0;
      for (let k = 2; k < flat.length; k += 3) sum += flat[k];
      const side = sum / (flat.length / 3) < cutFace.z ? 'lower' : 'upper';
      carried[side].push({ type: x.type, label: x.label || Pa.name(o.parts, x), settings: x.settings, mesh: { positions: side === 'lower' ? inBaked : flat, indices: pm.indices } });
    }
    commit();
    const i = state.all.indexOf(o);
    const made = [];
    if (keepBottom.checked) made.push(partOf(o, r.lower, 'bottom', [...carried.lower, ...joins.lower]));
    const top = keepTop.checked ? partOf(o, r.upper, 'top', [...carried.upper, ...joins.upper]) : null;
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
    if (joins.dowel) {
      const local = P.localize(joins.dowel.positions);
      const pins = {
        id: state.nextId++, path: o.path, name: `${o.name} (dowels)`, made: true,
        mesh: { positions: local.positions, indices: joins.dowel.indices },
        volume: C.volume(joins.dowel.positions, joins.dowel.indices), triangles: joins.dowel.indices.length / 3,
        x: o.x, y: o.y, rot: [0, 0, 0], scale: [1, 1, 1], shown: true, plate: o.plate, inkSlot: o.inkSlot,
      };
      state.all.splice(state.all.indexOf(made[made.length - 1]) + 1, 0, pins);
      const pb = bounds(pins), spot = freeSpot(pb.size[0], pb.size[1], pins);
      if (spot) { pins.x += spot[0] - (pb.min[0] + pb.max[0]) / 2; pins.y += spot[1] - (pb.min[1] + pb.max[1]) / 2; }
    }
    state.selected = made[0].id;
    cutState.key = '';
    render();
    const joined = joins.lower.length ? ` with ${joins.lower.length} ${connState.kind}${joins.lower.length > 1 ? 's' : ''}` : '';
    const what = made.length === 2 ? `Cut ${o.name} into two parts${joined}.` : `Cut ${o.name} and kept the ${top ? 'top' : 'bottom'} part.`;
    if (r.open) Kit.toast(`${what} The model has gaps, so the cut faces may have holes.`, { tone: 'warn', action: { label: 'Undo', icon: 'undo', run: undo } });
    else Kit.toast(what, { action: { label: 'Undo', icon: 'undo', run: undo } });
  }
  cutBtn.addEventListener('click', cutPicked);

  // ---------- Split to parts ----------
  // An object made of pieces that touch nowhere becomes one object for each piece, each where it
  // stood, with its painting. Undo puts the object back whole.
  function splitPicked() {
    const o = picked();
    if (!o || !editable()) return false;
    const parts = C.split(C.bake(o.mesh.positions, P.linear(o)), o.mesh.indices);
    if (parts.length < 2) { Kit.toast(`${o.name} is already in one piece.`); return false; }
    if (state.objects.length + parts.length - 1 > P.MAX_OBJECTS) { Kit.toast(`A plate holds up to ${P.MAX_OBJECTS} objects here, and ${o.name} has ${parts.length} pieces.`, { error: true }); return false; }
    // The object's own parts go with the piece their middle is in, or the biggest piece.
    const extras = parts.map(() => []);
    for (const x of o.parts || []) {
      const pm = Pa.mesh(x), inBaked = C.bake(pm.positions, P.linear(o));
      const mid = [0, 1, 2].map((k) => { let t = 0; for (let j = k; j < inBaked.length; j += 3) t += inBaked[j]; return t / (inBaked.length / 3); });
      const home = parts.findIndex((piece) => {
        const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (let j = 0; j < piece.positions.length; j += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], piece.positions[j + k]); hi[k] = Math.max(hi[k], piece.positions[j + k]); }
        return mid.every((v, k) => v >= lo[k] && v <= hi[k]);
      });
      extras[Math.max(0, home)].push({ type: x.type, label: x.label || Pa.name(o.parts, x), settings: x.settings, mesh: { positions: inBaked, indices: pm.indices } });
    }
    commit();
    const made = parts.map((part, k) => partOf(o, part, `part ${k + 1}`, extras[k]));
    state.all.splice(state.all.indexOf(o), 1, ...made);
    state.selected = made[0].id;
    render();
    Kit.toast(`Split ${o.name} into ${made.length} objects.`, { action: { label: 'Undo', icon: 'undo', run: undo } });
    return true;
  }

  // ---------- Export as STL ----------
  // The picked object as one binary STL file, turned, scaled and placed as it stands on the plate.
  async function exportPicked() {
    const o = picked();
    if (!o || !window.bsg || !window.bsg.exportStl) return false;
    const bytes = P.toStl([{ positions: o.mesh.positions, indices: o.mesh.indices, item: o }]);
    const r = await window.bsg.exportStl(bytes, o.name);
    if (r && r.ok) Kit.toast(`Saved ${o.name} as ${r.name}.`);
    else if (r && r.error) Kit.toast(`${o.name} could not be saved: ${r.error}`, { error: true });
    return Boolean(r && r.ok);
  }

  // ---------- Parts and modifiers ----------
  // Each object keeps its parts in its own frame. A shape is placed by its middle and size in the
  // object's millimetres, measured from the middle of its footprint and up from its base.
  function meshBox(o) {
    const p = o.mesh.positions, min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p[i + k]); max[k] = Math.max(max[k], p[i + k]); }
    return { min, max, size: [0, 1, 2].map((k) => max[k] - min[k]) };
  }
  function addPart(type) {
    const o = picked();
    if (!o || !editable() || !Pa.TYPES[type]) return null;
    if ((o.parts || []).length >= Pa.MAX) { Kit.toast(`An object holds up to ${Pa.MAX} parts.`, { error: true }); return null; }
    commit();
    const part = Pa.make(type, partState.shape, meshBox(o), state.nextPart++);
    o.parts = [...(o.parts || []), part];
    partState.sel = part.id;
    render();
    Kit.toast(`Added ${Pa.name(o.parts, part)} to ${o.name}.`, { action: { label: 'Undo', icon: 'undo', run: undo } });
    return part;
  }
  function removePart(id) {
    const o = picked();
    const part = o && (o.parts || []).find((x) => x.id === id);
    if (!part || !editable()) return false;
    const label = Pa.name(o.parts, part);
    commit();
    o.parts = o.parts.filter((x) => x.id !== id);
    if (partState.sel === id) partState.sel = null;
    render();
    Kit.toast(`Removed ${label} from ${o.name}.`, { action: { label: 'Undo', icon: 'undo', run: undo } });
    return true;
  }
  function editPart(id, fn) {
    const o = picked();
    const part = o && (o.parts || []).find((x) => x.id === id);
    if (!part || !editable()) return;
    commit();
    fn(part);
    render();
  }
  function setPartting(id, key, raw) {
    let v;
    try { v = Pa.settingValue(key, raw); } catch (e) { Kit.toast(e.message, { error: true }); partEdit.dataset.key = ''; renderParts(); return; }
    editPart(id, (x) => { x.settings = { ...(x.settings || {}) }; if (v == null) delete x.settings[key]; else x.settings[key] = v; });
  }
  partShape.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { partState.shape = b.dataset.shape; renderParts(); } });
  partAdd.addEventListener('click', (e) => { const b = e.target.closest('button[id^="pa-add-"]'); if (b) addPart(b.id.slice(7)); });
  partList.addEventListener('click', (e) => {
    const del = e.target.closest('.g-pa-del'), pick = e.target.closest('.g-pa-pick');
    if (del) removePart(Number(del.dataset.id));
    else if (pick) { partState.sel = Number(pick.dataset.id); renderParts(); drawView(); }
  });
  const partSub = (parts, x) => x.type === 'modifier' && Object.keys(x.settings || {}).length ? Pa.settingsText(x)
    : x.shape === 'mesh' ? `${x.label || 'Shape'}, made by the cut`
      : `${Pa.SHAPES[x.shape]}, ${x.size.map((v) => fmt(v)).join(' by ')} mm${x.type === 'modifier' ? ', the object\'s own settings' : ''}`;
  function partEditor(o, x) {
    const out = [];
    if (x.shape !== 'mesh') {
      const f = (id, label, k, which) => {
        const n = num(id, label, 'mm', { step: '1', ...(which === 'size' ? { min: '0.5' } : {}) });
        n.input.value = String(round(x[which][k], 2));
        n.input.addEventListener('change', () => {
          const v = val(n.input);
          if (v === null || (which === 'size' && v <= 0)) { n.input.value = String(round(x[which][k], 2)); return; }
          editPart(x.id, (p) => { p[which] = p[which].slice(); p[which][k] = round(Math.min(Math.abs(v), 2000) * (which === 'at' && v < 0 ? -1 : 1), 2); });
        });
        return n.row;
      };
      const shape = choices('pa-sel-shape', 'Shape of this part', Object.entries(Pa.SHAPES), (v) => editPart(x.id, (p) => { p.shape = v; }));
      shape.show(x.shape);
      out.push(el('span', { class: 'g-pa-lbl', text: 'Size' }), el('div', { class: 'g-tp-grid' }, f('pa-sx', 'X size', 0, 'size'), f('pa-sy', 'Y size', 1, 'size'), f('pa-sz', 'Z size', 2, 'size')),
        el('span', { class: 'g-pa-lbl', text: 'Middle, from the object\'s middle and base' }), el('div', { class: 'g-tp-grid' }, f('pa-mx', 'X middle', 0, 'at'), f('pa-my', 'Y middle', 1, 'at'), f('pa-mz', 'Z middle', 2, 'at')),
        shape);
    } else {
      out.push(el('p', { class: 'g-cap', text: 'Made by the cut. It moves with its part, and Remove takes it away.' }));
    }
    if (x.type === 'modifier') {
      out.push(el('span', { class: 'g-pa-lbl', text: 'Settings inside it' }));
      for (const st of Pa.SETTINGS) {
        const now = (x.settings || {})[st.key];
        let input;
        if (st.choices) {
          input = el('select', { id: `pa-set-${st.key}`, class: 'g-pa-sel', 'aria-label': st.label },
            el('option', { value: '', text: 'The object\'s own' }), ...st.choices.map((c) => el('option', { value: c, text: Pa.PATTERN_NAMES[c] || c })));
          input.value = now || '';
        } else {
          input = el('input', { id: `pa-set-${st.key}`, class: 'g-field g-num-in', type: 'number', min: String(st.min), max: String(st.max), step: '1', placeholder: 'The object\'s own', 'aria-label': st.label });
          input.value = now ? String(parseInt(now, 10)) : '';
        }
        input.addEventListener('change', () => setPartting(x.id, st.key, input.value));
        out.push(el('label', { class: 'g-pa-set' }, el('span', { text: st.label }), input, st.unit ? el('span', { class: 'g-tp-unit', text: st.unit }) : null));
      }
    }
    return out;
  }
  function renderParts() {
    if (state.tool !== 'parts') return;
    for (const b of partShape.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.shape === partState.shape));
    const o = picked();
    if (!o) return;
    const parts = o.parts || [];
    for (const b of partAdd.querySelectorAll('button')) b.disabled = !editable() || parts.length >= Pa.MAX;
    if (!parts.some((x) => x.id === partState.sel)) partState.sel = parts.length ? parts[parts.length - 1].id : null;
    const key = JSON.stringify([o.id, partState.sel, parts.map((x) => [x.id, x.type, x.shape, x.size, x.at, x.settings])]);
    if (partList.dataset.key !== key) {
      partList.dataset.key = key;
      partList.replaceChildren(...(parts.length ? parts.map((x, k) => {
        const t = Pa.TYPES[x.type], name = Pa.name(parts, x), on = x.id === partState.sel, sub = partSub(parts, x);
        return el('div', { class: `g-pa-row${on ? ' is-on' : ''}`, role: 'listitem', style: { '--pa': hex(t.color), '--i': String(k) } },
          el('button', { type: 'button', class: 'g-pa-pick', 'aria-pressed': String(on), 'aria-label': `${name}, ${sub}`, dataset: { id: String(x.id) } },
            el('span', { class: 'g-pa-dot' }), Kit.icon(t.icon, 18), el('span', { class: 'g-pa-k' }, el('b', { text: name }), el('small', { text: sub }))),
          el('button', { type: 'button', class: 'g-ibtn g-pa-del', 'aria-label': `Remove ${name}`, title: `Remove ${name}`, dataset: { id: String(x.id) } }, Kit.icon('trash', 16)));
      }) : [el('p', { class: 'g-cap g-pa-empty', text: 'Nothing added yet. Pick a shape, then what to add.' })]));
    }
    const sel = parts.find((x) => x.id === partState.sel);
    const editKey = sel ? JSON.stringify([o.id, sel.id, sel.type, sel.shape, sel.size, sel.at, sel.settings]) : '';
    if (partEdit.dataset.key !== editKey) {
      partEdit.dataset.key = editKey;
      partEdit.replaceChildren(...(sel ? [el('span', { class: 'g-pa-title', style: { '--pa': hex(Pa.TYPES[sel.type].color) } }, Kit.icon(Pa.TYPES[sel.type].icon, 16), el('b', { text: Pa.name(parts, sel) })), ...partEditor(o, sel)] : []));
      for (const s2 of partEdit.querySelectorAll('select')) Kit.dropdown(s2);
    }
    partNote.textContent = sel ? Pa.TYPES[sel.type].help : parts.length ? '' : '';
  }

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
    if (!o || !o.paint || !editable()) return;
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
    const owner = settings();
    if (!editable()) return;
    if (!editing && state.objects.length >= P.MAX_OBJECTS) { Kit.toast(`A plate holds up to ${P.MAX_OBJECTS} objects here.`, { error: true }); return; }
    txGo.disabled = true;
    txNote.dataset.busy = '1';
    txNote.textContent = 'Making the letters';
    let mesh = null;
    try { mesh = await draw(t); } finally { delete txNote.dataset.busy; txGo.disabled = false; }
    if (settings() !== owner || owner.locked || picked() !== o) return;
    if (!mesh || !mesh.indices.length) { txNote.textContent = 'That text has no letters to raise. Try other characters or another font.'; return; }
    const local = P.localize(mesh.positions);
    const name = `Text "${t.text.trim().length > 24 ? `${t.text.trim().slice(0, 24)}…` : t.text.trim()}"`;
    commit();
    const made = {
      id: editing ? o.id : state.nextId++, path: null, name, made: true, text: t,
      mesh: { positions: local.positions, indices: mesh.indices },
      volume: C.volume(local.positions, mesh.indices), triangles: mesh.indices.length / 3,
      x: state.bed.width / 2, y: state.bed.depth / 2, rot: [0, 0, 0], scale: [1, 1, 1], shown: true, plate: state.plate,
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
  function localRay(ray, id = state.plate) {
    if (!ray) return null;
    const [x, y] = origin(id);
    return { dir: ray.dir, origin: [ray.origin[0] - x, ray.origin[1] - y, ray.origin[2]] };
  }
  function plateAt(point) {
    return point && state.plates.find((id) => {
      const [x,y] = origin(id);
      return point[0] >= x && point[0] <= x + state.bed.width && point[1] >= y && point[1] <= y + state.bed.depth;
    });
  }
  function objectAt(ray) {
    if (!ray) return null;
    const boxes = state.all.filter((o) => o.shown).map((o) => {
      const b = bounds(o), [x,y] = origin(o.plate);
      const world = (v) => [v[0] + x, v[1] + y, v[2]];
      return { id: o.id, min: world(b.min), max: world(b.max) };
    });
    return find(P.pick(ray, boxes));
  }
  function hooks() {
    return {
      moving: () => state.tool === 'move' && !!picked(),
      painting: () => state.tool === 'paint',
      cancel() {
        const before = drag?.before || paintState.stroke?.before;
        drag = null;
        paintState.stroke = null;
        if (before) { restore(before); render({ changed: false }); }
      },
      down(world, e) {
        if (!world) return false;
        const hit = objectAt(world);
        if (hit && hit.plate !== state.plate) showPlate(hit.plate);
        const ray = localRay(world);
        if (settings().locked && state.tool !== 'measure') return false;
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
        const id = hit?.id ?? null;
        if (id === null) return false;
        if (state.selected !== id) { state.selected = id; render({ changed: false }); }
        const o = picked();
        const at = P.hitPlane(ray, 0);
        if (!at) return false;
        drag = { before: snapshot(), dx: o.x - at[0], dy: o.y - at[1], moved: false };
        return true;
      },
      move(world) {
        const ray = localRay(world);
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
      up(world) {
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
        if (!d?.moved) return;
        const target = world && plateAt(P.hitPlane(world));
        if (target && target !== state.plate) {
          if (!editable(target) || state.all.filter((o) => o.plate === target).length >= P.MAX_OBJECTS) {
            restore(d.before);
            render({ changed: false });
            if (!settings(target).locked) Kit.toast('The destination plate is full.', { error: true });
            return;
          }
          const o = picked(), [x,y] = origin(state.plate), [tx,ty] = origin(target);
          o.x = round(o.x + x - tx, 2);
          o.y = round(o.y + y - ty, 2);
          o.plate = state.plate = target;
          if (ui.plateViewer.focused) ui.plateViewer.focused = target;
        }
        commit(d.before);
        render();
      },
      click(world) {
        if (!world) return;
        const o = objectAt(world), target = o?.plate || plateAt(P.hitPlane(world));
        if (target && target !== state.plate) showPlate(target);
        if (['face','measure','paint'].includes(state.tool)) return;
        const id = o?.id ?? null;
        if (id !== state.selected) { state.selected = id; render({ changed: false }); }
      },
    };
  }
  if (ui.plateViewer) ui.plateViewer.hooks = hooks();

  // ---------- Keys ----------
  document.addEventListener('keydown', (e) => {
    if ($('ws-prepare').hidden || e.defaultPrevented || e.isComposing) return;
    if (ui.current && ui.current() !== 'prepare') return;
    const t = e.target;
    if (t?.isContentEditable || t?.closest?.('input, textarea, select, [contenteditable], [role=textbox], [role=combobox], dialog, .g-dialog, .g-pop')) return;
    const dialogs = document.querySelectorAll('dialog[open], .g-dialog, [aria-modal=true], .g-pop');
    if ([...dialogs].some((node) => node.getClientRects().length > 0)) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    let done = true;
    if (ctrl && k === 's' && !e.altKey) {
      if (!e.repeat) saveProjectCopy({ saveAs: e.shiftKey });
    } else if (ui.sessions?.busy?.()) return;
    else if (ctrl && k === 'z' && !e.shiftKey) undo();
    else if (ctrl && (k === 'y' || (k === 'z' && e.shiftKey))) redo();
    else if (ctrl && k === 'd') duplicate();
    else if (ctrl && e.shiftKey && k === 'c') centre();
    else if (ctrl || e.altKey) done = false;
    else if ((k === 'delete' || k === 'backspace') && state.tool === 'parts' && partState.sel != null) removePart(partState.sel);
    else if (k === 'delete' || k === 'backspace') remove();
    else if (KEYS[k]) { if (state.objects.length || KEYS[k] === 'text') setTool(state.tool === KEYS[k] ? null : KEYS[k]); }
    else if (k === 'a') arrangeAll();
    else if (k === 'f2') editPlate(state.plate, 'name');
    else if (k === 'pageup' || k === 'pagedown') {
      const n = state.plates.length;
      showPlate(state.plates[(plateNo() - 1 + (k === 'pageup' ? -1 : 1) + n) % n]);
    }
    else if (k === 'escape' && state.tool) setTool(null);
    else if (state.tool === 'move' && picked() && e.key.startsWith('Arrow')) {
      const step = e.shiftKey ? 10 : 1;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
      change((o) => { o.x += d[0]; o.y += d[1]; });
    } else done = false;
    if (done) e.preventDefault();
  });

  ui.addCommand({ label: () => window.BsgTabText('Save project copy', '儲存專案副本'), key: 'Ctrl+S',
    when: () => !!state.all.length && !saving, run: () => saveProjectCopy() });
  ui.addCommand({ label: () => window.BsgTabText('Save project as', '專案另存為'), key: 'Ctrl+Shift+S',
    when: () => !!state.all.length && !saving, run: saveProjectAs });
  ui.addCommand({ label: 'Arrange all objects on the plate', key: 'A', when: () => state.objects.length > 0, run: () => { ui.showWorkspace('prepare'); arrangeAll(); } });
  ui.addCommand({ label: 'Move the picked object', key: 'M', when: () => !!picked(), run: () => { ui.showWorkspace('prepare'); setTool('move'); } });
  ui.addCommand({ label: 'Rotate the picked object', key: 'R', when: () => !!picked(), run: () => { ui.showWorkspace('prepare'); setTool('rotate'); } });
  ui.addCommand({ label: 'Scale the picked object', key: 'S', when: () => !!picked(), run: () => { ui.showWorkspace('prepare'); setTool('scale'); } });
  ui.addCommand({ label: 'Lay the picked object on a face', key: 'F', when: () => !!picked(), run: () => { ui.showWorkspace('prepare'); setTool('face'); } });
  ui.addCommand({ label: 'Auto orient the picked object', when: () => !!picked(), run: () => { ui.showWorkspace('prepare'); setTool('face'); autoBtn.click(); } });
  ui.addCommand({ label: 'Cut the picked object', key: 'C', when: () => !!picked(), run: () => { ui.showWorkspace('prepare'); setTool('cut'); } });
  ui.addCommand({ label: 'Paint supports on the plate', when: () => state.objects.length > 0, run: () => { ui.showWorkspace('prepare'); paintState.kind = 'supports'; setTool('paint'); } });
  ui.addCommand({ label: 'Paint the seam on the plate', when: () => state.objects.length > 0, run: () => { ui.showWorkspace('prepare'); paintState.kind = 'seam'; setTool('paint'); } });
  ui.addCommand({ label: 'Paint colours with the Ink slots', when: () => state.objects.length > 0, run: () => { ui.showWorkspace('prepare'); paintState.kind = 'colour'; setTool('paint'); } });
  ui.addCommand({ label: 'Add text to the plate', key: 'T', run: () => { ui.showWorkspace('prepare'); setTool('text'); } });
  ui.addCommand({ label: 'Measure on the plate', key: 'U', when: () => state.objects.length > 0, run: () => { ui.showWorkspace('prepare'); setTool('measure'); } });
  ui.addCommand({ label: 'Add a plate', when: () => state.plates.length < MAX_PLATES, run: () => { ui.showWorkspace('prepare'); addPlate(); } });
  ui.addCommand({ label: 'Move the picked object to a new plate', when: () => !!picked(), run: () => { ui.showWorkspace('prepare'); moveToPlate('new'); } });
  ui.addCommand({ label: 'Delete the plate shown now', when: () => state.plates.length > 1, run: () => { ui.showWorkspace('prepare'); deletePlate(state.plate); } });
  ui.addCommand({ label: 'Show the next plate', key: 'Page Down', when: () => state.plates.length > 1, run: () => { ui.showWorkspace('prepare'); showPlate(state.plates[(state.plates.indexOf(state.plate) + 1) % state.plates.length]); } });
  ui.addCommand({ label: 'Undo the last change on the plate', key: 'Ctrl+Z', when: () => state.past.length > 0, run: undo });
  ui.addCommand({ label: 'Redo on the plate', key: 'Ctrl+Y', when: () => state.future.length > 0, run: redo });
  ui.addCommand({ label: 'Show the previous plate', key: 'Page Up', when: () => state.plates.length > 1, run: () => { ui.showWorkspace('prepare'); const n = state.plates.length; showPlate(state.plates[(state.plates.indexOf(state.plate) - 1 + n) % n]); } });
  ui.addCommand({ label: 'Duplicate the picked object', key: 'Ctrl+D', when: () => !!picked() && editable(), run: () => { ui.showWorkspace('prepare'); duplicate(); } });
  ui.addCommand({ label: 'Centre the picked object on the plate', key: 'Ctrl+Shift+C', when: () => !!picked() && editable(), run: () => { ui.showWorkspace('prepare'); centre(); } });
  ui.addCommand({ label: 'Delete the picked object', key: 'Delete', when: () => !!picked() && editable(), run: () => { ui.showWorkspace('prepare'); remove(); } });
  ui.addCommand({ label: 'Rename the plate shown now', key: 'F2', when: () => !settings(state.plate).locked, run: () => { ui.showWorkspace('prepare'); editPlate(state.plate, 'name'); } });
  ui.addCommand({ label: 'Open the paint tool', key: 'P', when: () => state.objects.length > 0, run: () => { ui.showWorkspace('prepare'); setTool('paint'); } });
  ui.addCommand({ label: 'Parts and modifiers of the picked object', key: 'O', when: () => !!picked(), run: () => { ui.showWorkspace('prepare'); setTool('parts'); } });

  // ---------- What the other scripts ask ----------
  ui.plate = {
    // Opens the Parts and modifiers tool for the picked object; with a type, adds one of it.
    parts: (type) => {
      if (!picked() || !editable()) return null;
      if (state.tool !== 'parts') setTool('parts');
      return type ? addPart(type) : true;
    },
    partsOf: () => (picked()?.parts || []).map((x) => ({ id: x.id, type: x.type, shape: x.shape, name: Pa.name(picked().parts, x), settings: { ...(x.settings || {}) } })),
    max: P.MAX_OBJECTS,
    bed: () => structuredClone(state.bed),
    load, importProject, saveProjectCopy, undo, redo, centre, duplicate, remove, setTool,
    split: splitPicked, exportStl: exportPicked,
    // Left or right nozzle for each Ink on the current plate: 0 lets the slicer choose, 1 left, 2 right.
    canGroup,
    inkNozzle: (slot) => settings().inkGrouping[slot - 1] || 0,
    setInkNozzle(slot, nozzle, slots) {
      const s = settings();
      if (!canGroup() || s.locked || !(slot >= 1)) return false;
      commit();
      if (!nozzle) s.inkGrouping = [];
      else {
        const next = Array.from({ length: Math.max(slots || 0, slot, s.inkGrouping.length) }, (_, i) => s.inkGrouping[i] || 1);
        next[slot - 1] = nozzle === 2 ? 2 : 1;
        s.inkGrouping = next;
      }
      render();
      return true;
    },
    snapshotProject() {
      return { ...snapshot(), past: [...state.past], future: [...state.future], nextId: state.nextId, nextPart: state.nextPart,
        nextPlate: state.nextPlate, camera: ui.plateViewer?.camera(), tool: state.tool,
        paint: { ...paintState, stroke: null }, measure: { ...measureState }, cut: { ...cutState } };
    },
    restoreProject(saved) {
      drag = null;
      setTool(null);
      state.bed = saved?.bed || state.bed;
      ui.plateViewer?.setBed(state.bed);
      state.nextId = saved?.nextId || 1;
      state.nextPart = saved?.nextPart || 1;
      partState.sel = null;
      state.nextPlate = saved?.nextPlate || 2;
      state.past = [...(saved?.past || [])];
      state.future = [...(saved?.future || [])];
      restore(saved || { all: [], plates: [1], plate: 1, settings: {}, selected: null });
      Object.assign(paintState, saved?.paint || { kind: 'supports', value: 1, radius: 4, stroke: null });
      Object.assign(measureState, saved?.measure || { a: null, b: null });
      Object.assign(cutState, saved?.cut || { key: '' });
      if (saved?.tool && (!settings().locked || saved.tool === 'measure')) setTool(saved.tool);
      render({ changed: false });
      ui.plateViewer?.restoreCamera(saved?.camera);
    },
    arrange: () => arrangeAll(),
    count: () => state.objects.length,
    total: () => state.all.length,
    // The number of the plate shown now (1 for the first), for the plate line and the slice card.
    number: () => plateNo(),
    activeId: () => state.plate,
    plateCount: () => state.plates.length,
    // The other plates an object can move to: [{ id, number }].
    others: () => state.plates.filter((id) => id !== state.plate).map((id) => ({ id, number: plateNo(id) })),
    moveTo: (id) => moveToPlate(id),
    // Prepare's Ink slots changed: colour painting is drawn in the slots' colours.
    inksChanged: () => { drawView(); renderPaint(); renderSelected(); },
    // The objects on this plate and every Ink each one prints with: its own Ink, then painted ones.
    objectInks() {
      return state.objects.map((o) => ({ id: o.id, name: o.name, inks: [...new Set([o.inkSlot || 1, ...((o.paint && o.paint.colour) || []).filter((v) => v > 0)])] }));
    },
    // The objects, on every plate, that print with Ink slot k or have faces painted with it.
    inkUsers(k) {
      return state.all.filter((o) => (o.inkSlot || 1) === k || (o.paint && o.paint.colour.includes(k))).map((o) => o.name);
    },
    // Ink slot k was removed from the project (into: Merge with that slot). Objects, colour painting
    // and each plate's Ink order and nozzles follow the new numbers, in the undo history as well,
    // so an undo never brings back an Ink number that has moved.
    removeInk(k, into = 0) {
      const r = window.BsgPrepare.inkRemoval(k, into);
      if (!r) return 0;
      let moved = 0;
      const renumber = (s, count) => {
        for (const o of s.all) {
          const was = o.inkSlot || 1;
          o.inkSlot = r.object(was);
          if (count && was === r.slot) moved++;
          if (o.paint) {
            const c = o.paint.colour;
            for (let i = 0; i < c.length; i++) if (c[i]) c[i] = r.paint(c[i]);
            if (!Pt.anyPainted(o.paint)) o.paint = null;
          }
        }
        for (const st of Object.values(s.settings || {})) {
          st.firstLayerSequence = r.order(st.firstLayerSequence);
          st.otherLayersSequence = r.rows(st.otherLayersSequence);
          st.inkGrouping = r.groups(st.inkGrouping);
        }
      };
      renumber(state, true);
      for (const s of [...state.past, ...state.future]) renumber(s, false);
      render();
      return moved;
    },
    // Which Ink slot each object prints with, and changing it.
    assignInk, inkMenu,
    selectedInk: () => (picked() ? picked().inkSlot || 1 : 0),
    renderSelected: () => renderSelected(),
    addPlate: () => addPlate(),
    showPlate: (id) => showPlate(id),
    // Where each object is on the plate, for the pictures and the tests.
    boxes: () => state.objects.map(bounds),
    full: () => state.objects.length >= P.MAX_OBJECTS,
    title,
    select(id) { state.selected = find(id) ? id : null; render({ changed: false }); },
    toggleShown(id) {
      const o = find(id);
      if (o && editable(o.plate)) {
        commit();
        o.shown = !o.shown;
        ui.sessions?.changed();
        render({ changed: false });
      }
    },
    setBed(size) {
      const next = P.bedGeometry(size);
      if (JSON.stringify(next) === JSON.stringify(state.bed)) return;
      for (const o of state.all) {
        o.x += (next.width - state.bed.width) / 2;
        o.y += (next.depth - state.bed.depth) / 2;
      }
      state.bed = next;
      ui.plateViewer?.setBed(next);
      render();
    },
    // For a slice: the file to name the result after, and the objects when the main process has
    // to write the plate as one file (more than one object, or one that was moved off the middle,
    // turned or scaled). The engines centre what they are given on the bed.
    layout() {
      // A cut part has no file of its own, so its points go along with it.
      const items = state.objects.map((o) => ({ id: o.id, name: o.name, path: o.path, inkSlot: o.inkSlot || 1, ...P.cleanItem(o), ...(o.made ? { mesh: { positions: o.mesh.positions, indices: o.mesh.indices } } : {}), ...(o.parts && o.parts.length ? { parts: Pa.forEngine(o.parts) } : {}), ...(Pt.anyPainted(o.paint) ? { paint: Pt.copy(o.paint) } : {}), ...(o.objectSettings ? { objectSettings: { ...o.objectSettings } } : {}) }));
      // Painting reaches the full engine inside the positioned plate, so a painted object is
      // always written as a plate rather than handed over as its own file.
      const baked = items.length > 1 || (items.length === 1 && (!P.isPlain(items[0]) || !!items[0].mesh || !!items[0].parts || !!items[0].paint || !!items[0].objectSettings));
      const plateSettings = structuredClone(settings());
      if (!canGroup()) plateSettings.inkGrouping = [];
      const invalid = state.objects.filter((o) => outside(o, bounds(o))).map((o) => o.name);
      return { path: (items.find((i) => i.path) || {}).path || null, baked, items, plateSettings, invalid };
    },
  };
  render({ changed: false });
})();
