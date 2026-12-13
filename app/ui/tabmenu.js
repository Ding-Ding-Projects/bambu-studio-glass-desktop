// The tab right-click menu in the house style. dockview draws a bare list for its tab
// commands; this opens the app's own menu instead, from the same commands: its filter field
// and pattern builder, an icon on every row, each command's working shortcut, and sections.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

(function () {
  const ICONS = {
    close: 'x', closeOthers: 'x', pin: 'pin', lock: 'lock', moveToNewGroup: 'plus', maximise: 'max',
    restoreSize: 'min', nextTab: 'arrow', previousTab: 'arrow', nextGroup: 'arrow', previousGroup: 'arrow',
    group: 'folder', float: 'layers', search: 'search', groups: 'search', reopen: 'grid', reset: 'undo',
    earlier: 'arrow', later: 'arrow',
  };
  const iconFor = (id) => ICONS[id] || (/^moveTo/.test(id) ? 'arrow' : /^edge-/.test(id) ? 'move' : 'more');
  // Sections in the order the rows read best; anything unknown joins the last one.
  const SECTION = (id) => (/^(close|closeOthers)$/.test(id) ? 0
    : /^(pin|lock)$/.test(id) ? 1
      : /^(moveTo|moveToNewGroup|group|float|earlier|later)/.test(id) ? 2
        : /^(maximise|restoreSize|edge-)/.test(id) ? 3
          : /^(search|groups|nextTab|previousTab|nextGroup|previousGroup)$/.test(id) ? 4 : 5);

  function panelFor(api, tabEl) {
    const groupEl = tabEl.closest('.dv-groupview');
    const group = (api.groups || []).find((g) => g.element === groupEl || (groupEl && groupEl.contains(g.element)) || (g.element && g.element.contains(tabEl)));
    if (!group) return null;
    const tabs = [...tabEl.parentElement.querySelectorAll(':scope > .dv-tab')];
    return group.panels[tabs.indexOf(tabEl)] || null;
  }

  // host: the dock's element. dock: what createMaterialDockview returned. commands(): the final command list.
  function attach(host, dock, commands) {
    host.addEventListener('contextmenu', (e) => {
      const tabEl = e.target.closest && e.target.closest('.dv-tab');
      if (!tabEl || !host.contains(tabEl) || e.shiftKey) return;
      const panel = panelFor(dock.api, tabEl);
      const list = commands();
      if (!panel || !Array.isArray(list) || !list.length) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const ctx = { api: dock.api, panel, pins: dock.pins, locks: dock.locks };
      const rows = list.map((c) => {
        let label; let enabled = true;
        try { label = typeof c.label === 'function' ? c.label(ctx) : c.label; } catch { label = c.id; }
        try { enabled = !c.enabled || !!c.enabled(ctx); } catch { enabled = false; }
        const run = () => { try { c.run(ctx); } catch { /* the tab changed under the menu */ } };
        const row = { section: SECTION(c.id), label: String(label || c.id), icon: iconFor(c.id),
          key: c.shortcut && c.shortcut.display, disabled: !enabled, run };
        // Pin and Lock are live switches; the tab position is a live choice. Changing one keeps
        // the menu open and reads the state again.
        if (c.id === 'pin') return { ...row, label: 'Pinned', switch: () => !!dock.pins?.isPinned(panel.id) };
        if (c.id === 'lock') return { ...row, label: 'Locked', switch: () => !!dock.locks?.isLocked(panel.id) };
        if (/^edge-/.test(c.id)) {
          return { ...row, radio: () => { try { return panel.group.api.getHeaderPosition() === c.id.slice(5); } catch { return false; } } };
        }
        return row;
      }).sort((a, b) => a.section - b.section);
      const items = [];
      rows.forEach((r, i) => { if (i && r.section !== rows[i - 1].section) items.push({ sep: true }); items.push(r); });
      window.Kit.menu(e.clientX, e.clientY, items, { label: 'Tab: ' + (panel.title || panel.id) });
    }, true);
  }

  window.BsgTabMenu = { attach };
})();
