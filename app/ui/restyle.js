// The appearance editor: Edit appearance in the right-click menu of any part of the window opens a
// glass panel tied to that part by a line. Style, Type and Animation rows change it live, for its
// default look or for when it is hovered, pressed or focused; Undo and Redo go one change at a time,
// Reset element puts its look back and Copy style carries it to another part. Every look is saved
// with the other settings and read strictly by lib/restyle-core.js. Preferences, Appearance lists
// every restyled part.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const R = window.BsgRestyle;
  const el = Kit.el;
  if (!ui || !R) return;

  // ---------- The saved looks, as one style sheet ----------
  let saved = R.clean(ui.prefs().restyles || []);
  const sheet = el('style', { id: 'g-restyle-sheet' });
  document.head.append(sheet);
  const apply = (list) => { sheet.textContent = R.css(list); };
  apply(saved);
  ui.onPrefs((p) => { if (!pending) { saved = R.clean(p.restyles || []); apply(saved); if (st) draw(); } });
  let pending = null;
  function save(list, { now = false } = {}) {
    saved = list;
    apply(saved);
    clearTimeout(pending);
    const go = () => { pending = null; ui.setPref('restyles', saved); };
    if (now) go(); else pending = setTimeout(go, 350);
  }

  // ---------- Which part a right-click names ----------
  const PART = 'button, a, input, select, textarea, label, h1, h2, h3, h4, .g-chip, .g-card, .g-panel, .g-glass, .g-tab, section, aside, [data-g]';
  const OFF = '.g-rs, .g-rs-ring, .g-pop, .g-dialog, #toasts, canvas';
  function pathOf(node) {
    const steps = [];
    for (let n = node; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      if (n.id && /^[A-Za-z][A-Za-z0-9_-]{0,60}$/.test(n.id)) { const p = [n.id, ...steps.reverse()]; return R.pathOk(p) ? p : null; }
      let i = 1;
      for (let s = n.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === n.tagName) i++;
      steps.push([n.tagName.toLowerCase(), i]);
    }
    return null;
  }
  function kindOf(n) {
    if (n.matches('button, [role=button]')) return 'button';
    if (n.matches('input, select, textarea')) return 'field';
    if (n.matches('h1, h2, h3, h4')) return 'heading';
    if (n.matches('a')) return 'link';
    if (n.matches('label')) return 'label';
    if (n.matches('.g-chip')) return 'chip';
    if (n.matches('.g-tab')) return 'tab';
    if (n.matches('.g-card')) return 'card';
    if (n.matches('section.g-ws')) return 'page';
    if (n.matches('.g-panel, .g-glass, aside')) return 'panel';
    return 'part';
  }
  function labelOf(n) {
    const named = n.getAttribute('aria-label') || n.getAttribute('title') || (n.querySelector('h1, h2, h3') || {}).textContent || n.textContent || n.id || '';
    const name = named.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s/)[0].slice(0, 40).replace(/[<>]/g, '');
    const kind = kindOf(n);
    return (name ? `${name[0].toUpperCase()}${name.slice(1)} ${kind}` : `A ${kind}`).slice(0, R.LIMIT.label);
  }
  // The part under the pointer and the larger parts around it, nearest first.
  function partsAt(target) {
    const out = [];
    for (let n = target && target.closest ? target.closest(PART) : null; n && out.length < 5; n = n.parentElement ? n.parentElement.closest(PART) : null) {
      if (n.closest(OFF)) continue;
      const path = pathOf(n);
      if (path && !out.some((x) => R.keyOf(x.path) === R.keyOf(path))) out.push({ path, label: labelOf(n) });
    }
    return out;
  }
  const find = (path) => { try { return document.querySelector(R.selector(path)); } catch { return null; } };

  // ---------- The panel ----------
  let st = null;
  const TABS = [['style', 'Style', 'brush'], ['type', 'Type', 'text'], ['motion', 'Animation', 'spark']];
  function open(target, { tab = 'style' } = {}) {
    const parts = Array.isArray(target) ? target : partsAt(target);
    if (!parts.length) { Kit.toast('This part cannot be restyled. Try the card or button around it.', { tone: 'warn' }); return null; }
    close();
    st = { parts, at: 0, state: 'default', tab, undo: [], redo: [], node: null, raf: 0 };
    const node = el('aside', { class: 'g-rs g-glass', role: 'dialog', 'aria-label': 'Edit appearance', dataset: { g: 'panel' } });
    const ring = el('div', { class: 'g-rs-ring', 'aria-hidden': 'true' }, el('i'), el('i'), el('i'), el('i'));
    const svgNs = 'http://www.w3.org/2000/svg';
    const link = document.createElementNS(svgNs, 'svg');
    link.setAttribute('class', 'g-rs-link'); link.setAttribute('aria-hidden', 'true');
    const line = document.createElementNS(svgNs, 'path');
    const dotA = document.createElementNS(svgNs, 'circle'); dotA.setAttribute('r', '5');
    const dotB = document.createElementNS(svgNs, 'circle'); dotB.setAttribute('r', '5');
    link.append(line, dotA, dotB);
    document.body.append(ring, link, node);
    Object.assign(st, { node, ring, link, line, dotA, dotB });
    node.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    });
    draw();
    follow();
    return st;
  }
  function close() {
    if (!st) return;
    cancelAnimationFrame(st.raf);
    for (const n of [st.node, st.ring, st.link]) n.remove();
    st = null;
    if (pending) { clearTimeout(pending); pending = null; ui.setPref('restyles', saved); }
  }
  const part = () => st.parts[st.at];
  const look = () => R.lookFor(saved, part().path);
  const values = () => { const l = look(); return (l && l.states[st.state]) || {}; };

  function change(key, value) {
    st.undo.push(saved);
    if (st.undo.length > 60) st.undo.shift();
    st.redo = [];
    save(R.setProp(saved, part().path, part().label, st.state, key, value));
    draw();
  }
  function undo() { if (!st || !st.undo.length) return; st.redo.push(saved); save(st.undo.pop()); draw(); }
  function redo() { if (!st || !st.redo.length) return; st.undo.push(saved); save(st.redo.pop()); draw(); }
  function resetPart() {
    if (!look()) return;
    st.undo.push(saved); st.redo = [];
    save(R.putBack(saved, part().path), { now: true });
    draw();
    Kit.toast(`${part().label}: its look is back.`);
  }
  function copyStyle() {
    const l = look();
    copied = l ? JSON.parse(JSON.stringify(l.states)) : null;
    draw();
    if (copied) Kit.toast('Style copied. Paste it on another part from its right-click menu.');
  }
  let copied = null;
  function pasteOn(target) {
    const [p] = partsAt(target);
    if (!p || !copied) return;
    const before = saved;
    save(R.paste(saved, p.path, p.label, copied), { now: true });
    Kit.toast(`Style pasted on ${p.label}.`, { action: { label: 'Undo', icon: 'undo', run: () => save(before, { now: true }) } });
  }
  function putBackAt(target) {
    const [p] = partsAt(target).filter((x) => R.lookFor(saved, x.path));
    if (!p) return;
    const before = saved;
    save(R.putBack(saved, p.path), { now: true });
    Kit.toast(`${p.label}: its look is back.`, { action: { label: 'Undo', icon: 'undo', run: () => save(before, { now: true }) } });
  }

  // Plays the part's transition once; with reduced motion, a 150 ms crossfade.
  function play() {
    const n = find(part().path);
    if (!n) return;
    const v = { ...(look() && look().states.default), ...values() };
    if (!document.body.classList.contains('bsg-anim')) { n.animate([{ opacity: 1 }, { opacity: 0.35 }, { opacity: 1 }], { duration: 150 }); return; }
    const ease = v.easing ? R.PROPS.easing.css(v.easing).find(([p]) => p === 'transition-timing-function')[1] : 'cubic-bezier(.2, 0, 0, 1)';
    n.animate([{ transform: 'none' }, { transform: 'translateY(-6px) scale(1.06)', filter: 'brightness(1.15)' }, { transform: 'none' }],
      { duration: Math.max(240, (v.duration === undefined ? 400 : v.duration) * 2), easing: ease });
  }

  // ---------- Drawing the rows ----------
  const resetBtn = (key, has) => el('button', { type: 'button', class: 'g-btn is-text g-rs-reset', disabled: !has, title: 'Put this property back', onclick: () => change(key, undefined) }, Kit.icon('undo', 14), 'Reset');
  function colourRow(key) {
    const p = R.PROPS[key];
    const v = values()[key];
    const custom = el('input', { type: 'color', class: 'g-rs-custom', 'aria-label': `${p.label}: your own colour`, title: 'Your own colour', value: v && /^#/.test(v) ? v : '#00ae42' });
    custom.addEventListener('change', () => change(key, custom.value.toLowerCase()));
    return el('div', { class: 'g-rs-row' },
      el('div', { class: 'g-rs-rhead' }, el('span', { class: 'g-lbl', text: p.label }), el('span', { class: 'g-cap', text: R.colourName(v) }), resetBtn(key, v !== undefined)),
      el('div', { class: 'g-rs-swatches', role: 'radiogroup', 'aria-label': p.label },
        ...R.SWATCHES.map((s) => el('button', { type: 'button', role: 'radio', class: 'g-rs-sw', 'aria-checked': String(v === s.id), 'aria-label': s.label, title: s.label, style: { background: s.css }, onclick: () => change(key, v === s.id ? undefined : s.id) },
          v === s.id ? Kit.icon('check', 16) : null)),
        el('label', { class: `g-rs-sw is-custom${v && /^#/.test(v) ? ' is-on' : ''}`, title: 'Your own colour', style: v && /^#/.test(v) ? { background: v } : {} }, Kit.icon('palette', 16), custom)));
  }
  function numberRow(key) {
    const p = R.PROPS[key];
    const v = values()[key];
    const mid = key === 'size' || key === 'lineHeight' || key === 'opacity' ? 100 : key === 'duration' ? 300 : key === 'textSize' ? 14 : key === 'letterSpacing' ? 0 : Math.round((p.min + p.max) / 2);
    const shown = el('b', { class: 'g-rs-val', text: v === undefined ? 'Default' : `${v} ${p.unit}` });
    const input = el('input', { type: 'range', class: 'g-rs-range', min: String(p.min), max: String(p.max), step: String(p.step), value: String(v === undefined ? Math.min(p.max, Math.max(p.min, mid)) : v), 'aria-label': p.label });
    const fill = () => input.style.setProperty('--at', `${((Number(input.value) - p.min) / (p.max - p.min)) * 100}%`);
    fill();
    input.addEventListener('input', () => { fill(); shown.textContent = `${input.value} ${p.unit}`; save(R.setProp(saved, part().path, part().label, st.state, key, Number(input.value))); });
    input.addEventListener('pointerdown', () => { st.undo.push(saved); st.redo = []; });
    input.addEventListener('keydown', () => { if (!input.dataset.pushed) { st.undo.push(saved); st.redo = []; input.dataset.pushed = '1'; } });
    input.addEventListener('change', () => { delete input.dataset.pushed; draw(); });
    return el('div', { class: 'g-rs-row' },
      el('div', { class: 'g-rs-rhead' }, el('span', { class: 'g-lbl', text: p.label }), shown, resetBtn(key, v !== undefined)), input);
  }
  function choiceRow(key) {
    const p = R.PROPS[key];
    const v = values()[key];
    const opts = [['', 'Default'], ...p.options];
    return el('div', { class: 'g-rs-row' },
      el('div', { class: 'g-rs-rhead' }, el('span', { class: 'g-lbl', text: p.label }), resetBtn(key, v !== undefined)),
      opts.length > 5
        ? (() => {
          const sel = el('select', { 'aria-label': p.label }, ...opts.map(([id, label]) => el('option', { value: id, text: label })));
          sel.value = v || '';
          sel.addEventListener('change', () => change(key, sel.value || undefined));
          setTimeout(() => Kit.dropdown(sel));
          return el('div', { class: 'g-rs-sel' }, sel);
        })()
        : el('div', { class: 'g-seg g-rs-seg', role: 'radiogroup', 'aria-label': p.label },
          ...opts.map(([id, label]) => el('button', { type: 'button', 'aria-pressed': String((v || '') === id), onclick: () => change(key, id || undefined) }, (v || '') === id ? Kit.icon('check', 14) : null, label))));
  }
  const ROWS = {
    style: ['fill', 'text', 'edge', 'radius', 'size', 'density', 'opacity', 'shadow'],
    type: ['font', 'weight', 'textSize', 'lineHeight', 'letterSpacing', 'textCase'],
    motion: ['easing', 'duration'],
  };

  function draw() {
    if (!st) return;
    const scroll = st.node.querySelector('.g-rs-body') ? st.node.querySelector('.g-rs-body').scrollTop : 0;
    const l = look();
    const partSel = el('select', { 'aria-label': 'Which part' }, ...st.parts.map((p, i) => el('option', { value: String(i), text: p.label })));
    partSel.value = String(st.at);
    partSel.addEventListener('change', () => { st.at = Number(partSel.value); st.undo = []; st.redo = []; draw(); });
    const stateSel = el('select', { 'aria-label': 'Which state' }, ...R.STATES.map(([id, label]) => el('option', { value: id, text: l && l.states[id] && id !== 'default' ? `${label}, changed` : label })));
    stateSel.value = st.state;
    stateSel.addEventListener('change', () => { st.state = stateSel.value; draw(); });
    const tabs = el('div', { class: 'g-seg g-rs-tabs', role: 'tablist', 'aria-label': 'Edit appearance parts' },
      ...TABS.map(([id, label, icon]) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(st.tab === id), 'aria-pressed': String(st.tab === id), onclick: () => { st.tab = id; draw(); } },
        st.tab === id ? Kit.icon('check', 14) : Kit.icon(icon, 14), label)));
    const rows = ROWS[st.tab].map((k) => (R.PROPS[k].kind === 'colour' ? colourRow(k) : R.PROPS[k].kind === 'number' ? numberRow(k) : choiceRow(k)));
    const extra = st.tab === 'type'
      ? el('p', { class: 'g-cap g-rs-note', text: 'Each property resets on its own. Text size and spacing follow Interface size in Preferences.' })
      : st.tab === 'motion'
        ? el('div', { class: 'g-rs-row' },
          el('button', { type: 'button', class: 'g-btn is-filled g-rs-play', dataset: { g: 'cta' }, onclick: play }, Kit.icon('play', 16), 'Play the transition'),
          el('span', { class: 'g-cap', text: 'With reduced motion this plays as a 150 ms crossfade.' }))
        : null;
    const n = st.undo.length;
    const hist = n ? `${n} ${n === 1 ? 'change' : 'changes'} this visit. Undo goes back one at a time.` : (l ? `${R.count(l)} saved ${R.count(l) === 1 ? 'change' : 'changes'} on this part. History is kept.` : 'No changes yet. History is kept.');
    st.node.replaceChildren(
      el('div', { class: 'g-rs-head' },
        el('span', { class: 'g-rs-hi' }, Kit.icon('palette', 20)),
        el('h2', { text: 'Edit appearance' }),
        el('span', { class: 'g-chip g-rs-live' }, el('i', { class: 'g-rs-dot' }), 'Live preview'),
        el('button', { type: 'button', class: 'g-ibtn', 'aria-label': 'Close the appearance editor', title: 'Close (Esc)', onclick: close }, Kit.icon('x', 18))),
      el('div', { class: 'g-rs-pick' }, el('div', { class: 'g-rs-sel' }, partSel), el('div', { class: 'g-rs-sel' }, stateSel)),
      tabs,
      el('div', { class: 'g-rs-body', role: 'tabpanel', 'aria-label': TABS.find((t) => t[0] === st.tab)[1] }, ...rows, ...(extra ? [extra] : [])),
      el('div', { class: 'g-rs-foot' },
        el('div', { class: 'g-rs-hrow' },
        el('button', { type: 'button', class: 'g-ibtn', 'aria-label': 'Undo', title: 'Undo (Ctrl+Z)', disabled: !st.undo.length, onclick: undo }, Kit.icon('undo', 18)),
        el('button', { type: 'button', class: 'g-ibtn g-rs-redo', 'aria-label': 'Redo', title: 'Redo (Ctrl+Shift+Z)', disabled: !st.redo.length, onclick: redo }, Kit.icon('undo', 18)),
        el('span', { class: 'g-cap g-rs-hist', 'aria-live': 'polite', text: hist })),
        el('div', { class: 'g-rs-arow' },
        el('button', { type: 'button', class: 'g-btn is-text g-rs-reset', disabled: !l, onclick: resetPart }, Kit.icon('undo', 16), 'Reset element'),
        el('button', { type: 'button', class: 'g-btn is-tonal g-rs-copy', disabled: !l, onclick: copyStyle }, Kit.icon('copy', 16), copied ? 'Copy again' : 'Copy style'),
        el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: close }, Kit.icon('check', 16), 'Done'))));
    for (const s of st.node.querySelectorAll('.g-rs-pick select')) Kit.dropdown(s);
    const body = st.node.querySelector('.g-rs-body');
    body.scrollTop = scroll;
  }

  // ---------- The ring around the part and the line to the panel ----------
  function follow() {
    if (!st) return;
    const n = find(part().path);
    const r = n ? n.getBoundingClientRect() : null;
    const pr = st.node.getBoundingClientRect();
    const W = window.innerWidth;
    // The panel sits on the side away from the part.
    const left = r && r.left + r.width / 2 > W / 2;
    st.node.classList.toggle('is-left', !!left);
    st.ring.hidden = !r || !r.width;
    st.link.hidden = !r || !r.width;
    if (r && r.width) {
      Object.assign(st.ring.style, { left: `${r.left - 6}px`, top: `${r.top - 6}px`, width: `${r.width + 12}px`, height: `${r.height + 12}px` });
      const ax = left ? r.left - 6 : r.right + 6;
      const ay = r.top + r.height / 2;
      const bx = left ? pr.right : pr.left;
      const by = Math.min(Math.max(ay, pr.top + 28), pr.bottom - 28);
      const mx = (ax + bx) / 2;
      st.line.setAttribute('d', `M${ax},${ay} C${mx},${ay} ${mx},${by} ${bx},${by}`);
      st.dotA.setAttribute('cx', ax); st.dotA.setAttribute('cy', ay);
      st.dotB.setAttribute('cx', bx); st.dotB.setAttribute('cy', by);
    }
    st.raf = requestAnimationFrame(follow);
  }

  // ---------- Every restyled part, from Preferences ----------
  async function manage() {
    let finish = null;
    const box = el('div', { class: 'g-rs-manage' });
    const drawList = () => {
      box.replaceChildren(saved.length
        ? el('ul', { class: 'g-rs-list' }, ...saved.slice().reverse().map((l) => el('li', {},
          el('span', { class: 'g-rs-li' }, Kit.icon('brush', 16)),
          el('div', { class: 'g-grow' }, el('b', { text: l.label }),
            el('span', { class: 'g-cap', text: `${R.count(l)} ${R.count(l) === 1 ? 'change' : 'changes'}: ${Object.keys(l.states).map((s) => R.STATES.find((x) => x[0] === s)[1]).join(', ')}${find(l.path) ? '' : '. Not on screen now.'}` })),
          el('button', { type: 'button', class: 'g-btn is-text', disabled: !find(l.path), onclick: () => { finish && finish('edit'); open([{ path: l.path, label: l.label }]); } }, Kit.icon('edit', 14), 'Edit'),
          el('button', { type: 'button', class: 'g-btn is-text', onclick: () => { save(R.putBack(saved, l.path), { now: true }); drawList(); } }, Kit.icon('undo', 14), 'Put back'))))
        : el('p', { class: 'g-cap', text: 'No part has its own look yet. Right-click any part and pick Edit appearance.' }));
    };
    drawList();
    const r = await Kit.dialog({ title: 'Restyled parts', wide: true, body: (done) => { finish = done; return box; }, actions: [
      { label: 'Put every part back', value: 'all', danger: true, disabled: !saved.length },
      { label: 'Close', value: null, kind: 'filled', icon: 'check' },
    ] });
    if (r !== 'all' || !saved.length) return;
    const ok = await Kit.confirmTwoKey({ title: 'Put every restyled part back?', body: `${saved.length} ${saved.length === 1 ? 'part loses its' : 'parts lose their'} own look. Undo stays open in the message afterwards.`, confirmLabel: 'Put every part back' });
    if (!ok) return;
    const before = saved;
    save([], { now: true });
    Kit.toast('Every restyled part has its look back.', { action: { label: 'Undo', icon: 'undo', run: () => save(before, { now: true }) } });
  }

  window.addEventListener('resize', () => { if (st) draw(); });
  ui.restyle = {
    open, close, manage, pasteOn, putBackAt, partsAt, pathOf,
    canPaste: () => !!copied,
    restyledAt: (target) => partsAt(target).some((x) => R.lookFor(saved, x.path)),
    state: () => (st ? { at: st.at, parts: st.parts, state: st.state, tab: st.tab, undo: st.undo.length } : null),
    set: (patch) => { if (st) { Object.assign(st, patch); draw(); } },
    change: (key, value) => { if (st) change(key, value); },
    looks: () => saved,
  };
  ui.addCommand({ label: 'Show every restyled part', run: manage });
})();
