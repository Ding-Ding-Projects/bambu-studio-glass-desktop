// Project website behaviour. No dependencies, nothing loaded from another site.
// Every page works without this file: lists show unfiltered and links still open.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const KEY = 'bsg-site-settings';
  const DEFAULTS = { theme: 'device', accent: 'charge', motion: 'device', glass: 'regular', text: 'regular', links: 'auto', focus: 'regular' };
  const root = document.documentElement;
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const ICON = (window.BSG_ICONS = window.BSG_ICONS || {});
  const icon = (name, cls = '') => `<svg class="i ${cls}" viewBox="0 -960 960 960" aria-hidden="true">${ICON[name] || ''}</svg>`;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- times: every time the website shows is Eastern time (Toronto) on a 24-hour clock
  // how: 'full' (date and time), 'sec' (with seconds), 'date', 'time' (with seconds), 'hm' (hours and minutes).
  const EASTERN = 'America/Toronto';
  function when(t, how = 'full') {
    const d = new Date(t);
    if (Number.isNaN(d.getTime())) return '';
    let p;
    try {
      p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: EASTERN, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'short' }).formatToParts(d).map((x) => [x.type, x.value]));
    } catch { return d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC'; }
    const date = `${p.year}-${p.month}-${p.day}`; const hm = `${p.hour === '24' ? '00' : p.hour}:${p.minute}`; const z = p.timeZoneName || 'Eastern';
    if (how === 'date') return date;
    if (how === 'hm') return hm;
    if (how === 'time') return `${hm}:${p.second} ${z}`;
    if (how === 'sec') return `${date} ${hm}:${p.second} ${z}`;
    return `${date} ${hm} ${z}`;
  }

  // ---------- settings
  const dark = window.matchMedia('(prefers-color-scheme: dark)');
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  function load() {
    try { return Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { return Object.assign({}, DEFAULTS); }
  }
  function apply(s) {
    root.dataset.theme = s.theme === 'device' ? (dark.matches ? 'dark' : 'light') : s.theme;
    root.dataset.accent = s.accent;
    root.dataset.motion = s.motion === 'device' ? (calm.matches ? 'reduced' : 'full') : s.motion;
    root.dataset.glass = s.glass;
    root.dataset.text = s.text;
    root.dataset.links = s.links === 'underline' ? 'underline' : 'auto';
    root.dataset.focus = s.focus === 'strong' ? 'strong' : 'regular';
    for (const group of $$('[data-set]')) {
      for (const b of $$('button', group)) b.setAttribute('aria-pressed', String(b.dataset.value === s[group.dataset.set]));
    }
  }
  let settings = load();
  function save(patch) {
    settings = Object.assign({}, settings, patch);
    try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* private window: the choice lasts for this page only */ }
    apply(settings);
  }
  root.dataset.js = '1';
  apply(settings);
  // Older Safari has addListener only on a media query list.
  const watch = (q, fn) => (q.addEventListener ? q.addEventListener('change', fn) : q.addListener?.(fn));
  watch(dark, () => apply(settings));
  watch(calm, () => apply(settings));
  const moving = () => root.dataset.motion === 'full';

  // ---------- notifications: non-blocking toasts in the bottom corner, kept in the Activity page
  // kind: ok and info go away by themselves; warn and problem stay until dismissed. Hover or focus
  // pauses the timer. At most four show at once; every one is kept in the notification centre.
  const KIND_ICON = { ok: 'check', info: 'info', warn: 'warn', problem: 'error' };
  const dock = document.createElement('div');
  dock.className = 'toasts';
  dock.setAttribute('role', 'region');
  dock.setAttribute('aria-label', 'Notifications');
  document.body.append(dock);
  const gone = (t) => { if (!t.isConnected || t.classList.contains('out')) return; t.classList.add('out'); setTimeout(() => t.remove(), moving() ? 300 : 0); };
  function toast(text, opts = {}) {
    const kind = KIND_ICON[opts.kind] ? opts.kind : 'ok';
    const sticky = opts.sticky ?? (kind === 'warn' || kind === 'problem');
    window.BSG_REC?.logNotice({ kind, text });
    // Action sounds (prefs.js): saved for a done notice, a low pair of notes for a problem.
    if (opts.sound !== false) window.BSG_SOUND?.(opts.sound || (kind === 'ok' ? 'saved' : kind === 'info' ? '' : 'problem'));
    const t = document.createElement('div');
    t.className = `toast k-${kind}`;
    t.setAttribute('role', kind === 'problem' ? 'alert' : 'status');
    t.innerHTML = `<span class="ti">${icon(KIND_ICON[kind])}</span><span class="tt">${esc(text)}</span><span class="ta"></span><button type="button" class="ibtn tx" aria-label="Dismiss this notification" title="Dismiss">${icon('x', 's')}</button>`;
    if (opts.el) { t.classList.add('has-el'); t.append(opts.el); }
    for (const a of opts.actions || []) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn text';
      b.innerHTML = `${icon(a.icon || 'arrow', 's')}<span>${esc(a.label)}</span>`;
      b.addEventListener('click', () => { gone(t); a.run(); });
      $('.ta', t).append(b);
    }
    $('.tx', t).addEventListener('click', () => gone(t));
    t.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); gone(t); } });
    dock.append(t);
    const live = $$('.toast:not(.out)', dock);
    if (live.length > 4) gone(live[0]);
    if (!sticky) {
      let left = opts.ms || (kind === 'info' ? 6000 : 4500); let t0 = Date.now(); let timer = setTimeout(() => gone(t), left);
      const hold = () => { clearTimeout(timer); left -= Date.now() - t0; };
      const go = () => { t0 = Date.now(); clearTimeout(timer); timer = setTimeout(() => gone(t), Math.max(1500, left)); };
      t.addEventListener('pointerenter', hold); t.addEventListener('pointerleave', go);
      t.addEventListener('focusin', hold); t.addEventListener('focusout', go);
    }
    return t;
  }
  // The bell in the top bar shows how many notifications are unread.
  const bells = $$('[data-bell]');
  const ring = () => {
    const n = window.BSG_REC?.unread() || 0;
    for (const b of bells) {
      const badge = $('.badge', b);
      badge.hidden = !n; badge.textContent = n > 99 ? '99+' : String(n);
      b.setAttribute('aria-label', n ? `Activity: ${n} unread notification${n === 1 ? '' : 's'}` : 'Activity: notifications and history');
    }
  };
  addEventListener('bsg:notices', ring);
  addEventListener('storage', (e) => { if (e.key === 'bsg-notices') ring(); });
  setTimeout(ring, 0);

  // ---------- search fields with a regex builder
  // A field is .search > .filter > (.field > input) + button.rx, followed by .rxhelp.
  const PIECES = [['any character', '.'], ['digit', '\\d'], ['word', '\\w+'], ['or', '|'], ['start', '^'], ['end', '$'], ['optional', '?'], ['any number', '*']];
  function wireSearch(box, onChange) {
    const input = $('input', box);
    const rx = $('.rx', box);
    let help = $('.rxhelp', box);
    if (!help) {
      help = document.createElement('div');
      help.className = 'rxhelp';
      help.hidden = true;
      box.append(help);
    }
    help.innerHTML = `<span class="lbl">${icon('regex', 's')}Pattern builder</span><span class="pieces">` +
      PIECES.map(([label, piece]) => `<button type="button" data-piece="${esc(piece)}" title="Insert ${esc(piece)}">${icon('plus', 's')}<span>${esc(label)}</span><code>${esc(piece)}</code></button>`).join('') + '</span>' +
      '<span class="bad" role="alert" hidden></span>';
    const bad = $('.bad', help);
    const state = () => {
      const q = input.value.trim();
      const on = rx.getAttribute('aria-pressed') === 'true';
      let test = () => true;
      let error = '';
      if (q && on) {
        try { const re = new RegExp(q, 'i'); test = (text) => re.test(text); } catch (e) { error = 'This pattern is not valid yet: ' + e.message.replace(/^Invalid regular expression: /, ''); test = () => false; }
      } else if (q) {
        const words = q.toLowerCase().split(/\s+/);
        test = (text) => { const low = text.toLowerCase(); return words.every((w) => low.includes(w)); };
      }
      bad.textContent = error;
      bad.hidden = !error;
      input.setAttribute('aria-invalid', String(Boolean(error)));
      return { q, on, test, error };
    };
    const fire = () => onChange(state());
    input.addEventListener('input', fire);
    rx.addEventListener('click', () => {
      const on = rx.getAttribute('aria-pressed') !== 'true';
      rx.setAttribute('aria-pressed', String(on));
      help.hidden = !on;
      fire();
      input.focus();
    });
    help.addEventListener('click', (e) => {
      const b = e.target.closest('[data-piece]');
      if (!b) return;
      const at = input.selectionStart ?? input.value.length;
      input.value = input.value.slice(0, at) + b.dataset.piece + input.value.slice(input.selectionEnd ?? at);
      input.focus();
      input.setSelectionRange(at + b.dataset.piece.length, at + b.dataset.piece.length);
      fire();
    });
    return { state, fire, input };
  }

  // ---------- house combo: a button, a filter field with the regex builder, and the options
  function wireCombo(combo, onPick) {
    const btn = $('.combo-btn', combo);
    const pop = $('.pop', combo);
    const label = $('span', btn);
    const opts = $$('.opts button', combo);
    const none = $('.empty', pop);
    // On a phone the options open as a sheet at the bottom of the screen: whole, solid, and without
    // the keyboard, because the filter waits for a tap. The sheet lives on the page body while open,
    // since a glass panel around the combo would otherwise trap and clip it.
    const phone = () => matchMedia('(max-width: 559.98px)').matches && !combo.closest('dialog');
    let scrim = null;
    let head = null;
    const close = () => {
      if (pop.hidden) return;
      pop.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      pop.style.left = ''; pop.style.right = '';
      if (pop.classList.contains('sheet')) {
        pop.classList.remove('sheet');
        btn.after(pop);
        scrim?.remove(); scrim = null;
        document.documentElement.classList.remove('pop-open');
      }
    };
    const open = () => {
      if (phone()) {
        if (!head) {
          head = document.createElement('div');
          head.className = 'pop-head';
          head.innerHTML = `<strong></strong><button type="button" class="btn icon text pop-x" aria-label="Close">${icon('x', 's')}</button>`;
          $('strong', head).textContent = btn.getAttribute('aria-label') || label.textContent;
          $('button', head).addEventListener('click', () => { close(); btn.focus(); });
          pop.prepend(head);
        }
        scrim = document.createElement('div');
        scrim.className = 'pop-scrim';
        scrim.addEventListener('click', () => { close(); btn.focus(); });
        document.body.append(scrim, pop);
        pop.classList.add('sheet');
        document.documentElement.classList.add('pop-open');
      }
      pop.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      if (pop.classList.contains('sheet')) {
        (opts.find((o) => o.getAttribute('aria-selected') === 'true' && !o.hidden) || opts.find((o) => !o.hidden) || $('.pop-x', pop))?.focus({ preventScroll: true });
        $('.opts [aria-selected=true]', pop)?.scrollIntoView({ block: 'nearest' });
        return;
      }
      // Kept on the screen: a list wider than its button grows to the right when the left edge is near.
      // It opens under the button's left edge, and under its right edge when that would leave the window.
      if (getComputedStyle(pop).position === 'absolute') {
        pop.style.left = '0'; pop.style.right = 'auto';
        if (pop.getBoundingClientRect().right > innerWidth - 8) { pop.style.left = 'auto'; pop.style.right = '0'; if (pop.getBoundingClientRect().left < 8) { pop.style.left = '0'; pop.style.right = 'auto'; } }
      }
      inner.input.focus();
    };
    const inner = wireSearch($('.search', pop), ({ test }) => {
      let shown = 0;
      for (const o of opts) { o.hidden = !test(o.textContent); if (!o.hidden) shown++; }
      if (none) none.hidden = shown > 0;
    });
    btn.addEventListener('click', () => (pop.hidden ? open() : close()));
    const keys = (e) => {
      if (e.key === 'Escape' && !pop.hidden) { e.stopPropagation(); close(); btn.focus(); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const vis = opts.filter((o) => !o.hidden && o.isConnected);
        if (!vis.length) return;
        e.preventDefault();
        const at = vis.indexOf(document.activeElement);
        vis[(at + (e.key === 'ArrowDown' ? 1 : -1) + vis.length) % vis.length].focus();
      }
    };
    combo.addEventListener('keydown', keys);
    pop.addEventListener('keydown', (e) => { if (pop.classList.contains('sheet')) keys(e); });
    document.addEventListener('click', (e) => { if (!combo.contains(e.target) && !pop.contains(e.target) && e.target !== scrim) close(); });
    for (const o of opts) {
      o.addEventListener('click', () => {
        for (const x of opts) x.setAttribute('aria-selected', String(x === o));
        label.textContent = o.dataset.label || o.textContent;
        const lead = $('svg', btn);
        if (lead && ICON[o.dataset.icon]) lead.innerHTML = ICON[o.dataset.icon];
        close();
        btn.focus();
        onPick(o.dataset.value);
      });
    }
  }

  // ---------- filtered lists: [data-scope] holds a search, a combo, items and a count
  for (const scope of $$('[data-scope]')) {
    // read again on every run: School mode can take items out and put them back
    let items = $$('[data-item]', scope);
    const count = $('[data-count]', scope);
    const empty = $('[data-empty]', scope);
    const noun = scope.dataset.noun || 'items';
    let group = '';
    let test = () => true;
    const run = () => {
      items = $$('[data-item]', scope);
      let shown = 0;
      for (const it of items) {
        const ok = (!group || it.dataset.group === group) && test(it.dataset.text || it.textContent);
        it.hidden = !ok;
        if (ok) shown++;
      }
      for (const wrap of $$('[data-hide-empty]', scope)) wrap.hidden = !$$('[data-item]', wrap).some((it) => !it.hidden);
      if (count) count.textContent = `${shown} of ${items.length} ${noun} shown`;
      if (empty) empty.hidden = shown > 0;
      scope.dispatchEvent(new CustomEvent('bsg:filtered'));
    };
    const box = $('.head .search', scope);
    if (box) wireSearch(box, (s) => { test = s.test; run(); });
    const combo = $('.head .combo', scope);
    if (combo) wireCombo(combo, (value) => { group = value; run(); });
    document.addEventListener('bsg:lists', run);
    run();
  }

  // ---------- dialogs
  function show(dialog) {
    if (!dialog.open) { if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', ''); }
  }
  for (const d of $$('dialog')) {
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    for (const b of $$('[data-close]', d)) b.addEventListener('click', () => d.close());
  }

  // ---------- search everything (Ctrl+Shift+F)
  const palette = $('#palette');
  if (palette) {
    const base = root.dataset.root || '';
    const list = $('.results', palette);
    const count = $('.count', palette);
    let cur = 0;
    let rows = [];
    const draw = ({ test, q, error }) => {
      const all = window.BSG_INDEX || [];
      rows = (q ? all.filter((r) => test(r.t + ' ' + r.k + ' ' + (r.x || ''))) : all.filter((r) => r.k === 'Page')).slice(0, 40);
      cur = 0;
      list.innerHTML = rows.map((r, n) => `<a href="${esc(base + r.u)}" role="option" id="res-${n}">${icon(r.i || 'file')}<span>${esc(r.t)}</span><span class="chip mute">${esc(r.k)}</span></a>`).join('') ||
        `<p class="empty">${error ? 'Fix the pattern to see results.' : 'Nothing on this website matches. Try fewer letters.'}</p>`;
      count.textContent = q ? `${rows.length} result${rows.length === 1 ? '' : 's'}${rows.length === 40 ? ' (first 40)' : ''}` : 'Type to search pages, screens, articles, features, the roadmap and the move map';
      mark();
    };
    const mark = () => {
      $$('a', list).forEach((a, n) => { a.classList.toggle('cur', n === cur); a.setAttribute('aria-selected', String(n === cur)); });
      $('a.cur', list)?.scrollIntoView({ block: 'nearest' });
    };
    const field = wireSearch($('.search', palette), draw);
    const open = () => { show(palette); field.input.value = ''; field.fire(); field.input.focus(); };
    for (const b of $$('[data-open-palette]')) b.addEventListener('click', open);
    palette.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!rows.length) return;
        e.preventDefault();
        cur = (cur + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
        mark();
      } else if (e.key === 'Enter' && document.activeElement === field.input && rows[cur]) {
        e.preventDefault();
        location.href = base + rows[cur].u;
      }
    });
    document.addEventListener('keydown', (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); open(); }
      else if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); open(); }
    });
  }

  // ---------- phone "More" sheet
  const more = $('#more');
  for (const b of $$('[data-open-more]')) b.addEventListener('click', () => show(more));

  // ---------- one screen per page: the arrow keys go to the previous and next screen
  if ($('[data-screen-nav]')) {
    document.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest('dialog[open], [role=menu], .combo-list'))) return;
      const to = e.key === 'ArrowLeft' ? $('[data-key-prev]') : e.key === 'ArrowRight' ? $('[data-key-next]') : null;
      if (to) { e.preventDefault(); location.href = to.href; }
    });
    // the picked screen stays in view in the list beside it
    const cur = $('.alist [aria-current=page]');
    if (cur && cur.parentElement) cur.parentElement.scrollTop = Math.max(0, cur.offsetTop - cur.parentElement.clientHeight / 2);
  }

  // ---------- board and build: the slider wipes the board over the built screen
  for (const w of $$('[data-wipe]')) {
    const r = $('input[type=range]', w);
    const set = () => { w.style.setProperty('--at', `${r.value}%`); };
    r.addEventListener('input', set);
    set();
  }

  // ---------- move map route
  const mm = $('[data-stages]');
  if (mm) {
    const stages = JSON.parse(mm.dataset.stages);
    const stops = $$('.stop', mm);
    const detail = $('.detail', mm);
    const pick = (n) => {
      const i = Math.max(0, Math.min(stages.length - 1, n));
      const s = stages[i];
      stops.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
      $('[data-f=num]', detail).textContent = `Stage ${s.n} of ${stages.length}`;
      $('[data-f=title]', detail).textContent = s.title;
      $('[data-f=size]', detail).textContent = s.sizeWord;
      $('[data-f=needs]', detail).textContent = s.needs || 'Nothing has to land before this stage.';
      $('[data-prev]', detail).disabled = i === 0;
      $('[data-next]', detail).disabled = i === stages.length - 1;
      detail.dataset.at = String(i);
      const body = $('.swapbox', detail);
      if (moving()) { body.classList.remove('swap'); void body.offsetWidth; body.classList.add('swap'); }
    };
    stops.forEach((b, k) => b.addEventListener('click', () => pick(k)));
    $('[data-prev]', detail).addEventListener('click', () => pick(Number(detail.dataset.at) - 1));
    $('[data-next]', detail).addEventListener('click', () => pick(Number(detail.dataset.at) + 1));
    pick(0);
  }

  // ---------- settings page
  for (const group of $$('[data-set]')) {
    group.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-value]');
      if (b) save({ [group.dataset.set]: b.dataset.value });
    });
  }
  // Reset takes two keys and a slide, never a typed word. Turn key 1 and key 2 (a second press turns a
  // key back); with both turned the slide unlocks and reaching the very end resets. Sparks, stripes and
  // the shake grow with the slide. A pointer that stops short slides back. Reduced motion keeps the states.
  // The same two keys guard every destructive batch on the website (clearing notifications, pruning
  // history): twoKey() wires one .twokey block; confirmKeys() opens one in a dialog.
  function twoKey(tk, { fire, armedLine, doneLine, onClose }) {
    const cancel = $('[data-tk-cancel]', tk);
    const keys = $$('[data-tk-key]', tk);
    const range = $('.tk-range', tk);
    const pct = $('.tk-pct', tk);
    const slide = $('.tk-slide', tk);
    const trail = $('.tk-trail', tk);
    const state = $('.tk-state', tk);
    const turned = [false, false];
    let full = false;
    const armed = () => turned[0] && turned[1];
    const spark = (host, n, spread) => {
      if (!moving() || !host) return;
      for (let i = 0; i < n; i++) {
        const sp = document.createElement('i');
        sp.style.setProperty('--a', `${Math.random() * 360}deg`);
        sp.style.setProperty('--d', `${18 + Math.random() * spread}px`);
        host.append(sp);
        setTimeout(() => sp.remove(), 700);
      }
    };
    const setSlide = (v) => {
      const p = v / 100;
      tk.style.setProperty('--p', p.toFixed(3));
      pct.textContent = `${Math.round(v)}%`;
      tk.classList.toggle('is-hot', p >= 0.5);
      tk.classList.toggle('is-blazing', p >= 0.85);
    };
    const refresh = () => {
      for (const k of keys) {
        const n = Number(k.dataset.tkKey); const on = turned[n - 1];
        k.classList.toggle('is-turned', on);
        k.classList.toggle('is-waiting', on && !armed());
        k.setAttribute('aria-pressed', String(on));
        k.setAttribute('aria-label', `${on ? 'Turn back' : 'Turn'} key ${n}`);
        $('b', k).textContent = on ? `Key ${n} turned` : `Key ${n}`;
        $('.cap', k).textContent = on ? 'Press to turn it back' : 'Press to turn';
      }
      tk.classList.toggle('is-armed', armed());
      slide.classList.toggle('is-locked', !armed());
      range.disabled = !armed() || full;
      if (!armed() && Number(range.value)) { range.value = '0'; setSlide(0); }
      state.textContent = full ? doneLine
        : armed() ? armedLine
        : turned[0] || turned[1] ? 'One key is turned. Turn the other key to arm the slide.'
        : 'Nothing happens until both keys are turned and the slide reaches the very end.';
    };
    const clear = () => { turned[0] = turned[1] = false; full = false; range.value = '0'; setSlide(0); tk.classList.remove('is-open'); refresh(); };
    const close = () => { clear(); if (onClose) onClose(); };
    cancel.addEventListener('click', close);
    tk.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } });
    for (const k of keys) {
      k.addEventListener('click', () => {
        if (full) return;
        const n = Number(k.dataset.tkKey);
        turned[n - 1] = !turned[n - 1];
        if (turned[n - 1]) spark($('.tk-sparks', k), 10, 26);
        refresh();
        if (armed()) { for (const kk of keys) spark($('.tk-sparks', kk), 8, 30); range.focus(); }
      });
    }
    range.addEventListener('input', () => {
      if (full) return;
      const v = Number(range.value);
      setSlide(v);
      trail.style.left = `calc(24px + (100% - 48px) * ${v / 100})`;
      if (Math.random() < 0.3 + v / 140) spark(trail, 1 + Math.round(v / 30), 10 + v / 2);
      if (v >= 100) {
        full = true; range.disabled = true;
        tk.classList.add('is-open');
        refresh();
        window.BSG_SOUND?.('confirm');
        setTimeout(() => { fire(); close(); }, moving() ? 750 : 120);
      }
    });
    const settle = () => {
      if (full || range.disabled) return;
      const from = Number(range.value);
      if (!from) return;
      if (!moving()) { range.value = '0'; setSlide(0); return; }
      const t0 = performance.now();
      const back = () => {
        if (full) return;
        const t = Math.min(1, (performance.now() - t0) / 380);
        const v = from * Math.pow(1 - t, 3);
        range.value = String(v); setSlide(v);
        if (t < 1) requestAnimationFrame(back);
      };
      requestAnimationFrame(back);
    };
    range.addEventListener('pointerup', settle);
    range.addEventListener('pointercancel', settle);
    range.addEventListener('blur', settle);
    return { refresh, first: () => keys[0].focus() };
  }
  const tkMarkup = (ask, slideLabel, keepLabel) => `<p class="tk-ask">${ask}</p>
      <div class="tk-keys">${[1, 2].map((n) => `<button type="button" class="tk-key" data-tk-key="${n}" aria-pressed="false" aria-label="Turn key ${n}"><span class="tk-dial" aria-hidden="true"><i class="tk-ring"></i><span class="tk-face"><span class="tk-ic">${icon('key', 's')}</span></span><span class="tk-sparks"></span></span><span class="tk-txt"><b>Key ${n}</b><span class="cap">Press to turn</span><span class="tk-pins" aria-hidden="true"><i></i><i></i><i></i><i></i></span></span></button>`).join('<i class="tk-beam" aria-hidden="true"></i>')}<span class="tk-stamp" aria-hidden="true">Armed</span></div>
      <div class="tk-slide is-locked"><span class="tk-lock" aria-hidden="true">${icon('lock', 's shut')}${icon('unlock', 's open')}</span><div class="tk-track"><i class="tk-fill" aria-hidden="true"></i><i class="tk-stripes" aria-hidden="true"></i><span class="tk-sparks tk-trail" aria-hidden="true"></span><input type="range" min="0" max="100" step="1" value="0" class="tk-range" disabled aria-label="${esc(slideLabel)}"></div><b class="tk-pct">0%</b></div>
      <p class="cap tk-state" aria-live="polite"></p>
      <div class="row"><button type="button" class="btn text" data-tk-cancel>${icon('undo', 's')}${esc(keepLabel)}</button></div>`;
  /** Opens the two keys in a dialog. ask is markup the caller built with esc(). */
  function confirmKeys({ ask, slideLabel, armedLine, doneLine, keepLabel = 'Keep them', fire }) {
    const d = document.createElement('dialog');
    d.className = 'tkdialog';
    d.setAttribute('aria-label', slideLabel);
    d.innerHTML = `<div class="twokey">${tkMarkup(ask, slideLabel, keepLabel)}</div>`;
    document.body.append(d);
    const back = document.activeElement;
    const done = () => { d.close(); d.remove(); if (back && back.focus) back.focus(); };
    const w = twoKey($('.twokey', d), { fire, armedLine, doneLine, onClose: done });
    d.addEventListener('cancel', (e) => { e.preventDefault(); done(); });
    w.refresh();
    d.showModal();
    w.first();
  }
  const reset = $('[data-reset]');
  const tk = $('[data-twokey]');
  if (reset && tk) {
    const w = twoKey(tk, {
      armedLine: 'Both keys turned. Armed: slide all the way to reset every setting.',
      doneLine: 'The slide reached the end. Resetting now.',
      fire: () => {
        try { localStorage.removeItem(KEY); } catch { /* nothing was stored */ }
        settings = Object.assign({}, DEFAULTS);
        apply(settings);
        toast('Every setting is back to its default');
      },
      onClose: () => { tk.hidden = true; reset.hidden = false; reset.setAttribute('aria-expanded', 'false'); reset.focus(); },
    });
    reset.addEventListener('click', () => {
      tk.hidden = false; reset.hidden = true; reset.setAttribute('aria-expanded', 'true');
      w.refresh(); w.first();
    });
  }

  // ---------- every code block in an article gets its own Copy button
  for (const pre of $$('.reader pre')) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn text precopy';
    b.innerHTML = `${icon('copy', 's')}<span>Copy</span>`;
    b.setAttribute('aria-label', 'Copy this block');
    b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(pre.innerText.replace(/\n$/, '')); toast('Copied the block'); $('span', b).textContent = 'Copied'; setTimeout(() => { $('span', b).textContent = 'Copy'; }, 1800); }
      catch { toast('Copying is blocked here. Select the text and copy it by hand.', { kind: 'warn' }); }
    });
    const wrap = document.createElement('div');
    wrap.className = 'prewrap';
    pre.before(wrap); wrap.append(pre, b);
  }

  // ---------- copy buttons
  for (const b of $$('[data-copy]')) {
    b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(b.dataset.copy); toast(b.dataset.done || 'Copied'); }
      catch { toast('Copying is blocked here. Select the text and copy it by hand.', { kind: 'warn' }); }
    });
  }

  // ---------- "Open in your editor" menus beside a document's source. Every choice is a plain link; the last one picked goes first.
  const ED_KEY = 'bsg-editor';
  let lastEd = '';
  try { lastEd = localStorage.getItem(ED_KEY) || ''; } catch { /* private window: no memory of the pick */ }
  for (const box of $$('[data-openin]')) {
    const btn = $('[data-openin-btn]', box);
    const menu = $('.openinmenu', box);
    if (!btn || !menu) continue;
    const items = () => $$('[role="menuitem"]', menu);
    const mine = lastEd && items().find((i) => i.dataset.ed === lastEd);
    if (mine) {
      menu.prepend(mine);
      const tag = document.createElement('span');
      tag.className = 'chip lastused'; tag.textContent = 'Last used';
      mine.append(tag);
    }
    const close = (focus) => {
      if (menu.hidden) return;
      menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); box.classList.remove('open');
      if (focus) btn.focus();
    };
    const open = () => {
      for (const other of $$('[data-openin].open')) if (other !== box) other.dispatchEvent(new CustomEvent('openin-close'));
      menu.hidden = false; btn.setAttribute('aria-expanded', 'true'); box.classList.add('open');
      items()[0]?.focus();
    };
    box.addEventListener('openin-close', () => close(false));
    btn.addEventListener('click', () => (menu.hidden ? open() : close(true)));
    btn.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' && menu.hidden) { e.preventDefault(); open(); } });
    menu.addEventListener('keydown', (e) => {
      const list = items();
      const at = list.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); close(true); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); list[(at + 1) % list.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); list[(at - 1 + list.length) % list.length].focus(); }
      else if (e.key === 'Home') { e.preventDefault(); list[0].focus(); }
      else if (e.key === 'End') { e.preventDefault(); list[list.length - 1].focus(); }
      else if (e.key === 'Tab') close(false);
    });
    for (const it of items()) {
      it.addEventListener('click', () => {
        try { localStorage.setItem(ED_KEY, it.dataset.ed); } catch { /* the pick lasts for this page only */ }
        if (it.dataset.ed === 'vscode') toast('Your browser asks before it opens VS Code. Nothing opens if VS Code is not installed.');
        setTimeout(() => close(false), 0);
      });
    }
    document.addEventListener('click', (e) => { if (!box.contains(e.target)) close(false); });
  }

  // ---------- build and release times are written in Eastern time; the hover says so
  for (const t of $$('time[data-local]')) {
    const d = new Date(t.dateTime);
    if (!Number.isNaN(d.getTime())) {
      t.title = 'Eastern time (Toronto), 24-hour clock';
    }
  }

  // ---------- motion that needs script: reveal on scroll and counting numbers
  const reveals = $$('.reveal');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
    }, { rootMargin: '0px 0px -8% 0px' });
    reveals.forEach((r) => io.observe(r));
  } else reveals.forEach((r) => r.classList.add('in'));
  for (const el of $$('[data-count-to]')) {
    const to = Number(el.dataset.countTo);
    if (!moving() || !Number.isFinite(to)) continue;
    const t0 = performance.now();
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / 1100);
      el.textContent = String(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(tick);
    };
    el.textContent = '0';
    requestAnimationFrame(tick);
  }
  // The hero capture leans toward the pointer.
  const tilt = $('.shotwrap figure');
  if (tilt) {
    const wrap = tilt.parentElement;
    wrap.addEventListener('pointermove', (e) => {
      if (!moving() || e.pointerType !== 'mouse') return;
      const r = wrap.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      tilt.style.transform = `rotateY(${(x * 10).toFixed(2)}deg) rotateX(${(-y * 8).toFixed(2)}deg)`;
    });
    wrap.addEventListener('pointerleave', () => { tilt.style.transform = ''; });
  }

  // ---------- helpers for page scripts such as tools.js, which load after this file
  // ---------- the one-press accessibility menu (the figure in the top bar, or Alt+Shift+U)
  // Its five choices are ordinary [data-set] groups, so they save and show like the Settings page's.
  // The menu is drawn the first time it opens, so each page carries only the button.
  const aseg = (key, label, options) => `<div class="seg ctl" role="group" aria-label="${esc(label)}" data-set="${key}">${options.map(([v, l, i]) => `<button type="button" data-value="${v}" aria-pressed="false">${icon(i, 's')}<span>${esc(l)}</span></button>`).join('')}</div>`;
  const arow = (label, help, ctl) => `<div class="a11yrow"><div><span class="lbl">${esc(label)}</span><span class="cap">${esc(help)}</span></div>${ctl}</div>`;
  const a11yBtn = $('[data-a11y-open]');
  let a11y = null;
  let a11yFrom = null;
  const A11Y_KEYS = ['text', 'glass', 'motion', 'links', 'focus'];
  function drawA11y() {
    a11y = document.createElement('div');
    a11y.className = 'a11yp';
    a11y.id = 'a11y';
    a11y.dataset.a11y = '';
    a11y.setAttribute('role', 'dialog');
    a11y.setAttribute('aria-modal', 'false');
    a11y.setAttribute('aria-labelledby', 'a11y-h');
    a11y.hidden = true;
    const settingsHref = a11yBtn.dataset.settings || 'settings.html';
    a11y.innerHTML = `<div class="a11yhead"><span class="ic" aria-hidden="true">${icon('a11y')}</span><div><h2 id="a11y-h">Accessibility</h2><p class="cap">Each change applies at once on every page and is kept in this browser.</p></div><button type="button" class="ibtn" data-a11y-close aria-label="Close the accessibility menu" title="Close (Escape)">${icon('x')}</button></div>
      ${arow('Text size', 'Larger text on every page.', aseg('text', 'Text size', [['regular', 'Regular', 'text'], ['large', 'Large', 'plus'], ['larger', 'Larger', 'zoom']]))}
      ${arow('Glass', 'Strong makes the panels solid and easiest to read.', aseg('glass', 'Glass', [['regular', 'Regular', 'glass'], ['soft', 'Soft', 'blur'], ['strong', 'Strong', 'contrast']]))}
      ${arow('Motion', 'Reduced keeps short fades. Off stops every animation.', aseg('motion', 'Motion', [['device', 'Device', 'device'], ['full', 'Full', 'motion'], ['reduced', 'Reduced', 'calm'], ['off', 'Off', 'off']]))}
      ${arow('Links', 'Underlined links are easy to tell from other text.', aseg('links', 'Links', [['auto', 'Plain', 'link'], ['underline', 'Underlined', 'underline']]))}
      ${arow('Focus ring', 'A thick ring shows where the keyboard is.', aseg('focus', 'Focus ring', [['regular', 'Regular', 'target'], ['strong', 'Strong', 'focusmode']]))}
      <div class="a11yacts"><button type="button" class="btn tone" data-a11y-read>${icon('sound', 's')}<span>Read this page aloud</span></button><button type="button" class="btn text" data-a11y-reset>${icon('undo', 's')}<span>Put these back</span></button><a class="btn text" href="${esc(settingsHref)}">${icon('gear', 's')}<span>Every setting</span></a></div>`;
    a11yBtn.after(a11y);
    for (const group of $$('[data-set]', a11y)) {
      group.addEventListener('click', (e) => { const b = e.target.closest('button[data-value]'); if (b) save({ [group.dataset.set]: b.dataset.value }); });
    }
    wireA11y();
    apply(Object.assign({}, settings, window.BSG_OVERRIDE || {}));
  }

  function closeA11y(back = true) {
    if (!a11y || a11y.hidden) return;
    a11y.hidden = true;
    a11yBtn?.setAttribute('aria-expanded', 'false');
    if (back && a11yFrom && a11yFrom.isConnected) a11yFrom.focus();
  }
  function openA11y() {
    if (!a11yBtn) return;
    if (!a11y) drawA11y();
    if (!a11y.hidden) { closeA11y(); return; }
    a11yFrom = document.activeElement;
    a11y.hidden = false;
    a11yBtn?.setAttribute('aria-expanded', 'true');
    a11y.scrollTop = 0;
    ($('button[aria-pressed="true"]', a11y) || $('button', a11y)).focus({ preventScroll: true });
  }
  a11yBtn?.addEventListener('click', openA11y);
  function wireA11y() {
    $('[data-a11y-close]', a11y).addEventListener('click', () => closeA11y());
    a11y.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeA11y(); return; }
      if (e.key !== 'Tab') return;
      // Tab stays inside the menu while it is open; Escape or Close leaves it.
      const f = $$('button, a[href]', a11y).filter((x) => x.offsetParent !== null);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    });
    document.addEventListener('pointerdown', (e) => { if (!a11y.hidden && !a11y.contains(e.target) && !a11yBtn.contains(e.target)) closeA11y(false); });
    $('[data-a11y-reset]', a11y).addEventListener('click', () => {
      const before = Object.fromEntries(A11Y_KEYS.map((k) => [k, settings[k]]));
      if (A11Y_KEYS.every((k) => before[k] === DEFAULTS[k])) { toast('These five are already as the website ships them.', { kind: 'info' }); return; }
      save(Object.fromEntries(A11Y_KEYS.map((k) => [k, DEFAULTS[k]])));
      toast('Text size, glass, motion, links and the focus ring are back as shipped.', { actions: [{ label: 'Undo', icon: 'undo', run: () => save(before) }] });
    });
    const readBtn = $('[data-a11y-read]', a11y);
    const readLabel = (on) => { readBtn.innerHTML = `${icon(on ? 'off' : 'sound', 's')}<span>${on ? 'Stop reading' : 'Read this page aloud'}</span>`; };
    readBtn.addEventListener('click', () => {
      const sp = window.speechSynthesis;
      if (!sp || !window.SpeechSynthesisUtterance) { toast('This browser has no speech voices, so it cannot read aloud here.', { kind: 'warn' }); return; }
      if (sp.speaking) { sp.cancel(); readLabel(false); return; }
      const main = $('main');
      const text = String(main?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 4000);
      if (!text) { toast('There is no text on this page to read.', { kind: 'info' }); return; }
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en';
      u.onend = u.onerror = () => readLabel(false);
      sp.speak(u);
      readLabel(true);
    });
  }
  // ---------- a newer build of this website, kept by Read offline: a banner that stays until Reload or Later
  // The keeper (sw.js) says when it has kept a new build; a page opened from an older kept copy asks it
  // which build is kept now. Later hides the banner for that build until the next visit.
  const buildNow = root.dataset.build || '';
  function buildInfo(v) {
    const m = /^([A-Za-z0-9]+)-(\d{14})$/.exec(String(v || ''));
    if (!m) return null;
    const d = m[2];
    return { commit: m[1], short: m[1].slice(0, 7), at: Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), +d.slice(8, 10), +d.slice(10, 12), +d.slice(12, 14)) };
  }
  function showUpdate(v, force = false) {
    if (!v || v === buildNow) return false;
    if (!force && (localStorage.getItem('bsg-update-notify') === 'off' || sessionStorage.getItem('bsg-update-later') === v)) return false;
    const info = buildInfo(v);
    const old = $('.upd');
    if (old && old.dataset.v === v) return true;
    old?.remove();
    const mine = buildInfo(buildNow);
    const gh = root.dataset.gh || '';
    const diff = gh && info && mine && info.commit !== mine.commit && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(gh) ? `${gh}/compare/${mine.commit}...${info.commit}` : '';
    const el = document.createElement('div');
    el.className = 'upd';
    el.dataset.v = v;
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', 'A newer build of this website');
    el.innerHTML = `<span class="updic" aria-hidden="true">${icon('rocket')}<i class="updring"></i><i class="updring two"></i></span>
      <div class="updtx"><b>A newer build of this website is ready</b><span class="cap">${info ? `Build <b class="updchip">${esc(info.short)}</b> from ${esc(when(info.at))}, kept in this browser.` : 'A new build is kept in this browser.'} Reloading keeps your settings; text typed on this page and not saved is lost.</span></div>
      <span class="updbtns">${diff ? `<a class="btn text" href="${esc(diff)}" rel="noopener" target="_blank">${icon('commit', 's')}What changed</a>` : ''}<button type="button" class="btn text" data-upd="later">${icon('time', 's')}Later</button><button type="button" class="btn fill shine" data-upd="reload">${icon('refresh', 's')}Reload to use it</button></span>`;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-upd]');
      if (!b) return;
      if (b.dataset.upd === 'reload') { location.reload(); return; }
      sessionStorage.setItem('bsg-update-later', v);
      el.classList.add('out');
      setTimeout(() => el.remove(), moving() ? 320 : 0);
      toast('The newer build waits. It opens the next time you load a page.', { kind: 'info' });
    });
    document.body.append(el);
    return true;
  }
  if ('serviceWorker' in navigator && buildNow) {
    navigator.serviceWorker.addEventListener('message', (e) => {
      const m = e.data;
      if (m && m.bsgOffline && (m.state === 'updated' || (m.state === 'version' && m.kept)) && m.version) showUpdate(m.version);
    });
    navigator.serviceWorker.controller?.postMessage({ bsgOffline: 'version' });
  }
  window.BSG = Object.freeze({ $, $$, icon, esc, toast, when, wireSearch, wireCombo, moving, confirmKeys, ready: true, showUpdate, buildInfo, buildNow,
    // Scheduled settings lay an override over the saved choice without saving it.
    openA11y, set: save, reapply: () => apply(Object.assign({}, settings, window.BSG_OVERRIDE || {})) });
})();

