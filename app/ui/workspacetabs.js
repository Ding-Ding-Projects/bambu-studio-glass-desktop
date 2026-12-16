// One live panel per destination. Closing a tab parks its existing form and event handlers.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const dv = window['dockview-core'];
  const { el, icon, dialog } = window.Kit;
  const byId = (id) => document.getElementById(id);
  const extra = ['process', 'inkmap', 'melodies', 'melody', 'problems', 'preferences', 'help', 'tools', 'types', 'convert', 'notes', 'colour', 'gcode', 'prints', 'editor', 'logo', 'storage', 'locks', 'authenticator', 'tickets', 'draw', 'dimsum', 'vdisks', 'extensions', 'testvm', 'installer', 'llm', 'webapp', 'mc', 'mcvisitor', 'mcworld', 'api', 'forge', 'wordlock', 'hub', 'alarms', 'tidbyt', 'signing', 'runners', 'sealed', 'mirror', 'records', 'board', 'notices'];
  const names = {
    home: 'Home', discover: 'Discover', prepare: 'Prepare', preview: 'Preview', device: 'Device', farm: 'Multi-device', project: 'Project', calib: 'Calibration',
  };
  const cantonese = {
    home: '主頁', discover: '探索', prepare: '準備', preview: '預覽', device: '裝置', farm: '多部裝置', project: '專案', calib: '校準',
    process: '工序設定', inkmap: '墨水地圖', melodies: '旋律', melody: '編寫旋律', problems: '問題', preferences: '偏好設定', help: '說明及更新',
    tools: 'Base64 工具', types: '類型及 JSON 編輯器', convert: '轉換檔案', notes: '專案筆記', colour: '揀顏色', gcode: '機器 G-code', prints: '列印記錄', editor: '用你嘅編輯器開', logo: '換標誌', storage: '資料位置', locks: '上鎖', authenticator: '驗證器', tickets: '支援票', draw: '喺相上畫', dimsum: '點心驚喜', vdisks: '虛擬磁碟', extensions: '擴充功能', testvm: '測試機', installer: '安裝程式工作室', llm: '本地模型', webapp: '網頁應用程式工作室', mc: '遊戲伺服器', mcvisitor: '訪客批准', mcworld: '世界產生器', api: 'API 測試台', forge: '發佈設定檔', wordlock: '上鎖字詞', hub: 'Discord 狀態', alarms: '警報訊息', tidbyt: 'Tidbyt 狀態畫面', signing: '需要先簽名', runners: '揀建置機', sealed: '加密建置', mirror: '指示鏡像', records: '討論記錄', board: '專案看板', notices: '通知',
  };
  function translate(en, yue) {
    const lang = window.bsgUi.look().language;
    return lang === 'yue' ? yue : lang === 'both' ? en + ' · ' + yue : en;
  }
  window.BsgTabText = translate;
  const t = translate;
  const locale = () => ({ yue: 'yue', both: 'en-yue' }[window.bsgUi.look().language] || 'en');

  async function choose(title, items) {
    let observer;
    const picked = await dialog({ title, body: (done, box) => {
      box.classList.add('g-tab-catalogue');
      const list = Kit.choiceList({ label: title, role: 'menu', items, onPick: done });
      list.search.input.setAttribute('data-autofocus', '');
      list.search.input.placeholder = t('Find a tab or action', '搜尋分頁或操作');
      const decorate = () => {
        const rows = list.el.querySelectorAll('.g-opt');
        const match = list.search.matcher();
        const shown = items.filter((item) => match.test(item.label));
        rows.forEach((row, i) => { if (!row.querySelector('svg')) row.prepend(icon(shown[i]?.icon || 'chev', 17)); });
      };
      decorate();
      observer = new MutationObserver(decorate);
      observer.observe(list.el.querySelector('.g-opts'), { childList: true });
      return list.el;
    }, actions: [{ label: t('Cancel', '取消'), value: null }] });
    observer?.disconnect();
    if (picked?.run) await picked.run();
  }

  // Dockview counts every partially visible tab in its overflow menu. Preserve the measured
  // widths and the roving focus targets, but paint only whole tabs between the strip edges.
  window.BsgTabStrip = function (host, { overflow, close }) {
    const tracked = new Set();
    const resize = new ResizeObserver(() => measure(true));
    const stripSelector = '.dv-tabs-container';
    const overflowSelector = '.dv-tabs-overflow-dropdown-root';
    function measure(reveal = false) {
      for (const strip of host.querySelectorAll(stripSelector)) {
        const vertical = strip.classList.contains('dv-tabs-container-vertical');
        const edge = strip.getBoundingClientRect();
        if (!edge.width || !edge.height) continue;
        const min = vertical ? 'top' : 'left', max = vertical ? 'bottom' : 'right';
        const axis = vertical ? 'scrollTop' : 'scrollLeft';
        const children = [...strip.children].filter((node) => node.matches('.dv-tab, .dv-tab-group-chip'));
        // A horizontal strip is only as wide as its tabs, so measuring the strip alone feeds back:
        // one tab caught narrow while it animates in caps every tab at that width for good.
        // Measure the room the tab row has instead: its bar, less the buttons beside the strip.
        let space = edge.width;
        const bar = vertical ? null : strip.closest('.dv-tabs-and-actions-container');
        if (bar) {
          const beside = [...bar.children].filter((node) => !node.contains(strip) && !node.matches('.dv-void-container'))
            .reduce((n, node) => n + node.getBoundingClientRect().width, 0);
          const wide = Math.min(bar.getBoundingClientRect().width, host.getBoundingClientRect().width || Infinity);
          space = Math.max(edge.width, wide - beside);
        }
        // Leave two CSS pixels for rounding the scroll position at fractional scales.
        const limit = Math.max(1, Math.floor(space) - 2) + 'px';
        strip.toggleAttribute('data-small-strip', space < 200);
        if (strip.style.getPropertyValue('--g-strip-width') !== limit) strip.style.setProperty('--g-strip-width', limit);
        const pinned = children.filter((node) => node.classList.contains('dv-material-sticky-tab'));
        const sticky = vertical ? 0 : pinned.reduce((n, item) => n + item.getBoundingClientRect().width, 0);
        // When pins occupy the strip, let the entire row scroll so another tab can still open.
        const active = children.find((node) => node.contains(document.activeElement)) ||
          children.find((node) => node.classList.contains('dv-active-tab'));
        const room = active && !pinned.includes(active) ? active.getBoundingClientRect().width : 0;
        const canStick = !vertical && sticky < edge.width * 0.55 && sticky + room <= edge.width;
        strip.toggleAttribute('data-scroll-pins', !canStick);
        const start = (node) => edge[min] + (canStick && !pinned.includes(node) ? sticky : 0);
        if (reveal) {
          const selected = active;
          if (selected) {
            const rect = selected.getBoundingClientRect();
            if (rect.width && rect.height && (rect[min] < start(selected) || rect[max] > edge[max])) {
              const delta = rect[min] < start(selected) ? Math.floor(rect[min] - start(selected)) : Math.ceil(rect[max] - edge[max]);
              strip[axis] += delta;
              strip.dispatchEvent(new Event('scroll'));
            }
          }
        }
        const cuts = children.map((node) => {
          const rect = node.getBoundingClientRect();
          const tolerance = node === active ? 1.5 : 0.5;
          return rect[min] < start(node) - tolerance || rect[max] > edge[max] + tolerance;
        });
        children.forEach((node, i) => node.toggleAttribute('data-overflow-only', cuts[i]));
      }
    }
    function refresh() {
      const next = new Set(host.querySelectorAll('.dv-tabs-container, .dv-tabs-container > .dv-tab, .dv-tab-group-chip'));
      for (const node of tracked) if (!next.has(node)) { resize.unobserve(node); tracked.delete(node); }
      for (const node of next) if (!tracked.has(node)) { resize.observe(node); tracked.add(node); }
      for (const button of host.querySelectorAll(overflowSelector)) {
        button.tabIndex = 0;
        button.setAttribute('role', 'button');
        button.setAttribute('aria-haspopup', 'dialog');
        const label = t('More tabs', '更多分頁') + ' · ' + button.textContent;
        if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
      }
      measure(true);
    }
    let scheduled = false;
    const schedule = () => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => { scheduled = false; refresh(); });
    };
    // Ignore page mutations and the overflow counter's text changes. Neither should pull a
    // manually scrolled strip back to the active tab.
    const watch = new MutationObserver((changes) => {
      if (changes.some(({ target, addedNodes, removedNodes }) => target.closest?.(stripSelector)
        || [...addedNodes, ...removedNodes].some((n) => n.nodeType === 1 &&
          (n.matches(overflowSelector) || n.matches(stripSelector) || n.querySelector(stripSelector))))) schedule();
    });
    watch.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-selected', 'aria-orientation'] });
    host.addEventListener('scroll', (e) => { if (e.target.matches?.(stripSelector)) measure(); }, true);
    host.addEventListener('focusin', (e) => { if (e.target.closest(stripSelector)) measure(true); });
    function showOverflow(e) {
      const button = e.target.closest(overflowSelector);
      if (!button) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      button.focus({ preventScroll: true });
      const header = button.closest('.dv-tabs-and-actions-container');
      const tabs = [...header.querySelectorAll('.dv-tabs-container > .dv-tab')];
      const hidden = tabs.filter((tab) => tab.hasAttribute('data-overflow-only') || tab.classList.contains('dv-tab--group-collapsed'));
      overflow((hidden.length ? hidden : tabs).map((tab) => tab.dataset.tabPanelId));
    }
    host.addEventListener('click', showOverflow, true);
    host.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') showOverflow(e);
      if (!['Delete', 'Backspace'].includes(e.key) || !e.target.matches('.dv-tab')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close(e.target.dataset.tabPanelId);
    }, true);
    refresh();
  };

  // Compact mode snapshots the wider layout before the material controller returns.
  // Keep the saved copy and every newly restored panel in the current language. Titles
  // are derived from destination IDs, never from previously rendered labels.
  window.BsgTabStrip.bindTitles = (dock, title) => {
    const refresh = () => {
      const wide = dock.compact?.wideLayout?.panels;
      for (const panel of dock.api.panels) {
        const label = title(panel.id);
        if (panel.title !== label) panel.api.setTitle(label);
        if (wide?.[panel.id]) wide[panel.id].title = label;
      }
    };
    dock.api.onDidLayoutFromJSON(refresh);
    refresh();
  };

  window.BsgTabStrip.restoreMembership = (api, saved, sections, add) => {
    if (!Array.isArray(saved?.open)) return;
    const open = saved.open.filter((id) => sections.has(id));
    if (!open.length) return;
    for (const id of open) if (!api.getPanel(id)) add(api, id);
    for (const p of [...api.panels]) if (!open.includes(p.id)) p.api.close();
    if (open.includes(saved.active)) api.getPanel(saved.active)?.api.setActive();
  };

  // Restoring a collapsed named group can make dockview pick an adjacent panel.
  // Select the saved view in each pane after those groups exist, focusing the last pane last.
  window.BsgTabStrip.restoreSelection = (api, layout) => {
    if (!layout?.grid?.root) return;
    const views = new Map();
    const pending = [layout.grid.root];
    while (pending.length) {
      const node = pending.pop();
      if (node?.type === 'branch' && Array.isArray(node.data)) {
        for (const child of node.data) pending.push(child);
      } else if (node?.type === 'leaf' && node.data?.activeView) views.set(node.data.id, node.data.activeView);
    }
    if (Array.isArray(layout.floatingGroups)) for (const item of layout.floatingGroups) {
      if (item?.data?.activeView) views.set(item.data.id, item.data.activeView);
    }
    const focusedId = views.get(layout.activeGroup);
    const focus = (focusedId && api.getPanel(focusedId)) || api.activePanel;
    let changed = false;
    for (const group of api.groups) {
      const id = views.get(group.id);
      if (!id || group.activePanel?.id === id) continue;
      const panel = group.panels.find((p) => p.id === id);
      if (panel) { panel.api.setActive(); changed = true; }
    }
    if (changed && focus && api.activePanel !== focus) focus.api.setActive();
  };

  window.BsgWorkspaceTabs = function ({ ui, ids, pages, commands, showWorkspace }) {
    const main = document.querySelector('.g-main');
    const parking = el('div', { hidden: true });
    const host = el('div', { id: 'workspace-tabs', class: 'g-workspace-tabs' });
    const sections = new Map(ids.map((id) => [id, byId('ws-' + id)]));
    main.append(parking, host);
    for (const section of sections.values()) { section.hidden = true; parking.append(section); }
    const title = (id) => t(names[id] || pages[extra.indexOf(id)].label, cantonese[id]);
    const glyph = (id) => id === 'discover' ? 'globe' : pages[extra.indexOf(id)]?.icon || byId('tab-' + id)?.querySelector('[data-icon]')?.dataset.icon || 'folder';
    let dock, navigating = false;
    const knownKey = 'glass.workspace.known.v1';
    const add = (api, id) => api.addPanel({ id, component: id, title: title(id), renderer: 'always', inactive: !!api.panels.length });
    const groupFor = (api, panel) => api.getTabGroupForPanel({ groupId: panel.group.id, panelId: panel.id });

    function component({ name }) {
      const page = sections.get(name);
      if (!page) throw new Error('Unknown workspace');
      const element = el('div', { class: 'g-workspace-panel' });
      let subscription;
      return {
        element,
        init({ api }) {
          element.append(page);
          // The page head from the design boards, shown on wide windows above the page.
          {
            const head = page.bsgHead || (page.bsgHead = window.BsgPageHead && window.BsgPageHead.make(name, page));
            if (head) { element.prepend(head); element.classList.add('has-phd'); }
          }
          page.hidden = !api.isVisible;
          subscription = api.onDidVisibilityChange(({ isVisible }) => { page.hidden = !isVisible; });
        },
        dispose() {
          subscription?.dispose();
          if (page.parentElement === element) { page.hidden = true; parking.append(page); }
        },
      };
    }

    function openEvery() {
      const api = dock.api;
      const active = api.activePanel;
      for (const id of ids) if (!api.getPanel(id)) add(api, id);
      active?.api.setActive();
      dock.layouts.save();
    }
    function activate(id) {
      const api = dock.api;
      navigating = true;
      try {
        const panel = api.getPanel(id) || add(api, id);
        if (!panel.api.isActive) panel.api.setActive();
        sections.get(id).hidden = false;
      } finally { navigating = false; }
    }
    const listGroups = () => dock.api.groups.flatMap((g) => dock.api.getTabGroups({ groupId: g.id }).map((group) => ({ group, g })));
    function openItems(panels) {
      return panels.map((p) => {
        const group = groupFor(dock.api, p);
        const detail = [group?.label, dock.pins.isPinned(p.id) && t('Pinned', '已釘選'), dock.locks.isLocked(p.id) && t('Locked', '已鎖定')].filter(Boolean);
        return { icon: glyph(p.id), label: [title(p.id), ...detail].join(' · '), run: () => showWorkspace(p.id) };
      });
    }
    function searchGroups() {
      return choose(t('Find tab groups', '搜尋分頁群組'), listGroups().map(({ group }) => ({
        label: group.label + ' (' + group.size + ')', icon: 'folder',
        run: () => choose(group.label, openItems(group.panelIds.map((id) => dock.api.getPanel(id)).filter(Boolean))),
      })));
    }
    function catalogue() {
      // School mode leaves the dim sum surprise out, so its page is not offered.
      const destinations = ids.filter((id) => !(id === 'dimsum' && ui.inForce().school)).map((id) => ({ label: title(id), icon: glyph(id), selected: id === ui.current(),
        key: dock.api.getPanel(id) ? t('Open', '已開啟') : t('Reopen', '重開'), run: () => showWorkspace(id) }));
      const actions = commands.map((c) => ({ ...c, disabled: !!c.when && !c.when(), label: typeof c.label === 'function' ? c.label() : c.label }));
      return choose(t('New tab', '新增分頁'), [...destinations, ...(ui.sessions?.items() || []), ...actions]);
    }

    async function groupPicker({ api, panel }) {
      const move = async () => {
        const input = el('input', { class: 'g-field', maxlength: 48, 'data-autofocus': true, 'aria-label': t('Group name', '群組名稱'), value: title(panel.id) });
        const ok = await dialog({ title: t('New tab group', '新增分頁群組'), body: input, actions: [
          { label: t('Cancel', '取消'), value: false }, { label: t('Create', '建立'), kind: 'filled', value: true },
        ] });
        if (ok && input.value.trim()) dv.createNamedTabGroup({ api, panelIds: [panel.id], name: input.value.trim(), color: 'primary' });
      };
      const current = groupFor(api, panel);
      return choose(t('Move into group', '移到群組'), [
        { label: t('New tab group', '新增分頁群組'), icon: 'plus', run: move },
        ...(current ? [{ label: t('Remove from group', '移出群組'), icon: 'x', run: () => api.removePanelFromTabGroup({ groupId: panel.group.id, panelId: panel.id }) }] : []),
        ...listGroups().map(({ g, group }) => ({
          label: group.label + ' · ' + group.color + ' (' + group.size + ')', icon: 'folder', disabled: current === group,
          run() {
            if (panel.group !== g) panel.api.moveTo({ group: g });
            api.addPanelToTabGroup({ groupId: g.id, tabGroupId: group.id, panelId: panel.id });
          },
        })),
      ]);
    }
    const operation = (id, label, run, enabled = () => true) => ({ id, label, run, enabled });
    function tabCommands(defaults) {
      const canMove = ({ panel, locks }) => !locks.isLocked(panel.id);
      return [
        ...defaults.map((c) => c.id !== 'closeOthers' ? c : { ...c, run({ panel, pins, locks }) {
          for (const p of [...panel.group.panels]) if (p !== panel && !pins.isPinned(p.id) && !locks.isLocked(p.id)) p.api.close();
        } }),
        operation('group', () => t('Move into group…', '移到群組…'), groupPicker, canMove),
        operation('float', () => t('Float tab', '浮動分頁'), ({ api, panel }) => api.addFloatingGroup(panel), canMove),
        operation('search', () => t('Search this pane', '搜尋此窗格'), ({ panel }) => choose(t('Search this pane', '搜尋此窗格'), openItems(panel.group.panels))),
        operation('groups', () => t('Find tab groups', '搜尋分頁群組'), searchGroups),
        ...[['top', 'Top', '上'], ['bottom', 'Bottom', '下'], ['left', 'Left', '左'], ['right', 'Right', '右']].map(([edge, en, yue]) =>
          operation('edge-' + edge, () => t('Tabs · ' + en, '分頁位置 · ' + yue), ({ panel }) => panel.group.api.setHeaderPosition(edge))),
        operation('reopen', () => t('Open every tab', '開啟所有分頁'), openEvery, ({ api }) => api.panels.length < ids.length),
        operation('reset', () => t('Reset layout', '重設佈局'), () => dock.resetLayout()),
      ];
    }
    function header() {
      const button = (label, glyph, onclick) => el('button', { type: 'button', class: 'g-ibtn', title: label, 'aria-label': label, onclick }, icon(glyph, 18));
      const element = el('div', { class: 'g-tab-actions' },
        button(t('Search all tabs', '搜尋所有分頁'), 'search', searchAll),
        button(t('New tab', '新增分頁'), 'plus', catalogue));
      return { element, init() {}, dispose() {} };
    }
    function searchAll() {
      return choose(t('Search all tabs', '搜尋所有分頁'), [...openItems(dock.api.panels), ...(ui.sessions?.items() || [])]);
    }
    // The material layout store keeps the split grid while the compact view uses one
    // group. Record open destinations and focus alongside that grid, including changes
    // made while narrow. Only known workspace IDs are eligible for restoration.
    const selection = (api) => ({ open: api.panels.map((p) => p.id), active: api.activePanel?.id });
    let restored;
    function setup() {
      let owner;
      const storage = {
        getItem: (key) => localStorage.getItem(key),
        removeItem: (key) => localStorage.removeItem(key),
        setItem(key, value) {
          if (owner?.compact?.isCompact) {
            const payload = JSON.parse(value);
            payload.compactSelection = selection(owner.api);
            value = JSON.stringify(payload);
          }
          localStorage.setItem(key, value);
        },
      };
      let menuCommands = [];
      dock = dv.createMaterialDockview(host, {
        storage,
        locale: locale(), personId: 'glass-workspace-v1', commands: (defaults) => (menuCommands = tabCommands(defaults)),
        dockview: { createComponent: component, defaultRenderer: 'always', createRightHeaderActionComponent: header },
        createDefaultLayout: (api) => ids.forEach((id) => add(api, id)),
      });
      owner = dock;
      window.BsgTabMenu?.attach(host, dock, () => menuCommands);
      const api = dock.api;
      const saved = dock.layouts.read();
      if (!dock.compact?.isCompact) window.BsgTabStrip.restoreSelection(api, saved?.layout);
      window.BsgTabStrip.restoreMembership(api, saved?.compactSelection, sections, add);
      let wide = dock.compact?.wideLayout;
      dock.compact?.onDidChange((event) => {
        if (event.compact) { wide = owner.compact.wideLayout; return; }
        // Dockview skips restoring a split when the set of open tabs changed. Reapply
        // the grid first, then the current membership, so a close never flattens it.
        if (!event.restored && wide && api.panels.length) {
          const current = selection(api);
          const before = navigating;
          navigating = true;
          try {
            api.fromJSON(wide);
            window.BsgTabStrip.restoreSelection(api, wide);
            window.BsgTabStrip.restoreMembership(api, current, sections, add);
          } finally { navigating = before; }
        }
        wide = undefined;
      });
      let known;
      try { known = JSON.parse(localStorage.getItem(knownKey)); } catch { /* Storage is optional. */ }
      restored = Array.isArray(known);
      const fresh = BsgTabState.additions(ids, known, api.panels.map((p) => p.id));
      for (const id of fresh) add(api, id);
      window.BsgTabStrip.bindTitles(dock, title);
      if (api.panels.length) dock.layouts.save();
      try { localStorage.setItem(knownKey, JSON.stringify(ids)); } catch { /* Keep the live layout. */ }
      api.onDidActivePanelChange(({ panel }) => {
        if (panel && !navigating) showWorkspace(panel.id);
      });
      api.onDidRemovePanel(() => queueMicrotask(() => {
        if (api === dock.api && !api.panels.length) showWorkspace('home');
      }));
      for (const p of api.panels) sections.get(p.id).hidden = !p.api.isVisible;
    }
    setup();
    window.BsgTabStrip(host, {
      overflow: (ids) => choose(t('More tabs', '更多分頁'), openItems(ids.map((id) => dock.api.getPanel(id)).filter(Boolean))),
      close: (id) => { if (!dock.locks.isLocked(id)) dock.api.getPanel(id)?.api.close(); },
    });
    let language = locale();
    ui.onPrefs(() => {
      if (language === locale()) return;
      language = locale();
      navigating = true;
      try { dock.layouts.save(); dock.dispose(); setup(); } finally { navigating = false; }
    });
    new ResizeObserver(() => {
      if (host.clientWidth && host.clientHeight) dock.api.layout(host.clientWidth, host.clientHeight);
    }).observe(host);
    window.addEventListener('pagehide', () => dock.layouts.save());
    ui.addCommand({ label: () => t('Open every tab', '開啟所有分頁'), run: openEvery });
    ui.addCommand({ label: () => t('Search all tabs', '搜尋所有分頁'), key: 'Ctrl+Shift+A', run: searchAll });
    ui.addCommand({ label: () => t('Reset layout', '重設佈局'), run: () => dock.resetLayout() });
    document.addEventListener('keydown', (event) => {
      if (!event.ctrlKey || event.altKey || document.querySelector('.g-scrim:not([hidden]), .g-alarm:not([hidden])')) return;
      const key = event.key.toLowerCase();
      if (key === 't' && !event.shiftKey) { event.preventDefault(); catalogue(); }
      if (key === 'a' && event.shiftKey) { event.preventDefault(); searchAll(); }
    });
    return {
      activate, catalogue, openEvery, searchAll, glyph,
      choose,
      start: (id) => BsgTabState.startup(id, dock.api.panels.map((p) => p.id), restored ? dock.api.activePanel?.id : ui.prefs().lastWorkspace) || 'home',
      get dock() { return dock; },
    };
  };
})();
