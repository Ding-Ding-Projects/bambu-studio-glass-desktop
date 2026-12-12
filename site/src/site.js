// Project website behaviour. No dependencies, nothing loaded from another site.
// Every page works without this file: lists show unfiltered and links still open.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const KEY = 'bsg-site-settings';
  const DEFAULTS = { theme: 'device', accent: 'green', motion: 'device', glass: 'regular', text: 'regular' };
  const root = document.documentElement;
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const ICON = (window.BSG_ICONS = window.BSG_ICONS || {});
  const icon = (name, cls = '') => `<svg class="i ${cls}" viewBox="0 -960 960 960" aria-hidden="true">${ICON[name] || ''}</svg>`;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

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

  // ---------- toast
  let toastTimer = 0;
  function toast(text) {
    $('.toast')?.remove();
    const t = document.createElement('div');
    t.className = 'toast';
    t.setAttribute('role', 'status');
    t.innerHTML = icon('check') + `<span>${esc(text)}</span>`;
    document.body.append(t);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.remove(), 3200);
  }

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
    const close = () => { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
    const open = () => { pop.hidden = false; btn.setAttribute('aria-expanded', 'true'); inner.input.focus(); };
    const inner = wireSearch($('.search', pop), ({ test }) => {
      let shown = 0;
      for (const o of opts) { o.hidden = !test(o.textContent); if (!o.hidden) shown++; }
      if (none) none.hidden = shown > 0;
    });
    btn.addEventListener('click', () => (pop.hidden ? open() : close()));
    combo.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !pop.hidden) { e.stopPropagation(); close(); btn.focus(); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const vis = opts.filter((o) => !o.hidden);
        if (!vis.length) return;
        e.preventDefault();
        const at = vis.indexOf(document.activeElement);
        vis[(at + (e.key === 'ArrowDown' ? 1 : -1) + vis.length) % vis.length].focus();
      }
    });
    document.addEventListener('click', (e) => { if (!combo.contains(e.target)) close(); });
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

  // ---------- capture viewer on the Screens page
  const lightbox = $('#lightbox');
  if (lightbox) {
    const shots = $$('.shot[data-full]');
    const img = $('img', lightbox);
    const title = $('strong', lightbox);
    const meta = $('.cap', lightbox);
    let at = 0;
    const set = (n) => {
      const vis = shots.filter((s) => !s.hidden);
      if (!vis.length) return;
      at = (n + vis.length) % vis.length;
      const s = vis[at];
      img.src = s.dataset.full;
      img.alt = s.dataset.alt;
      title.textContent = s.dataset.title;
      meta.textContent = `${s.dataset.meta}. Capture ${at + 1} of ${vis.length}.`;
      if (moving()) { img.classList.remove('zoom'); void img.offsetWidth; img.classList.add('zoom'); }
    };
    for (const s of shots) s.addEventListener('click', () => { set(shots.filter((x) => !x.hidden).indexOf(s)); show(lightbox); });
    $('[data-prev]', lightbox).addEventListener('click', () => set(at - 1));
    $('[data-next]', lightbox).addEventListener('click', () => set(at + 1));
    lightbox.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') set(at - 1); if (e.key === 'ArrowRight') set(at + 1); });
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
  const reset = $('[data-reset]');
  const tk = $('[data-twokey]');
  if (reset && tk) {
    const cancel = $('[data-reset-cancel]', tk);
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
      state.textContent = full ? 'The slide reached the end. Resetting now.'
        : armed() ? 'Both keys turned. Armed: slide all the way to reset every setting.'
        : turned[0] || turned[1] ? 'One key is turned. Turn the other key to arm the slide.'
        : 'Nothing happens until both keys are turned and the slide reaches the very end.';
    };
    const close = (focusReset) => {
      turned[0] = turned[1] = false; full = false;
      range.value = '0'; setSlide(0);
      tk.classList.remove('is-open');
      refresh();
      tk.hidden = true; reset.hidden = false; reset.setAttribute('aria-expanded', 'false');
      if (focusReset) reset.focus();
    };
    reset.addEventListener('click', () => {
      tk.hidden = false; reset.hidden = true; reset.setAttribute('aria-expanded', 'true');
      refresh(); keys[0].focus();
    });
    cancel.addEventListener('click', () => close(true));
    tk.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); close(true); } });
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
        setTimeout(() => {
          try { localStorage.removeItem(KEY); } catch { /* nothing was stored */ }
          settings = Object.assign({}, DEFAULTS);
          apply(settings);
          close(true);
          toast('Every setting is back to its default');
        }, moving() ? 750 : 120);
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
  }

  // ---------- copy buttons
  for (const b of $$('[data-copy]')) {
    b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(b.dataset.copy); toast(b.dataset.done || 'Copied'); }
      catch { toast('Copying is blocked here. Select the text and copy it by hand.'); }
    });
  }

  // ---------- local time next to the UTC build time
  for (const t of $$('time[data-local]')) {
    const d = new Date(t.dateTime);
    if (!Number.isNaN(d.getTime())) {
      t.title = 'In your time zone: ' + new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'long' }).format(d);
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
  window.BSG = Object.freeze({ $, $$, icon, esc, toast, wireSearch, wireCombo, moving, ready: true,
    // Scheduled settings lay an override over the saved choice without saving it.
    reapply: () => apply(Object.assign({}, settings, window.BSG_OVERRIDE || {})) });
})();