// Download: the Update coming soon card's two tabs, Stages and What it brings.
for (const card of document.querySelectorAll('[data-coming]')) {
  const tabs = [...card.querySelectorAll('[data-cm]')];
  const show = (t) => { for (const x of tabs) { const on = x === t; x.setAttribute('aria-selected', String(on)); x.tabIndex = on ? 0 : -1; card.querySelector('#' + x.getAttribute('aria-controls')).hidden = !on; } };
  for (const t of tabs) {
    t.addEventListener('click', () => show(t));
    t.addEventListener('keydown', (e) => { if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return; e.preventDefault(); const n = tabs[(tabs.indexOf(t) + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; show(n); n.focus(); });
  }
  show(tabs[0]);
}

// README tabs: one section at a time, chosen by tab, arrow keys or the address's #part.
// Without this script every section shows, one under the other.
for (const set of document.querySelectorAll('[data-tabset]')) {
  const tabs = [...set.querySelectorAll('[role=tab]')];
  const panelOf = (t) => document.getElementById(t.getAttribute('aria-controls'));
  const show = (t, focus = false) => {
    for (const x of tabs) {
      const on = x === t;
      x.setAttribute('aria-selected', String(on));
      x.tabIndex = on ? 0 : -1;
      panelOf(x).hidden = !on;
    }
    set.dataset.current = t.dataset.tab;
    if (focus) t.focus();
    t.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  // The tab that holds a #part: a section's own id or anything inside it.
  const fromHash = () => {
    const id = decodeURIComponent(location.hash.slice(1));
    if (!id) return null;
    const el = document.getElementById(id);
    return el && tabs.find((t) => panelOf(t).contains(el));
  };
  for (const t of tabs) {
    t.addEventListener('click', () => { show(t); history.replaceState(null, '', '#' + t.dataset.tab); });
    t.addEventListener('keydown', (e) => {
      const i = tabs.indexOf(t);
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      const next = tabs[(to + tabs.length) % tabs.length];
      show(next, true);
      history.replaceState(null, '', '#' + next.dataset.tab);
    });
  }
  window.addEventListener('hashchange', () => {
    const t = fromHash();
    if (!t) return;
    show(t);
    const el = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (el && el !== panelOf(t)) el.scrollIntoView({ block: 'start' });
  });
  set.classList.add('is-tabbed');
  show(fromHash() || tabs[0]);
}
