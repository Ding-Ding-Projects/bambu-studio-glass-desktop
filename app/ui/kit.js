// Interface kit: the house dropdown, search bar with its regex builder, right-click menu,
// toasts, dialogs, two-key confirmation, the alarm and the celebration.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const Match = window.BsgMatch;

  const ICONS = {
    gear: '<circle cx="12" cy="12" r="3"></circle><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"></path>',
    search: '<circle cx="11" cy="11" r="6"></circle><path d="M16 16l5 5"></path>',
    keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"></rect><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"></path>',
    plus: '<path d="M12 5v14M5 12h14"></path>',
    folder: '<path d="M3 7h6l2 2h10v10H3z"></path>',
    book: '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z"></path><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19M9 7h6"></path>',
    cube: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"></path><path d="M4 7.5l8 4.5 8-4.5M12 12v9"></path>',
    warn: '<path d="M12 4l9 16H3z"></path><path d="M12 10v5M12 17.5v.5"></path>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"></path>',
    x: '<path d="M6 6l12 12M18 6L6 18"></path>',
    printer: '<rect x="4" y="4" width="16" height="16" rx="2"></rect><path d="M4 9h16M9 14h6"></path>',
    plug: '<path d="M9 3v5M15 3v5M7 8h10v4a5 5 0 0 1-10 0zM12 17v4"></path>',
    layers: '<path d="M12 4l9 5-9 5-9-5z"></path><path d="M3 14l9 5 9-5"></path>',
    cloud: '<path d="M7 18a4 4 0 0 1 0-8 5 5 0 0 1 9.6-1.5A4.5 4.5 0 0 1 17 18z"></path>',
    min: '<path d="M5 12h14"></path>',
    max: '<rect x="5" y="5" width="14" height="14" rx="2"></rect>',
    home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"></path>',
    a11y: '<circle cx="12" cy="5" r="2"></circle><path d="M4 9h16M12 9v5M8 21l4-7 4 7"></path>',
    chev: '<path d="M6 9l6 6 6-6"></path>',
    regex: '<path d="M5 17v.5M12 5v8M8.5 7l7 4M15.5 7l-7 4"></path><path d="M18 14v5"></path>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"></path><path d="M10 20a2 2 0 0 0 4 0"></path>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"></rect><path d="M8 11V8a4 4 0 0 1 8 0v3"></path>',
    qr: '<rect x="3" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="3" width="7" height="7" rx="1"></rect><rect x="3" y="14" width="7" height="7" rx="1"></rect><path d="M14 14h3v3h-3zM20 14v1M14 20h1M17 20h4v-3"></path>',
    key: '<circle cx="7.5" cy="15.5" r="4.5"></circle><path d="M10.7 12.3 20 3"></path><path d="M16 7l3 3"></path><path d="M14 9l2 2"></path>',
    spark: '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"></path>',
    play: '<path d="M8 5l11 7-11 7z"></path>',
    dice: '<rect x="4" y="4" width="16" height="16" rx="3.5"></rect><circle cx="9" cy="9" r="1.1"></circle><circle cx="15" cy="15" r="1.1"></circle><circle cx="15" cy="9" r="1.1"></circle><circle cx="9" cy="15" r="1.1"></circle><circle cx="12" cy="12" r="1.1"></circle>',
    shuffle: '<path d="M3 7h4l10 10h4"></path><path d="M3 17h4l3-3M14 10l3-3h4"></path><path d="M18 4l3 3-3 3M18 14l3 3-3 3"></path>',
    music: '<path d="M9 18V5l11-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="17" cy="16" r="3"></circle>',
    mute: '<path d="M4 9h4l5-4v14l-5-4H4z"></path><path d="M16 9l5 6M21 9l-5 6"></path>',
    info: '<circle cx="12" cy="12" r="9"></circle><path d="M12 11v6M12 7.5v.5"></path>',
    image: '<rect x="3" y="4" width="18" height="16" rx="3"></rect><circle cx="9" cy="10" r="2"></circle><path d="M21 16l-5-5-9 9"></path>',
    history: '<path d="M4 12a8 8 0 1 0 2.5-5.8L4 8.5"></path><path d="M4 4v4.5h4.5M12 8v4l3 2"></path>',
    download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"></path>',
    upload: '<path d="M12 16V5M7 9l5-5 5 5M5 20h14"></path>',
    globe: '<circle cx="12" cy="12" r="9"></circle><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"></path>',
    palette: '<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2s-.5-2 1-2h2a4 4 0 0 0 4-4c0-5-4-10-9-10z"></path><circle cx="8" cy="10" r="1"></circle><circle cx="12" cy="7.5" r="1"></circle><circle cx="16" cy="10" r="1"></circle>',
    clock: '<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"></rect><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"></path>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"></path>',
    edit: '<path d="M4 20h4l11-11-4-4L4 16z"></path>',
    code: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"></path>',
    file: '<path d="M6 3h8l4 4v14H6z"></path><path d="M14 3v4h4"></path>',
    pin: '<path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7"></path>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"></path>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"></path>',
    undo: '<path d="M8 5L4 9l4 4"></path><path d="M4 9h10a6 6 0 0 1 0 12h-3"></path>',
    user: '<circle cx="12" cy="8" r="4"></circle><path d="M4 21a8 8 0 0 1 16 0"></path>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"></path><circle cx="12" cy="12" r="3"></circle>',
    disk: '<circle cx="12" cy="12" r="9"></circle><path d="M12 3a9 9 0 0 1 0 18"></path>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"></rect>',
    pause: '<path d="M9 5v14M15 5v14"></path>',
    box: '<path d="M3 8l9-5 9 5v8l-9 5-9-5z"></path><path d="M3 8l9 5 9-5M12 13v8M7.5 5.5l9 5"></path>',
    hammer: '<path d="M14 4l6 6-3 3-6-6z"></path><path d="M12.5 8.5L4 17l3 3 8.5-8.5"></path>',
    wrench: '<path d="M15 4a5 5 0 0 0-4.6 7L4 17.4 6.6 20l6.4-6.4A5 5 0 0 0 20 9l-3 3-3-1-1-3 3-3z"></path>',
    terminal: '<rect x="3" y="4" width="18" height="16" rx="3"></rect><path d="M7 9l3 3-3 3M12 15h5"></path>',
    sun: '<circle cx="12" cy="12" r="4"></circle><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"></path>',
    moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"></path>',
    auto: '<circle cx="12" cy="12" r="9"></circle><path d="M12 3v18"></path><path d="M12 7l5 2.5M12 12l7 0M12 17l5-2.5"></path>',
    more: '<circle cx="6" cy="12" r="1.4"></circle><circle cx="12" cy="12" r="1.4"></circle><circle cx="18" cy="12" r="1.4"></circle>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"></path><path d="M4 4v4h4"></path><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"></path><path d="M20 20v-4h-4"></path>',
    minus: '<path d="M5 12h14"></path>',
    tune: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"></path><circle cx="16" cy="7" r="2"></circle><circle cx="10" cy="17" r="2"></circle>',
    move: '<path d="M12 3v18M3 12h18"></path><path d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"></path>',
    rotate: '<path d="M20 12a8 8 0 1 1-2.4-5.7"></path><path d="M20 4v4h-4"></path><circle cx="12" cy="12" r="1.6"></circle>',
    scale: '<path d="M4 20l7-7"></path><path d="M4 14v6h6"></path><rect x="12" y="4" width="8" height="8" rx="1.5"></rect>',
    layflat: '<path d="M7 4l9 3-2 8-9-3z"></path><path d="M3 20h18"></path><path d="M12 16v2"></path>',
    brush: '<path d="M18.4 2.6a2 2 0 0 1 2.9 2.9L11 15.8l-2.8-2.8z"></path><path d="M7.5 14.5c-1.9 0-3.5 1.6-3.5 3.5 0 1.3-.7 2-2 2 1 1.3 2.6 2 4 2 2.6 0 4.5-1.9 4.5-4.5z"></path>',
    eraser: '<path d="M20 20H8.5l-4.8-4.8a2 2 0 0 1 0-2.8l9.6-9.6a2 2 0 0 1 2.8 0l5 5a2 2 0 0 1 0 2.8L13 20"></path><path d="M6 11l7 7"></path>',
    text: '<path d="M5 7V4h14v3"></path><path d="M12 4v16"></path><path d="M9 20h6"></path>',
    cut: '<circle cx="6" cy="6" r="3"></circle><circle cx="6" cy="18" r="3"></circle><path d="M8.1 8.1L20 20M8.1 15.9L20 4"></path>',
    ruler: '<rect x="3" y="8" width="18" height="8" rx="1.5"></rect><path d="M7 8v3M11 8v4M15 8v3M19 8v2"></path>',
    target: '<circle cx="12" cy="12" r="8"></circle><circle cx="12" cy="12" r="3"></circle><path d="M12 2v3M12 19v3M2 12h3M19 12h3"></path>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"></rect><rect x="13" y="4" width="7" height="7" rx="1.5"></rect><rect x="4" y="13" width="7" height="7" rx="1.5"></rect><rect x="13" y="13" width="7" height="7" rx="1.5"></rect>',
    filter: '<path d="M4 5h16l-6.5 7.5V19l-3 1.5v-8L4 5z"></path>',
    chart: '<path d="M4 4v16h16"></path><path d="M7 15l4-4 3 3 5-6"></path>',
    branch: '<circle cx="6" cy="5" r="2"></circle><circle cx="6" cy="19" r="2"></circle><circle cx="18" cy="8" r="2"></circle><path d="M6 7v10M18 10c0 4-6 3-6 7"></path>',
  };

  function icon(name, size = 20) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'g-ic');
    svg.style.width = svg.style.height = `${size}px`;
    svg.innerHTML = ICONS[name] || ICONS.info;   // fixed strings from the table above only
    return svg;
  }

  // el('div', { class: 'x', onclick: fn, text: 'hi' }, child, ...)
  function el(tag, props = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'style') for (const [sk, sv] of Object.entries(v || {})) { if (sk.startsWith('--')) n.style.setProperty(sk, sv); else n.style[sk] = sv; }
      else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.assign(n.dataset, v);
      else n.setAttribute(k, v === true ? '' : String(v));
    }
    for (const kid of kids.flat()) {
      if (kid === undefined || kid === null || kid === false) continue;
      n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return n;
  }

  function layer() {
    let l = document.getElementById('g-layer');
    if (!l) { l = el('div', { id: 'g-layer', class: 'g-layer' }); document.body.append(l); }
    return l;
  }

  // ---------- Popovers: one at a time, closed by Escape or a click outside ----------
  let openPop = null;
  function closePop() { if (openPop) { const p = openPop; openPop = null; p.node.remove(); p.onClose && p.onClose(); } }
  function showPop(node, { rect, point, width, onClose, owner }) {
    closePop();
    node.dataset.g = 'pop';
    layer().append(node);
    const vw = window.innerWidth, vh = window.innerHeight;
    if (width) node.style.width = `${Math.min(width, vw - 16)}px`;
    // Layout size, not the drawn one: the opening animation scales the pop while it is measured.
    const size = { width: node.offsetWidth, height: node.offsetHeight };
    let left, top;
    if (rect) {
      left = rect.left; top = rect.bottom + 4;
      if (top + size.height > vh - 8 && rect.top - size.height - 4 > 8) top = rect.top - size.height - 4;
    } else { left = point.x; top = point.y; }
    node.style.left = `${Math.max(8, Math.min(left, vw - size.width - 8))}px`;
    node.style.top = `${Math.max(8, Math.min(top, vh - size.height - 8))}px`;
    openPop = { node, onClose, owner };
    return closePop;
  }
  document.addEventListener('pointerdown', (e) => {
    if (openPop && !openPop.node.contains(e.target) && !(openPop.owner && openPop.owner.contains(e.target))) closePop();
  }, true);
  // Escape closes only the open list: stopImmediatePropagation keeps the window under it (a dialog listening on document too) open.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && openPop) { e.stopImmediatePropagation(); e.preventDefault(); const o = openPop.owner; closePop(); o && o.focus(); }
  }, true);
  window.addEventListener('resize', closePop);

  // ---------- House search bar ----------
  function search({ label = 'Search', placeholder = 'Search', onChange } = {}) {
    let regex = false;
    const input = el('input', { type: 'search', 'aria-label': label, placeholder, spellcheck: 'false', autocomplete: 'off' });
    const rx = el('button', { type: 'button', class: 'g-rx', 'aria-label': `Regex builder for ${label}`, 'aria-pressed': 'false', title: 'Regex builder' }, icon('regex', 18));
    const error = el('div', { class: 'g-rx-error', role: 'alert', hidden: true });
    const strip = el('div', { class: 'g-rx-strip g-swap', hidden: true },
      el('strong', { text: 'Regex on' }), el('span', { class: 'g-kbd', text: 'ECMAScript' }), el('span', { class: 'g-kbd', text: 'i' }), el('span', { class: 'g-kbd', text: 'u' }),
      el('span', { class: 'g-spacer' }),
      Match.BLOCKS.map((b) => el('button', { type: 'button', title: b.token, text: b.label, onclick: () => {
        const r = Match.insertToken(input.value, input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length, b.token);
        input.value = r.text; input.focus(); input.setSelectionRange(r.cursor, r.cursor); changed();
      } })),
      error);
    const root = el('div', { class: 'g-search' },
      el('div', { class: 'g-search-line' }, el('label', { class: 'g-search-box' }, icon('search', 18), input), rx),
      strip);
    function matcher() { return Match.makeMatcher(input.value, { regex }); }
    function changed() {
      const m = matcher();
      root.classList.toggle('has-error', !!m.error);
      error.hidden = !m.error;
      error.textContent = m.error ? `This pattern is not valid: ${m.error}` : '';
      onChange && onChange(m);
    }
    input.addEventListener('input', changed);
    rx.addEventListener('click', () => {
      regex = !regex;
      rx.setAttribute('aria-pressed', String(regex));
      strip.hidden = !regex;
      changed();
    });
    return {
      el: root, input, matcher, isRegex: () => regex,
      focus: () => input.focus(),
      clear: () => { input.value = ''; changed(); },
    };
  }

  // ---------- A filtered list of choices (used by the dropdown and the menu) ----------
  function choiceList({ label, items, onPick, role = 'listbox' }) {
    const opts = el('div', { class: 'g-opts', role, 'aria-label': label });
    const count = el('div', { class: 'g-count', 'aria-live': 'polite' });
    let shown = [], active = -1;
    const s = search({ label: `Filter ${label}`, placeholder: 'Filter', onChange: render });
    function render() {
      const m = s.matcher();
      opts.textContent = '';
      shown = [];
      const real = items.filter((it) => !it.sep);
      let lastWasSep = true;
      for (const it of items) {
        if (it.sep) { if (m.empty && !lastWasSep) { opts.append(el('div', { class: 'g-sep', role: 'separator' })); lastWasSep = true; } continue; }
        if (!m.test(it.label)) continue;
        // A row may carry a live state: switch (on/off) or radio (one of a set). Either may be a
        // function, read again each time the list is drawn.
        const live = (v) => (typeof v === 'function' ? !!v() : !!v);
        const isSwitch = it.switch !== undefined, isRadio = it.radio !== undefined;
        const on = isSwitch ? live(it.switch) : isRadio ? live(it.radio) : false;
        const itemRole = role === 'listbox' ? 'option' : isSwitch ? 'menuitemcheckbox' : isRadio ? 'menuitemradio' : 'menuitem';
        const b = el('button', { type: 'button', class: 'g-opt' + (it.danger ? ' is-danger' : '') + (it.marked ? ' is-marked' : '') + (isSwitch || isRadio ? ' is-control' : ''), role: itemRole,
          'aria-selected': role === 'listbox' ? String(!!it.selected) : undefined, disabled: it.disabled,
          'aria-checked': isSwitch || isRadio ? String(on) : undefined,
          'aria-description': it.hint || undefined,
          onclick: () => onPick(it) },
          it.icon ? icon(it.icon, 18) : null,
          el('span', { text: it.label }), it.hint ? el('span', { class: 'g-opt-hint', text: it.hint }) : null,
          it.key ? el('span', { class: 'g-kbd', text: it.key }) : null,
          isSwitch ? el('span', { class: 'g-opt-switch' + (on ? ' is-on' : ''), 'aria-hidden': 'true' }, el('i')) : null,
          isRadio ? el('span', { class: 'g-opt-radio' + (on ? ' is-on' : ''), 'aria-hidden': 'true' }) : null);
        opts.append(b); shown.push(b); lastWasSep = false;
      }
      if (!shown.length) opts.append(el('div', { class: 'g-none', text: 'Nothing matches this filter.' }));
      count.textContent = Match.countText(shown.length, real.length);
      active = -1;
    }
    function move(d) {
      if (!shown.length) return;
      if (active >= 0) shown[active].classList.remove('is-active');
      active = (active + d + shown.length) % shown.length;
      shown[active].classList.add('is-active');
      shown[active].scrollIntoView({ block: 'nearest' });
    }
    const root = el('div', { class: 'g-pop' }, s.el, opts, count);
    root.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter' && e.target === s.input) { e.preventDefault(); (shown[Math.max(0, active)] || { click() {} }).click(); }
    });
    render();
    return { el: root, search: s, render };
  }

  // ---------- House dropdown: wraps a <select>, which keeps working for code that reads or sets it ----------
  function labelFor(control) {
    const own = control.getAttribute('aria-label');
    if (own) return own;
    const lab = control.closest('label');
    if (lab) { const t = [...lab.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(' ').trim(); if (t) return t; }
    return 'this list';
  }
  function dropdown(select) {
    if (select.dataset.gDone) return;
    select.dataset.gDone = '1';
    const label = labelFor(select);
    const text = el('span');
    const btn = el('button', { type: 'button', class: 'g-combo-btn', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-label': label },
      text, el('span', { class: 'g-chev' }, icon('chev', 18)));
    const wrap = el('div', { class: 'g-combo' });
    select.before(wrap);
    wrap.append(btn, select);
    select.hidden = true;
    const refresh = () => {
      const o = select.options[select.selectedIndex];
      text.textContent = o ? o.textContent : '';
      btn.title = o ? o.textContent : '';   // the full choice, in case the button is too narrow for it
      btn.disabled = select.disabled;
    };
    // Code elsewhere sets select.value directly, so keep the button text in step.
    const proto = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
    Object.defineProperty(select, 'value', {
      configurable: true,
      get() { return proto.get.call(this); },
      set(v) { proto.set.call(this, v); refresh(); },
    });
    new MutationObserver(refresh).observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
    select.addEventListener('change', refresh);
    function open() {
      // An option may carry data-icon, data-hint (a short note beside it) and data-mark="1" (highlighted).
      const items = [...select.options].map((o) => ({ label: o.textContent, value: o.value, selected: o.selected, disabled: o.disabled,
        icon: o.dataset.icon || null, hint: o.dataset.hint || '', marked: o.dataset.mark === '1' }));
      const list = choiceList({ label, items, onPick: (it) => {
        closePop();
        if (select.value !== it.value) { select.value = it.value; select.dispatchEvent(new Event('change', { bubbles: true })); }
        btn.focus();
      } });
      const rect = btn.getBoundingClientRect();
      btn.setAttribute('aria-expanded', 'true');
      showPop(list.el, { rect, width: Math.max(rect.width, 280), owner: btn, onClose: () => btn.setAttribute('aria-expanded', 'false') });
      list.search.focus();
    }
    btn.addEventListener('click', () => { if (btn.getAttribute('aria-expanded') === 'true') closePop(); else open(); });
    btn.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(); } });
    refresh();
  }
  function enhance(root = document) { for (const s of root.querySelectorAll('select')) dropdown(s); }

  // ---------- House right-click menu ----------
  function menu(x, y, items, { label = 'Menu' } = {}) {
    // Switch and radio rows change their value and keep the menu open, so several can be set in
    // one visit; every other row runs and closes the menu.
    const list = choiceList({ label, role: 'menu', items, onPick: (it) => {
      if (it.switch !== undefined || it.radio !== undefined) {
        const focused = document.activeElement && document.activeElement.textContent;
        it.run && it.run();
        list.render();
        const again = [...list.el.querySelectorAll('.g-opt')].find((b) => b.textContent === focused);
        if (again) again.focus();
        return;
      }
      closePop(); it.run && it.run();
    } });
    list.el.setAttribute('aria-label', label);
    showPop(list.el, { point: { x, y }, width: 300 });
    list.search.focus();
  }

  // ---------- Toasts: never block the window ----------
  const toastListeners = [];
  // extra: an element shown on a line of its own under the text, such as a setting's own control.
  function toast(text, { tone = 'ok', error = false, ms = 5000, action, extra } = {}) {
    if (error) tone = 'danger';
    let box = document.getElementById('toasts');
    if (!box) { box = el('div', { id: 'toasts', class: 'g-toasts', 'aria-live': 'polite' }); document.body.append(box); }
    const t = el('div', { class: `g-toast is-${tone}`, role: tone === 'danger' ? 'alert' : 'status', dataset: { g: 'toast' } },
      el('span', {}, icon(tone === 'ok' ? 'check' : 'warn', 18)), el('span', { text }), el('span', { class: 'g-spacer' }),
      action ? el('button', { type: 'button', class: 'g-btn is-text', onclick: () => { t.remove(); action.run(); } }, icon(action.icon || 'arrow', 18), action.label) : null,
      el('button', { type: 'button', class: 'g-btn is-text', onclick: () => t.remove() }, icon('x', 18), 'Dismiss'));
    if (extra) { t.classList.add('has-extra'); t.append(el('div', { class: 'g-toast-extra' }, extra)); }
    box.append(t);
    if (ms > 0) setTimeout(() => t.remove(), ms);
    for (const fn of toastListeners) fn({ text, tone, at: Date.now(), action });
    return t;
  }

  // ---------- Dialogs ----------
  function dialog({ title, body, actions, dismissValue = null, alarm = false, wide = false }) {
    return new Promise((resolve) => {
      const prev = document.activeElement;
      const box = el('div', { class: 'g-dialog', role: alarm ? 'alertdialog' : 'dialog', 'aria-modal': 'true', 'aria-label': title, dataset: { g: 'dialog' } });
      if (wide) box.style.width = 'min(760px, 100%)';
      const scrim = el('div', { class: alarm ? 'g-alarm' : 'g-scrim', dataset: { g: 'scrim' } }, box);
      const done = (v) => { document.removeEventListener('keydown', onKey, true); scrim.remove(); prev && prev.focus && prev.focus(); resolve(v); };
      const onKey = (e) => {
        if (e.key === 'Escape' && !openPop) { e.stopPropagation(); done(dismissValue); }
        if (e.key === 'Tab') {
          const f = [...box.querySelectorAll('button:not(:disabled), input, a[href], [tabindex]')].filter((n) => !n.hidden);
          if (!f.length) return;
          const first = f[0], last = f[f.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      };
      if (alarm) box.append(el('div', { class: 'g-alarm-ic g-halo' }, icon('warn', 34)));
      box.append(el('h2', { text: title }));
      const content = typeof body === 'function' ? body(done, box) : body;
      for (const part of [].concat(content || [])) box.append(typeof part === 'string' ? el('p', { text: part }) : part);
      const row = el('div', { class: 'g-dialog-actions' });
      for (const a of actions || []) {
        // Every button carries an icon: the one the action names, or a tick for the main action, a warning for a destructive one and a cross for the way out.
        const b = el('button', { type: 'button', class: `g-btn is-${a.kind || 'text'}${a.danger ? ' is-danger' : ''}`, disabled: a.disabled, id: a.id, onclick: () => done(a.value) },
          icon(a.icon || (a.danger ? 'warn' : a.kind && a.kind !== 'text' ? 'check' : 'x'), 18), a.label);
        if (a.cta) b.dataset.g = 'cta';
        row.append(b);
      }
      box.append(row);
      document.body.append(scrim);
      document.addEventListener('keydown', onKey, true);
      const focus = box.querySelector('[data-autofocus]') || row.querySelector('button:not(:disabled)') || box.querySelector('button');
      focus && focus.focus();
    });
  }

  function confirm({ title, body, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false }) {
    return dialog({ title, body, dismissValue: false, actions: [
      { label: cancelLabel, value: false },
      { label: confirmLabel, value: true, kind: 'filled', danger, cta: !danger },
    ] });
  }

  // Destructive actions take two keys and nothing is ever typed. Turn key 1 and key 2 (each press turns
  // a key, a second press turns it back); with both turned the lock is armed and the slide unlocks. The
  // slide must reach the very end, and reaching it is the go-ahead. The glow, stripes, sparks, shake and
  // red window edge grow the further the slide goes; a pointer that stops short slides back. Reduced
  // motion keeps every state and drops the movement. A `word` option from older callers is ignored.
  function confirmTwoKey({ title, body, confirmLabel }) {
    return dialog({ title, dismissValue: false, body: (done, box) => {
      const motion = () => document.body.classList.contains('bsg-anim') && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const turned = [false, false];
      const keys = [1, 2].map((n) => {
        const keyIc = el('span', { class: 'g-2k-keyic', 'aria-hidden': 'true' }, el('span', { class: 'g-2k-twist' }, icon('key', 22)));
        const dial = el('span', { class: 'g-2k-dial', 'aria-hidden': 'true' }, el('i', { class: 'g-2k-ring' }), el('span', { class: 'g-2k-face' }, keyIc), el('span', { class: 'g-2k-sparks' }));
        const name = el('b', { text: `Key ${n}` });
        const sub = el('span', { class: 'g-cap', text: 'Press to turn' });
        const pins = el('span', { class: 'g-2k-pins', 'aria-hidden': 'true' }, el('i'), el('i'), el('i'), el('i'));
        const btn = el('button', { type: 'button', class: 'g-2k-key', 'aria-pressed': 'false', 'aria-label': `Turn key ${n}`, ...(n === 1 ? { 'data-autofocus': true } : {}) },
          dial, el('span', { class: 'g-2k-txt' }, name, sub, pins));
        return { n, btn, name, sub, dial };
      });
      const beam = el('i', { class: 'g-2k-beam', 'aria-hidden': 'true' });
      const stamp = el('span', { class: 'g-2k-stamp', 'aria-hidden': 'true', text: 'Armed' });
      const keyRow = el('div', { class: 'g-2k-keys' }, keys[0].btn, beam, keys[1].btn, stamp);

      const range = el('input', { type: 'range', min: '0', max: '100', step: '1', value: '0', class: 'g-2k-range', disabled: true, 'aria-label': `Slide all the way to ${confirmLabel}` });
      const pct = el('b', { class: 'g-2k-pct', text: '0%' });
      const sparks = el('span', { class: 'g-2k-sparks g-2k-trail', 'aria-hidden': 'true' });
      const lock = el('span', { class: 'g-2k-lock', 'aria-hidden': 'true' }, icon('lock', 20));
      const track = el('div', { class: 'g-2k-track' }, el('i', { class: 'g-2k-fill', 'aria-hidden': 'true' }), el('i', { class: 'g-2k-stripes', 'aria-hidden': 'true' }), sparks, range);
      const slideRow = el('div', { class: 'g-2k-slide is-locked' }, lock, track, pct);
      const state = el('p', { class: 'g-cap g-2k-state', 'aria-live': 'polite' });

      const spark = (host, n, spread) => {
        if (!motion()) return;
        for (let i = 0; i < n; i++) {
          const sp = el('i');
          sp.style.setProperty('--a', `${Math.random() * 360}deg`);
          sp.style.setProperty('--d', `${18 + Math.random() * spread}px`);
          host.append(sp);
          setTimeout(() => sp.remove(), 700);
        }
      };
      let full = false;
      const setSlide = (v) => {
        const p = v / 100;
        for (const node of [box, box.parentElement]) if (node) node.style.setProperty('--p', p.toFixed(3));
        pct.textContent = `${Math.round(v)}%`;
        box.classList.toggle('is-hot', p >= 0.5);
        box.classList.toggle('is-blazing', p >= 0.85);
      };
      const armed = () => turned[0] && turned[1];
      const refresh = () => {
        for (const k of keys) {
          const on = turned[k.n - 1];
          k.btn.classList.toggle('is-turned', on);
          k.btn.classList.toggle('is-waiting', on && !armed());
          k.btn.setAttribute('aria-pressed', String(on));
          k.btn.setAttribute('aria-label', `${on ? 'Turn back' : 'Turn'} key ${k.n}`);
          k.name.textContent = on ? `Key ${k.n} turned` : `Key ${k.n}`;
          k.sub.textContent = on ? 'Press to turn it back' : 'Press to turn';
        }
        box.classList.toggle('g-2k-armed', armed());
        slideRow.classList.toggle('is-locked', !armed());
        range.disabled = !armed() || full;
        if (!armed() && Number(range.value)) { range.value = '0'; setSlide(0); }
        state.textContent = full ? `The slide reached the end. ${confirmLabel} now.`
          : armed() ? `Both keys turned. Armed: slide all the way to ${confirmLabel}.`
          : turned[0] || turned[1] ? 'One key is turned. Turn the other key to arm the slide.'
          : 'Nothing happens until both keys are turned and the slide reaches the very end.';
      };
      for (const k of keys) {
        k.btn.addEventListener('click', () => {
          if (full) return;
          turned[k.n - 1] = !turned[k.n - 1];
          if (turned[k.n - 1]) spark(k.dial.lastChild, 10, 26);
          refresh();
          if (armed()) { spark(keys[0].dial.lastChild, 8, 30); spark(keys[1].dial.lastChild, 8, 30); range.focus(); }
        });
      }

      range.addEventListener('input', () => {
        if (full) return;
        const v = Number(range.value);
        setSlide(v);
        sparks.style.left = `calc(24px + (100% - 48px) * ${v / 100})`;
        if (Math.random() < 0.3 + v / 140) spark(sparks, 1 + Math.round(v / 30), 10 + v / 2);
        if (v >= 100) {
          full = true; range.disabled = true;
          box.classList.add('g-2k-open');
          refresh();
          const r = box.getBoundingClientRect();
          celebrateDanger(r.left + r.width / 2, r.top + r.height / 2);
          setTimeout(() => done(true), motion() ? 750 : 120);
        }
      });
      // A pointer drag that stops short slides back. Arrow keys and End move it step by step without
      // sliding back, so the slide works from the keyboard; leaving it half done still slides it back.
      const settle = () => {
        if (full || range.disabled) return;
        const from = Number(range.value);
        if (!from) return;
        if (!motion()) { range.value = '0'; setSlide(0); return; }
        const s0 = performance.now();
        const back = () => {
          if (full) return;
          const t = Math.min(1, (performance.now() - s0) / 380);
          const v = from * Math.pow(1 - t, 3);
          range.value = String(v); setSlide(v);
          if (t < 1) requestAnimationFrame(back);
        };
        requestAnimationFrame(back);
      };
      range.addEventListener('pointerup', settle);
      range.addEventListener('pointercancel', settle);
      range.addEventListener('blur', settle);
      box.classList.add('g-2k');
      setSlide(0); refresh();
      return [].concat(body || [], el('div', { class: 'g-2k-steps' }, keyRow, slideRow), state);
    }, actions: [
      { label: 'Cancel', value: false },
    ] });
  }

  // The burst when the slide reaches the end: red and warm, never confetti. Only when motion is on.
  function celebrateDanger(x, y) {
    if (!document.body.classList.contains('bsg-anim') || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ring = el('div', { class: 'g-burst g-2k-burst', 'aria-hidden': 'true' });
    ring.style.left = `${x}px`; ring.style.top = `${y}px`;
    document.body.append(ring);
    setTimeout(() => ring.remove(), 1200);
  }

  function alarm({ title, body, actions, wide = false }) { return dialog({ title, body, actions, alarm: true, wide, dismissValue: null }); }

  // ---------- Celebration: confetti and a burst ring, only when motion is on ----------
  function celebrate(x = window.innerWidth / 2, y = window.innerHeight / 2) {
    if (!document.body.classList.contains('bsg-anim') || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const colors = ['var(--acc)', 'var(--acc2)', 'var(--acc3)', 'var(--warn)', 'var(--text)'];
    const box = el('div', { class: 'g-confetti', 'aria-hidden': 'true' });
    for (let i = 0; i < 36; i++) {
      const p = el('i');
      p.style.left = `${Math.random() * 100}%`;
      p.style.background = colors[i % colors.length];
      p.style.animationDelay = `${Math.random() * 0.6}s`;
      p.style.animationDuration = `${2.2 + Math.random() * 1.6}s`;
      box.append(p);
    }
    const ring = el('div', { class: 'g-burst', 'aria-hidden': 'true' });
    ring.style.left = `${x}px`; ring.style.top = `${y}px`;
    document.body.append(box, ring);
    setTimeout(() => { box.remove(); ring.remove(); }, 4200);
  }

  window.Kit = {
    icon, el, search, dropdown, enhance, menu, toast, dialog, confirm, confirmTwoKey, alarm, celebrate,
    closePop, showPop, choiceList, labelFor,
    onToast: (fn) => toastListeners.push(fn),
  };
})();
