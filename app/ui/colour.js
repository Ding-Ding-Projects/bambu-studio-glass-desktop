// The colour picker page: the Ink slots from Prepare with recent colours; a colour field with hue,
// saturation, brightness and see-through sliders in sRGB or OKLCH; a before and after; an animated
// rainbow; and a translator that reads and writes every notation, checks contrast and finds the
// nearest Ink. Applying a colour sets that slot's colour in Prepare.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const C = window.BsgColour;
  const el = Kit.el;
  const root = document.getElementById('ws-colour');
  const RECENT_KEY = 'bsg.colour.recent';
  const MAX_CHROMA = 0.37;

  const st = {
    slots: [], slot: 0, space: 'srgb',
    hsv: { h: 143, s: 1, v: 0.68 }, lch: { L: 0.65, C: 0.19, h: 147 }, a: 1,
    before: '#00AE42', rainbow: false, typed: '', bad: false, inkFind: '',
  };
  const rgb = () => (st.space === 'oklch' ? C.fromOklch(st.lch, st.a) : C.fromHsv(st.hsv, st.a));
  const hexNow = () => C.hex(rgb());
  const recent = () => { try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(v) ? v.filter((h) => /^#[0-9A-F]{6}$/.test(h)).slice(0, 10) : []; } catch { return []; } };
  const remember = (h) => { const list = [h, ...recent().filter((x) => x !== h)].slice(0, 10); try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* storage full: the list just does not grow */ } };
  const motion = () => document.body.classList.contains('bsg-anim');

  // A colour from outside the field (a slot, a recent swatch, the translator, an Ink): both models follow.
  function setColour(c, { keepHue = true } = {}) {
    const hsv = C.toHsv(c), lch = C.toOklch(c);
    st.hsv = { h: keepHue && hsv.s < 0.01 ? st.hsv.h : hsv.h, s: hsv.s, v: hsv.v };
    st.lch = c.lch ? { ...c.lch } : { L: lch.L, C: lch.C, h: keepHue && lch.C < 0.002 ? st.lch.h : lch.h };
    st.a = c.a ?? 1;
    draw();
  }
  // After the field or a slider moved: the other model follows the colour.
  function sync() {
    const c = rgb();
    if (st.space === 'oklch') { const h = C.toHsv(c); st.hsv = { h: h.s < 0.01 ? st.hsv.h : h.h, s: h.s, v: h.v }; } else { const l = C.toOklch(c); st.lch = { L: l.L, C: l.C, h: l.C < 0.002 ? st.lch.h : l.h }; }
  }

  // ---------- Left: Ink slots and recent colours ----------
  const find = Kit.search({ label: 'Search Ink slots', placeholder: 'Search slots by Ink or colour', onChange: () => drawSlots() });
  const slotList = el('div', { class: 'g-cp-slots', role: 'listbox', 'aria-label': 'Ink slots' });
  const recentBox = el('div', { class: 'g-cp-recent', role: 'group', 'aria-label': 'Recent colours' });
  const left = el('section', { class: 'g-glass g-cp-left', dataset: { g: 'panel' } },
    el('div', { class: 'g-cp-head' }, el('span', { class: 'g-cp-lbl', text: 'Ink slots' }), el('h2', { text: 'Set up in Prepare' })),
    find.el, slotList,
    el('span', { class: 'g-cp-lbl', text: 'Recent colours' }), recentBox,
    el('div', { class: 'g-spacer' }),
    el('p', { class: 'g-cap', text: 'Double-click an Ink slot in Prepare to open it here. Applying a colour changes the slot colour Prepare and painting show.' }));

  function describe(hex) {
    const c = C.parse(hex);
    const near = C.nearestInks(c, C.INKS, 1)[0];
    if (near && near.diff < 2.5) return `${near.name} ${hex}`;
    const n = C.nameOf(c);
    return n ? `${n} ${hex}` : hex;
  }
  function drawSlots() {
    const m = find.matcher();
    slotList.textContent = '';
    for (const [i, s] of st.slots.entries()) {
      const hex = C.hex(C.parse(s.colour) || { r: 0, g: 0, b: 0 });
      const words = `Slot ${s.slot}, ${s.short}`;
      const sub = describe(hex);
      if (!m.empty && !m.test(words) && !m.test(sub)) continue;
      const on = i === st.slot;
      slotList.append(el('button', { type: 'button', role: 'option', 'aria-selected': String(on), class: `g-cp-slot${on ? ' is-on' : ''}`, onclick: () => pickSlot(i) },
        el('i', { class: 'g-cp-dot', style: { background: hex } }),
        el('span', { class: 'g-grow' }, el('b', { text: words }), el('span', { class: 'g-cap', text: sub }))));
    }
    if (!slotList.children.length) slotList.append(el('p', { class: 'g-cap', text: st.slots.length ? 'No slot matches this search. Clear the search to see every slot.' : 'Prepare has no Ink slots yet.' }));
    recentBox.textContent = '';
    const list = recent();
    for (const h of list) recentBox.append(el('button', { type: 'button', class: 'g-cp-swatch', title: `Use ${h}`, 'aria-label': `Use ${h}`, style: { background: h }, onclick: () => setColour(C.parse(h)) }));
    if (!list.length) recentBox.append(el('p', { class: 'g-cap', text: 'Colours you apply show here.' }));
  }
  function pickSlot(i) {
    st.slot = i;
    const s = st.slots[i];
    st.before = s ? C.hex(C.parse(s.colour) || { r: 0, g: 0, b: 0 }) : '#000000';
    setColour(C.parse(st.before));
  }
  function loadSlots() {
    st.slots = ui.preparePanel && ui.preparePanel.inks ? ui.preparePanel.inks() : [];
    if (st.slot >= st.slots.length) st.slot = 0;
  }

  // ---------- Centre: field, sliders, before and after ----------
  const title = el('h2');
  const spaceNote = el('p', { class: 'g-cap' });
  const spaceSel = el('select', { 'aria-label': 'Colour space' },
    el('option', { value: 'srgb', text: 'sRGB' }), el('option', { value: 'oklch', text: 'OKLCH, even steps' }));
  spaceSel.addEventListener('change', () => { st.space = spaceSel.value; draw(); });
  const canvas = el('canvas', { width: '240', height: '120', class: 'g-cp-canvas', 'aria-hidden': 'true' });
  const thumb = el('span', { class: 'g-cp-thumb' });
  const fieldTag = el('span', { class: 'g-cp-tag' });
  const field = el('div', { class: 'g-cp-field', tabindex: '0', role: 'slider', 'aria-label': 'Colour field' }, canvas, fieldTag, thumb);
  const sliders = el('div', { class: 'g-cp-sliders' });
  const beforeBox = el('button', { type: 'button', class: 'g-cp-cmp', title: 'Go back to the colour from before', onclick: () => setColour(C.parse(st.before)) });
  const afterBox = el('div', { class: 'g-cp-cmp' });
  const note = el('p', { class: 'g-cap' });
  const rainSw = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Animated rainbow' });
  rainSw.addEventListener('change', () => setRainbow(rainSw.checked));
  const resetBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => setColour(C.parse(st.before)) }, Kit.icon('undo', 16), 'Reset');
  const applyBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => apply() }, Kit.icon('check', 16), 'Apply');
  const mid = el('section', { class: 'g-glass g-cp-mid', dataset: { g: 'panel' } },
    el('div', { class: 'g-cp-row' }, el('div', { class: 'g-grow' }, title, spaceNote), el('div', { class: 'g-cp-space' }, spaceSel)),
    field, sliders,
    el('div', { class: 'g-cp-cmps' }, beforeBox, afterBox), note,
    el('div', { class: 'g-spacer' }),
    el('div', { class: 'g-cp-foot' },
      el('label', { class: 'g-cp-rain' }, el('span', { class: 'g-switch' }, rainSw, el('span')), el('b', { text: 'Animated rainbow' })),
      el('div', { class: 'g-grow' }), resetBtn, applyBtn));
  Kit.dropdown(spaceSel);

  function drawField() {
    const w = canvas.width, h = canvas.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let c, out = false;
        if (st.space === 'oklch') {
          const m = C.fromOklch({ L: 1 - y / (h - 1), C: x / (w - 1) * MAX_CHROMA, h: st.lch.h });
          c = m; out = !m.inside;
        } else c = C.fromHsv({ h: st.hsv.h, s: x / (w - 1), v: 1 - y / (h - 1) });
        const k = (y * w + x) * 4;
        // Outside sRGB: the nearest colour inside, behind thin stripes, so the edge of the gamut shows.
        const dim = out && (x + y) % 6 < 2 ? 0.55 : 1;
        img.data[k] = c.r * dim; img.data[k + 1] = c.g * dim; img.data[k + 2] = c.b * dim; img.data[k + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  function fieldPos() {
    return st.space === 'oklch' ? { x: Math.min(1, st.lch.C / MAX_CHROMA), y: 1 - st.lch.L } : { x: st.hsv.s, y: 1 - st.hsv.v };
  }
  function fieldSet(x, y) {
    x = Math.min(1, Math.max(0, x)); y = Math.min(1, Math.max(0, y));
    if (st.space === 'oklch') st.lch = { ...st.lch, C: x * MAX_CHROMA, L: 1 - y }; else st.hsv = { ...st.hsv, s: x, v: 1 - y };
    sync(); draw({ field: false });
  }
  field.addEventListener('pointerdown', (e) => {
    field.setPointerCapture(e.pointerId);
    field.classList.add('is-drag');
    const move = (ev) => { const r = field.getBoundingClientRect(); fieldSet((ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height); };
    move(e);
    const up = () => { field.classList.remove('is-drag'); field.removeEventListener('pointermove', move); field.removeEventListener('pointerup', up); field.removeEventListener('pointercancel', up); };
    field.addEventListener('pointermove', move); field.addEventListener('pointerup', up); field.addEventListener('pointercancel', up);
  });
  field.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 0.1 : 0.01, p = fieldPos();
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    fieldSet(p.x + d[0], p.y + d[1]);
  });

  // Each slider: what it reads, what it sets, its track and how its value reads out.
  function sliderDefs() {
    const c = rgb(), solid = C.hex(c);
    const rainbowTrack = 'linear-gradient(90deg, #f00, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00)';
    const alpha = `linear-gradient(90deg, transparent, ${solid}), repeating-conic-gradient(#888 0 25%, #ccc 0 50%) 0 0 / 12px 12px`;
    if (st.space === 'oklch') {
      const ch = (k) => C.hex(C.fromOklch({ ...st.lch, C: k * MAX_CHROMA }));
      return [
        { id: 'h', label: 'Hue', min: 0, max: 360, step: 1, get: () => st.lch.h, set: (v) => { st.lch.h = v; }, out: (v) => `${Math.round(v)} deg`, track: rainbowTrack },
        { id: 'c', label: 'Chroma', min: 0, max: MAX_CHROMA, step: 0.001, get: () => st.lch.C, set: (v) => { st.lch.C = v; }, out: (v) => v.toFixed(3), track: `linear-gradient(90deg, ${ch(0)}, ${ch(0.33)}, ${ch(0.66)}, ${ch(1)})` },
        { id: 'l', label: 'Lightness', min: 0, max: 1, step: 0.001, get: () => st.lch.L, set: (v) => { st.lch.L = v; }, out: (v) => `${Math.round(v * 100)}%`, track: `linear-gradient(90deg, #000, ${C.hex(C.fromOklch({ ...st.lch, L: 0.6 }))}, #fff)` },
        { id: 'a', label: 'Opacity', min: 0, max: 1, step: 0.01, get: () => st.a, set: (v) => { st.a = v; }, out: (v) => `${Math.round(v * 100)}%`, track: alpha },
      ];
    }
    const at = (o) => C.hex(C.fromHsv({ ...st.hsv, ...o }));
    return [
      { id: 'h', label: 'Hue', min: 0, max: 360, step: 1, get: () => st.hsv.h, set: (v) => { st.hsv.h = v; }, out: (v) => `${Math.round(v)} deg`, track: rainbowTrack },
      { id: 's', label: 'Saturation', min: 0, max: 1, step: 0.01, get: () => st.hsv.s, set: (v) => { st.hsv.s = v; }, out: (v) => `${Math.round(v * 100)}%`, track: `linear-gradient(90deg, ${at({ s: 0 })}, ${at({ s: 1 })})` },
      { id: 'v', label: 'Brightness', min: 0, max: 1, step: 0.01, get: () => st.hsv.v, set: (v) => { st.hsv.v = v; }, out: (v) => `${Math.round(v * 100)}%`, track: `linear-gradient(90deg, #000, ${at({ v: 1 })})` },
      { id: 'a', label: 'Opacity', min: 0, max: 1, step: 0.01, get: () => st.a, set: (v) => { st.a = v; }, out: (v) => `${Math.round(v * 100)}%`, track: alpha },
    ];
  }
  let sliderSpace = '';
  const sliderEls = {};
  function drawSliders() {
    const defs = sliderDefs();
    if (sliderSpace !== st.space) {
      sliderSpace = st.space;
      sliders.textContent = '';
      for (const d of defs) {
        const input = el('input', { type: 'range', class: 'g-cp-range', min: String(d.min), max: String(d.max), step: String(d.step), 'aria-label': d.label });
        const out = el('output', { class: 'g-cp-out' });
        input.addEventListener('input', () => { const cur = sliderDefs().find((x) => x.id === d.id); cur.set(Number(input.value)); sync(); draw({ field: d.id === 'h' }); });
        sliderEls[d.id] = { input, out };
        sliders.append(el('label', { class: 'g-cp-slider' }, el('b', { text: d.label }), input, out));
      }
    }
    for (const d of defs) {
      const s = sliderEls[d.id];
      if (!s) continue;
      if (document.activeElement !== s.input) s.input.value = String(d.get());
      s.out.textContent = d.out(d.get());
      s.input.style.setProperty('--track', d.track);
      s.input.setAttribute('aria-valuetext', d.out(d.get()));
    }
  }

  let lastFieldKey = '';
  function draw({ field: redrawField = true } = {}) {
    const c = rgb(), hex = C.hex(c), slot = st.slots[st.slot];
    title.textContent = slot ? `Slot ${slot.slot} colour, ${slot.short}` : 'Colour picker';
    spaceSel.value = st.space;
    const inside = st.space !== 'oklch' || c.inside !== false;
    spaceNote.textContent = st.space === 'oklch'
      ? (inside ? 'Active space OKLCH. This colour is inside sRGB, nothing is dropped.' : 'Active space OKLCH. This colour is outside sRGB, so the nearest colour inside is used.')
      : 'Active space sRGB. This colour is inside the sRGB gamut, nothing is dropped.';
    fieldTag.textContent = st.space === 'oklch' ? 'Chroma across, lightness up' : 'Saturation across, brightness up';
    const key = `${st.space}|${Math.round((st.space === 'oklch' ? st.lch.h : st.hsv.h) * 2)}`;
    if (redrawField || key !== lastFieldKey) { drawField(); lastFieldKey = key; }
    const p = fieldPos();
    thumb.style.left = `${p.x * 100}%`;
    thumb.style.top = `${p.y * 100}%`;
    thumb.style.background = hex;
    field.setAttribute('aria-valuetext', `${hex}, ${st.space === 'oklch' ? `chroma ${st.lch.C.toFixed(3)}, lightness ${Math.round(st.lch.L * 100)}%` : `saturation ${Math.round(st.hsv.s * 100)}%, brightness ${Math.round(st.hsv.v * 100)}%`}`);
    drawSliders();
    beforeBox.style.background = st.before;
    beforeBox.replaceChildren(el('span', { class: 'g-cp-chip', text: `Before ${st.before}` }));
    afterBox.style.background = `linear-gradient(${cssOf(c)}, ${cssOf(c)}), repeating-conic-gradient(#888 0 25%, #ccc 0 50%) 0 0 / 14px 14px`;
    afterBox.replaceChildren(el('span', { class: 'g-cp-chip', text: `After ${st.a < 1 ? C.hex8(c) : hex}` }));
    note.textContent = st.rainbow ? rainNote() : slot ? 'Drag the field, use a slider, or type any notation on the right.' : 'Pick an Ink slot on the left to change its colour.';
    applyBtn.replaceChildren(Kit.icon('check', 16), slot ? `Apply to Slot ${slot.slot}` : 'Apply');
    applyBtn.disabled = !slot;
    drawTranslator(c);
  }
  const cssOf = (c) => `rgb(${Math.round(c.r)} ${Math.round(c.g)} ${Math.round(c.b)} / ${Math.round((c.a ?? 1) * 100)}%)`;

  // ---------- The animated rainbow ----------
  let rainFrame = 0, rainLast = 0;
  const rainNote = () => (motion() ? 'The rainbow walks the hue round the wheel once every ten seconds. Apply takes the colour showing then.' : 'Motion is reduced, so the rainbow holds its first colour.');
  function setRainbow(on) {
    st.rainbow = on;
    rainSw.checked = on;
    cancelAnimationFrame(rainFrame);
    rainLast = 0;
    if (on && motion()) rainFrame = requestAnimationFrame(tick);
    draw({ field: false });
  }
  function tick(t) {
    if (!st.rainbow) return;
    if (!document.hidden && !root.hidden && rainLast) {
      const dh = (t - rainLast) / 1000 * 36;
      if (st.space === 'oklch') st.lch.h = (st.lch.h + dh) % 360; else st.hsv.h = (st.hsv.h + dh) % 360;
      sync(); draw({ field: false });
    }
    rainLast = t;
    rainFrame = requestAnimationFrame(tick);
  }

  // ---------- Right: translator and nearest Ink ----------
  const gamutChip = el('span', { class: 'g-cp-gamut' });
  const typeIn = el('input', { type: 'text', class: 'g-cp-type', spellcheck: 'false', autocomplete: 'off', placeholder: '#00AE42, oklch(), a name', 'aria-label': 'Type a colour in any notation' });
  typeIn.addEventListener('input', () => {
    st.typed = typeIn.value;
    const c = C.parse(st.typed);
    st.bad = !!st.typed.trim() && !c;
    if (c) setColour(c); else draw({ field: false });
  });
  const typeErr = el('p', { class: 'g-cp-err', role: 'status' });
  const rows = el('div', { class: 'g-cp-rows' });
  const contrastLine = el('p', { class: 'g-cp-contrast' });
  const inkFind = Kit.search({ label: 'Search Ink colours', placeholder: 'Search Ink by name or type', onChange: () => drawInks(rgb()) });
  const inkList = el('div', { class: 'g-cp-inks' });
  const right = el('section', { class: 'g-glass g-cp-right', dataset: { g: 'panel-r' } },
    el('div', { class: 'g-cp-row' }, el('span', { class: 'g-cp-lbl g-grow', text: 'Translator' }), gamutChip),
    el('label', { class: 'g-cp-typerow' }, el('b', { text: 'Type' }), typeIn), typeErr,
    rows, contrastLine,
    el('span', { class: 'g-cp-lbl', text: 'Nearest Ink' }), inkFind.el, inkList);

  async function copy(text, label) {
    try { await navigator.clipboard.writeText(text); Kit.toast(`Copied ${label}: ${text}`); } catch { Kit.toast('The clipboard could not be reached. Select the text and copy it instead.', { error: true }); }
  }
  function drawTranslator(c) {
    const inside = st.space !== 'oklch' || c.inside !== false;
    gamutChip.textContent = st.space === 'oklch' ? (inside ? 'OKLCH, in sRGB' : 'OKLCH, mapped') : 'sRGB, in gamut';
    gamutChip.classList.toggle('is-warn', !inside);
    typeErr.textContent = st.bad ? `Not a colour yet. Still using ${C.hex(c)}.` : '';
    typeIn.classList.toggle('is-bad', st.bad);
    rows.textContent = '';
    for (const f of C.formats(c)) {
      rows.append(el('div', { class: 'g-cp-fmt' }, el('span', { class: 'g-cp-flbl', text: f.label }), el('code', { text: f.value }),
        el('button', { type: 'button', class: 'g-cp-copy', title: `Copy ${f.label}`, 'aria-label': `Copy ${f.label}`, onclick: () => copy(f.value, f.label) }, Kit.icon('copy', 16))));
    }
    const name = C.nameOf(c);
    if (name) rows.append(el('div', { class: 'g-cp-fmt' }, el('span', { class: 'g-cp-flbl', text: 'NAME' }), el('code', { text: name }),
      el('button', { type: 'button', class: 'g-cp-copy', title: 'Copy name', 'aria-label': 'Copy name', onclick: () => copy(name, 'name') }, Kit.icon('copy', 16))));
    const r = C.readability(c);
    contrastLine.replaceChildren(Kit.icon('eye', 16), el('span', { text: `White text ${r.white.toFixed(1)}:1, black text ${r.black.toFixed(1)}:1. Labels on this colour use ${r.best}.` }));
    drawInks(c);
  }
  function drawInks(c) {
    const m = inkFind.matcher();
    const list = m.empty ? C.nearestInks(c, C.INKS, 3) : C.nearestInks(c, C.INKS.filter((i) => m.test(`${i.name} ${i.kind} ${i.hex}`)), 6);
    inkList.textContent = '';
    for (const i of list) {
      inkList.append(el('div', { class: 'g-cp-ink' }, el('i', { class: 'g-cp-dot', style: { background: i.hex } }),
        el('span', { class: 'g-grow' }, el('b', { text: i.name }), el('span', { class: 'g-cap', text: `${i.kind}, ${i.hex}, off by ${i.diff.toFixed(1)}`, title: 'How far apart the two colours are; about 2 is the smallest difference most people see' })),
        el('button', { type: 'button', class: 'g-btn is-tonal g-cp-use', onclick: () => setColour(C.parse(i.hex)) }, Kit.icon('check', 14), 'Use')));
    }
    if (!list.length) inkList.append(el('p', { class: 'g-cap', text: 'No Ink in the list matches this search.' }));
  }

  // ---------- Applying ----------
  function apply() {
    const slot = st.slots[st.slot];
    if (!slot) return;
    const hex = hexNow();
    if (!ui.preparePanel || !ui.preparePanel.setColour || !ui.preparePanel.setColour(st.slot, hex)) { Kit.toast('Prepare has no such Ink slot any more.', { error: true }); return; }
    remember(hex);
    st.before = hex;
    loadSlots();
    drawSlots();
    draw({ field: false });
    if (motion()) { applyBtn.classList.remove('is-sent'); void applyBtn.offsetWidth; applyBtn.classList.add('is-sent'); }
    Kit.toast(`Slot ${slot.slot} is now ${hex}.`);
  }

  root.append(el('div', { class: 'g-cp' }, left, mid, right));
  function refresh() { loadSlots(); drawSlots(); draw(); }
  ui.onShow('colour', () => refresh());
  document.addEventListener('bsg:presets', () => { if (!root.hidden) refresh(); });
  document.addEventListener('bsg:inkcolours', () => { loadSlots(); drawSlots(); });
  loadSlots();
  if (st.slots[0]) pickSlot(0); else draw();
  drawSlots();

  ui.colour = {
    state: () => ({ ...st, hex: hexNow(), slots: st.slots.map((s) => ({ ...s })) }),
    open(i = st.slot) { loadSlots(); ui.showWorkspace('colour'); if (st.slots[i]) pickSlot(i); drawSlots(); },
    set(text) { const c = C.parse(text); if (c) setColour(c); return !!c; },
    type(text) { typeIn.value = text; typeIn.dispatchEvent(new Event('input')); },
    space(s) { st.space = s === 'oklch' ? 'oklch' : 'srgb'; draw(); },
    rainbow: setRainbow, apply, refresh,
    findInk(text) { inkFind.input.value = text; inkFind.input.dispatchEvent(new Event('input')); },
  };
  ui.addCommand({ label: 'Colour picker and translator', run: () => ui.colour.open() });
})();
