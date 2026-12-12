// The recent files list: pure list handling shared by the main process (which owns the list)
// and the Home screen (which filters and shows it).
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgRecents = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const KINDS = { '.stl': 'model', '.obj': 'model', '.gcode': 'gcode', '.gco': 'gcode', '.g': 'gcode', '.3mf': 'project' };
  const KIND_LABEL = { model: 'Model', gcode: 'G-code', project: 'Project' };
  const DAY = 24 * 60 * 60 * 1000;
  const MAX = 200;

  const baseName = (p) => String(p).split(/[\\/]/).pop();
  const folderOf = (p) => { const s = String(p); const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\')); return i > 0 ? s.slice(0, i) : ''; };
  function kindOf(p) {
    const m = /\.[A-Za-z0-9]+$/.exec(String(p));
    return m ? KINDS[m[0].toLowerCase()] || null : null;
  }

  function sanitize(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const e of list) {
      if (!e || typeof e.path !== 'string' || !e.path || e.path.length > 4096 || seen.has(e.path)) continue;
      const kind = kindOf(e.path);
      if (!kind) continue;
      seen.add(e.path);
      out.push({ path: e.path, kind, at: Number.isFinite(e.at) ? e.at : 0, pinned: e.pinned === true });
      if (out.length >= MAX) break;
    }
    return out;
  }

  // Unpinned entries beyond `keep` are dropped, oldest first. Pinned entries always stay.
  function trim(list, keep) {
    const limit = Math.max(0, Math.min(MAX, Math.floor(Number(keep)) || 0));
    let free = 0;
    return list.filter((e) => e.pinned || ++free <= limit);
  }

  function add(list, path, now, keep) {
    const kind = kindOf(path);
    if (!kind) return sanitize(list);
    const old = list.find((e) => e.path === path);
    const next = [{ path, kind, at: now, pinned: !!(old && old.pinned) }, ...list.filter((e) => e.path !== path)];
    return trim(sanitize(next), keep);
  }
  const pin = (list, path, on) => sanitize(list).map((e) => (e.path === path ? { ...e, pinned: !!on } : e));
  const remove = (list, path) => sanitize(list).filter((e) => e.path !== path);
  const clear = (list) => sanitize(list).filter((e) => e.pinned);

  function filter(list, mode, now) {
    if (mode === 'pinned') return list.filter((e) => e.pinned);
    if (mode === 'week') return list.filter((e) => now - e.at < 7 * DAY);
    return list;
  }

  function whenText(at, now) {
    if (!at) return 'Earlier';
    const days = Math.floor((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / DAY);
    if (days <= 0) return 'Today';
    if (days === 1) return 'Yesterday';
    if (days < 7) return `${days} days ago`;
    return new Date(at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }

  return { KIND_LABEL, baseName, folderOf, kindOf, sanitize, trim, add, pin, remove, clear, filter, whenText };
});
