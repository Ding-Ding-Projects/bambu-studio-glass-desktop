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

  // The print summary a card shows: the time, the grams and the main Ink with its colour, noted
  // when the file was last sliced or opened as G-code. Anything else in it is dropped.
  function cleanSum(v) {
    if (!v || typeof v !== 'object') return null;
    const n = (x) => (Number.isFinite(x) && x >= 0 && x < 1e9 ? x : null);
    const seconds = n(v.seconds), grams = n(v.grams);
    const ink = typeof v.ink === 'string' ? v.ink.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40) : '';
    const colour = typeof v.colour === 'string' && /^#[0-9a-f]{6}$/i.test(v.colour) ? v.colour.toLowerCase() : '';
    const more = Number.isInteger(v.more) && v.more > 0 && v.more < 100 ? v.more : 0;
    if (seconds === null && grams === null && !ink) return null;
    return { seconds, grams, ink, colour, more };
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
      const sum = cleanSum(e.sum);
      out.push({ path: e.path, kind, at: Number.isFinite(e.at) ? e.at : 0, pinned: e.pinned === true, ...(sum ? { sum } : {}) });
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
    const next = [{ path, kind, at: now, pinned: !!(old && old.pinned), ...(old && old.sum ? { sum: old.sum } : {}) }, ...list.filter((e) => e.path !== path)];
    return trim(sanitize(next), keep);
  }
  const note = (list, path, sum) => sanitize(list).map((e) => {
    if (e.path !== path) return e;
    const clean = cleanSum(sum);
    const { sum: _old, ...rest } = e;
    return clean ? { ...rest, sum: clean } : rest;
  });
  // The chips under a card: print time, grams and the main Ink, as the board draws them.
  function sumChips(sum) {
    if (!sum) return [];
    const out = [];
    if (sum.seconds !== null && sum.seconds > 0) {
      const m = Math.round(sum.seconds / 60), h = Math.floor(m / 60);
      out.push({ kind: 'time', text: h ? `${h} h ${m % 60} min` : `${Math.max(1, m)} min` });
    }
    if (sum.grams !== null && sum.grams > 0) out.push({ kind: 'grams', text: `${sum.grams < 10 ? Math.round(sum.grams * 10) / 10 : Math.round(sum.grams)} g` });
    if (sum.ink) out.push({ kind: 'ink', text: sum.more ? `${sum.ink} +${sum.more}` : sum.ink, colour: sum.colour });
    return out;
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

  return { KIND_LABEL, baseName, folderOf, kindOf, cleanSum, sanitize, trim, add, note, sumChips, pin, remove, clear, filter, whenText };
});
