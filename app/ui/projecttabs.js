// File tabs share one live editor. Only the active document may mutate it.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const dv = window['dockview-core'];
  const t = window.BsgTabText;
  const { el, icon } = Kit;
  const destination = { model: 'prepare', project: 'project', gcode: 'preview', new: 'prepare' };
  const glyph = { model: 'cube', project: 'folder', gcode: 'layers', new: 'file' };

  window.BsgProjectTabs = function ({ ui, snapshot, restore, isBusy }) {
    const main = document.querySelector('.g-main');
    const host = el('div', { id: 'file-tabs', class: 'g-file-tabs', 'aria-label': t('Open projects', '已開啟嘅專案') });
    main.prepend(host);
    const documents = new Map();
    let current, dock, serial = 0, running = false, switching = false, closing = false, leaving = false, initial;
    const busy = () => running || switching || closing || isBusy() || !!ui.preparePanel.pending?.();
    const wait = () => { ui.toast(t('Wait for the current project operation to finish.', '請等目前專案完成操作。'), { tone: 'warn' }); return false; };
    const title = (doc) => (doc.dirty ? '● ' : '') + doc.label;
    const update = (doc) => dock.api.getPanel(doc.id)?.api.setTitle(title(doc));
    function changed() {
      if (!current || switching || current.loading) return;
      if (!current.dirty) { current.dirty = true; update(current); }
    }
    function create(kind = 'new', path = '') {
      const id = 'document-' + (++serial);
      const doc = { id, key: path && BsgTabState.key(path), kind, label: path ? String(path).split(/[\\/]/).pop() : t('Untitled', '未命名') + ' ' + serial,
        dirty: false, workspace: destination[kind], saved: null };
      documents.set(id, doc);
      dock.api.addPanel({ id, component: 'file', title: title(doc), inactive: true });
      return doc;
    }
    function select(doc, focus = true) {
      if (!doc) return false;
      if (doc !== current) {
        switching = true;
        try {
          if (current) {
            current.saved = snapshot();
            current.workspace = ui.current();
          }
          current = doc;
          restore(doc.saved, initial);
          doc.saved = null;
          document.dispatchEvent(new CustomEvent('bsg:project-switch'));
        } finally { switching = false; }
      }
      const panel = dock.api.getPanel(doc.id);
      if (panel && !panel.api.isActive) panel.api.setActive();
      if (focus) ui.showWorkspace(doc.workspace);
      return true;
    }
    function fresh() {
      if (busy()) return wait();
      return select(create());
    }
    async function runExclusive(action) {
      if (busy()) return wait();
      running = true;
      try { return await action(); } finally { running = false; }
    }
    async function open(kind, path, read) {
      await ui.preparePanel.ready;
      return runExclusive(async () => {
        const key = BsgTabState.key(path);
        const existing = [...documents.values()].find((d) => d.key === key);
        if (existing) {
          select(existing, false);
          ui.showWorkspace(destination[kind]);
          return true;
        }
        const previous = current;
        const replaceBlank = previous.kind === 'new' && !previous.dirty && !dock.pins.isPinned(previous.id) && !dock.locks.isLocked(previous.id);
        const doc = create(kind, path);
        doc.loading = true;
        let loaded = false;
        try {
          select(doc, false);
          loaded = !!(await read());
          if (!loaded) return false;
          doc.label = ui.project?.()?.title || doc.label;
          update(doc);
          if (replaceBlank) forget(previous);
          ui.showWorkspace(destination[kind]);
          return true;
        } finally {
          doc.loading = false;
          if (!loaded) { select(previous); forget(doc); }
        }
      });
    }
    function forget(doc) {
      documents.delete(doc.id);
      dock.api.getPanel(doc.id)?.api.close();
    }
    async function close(id) {
      const doc = documents.get(id);
      if (!doc || dock.locks.isLocked(id)) return;
      if (busy()) return wait();
      closing = true;
      try {
        if (doc.dirty && !await Kit.confirm({ title: t('Discard changes?', '放棄修改？'),
          body: [doc.label, t('Closing this project discards its unsaved plates, settings and undo history.', '關閉專案會放棄未儲存嘅打印板、設定同復原記錄。')],
          confirmLabel: t('Discard and close', '放棄並關閉'), cancelLabel: t('Keep open', '保持開啟'), danger: true })) return;
        if (current === doc) {
          const order = dock.api.panels.map((p) => documents.get(p.id));
          const index = order.indexOf(doc);
          select(order[index + 1] || order[index - 1] || create());
        }
        forget(doc);
      } finally { closing = false; }
    }
    function items() {
      return [...documents.values()].map((doc) => ({ label: title(doc), icon: glyph[doc.kind], key: t('Project', '專案'),
        run: () => busy() ? wait() : select(doc) }));
    }
    function header() {
      const label = t('New project', '新增專案');
      const element = el('button', { type: 'button', class: 'g-ibtn', title: label, 'aria-label': label, onclick: fresh }, icon('plus', 18));
      return { element, init() {}, dispose() {} };
    }
    // All close paths route through the same asynchronous discard check, including keyboard and middle click.
    function fileTab() {
      const tab = new dv.MaterialTab({ pins: dock.pins, locks: dock.locks, labels: dv.getMaterialLabels(language()).tab });
      return {
        element: tab.element,
        init(params) {
          tab.init(params);
          const id = params.api.id;
          tab.element.dataset.documentId = id;
          tab.element.dataset.noWords = '';
          tab.element.querySelector('.dv-material-tab-close').addEventListener('click', (e) => {
            e.stopImmediatePropagation(); e.preventDefault(); close(id);
          }, true);
        },
        dispose: () => tab.dispose(),
      };
    }
    function language() { return ({ both: 'en-yue', yue: 'yue' })[ui.look().language] || 'en'; }
    dock = dv.createMaterialDockview(host, {
      compactBreakpoint: false, locale: language(),
      dockview: {
        disableDnd: true, disableFloatingGroups: true, createRightHeaderActionComponent: header,
        createComponent: () => ({ element: el('div'), init() {} }), defaultTabComponent: 'project-file', createTabComponent: fileTab,
      },
      commands: (commands) => commands.filter((c) => ['pin', 'lock', 'nextTab', 'previousTab', 'close'].includes(c.id))
        .map((c) => c.id !== 'close' ? c : { ...c, run: ({ panel }) => close(panel.id) }),
      createDefaultLayout() {},
    });
    const api = dock.api;
    current = create();
    api.getPanel(current.id).api.setActive();
    api.onDidActivePanelChange(({ panel }) => {
      if (!panel || switching || current.id === panel.id) return;
      if (busy()) { api.getPanel(current.id)?.api.setActive(); wait(); return; }
      select(documents.get(panel.id));
    });
    for (const type of ['mousedown', 'auxclick']) host.addEventListener(type, (e) => {
      if (e.button !== 1) return;
      const id = e.target.closest('.dv-tab')?.querySelector('[data-document-id]')?.dataset.documentId;
      if (id) { e.stopImmediatePropagation(); e.preventDefault(); if (type === 'auxclick') close(id); }
    }, true);
    new ResizeObserver(() => api.layout(host.clientWidth, host.clientHeight)).observe(host);
    document.addEventListener('keydown', (e) => {
      if (!e.ctrlKey || e.altKey || document.querySelector('.g-scrim:not([hidden]), .g-alarm:not([hidden])')) return;
      const key = e.key.toLowerCase();
      if (key === 'n') { e.preventDefault(); fresh(); }
      if (key === 'w') { e.preventDefault(); close(current.id); }
      if (key === 'tab') {
        e.preventDefault();
        if (busy()) return wait();
        const ids = api.panels.map((p) => p.id);
        select(documents.get(ids[(ids.indexOf(current.id) + (e.shiftKey ? -1 : 1) + ids.length) % ids.length]));
      }
    });
    window.addEventListener('beforeunload', (event) => {
      if (leaving || (!busy() && ![...documents.values()].some((d) => d.dirty))) return;
      event.preventDefault();
      event.returnValue = '';
      if (closing) return;
      if (busy()) return wait();
      closing = true;
      Kit.confirm({ title: t('Quit and discard changes?', '放棄修改並離開？'),
        body: [...documents.values()].filter((d) => d.dirty).map((d) => d.label),
        confirmLabel: t('Discard and quit', '放棄並離開'), cancelLabel: t('Keep open', '保持開啟'), danger: true }).then((ok) => {
        closing = false;
        if (ok) { leaving = true; window.bsg.close(); }
      });
    });
    ui.addCommand({ label: () => t('New project', '新增專案'), key: 'Ctrl+N', run: fresh });
    ui.addCommand({ label: () => t('Close project', '關閉專案'), key: 'Ctrl+W', run: () => close(current.id) });
    return { open, items, close, changed, fresh, busy, runExclusive, current: () => current.id, dock,
      defaults: () => { initial = snapshot().settings; } };
  };
})();
