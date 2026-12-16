// Every keyboard shortcut in one list, grouped by where it works, for the Keyboard shortcuts sheet
// (Ctrl+/). Each row names what the keys do and the keys themselves, one entry per key combination,
// shown as one chip each.
// Works in the window (window.BsgShortcuts) and in tests (require).
// SPDX-License-Identifier: AGPL-3.0-only
(function (root) {
  'use strict';
  const GROUPS = [
    { id: 'everywhere', label: 'Everywhere', rows: [
      { does: 'Search or run a command', keys: ['Ctrl+Shift+F'] },
      { does: 'Keyboard shortcuts', keys: ['Ctrl+/'] },
      { does: 'Preferences', keys: ['Ctrl+,'] },
      { does: 'New tab', keys: ['Ctrl+T'] },
      { does: 'New project', keys: ['Ctrl+N'] },
      { does: 'Close the project', keys: ['Ctrl+W'] },
      { does: 'Next, previous project', keys: ['Ctrl+Tab', 'Ctrl+Shift+Tab'] },
      { does: 'Save a project copy', keys: ['Ctrl+S'] },
      { does: 'Save the project as', keys: ['Ctrl+Shift+S'] },
      { does: 'Open in your editor', keys: ['Ctrl+Alt+E'] },
    ] },
    { id: 'prepare', label: 'Prepare', rows: [
      { does: 'Move', keys: ['M'] },
      { does: 'Rotate', keys: ['R'] },
      { does: 'Scale', keys: ['S'] },
      { does: 'Lay on face', keys: ['F'] },
      { does: 'Measure', keys: ['U'] },
      { does: 'Cut', keys: ['C'] },
      { does: 'Paint', keys: ['P'] },
      { does: 'Text', keys: ['T'] },
      { does: 'Parts and modifiers', keys: ['O'] },
      { does: 'Leave the tool', keys: ['Esc'] },
      { does: 'Nudge, or by 10 mm', keys: ['Arrows', 'Shift+Arrows'] },
      { does: 'Arrange the plate', keys: ['A'] },
      { does: 'Rename the plate', keys: ['F2'] },
      { does: 'Previous or next plate', keys: ['Page Up', 'Page Down'] },
      { does: 'Duplicate the object', keys: ['Ctrl+D'] },
      { does: 'Centre the object', keys: ['Ctrl+Shift+C'] },
      { does: 'Delete the object', keys: ['Delete'] },
      { does: 'Undo', keys: ['Ctrl+Z'] },
      { does: 'Redo', keys: ['Ctrl+Y', 'Ctrl+Shift+Z'] },
    ] },
    { id: 'preview', label: 'Preview', rows: [
      { does: 'Layer up or down', keys: ['↑', '↓'] },
      { does: 'Step through moves', keys: ['←', '→'] },
      { does: 'Play or pause', keys: ['Space'] },
      { does: 'Zoom in or out', keys: ['+', '-'] },
      { does: 'Reset the view', keys: ['0'] },
      { does: '3D or from above', keys: ['V'] },
    ] },
    { id: 'lists', label: 'Lists', rows: [
      { does: 'Row menu', keys: ['Shift+F10'] },
      { does: 'Remove the row', keys: ['Delete'] },
      { does: 'Copy the row', keys: ['Ctrl+C'] },
    ] },
  ];

  // The groups whose rows match the matcher (a function of text, as Kit.search gives), empty groups left out.
  // A row matches on what it does, its group's name, or any of its keys.
  function filter(test) {
    const ok = typeof test === 'function' ? test : () => true;
    return GROUPS.map((g) => ({ ...g, rows: g.rows.filter((r) => ok(r.does) || ok(g.label) || r.keys.some((k) => ok(k))) }))
      .filter((g) => g.rows.length);
  }

  const api = { GROUPS, filter };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BsgShortcuts = api;
})(typeof window !== 'undefined' ? window : globalThis);
