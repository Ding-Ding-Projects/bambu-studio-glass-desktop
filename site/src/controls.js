// Controls on every page: a right-click menu for every part of the page, restyling any part, folding
// panels and filter rows, locks on any part, an info button for every settings control, the logo
// choice, an accent colour of your own, the colour picker with its translator, and page tabs.
// Everything is kept in this browser only. Nothing here is sent anywhere.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const B = window.BSG;
  const C = window.BSG_CTRL_CORE;
  if (!B || !C) return;
  const { $, $$, icon, esc, toast, moving, confirmKeys } = B;
  const root = document.documentElement;
  const KEY = { looks: 'bsg-looks', folds: 'bsg-folds', locks: 'bsg-locks', logo: 'bsg-logo' };
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { toast('This browser would not keep that change. Its storage for this website may be full or blocked.', { kind: 'warn' }); return false; } };

  // ---------------------------------------------------------------- where a part is
  const PAGE = (() => {
    const depth = ((root.dataset.root || '').match(/\.\.\//g) || []).length;
    const segs = location.pathname.split('/');
    let p = segs.slice(-(depth + 1)).join('/');
    if (!p || p.endsWith('/')) p += 'index.html';
    p = p.toLowerCase();
    return /^[a-z0-9][a-z0-9-]*(\/[a-z0-9][a-z0-9-]*)*\.html$/.test(p) ? p : 'index.html';
  })();
  const OFF = '.ctxmenu,.toasts,.lockcover,.infopop,dialog,.skip,.aurora,.ptabs,.ptmenu';
  function selOf(el) {
    const steps = [];
    for (let n = el; n && n !== root && n.nodeType === 1; n = n.parentElement) {
      if (n.id && /^[A-Za-z][\w-]{0,60}$/.test(n.id) && !/^res-\d/.test(n.id)) { steps.unshift('#' + n.id); return steps.join('>'); }
      const tag = n.tagName.toLowerCase();
      if (!/^[a-z][a-z0-9]{0,15}$/.test(tag)) return '';
      let i = 1; for (let s = n.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === n.tagName) i++;
      steps.unshift(`${tag}:nth-of-type(${i})`);
    }
    return steps.join('>');
  }
  const keyOf = (el) => { const s = selOf(el); return s && C.SEL.test(s) ? `${PAGE}|${s}` : ''; };
  const elOf = (key) => { const [p, s] = key.split('|'); if (p !== PAGE) return null; try { return document.querySelector(s); } catch { return null; } };
  const WORD = { a: 'Link', button: 'Button', img: 'Picture', input: 'Field', textarea: 'Text box', select: 'List', h1: 'Heading', h2: 'Heading', h3: 'Heading', p: 'Text', li: 'List item', nav: 'Menu', section: 'Panel', figure: 'Picture', table: 'Table', ul: 'List', ol: 'List', header: 'Heading row', footer: 'Footer', main: 'The page', label: 'Field' };
  function nameOf(el) {
    const kind = el.classList.contains('card') ? 'Panel' : el.classList.contains('chip') ? 'Tag' : el.classList.contains('srow') ? 'Setting' : WORD[el.tagName.toLowerCase()] || 'Part';
    const own = el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('alt') || $('h1,h2,h3,strong', el)?.textContent || el.textContent || '';
    const words = own.replace(/\s+/g, ' ').trim();
    return C.cleanName(words ? `${kind}: ${words.length > 48 ? words.slice(0, 47) + '…' : words}` : kind);
  }
  // The part a right-click or a key means: the nearest whole thing, never an icon's inner drawing.
  const PART = 'a,button,input,select,textarea,label,img,figure,table,.chip,.srow,.orow,.card,.tile,h1,h2,h3,p,li,section,nav,header,footer,main';
  function partOf(t) {
    let el = t && t.nodeType === 1 ? t : t?.parentElement;
    if (!el || el.closest(OFF)) return null;
    if (el.closest('svg')) el = el.closest('svg').parentElement;
    return el.closest(PART) || (el === document.body || el === root ? null : el);
  }
  const panelOf = (el) => el?.closest('.card,section,.tally,.pv') || null;

  // ---------------------------------------------------------------- looks
  let looks = C.cleanLooks(read(KEY.looks));
  const styleEl = document.createElement('style');
  styleEl.id = 'bsg-looks';
  document.head.append(styleEl);
  const paintLooks = () => {
    styleEl.textContent = Object.entries(looks.parts).filter(([k]) => k.startsWith(PAGE + '|')).map(([k, v]) => C.cssFor(k.slice(PAGE.length + 1), v.look)).join('\n');
  };
  const saveLooks = () => write(KEY.looks, looks);
  paintLooks();

  // ---------------------------------------------------------------- folds
  let folds = C.cleanFolds(read(KEY.folds));
  const saveFolds = () => write(KEY.folds, folds);
  function setFold(el, on, name) {
    const key = keyOf(el);
    if (!key) return;
    const bar = $(':scope > .foldbar', el);
    const outside = $(`[data-fold-for="${CSS.escape(key)}"]`);
    if (on) {
      if (!bar && !outside) {
        const b = document.createElement('div');
        b.className = 'foldbar';
        b.innerHTML = `${icon('min', 's')}<strong></strong><span class="grow"></span><button type="button" class="btn tone" data-unfold>${icon('max', 's')}<span>Unfold</span></button>`;
        $('strong', b).textContent = (name || nameOf(el)).replace(/^[^:]+: /, '');
        $('[data-unfold]', b).addEventListener('click', () => { setFold(el, false); $(`[data-fold-for="${CSS.escape(key)}"]`)?.focus(); });
        el.prepend(b);
      }
      el.dataset.folded = '1';
      folds.parts[key] = { name: C.cleanName(name || nameOf(el)) };
    } else {
      bar?.remove();
      delete el.dataset.folded;
      if (moving()) { el.classList.remove('unfolding'); void el.offsetWidth; el.classList.add('unfolding'); }
      delete folds.parts[key];
    }
    for (const fb of $$(`[data-fold-for="${CSS.escape(key)}"]`)) { fb.setAttribute('aria-expanded', String(!on)); $('span', fb).textContent = on ? fb.dataset.label.replace(/^Fold/, 'Show') : fb.dataset.label; fb.innerHTML = fb.innerHTML.replace(/<svg[\s\S]*?<\/svg>/, icon(on ? 'max' : 'min', 's')); }
    saveFolds();
  }
  // Filter rows in a page head and the summary panels get a visible fold button.
  function foldButton(target, host, label) {
    const key = keyOf(target);
    if (!key || $(`[data-fold-for="${CSS.escape(key)}"]`, host)) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn text foldbtn';
    b.dataset.foldFor = key; b.dataset.label = label;
    b.setAttribute('aria-expanded', 'true');
    b.innerHTML = `${icon('min', 's')}<span>${esc(label)}</span>`;
    const noun = label.replace(/^Fold the /, '');
    b.addEventListener('click', () => setFold(target, target.dataset.folded !== '1', `Part: ${noun.charAt(0).toUpperCase()}${noun.slice(1)}`));
    host.append(b);
  }
  for (const tools of $$('main .head > .tools')) if ($('.search,.combo', tools)) foldButton(tools, tools.parentElement, 'Fold the filters');
  for (const g of $$('main [role=group][aria-label^="Show which"]')) foldButton(g, g.parentElement.querySelector('h2')?.parentElement || g.parentElement, 'Fold the chips');
  for (const t of $$('main .tally')) foldButton(t, t, 'Fold the numbers');
  for (const [k, v] of Object.entries(folds.parts)) { const el = elOf(k); if (el) setFold(el, true, v.name); }

  // ---------------------------------------------------------------- the menu
  let menu = null;
  let lastPart = null;
  const closeMenu = (back = true) => {
    if (!menu) return;
    const m = menu; menu = null;
    m.classList.add('out');
    setTimeout(() => m.remove(), moving() ? 180 : 0);
    if (back && lastPart && lastPart.focus && document.contains(lastPart)) lastPart.focus({ preventScroll: true });
  };
  const kbd = (id) => { const k = C.keysOf(id); return k ? `<kbd>${esc(k)}</kbd>` : ''; };
  // Builders (the web app builder, and any other like it) put their own actions first.
  // The website's own actions then wait behind one "More actions" group.
  const builders = [];
  function builder(def) {
    if (!def || typeof def.match !== 'function' || typeof def.items !== 'function') throw new Error('A builder needs match() and items()');
    builders.push(def);
    return () => { const i = builders.indexOf(def); if (i >= 0) builders.splice(i, 1); };
  }
  function builderFor(el, path) {
    for (const b of builders) {
      let hit = null;
      try { hit = b.match(el, path || []); } catch { hit = null; }
      if (hit) return { def: b, hit };
    }
    return null;
  }
  const itemHtml = (it, n, k) => `<button type="button" role="menuitem" class="${it.danger ? 'danger' : ''}" data-i="${n}" style="--n:${k}"${it.off ? ' aria-disabled="true"' : ''}>${icon(it.ic, 's')}<span>${esc(it.label)}</span>${it.keys ? `<kbd>${esc(it.keys)}</kbd>` : it.id ? kbd(it.id) : ''}</button>`;
  function itemsFor(el) {
    const link = el.closest('a[href]');
    const panel = panelOf(el);
    const key = keyOf(el);
    const has = key && looks.parts[key];
    const lockKey = lockTargetKey(el);
    const L = [];
    const sel = String(getSelection?.() || '').trim();
    L.push({ id: 'copy', ic: 'copy', label: sel ? 'Copy the selected text' : 'Copy its text', run: () => copyText(sel || (el.value ?? el.innerText ?? el.textContent)) });
    if (link) {
      L.push({ ic: 'link', label: 'Copy the link address', run: () => copyText(link.href) });
      L.push({ ic: 'newtab', label: 'Open it in a new tab', run: () => window.open(link.href, '_blank', 'noopener') });
    }
    L.push({ ic: 'sound', label: 'Read this part aloud', run: () => readAloud(el) });
    L.push('-');
    if (key) L.push({ id: 'restyle', ic: 'palette', label: 'Restyle this…', run: () => editLook(el) });
    if (has) L.push({ ic: 'reset', label: 'Put its look back', run: () => { delete looks.parts[key]; saveLooks(); paintLooks(); toast('Its look is back to how the website draws it'); } });
    if (panel && keyOf(panel)) L.push({ id: 'fold', ic: panel.dataset.folded ? 'max' : 'min', label: panel.dataset.folded ? 'Unfold this panel' : 'Fold this panel', run: () => setFold(panel, !panel.dataset.folded) });
    if (lockKey && locks.parts[lockKey]) {
      if (opened.has(lockKey)) { L.push({ ic: 'lock', label: 'Lock it again', run: () => { opened.delete(lockKey); paintLocks(); } }); L.push({ ic: 'trash', label: 'Remove the lock…', danger: true, run: () => removeLock(lockKey) }); }
    } else if (lockKey) L.push({ id: 'lock', ic: 'lock', label: 'Lock this…', run: () => newLock(el) });
    L.push({ id: 'info', ic: 'info', label: 'What is this?', run: () => explain(el) });
    L.push('-');
    L.push({ id: 'search', ic: 'search', label: 'Search this website', run: () => $('[data-open-palette]')?.click() });
    const dark = root.dataset.theme !== 'light';
    L.push({ ic: dark ? 'sun' : 'moon', label: dark ? 'Light theme' : 'Dark theme', run: () => { B.set({ theme: dark ? 'light' : 'dark' }); toast(dark ? 'Light theme on. Settings keeps the choice, or pick another one here.' : 'Dark theme on. Settings keeps the choice, or pick another one here.', { el: window.BSG_PREFS?.fixRow('theme'), ms: 12000 }); } });
    return L;
  }
  function openMenu(el, x, y, path) {
    closeMenu(false);
    lastPart = el;
    const m = document.createElement('div');
    m.className = 'ctxmenu';
    m.setAttribute('role', 'menu');
    const bd = builderFor(el, path);
    const site = itemsFor(el);
    let own = [];
    if (bd) { try { own = (bd.def.items(bd.hit) || []).filter((it) => it === '-' || (it && typeof it.run === 'function')); } catch { own = []; } }
    const grouped = own.some((it) => it !== '-');
    // One list keeps the numbers: the builder's actions, then the website's own.
    const items = grouped ? [...own, ...site] : site;
    const siteFrom = grouped ? own.length : 0;
    const thing = grouped ? String((bd.def.title && bd.def.title(bd.hit)) || nameOf(el)) : nameOf(el);
    m.setAttribute('aria-label', grouped ? `${bd.def.name} menu for ${thing}` : `Menu for ${nameOf(el)}`);
    const row = (it, n, k) => (it === '-' ? '<i class="cm-sep" role="separator"></i>' : itemHtml(it, n, k));
    const siteCount = site.filter((it) => it !== '-').length;
    const head = grouped
      ? `<div class="cm-head cm-builder">${icon(bd.def.icon || 'target', 's')}<span class="cm-bname"></span><span class="cm-thing"></span></div>`
      : `<div class="cm-head">${icon('target', 's')}<span></span></div>`;
    const body = grouped
      ? own.map((it, n) => row(it, n, n)).join('') +
        `<i class="cm-sep" role="separator"></i><button type="button" role="menuitem" class="cm-more" data-more aria-expanded="false" aria-controls="cm-more-list" style="--n:${own.length}">${icon('more', 's')}<span>More from this site</span><b class="cm-badge">${siteCount}</b>${icon('chev', 's cm-chev')}</button>` +
        `<div class="cm-sub" id="cm-more-list" role="group" aria-label="More from this site" inert><div class="cm-subin"><button type="button" role="menuitem" class="cm-back" data-back hidden>${icon('back', 's')}<span>Back to ${esc(bd.def.name.toLowerCase())} actions</span></button>${site.map((it, n) => row(it, n + siteFrom, n)).join('')}</div></div>`
      : items.map((it, n) => row(it, n, n)).join('');
    m.innerHTML = head +
      `<div class="search cm-filter" role="search"><div class="filter"><label class="field">${icon('search', 's')}<span class="vh">Filter this menu</span><input type="search" placeholder="Filter this menu" autocomplete="off" spellcheck="false"></label><button type="button" class="rx" aria-pressed="false" aria-label="Filter with a pattern (regular expression)" title="Filter with a pattern">${icon('regex')}</button></div><div class="rxhelp" hidden></div></div>` + body +
      '<p class="cm-none" hidden>Nothing matches this filter.</p><p class="cap cm-count" aria-live="polite"></p><p class="cap cm-foot">Shift and right-click opens this browser\'s own menu. Text fields keep it for cut and paste.</p>';
    if (grouped) { m.classList.add('has-builder'); $('.cm-bname', m).textContent = bd.def.name; $('.cm-thing', m).textContent = thing; }
    else $('.cm-head span', m).textContent = nameOf(el);
    document.body.append(m);
    const total = items.filter((it) => it !== '-').length;
    const more = $('[data-more]', m);
    const sub = $('.cm-sub', m);
    let opened = false;
    const setMore = (on, focus, asPage = true) => {
      if (!more) return;
      opened = on;
      // On a phone the group opens as a second page, with Back at its top.
      m.classList.toggle('page2', on && asPage && m.classList.contains('sheet'));
      if (m.classList.contains('page2')) m.scrollTop = 0;
      const back = $('[data-back]', m); if (back) back.hidden = !m.classList.contains('page2');
      more.setAttribute('aria-expanded', String(on));
      sub.classList.toggle('open', on);
      if (on) sub.removeAttribute('inert'); else sub.setAttribute('inert', '');
      if (on && focus) $$('[role=menuitem]', sub).find((b) => !b.hidden)?.focus({ preventScroll: true });
      // A menu that grows past the bottom of the window slides up to stay whole.
      if (!m.classList.contains('sheet')) setTimeout(() => { if (menu !== m) return; const r = m.getBoundingClientRect(); if (r.bottom > innerHeight - 8) m.style.top = `${Math.max(8, innerHeight - r.height - 8)}px`; if (on && m.scrollHeight > m.clientHeight) m.scrollTo({ top: more.offsetTop - 70, behavior: moving() ? 'smooth' : 'auto' }); }, moving() ? 420 : 0);
    };
    const filt = B.wireSearch($('.cm-filter', m), (st) => {
      let n = 0; let inSub = 0;
      for (const b of $$('[role=menuitem][data-i]', m)) { const ok = st.test(b.textContent); b.hidden = !ok; if (ok) { n++; if (sub && sub.contains(b)) inSub++; } }
      for (const sep of $$('.cm-sep', m)) sep.hidden = Boolean(st.q);
      if (more) {
        // A filter looks inside the group too, and opens it when that is where the matches are.
        more.hidden = Boolean(st.q);
        m.classList.toggle('filtering', Boolean(st.q));
        if (st.q) setMore(inSub > 0, false, false); else setMore(opened && m.classList.contains('page2'), false);
      }
      $('.cm-none', m).hidden = n > 0;
      $('.cm-count', m).textContent = st.q ? `${n} of ${total} actions match` : grouped ? `${total - siteCount} builder actions, ${siteCount} more in the group` : `${total} actions`;
    });
    filt.fire();
    if (innerWidth < 560) { m.classList.add('sheet'); requestAnimationFrame(() => { m.scrollTop = 0; }); }
    else {
      // offsetWidth is the size before the opening animation scales it.
      const left = Math.max(8, Math.min(x, innerWidth - m.offsetWidth - 8));
      const top = Math.max(8, Math.min(y, innerHeight - m.offsetHeight - 8));
      m.style.left = `${left}px`; m.style.top = `${top}px`;
      m.style.transformOrigin = `${x - left}px ${y - top}px`;
    }
    m.addEventListener('click', (e) => {
      if (e.target.closest('[data-more]')) { setMore(!opened, !opened); if (!opened) more.focus(); return; }
      if (e.target.closest('[data-back]')) { setMore(false); more.focus({ preventScroll: true }); return; }
      const b = e.target.closest('[data-i]'); if (!b) return;
      const it = items[Number(b.dataset.i)];
      if (it.off) { toast(it.off, { kind: 'info' }); return; }
      closeMenu(false);
      it.run();
    });
    m.addEventListener('keydown', (e) => {
      const btns = $$('[role=menuitem]', m).filter((b) => !b.hidden && !b.closest('[inert]')); const at = btns.indexOf(document.activeElement);
      if (more && !e.target.closest('.cm-filter')) {
        if ((e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ') && e.target === more) { e.preventDefault(); setMore(true, true); return; }
        if ((e.key === 'ArrowLeft' || (e.key === 'Backspace' && m.classList.contains('page2'))) && opened && (e.target === more || sub.contains(e.target))) { e.preventDefault(); setMore(false); more.focus(); return; }
      }
      const inField = e.target === filt.input;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); return; }
      if (inField) {
        if (e.key === 'ArrowDown' && btns.length) { e.preventDefault(); btns[0].focus(); }
        else if (e.key === 'Enter' && btns.length) { e.preventDefault(); btns[0].click(); }
        return;
      }
      if (!btns.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); btns[(at + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length].focus(); }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); btns[e.key === 'Home' ? 0 : btns.length - 1].focus(); }
      else if (e.key === 'Tab' && at >= 0) { e.preventDefault(); closeMenu(); }
      // Typing a letter on an item goes into the filter, so the menu can be narrowed from the keyboard too.
      else if (at >= 0 && e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.altKey && !e.metaKey) filt.input.focus();
    });
    menu = m;
    $('[role=menuitem]', m)?.focus({ preventScroll: true });
    if (moving()) highlight(el);
  }
  const editable = (t) => t && t.closest && t.closest('input:not([type=button]):not([type=range]):not([type=checkbox]):not([type=radio]),textarea,[contenteditable=""],[contenteditable=true]');
  let pressTimer = 0; let pressAt = null; let justPressed = 0;
  document.addEventListener('contextmenu', (e) => {
    if (e.shiftKey || editable(e.target) || e.target.closest?.(OFF)) return;
    if (Date.now() - justPressed < 900) { e.preventDefault(); return; }
    const el = partOf(e.target);
    if (!el) return;
    e.preventDefault();
    openMenu(el, e.clientX, e.clientY, e.composedPath ? e.composedPath() : []);
  });
  // A long press opens the same menu on a touch screen.
  document.addEventListener('pointerdown', (e) => {
    if (menu && !menu.contains(e.target)) closeMenu(false);
    if (e.pointerType === 'mouse' || editable(e.target)) return;
    clearTimeout(pressTimer);
    pressAt = { x: e.clientX, y: e.clientY, t: e.target, path: e.composedPath ? e.composedPath() : [] };
    // A held finger would also start the phone's own text selection, which then lands on the menu.
    // While the press lasts, the page cannot be selected; text fields never get here.
    if (partOf(e.target)) root.classList.add('bsg-press');
    pressTimer = setTimeout(() => { const el = partOf(pressAt.t); if (!el) return; justPressed = Date.now(); navigator.vibrate?.(12); dropSelection(); openMenu(el, pressAt.x, pressAt.y, pressAt.path); dropSelection(); }, 560);
  }, { passive: true });
  // Clears a selection the long press may have started, now and for a moment after the menu opens.
  function dropSelection() {
    const clear = () => { const s = getSelection?.(); if (s && s.rangeCount && !editable(document.activeElement)) s.removeAllRanges(); };
    clear();
    const until = Date.now() + 900;
    const on = () => { if (Date.now() > until) document.removeEventListener('selectionchange', on); else clear(); };
    document.addEventListener('selectionchange', on);
  }
  const unpress = () => { clearTimeout(pressTimer); setTimeout(() => root.classList.remove('bsg-press'), Date.now() - justPressed < 900 ? 400 : 0); };
  document.addEventListener('pointerup', unpress, { passive: true });
  document.addEventListener('pointercancel', unpress, { passive: true });
  document.addEventListener('pointermove', (e) => { if (pressAt && Math.hypot(e.clientX - pressAt.x, e.clientY - pressAt.y) > 10) unpress(); }, { passive: true });
  document.addEventListener('click', (e) => { if (Date.now() - justPressed < 700 && !e.target.closest('.ctxmenu')) { e.preventDefault(); e.stopPropagation(); } }, true);
  addEventListener('scroll', () => closeMenu(false), { passive: true });
  addEventListener('resize', () => closeMenu(false));
  let hovered = null;
  document.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') hovered = e.target; }, { passive: true });
  // The keys from the same list the menu shows.
  document.addEventListener('keydown', (e) => {
    const focus = document.activeElement && document.activeElement !== document.body ? document.activeElement : hovered;
    if (menu || e.defaultPrevented) return;
    if (C.matches(e, 'menu') && !editable(e.target)) {
      const el = partOf(focus); if (!el) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      openMenu(el, r.left + Math.min(24, r.width / 2), r.bottom - Math.min(8, r.height / 2));
      return;
    }
    if (C.matches(e, 'a11y') && window.BSG?.openA11y) { e.preventDefault(); window.BSG.openA11y(); return; }
    const act = ['copy', 'restyle', 'fold', 'lock', 'info'].find((id) => C.matches(e, id));
    if (!act) return;
    const el = partOf(focus); if (!el) return;
    e.preventDefault();
    lastPart = el;
    if (act === 'copy') copyText(el.value ?? el.innerText ?? el.textContent);
    if (act === 'restyle') editLook(el);
    if (act === 'fold') { const p = panelOf(el); if (p) setFold(p, !p.dataset.folded); else toast('This part is not inside a panel that folds.', { kind: 'info' }); }
    if (act === 'lock') { const k = lockTargetKey(el); if (k && locks.parts[k]) toast('This part already has a lock.', { kind: 'info' }); else if (k) newLock(el); }
    if (act === 'info') explain(el);
  });
  function readAloud(el) {
    const text = String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text) { toast('There is no text here to read.', { kind: 'info' }); return; }
    const sp = window.speechSynthesis;
    if (!sp || !window.SpeechSynthesisUtterance) { toast('This browser has no speech voices, so it cannot read aloud here.', { kind: 'warn' }); return; }
    sp.cancel();
    const u = new SpeechSynthesisUtterance(text.slice(0, 4000));
    u.lang = root.lang || 'en';
    sp.speak(u);
    toast('Reading it aloud. Press Escape to stop.', { kind: 'info' });
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && window.speechSynthesis?.speaking) window.speechSynthesis.cancel(); });
  async function copyText(t) {
    const text = String(t || '').replace(/\s+\n/g, '\n').trim();
    if (!text) { toast('There is no text here to copy.', { kind: 'info' }); return; }
    try { await navigator.clipboard.writeText(text); toast(text.length > 60 ? `Copied ${text.length} characters` : `Copied: ${text}`); }
    catch { toast('Copying is blocked here. Select the text and copy it by hand.', { kind: 'warn' }); }
  }
  function highlight(el) {
    const r = el.getBoundingClientRect();
    if (!r.width) return;
    const h = document.createElement('i');
    h.className = 'cm-ping';
    Object.assign(h.style, { left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
    document.body.append(h);
    setTimeout(() => h.remove(), 900);
  }

  // ---------------------------------------------------------------- colour picker
  // A continuous field for saturation and brightness, a hue strip, a see-through strip and the numbers.
  const HUES = [['Green', 140], ['Teal', 178], ['Blue', 220], ['Violet', 268], ['Pink', 320], ['Red', 8], ['Orange', 32], ['Yellow', 54]];
  function picker(host, start, onInput) {
    const c0 = C.parse(start) || C.parse('#1fa84f');
    let hsv = C.rgbToHsv(c0); let a = c0.a;
    host.classList.add('cpick');
    host.innerHTML = `<div class="cp-sv" tabindex="0" role="slider" aria-label="Saturation and brightness: arrow keys move, Shift moves further" aria-valuemin="0" aria-valuemax="100"><i class="cp-dot"></i></div>
      <div class="cp-strips"><label class="cp-strip"><span class="vh">Hue</span><input type="range" class="cp-hue" min="0" max="359" step="1" aria-label="Hue"></label>
      <label class="cp-strip"><span class="vh">See-through</span><input type="range" class="cp-alpha" min="0" max="100" step="1" aria-label="How solid: 100 is fully solid"></label></div>
      <div class="cp-nums"><label class="tf">${icon('tag', 's')}<span>Hex</span><input type="text" class="cp-hex" maxlength="9" spellcheck="false" autocomplete="off"></label>
      ${['r', 'g', 'b'].map((k) => `<label class="tf cp-n"><span>${k.toUpperCase()}</span><input type="number" min="0" max="255" data-ch="${k}"></label>`).join('')}
      <label class="tf cp-n"><span>A</span><input type="number" min="0" max="100" data-ch="a"></label></div>
      <div class="cp-hues" role="group" aria-label="Quick hues">${HUES.map(([n, h]) => `<button type="button" data-hue="${h}" aria-label="${n}" aria-pressed="false" title="${n}" style="--h:${h}">${icon('check', 's')}</button>`).join('')}</div>
      <div class="cp-more"><div class="cp-fmts">${['hsl', 'oklch', 'hwb', 'alpha'].map((k) => `<div class="cp-fmt"><kbd>${k === 'alpha' ? 'Alpha' : k.toUpperCase()}</kbd><code data-fmt="${k}"></code></div>`).join('')}</div><span class="chip cp-con" data-con></span></div>`;
    const sv = $('.cp-sv', host); const dot = $('.cp-dot', host); const hue = $('.cp-hue', host); const al = $('.cp-alpha', host); const hx = $('.cp-hex', host);
    const rgb = () => ({ ...C.hsvToRgb(hsv.h, hsv.s, hsv.v), a });
    const paint = (from) => {
      const c = rgb(); const hexv = C.hex(c);
      host.style.setProperty('--cp-h', String(hsv.h)); host.style.setProperty('--cp-c', C.hex({ ...c, a: 1 }));
      dot.style.left = `${hsv.s * 100}%`; dot.style.top = `${(1 - hsv.v) * 100}%`;
      sv.setAttribute('aria-valuenow', String(Math.round(hsv.s * 100)));
      sv.setAttribute('aria-valuetext', `Saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`);
      if (from !== 'hue') hue.value = String(Math.round(hsv.h));
      if (from !== 'alpha') al.value = String(Math.round(a * 100));
      if (from !== 'hex') hx.value = hexv;
      for (const f of $$('[data-fmt]', host)) f.textContent = f.dataset.fmt === 'alpha' ? `${Math.round(a * 100)}%` : C.format(c, f.dataset.fmt).replace(/^[a-z]+\(|\)$/g, '');
      for (const hb of $$('[data-hue]', host)) { const d = Math.abs(((hsv.h - Number(hb.dataset.hue) + 540) % 360) - 180); hb.setAttribute('aria-pressed', String(hsv.s > 0.2 && d < 8)); }
      const con = $('[data-con]', host); const ratio = C.contrast({ ...c, a: 1 }, C.parse(root.dataset.theme === 'light' ? '#eef1f7' : '#090b11'));
      con.textContent = `Contrast ${ratio.toFixed(1)} to 1 on this theme`; con.className = `chip cp-con ${ratio >= 4.5 ? 'ok' : ratio >= 3 ? 'warn' : 'bad'}`;
      for (const i of $$('[data-ch]', host)) if (i !== document.activeElement || from === 'set') i.value = i.dataset.ch === 'a' ? Math.round(a * 100) : Math.round(c[i.dataset.ch] * 255);
      if (from !== 'set') onInput(hexv, c);
    };
    const fromRgb = (c) => { const n = C.rgbToHsv(c); hsv = { h: n.s ? n.h : hsv.h, s: n.s, v: n.v }; a = c.a ?? a; };
    const at = (e) => { const r = sv.getBoundingClientRect(); hsv.s = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); hsv.v = 1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)); paint('sv'); };
    sv.addEventListener('pointerdown', (e) => { sv.setPointerCapture(e.pointerId); sv.classList.add('drag'); at(e); });
    sv.addEventListener('pointermove', (e) => { if (sv.hasPointerCapture(e.pointerId)) at(e); });
    sv.addEventListener('pointerup', () => sv.classList.remove('drag'));
    sv.addEventListener('keydown', (e) => {
      const d = e.shiftKey ? 0.1 : 0.01;
      const m = { ArrowLeft: ['s', -d], ArrowRight: ['s', d], ArrowUp: ['v', d], ArrowDown: ['v', -d] }[e.key];
      if (!m) return;
      e.preventDefault(); hsv[m[0]] = Math.min(1, Math.max(0, hsv[m[0]] + m[1])); paint('sv');
    });
    hue.addEventListener('input', () => { hsv.h = Number(hue.value); paint('hue'); });
    for (const hb of $$('[data-hue]', host)) hb.addEventListener('click', () => { hsv.h = Number(hb.dataset.hue); if (hsv.s < 0.3) hsv.s = 0.7; if (hsv.v < 0.6) hsv.v = 0.85; paint('quick'); });
    al.addEventListener('input', () => { a = Number(al.value) / 100; paint('alpha'); });
    hx.addEventListener('input', () => { const c = C.parse(hx.value); hx.setAttribute('aria-invalid', String(!c)); if (c) { fromRgb(c); paint('hex'); } });
    for (const i of $$('[data-ch]', host)) i.addEventListener('input', () => {
      const c = rgb(); const v = Number(i.value); if (!Number.isFinite(v)) return;
      if (i.dataset.ch === 'a') a = Math.min(1, Math.max(0, v / 100)); else c[i.dataset.ch] = Math.min(1, Math.max(0, v / 255));
      if (i.dataset.ch !== 'a') fromRgb({ ...c, a });
      paint('num');
    });
    paint('set');
    return { set: (text) => { const c = C.parse(text); if (c) { fromRgb(c); paint('set'); } }, value: () => C.hex(rgb()) };
  }

  // ---------------------------------------------------------------- appearance editor
  function editLook(el) {
    const key = keyOf(el);
    if (!key) { toast('This part cannot be restyled: it has no fixed place on the page.', { kind: 'info' }); return; }
    const name = nameOf(el);
    const before = looks.parts[key] ? { ...looks.parts[key].look } : {};
    let look = { ...before };
    const undo = [];
    const d = document.createElement('dialog');
    d.className = 'aedialog';
    d.setAttribute('aria-label', `Restyle ${name}`);
    const colourRow = (k) => `<div class="ae-row" data-k="${k}"><span class="ae-l">${esc(C.LOOK[k].label)}</span><button type="button" class="ae-sw" data-swatch="${k}" aria-expanded="false" aria-label="Choose the ${esc(C.LOOK[k].label.toLowerCase())}">${icon('picker', 's')}<i></i><span></span></button><button type="button" class="ibtn" data-clear="${k}" aria-label="Clear the ${esc(C.LOOK[k].label.toLowerCase())}" title="Clear">${icon('x', 's')}</button><div class="ae-pick" data-pick="${k}" hidden></div></div>`;
    const numRow = (k) => { const s = C.LOOK[k]; return `<div class="ae-row" data-k="${k}"><span class="ae-l">${esc(s.label)}</span><input type="range" min="${s.min}" max="${s.max}" step="1" data-num="${k}" aria-label="${esc(s.label)}"><b class="funv" data-out="${k}"></b><button type="button" class="ibtn" data-clear="${k}" aria-label="Clear the ${esc(s.label.toLowerCase())}" title="Clear">${icon('x', 's')}</button></div>`; };
    const words = { 400: 'Regular', 600: 'Bold', 800: 'Heavy', none: 'None', soft: 'Soft', glow: 'Glow', still: 'Still', gentle: 'Gentle', dramatic: 'Dramatic' };
    const icons = { 400: 'text', 600: 'text', 800: 'text', none: 'off', soft: 'blur', glow: 'spark', still: 'pause', gentle: 'motion', dramatic: 'bolt' };
    const pickRow = (k) => `<div class="ae-row" data-k="${k}"><span class="ae-l">${esc(C.LOOK[k].label)}</span><div class="seg" role="group" aria-label="${esc(C.LOOK[k].label)}" data-pickset="${k}"><button type="button" data-value="" aria-pressed="true">${icon('reset', 's')}<span>As drawn</span></button>${C.LOOK[k].values.map((v) => `<button type="button" data-value="${v}" aria-pressed="false">${icon(icons[v], 's')}<span>${words[v]}</span></button>`).join('')}</div></div>`;
    d.innerHTML = `<div class="dhead"><strong>${icon('palette', 's')}<span></span></strong><button type="button" class="ibtn" data-x aria-label="Close" title="Close">${icon('x')}</button></div>
      <p class="cap">Changes show at once on the page and are kept in this browser. Only this part changes; Settings changes the whole website.</p>
      <div class="ae-body">${['color', 'fill', 'edge'].map(colourRow).join('')}${['radius', 'size', 'opacity'].map(numRow).join('')}${['weight', 'shadow', 'motion'].map(pickRow).join('')}</div>
      <div class="row ae-foot"><button type="button" class="btn text" data-undo disabled>${icon('undo', 's')}<span>Undo</span></button><button type="button" class="btn text" data-reset>${icon('reset', 's')}<span>Put its look back</span></button><button type="button" class="btn text" data-copystyle>${icon('copy', 's')}<span>Copy style</span></button><span class="grow"></span><button type="button" class="btn fill" data-done>${icon('check', 's')}<span>Done</span></button></div>`;
    $('.dhead span', d).textContent = `Restyle: ${name.replace(/^[^:]+: /, '')}`;
    document.body.append(d);
    const pickers = {};
    const commit = (push = true) => {
      if (push) { undo.push(JSON.stringify(looks.parts[key]?.look || {})); $('[data-undo]', d).disabled = false; }
      const L = C.cleanLook(look);
      if (L) looks.parts[key] = { name, look: L }; else delete looks.parts[key];
      paintLooks();
      sync();
    };
    let saveT = 0;
    const later = () => { clearTimeout(saveT); saveT = setTimeout(saveLooks, 400); };
    function sync() {
      for (const k of ['color', 'fill', 'edge']) { const sw = $(`[data-swatch="${k}"]`, d); $('i', sw).style.background = look[k] || 'transparent'; $('span', sw).textContent = look[k] || 'As drawn'; sw.classList.toggle('empty', !look[k]); }
      for (const k of ['radius', 'size', 'opacity']) {
        const s = C.LOOK[k]; const v = look[k];
        const cur = v ?? (k === 'size' || k === 'opacity' ? 100 : Math.round(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0));
        $(`[data-num="${k}"]`, d).value = String(Math.min(s.max, Math.max(s.min, cur)));
        $(`[data-out="${k}"]`, d).textContent = v === undefined ? 'As drawn' : `${v}${s.unit}`;
      }
      for (const k of ['weight', 'shadow', 'motion']) for (const b of $$(`[data-pickset="${k}"] button`, d)) b.setAttribute('aria-pressed', String(b.dataset.value === (look[k] || '')));
    }
    let snap = '';
    d.addEventListener('pointerdown', () => { snap = JSON.stringify(look); });
    d.addEventListener('click', (e) => {
      const sw = e.target.closest('[data-swatch]');
      if (sw) {
        const k = sw.dataset.swatch; const box = $(`[data-pick="${k}"]`, d);
        const open = box.hidden;
        for (const p of $$('[data-pick]', d)) { p.hidden = true; } for (const s of $$('[data-swatch]', d)) s.setAttribute('aria-expanded', 'false');
        if (open) {
          box.hidden = false; sw.setAttribute('aria-expanded', 'true');
          const startC = look[k] || getComputedStyle(el)[k === 'color' ? 'color' : k === 'fill' ? 'backgroundColor' : 'borderTopColor'];
          let first = true;
          const sc = C.parse(startC);
          const accNow = getComputedStyle(root).getPropertyValue('--acc').trim() || '#1fa84f';
          pickers[k] = picker(box, sc && sc.a > 0.9 ? startC : accNow, (hexv) => { if (first) { first = false; undo.push(JSON.stringify(look)); $('[data-undo]', d).disabled = false; } look[k] = hexv; commit(false); later(); });
          $('.cp-sv', box).focus();
        }
        return;
      }
      const cl = e.target.closest('[data-clear]');
      if (cl) { undo.push(JSON.stringify(look)); delete look[cl.dataset.clear]; commit(false); $('[data-undo]', d).disabled = false; saveLooks(); return; }
      const pb = e.target.closest('[data-pickset] button');
      if (pb) { undo.push(JSON.stringify(look)); const k = pb.closest('[data-pickset]').dataset.pickset; if (pb.dataset.value) look[k] = pb.dataset.value; else delete look[k]; commit(false); $('[data-undo]', d).disabled = false; saveLooks(); return; }
      if (e.target.closest('[data-undo]')) { const prev = undo.pop(); if (prev !== undefined) { look = JSON.parse(prev); commit(false); saveLooks(); for (const [k, p] of Object.entries(pickers)) if (look[k]) p.set(look[k]); } $('[data-undo]', d).disabled = !undo.length; return; }
      if (e.target.closest('[data-reset]')) { undo.push(JSON.stringify(look)); look = {}; commit(false); saveLooks(); $('[data-undo]', d).disabled = false; toast('Its look is back to how the website draws it'); return; }
      if (e.target.closest('[data-copystyle]')) { const css = C.cssFor(key.slice(key.indexOf('|') + 1), look); if (css) copyText(css); else toast('This part has no style of its own to copy yet.', { kind: 'info' }); return; }
      if (e.target.closest('[data-done],[data-x]')) finish();
    });
    for (const r of $$('[data-num]', d)) {
      r.addEventListener('pointerdown', () => { undo.push(JSON.stringify(look)); $('[data-undo]', d).disabled = false; });
      r.addEventListener('keydown', () => { if (snap !== 'k') { snap = 'k'; undo.push(JSON.stringify(look)); $('[data-undo]', d).disabled = false; } });
      r.addEventListener('input', () => { look[r.dataset.num] = Number(r.value); commit(false); later(); });
    }
    const finish = () => { clearTimeout(saveT); saveLooks(); d.close(); d.remove(); if (el.focus) el.focus({ preventScroll: true }); if (JSON.stringify(before) !== JSON.stringify(looks.parts[key]?.look || {})) toast(`Restyled ${name.replace(/^[^:]+: /, '')}. Settings lists every restyled part.`); };
    d.addEventListener('cancel', (e) => { e.preventDefault(); finish(); });
    sync();
    el.scrollIntoView({ block: 'nearest', behavior: moving() ? 'smooth' : 'auto' });
    d.showModal();
    if (moving()) highlight(el);
  }

  // ---------------------------------------------------------------- locks
  // A lock hides a part behind a cover until every chosen way is answered. It lives in this browser
  // only and is never put in history or an export; it is a lock for this website, not security.
  let locks = C.cleanLocks(read(KEY.locks));
  const opened = new Set();
  const wrongs = new Map();
  const saveLocks = () => { try { localStorage.setItem(KEY.locks, JSON.stringify(locks)); return true; } catch { toast('This browser would not keep the lock. Its storage for this website may be full or blocked.', { kind: 'warn' }); return false; } };
  function lockTargetKey(el) {
    if (!el || el === document.body || el.closest('.top,.tabbar,.rail .brandrow')) return keyOf(el);
    return keyOf(el);
  }
  const covers = new Map();
  let raf = 0;
  function place() {
    raf = 0;
    for (const [k, cv] of covers) {
      const el = elOf(k);
      const r = el?.getBoundingClientRect();
      if (!el || !r || !r.width || !r.height) { cv.hidden = true; continue; }
      cv.hidden = false;
      Object.assign(cv.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
      cv.classList.toggle('tight', r.height < 72 || r.width < 180);
    }
  }
  const queue = () => { if (!raf) raf = requestAnimationFrame(place); };
  function paintLocks() {
    for (const [k, cv] of covers) if (!locks.parts[k] || opened.has(k)) { cv.remove(); covers.delete(k); const el = elOf(k); if (el) { el.removeAttribute('inert'); el.classList.remove('bsg-locked'); } }
    for (const [k, l] of Object.entries(locks.parts)) {
      if (opened.has(k) || covers.has(k)) continue;
      const el = elOf(k);
      if (!el) continue;
      el.setAttribute('inert', '');
      el.classList.add('bsg-locked');
      const cv = document.createElement('div');
      cv.className = 'lockcover';
      cv.innerHTML = `<button type="button" class="btn fill">${icon('lock', 's')}<span>Unlock</span></button><span class="cap"></span>`;
      $('button', cv).setAttribute('aria-label', `Unlock: ${l.name}`);
      $('.cap', cv).textContent = l.methods.map((m) => C.KINDS[m.kind]).join(' + ');
      $('button', cv).addEventListener('click', () => unlock(k));
      document.body.append(cv);
      covers.set(k, cv);
    }
    queue();
  }
  addEventListener('scroll', queue, { passive: true });
  addEventListener('resize', queue);
  setInterval(() => { if (covers.size) queue(); }, 1000);
  paintLocks();
  const lockDialog = (title, body) => {
    const d = document.createElement('dialog');
    d.className = 'lkdialog';
    d.setAttribute('aria-label', title);
    d.innerHTML = `<div class="dhead"><strong>${icon('lock', 's')}<span></span></strong><button type="button" class="ibtn" data-x aria-label="Close" title="Close">${icon('x')}</button></div>${body}`;
    $('.dhead span', d).textContent = title;
    document.body.append(d);
    const back = document.activeElement;
    const close = () => { d.close(); d.remove(); back?.focus?.({ preventScroll: true }); };
    $('[data-x]', d).addEventListener('click', close);
    d.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
    d.showModal();
    return { d, close };
  };
  const field = (attr, label, type = 'password', mode = '') => `<label class="tf">${icon(type === 'password' ? 'key' : 'dialpad', 's')}<span class="vh">${esc(label)}</span><input type="${type}" ${attr} ${mode ? `inputmode="${mode}"` : ''} autocomplete="${type === 'password' ? 'new-password' : 'one-time-code'}" placeholder="${esc(label)}"></label>`;
  // The ways a lock can open, as the six mixes in the lock wizard's dropdown.
  const MIXES = [['pin', 'PIN', 'dialpad'], ['password', 'Password', 'password'], ['pin+password', 'PIN and password', 'lock'],
    ['password+otp', 'Password and one-time code', 'key'], ['pin+otp', 'PIN and one-time code', 'timer'], ['password+pin+otp', 'Password, PIN and one-time code', 'shieldlock']];
  const comboHtml = (label, options, at = 0) => `<div class="combo">
    <button type="button" class="combo-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(label)}">${icon(options[at][2], 's')}<span>${esc(options[at][1])}</span>${icon('chev')}</button>
    <div class="pop" hidden><div class="search" role="search"><div class="filter"><label class="field">${icon('search', 's')}<span class="vh">Filter ${esc(label.toLowerCase())} options</span><input type="search" placeholder="Filter options" autocomplete="off" spellcheck="false"></label><button type="button" class="rx" aria-pressed="false" aria-label="Search with a pattern (regular expression)" title="Search with a pattern">${icon('regex')}</button></div><div class="rxhelp" hidden></div></div>
      <div class="opts" role="listbox" aria-label="${esc(label)}">${options.map(([v, l, ic], n) => `<button type="button" role="option" aria-selected="${n === at}" data-value="${esc(v)}" data-label="${esc(l)}" data-icon="${ic}">${icon(ic, 's')}<span>${esc(l)}</span>${icon('check', 's tick')}</button>`).join('')}</div>
      <p class="empty" hidden>No option matches.</p></div></div>`;
  /** The QR code of a one-time code setup address, drawn in this browser with no online service. */
  const qrOf = (text, label) => { const Q = window.BSG_QR; if (!Q) return ''; try { return Q.svg(Q.make(text, { level: 'M' }), { label, border: 3 }); } catch { return ''; } };
  function newLock(el) {
    const key = keyOf(el);
    if (!key) { toast('This part cannot be locked: it has no fixed place on the page.', { kind: 'info' }); return; }
    if (el === document.querySelector('main') || el.contains(document.querySelector('.top'))) { toast('Lock a panel or a part of the page, not the whole page.', { kind: 'info' }); return; }
    const name = nameOf(el); const short = name.replace(/^[^:]+: /, '');
    const secret = C.base32(C.randomBytes(20));
    const address = C.otpAddress(secret, short);
    const { d, close } = lockDialog(`Lock: ${short}`, `
      <div class="lk-step" data-step="1">
        <div class="lk-stephead"><span class="lbl">Step 1 of 2</span><span class="lk-dots" aria-hidden="true"><i class="on"></i><i></i></span></div>
        <h3 class="lk-title">Lock "${esc(short)}"</h3>
        <p class="cap">Pick what opens the lock. Each lock has its own secrets; there is no master key.</p>
        <div class="lk-mix">${comboHtml('What opens the lock', MIXES)}</div>
        <div class="lk-fields" data-f="pin">${field('data-a="pin"', 'PIN, 4 to 8 digits', 'password', 'numeric')}</div>
        <div class="lk-fields" data-f="password" hidden>${field('data-a="password"', 'Password, at least 6 characters')}</div>
        <div class="lk-qrnote" data-f="otp" hidden>${icon('qr')}<span class="cap">A one-time code is set up in the next step with a QR code.</span></div>
      </div>
      <div class="lk-step" data-step="2" hidden>
        <div class="lk-stephead"><span class="lbl">Step 2 of 2</span><span class="lk-dots" aria-hidden="true"><i class="on"></i><i class="on"></i></span></div>
        <h3 class="lk-title">Check and lock</h3>
        <div class="lk-fields" data-f2="pin">${field('data-a2="pin"', 'The PIN again', 'password', 'numeric')}</div>
        <div class="lk-fields" data-f2="password" hidden>${field('data-a2="password"', 'The password again')}</div>
        <div class="lk-otp" data-f2="otp" hidden>
          <div class="lk-qr">${qrOf(address, `QR code to add "${short}" to an authenticator app`)}</div>
          <div class="lk-otpside"><p class="cap">Scan the QR code with an authenticator app, or type the key into it. Both were made in this browser and are not sent anywhere.</p>
            <code class="lk-secret">${secret.replace(/(.{4})/g, '$1 ').trim()}</code>
            <div class="row"><button type="button" class="btn tone" data-copy-secret>${icon('copy', 's')}<span>Copy the key</span></button><button type="button" class="btn text" data-copy-uri>${icon('link', 's')}<span>Copy the setup address</span></button></div>
            ${field('data-a="otp"', 'The 6-digit code it shows now', 'text', 'numeric')}</div></div>
      </div>
      <p class="cap bad" role="alert" data-msg></p>
      <p class="cap">Forgot it? Clearing this website's data in your browser removes every lock. Locks are kept in this browser and are never put in history or an export; they are not security.</p>
      <div class="row"><button type="button" class="btn text" data-x2>${icon('x', 's')}<span>Cancel</span></button><button type="button" class="btn text" data-back hidden>${icon('back', 's')}<span>Back</span></button><span class="grow"></span><button type="button" class="btn fill shine" data-next>${icon('arrow', 's')}<span>Next</span></button><button type="button" class="btn fill shine" data-go hidden>${icon('lock', 's')}<span>Lock it</span></button></div>`);
    let used = ['pin'];
    const msg = $('[data-msg]', d);
    const showMix = () => {
      for (const f of $$('[data-f]', d)) f.hidden = !used.includes(f.dataset.f);
      for (const f of $$('[data-f2]', d)) f.hidden = !used.includes(f.dataset.f2);
    };
    B.wireCombo($('.lk-mix .combo', d), (v) => { used = v.split('+'); msg.textContent = ''; showMix(); });
    const go = (step) => {
      for (const s of $$('.lk-step', d)) s.hidden = s.dataset.step !== String(step);
      $('[data-next]', d).hidden = step !== 1; $('[data-go]', d).hidden = step !== 2; $('[data-back]', d).hidden = step !== 2; $('[data-x2]', d).hidden = step !== 1;
      const s = $(`.lk-step[data-step="${step}"]`, d);
      if (moving()) { s.classList.remove('lk-in'); void s.offsetWidth; s.classList.add('lk-in'); }
      const first = $$('.lk-fields:not([hidden]) input, .lk-otp:not([hidden]) input', s)[0];
      first?.focus();
    };
    const nope = (e) => { msg.textContent = e.message; if (moving()) { d.classList.remove('nope'); void d.offsetWidth; d.classList.add('nope'); } };
    $('[data-x2]', d).addEventListener('click', close);
    $('[data-back]', d).addEventListener('click', () => { msg.textContent = ''; go(1); });
    $('[data-copy-secret]', d).addEventListener('click', () => copyText(secret));
    $('[data-copy-uri]', d).addEventListener('click', () => copyText(address));
    $('[data-next]', d).addEventListener('click', () => {
      msg.textContent = '';
      for (const k of used.filter((u) => u !== 'otp')) { const v = $(`[data-a="${k}"]`, d).value; const err = C.checkNew(k, v, v); if (err) { nope(new Error(err)); return; } }
      go(2);
    });
    d.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.lk-fields input, .lk-otp input')) { e.preventDefault(); ($('[data-next]:not([hidden])', d) || $('[data-go]', d)).click(); } });
    $('[data-a="pin"]', d)?.focus();
    $('[data-go]', d).addEventListener('click', async () => {
      msg.textContent = '';
      const ans = {};
      try {
        for (const k of used) {
          if (k === 'otp') { const code = $('[data-a="otp"]', d).value.replace(/\s/g, ''); const ok = /^\d{6}$/.test(code) && (await C.openLock({ methods: [{ kind: 'otp', secret, digits: 6, period: 30 }] }, { otp: code })).ok; if (!ok) throw new Error('That code does not match the key. Check the app shows this website\'s entry, and type the newest code.'); ans.otp = secret; continue; }
          const v = $(`[data-a="${k}"]`, d).value; const err = C.checkNew(k, v, $(`[data-a2="${k}"]`, d).value);
          if (err) throw new Error(err);
          ans[k] = v;
        }
        $('[data-go]', d).disabled = true;
        locks.parts[key] = await C.makeLock(name, ans);
        if (!saveLocks()) { delete locks.parts[key]; $('[data-go]', d).disabled = false; return; }
        close();
        paintLocks();
        const cv = covers.get(key); if (cv && moving()) cv.classList.add('slam');
        toast(`Locked: ${short}`);
      } catch (e) { $('[data-go]', d).disabled = false; nope(e); }
    });
  }
  function ask(key, title, goLabel, after) {
    const l = locks.parts[key];
    if (!l) return;
    const { d, close } = lockDialog(title, `
      <p class="cap">Every way this lock was given is asked for.</p>
      <div class="lk-ways">${l.methods.map((m) => `<div class="lk-way"><div class="lk-top">${icon(m.kind === 'pin' ? 'dialpad' : m.kind === 'password' ? 'password' : 'time', 's')}<strong>${C.KINDS[m.kind]}</strong></div>${field(`data-a="${m.kind}"`, m.kind === 'otp' ? 'The 6-digit code from your app' : C.KINDS[m.kind], m.kind === 'otp' ? 'text' : 'password', m.kind === 'password' ? '' : 'numeric')}</div>`).join('')}</div>
      <p class="cap bad" role="alert" data-msg></p>
      <div class="lk-wait" data-wait hidden><p class="cap">The wait clears by itself, or clear it now with a small game. A game clears the wait only, never the lock.</p>
        <div class="lk-games">${GAMES.map(([g, l, ic]) => `<button type="button" class="chip" data-game="${g}">${icon(ic, 's')}<span>${l}</span></button>`).join('')}</div>
        <div class="lk-game" data-gamebox hidden></div></div>
      <form class="lk-help" data-helpbox hidden novalidate><strong>${icon('support', 's')}<span>Help desk</span></strong>
        <p class="cap">This help desk is part of this page. Nothing is sent anywhere and nobody is reading.</p>
        <div class="lk-hrow"><span class="lbl">What happened?</span>${comboHtml('What happened', HELP.map(([v, l, ic]) => [v, l, ic]))}</div>
        <label class="tf lk-note">${icon('edit', 's')}<span class="vh">Anything else (stays on this page)</span><textarea rows="2" data-helpnote placeholder="Anything else (stays on this page)" maxlength="500"></textarea></label>
        <div class="row"><span class="grow"></span><button type="submit" class="btn tone" data-helpgo>${icon('send', 's')}<span>Get help</span></button></div>
        <div class="lk-answer" data-answer hidden aria-live="polite"></div></form>
      <div class="row"><button type="button" class="btn text" data-help aria-expanded="false">${icon('support', 's')}<span>Locked out? Open the help desk</span></button><span class="grow"></span><button type="button" class="btn fill" data-go>${icon('unlock', 's')}<span>${esc(goLabel)}</span></button></div>`);
    $('input', d)?.focus();
    const msg = $('[data-msg]', d);
    const waitBox = $('[data-wait]', d);
    let tick = 0; let stopGame = () => {};
    const showWait = () => {
      const w = wrongs.get(key) || { n: 0, until: 0 };
      const left = Math.ceil((w.until - Date.now()) / 1000);
      waitBox.hidden = left <= 0;
      if (left > 0) msg.textContent = `Too many wrong tries. Try again in ${left} seconds, or clear the wait with a game.`;
      else if (tick) { clearInterval(tick); tick = 0; stopGame(); $('[data-gamebox]', d).hidden = true; msg.textContent = 'The wait is over. You can try again now.'; }
    };
    const startWait = () => { showWait(); if (!tick) tick = setInterval(showWait, 1000); };
    const clearWait = () => { wrongs.set(key, { n: 0, until: 0 }); stopGame(); $('[data-gamebox]', d).hidden = true; showWait(); msg.textContent = 'The wait is cleared. The lock is still there: try again now.'; toast('Wait cleared. The lock is still on.'); $('input', d)?.focus(); };
    d.addEventListener('close', () => { clearInterval(tick); stopGame(); });
    if ((wrongs.get(key)?.until || 0) > Date.now()) startWait();
    d.addEventListener('click', (e) => {
      const hb = e.target.closest('[data-help]');
      if (hb) { const box = $('[data-helpbox]', d); box.hidden = !box.hidden; hb.setAttribute('aria-expanded', String(!box.hidden)); $('span', hb).textContent = box.hidden ? 'Locked out? Open the help desk' : 'Close the help desk'; return; }
      const gb = e.target.closest('[data-game]');
      if (gb) { stopGame(); for (const b of $$('[data-game]', d)) b.setAttribute('aria-pressed', String(b === gb)); const box = $('[data-gamebox]', d); box.hidden = false; stopGame = playGame(gb.dataset.game, box, clearWait); }
    });
    const go = async () => {
      const w = wrongs.get(key) || { n: 0, until: 0 };
      if (Date.now() < w.until) { startWait(); return; }
      const ans = Object.fromEntries($$('[data-a]', d).map((i) => [i.dataset.a, i.value]));
      $('[data-go]', d).disabled = true;
      let r;
      try { r = await C.openLock(l, ans); } catch (e) { msg.textContent = e.message; $('[data-go]', d).disabled = false; return; }
      $('[data-go]', d).disabled = false;
      if (!r.ok) {
        w.n++; if (w.n >= 5) { w.until = Date.now() + 30000; w.n = 0; }
        wrongs.set(key, w);
        msg.textContent = `${r.wrong.map((k) => C.KINDS[k]).join(' and ')} ${r.wrong.length === 1 ? 'is' : 'are'} not right.${w.n ? ` ${5 - w.n} ${5 - w.n === 1 ? 'try' : 'tries'} before a short wait.` : ''}`;
        if (w.until > Date.now()) startWait();
        if (moving()) { d.classList.remove('nope'); void d.offsetWidth; d.classList.add('nope'); }
        return;
      }
      wrongs.delete(key);
      close();
      after();
    };
    $('[data-go]', d).addEventListener('click', go);
    d.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-a]')) { e.preventDefault(); go(); } });
    let why = HELP[0][0];
    B.wireCombo($('.lk-help .combo', d), (v) => { why = v; });
    $('[data-helpbox]', d).addEventListener('submit', (e) => {
      e.preventDefault();
      const box = $('[data-answer]', d);
      const steps = helpSteps(why, l);
      const note = $('[data-helpnote]', d).value.trim();
      box.innerHTML = `<p class="lbl">${icon('okcircle', 's')}<span>What to do</span></p><ol class="lk-steps">${steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
        <dl class="lk-where"><dt>This lock</dt><dd>${esc(l.name)}</dd><dt>Opens with</dt><dd>${esc(l.methods.map((m) => C.KINDS[m.kind]).join(' + '))}</dd><dt>Made</dt><dd>${esc(l.at ? B.when(l.at) : 'Not known')}</dd><dt>Kept in</dt><dd>This browser's storage for this website, under the name <code>${esc(KEY.locks)}</code>. Never in history or an export.</dd></dl>
        ${note ? `<p class="cap">Your note stays on this page only: ${esc(note)}</p>` : ''}
        <div class="row"><span class="grow"></span><button type="button" class="btn text" data-copysteps>${icon('copy', 's')}<span>Copy these steps</span></button></div>`;
      box.hidden = false;
      if (moving()) { box.classList.remove('lk-in'); void box.offsetWidth; box.classList.add('lk-in'); }
      $('[data-copysteps]', box).addEventListener('click', () => copyText(steps.map((x, n) => `${n + 1}. ${x}`).join('\n')));
    });
  }
  // The help desk's questions and the steps each one gets. Nothing here can open a lock.
  const HELP = [['forgot-pin', 'I forgot the PIN', 'dialpad'], ['forgot-password', 'I forgot the password', 'password'], ['lost-code', 'The app with my one-time codes is gone', 'timer'],
    ['wait', 'The wait is too long', 'hourglass'], ['other', 'Something else', 'help']];
  const CLEAR = 'To start again, clear this website\'s data in your browser: in Chrome or Edge, press the icon left of the address, then Site settings, then Delete data; in Firefox, the padlock, then Clear cookies and site data; in Safari, Settings, Privacy, Manage Website Data. That removes every lock, and every setting, restyled part and history entry with them.';
  function helpSteps(why, l) {
    const has = (k) => l.methods.some((m) => m.kind === k);
    const S = {
      'forgot-pin': [has('pin') ? 'Type the PIN once more, slowly. A PIN is 4 to 8 digits, with no spaces.' : 'This lock has no PIN. It opens with ' + l.methods.map((m) => C.KINDS[m.kind]).join(' and ') + '.',
        'Nobody can read the PIN back, this website included: only a salted, stretched check of it is kept.'],
      'forgot-password': [has('password') ? 'Type the password once more, slowly. Check Caps Lock and the keyboard language.' : 'This lock has no password. It opens with ' + l.methods.map((m) => C.KINDS[m.kind]).join(' and ') + '.',
        'Nobody can read the password back, this website included: only a salted, stretched check of it is kept.'],
      'lost-code': [has('otp') ? 'A one-time code needs the app where the key was added. If you copied the key or the setup address, add it to another authenticator app and type its newest code.' : 'This lock has no one-time code.',
        'The code changes every 30 seconds. Type the newest one, and check this device\'s clock is right.'],
      wait: ['After five wrong tries there is a 30-second wait. It clears by itself.', 'Or clear it now with a small game: Ten easy sums, Whack-a-mole or The clock. A game clears the wait only, never the lock.'],
      other: ['Try each way once more, slowly. A PIN is digits only, and a one-time code changes every 30 seconds.', 'After five wrong tries there is a 30-second wait; a small game clears it.'],
    };
    return [...(S[why] || S.other), CLEAR];
  }
  // Small games that clear the wait after wrong tries. They never open the lock.
  const GAMES = [['sums', 'Ten easy sums', 'calc'], ['mole', 'Whack-a-mole', 'target'], ['clock', 'The clock', 'clock']];
  function playGame(kind, box, win) {
    const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
    if (kind === 'sums') {
      let n = 0; let want = 0;
      const next = () => {
        const x = rnd(2, 12); const y = rnd(2, 12); want = x + y;
        box.innerHTML = `<p class="lk-q"><strong>${x} + ${y} =</strong></p><div class="row"><label class="tf">${icon('calc', 's')}<span class="vh">The answer</span><input type="text" inputmode="numeric" autocomplete="off" data-sum></label><button type="button" class="btn tone" data-check>${icon('check', 's')}<span>Check</span></button></div><p class="cap" aria-live="polite">${n} of 10 right</p>`;
        $('[data-sum]', box).focus();
      };
      const check = () => { const v = Number($('[data-sum]', box).value.trim()); if (v === want) n++; if (n >= 10) win(); else next(); };
      box.onclick = (e) => { if (e.target.closest('[data-check]')) check(); };
      box.onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('[data-sum]')) { e.preventDefault(); e.stopPropagation(); check(); } };
      next();
      return () => { box.onclick = null; box.onkeydown = null; };
    }
    if (kind === 'mole') {
      let hits = 0; let at = -1;
      box.innerHTML = `<div class="moles" role="group" aria-label="Whack-a-mole: press the lit hole">${Array.from({ length: 9 }, (_, i) => `<button type="button" class="mole" data-hole="${i}" aria-label="Hole ${i + 1}">${icon('target', 's')}</button>`).join('')}</div><p class="cap" aria-live="polite">0 of 8 hit</p>`;
      const move = () => { let n; do n = rnd(0, 8); while (n === at); at = n; for (const b of $$('[data-hole]', box)) { const up = Number(b.dataset.hole) === at; b.classList.toggle('up', up); b.setAttribute('aria-label', `Hole ${Number(b.dataset.hole) + 1}${up ? ', the mole is here' : ''}`); } };
      const t = setInterval(move, moving() ? 950 : 1600);
      box.onclick = (e) => { const b = e.target.closest('[data-hole]'); if (!b) return; if (Number(b.dataset.hole) === at) { hits++; $('p', box).textContent = `${hits} of 8 hit`; if (hits >= 8) { clearInterval(t); win(); return; } move(); } };
      move();
      return () => { clearInterval(t); box.onclick = null; };
    }
    let n = 0;
    const two = (v) => String(v).padStart(2, '0');
    const next = () => {
      const h = rnd(1, 12); const mm = rnd(0, 11) * 5;
      const opts = new Set([`${h}:${two(mm)}`]);
      while (opts.size < 3) opts.add(`${rnd(1, 12)}:${two(rnd(0, 11) * 5)}`);
      const list = [...opts].sort(() => Math.random() - 0.5);
      const ha = ((h % 12) + mm / 60) * 30; const ma = mm * 6;
      box.innerHTML = `<div class="lk-clockrow"><svg class="lk-clock" viewBox="-50 -50 100 100" role="img" aria-label="A clock face"><circle r="46" class="face"></circle>${Array.from({ length: 12 }, (_, i) => `<line class="tick" x1="0" y1="-42" x2="0" y2="-36" transform="rotate(${i * 30})"></line>`).join('')}<line class="hh" x1="0" y1="0" x2="0" y2="-22" transform="rotate(${ha})"></line><line class="mh" x1="0" y1="0" x2="0" y2="-34" transform="rotate(${ma})"></line><circle r="3" class="pin"></circle></svg>
        <div class="lk-picks"><p class="cap">What time does it show?</p>${list.map((o) => `<button type="button" class="btn tone" data-time="${o}">${icon('clock', 's')}<span>${o}</span></button>`).join('')}<p class="cap" aria-live="polite">${n} of 3 in a row</p></div></div>`;
      box.onclick = (e) => { const b = e.target.closest('[data-time]'); if (!b) return; n = b.dataset.time === `${h}:${two(mm)}` ? n + 1 : 0; if (n >= 3) win(); else next(); };
    };
    next();
    return () => { box.onclick = null; };
  }
  function unlock(key) {
    const l = locks.parts[key];
    if (!l) return;
    ask(key, `Unlock: ${l.name.replace(/^[^:]+: /, '')}`, 'Unlock', () => {
      const cv = covers.get(key);
      const done = () => { opened.add(key); paintLocks(); toast('Unlocked until you leave this page. Right-click it to lock it again or remove the lock.'); };
      if (cv && moving()) { cv.classList.add('opening'); setTimeout(done, 650); } else done();
    });
  }
  function removeLock(key) {
    const l = locks.parts[key];
    if (!l) return;
    const drop = () => { delete locks.parts[key]; opened.delete(key); saveLocks(); paintLocks(); drawSettings(); toast(`The lock on ${l.name.replace(/^[^:]+: /, '')} is removed`); };
    if (opened.has(key)) confirmKeys({ ask: `<strong>Remove the lock on ${esc(l.name.replace(/^[^:]+: /, ''))}?</strong> The part stays as it is, without a lock. Turn both keys, then slide all the way.`, slideLabel: 'Slide all the way to remove the lock', armedLine: 'Both keys turned. Armed: slide all the way to remove the lock.', doneLine: 'Removing the lock now.', keepLabel: 'Keep the lock', fire: drop });
    else ask(key, `Remove the lock: ${l.name.replace(/^[^:]+: /, '')}`, 'Unlock and remove', drop);
  }

  // ---------------------------------------------------------------- info buttons
  let pop = null;
  const closePop = () => { if (!pop) return; const p = pop; pop = null; p.btn?.setAttribute('aria-expanded', 'false'); p.el.classList.add('out'); setTimeout(() => p.el.remove(), moving() ? 160 : 0); };
  function stepsFor(row) {
    const s = [];
    const segs = $$('.seg[role=group]', row); const sw = $('.switch', row); const range = $('input[type=range]', row); const combo = $('.combo', row);
    const file = $('input[type=file]', row); const time = $('input[type=time],input[type=date]', row); const text = $('input[type=text],input[type=password]', row); const btns = $$('.btn', row);
    if (segs.length) s.push(`Press one of: ${[...new Set(segs.flatMap((g) => $$('button', g).map((b) => b.textContent.trim() || b.getAttribute('aria-label'))))].filter(Boolean).join(', ')}. It applies at once.`);
    if ($('.swatches', row)) s.push(`Press a colour: ${$$('.swatches button', row).map((b) => b.getAttribute('aria-label')).join(', ')}. It applies at once.`);
    if (sw) s.push('Press the switch to turn it on or off. A tick on the switch means on.');
    if (range) s.push('Drag the slider, or press it and use the arrow keys. Home and End jump to the ends.');
    if (combo) s.push('Open the list, type to filter it, or turn on the pattern builder for a regular expression, then pick one.');
    if (file) s.push('Press the button to choose a file from this device. It is read here and never sent anywhere.');
    if (time) s.push('Type the time or date, or open the picker beside the field.');
    if (text && !file) s.push('Type in the field, then press the button beside it.');
    if (!s.length && btns.length) s.push(`Press ${btns.map((b) => `"${b.textContent.trim()}"`).filter((x) => x !== '""').join(' or ')}.`);
    s.push('Everything here is kept in this browser only, and the Activity page lists every change with a way to put it back.');
    return s;
  }
  function showPop(btn, title, text, steps) {
    const same = pop && pop.btn === btn;
    closePop();
    if (same) return;
    const p = document.createElement('div');
    p.className = 'infopop';
    p.setAttribute('role', 'dialog');
    p.setAttribute('aria-label', `About ${title}`);
    p.innerHTML = `<div class="ip-head">${icon('info', 's')}<strong></strong><button type="button" class="ibtn" aria-label="Close" title="Close">${icon('x', 's')}</button></div><p class="ip-text"></p><ol>${steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol><p class="cap">Right-click it, or press <kbd>${esc(C.keysOf('menu'))}</kbd> on it, to restyle, fold or lock it.</p>`;
    $('strong', p).textContent = title;
    $('.ip-text', p).textContent = text;
    $('.ip-text', p).hidden = !text;
    document.body.append(p);
    const r = (btn.getBoundingClientRect && btn.getBoundingClientRect()) || { left: innerWidth / 2, bottom: innerHeight / 3, top: innerHeight / 3 };
    const w = { width: p.offsetWidth, height: p.offsetHeight };
    p.style.left = `${Math.max(8, Math.min(r.left - 12, innerWidth - w.width - 8))}px`;
    p.style.top = `${r.bottom + w.height + 12 < innerHeight ? r.bottom + 8 : Math.max(8, r.top - w.height - 8)}px`;
    btn.setAttribute?.('aria-expanded', 'true');
    $('button', p).addEventListener('click', () => { closePop(); btn.focus?.(); });
    p.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closePop(); btn.focus?.(); } });
    pop = { el: p, btn };
    $('button', p).focus({ preventScroll: true });
  }
  document.addEventListener('pointerdown', (e) => { if (pop && !pop.el.contains(e.target) && e.target !== pop.btn && !pop.btn.contains?.(e.target)) closePop(); });
  addEventListener('scroll', () => closePop(), { passive: true });
  function addInfo(row) {
    const label = $(':scope > div:first-child > strong, :scope > span:first-child', row);
    if (!label || $(':scope .infobtn', row)) return;
    const title = label.textContent.trim();
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'infobtn';
    b.setAttribute('aria-label', `About ${title}`); b.title = `About ${title}`;
    b.setAttribute('aria-expanded', 'false');
    b.innerHTML = icon('info', 's');
    label.after(b);
    b.addEventListener('click', () => showPop(b, title, $(':scope > div:first-child > p', row)?.textContent.trim() || '', stepsFor(row)));
  }
  const addInfos = (scope = document) => { for (const r of $$('main .srow, main .orow', scope)) addInfo(r); };
  addInfos();
  // Every control outside a settings row gets an info button of its own as well: the words of its
  // label, what kind of control it is, and the steps to use it. data-info on the control, or on the
  // label around it, replaces the general sentence with its own.
  const KINDS = {
    search: ['Filters what this page lists as you type. Nothing is sent anywhere.', ['Type one or more words. A row stays when it holds every word.', 'Press the pattern button beside it to search with a regular expression, built from its helper.', 'Clear the box to see everything again.']],
    date: ['Picks a day.', ['Type the date, or open the calendar beside the field and pick a day.', 'Clear the field to leave the day out.']],
    time: ['Picks a time of day, on this device\'s clock and time zone.', ['Type the hours and minutes, or use the arrow keys on each part.', 'Times are on a 24 hour clock when this device uses one.']],
    text: ['A text field.', ['Type in the field. It is checked as you type, and a note under it says what is wrong.']],
    number: ['A number field.', ['Type a number, or use the arrow keys to step it up or down.', 'A number outside what it takes is named, and nothing changes.']],
    range: ['A slider.', ['Drag the slider, or press it and use the arrow keys. Home and End jump to the ends.']],
    color: ['A colour field.', ['Open the picker and choose a colour, or type its hex code.']],
    file: ['Chooses a file from this device.', ['Press it and choose a file, or drop the file onto it.', 'The file is read in this browser and never sent anywhere.']],
    textarea: ['A box for longer text.', ['Type or paste the text. Nothing is sent anywhere.']],
    select: ['A list to pick from.', ['Open the list and pick one.']],
    combo: ['A list to pick from.', ['Open the list, type to filter it, or turn on the pattern builder for a regular expression.', 'Pick one. It applies at once.']],
    switch: ['A switch.', ['Press the switch to turn it on or off. A tick on the switch means on.']],
    check: ['A tick box.', ['Press it to tick it or take the tick away.']],
    seg: ['A set of buttons where one is picked.', []],
  };
  const kindOf = (el) => el.matches('.seg,[role=radiogroup]') ? 'seg' : el.matches('.combo') ? 'combo' : el.matches('[role=switch]') ? 'switch' : el.matches('select') ? 'select' : el.matches('textarea') ? 'textarea'
    : el.type === 'checkbox' || el.type === 'radio' ? 'check' : KINDS[el.type] ? el.type : 'text';
  const nameOfField = (el) => {
    const lab = el.closest('label') || el.labels?.[0];
    const words = lab ? [...lab.childNodes].filter((n) => n !== el && !(n.matches?.('input,select,textarea,button,svg,.infobtn'))).map((n) => n.textContent).join(' ') : '';
    return (words.trim() || el.getAttribute('aria-label') || $('.combo-btn', el)?.getAttribute('aria-label') || el.placeholder || el.title || '').replace(/\s+/g, ' ').trim();
  };
  function addFieldInfo(el) {
    if (el.hasAttribute('data-has-info') || el.closest('.srow,.orow,.ctxmenu,.palette,.infopop,header.top,nav.rail,[data-no-info]')) return;
    if (el.type === 'hidden' || (el.type === 'checkbox' && el.closest('.switch'))) return;
    const title = nameOfField(el);
    if (!title) return;
    const kind = kindOf(el);
    const own = el.dataset.info || el.closest('[data-info]')?.dataset.info || '';
    const [text, base] = KINDS[kind];
    const steps = kind === 'seg' ? [`Press one of: ${$$('button,[role=radio]', el).map((x) => x.textContent.trim() || x.getAttribute('aria-label')).filter(Boolean).join(', ')}. It applies at once.`] : base;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'infobtn';
    b.setAttribute('aria-label', `About ${title}`); b.title = `About ${title}`;
    b.setAttribute('aria-expanded', 'false');
    b.innerHTML = icon('info', 's');
    const filter = el.closest('.filter');
    const lab = el.closest('label.tf');
    const words = lab && $(':scope > span:not(.vh)', lab);
    const prev = el.previousElementSibling;
    if (filter) { b.classList.add('in'); ($(':scope > .rx', filter) || filter.lastChild).before(b); }
    else if (words) words.after(b);
    else if (lab) lab.append(b);
    else if (prev?.matches('.lbl')) { b.classList.add('inl'); prev.append(b); }
    else if (prev?.matches('span.cap')) prev.after(b);
    else {
      // The control and its button side by side, so a list or a set of buttons keeps its row.
      const wrap = document.createElement('span');
      wrap.className = 'withinfo';
      el.before(wrap);
      wrap.append(el, b);
    }
    el.setAttribute('data-has-info', '');
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); showPop(b, title, own || text, steps); });
  }
  const FIELDS = 'main input:not([type=hidden]), main select, main textarea, main [role=switch], main .combo, main .seg[aria-label], main [role=radiogroup][aria-label]';
  const addFieldInfos = (scope = document) => { for (const el of $$(FIELDS, scope)) addFieldInfo(el); };
  addFieldInfos();
  let fieldTimer = 0;
  const mainEl = $('main');
  if (mainEl) new MutationObserver(() => { clearTimeout(fieldTimer); fieldTimer = setTimeout(addFieldInfos, 120); }).observe(mainEl, { childList: true, subtree: true });
  function explain(el) {
    const row = el.closest('.srow,.orow');
    const ib = row && $('.infobtn', row);
    if (ib) { ib.click(); return; }
    const link = el.closest('a[href]');
    const what = link ? `A link. Pressing it opens ${link.host && link.host !== location.host ? `a page on ${link.host}` : 'another page of this website'}.`
      : el.matches('button') ? 'A button. Pressing it does what its words say, on this page only.'
      : el.matches('input,textarea,select') ? 'A field. Type or choose in it; the website checks it as you go.'
      : el.matches('img,figure') ? 'A picture. Its description is read out by screen readers.'
      : el.matches('.card,section') ? 'A panel. It groups the parts about one thing. It can be folded away from its menu.'
      : 'A part of this page.';
    showPop(el, nameOf(el), what, ['Right-click it, long-press it on a touch screen, or press Shift+F10 on it for its own menu.', 'From the menu you can copy it, restyle it, fold its panel or lock it.']);
  }

  // ---------------------------------------------------------------- logo
  let logo = C.cleanLogo(read(KEY.logo));
  function paintLogo() {
    for (const l of $$('.logo')) {
      l.className = `logo l-${logo.kind}`;
      l.style.backgroundImage = logo.kind === 'own' ? `url("${logo.img}")` : '';
      l.textContent = logo.kind === 'letters' ? 'BSG' : '';
    }
  }
  paintLogo();
  addEventListener('storage', (e) => {
    if (e.key === KEY.logo) { logo = C.cleanLogo(read(KEY.logo)); paintLogo(); drawSettings(); }
    if (e.key === KEY.looks) { looks = C.cleanLooks(read(KEY.looks)); paintLooks(); drawSettings(); }
    if (e.key === KEY.locks) { locks = C.cleanLocks(read(KEY.locks)); paintLocks(); drawSettings(); }
  });
  async function ownPicture(file) {
    if (!/^image\//.test(file.type)) throw new Error('That file is not a picture. Choose a PNG, JPEG, WebP, GIF or SVG.');
    if (file.size > 8 * 1048576) throw new Error('That picture is larger than 8 MB. Choose a smaller one.');
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('This browser could not read that picture.')); i.src = url; });
      const cv = document.createElement('canvas'); cv.width = cv.height = 96;
      const s = Math.min(img.naturalWidth || 96, img.naturalHeight || 96);
      cv.getContext('2d').drawImage(img, ((img.naturalWidth || 96) - s) / 2, ((img.naturalHeight || 96) - s) / 2, s, s, 0, 0, 96, 96);
      let out = cv.toDataURL('image/webp', 0.86);
      if (!out.startsWith('data:image/webp')) out = cv.toDataURL('image/png');
      return out;
    } finally { URL.revokeObjectURL(url); }
  }

  // ---------------------------------------------------------------- accent colour of your own
  const SKEY = 'bsg-site-settings';
  // The rainbow walks the accent round the wheel: a timer sets the same variables an own colour sets,
  // about twelve times a second (each held colour once when stepped), pauses while the tab is hidden and
  // holds the first colour when motion is reduced or off.
  const rb = { cfg: C.cleanRainbow(null), timer: 0, start: performance.now(), last: '' };
  const readSettings = () => { let s = {}; try { s = JSON.parse(localStorage.getItem(SKEY) || '{}') || {}; } catch { /* defaults */ } return s; };
  function rbFrame() {
    rb.timer = 0;
    if (root.dataset.accent !== 'rainbow') return;
    const still = root.dataset.motion !== 'full';
    const h = still ? C.rainbowRest(rb.cfg) : C.rainbowHue(performance.now() - rb.start, rb.cfg);
    const css = C.rainbowVars(h, rb.cfg)[root.dataset.theme === 'light' ? 'light' : 'dark'];
    if (css !== rb.last) { root.style.cssText = css; rb.last = css; }
    if (!still && !document.hidden) rb.timer = setTimeout(() => requestAnimationFrame(rbFrame), rb.cfg.stepped ? 250 : 80);
  }
  function rbRun() { clearTimeout(rb.timer); rb.timer = 0; rb.last = ''; rbFrame(); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && root.dataset.accent === 'rainbow' && !rb.timer) rbRun(); });
  function paintOwnAccent() {
    const s = readSettings();
    rb.cfg = C.cleanRainbow(s.rainbow);
    if (root.dataset.accent === 'rainbow') {
      rbRun();
    } else {
      clearTimeout(rb.timer); rb.timer = 0; rb.last = '';
      const v = s.accent === 'own' && s.own && typeof s.own === 'object' ? C.accentVars(s.own.hex) : null;
      root.style.cssText = v ? v[root.dataset.theme === 'light' ? 'light' : 'dark'] : '';
      for (const b of $$('[data-own-accent] i')) b.style.background = v ? v.hex : '';
      for (const b of $$('[data-own-accent]')) b.setAttribute('aria-pressed', String(Boolean(v)));
    }
    paintRainbowBox();
  }
  new MutationObserver(paintOwnAccent).observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-accent', 'data-motion'] });

  // ---------------------------------------------------------------- the rainbow panel in Settings
  const rbBox = $('[data-rb-box]'); const rbBtn = $('[data-rb-accent]');
  const RB_WAY = { forward: 'forward', backward: 'backward', bounce: 'back and forth' };
  const RB_COL = { full: 'every colour', warm: 'warm colours', cool: 'cool colours', range: 'your range' };
  function paintRainbowBox() {
    if (!rbBox) return;
    const on = root.dataset.accent === 'rainbow';
    rbBox.hidden = !on; if (rbBtn) rbBtn.setAttribute('aria-expanded', String(on));
    const c = rb.cfg;
    const setR = (k, v, out) => { const r = $(`[data-rb-${k}]`, rbBox); if (r && document.activeElement !== r) r.value = String(v); const o = $(`[data-rb-${k}-out]`, rbBox); if (o) o.textContent = out; };
    setR('level', c.level, `One lap ${C.RB_LAPS[c.level - 1]} s`);
    setR('from', c.from, `${c.from}°`); setR('to', c.to, `${c.to}°`);
    setR('sat', c.sat, `${c.sat}%`); setR('bright', c.bright, `${c.bright}%`);
    const press = (k, v) => { for (const b of $$(`[data-rb-${k}] button`, rbBox)) b.setAttribute('aria-pressed', String(b.dataset.value === v)); };
    press('dir', c.dir); press('col', c.colours); press('step', c.stepped ? 'stepped' : 'smooth');
    $('[data-rb-range]', rbBox).hidden = c.colours !== 'range';
    $('[data-rb-strip]', rbBox).style.setProperty('--rb-stops', C.rainbowStops(c, 9).join(','));
    $('[data-rb-line]', rbBox).textContent = `${RB_COL[c.colours][0].toUpperCase()}${RB_COL[c.colours].slice(1)}, ${RB_WAY[c.dir]}, one lap every ${C.RB_LAPS[c.level - 1]} seconds${c.stepped ? ', in eight steps' : ''}.${root.dataset.motion === 'full' ? '' : ' Motion is not full, so it holds its first colour.'}`;
  }
  function rbSave(patch, say) {
    const next = C.cleanRainbow(Object.assign({}, rb.cfg, patch));
    B.set({ rainbow: next });
    rb.cfg = next; 
    paintOwnAccent();
    if (say) toast(say);
  }
  if (rbBox) {
    const num = (k, field) => { const r = $(`[data-rb-${k}]`, rbBox); r.addEventListener('input', () => { rb.cfg = C.cleanRainbow(Object.assign({}, rb.cfg, { [field]: Number(r.value) })); paintRainbowBox(); if (root.dataset.accent === 'rainbow') rbRun(); }); r.addEventListener('change', () => rbSave({ [field]: Number(r.value) })); };
    num('level', 'level'); num('from', 'from'); num('to', 'to'); num('sat', 'sat'); num('bright', 'bright');
    const pick = (k, fn) => $(`[data-rb-${k}]`, rbBox).addEventListener('click', (e) => { const b = e.target.closest('button[data-value]'); if (b) rbSave(fn(b.dataset.value)); });
    pick('dir', (v) => ({ dir: v })); pick('col', (v) => ({ colours: v })); pick('step', (v) => ({ stepped: v === 'stepped' }));
    $('[data-rb-reset]', rbBox).addEventListener('click', () => { B.set({ rainbow: C.cleanRainbow(null) }); rb.cfg = C.cleanRainbow(null); paintOwnAccent(); toast('The rainbow is back to its first settings'); });
  }
  paintOwnAccent();

  // ---------------------------------------------------------------- the Settings page parts
  const parts = $('[data-parts]');
  function drawSettings() {
    if (!parts) return;
    for (const b of $$('[data-logo] button', parts)) b.setAttribute('aria-pressed', String(b.dataset.value === logo.kind));
    $('[data-logo-own]', parts).hidden = logo.kind !== 'own';
    const lp = $('[data-logo-preview]', parts); lp.className = `logo big l-${logo.kind}`; lp.style.backgroundImage = logo.kind === 'own' ? `url("${logo.img}")` : ''; lp.textContent = logo.kind === 'letters' ? 'BSG' : '';
    const place = (k) => { const n = k.split('|')[0].replace(/\.html$/, '').replace(/^index$/, 'Home').replace(/[-/]/g, ' '); return n.charAt(0).toUpperCase() + n.slice(1); };
    const ll = $('[data-looks-list]', parts);
    const L = Object.entries(looks.parts);
    ll.innerHTML = L.length ? L.map(([k, v]) => `<li><span class="lk-sw" style="background:${esc(v.look.fill || v.look.color || 'var(--field)')}"></span><span><b>${esc(v.name)}</b><span class="cap">On ${esc(place(k))} · ${Object.keys(v.look).map((f) => esc(C.LOOK[f].label.toLowerCase())).join(', ')}</span></span><button type="button" class="btn text" data-look-reset="${esc(k)}">${icon('reset', 's')}<span>Put it back</span></button></li>`).join('')
      : `<li class="cap">No part is restyled yet. Right-click any part of any page and choose Restyle.</li>`;
    $('[data-looks-all]', parts).hidden = !L.length;
    const kl = $('[data-locks-list]', parts);
    const K = Object.entries(locks.parts);
    kl.innerHTML = K.length ? K.map(([k, v]) => `<li>${icon('lock', 's')}<span><b>${esc(v.name)}</b><span class="cap">On ${esc(place(k))} · ${v.methods.map((m) => esc(C.KINDS[m.kind])).join(' + ')}</span></span><button type="button" class="btn text" data-lock-remove="${esc(k)}">${icon('unlock', 's')}<span>Unlock and remove</span></button></li>`).join('')
      : `<li class="cap">No part is locked. Right-click any part of any page and choose Lock.</li>`;
    const F = Object.entries(folds.parts);
    $('[data-folds-line]', parts).textContent = F.length ? `${F.length} panel${F.length === 1 ? ' is' : 's are'} folded: ${F.map(([, v]) => v.name.replace(/^[^:]+: /, '')).slice(0, 4).join(', ')}${F.length > 4 ? ' and more' : ''}.` : 'Nothing is folded.';
    $('[data-folds-all]', parts).hidden = !F.length;
    $('[data-folds-list]', parts).innerHTML = F.map(([k, v]) => `<li>${icon('min', 's')}<span><b>${esc(v.name.replace(/^[^:]+: /, ''))}</b><span class="cap">On ${esc(place(k))}</span></span><button type="button" class="btn text" data-fold-open="${esc(k)}">${icon('max', 's')}<span>Unfold</span></button></li>`).join('');
  }
  if (parts) {
    $('[data-shortcuts]', parts).innerHTML = C.SHORTCUTS.map((s) => `<li><span>${esc(s.label)}</span><span>${s.keys.map((k) => `<kbd>${esc(k)}</kbd>`).join('<span class="cap">or</span>')}</span></li>`).join('');
    parts.addEventListener('click', async (e) => {
      const lb = e.target.closest('[data-logo] button');
      if (lb) {
        if (lb.dataset.value === 'own' && !(logo.kind === 'own' || read(KEY.logo)?.img)) { $('[data-logo-file]', parts).click(); return; }
        logo = C.cleanLogo({ ...read(KEY.logo), kind: lb.dataset.value });
        write(KEY.logo, logo); paintLogo(); drawSettings();
        if (moving()) for (const l of $$('.logo')) { l.classList.remove('swapin'); void l.offsetWidth; l.classList.add('swapin'); }
        return;
      }
      if (e.target.closest('[data-logo-pick]')) { $('[data-logo-file]', parts).click(); return; }
      const lr = e.target.closest('[data-look-reset]');
      if (lr) { delete looks.parts[lr.dataset.lookReset]; saveLooks(); paintLooks(); drawSettings(); toast('That part looks as the website draws it again'); return; }
      if (e.target.closest('[data-looks-all]')) {
        confirmKeys({ ask: `<strong>Put back the look of all ${Object.keys(looks.parts).length} restyled parts?</strong> Every part looks as the website draws it again. History keeps the old looks, so they can be restored. Turn both keys, then slide all the way.`, slideLabel: 'Slide all the way to put back every look', armedLine: 'Both keys turned. Armed: slide all the way to put back every look.', doneLine: 'Putting back every look now.', keepLabel: 'Keep the looks', fire: () => { looks = { parts: {} }; saveLooks(); paintLooks(); drawSettings(); toast('Every restyled part looks as the website draws it again'); } });
        return;
      }
      const rm = e.target.closest('[data-lock-remove]');
      if (rm) { removeLock(rm.dataset.lockRemove); return; }
      const fo = e.target.closest('[data-fold-open]');
      if (fo) { const k = fo.dataset.foldOpen; const name = folds.parts[k]?.name || 'The panel'; const el = elOf(k); if (el) setFold(el, false); delete folds.parts[k]; saveFolds(); drawSettings(); toast(`${name.replace(/^[^:]+: /, '')} is unfolded`); return; }
      if (e.target.closest('[data-folds-all]')) { for (const k of Object.keys(folds.parts)) { const el = elOf(k); if (el) setFold(el, false); } folds = { parts: {} }; saveFolds(); drawSettings(); toast('Everything is unfolded'); }
    });
    $('[data-logo-file]', parts).addEventListener('change', async (e) => {
      const f = e.target.files?.[0]; e.target.value = '';
      if (!f) return;
      try { const img = await ownPicture(f); logo = C.cleanLogo({ kind: 'own', img }); if (logo.kind !== 'own') throw new Error('That picture is too large to keep, even made small. Try a simpler one.'); write(KEY.logo, logo); paintLogo(); drawSettings(); toast('Your picture is the logo now'); }
      catch (err) { toast(err.message, { kind: 'warn' }); }
    });
    addEventListener('bsg:history', () => { folds = C.cleanFolds(read(KEY.folds)); drawSettings(); });
    drawSettings();
  }
  // The accent row's own swatch opens the picker; Use it saves the colour for both themes.
  const ownBtn = $('[data-own-accent]');
  if (ownBtn) {
    const box = $('[data-own-box]');
    let chosen = '';
    let s0 = {}; try { s0 = JSON.parse(localStorage.getItem(SKEY) || '{}') || {}; } catch { /* defaults */ }
    const say = () => { const v = C.accentVars(chosen); if (!v) return; $('[data-own-line]', box).textContent = `${chosen.toUpperCase()}: ${C.format(C.parse(chosen), 'name')}. The dark theme uses ${v.dark.match(/--acc:(#\w+)/)[1].toUpperCase()}, the light theme ${v.light.match(/--acc:(#\w+)/)[1].toUpperCase()}.`; };
    const p = picker($('[data-own-picker]', box), s0.own?.hex || '#e91e63', (h) => { chosen = h.slice(0, 7); say(); });
    chosen = p.value().slice(0, 7);
    say();
    ownBtn.addEventListener('click', (e) => { e.stopPropagation(); box.hidden = !box.hidden; ownBtn.setAttribute('aria-expanded', String(!box.hidden)); if (!box.hidden) $('.cp-sv', box).focus(); });
    $('[data-own-use]', box).addEventListener('click', () => {
      const v = C.accentVars(chosen); if (!v) return;
      B.set({ accent: 'own', own: v });
      paintOwnAccent();
      box.hidden = true; ownBtn.setAttribute('aria-expanded', 'false');
      toast(`Your own accent colour is on: ${v.hex.toUpperCase()}`);
    });
    $('[data-own-cancel]', box).addEventListener('click', () => { box.hidden = true; ownBtn.setAttribute('aria-expanded', 'false'); ownBtn.focus(); });
  }

  // ---------------------------------------------------------------- the colour tool on the Tools page
  const tool = $('[data-tool="colour"]');
  if (tool) {
    const inp = $('[data-col-in]', tool); const list = $('[data-col-out]', tool); const msg = $('[data-col-msg]', tool); const big = $('[data-col-big]', tool);
    let current = '#1fa84f';
    const draw = (c) => {
      current = C.hex(c);
      big.style.setProperty('--c', current);
      list.innerHTML = C.FORMATS.map(([k, l]) => { const v = C.format(c, k); return `<li><span class="cap">${esc(l)}</span><code>${esc(v)}</code><button type="button" class="ibtn" data-col-copy="${esc(v.replace(/^≈ /, ''))}" aria-label="Copy ${esc(l)}" title="Copy">${icon('copy', 's')}</button></li>`; }).join('');
      const solid = { ...c, a: 1 };
      const w = C.contrast(solid, C.parse('#ffffff')); const b = C.contrast(solid, C.parse('#000000'));
      $('[data-col-contrast]', tool).innerHTML = [['white', w], ['black', b]].map(([n, r]) => `<span class="chip ${r >= 4.5 ? 'ok' : r >= 3 ? 'warn' : 'bad'}">${icon(r >= 4.5 ? 'check' : 'warn', 's')}${r.toFixed(2)} to 1 with ${n} text${r >= 7 ? ', AAA' : r >= 4.5 ? ', AA' : r >= 3 ? ', large text only' : ', too low'}</span>`).join('');
    };
    const pk = picker($('[data-col-picker]', tool), current, (h, c) => { inp.value = h; inp.setAttribute('aria-invalid', 'false'); msg.textContent = ''; draw(c); });
    inp.addEventListener('input', () => {
      const c = C.parse(inp.value);
      inp.setAttribute('aria-invalid', String(!c && Boolean(inp.value.trim())));
      msg.textContent = !inp.value.trim() ? '' : c ? (c.clipped ? 'This colour is outside what screens show (sRGB), so it is shown with less chroma.' : '') : 'Not a colour yet. Try #1fa84f, rgb(31 168 79), hsl(141 69% 39%), oklch(64% 0.17 149) or a name such as seagreen.';
      if (c) { pk.set(C.hex(c)); draw(c); }
    });
    tool.addEventListener('click', (e) => {
      const cp = e.target.closest('[data-col-copy]'); if (cp) copyText(cp.dataset.colCopy);
      if (e.target.closest('[data-col-accent]')) { const v = C.accentVars(current); B.set({ accent: 'own', own: v }); paintOwnAccent(); toast(`The website's accent colour is ${v.hex.toUpperCase()} now. Settings changes it back.`); }
    });
    inp.value = current;
    draw(C.parse(current));
  }

  // A cross-document snapshot cannot animate across two different viewport sizes.
  // Let navigation finish normally in that case. Surface every other transition failure.
  function watchNavigation(event) {
    event.viewTransition?.ready.catch((error) => {
      if (error.name !== 'InvalidStateError' || !/\bviewport size changed\b/i.test(error.message)) throw error;
    });
  }
  addEventListener('pageswap', watchNavigation);
  addEventListener('pagereveal', watchNavigation);

  // Article pages keep their own search, regex builder, full link list and empty state.
  // The Docs overview uses a section instead of an article and always keeps the full index.
  function wireArticleIndex(nav) {
    const compact = matchMedia('(max-width: 60rem)');
    const head = $('.head', nav);
    const input = $('input[type="search"]', head);
    const links = $$(':scope > [data-item], :scope > [data-empty]', nav);
    if (!input || !links.length) return;
    const list = document.createElement('div');
    list.className = 'article-links';
    list.id = 'guide-articles';
    list.append(...links);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn tone article-toggle';
    button.setAttribute('aria-controls', list.id);
    button.innerHTML = icon('list', 's') + '<span>All articles</span><span lang="zh-HK" data-no-words>全部文章</span>' + icon('chev', 's');
    nav.append(button, list);
    const show = (expanded) => {
      list.hidden = compact.matches && !expanded;
      button.hidden = !compact.matches;
      button.setAttribute('aria-expanded', String(!list.hidden));
    };
    button.addEventListener('click', () => show(list.hidden));
    input.addEventListener('focus', () => show(true));
    input.addEventListener('input', () => { show(true); list.scrollTop = 0; });
    nav.addEventListener('keydown', (e) => {
      if (!compact.matches || e.isComposing) return;
      if (e.key === 'Escape' && !list.hidden && !input.value && $('.rxhelp', nav)?.hidden) {
        e.preventDefault();
        show(false);
        button.focus({ preventScroll: true });
      } else if (e.key === 'ArrowDown' && (e.target === input || e.target === button)) {
        e.preventDefault();
        show(true);
        $('a[data-item]:not([hidden])', list)?.focus();
      }
    });
    const fit = () => show(list.contains(document.activeElement) || head.contains(document.activeElement));
    compact.addEventListener?.('change', fit);
    fit();
  }
  const index = $('.docs > nav.alist[data-noun="articles"]');
  if (index?.nextElementSibling?.matches('article.reader')) wireArticleIndex(index);

  // ---------------------------------------------------------------- page tabs
  // Every page opened on this website gets a tab, like a browser: pin it, drag it or move it
  // with Alt+Shift and an arrow key, put tabs in coloured groups that fold away, and dock the
  // strip to the top, bottom, left or right. The strip shows once two pages are open.
  const TKEY = 'bsg-tabs';
  const TPREV = 'bsg-tab-prev';
  const base = root.dataset.root || '';
  const GC = { green: '#1fa84f', violet: '#8b5cf6', teal: '#0aa6a6', red: '#e5484d', amber: '#e8a317', blue: '#3b82f6' };
  let T = C.cleanTabs(read(TKEY));
  const here = {
    t: PAGE === 'index.html' ? 'Home' : (document.title.split(' · ')[0] || PAGE).trim(),
    nav: (($('.rail .tab[aria-current]')?.getAttribute('href')) || '').replace(/^(\.\.\/)+/, ''),
  };
  let prevPage = '';
  try { prevPage = sessionStorage.getItem(TPREV) || ''; sessionStorage.setItem(TPREV, PAGE); } catch { /* private window */ }
  if (!/404/.test(document.title)) { T = C.visitTab(T, PAGE, here, Date.now(), prevPage); try { localStorage.setItem(TKEY, JSON.stringify(T)); } catch { /* full */ } }
  const saveTabs = (next, quiet = false) => { T = next; if (write(TKEY, T)) drawTabs(); if (!quiet) syncTabsSettings(); };
  const narrow = matchMedia('(max-width: 760px)');
  let strip = null;
  // Adjust only the strip's own scroll offset. offsetLeft/Top ignore the entrance
  // animation, and the positioned list is the offset parent even when docked.
  function revealPageTab(item) {
    const list = item?.parentElement;
    if (!list?.classList.contains('pt-list')) return;
    const vertical = strip.getAttribute('aria-orientation') === 'vertical';
    const start = vertical ? item.offsetTop : item.offsetLeft;
    const extent = vertical ? item.offsetHeight : item.offsetWidth;
    const size = vertical ? list.clientHeight : list.clientWidth;
    if (!size || !extent) return;
    const axis = vertical ? 'scrollTop' : 'scrollLeft';
    const offset = list[axis];
    if (start < offset || extent > size) list[axis] = start;
    else if (start + extent > offset + size) list[axis] = start + extent - size;
  }
  function fitPageTabs() {
    if (!strip) return;
    const focused = strip.contains(document.activeElement) && document.activeElement.closest('.pt, .pt-gh');
    revealPageTab(focused || $('.pt.is-here', strip));
  }
  const stripResize = typeof ResizeObserver === 'function' ? new ResizeObserver(fitPageTabs) : null;
  addEventListener('pageshow', fitPageTabs);
  addEventListener('resize', fitPageTabs);
  document.fonts?.ready.then(fitPageTabs);
  let tmenu = null;
  const groupOf = (id) => T.groups.find((g) => g.id === id);
  const navIcon = (nav) => { const a = nav && $$('.rail a.tab').find((x) => (x.getAttribute('href') || '').replace(/^(\.\.\/)+/, '') === nav); return a ? $('svg', a)?.outerHTML || icon('article') : icon('article'); };
  function placeStrip() {
    const dock = narrow.matches && (T.dock === 'left' || T.dock === 'right') ? 'top' : T.dock;
    strip.dataset.dock = dock;
    strip.setAttribute('aria-orientation', dock === 'left' || dock === 'right' ? 'vertical' : 'horizontal');
    const app = $('.app'); const col = $('.col'); const top = $('.top');
    if (!app || !col) return;
    if (dock === 'top') (top ? top.after(strip) : col.prepend(strip));
    else if (dock === 'bottom') col.append(strip);
    else if (dock === 'left') col.before(strip);
    else col.after(strip);
    fitPageTabs();
  }
  function drawTabs() {
    const show = T.on && T.tabs.length > 1 && !/404/.test(document.title);
    stripResize?.disconnect();
    if (!show) { strip?.remove(); strip = null; return; }
    const fresh = !strip;
    if (fresh) {
      strip = document.createElement('nav');
      strip.className = 'ptabs glass';
      strip.setAttribute('aria-label', 'Open pages');
      wireStrip(strip);
    }
    const old = strip.dataset.dock;
    let seenGroup = new Set();
    const items = [];
    for (const t of T.tabs) {
      const g = t.g ? groupOf(t.g) : null;
      if (g && !seenGroup.has(g.id)) {
        seenGroup.add(g.id);
        const n = T.tabs.filter((x) => x.g === g.id).length;
        items.push(`<li class="pt-gh" data-gid="${g.id}" style="--gc:${GC[g.c]}"><button type="button" class="pt-gb" aria-expanded="${!g.shut}" aria-label="${esc(g.name)}, a group of ${n} ${n === 1 ? 'tab' : 'tabs'}${g.shut ? ', folded' : ''}. Press to ${g.shut ? 'open' : 'fold'} it" title="${esc(g.name)}"><i class="pt-dot"></i><span data-no-words>${esc(g.name)}</span><b>${n}</b></button><button type="button" class="pt-more pt-gmore" aria-haspopup="menu" aria-label="Options for the group ${esc(g.name)}" title="Group options">${icon('dots', 's')}</button></li>`);
      }
      const cur = t.u === PAGE;
      const hide = g && g.shut && !cur;
      items.push(`<li class="pt${cur ? ' is-here' : ''}${t.pin ? ' is-pin' : ''}${g ? ' in-g' : ''}" data-u="${esc(t.u)}" draggable="true"${g ? ` data-g="${g.id}" style="--gc:${GC[g.c]}"` : ''}${hide ? ' hidden' : ''}>
        <a class="pt-a" href="${esc(base + t.u)}"${cur ? ' aria-current="page"' : ''} title="${esc(t.t)}${t.pin ? ' (pinned)' : ''}" aria-keyshortcuts="Alt+Shift+ArrowLeft Alt+Shift+ArrowRight Shift+F10">${navIcon(t.nav)}<span class="pt-t" data-no-words>${esc(t.t)}</span>${t.pin ? icon('pinned', 's pt-pinmark') : ''}</a>
        <button type="button" class="pt-more" aria-haspopup="menu" aria-label="Options for ${esc(t.t)}" title="Tab options">${icon('dots', 's')}</button>
        ${t.pin ? '' : `<button type="button" class="pt-x" aria-label="Close ${esc(t.t)}" title="Close">${icon('x', 's')}</button>`}</li>`);
    }
    strip.innerHTML = `<ol class="pt-list">${items.join('')}</ol><span class="pt-tools"><button type="button" class="pt-new" aria-label="Open another page in a tab" title="Open another page">${icon('plus', 's')}</button><button type="button" class="pt-more pt-smore" aria-haspopup="menu" aria-label="Page tab options: dock, close and turn off" title="Page tab options">${icon('tabs', 's')}</button></span>`;
    placeStrip();
    if (fresh || old !== strip.dataset.dock) { strip.classList.remove('pt-arrive'); void strip.offsetWidth; strip.classList.add('pt-arrive'); }
    for (const item of $$('.pt-list, .pt, .pt-gh', strip)) stripResize?.observe(item);
    fitPageTabs();
  }
  function shout(text, kind = 'ok', actions) { toast(text, { kind, actions, sound: false }); }
  function go(u) { location.href = base + u; }
  function closeList(list, label) {
    const before = T;
    const r = C.closeTabs(T, list, PAGE);
    saveTabs(r.rec);
    if (r.next) { go(r.next); return; }
    shout(label, 'info', [{ label: 'Undo', icon: 'undo', run: () => saveTabs(Object.assign({}, before)) }]);
  }
  function menuItems(kind, key) {
    if (kind === 'strip') {
      return [
        ...C.DOCKS.map((d) => ({ act: 'dock', v: d, ic: 'dock' + d, label: `Dock to the ${d}`, radio: T.dock === d })),
        { sep: true },
        { act: 'close-free', ic: 'closeall', label: 'Close every tab that is not pinned' },
        { act: 'off', ic: 'off', label: 'Turn page tabs off' },
        { act: 'settings', ic: 'gear', label: 'Page tab settings' },
      ];
    }
    if (kind === 'group') {
      const g = groupOf(key);
      return [
        { act: 'gfold', ic: g.shut ? 'max' : 'min', label: g.shut ? 'Open the group' : 'Fold the group' },
        { act: 'grename', ic: 'edit', label: 'Rename the group' },
        { swatches: true, gid: g.id, cur: g.c },
        { act: 'gungroup', ic: 'tabgroup', label: 'Ungroup its tabs' },
        { act: 'gclose', ic: 'closeall', label: 'Close the group and its tabs' },
      ];
    }
    const t = T.tabs.find((x) => x.u === key);
    const v = strip?.getAttribute('aria-orientation') === 'vertical';
    const i = T.tabs.indexOf(t);
    return [
      { act: t.pin ? 'unpin' : 'pin', ic: t.pin ? 'unpin' : 'pinned', label: t.pin ? 'Unpin the tab' : 'Pin the tab' },
      { act: 'left', ic: v ? 'up' : 'left', label: v ? 'Move up' : 'Move left', keys: 'Alt+Shift+' + (v ? '↑' : '←'), off: C.moveTab(T, t.u, -1) === T },
      { act: 'right', ic: v ? 'down' : 'right', label: v ? 'Move down' : 'Move right', keys: 'Alt+Shift+' + (v ? '↓' : '→'), off: C.moveTab(T, t.u, 1) === T },
      { sep: true },
      ...(t.pin ? [] : [{ act: 'gnew', ic: 'tabgroup', label: 'Add to a new group' }]),
      ...(t.pin ? [] : T.groups.filter((g) => g.id !== t.g).map((g) => ({ act: 'gadd', v: g.id, ic: 'tabgroup', label: `Add to ${g.name}`, dot: GC[g.c] }))),
      ...(t.g ? [{ act: 'gleave', ic: 'tab', label: 'Remove from the group' }] : []),
      { sep: true },
      ...(t.pin ? [] : [{ act: 'close', ic: 'x', label: 'Close the tab' }]),
      { act: 'close-others', ic: 'closeall', label: 'Close the other tabs', off: T.tabs.length < 2 || i < 0 },
    ];
  }
  function closeTabMenu(back = true) { if (!tmenu) return; const { m, from } = tmenu; tmenu = null; m.classList.add('out'); setTimeout(() => m.remove(), moving() ? 180 : 0); if (back && from?.isConnected) from.focus({ preventScroll: true }); }
  function openTabMenu(kind, key, from) {
    closeTabMenu(false);
    const m = document.createElement('div');
    m.className = 'ptmenu glass';
    m.setAttribute('role', 'menu');
    m.setAttribute('aria-label', kind === 'strip' ? 'Page tab options' : kind === 'group' ? 'Group options' : 'Tab options');
    m.innerHTML = menuItems(kind, key).map((it) => {
      if (it.sep) return '<hr>';
      if (it.swatches) return `<div class="pt-sw" role="group" aria-label="Group colour">${C.GROUP_COLORS.map((c) => `<button type="button" role="menuitemradio" aria-checked="${c === it.cur}" data-act="gcolor" data-v="${c}" style="--gc:${GC[c]}" aria-label="${c}" title="${c}">${icon('check', 's')}</button>`).join('')}</div>`;
      return `<button type="button" role="${it.radio !== undefined ? 'menuitemradio' : 'menuitem'}"${it.radio !== undefined ? ` aria-checked="${it.radio}"` : ''} data-act="${it.act}"${it.v ? ` data-v="${esc(it.v)}"` : ''}${it.off ? ' disabled' : ''}>${icon(it.ic, 's')}<span>${esc(it.label)}</span>${it.dot ? `<i class="pt-dot" style="--gc:${it.dot}"></i>` : ''}${it.keys ? `<kbd>${esc(it.keys)}</kbd>` : ''}</button>`;
    }).join('');
    document.body.append(m);
    const r = from.getBoundingClientRect();
    const w = m.offsetWidth; const h = m.offsetHeight;
    let x = Math.min(innerWidth - w - 8, Math.max(8, r.left));
    let y = r.bottom + 6;
    if (y + h > innerHeight - 8) y = Math.max(8, r.top - h - 6);
    m.style.left = `${x}px`; m.style.top = `${y}px`;
    tmenu = { m, from, kind, key };
    m.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || b.disabled) return;
      runTabAct(b.dataset.act, b.dataset.v, kind, key);
    });
    m.addEventListener('keydown', (e) => {
      const btns = $$('button:not([disabled])', m);
      const at = btns.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); closeTabMenu(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1; btns[(at + d + btns.length) % btns.length].focus(); }
      else if (e.key === 'Tab') { e.preventDefault(); closeTabMenu(); }
    });
    $('button:not([disabled])', m)?.focus({ preventScroll: true });
  }
  function focusTab(u, sel = '.pt-a') { requestAnimationFrame(() => strip && $(`[data-u="${CSS.escape(u)}"] ${sel}`, strip)?.focus({ preventScroll: true })); }
  function flash(u, cls) { requestAnimationFrame(() => { const li = strip && $(`[data-u="${CSS.escape(u)}"]`, strip); if (li) { li.classList.remove(cls); void li.offsetWidth; li.classList.add(cls); } }); }
  function runTabAct(act, v, kind, key) {
    closeTabMenu(false);
    if (act === 'dock') { saveTabs(Object.assign({}, T, { dock: v })); shout(`Page tabs are docked to the ${v} now.`); return; }
    if (act === 'close-free') { closeList(T.tabs.filter((t) => !t.pin && t.u !== PAGE).map((t) => t.u), 'Every tab that is not pinned is closed, except this page.'); return; }
    if (act === 'off') { const before = T; saveTabs(Object.assign({}, T, { on: false })); shout('Page tabs are off. Settings turns them back on.', 'info', [{ label: 'Undo', icon: 'undo', run: () => saveTabs(Object.assign({}, before, { on: true })) }]); return; }
    if (act === 'settings') { go('settings.html#tabs'); return; }
    if (kind === 'group') {
      const g = groupOf(key);
      if (!g) return;
      if (act === 'gfold') saveTabs(C.setGroup(T, g.id, { shut: !g.shut }));
      if (act === 'gcolor') { saveTabs(C.setGroup(T, g.id, { c: v })); }
      if (act === 'gungroup') { saveTabs(C.ungroupAll(T, g.id)); shout(`The group ${g.name} is gone; its tabs stay open.`); }
      if (act === 'gclose') closeList(T.tabs.filter((t) => t.g === g.id).map((t) => t.u), `The group ${g.name} and its tabs are closed.`);
      if (act === 'grename') renameGroup(g.id);
      return;
    }
    const t = T.tabs.find((x) => x.u === key);
    if (!t) return;
    if (act === 'pin' || act === 'unpin') { saveTabs(C.pinTab(T, t.u, act === 'pin')); flash(t.u, 'pt-pinned'); focusTab(t.u); }
    if (act === 'left' || act === 'right') { saveTabs(C.moveTab(T, t.u, act === 'left' ? -1 : 1)); flash(t.u, 'pt-moved'); focusTab(t.u); }
    if (act === 'gnew') { const r = C.groupTab(T, t.u, ''); saveTabs(r.rec); flash(t.u, 'pt-joined'); renameGroup(r.id, true); }
    if (act === 'gadd') { const r = C.groupTab(T, t.u, v); saveTabs(r.rec); flash(t.u, 'pt-joined'); focusTab(t.u); }
    if (act === 'gleave') { saveTabs(C.ungroupTab(T, t.u)); focusTab(t.u); }
    if (act === 'close') closeList([t.u], `${t.t} is closed.`);
    if (act === 'close-others') closeList(T.tabs.filter((x) => x.u !== t.u && !x.pin).map((x) => x.u), `The other tabs are closed. Pinned tabs stay.`);
  }
  // Renaming happens right on the group's label, in a small field: Enter keeps it, Escape keeps the old name.
  function renameGroup(id, fresh = false) {
    const li = strip && $(`[data-gid="${id}"]`, strip);
    const g = groupOf(id);
    if (!li || !g) return;
    const btn = $('.pt-gb', li);
    const f = document.createElement('input');
    f.className = 'pt-gname';
    f.maxLength = 24;
    f.value = g.name;
    f.setAttribute('aria-label', 'Group name');
    f.style.setProperty('--gc', GC[g.c]);
    btn.hidden = true;
    li.prepend(f);
    f.focus(); f.select();
    let done = false;
    const end = (keep) => { if (done) return; done = true; const name = f.value; if (keep && name.trim()) saveTabs(C.setGroup(T, id, { name })); else drawTabs(); if (fresh && keep) shout(`New group ${groupOf(id)?.name || name}. Drag tabs onto it, or use a tab's options.`); focusTab(T.tabs.find((t) => t.g === id)?.u || PAGE); };
    f.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); end(true); } if (e.key === 'Escape') { e.preventDefault(); end(false); } });
    f.addEventListener('blur', () => end(true));
  }
  let dragU = '';
  function wireStrip(s) {
    s.addEventListener('click', (e) => {
      const x = e.target.closest('.pt-x');
      if (x) { const li = x.closest('.pt'); const t = T.tabs.find((y) => y.u === li.dataset.u); li.classList.add('pt-leaving'); setTimeout(() => closeList([li.dataset.u], `${t?.t || 'The tab'} is closed.`), moving() ? 220 : 0); return; }
      const more = e.target.closest('.pt-more');
      if (more) { if (tmenu && tmenu.from === more) { closeTabMenu(); return; } const gh = more.closest('.pt-gh'); openTabMenu(more.classList.contains('pt-smore') ? 'strip' : gh ? 'group' : 'tab', gh ? gh.dataset.gid : more.closest('.pt')?.dataset.u, more); return; }
      const gb = e.target.closest('.pt-gb');
      if (gb) { const id = gb.closest('.pt-gh').dataset.gid; const g = groupOf(id); saveTabs(C.setGroup(T, id, { shut: !g.shut })); requestAnimationFrame(() => strip && $(`[data-gid="${id}"] .pt-gb`, strip)?.focus()); return; }
      if (e.target.closest('.pt-new')) { $('[data-open-palette]')?.click(); }
    });
    // right-click or Shift+F10 on a tab opens its options, not the page part menu
    s.addEventListener('contextmenu', (e) => {
      e.preventDefault(); e.stopPropagation();
      const li = e.target.closest('.pt, .pt-gh');
      const btn = li ? $('.pt-more', li) : $('.pt-smore', s);
      if (btn) openTabMenu(btn.classList.contains('pt-smore') ? 'strip' : li.classList.contains('pt-gh') ? 'group' : 'tab', li?.dataset.gid || li?.dataset.u, btn);
    });
    s.addEventListener('focusin', (e) => revealPageTab(e.target.closest('.pt, .pt-gh')));
    s.addEventListener('keydown', (e) => {
      if (e.target.matches('.pt-a, .pt-gb') && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        const links = $$('.pt:not([hidden]) .pt-a, .pt-gh .pt-gb:not([hidden])', s);
        const at = links.indexOf(e.target);
        const vertical = s.getAttribute('aria-orientation') === 'vertical';
        const forward = vertical ? 'ArrowDown' : 'ArrowRight';
        const back = vertical ? 'ArrowUp' : 'ArrowLeft';
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? links.length - 1
          : e.key === forward ? (at + 1) % links.length : e.key === back ? (at + links.length - 1) % links.length : -1;
        if (next >= 0) {
          e.preventDefault();
          links[next].focus({ preventScroll: true });
          return;
        }
      }
      const li = e.target.closest('.pt');
      if (!li) return;
      if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') { e.preventDefault(); openTabMenu('tab', li.dataset.u, $('.pt-more', li)); return; }
      if (e.altKey && e.shiftKey && /^Arrow(Left|Right|Up|Down)$/.test(e.key)) {
        e.preventDefault();
        const d = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
        const next = C.moveTab(T, li.dataset.u, d);
        if (next === T) { li.classList.remove('pt-bump'); void li.offsetWidth; li.classList.add('pt-bump'); return; }
        saveTabs(next); flash(li.dataset.u, 'pt-moved'); focusTab(li.dataset.u);
      }
    });
    s.addEventListener('dragstart', (e) => {
      const li = e.target.closest?.('.pt');
      if (!li) return;
      dragU = li.dataset.u;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', base + dragU);
      requestAnimationFrame(() => li.classList.add('pt-drag'));
      s.classList.add('pt-dragging');
    });
    const clearMarks = () => $$('.pt-before, .pt-after, .pt-into', s).forEach((x) => x.classList.remove('pt-before', 'pt-after', 'pt-into'));
    s.addEventListener('dragover', (e) => {
      if (!dragU) return;
      const li = e.target.closest('.pt, .pt-gh');
      if (!li) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      clearMarks();
      if (li.classList.contains('pt-gh')) { li.classList.add('pt-into'); return; }
      const r = li.getBoundingClientRect();
      const vert = s.getAttribute('aria-orientation') === 'vertical';
      const after = vert ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2;
      li.classList.add(after ? 'pt-after' : 'pt-before');
    });
    s.addEventListener('dragleave', (e) => { if (!s.contains(e.relatedTarget)) clearMarks(); });
    s.addEventListener('drop', (e) => {
      if (!dragU) return;
      e.preventDefault();
      const li = e.target.closest('.pt, .pt-gh');
      const u = dragU;
      let next = T;
      if (li?.classList.contains('pt-gh')) next = C.groupTab(T, u, li.dataset.gid).rec;
      else if (li && li.dataset.u !== u) next = C.dropTab(T, u, li.dataset.u, li.classList.contains('pt-after'));
      clearMarks();
      if (next !== T) { saveTabs(next); flash(u, 'pt-moved'); }
    });
    s.addEventListener('dragend', () => { dragU = ''; s.classList.remove('pt-dragging'); $$('.pt-drag', s).forEach((x) => x.classList.remove('pt-drag')); clearMarks(); });
  }
  document.addEventListener('pointerdown', (e) => { if (tmenu && !tmenu.m.contains(e.target) && !tmenu.from.contains(e.target)) closeTabMenu(false); });
  addEventListener('resize', () => closeTabMenu(false));
  narrow.addEventListener?.('change', () => strip && placeStrip());
  addEventListener('storage', (e) => { if (e.key === TKEY) { T = C.cleanTabs(read(TKEY)); drawTabs(); syncTabsSettings(); } });
  // The Settings page: on or off, where it docks, and closing what is not pinned.
  function syncTabsSettings() {
    const sw = $('[data-ptabs-on]');
    if (!sw) return;
    sw.setAttribute('aria-checked', String(T.on));
    for (const b of $$('[data-ptabs-dock] button')) b.setAttribute('aria-pressed', String(b.dataset.value === T.dock));
    const pins = T.tabs.filter((t) => t.pin).length;
    const st = $('[data-ptabs-state]');
    if (st) st.textContent = !T.on ? 'Off. Pages open one at a time.' : `${T.tabs.length} ${T.tabs.length === 1 ? 'tab' : 'tabs'} open${pins ? `, ${pins} pinned` : ''}${T.groups.length ? `, ${T.groups.length} ${T.groups.length === 1 ? 'group' : 'groups'}` : ''}, docked to the ${T.dock}.${T.tabs.length < 2 ? ' The strip shows once a second page is open.' : ''}`;
    const free = $('[data-ptabs-close]');
    if (free) free.disabled = !T.tabs.some((t) => !t.pin && t.u !== PAGE);
  }
  $('[data-ptabs-on]')?.addEventListener('click', () => { saveTabs(Object.assign({}, T, { on: !T.on })); shout(T.on ? 'Page tabs are on.' : 'Page tabs are off. Pages open one at a time.'); });
  $('[data-ptabs-dock]')?.addEventListener('click', (e) => { const b = e.target.closest('[data-value]'); if (b) runTabAct('dock', b.dataset.value, 'strip', ''); });
  $('[data-ptabs-close]')?.addEventListener('click', () => runTabAct('close-free', '', 'strip', ''));
  drawTabs();
  syncTabsSettings();

  // The top bar gets its own glass once the page scrolls under it, so rows never show through the search pill.
  const top = $('.top');
  if (top) { const stuck = () => top.classList.toggle('stuck', scrollY > 8); addEventListener('scroll', stuck, { passive: true }); stuck(); }

  window.BSG_CONTROLS = Object.freeze({ builder, openMenu, editLook, newLock, picker, explain, keyOf, page: PAGE, tabs: () => JSON.parse(JSON.stringify(T)) });
})();
