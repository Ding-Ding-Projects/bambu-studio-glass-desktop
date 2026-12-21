// SPDX-License-Identifier: AGPL-3.0-only
// Screen-space labels follow the same projection used for hit testing. At a small scale the
// side strip becomes a menu, also reachable from the numbered buttons without WebGL.
(function () {
  'use strict';
  const { el, icon, dialog } = window.Kit;
  const button = (symbol, label, run) => el('button', { type: 'button', title: label, 'aria-label': label, onclick: run }, icon(symbol, 17));
  const field = (label, input) => el('label', {}, el('span', { text: label }), input);
  const select = (options, value) => {
    const input = el('select', { tabindex: '0' }, options.map(([id, label]) => el('option', { value: id, text: label })));
    input.value = String(value);
    return input;
  };
  const actions = [{ label: 'Cancel', value: false }, { label: 'Save', value: true, kind: 'filled', cta: true, id: 'plate-save' }];
  const text = (value, placeholder = '') => el('input', { type: 'text', value, placeholder, maxlength: 100 });
  const order = (s) => s.trim() ? s.trim().split(/[,\s]+/).map(Number) : [];

  async function edit(current, number, mode, inks, bed) {
    const title = mode === 'name' ? 'Rename' : mode === 'group' ? 'Group Ink on' : 'Customize';
    const body = el('div', { class: 'plate-editor' });
    const name = text(current.name, 'Plate ' + number);
    const type = select([['', 'Use project plate'], ...window.BsgPrepare.PLATES.map((p) => [p.value, p.label])], current.bedType);
    const sequence = select([['', 'Use project sequence'], ['by layer', 'By layer'], ['by object', 'By object']], current.printSequence);
    const spiral = select([['null', 'Use project setting'], ['true', 'On'], ['false', 'Off']], current.spiralMode);
    const chamber = select([['false', 'Off'], ['true', 'On']], current.chamberFirst === true);
    const first = text(current.firstLayerSequence.join(', '), 'Automatic');
    const rows = el('textarea', { tabindex: '0', rows: 3, maxlength: 4000, placeholder: '2-10: 1, 2\n11-30: 2, 1' });
    rows.value = current.otherLayersSequence.map(([a,b,...slots]) => a + '-' + b + ': ' + slots.join(', ')).join('\n');
    const manual = select([['auto', 'Automatic'], ['manual', 'Choose each nozzle']], current.inkGrouping.length ? 'manual' : 'auto');
    const groups = inks.map(({ slot }) => select([[1, 'Left nozzle'], [2, 'Right nozzle']], current.inkGrouping[slot - 1] || 1));
    if (mode === 'group') {
      body.append(field('Grouping', manual));
      inks.forEach((ink, i) => body.append(field('Ink ' + ink.slot + ' · ' + ink.name, groups[i])));
      const toggle = () => groups.forEach((g) => { g.disabled = manual.value !== 'manual'; });
      manual.addEventListener('change', toggle);
      toggle();
      body.append(el('p', { text: 'Nozzle choices apply only to this plate on a compatible machine.' }));
    } else {
      name.setAttribute('data-autofocus', '');
      body.append(field('Plate name', name));
      if (mode === 'custom') body.append(
        field('Bed type', type), field('Print sequence', sequence), field('Spiral vase', spiral),
        field('Heat the chamber first', chamber),
        el('p', { text: 'On printers with a chamber heater, the heater is set to the chamber temperature as the very first step, and the printer carries on preparing while it warms.' }),
        field('First layer Ink order', first), field('Other layers · one range per line', rows),
        el('p', { text: 'List each Ink slot once (' + inks.map((i) => i.slot).join(', ') + '). Leave empty for automatic order.' }),
        el('p', { text: [bed.width, bed.depth, bed.maxHeight || null].filter(Boolean).join(' × ') + ' mm · ' + bed.exclusions.length + ' excluded areas' }),
        ...bed.toolAreas.map((a, i) => el('p', { text: 'Nozzle ' + (i + 1) + ' · X ' + a.x + ' to ' + (a.x + a.width) + ', Y ' + a.y + ' to ' + (a.y + a.height) + (a.maxHeight ? ', Z to ' + a.maxHeight : '') + ' mm' })));
    }
    const warning = el('div', { role: 'alert' });
    body.append(warning);
    window.Kit.enhance(body);
    const pending = dialog({ title: title + ' plate ' + number, body, actions });
    const save = document.getElementById('plate-save');
    const parseRows = () => rows.value.trim() ? rows.value.trim().split(/\r?\n/).map((line) => {
      const m = line.match(/^\s*(\d+)\s*-\s*(\d+)\s*:\s*(.+)$/);
      return m ? [+m[1], +m[2], ...order(m[3])] : [];
    }) : [];
    const validate = () => {
      const valid = (list) => list.length === inks.length && inks.every((i) => list.includes(i.slot));
      let last = 1;
      const bad = mode === 'custom' && ((first.value.trim() && !valid(order(first.value))) || parseRows().some(([a,b,...slots]) => {
        if (!(a > last && b >= a && b <= 2147483647 && valid(slots))) return true;
        last = b;
        return false;
      }));
      save.disabled = Boolean(bad);
      warning.textContent = bad ? 'Use every slot once. Ranges must start at layer 2 or later and cannot overlap.' : '';
    };
    body.addEventListener('input', validate);
    name.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); save.click(); } });
    validate();
    if (!await pending) return null;
    if (mode === 'group') return { inkGrouping: manual.value === 'manual' ? groups.map((g) => Number(g.value)) : [] };
    if (mode === 'name') return { name: name.value.trim() };
    return { name: name.value.trim(), bedType: type.value, printSequence: sequence.value,
      spiralMode: JSON.parse(spiral.value), chamberFirst: chamber.value === 'true', firstLayerSequence: order(first.value), otherLayersSequence: parseRows() };
  }

  // When the on-bed controls no longer fit, use the unoccupied side of the stage.
  // The original command descriptors own availability and dispatch in both presentations.
  function commandButton(cmd, locked) {
    const b = button(cmd.icon, cmd.label, cmd.run);
    b.disabled = !!cmd.disabled;
    b.dataset.action = cmd.key;
    if (cmd.key === 'lock') b.setAttribute('aria-pressed', String(locked));
    return b;
  }

  function activeTools(layer, commands) {
    const rail = el('div', { class: 'plate-active-tools g-hud', role: 'group', hidden: true });
    layer.append(rail);
    let last = '';
    return (plate, key) => {
      rail.hidden = !plate;
      if (!plate) return;
      const lang = window.bsgUi.look().language;
      const identity = JSON.stringify([plate.id, key, lang]);
      if (last === identity) return;
      last = identity;
      const focus = rail.contains(document.activeElement) ? document.activeElement.dataset.action : null;
      const labels = {
        orient: ['Auto orient', '自動擺向'], arrange: ['Arrange', '排好物件'],
        lock: plate.locked ? ['Unlock', '解鎖'] : ['Lock', '鎖定'],
        custom: ['Customize', '自訂設定'], group: ['Group Ink', 'Ink 分組'], delete: ['Delete', '刪除'],
      };
      const rename = button('edit', 'Rename plate ' + plate.number, plate.rename);
      rename.disabled = plate.locked;
      rename.dataset.action = 'rename';
      rename.prepend(el('b', { text: String(plate.number).padStart(2, '0') }),
        el('span', { text: plate.name, 'data-no-words': !!plate.customName }));
      const buttons = commands(plate.id).map((cmd) => {
        const b = commandButton(cmd, plate.locked);
        const [en, yue] = labels[cmd.key];
        const label = lang === 'both' ? en + '\n' + yue : lang === 'yue' ? yue : en;
        b.append(el('span', { text: label }));
        return b;
      });
      rail.dataset.plateId = String(plate.id);
      rail.setAttribute('aria-label', 'Actions for plate ' + plate.number);
      rail.replaceChildren(rename, ...buttons);
      if (focus) [rename, ...buttons].find((b) => b.dataset.action === focus && !b.disabled)?.focus({ preventScroll: true });
    };
  }

  function labelPlateMenu() {
    const menu = document.getElementById('btn-plate-menu');
    if (!menu || menu.querySelector('.plate-menu-label')) return;
    menu.setAttribute('aria-haspopup', 'menu');
    menu.append(el('span', { class: 'plate-menu-label', text: 'Plate actions' }));
  }
  // The toolbar is installed by plate.js after this script, even when WebGL is unavailable.
  document.addEventListener('DOMContentLoaded', labelPlateMenu, { once: true });

  function overlays(canvas, commands, menu) {
    const layer = el('div', { class: 'plate-overlays' });
    canvas.after(layer);
    const entries = new Map();
    const showActive = activeTools(layer, commands);
    const place = (node, [x, y]) => { node.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)'; };
    function create(p) {
      const group = el('div', { class: 'plate-overlay', dataset: { plateId: p.id } });
      const rename = button('edit', 'Rename plate ' + p.number, p.rename);
      rename.className = 'plate-name';
      rename.prepend(el('span', { text: p.name }));
      const number = button('target', 'Focus plate ' + p.number, p.focus);
      number.className = 'plate-number';
      number.prepend(String(p.number).padStart(2, '0'));
      const more = button('more', 'Actions for plate ' + p.number, (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        menu(p.id, r.left, r.bottom);
      });
      more.className = 'plate-more';
      const rail = el('div', { class: 'plate-commands' }, commands(p.id).map((cmd) => commandButton(cmd, p.locked)), more);
      const surface = el('span', { class: 'plate-surface', text: p.type });
      const nozzle = el('span', { class: 'plate-nozzle', text: 'Left nozzle only' });
      const badge = el('span', { class: 'plate-badge', 'aria-hidden': 'true' },
        el('b', { text: String(p.number).padStart(2, '0') }), el('span', { text: p.name, 'data-no-words': !!p.customName }));
      group.append(rename, number, rail, surface, nozzle, badge);
      layer.append(group);
      return { group, rename, number, rail, surface, nozzle, badge };
    }
    return (v) => {
      const { width, depth, toolAreas } = v.bed;
      let candidate = null, candidateKey = '', occupied = 0;
      const desktop = canvas.dataset.stageLayout !== 'narrow' && canvas.clientWidth >= 630 && canvas.clientHeight >= 380;
      const present = new Set(v.plates.map((p) => p.id));
      for (const [id, entry] of entries) if (!present.has(id)) { entry.group.remove(); entries.delete(id); }
      for (const p of v.plates) {
        let entry = entries.get(p.id);
        const key = JSON.stringify([p.number, p.name, p.type, p.locked, p.count, v.plates.length, v.bed.model, toolAreas.length]);
        if (!entry || entry.key !== key) {
          entry?.group.remove();
          entry = { ...create(p), key };
          entries.set(p.id, entry);
        }
        const { group, rename, number, rail, surface, nozzle, badge } = entry;
        const [x, y] = p.origin;
        const tl = v.project(x, y + depth), tr = v.project(x + width, y + depth);
        const br = v.project(x + width, y), bl = v.project(x, y);
        group.hidden = !tl || !tr || !br || !bl;
        if (group.hidden) { occupied = Infinity; continue; }
        const w = tr[0] - tl[0], h = br[1] - tr[1];
        // When the plate turns away from the camera, keep its number and menu at its bounds.
        const xs = [tl[0], tr[0], br[0], bl[0]], ys = [tl[1], tr[1], br[1], bl[1]];
        const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
        const compact = w < 168 || h < 167 || Math.abs(tr[1] - tl[1]) > 22 || Math.abs(br[0] - tr[0]) > 55;
        const dense = canvas.dataset.stageLayout === 'narrow' || right - left < 108 || bottom - top < 88;
        if (desktop) {
          // Reserve the projected build volume, not just the flat bed. A tall object may
          // extend farther to the right than its footprint in perspective.
          occupied = Math.max(occupied, right + (dense ? 0 : 34));
          if (p.height) for (const dx of [0, width]) for (const dy of [0, depth]) {
            const point = v.project(x + dx, y + dy, p.height);
            occupied = Math.max(occupied, point ? point[0] : Infinity);
          }
          if (p.active && (dense || compact)) { candidate = p; candidateKey = key; }
        }
        group.classList.toggle('dense', dense);
        badge.hidden = !dense || right - left < 30 || bottom - top < 24;
        if (!badge.hidden) {
          badge.style.maxWidth = Math.floor(right - left) + 'px';
          badge.lastElementChild.hidden = right - left < 72;
          place(badge, [left, top - Math.min(19, (bottom - top) * .18)]);
        }
        group.classList.toggle('compact', compact);
        group.classList.toggle('is-active', p.active);
        rename.hidden = right - left < 85;
        rename.style.maxWidth = Math.max(48, (compact ? right - left : w) - 6) + 'px';
        place(rename, [compact ? left : tl[0], top - 27]);
        place(rail, [compact ? right + 3 : tr[0] + 5, top + 3]);
        place(number, [right + 3, bottom - 23]);
        surface.hidden = w < 155 || Math.abs(tl[1] - tr[1]) > 24;
        surface.style.maxWidth = Math.max(1, w - 12) + 'px';
        place(surface, [(tl[0] + tr[0]) / 2, tl[1] + 5]);
        nozzle.hidden = compact || toolAreas.length !== 2 || toolAreas[1].x * w / width < 14 || Math.abs(bl[0] - tl[0]) > 25;
        place(nozzle, [tl[0] + 2, (tl[1] + bl[1]) / 2]);
      }
      const room = desktop && occupied + 250 <= canvas.clientWidth;
      showActive(room ? candidate : null, candidateKey);
      layer.classList.toggle('has-active-tools', !!candidate && room);
    };
  }
  window.BsgPlateControls = { edit, overlays };
})();
