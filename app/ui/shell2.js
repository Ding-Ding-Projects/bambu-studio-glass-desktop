// The wide window's one way to move around: the left rail holds the workspaces, then the
// pages you opened most recently, then All tools, Problems, Preferences and Help. Project
// tabs sit in the title bar. Nothing is taken away: the page tab strip still works, it shows
// whenever pages are split or floating, the right-click tab menu opens from each rail row,
// and "Show page tabs" brings the strip back for good.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  if (!ui || !Kit || !ui.workspaceTabs) return;
  const { el, icon } = Kit;
  const t = window.BsgTabText || ((en) => en);
  const $ = (id) => document.getElementById(id);
  const body = document.body;
  const WORKSPACES = new Set(['home', 'discover', 'prepare', 'preview', 'device', 'farm', 'project', 'calib']);
  // Problems, Preferences and Help have their own rows at the foot of the rail.
  const BOTTOM = new Set(['problems', 'preferences', 'help']);
  const SHOWN = 5;
  const recentKey = 'glass.rail.recent.v1';
  const stripKey = 'glass.rail.pagetabs.v1';
  const wide = window.matchMedia('(min-width: 1101px)');

  // ---------- The rail: a wrapper around the workspace tabs ----------
  const nav = document.querySelector('.g-body > nav.g-rail');
  if (!nav) return;
  const rail = el('div', { class: 'g-glass g-rail g-rail2', 'data-g': 'rail' });
  nav.before(rail);
  nav.classList.remove('g-glass', 'g-rail');
  nav.classList.add('g-rail-tabs');
  nav.removeAttribute('data-g');
  const heading = (text, id) => el('h2', { class: 'g-rail-h', id, text });
  const plus = $('tab-plus');
  const foot = $('engine-version');
  const spacer = nav.querySelector(':scope > .g-spacer');
  const pagesList = el('div', { class: 'g-rail-pages', role: 'list', 'aria-labelledby': 'rail-pages-h' });
  const pagesBox = el('section', { class: 'g-rail-sec', 'aria-labelledby': 'rail-pages-h' }, heading(t('Open pages', '已開啟嘅頁面'), 'rail-pages-h'), pagesList);
  const bottom = el('div', { class: 'g-rail-bottom' });
  rail.append(heading(t('Workspaces', '工作區'), 'rail-ws-h'), nav, pagesBox, el('span', { class: 'g-rail-fill' }), bottom);
  nav.setAttribute('aria-labelledby', 'rail-ws-h');
  nav.removeAttribute('aria-label');

  // A rail row that runs something else: same look as a workspace, but not a tab.
  function row(id, glyph, label, run, badgeFrom) {
    const b = el('button', { type: 'button', class: 'g-rail-row', id }, icon(glyph, 18), el('span', { class: 'g-rail-label', text: label }));
    b.addEventListener('click', run);
    if (badgeFrom) {
      const badge = el('span', { class: 'g-badge', hidden: true });
      b.append(badge);
      const copy = () => { badge.hidden = badgeFrom.hidden; badge.textContent = badgeFrom.textContent; };
      new MutationObserver(copy).observe(badgeFrom, { attributes: true, childList: true, characterData: true, subtree: true });
      copy();
    }
    return b;
  }
  // All tools is the New tab catalogue: every page and every action, searchable.
  if (plus) {
    plus.classList.add('g-rail-row');
    plus.replaceChildren(icon('grid', 18), el('span', { class: 'g-rail-label', text: t('All tools', '所有工具') }));
    plus.setAttribute('aria-label', t('All tools, new tab', '所有工具，新增分頁'));
    bottom.append(plus);
  }
  const problems = row('rail-problems', 'shield', t('Problems', '問題'), () => $('btn-problems').click(), $('problem-count'));
  const prefsRow = row('rail-preferences', 'gear', t('Preferences', '偏好設定'), () => ui.showWorkspace('preferences'));
  const helpRow = row('rail-help', 'info', t('Help', '說明'), () => ui.showWorkspace('help'));
  bottom.append(problems, prefsRow, helpRow);
  const lightFoot = () => {
    for (const [b, ws] of [[problems, 'problems'], [prefsRow, 'preferences'], [helpRow, 'help']]) b.setAttribute('aria-current', String(body.dataset.ws === ws ? 'page' : false));
  };
  new MutationObserver(lightFoot).observe(body, { attributes: true, attributeFilter: ['data-ws'] });
  lightFoot();
  if (foot) bottom.append(foot);
  spacer?.remove();

  // ---------- Open pages: the most recent first ----------
  let recent = [];
  try { recent = JSON.parse(localStorage.getItem(recentKey)) || []; } catch { recent = []; }
  if (!Array.isArray(recent)) recent = [];
  const dock = () => ui.workspaceTabs.dock;
  function remember(id) {
    if (!id || WORKSPACES.has(id) || BOTTOM.has(id)) return;
    recent = [id, ...recent.filter((x) => x !== id)].slice(0, 40);
    try { localStorage.setItem(recentKey, JSON.stringify(recent)); } catch { /* Keep it for this session. */ }
  }
  function openExtras() {
    const panels = dock().api.panels.filter((p) => !WORKSPACES.has(p.id) && !BOTTOM.has(p.id));
    const at = (p) => { const i = recent.indexOf(p.id); return i < 0 ? 999 : i; };
    return panels.sort((a, b) => at(a) - at(b));
  }
  const ICON = { process: 'tune', melodies: 'music', melody: 'edit', problems: 'shield', preferences: 'gear', help: 'info' };
  const pageIcon = (id) => ICON[id] || ui.workspaceTabs.glyph?.(id) || 'folder';
  // The tab strip's own menu (pin, lock, group, float, move to an edge…) from a rail row.
  function tabMenu(id, event) {
    const tab = document.querySelector(`#workspace-tabs .dv-tab[data-tab-panel-id="${CSS.escape(id)}"]`)
      || [...document.querySelectorAll('#workspace-tabs .dv-tab')].find((n) => n.textContent.includes(dock().api.getPanel(id)?.title || '\u0000'));
    if (!tab) return false;
    event.preventDefault();
    tab.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: event.clientX, clientY: event.clientY }));
    return true;
  }
  let expanded = false;
  function draw() {
    const all = openExtras();
    const active = dock().api.activePanel?.id;
    const shown = expanded ? all : all.slice(0, SHOWN);
    if (!expanded && active && !WORKSPACES.has(active) && !BOTTOM.has(active) && !shown.some((p) => p.id === active)) shown[shown.length - 1] = dock().api.getPanel(active);
    pagesBox.hidden = !all.length;
    const rows = shown.filter(Boolean).map((p) => {
      const open = el('button', { type: 'button', class: 'g-rail-row g-rail-page', 'aria-current': p.id === active ? 'page' : 'false',
        'data-page': p.id, onclick: () => ui.showWorkspace(p.id), oncontextmenu: (e) => tabMenu(p.id, e) },
      icon(pageIcon(p.id), 18), el('span', { class: 'g-rail-label', text: p.title }));
      const locked = dock().locks?.isLocked(p.id);
      const close = el('button', { type: 'button', class: 'g-rail-x', title: t('Close ', '關閉 ') + p.title, 'aria-label': t('Close ', '關閉 ') + p.title,
        disabled: !!locked, onclick: (e) => { e.stopPropagation(); if (!dock().locks?.isLocked(p.id)) p.api.close(); } }, icon('x', 14));
      return el('div', { class: 'g-rail-pagerow', role: 'listitem' }, open, close);
    });
    if (all.length > SHOWN) {
      const more = el('button', { type: 'button', class: 'g-rail-row g-rail-more', 'aria-expanded': String(expanded),
        onclick: () => { expanded = !expanded; draw(); } }, icon('chev', 16),
      el('span', { class: 'g-rail-label', text: expanded ? t('Show fewer', '顯示較少') : t(`${all.length - SHOWN} more open`, `另外 ${all.length - SHOWN} 個`) }));
      rows.push(el('div', { role: 'listitem' }, more));
    }
    pagesList.replaceChildren(...rows);
    // A split or floating layout needs each pane's own tab strip.
    const api = dock().api;
    const split = api.groups.length > 1 || (api.floatingGroups?.length || 0) > 0;
    if (split) body.dataset.paneSplit = ''; else delete body.dataset.paneSplit;
  }
  let pending = false;
  const redraw = () => { if (pending) return; pending = true; queueMicrotask(() => { pending = false; draw(); }); };
  let bound = null;
  function bind() {
    const api = dock().api;
    if (bound === api) return;
    bound = api;
    api.onDidActivePanelChange(({ panel }) => { remember(panel?.id); redraw(); });
    api.onDidAddPanel(redraw);
    api.onDidRemovePanel(redraw);
    api.onDidAddGroup?.(redraw);
    api.onDidRemoveGroup?.(redraw);
    api.onDidLayoutChange?.(redraw);
    remember(api.activePanel?.id);
    draw();
  }
  bind();
  // A language change rebuilds the dock; titles change with it.
  ui.onPrefs?.(() => queueMicrotask(() => { bind(); draw(); }));

  // ---------- Page tabs: hidden by default on a wide window, never removed ----------
  const stripOn = () => { try { return localStorage.getItem(stripKey) === 'on'; } catch { return false; } };
  function applyStrip() { if (stripOn()) body.dataset.pageTabs = ''; else delete body.dataset.pageTabs; }
  applyStrip();
  ui.addCommand?.({ label: () => stripOn() ? t('Hide page tabs above pages', '隱藏頁面上方嘅分頁') : t('Show page tabs above pages', '喺頁面上方顯示分頁'),
    run: () => { try { localStorage.setItem(stripKey, stripOn() ? 'off' : 'on'); } catch { /* optional */ } applyStrip(); } });

  // ---------- Title bar: project tabs beside the logo ----------
  const bar = $('titlebar');
  const strip = document.querySelector('.g-project-strip');
  const home = strip ? { parent: strip.parentElement, next: strip.nextSibling } : null;
  function placeStrip() {
    if (!strip || !home) return;
    if (wide.matches) {
      if (strip.parentElement !== bar) $('project-name').after(strip);
      body.dataset.shell2 = '';
    } else {
      if (strip.parentElement === bar) home.parent.insertBefore(strip, home.next && home.next.parentElement === home.parent ? home.next : home.parent.firstChild);
      delete body.dataset.shell2;
    }
  }
  placeStrip();
  wide.addEventListener('change', placeStrip);
  const palette = $('btn-palette');
  const words = palette?.querySelector('.g-palette-text');
  if (words) words.textContent = t('Search pages, settings and commands', '搜尋頁面、設定同指令');
  if (palette) palette.setAttribute('aria-label', t('Search pages, settings and commands', '搜尋頁面、設定同指令'));

  ui.rail = { redraw: draw, recent: () => recent.slice() };
})();
