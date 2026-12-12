// One live panel per destination. Closing a tab parks its existing form and event handlers.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const dv = window['dockview-core'];
  const { el, icon, dialog } = window.Kit;
  const byId = (id) => document.getElementById(id);
  const extra = ['process', 'melodies', 'melody', 'problems', 'preferences', 'help', 'tools', 'types', 'convert', 'notes', 'colour', 'gcode', 'prints'];
  const names = {
    home: 'Home', discover: 'Discover', prepare: 'Prepare', preview: 'Preview', device: 'Device', farm: 'Multi-device', project: 'Project', calib: 'Calibration',
  };
  const cantonese = {
    home: '主頁', discover: '探索', prepare: '準備', preview: '預覽', device: '裝置', farm: '多部裝置', project: '專案', calib: '校準',
    process: '工序設定', melodies: '旋律', melody: '編寫旋律', problems: '問題', preferences: '偏好設定', help: '說明及更新',
    tools: 'Base64 工具', types: '類型及 JSON 編輯器', convert: '轉換檔案', notes: '專案筆記', colour: '揀顏色', gcode: '機器 G-code', prints: '列印記錄',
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
      const destinations = ids.map((id) => ({ label: title(id), icon: glyph(id), selected: id === ui.current(),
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
    let restored;
    function setup() {
      dock = dv.createMaterialDockview(host, {
        locale: locale(), personId: 'glass-workspace-v1', commands: tabCommands,
        dockview: { createComponent: component, defaultRenderer: 'always', createRightHeaderActionComponent: header },
        createDefaultLayout: (api) => ids.forEach((id) => add(api, id)),
      });
      const api = dock.api;
      let known;
      try { known = JSON.parse(localStorage.getItem(knownKey)); } catch { /* Storage is optional. */ }
      restored = Array.isArray(known);
      const fresh = BsgTabState.additions(ids, known, api.panels.map((p) => p.id));
      for (const id of fresh) add(api, id);
      for (const p of api.panels) p.api.setTitle(title(p.id));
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
      activate, catalogue, openEvery, searchAll,
      start: (id) => BsgTabState.startup(id, dock.api.panels.map((p) => p.id), restored ? dock.api.activePanel?.id : ui.prefs().lastWorkspace) || 'home',
      get dock() { return dock; },
    };
  };
})();
