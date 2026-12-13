// The info button beside each process setting. Pressing it opens a panel beside the setting with
// two views, Explain and Guided steps, and a playground: a copy of the setting's control that
// shows what a value means. The playground value lives only in this panel; nothing it does is
// saved or reaches the project. Escape, the close button or a press outside close the panel and
// put focus back on the info button.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const ui = window.bsgUi;
  const { el } = Kit;
  const P = window.BsgPrepare;
  const G = window.BsgProcessGuide;
  const BARS = 20;
  const withVar = (node, name, value) => { node.style.setProperty(name, String(value)); return node; };
  let open = null;   // { pop, owner, key }

  const S = () => ui.prepareSettings;
  const info = () => (S() ? S().info() : { values: {}, preset: {} });
  const presetName = (inf) => inf.processLabel || inf.process || 'the process preset';
  const projectName = () => {
    const t = (document.getElementById('project-name')?.textContent || '').trim();
    return t && t !== 'No model open' ? t : 'your project';
  };
  const defOf = (key) => (key === 'startupMode' ? P.STARTUP : P.SETTINGS.find((d) => d.key === key));
  const unit = (def) => (def.unit ? ` ${def.unit}` : def.kind === 'percent' ? '%' : '');

  function close(refocus = true) {
    if (!open) return;
    const { pop, owner } = open;
    open = null;
    owner.setAttribute('aria-expanded', 'false');
    owner.classList.remove('is-open');
    pop.classList.add('is-leaving');
    setTimeout(() => pop.remove(), document.body.classList.contains('bsg-anim') ? 180 : 0);
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', place);
    if (refocus && owner.isConnected) owner.focus();
  }
  function outside(e) {
    if (open && !open.pop.contains(e.target) && !open.owner.contains(e.target)) close(false);
  }
  function onKey(e) {
    if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); close(); }
  }

  // Beside the panel that holds the setting: to its right when there is room, else to its left,
  // else under the button. The arrow points at the button.
  function place() {
    if (!open) return;
    const { pop, owner } = open;
    const b = owner.getBoundingClientRect();
    const panel = (owner.closest('.g-ps-set, .g-card, .g-pd, aside') || owner).getBoundingClientRect();
    const w = pop.offsetWidth, h = pop.offsetHeight, gap = 14, vw = innerWidth, vh = innerHeight;
    let side = 'right';
    let x = panel.right + gap;
    if (x + w > vw - 8) { side = 'left'; x = panel.left - gap - w; }
    if (x < 8) { side = 'below'; x = Math.min(Math.max(8, b.left + b.width / 2 - w / 2), vw - w - 8); }
    let y = side === 'below' ? b.bottom + gap : b.top + b.height / 2 - 40;
    y = Math.min(Math.max(8, y), Math.max(8, vh - h - 8));
    pop.style.left = `${Math.round(x)}px`;
    pop.style.top = `${Math.round(y)}px`;
    pop.dataset.side = side;
    const arrow = side === 'below' ? b.left + b.width / 2 - x : b.top + b.height / 2 - y;
    pop.style.setProperty('--arrow', `${Math.round(Math.min(Math.max(16, arrow), (side === 'below' ? w : h) - 16))}px`);
  }

  function playground(def, inf) {
    const g = G.guideFor(def.key);
    const start = G.start(def, inf.values[def.key] ?? inf.preset[def.key]);
    let v = start;
    const ctx = () => ({ lineWidth: inf.values.line_width ?? inf.preset.line_width, layerHeight: inf.values.layer_height ?? inf.preset.layer_height });
    const bars = el('div', { class: 'g-pi-bars', 'aria-hidden': 'true' }, ...Array.from({ length: BARS }, (_, i) => withVar(el('i'), '--b', i)));
    const out = el('p', { class: 'g-pi-result', role: 'status', 'aria-live': 'polite' });
    const shown = el('b', { class: 'g-num g-pi-val' });
    let control, sync;
    if (g.play.kind === 'number') {
      const r = G.range(def);
      control = el('input', { type: 'range', class: 'g-range', min: String(r.min), max: String(r.max), step: String(r.step), value: String(v), 'aria-label': `Try a ${def.label.toLowerCase()}`, oninput: (e) => { v = Number(e.target.value); paint(); } });
      sync = () => { control.value = String(v); };
    } else if (g.play.kind === 'switch') {
      const box = el('input', { type: 'checkbox', role: 'switch', 'aria-label': `Try ${def.label.toLowerCase()} on or off`, onchange: (e) => { v = e.target.checked; paint(); } });
      control = el('span', { class: 'g-switch' }, box, el('span'));
      sync = () => { box.checked = !!v; };
    } else {
      control = el('div', { class: 'g-seg g-pi-seg', role: 'group', 'aria-label': `Try a ${def.label.toLowerCase()}` },
        ...def.choices.map((c) => el('button', { type: 'button', dataset: { v: c.value }, onclick: () => { v = c.value; paint(); } }, c.label)));
      sync = () => control.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
    }
    function paint() {
      sync();
      const share = G.share(def, v);
      const on = Math.round(share * BARS);
      bars.querySelectorAll('i').forEach((b, i) => b.classList.toggle('is-on', i < Math.max(on, g.play.kind === 'switch' && !v ? 0 : 1)));
      shown.textContent = g.play.kind === 'number' ? `${Number(Number(v).toFixed(2))}${unit(def)}` : g.play.kind === 'switch' ? (v ? 'On' : 'Off') : (def.choices.find((c) => c.value === v) || {}).label || '';
      out.textContent = G.result(def, v, ctx());
      box.classList.toggle('is-tried', v !== start);
    }
    const reset = el('button', { type: 'button', class: 'g-btn g-pi-reset', onclick: () => { v = start; paint(); } }, Kit.icon('undo', 16), 'Reset');
    const box = el('section', { class: 'g-pi-play', 'aria-label': 'Playground, not your project' },
      el('div', { class: 'g-pi-playhead' }, Kit.icon('spark', 16), el('span', { text: 'Playground, not your project' }), shown),
      el('div', { class: 'g-pi-playrow' }, control, reset),
      bars, out);
    paint();
    return { box, state: () => ({ value: v, start, result: out.textContent }) };
  }

  function build(def) {
    const g = G.guideFor(def.key);
    const inf = info();
    const preset = inf.preset[def.key];
    const hasPreset = P.normal(def, preset) !== '';
    const dflt = hasPreset ? `Default: ${P.display(def, preset)} from ${presetName(inf)}.` : 'Default: the preset does not set this, so the engine uses its own value.';
    const span = def.kind !== 'choice' && def.kind !== 'switch' && def.min !== undefined ? ` Allowed: ${def.min} to ${def.max}${unit(def)}.` : '';
    const title = `About ${def.label.toLowerCase()}`;
    const explain = el('div', { class: 'g-pi-view', dataset: { view: 'explain' } },
      el('p', { class: 'g-pi-what', text: g.what }),
      el('p', { class: 'g-pi-default' }, Kit.icon('check', 16), el('span', { text: dflt + span })),
      el('p', { class: 'g-pi-example' }, el('b', { text: 'Example: ' }), g.example));
    const steps = el('ol', { class: 'g-pi-view g-pi-steps', dataset: { view: 'steps' }, hidden: true },
      ...g.steps.map((s, i) => withVar(el('li', {}, el('span', { class: 'g-pi-n', text: String(i + 1) }), el('span', { text: s })), '--i', i)));
    const tabs = el('div', { class: 'g-seg g-pi-tabs', role: 'group', 'aria-label': 'How to read this' },
      el('button', { type: 'button', 'aria-pressed': 'true', dataset: { v: 'explain' } }, Kit.icon('info', 16), 'Explain'),
      el('button', { type: 'button', 'aria-pressed': 'false', dataset: { v: 'steps' } }, Kit.icon('play', 16), 'Guided steps'));
    tabs.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      tabs.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      explain.hidden = b.dataset.v !== 'explain';
      steps.hidden = b.dataset.v !== 'steps';
      requestAnimationFrame(place);
    });
    const play = playground(def, inf);
    const closeBtn = el('button', { type: 'button', class: 'g-ibtn g-pi-close', 'aria-label': `Close ${title.toLowerCase()}`, title: 'Close', onclick: () => close() }, Kit.icon('x', 16));
    const pop = el('div', { class: 'g-pi g-glass', role: 'dialog', 'aria-label': title, dataset: { key: def.key, g: 'pop' } },
      el('div', { class: 'g-pi-head' }, el('span', { class: 'g-pi-badge' }, Kit.icon('info', 18)), el('h3', { text: title }), el('span', { class: 'g-kbd', text: 'Esc' }), closeBtn),
      tabs, explain, steps, play.box,
      el('p', { class: 'g-pi-note', text: `Playground values live only in this panel. They are never saved and never touch ${projectName()}.` }));
    pop._state = play.state;
    return pop;
  }

  function show(def, owner) {
    if (open && open.owner === owner) { close(); return; }
    close(false);
    if (!G.guideFor(def.key)) return;
    const pop = build(def);
    document.body.append(pop);
    open = { pop, owner, key: def.key };
    owner.setAttribute('aria-expanded', 'true');
    owner.classList.add('is-open');
    place();
    if (window.ResizeObserver) new ResizeObserver(() => place()).observe(pop);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', place);
    pop.querySelector('.g-pi-tabs button').focus();
  }

  // The small round button. Inside a <label> it is a span with the button role, so pressing it
  // does not also flip the label's switch.
  function button(defOrKey, { inLabel = false } = {}) {
    const def = typeof defOrKey === 'string' ? defOf(defOrKey) : defOrKey;
    if (!def || !G.guideFor(def.key)) return null;
    const props = {
      class: 'g-pi-btn', 'aria-label': `About ${def.label.toLowerCase()}`, title: `About ${def.label.toLowerCase()}`,
      'aria-haspopup': 'dialog', 'aria-expanded': 'false', dataset: { info: def.key },
    };
    const b = inLabel ? el('span', { ...props, role: 'button', tabindex: '0' }) : el('button', { ...props, type: 'button' });
    b.append(Kit.icon('info', 14));
    const press = (e) => { e.preventDefault(); e.stopPropagation(); show(def, b); };
    b.addEventListener('click', press);
    if (inLabel) b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') press(e); });
    return b;
  }

  // Prepare's own process card: an info button in front of each setting name it shows.
  function prepareButtons() {
    for (const key of ['layer_height', 'sparse_infill_density', 'wall_loops', 'enable_support']) {
      const prov = document.getElementById(`prov-${key}`);
      const name = prov && prov.closest('.g-prep-setname');
      if (!name || name.querySelector('.g-pi-btn')) continue;
      const b = button(key, { inLabel: !!name.closest('label') });
      if (b) name.firstElementChild.prepend(b);
    }
  }
  prepareButtons();

  ui.processInfo = { button, show: (key, owner) => show(defOf(key), owner), close, isOpen: () => (open ? open.key : ''), state: () => (open ? open.pop._state() : null) };
})();
