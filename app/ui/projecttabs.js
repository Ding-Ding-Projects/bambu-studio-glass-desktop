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
    const busy = () => running || switching || closing || !!current?.loading || isBusy() || !!ui.preparePanel.pending?.();
    const wait = () => { ui.toast(t('Wait for the current project operation to finish.', '請等目前專案完成操作。'), { tone: 'warn' }); return false; };
    const title = (doc) => {
      const duplicate = [...documents.values()].some((other) => other !== doc && other.label === doc.label);
      return (doc.dirty ? '● ' : '') + doc.label + (duplicate ? ' · ' + doc.id.slice(9) : '');
    };
    const update = (doc) => dock.api.getPanel(doc.id)?.api.setTitle(title(doc));
    const refreshTitles = () => documents.forEach(update);
    function changed() {
      if (!current || switching || current.loading) return;
      current.revision++;
      ui.sliceQueue?.edited(current.id);
      if (!current.dirty) { current.dirty = true; update(current); }
    }
    function create(kind = 'new', path = '') {
      const id = 'document-' + (++serial);
      const doc = { id, key: path && BsgTabState.key(path), kind, label: path ? String(path).split(/[\\/]/).pop() : t('Untitled', '未命名') + ' ' + serial,
        revision: 0, dirty: false, workspace: destination[kind], saved: null };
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
          ui.sliceQueue?.activate(doc.id);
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
      if (busy()) return offer(t('New project', '新增專案'), () => select(create()));
      return select(create());
    }
    async function runExclusive(action, label = t('Import model', '匯入模型'), bound = true) {
      const owner = current.id;
      const editor = ui.jobs?.editor;
      const run = async () => {
        if (bound && owner !== current.id) return { ok: false, cancelled: true };
        if (busy()) return wait();
        running = true;
        try { return await action(); } finally { running = false; }
      };
      if (!editor) return run();
      const result = await editor.submit({ label, run, owner, interruptible: false,
        failure: t('The file could not be opened. Check the source or cancel this job.', '開唔到檔案。請檢查來源，或者取消工作。') });
      return result?.ok === false ? false : result;
    }
    function offer(label, action) {
      const blocker = ui.jobs?.editor.running;
      if (!blocker) return wait();
      ui.toast(label + ' · ' + t('Runs after ', '排喺呢份工作之後 ') + blocker.label, { action: {
        label: t('Queue', '排隊'), icon: 'clock', run: () => runExclusive(action, label, false),
      } });
      return false;
    }
    function requestSelect(doc) {
      if (!busy()) return select(doc);
      return offer(t('Switch to ', '切換去 ') + title(doc), () => documents.has(doc.id) ? select(doc) : { ok: false, cancelled: true });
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
          if (replaceBlank) forget(previous);
          else refreshTitles();
          ui.showWorkspace(destination[kind]);
          return true;
        } finally {
          doc.loading = false;
          if (!loaded) { select(previous); forget(doc); }
        }
      }, t('Open ', '開啟 ') + String(path).split(/[\\/]/).pop(), false);
    }
    function forget(doc) {
      ui.sliceQueue?.forget(doc.id);
      document.dispatchEvent(new CustomEvent('bsg:project-close', { detail: doc.id }));
      documents.delete(doc.id);
      dock.api.getPanel(doc.id)?.api.close();
      refreshTitles();
    }
    async function close(id) {
      const doc = documents.get(id);
      if (!doc || dock.locks.isLocked(id)) return;
      if (busy()) return wait();
      closing = true;
      try {
        const ownsJobs = ui.sliceQueue?.owns(id);
        if ((doc.dirty || ownsJobs) && !await Kit.confirm({ title: t('Discard changes?', '放棄修改？'),
          body: [title(doc), ...(ownsJobs ? [t('Its outstanding slice jobs will be cancelled.', '未完成嘅切片工作會取消。')] : []), t('Closing this project discards its unsaved plates, settings and undo history.', '關閉專案會放棄未儲存嘅打印板、設定同復原記錄。')],
          confirmLabel: t('Discard and close', '放棄並關閉'), cancelLabel: t('Keep open', '保持開啟'), danger: true })) return;
        if (current === doc) {
          const order = dock.api.getPanel(id).group.panels.map((p) => documents.get(p.id));
          const index = order.indexOf(doc);
          select(order[index + 1] || order[index - 1] || create());
        }
        forget(doc);
      } finally { closing = false; }
    }
    function item(doc) {
      return { label: title(doc), icon: glyph[doc.kind], key: t('Project', '專案'), run: () => requestSelect(doc) };
    }
    function items() { return [...documents.values()].map(item); }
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
    function moveCommand(direction) {
      const index = ({ panel }) => panel.group.panels.indexOf(panel) + direction;
      const left = direction < 0;
      return {
        id: left ? 'earlier' : 'later',
        label: () => left ? t('Move earlier', '向前移') : t('Move later', '向後移'),
        shortcut: { key: left ? 'ArrowLeft' : 'ArrowRight', alt: true, shift: true, display: left ? 'Alt+Shift+Left' : 'Alt+Shift+Right' },
        enabled(ctx) {
          const next = ctx.panel.group.panels[index(ctx)];
          return !!next && !busy() && !ctx.locks.isLocked(ctx.panel.id) && ctx.pins.isPinned(next.id) === ctx.pins.isPinned(ctx.panel.id);
        },
        run(ctx) { ctx.panel.api.moveTo({ group: ctx.panel.group, index: index(ctx) }); },
      };
    }
    let menuCommands = [];
    dock = dv.createMaterialDockview(host, {
      compactBreakpoint: false, locale: language(),
      dockview: {
        disableDnd: true, disableFloatingGroups: true, createRightHeaderActionComponent: header,
        createComponent: () => ({ element: el('div'), init() {} }), defaultTabComponent: 'project-file', createTabComponent: fileTab,
      },
      commands: (commands) => (menuCommands = commands.filter((c) => ['pin', 'lock', 'nextTab', 'previousTab', 'close'].includes(c.id))
        .map((c) => c.id !== 'close' ? c : { ...c, run: ({ panel }) => close(panel.id) })
        .concat(moveCommand(-1), moveCommand(1))),
      createDefaultLayout() {},
    });
    const api = dock.api;
    window.BsgTabStrip(host, {
      overflow: (ids) => ui.workspaceTabs.choose(t('More projects', '更多專案'), ids.map((id) => documents.get(id)).filter(Boolean).map(item)),
      close,
    });
    current = create();
    // Initial bed and preset hydration is not a user edit.
    const first = current;
    first.loading = !!ui.preparePanel.ready;
    if (first.loading) ui.preparePanel.ready.finally(() => { first.loading = false; });
    api.getPanel(current.id).api.setActive();
    api.onDidActivePanelChange(({ panel }) => {
      if (!panel || switching || current.id === panel.id) return;
      if (busy()) api.getPanel(current.id)?.api.setActive();
      const doc = documents.get(panel.id);
      if (doc) requestSelect(doc);
    });
    for (const type of ['mousedown', 'auxclick']) host.addEventListener(type, (e) => {
      if (e.button !== 1) return;
      const id = e.target.closest('.dv-tab')?.querySelector('[data-document-id]')?.dataset.documentId;
      if (id) { e.stopImmediatePropagation(); e.preventDefault(); if (type === 'auxclick') close(id); }
    }, true);
    window.BsgTabMenu?.attach(host, dock, () => menuCommands);
    new ResizeObserver(() => api.layout(host.clientWidth, host.clientHeight)).observe(host);
    document.addEventListener('keydown', (e) => {
      if (!e.ctrlKey || e.altKey || document.querySelector('.g-scrim:not([hidden]), .g-alarm:not([hidden])')) return;
      const key = e.key.toLowerCase();
      if (key === 'n') { e.preventDefault(); fresh(); }
      if (key === 'w') { e.preventDefault(); close(current.id); }
      if (key === 'tab') {
        e.preventDefault();
        const ids = api.getPanel(current.id).group.panels.map((p) => p.id);
        requestSelect(documents.get(ids[(ids.indexOf(current.id) + (e.shiftKey ? -1 : 1) + ids.length) % ids.length]));
      }
    });
    window.addEventListener('beforeunload', (event) => {
      const hasJobs = !!ui.jobs?.all().length;
      if (leaving || (!busy() && !hasJobs && ![...documents.values()].some((d) => d.dirty))) return;
      event.preventDefault();
      event.returnValue = '';
      if (window.bsg?.hosted || closing) return;
      if (busy()) return wait();
      closing = true;
      const dirty = [...documents.values()].filter((d) => d.dirty);
      Kit.dialog({ title: t('Save changes before quitting?', '離開前儲存修改？'), dismissValue: 'keep',
        body: [...dirty.map(title),
          ...(hasJobs ? [t('Outstanding jobs and queued actions will be discarded.', '未完成同排隊中嘅工作會取消。')] : [])],
        actions: [
          { value: 'keep', label: t('Keep open', '保持開啟'), icon: 'x' },
          { value: 'discard', label: t('Discard and quit', '放棄並離開'), danger: true },
          ...(dirty.length ? [{ value: 'save', label: t('Save all and quit', '全部儲存並離開'), kind: 'filled', icon: 'download', cta: true }] : []),
        ] }).then(async (choice) => {
        try {
          if (choice === 'discard') { leaving = true; window.bsg.close(); }
          else if (choice === 'save' && await saveAll(dirty)) { leaving = true; window.bsg.close(); }
        } finally { closing = false; }
      });
    });
    // Saves each unsaved project in turn: back to its file when it was saved before, otherwise
    // through the save dialog. A cancelled or failed save stops and keeps the app open.
    async function saveAll(list) {
      for (const doc of list) {
        if (!documents.has(doc.id)) continue;
        if (current !== doc) select(doc);
        const result = await ui.plate.saveProjectCopy();
        if (!result?.ok || result.stale) {
          ui.toast(t(`${title(doc)} was not saved, so the app stays open.`, `${title(doc)} 未儲存，所以唔會離開。`), { tone: 'warn' });
          return false;
        }
        doc.dirty = false;
        update(doc);
      }
      return true;
    }
    ui.addCommand({ label: () => t('New project', '新增專案'), key: 'Ctrl+N', run: fresh });
    ui.addCommand({ label: () => t('Close project', '關閉專案'), key: 'Ctrl+W', run: () => close(current.id) });
    return { open, items, close, changed, fresh, busy, runExclusive, current: () => current.id, dock,
      owner: () => ({ id: current.id, label: title(current), revision: current.revision, plate: ui.plate.activeId() }),
      valid: ({ id, revision, plate }) => documents.get(id)?.revision === revision &&
        (plate == null || (id === current.id ? ui.plate.activeId() : documents.get(id)?.saved?.plate?.plate) === plate),
      defaults: () => { initial = snapshot().settings; } };
  };
})();
