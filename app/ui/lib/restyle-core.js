// The appearance editor's rules (restyle.js): which properties a part of the window can be given,
// the values each one takes, where a part is found, and the style sheet made from the saved looks.
// A saved look is read strictly: only these properties, with checked values, ever reach the page.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgRestyle = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LIMIT = { looks: 200, depth: 14, nth: 400, label: 80 };

  // Colours: the theme's own, so a look follows light and dark, or one typed as #rrggbb.
  const SWATCHES = [
    { id: 'accent', label: 'Accent', css: 'var(--acc)' },
    { id: 'pink', label: 'Pink', css: '#f0a7e8' },
    { id: 'blue', label: 'Blue', css: '#9ec5fb' },
    { id: 'ink', label: 'Ink black', css: '#2a2433' },
    { id: 'amber', label: 'Amber', css: '#ffc35a' },
    { id: 'coral', label: 'Coral', css: '#ffa996' },
    { id: 'glass', label: 'Glass', css: 'var(--glass)' },
    { id: 'white', label: 'White', css: '#ffffff' },
  ];
  const HEX = /^#[0-9a-f]{6}$/;
  const colourCss = (v) => { const s = SWATCHES.find((x) => x.id === v); return s ? s.css : HEX.test(v) ? v : null; };
  const colourName = (v) => { const s = SWATCHES.find((x) => x.id === v); return s ? s.label : HEX.test(v) ? v.toUpperCase() : 'Default'; };

  const pick = (list) => ({ kind: 'choice', options: list });
  const range = (min, max, step, unit) => ({ kind: 'number', min, max, step, unit });

  // tab: where the row is in the editor. css(v): the declarations, made only from checked values.
  const PROPS = {
    fill: { tab: 'style', label: 'Fill', kind: 'colour', css: (v) => [['background', colourCss(v)]] },
    text: { tab: 'style', label: 'Text colour', kind: 'colour', css: (v) => [['color', colourCss(v)]] },
    edge: { tab: 'style', label: 'Edge', kind: 'colour', css: (v) => [['border-color', colourCss(v)], ['border-style', 'solid'], ['border-width', '1px']] },
    radius: { tab: 'style', label: 'Corner radius', ...range(0, 40, 1, 'px'), css: (v) => [['border-radius', `${v}px`]] },
    size: { tab: 'style', label: 'Size', ...range(80, 140, 5, 'percent'), css: (v) => [['zoom', String(v / 100)]] },
    density: { tab: 'style', label: 'Density', ...pick([['compact', 'Compact'], ['comfortable', 'Comfortable']]),
      css: (v) => [['padding', v === 'compact' ? '4px 10px' : '14px 20px']] },
    opacity: { tab: 'style', label: 'See-through', ...range(20, 100, 5, 'percent visible'), css: (v) => [['opacity', String(v / 100)]] },
    shadow: { tab: 'style', label: 'Shadow', ...pick([['none', 'None'], ['soft', 'Soft'], ['strong', 'Strong'], ['glow', 'Glow']]),
      css: (v) => [['box-shadow', { none: 'none', soft: '0 8px 24px -8px rgba(0, 0, 0, .35)', strong: '0 18px 40px -10px rgba(0, 0, 0, .6)', glow: '0 0 0 3px var(--sel), 0 0 28px -4px var(--acc)' }[v]]] },
    font: { tab: 'type', label: 'Font family', ...pick([['inter', 'Inter'], ['manrope', 'Manrope'], ['system', 'System UI'], ['serif', 'Serif'], ['mono', 'Monospace']]),
      css: (v) => [['font-family', { inter: 'Inter, sans-serif', manrope: 'Manrope, sans-serif', system: 'system-ui, sans-serif', serif: 'Georgia, serif', mono: 'ui-monospace, Consolas, monospace' }[v]]] },
    weight: { tab: 'type', label: 'Weight', ...pick([['400', 'Regular'], ['500', 'Medium'], ['600', 'Semibold'], ['700', 'Bold'], ['800', 'Heavy']]), css: (v) => [['font-weight', v]] },
    textSize: { tab: 'type', label: 'Text size', ...range(10, 32, 1, 'px'), css: (v) => [['font-size', `${v}px`]] },
    lineHeight: { tab: 'type', label: 'Line height', ...range(100, 200, 5, 'percent'), css: (v) => [['line-height', String(v / 100)]] },
    letterSpacing: { tab: 'type', label: 'Letter spacing', ...range(-1, 4, 0.5, 'px'), css: (v) => [['letter-spacing', `${v}px`]] },
    textCase: { tab: 'type', label: 'Case', ...pick([['upper', 'Capitals'], ['lower', 'Small letters'], ['title', 'Each word']]),
      css: (v) => [['text-transform', { upper: 'uppercase', lower: 'lowercase', title: 'capitalize' }[v]]] },
    easing: { tab: 'motion', label: 'Easing', ...pick([['standard', 'Standard'], ['spring', 'Spring'], ['bounce', 'Bounce'], ['slow', 'Slow in and out'], ['linear', 'Linear']]),
      css: (v) => [['transition-property', 'all'], ['transition-timing-function', { standard: 'cubic-bezier(.2, 0, 0, 1)', spring: 'cubic-bezier(.2, .9, .3, 1.3)', bounce: 'cubic-bezier(.34, 1.56, .64, 1)', slow: 'cubic-bezier(.65, 0, .35, 1)', linear: 'linear' }[v]]] },
    duration: { tab: 'motion', label: 'Duration', ...range(0, 2000, 50, 'ms'), css: (v) => [['transition-property', 'all'], ['transition-duration', `${v}ms`]] },
  };
  const STATES = [['default', 'Default', ''], ['hover', 'Hover', ':hover'], ['pressed', 'Pressed', ':active'], ['focus', 'Focused', ':focus-visible']];

  function valueOk(key, v) {
    const p = PROPS[key];
    if (!p) return false;
    if (p.kind === 'colour') return typeof v === 'string' && (SWATCHES.some((s) => s.id === v) || HEX.test(v));
    if (p.kind === 'choice') return typeof v === 'string' && p.options.some(([id]) => id === v);
    if (p.kind === 'number') return typeof v === 'number' && Number.isFinite(v) && v >= p.min && v <= p.max && Math.abs(Math.round(v / p.step) * p.step - v) < 1e-9;
    return false;
  }

  // Where a part is: the nearest ancestor with an id, then each step down as a tag and its place.
  const ID = /^[A-Za-z][A-Za-z0-9_-]{0,60}$/;
  const TAG = /^[a-z][a-z0-9-]{0,20}$/;
  function pathOk(p) {
    return Array.isArray(p) && p.length >= 1 && p.length <= LIMIT.depth
      && typeof p[0] === 'string' && ID.test(p[0])
      && p.slice(1).every((s) => Array.isArray(s) && s.length === 2 && typeof s[0] === 'string' && TAG.test(s[0]) && Number.isInteger(s[1]) && s[1] >= 1 && s[1] <= LIMIT.nth);
  }
  const selector = (p) => `#${p[0]}${p.slice(1).map(([t, n]) => ` > ${t}:nth-of-type(${n})`).join('')}`;
  const keyOf = (p) => JSON.stringify(p);

  function stateOk(s) {
    return !!s && typeof s === 'object' && !Array.isArray(s) && Object.keys(s).length <= Object.keys(PROPS).length
      && Object.entries(s).every(([k, v]) => valueOk(k, v));
  }
  function lookOk(l) {
    if (!l || typeof l !== 'object' || Array.isArray(l)) return false;
    const keys = Object.keys(l);
    if (keys.some((k) => !['path', 'label', 'states', 'at'].includes(k))) return false;
    if (!pathOk(l.path) || typeof l.label !== 'string' || l.label.length > LIMIT.label || /[\u0000-\u001f<>]/.test(l.label)) return false;
    if (l.at !== undefined && !(typeof l.at === 'number' && Number.isFinite(l.at) && l.at >= 0)) return false;
    if (!l.states || typeof l.states !== 'object' || Array.isArray(l.states)) return false;
    return Object.entries(l.states).every(([k, s]) => STATES.some(([id]) => id === k) && stateOk(s));
  }
  function looksOk(v) {
    if (!Array.isArray(v) || v.length > LIMIT.looks || !v.every(lookOk)) return false;
    return new Set(v.map((l) => keyOf(l.path))).size === v.length;
  }

  // Keeps what is good in a damaged list: a bad look, state or value is dropped, never guessed.
  function clean(v) {
    const out = [];
    const seen = new Set();
    for (const l of Array.isArray(v) ? v.slice(0, LIMIT.looks * 2) : []) {
      if (!l || typeof l !== 'object' || !pathOk(l.path) || seen.has(keyOf(l.path))) continue;
      const label = typeof l.label === 'string' ? l.label.replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, LIMIT.label) : '';
      const states = {};
      for (const [id] of STATES) {
        const s = l.states && l.states[id];
        if (!s || typeof s !== 'object') continue;
        const keep = {};
        for (const [k, x] of Object.entries(s)) if (valueOk(k, x)) keep[k] = x;
        if (Object.keys(keep).length) states[id] = keep;
      }
      if (!Object.keys(states).length) continue;
      seen.add(keyOf(l.path));
      out.push({ path: l.path.map((s) => (Array.isArray(s) ? [s[0], s[1]] : s)), label: label || 'A part of the window', states, ...(typeof l.at === 'number' && Number.isFinite(l.at) && l.at >= 0 ? { at: l.at } : {}) });
      if (out.length >= LIMIT.looks) break;
    }
    return out;
  }

  // The style sheet: one rule per part and state, built only from checked paths and values.
  function css(looks) {
    const rules = [];
    for (const l of clean(looks)) {
      for (const [id, , pseudo] of STATES) {
        const s = l.states[id];
        if (!s) continue;
        const decl = new Map();
        for (const [k, v] of Object.entries(s)) for (const [prop, val] of PROPS[k].css(v)) if (val) decl.set(prop, val);
        if (decl.size) rules.push(`${selector(l.path)}${pseudo} { ${[...decl].map(([p, v]) => `${p}: ${v} !important;`).join(' ')} }`);
      }
    }
    return rules.join('\n');
  }

  // A change to one look, returned as a new list: undefined takes the property off, and a look
  // with nothing left is dropped.
  function setProp(looks, path, label, state, key, value, now = Date.now()) {
    const list = clean(looks);
    const k = keyOf(path);
    let l = list.find((x) => keyOf(x.path) === k);
    if (!l) { if (value === undefined) return list; l = { path, label, states: {} }; list.push(l); }
    const s = { ...(l.states[state] || {}) };
    if (value === undefined) delete s[key];
    else if (valueOk(key, value)) s[key] = value;
    else return list;
    l.states = { ...l.states, [state]: s };
    if (!Object.keys(s).length) delete l.states[state];
    l.label = label || l.label;
    l.at = now;
    return list.filter((x) => Object.keys(x.states).length).slice(-LIMIT.looks);
  }
  function lookFor(looks, path) { return clean(looks).find((x) => keyOf(x.path) === keyOf(path)) || null; }
  function putBack(looks, path) { return clean(looks).filter((x) => keyOf(x.path) !== keyOf(path)); }
  function paste(looks, path, label, states, now = Date.now()) {
    const list = putBack(looks, path);
    const [l] = clean([{ path, label, states, at: now }]);
    return l ? [...list, l].slice(-LIMIT.looks) : list;
  }
  function count(l) { return Object.values(l.states).reduce((n, s) => n + Object.keys(s).length, 0); }

  return { LIMIT, SWATCHES, PROPS, STATES, colourCss, colourName, valueOk, pathOk, selector, keyOf, lookOk, looksOk, clean, css, setProp, lookFor, putBack, paste, count };
});
