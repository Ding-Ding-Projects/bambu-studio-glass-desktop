// Every change to a visible setting, kept on this computer: what it was, what it became and when.
// Hidden values (first start, locks, sealed words and the like) and buttons are never kept.
// Works in the window (window.BsgPrefHistory), in the main process and in tests (require).
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgPrefHistory = factory();
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const MAX = 500;
  const KEPT_TYPES = ['choice', 'number', 'path', 'switch', 'text'];
  const DAY = 24 * 60 * 60 * 1000;

  // Only rows shown in Preferences that hold a value are kept; Prefs is lib/prefs.js.
  function keeps(Prefs, key) {
    if (Prefs.HIDDEN && Object.prototype.hasOwnProperty.call(Prefs.HIDDEN, key)) return false;
    const row = Prefs.rowFor(String(key));
    return !!row && KEPT_TYPES.includes(row.type);
  }

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const okValue = (v) => v === null || ['string', 'number', 'boolean'].includes(typeof v);

  // The list with one more change at the front (newest first), at most MAX long.
  // A change that leaves the value as it was is not kept.
  function add(list, { t, key, from, to }, max = MAX) {
    const now = Array.isArray(list) ? list : [];
    if (same(from, to) || !okValue(from) || !okValue(to)) return now;
    return [{ t: Number(t) || Date.now(), key: String(key), from, to }, ...now].slice(0, max);
  }

  // A saved list read back: only well-formed entries, newest first.
  function sanitize(raw, Prefs) {
    if (!Array.isArray(raw)) return [];
    return raw.filter((e) => e && typeof e === 'object' && typeof e.key === 'string' && Number.isFinite(e.t)
      && okValue(e.from) && okValue(e.to) && (!Prefs || keeps(Prefs, e.key)))
      .map((e) => ({ t: e.t, key: e.key, from: e.from, to: e.to }))
      .sort((a, b) => b.t - a.t)
      .slice(0, MAX);
  }

  // A value as the Preferences row shows it.
  function valueText(row, v) {
    if (!row) return String(v);
    if (row.type === 'switch') return v ? 'On' : 'Off';
    if (row.type === 'choice') {
      const o = (row.options || []).find((x) => x.value === v);
      return o ? o.label : String(v);
    }
    if (row.type === 'number') return String(v);
    const s = v == null ? '' : String(v);
    if (!s) return 'Empty';
    return s.length > 48 ? s.slice(0, 22) + '…' + s.slice(-22) : s;
  }

  // The Preferences section a setting is in.
  function sectionOf(Prefs, key) {
    const c = Prefs.CATEGORIES.find((x) => x.rows.some((r) => r.key === key));
    return c ? c.label : '';
  }

  // What to set to go back to before the change at index i (and every newer one): for each
  // setting changed since, the value it had before its oldest change in that span.
  function backTo(list, i) {
    const span = (list || []).slice(0, i + 1);
    const out = new Map();
    for (const e of span) out.set(e.key, e.from);   // later in the list is older, so the oldest wins
    return [...out].map(([key, value]) => ({ key, value }));
  }

  // Today, Yesterday, or the day, for grouping the list.
  function dayLabel(t, now = Date.now()) {
    const start = (x) => { const d = new Date(x); d.setHours(0, 0, 0, 0); return d.getTime(); };
    const diff = Math.round((start(now) - start(t)) / DAY);
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Yesterday';
    return new Date(t).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  }

  // The 24-hour time of a change.
  function timeText(t) {
    const d = new Date(t);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  // Text for one change, for copying and for search.
  function describe(Prefs, e) {
    const row = Prefs.rowFor(e.key);
    return `${row ? row.label : e.key} (${sectionOf(Prefs, e.key)}): ${valueText(row, e.from)} to ${valueText(row, e.to)}`;
  }

  return { MAX, KEPT_TYPES, keeps, add, sanitize, valueText, sectionOf, backTo, dayLabel, timeText, describe };
});
