// The notices kept on this computer: add one, cap the list, count, filter and group them by day.
// Works in the window (window.BsgNotices) and in tests (require).
// SPDX-License-Identifier: AGPL-3.0-only
(function (root) {
  'use strict';
  const MAX = 1000;
  const TONES = ['ok', 'warn', 'danger'];
  const SHOW = [
    { id: 'all', label: 'All' },
    { id: 'danger', label: 'Problems' },
    { id: 'warn', label: 'Warnings' },
    { id: 'ok', label: 'Done' },
  ];
  const toneOf = (t) => (t === 'error' ? 'danger' : TONES.includes(t) ? t : 'ok');

  // Reads what was saved, keeping only well-formed entries.
  function parse(raw) {
    let list;
    try { list = JSON.parse(raw || '[]'); } catch { return []; }
    if (!Array.isArray(list)) return [];
    return list.filter((n) => n && typeof n.text === 'string' && Number.isFinite(n.at))
      .slice(0, MAX)
      .map((n) => ({ id: typeof n.id === 'string' ? n.id : `n${n.at}`, text: n.text.slice(0, 2000), tone: toneOf(n.tone), at: n.at, read: !!n.read, action: typeof n.action === 'string' ? n.action.slice(0, 60) : '' }));
  }

  let seq = 0;
  // Puts a new notice first and drops the oldest past the cap.
  function add(list, { text, tone, at = Date.now(), action = '' }) {
    seq += 1;
    const n = { id: `n${at}-${seq}`, text: String(text || '').slice(0, 2000), tone: toneOf(tone), at, read: false, action: action ? String(action).slice(0, 60) : '' };
    return { list: [n, ...list].slice(0, MAX), notice: n };
  }

  function counts(list, now = Date.now()) {
    const today = dayKey(now);
    return {
      all: list.length,
      unread: list.filter((n) => !n.read).length,
      danger: list.filter((n) => n.tone === 'danger').length,
      unreadDanger: list.filter((n) => n.tone === 'danger' && !n.read).length,
      today: list.filter((n) => dayKey(n.at) === today).length,
    };
  }

  // match: a function from text to boolean, or nothing for every notice.
  function filter(list, show = 'all', match) {
    return list.filter((n) => (show === 'all' || n.tone === show) && (!match || match(n.text)));
  }

  const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' });
  const timeFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const nameFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', weekday: 'long', day: 'numeric', month: 'long' });
  function dayKey(t) { return dayFmt.format(new Date(t)); }
  function time(t) { return `${timeFmt.format(new Date(t))} Eastern`; }

  // Groups notices (already newest first) under Today, Yesterday or the date.
  function groups(list, now = Date.now()) {
    const today = dayKey(now), yesterday = dayKey(now - 86400000);
    const out = [];
    for (const n of list) {
      const k = dayKey(n.at);
      const name = k === today ? 'Today' : k === yesterday ? 'Yesterday' : nameFmt.format(new Date(n.at));
      if (!out.length || out[out.length - 1].key !== k) out.push({ key: k, name, items: [] });
      out[out.length - 1].items.push(n);
    }
    return out;
  }

  // Takes the notices with these ids out in one go, and gives back the ones taken, for Undo.
  function removeMany(list, ids) {
    const gone = new Set(ids);
    return { list: list.filter((n) => !gone.has(n.id)), removed: list.filter((n) => gone.has(n.id)).map((n) => ({ ...n })) };
  }
  // Puts removed notices back in date order, skipping any already there, within the cap.
  function restore(list, removed) {
    const have = new Set(list.map((n) => n.id));
    const back = parse(JSON.stringify(removed || [])).filter((n) => !have.has(n.id));
    return { list: [...list, ...back].sort((a, b) => b.at - a.at).slice(0, MAX), restored: back.length };
  }

  // Export: a spreadsheet that cannot run formulas, or JSON, newest first.
  const NAME = { ok: 'Done', warn: 'Warning', danger: 'Problem' };
  function cell(v) {
    let t = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
    return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }
  function toCsv(list) {
    const rows = [['Time (Eastern)', 'Kind', 'Read', 'Notice', 'Button']];
    for (const n of list) rows.push([`${dayKey(n.at)} ${timeFmt.format(new Date(n.at))}`, NAME[n.tone] || 'Done', n.read ? 'yes' : 'no', n.text, n.action || '']);
    return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
  }
  function toJson(list, now = Date.now()) {
    return JSON.stringify({ kind: 'bambu-studio-glass notices', version: 1, exported: new Date(now).toISOString(), count: list.length,
      notices: list.map((n) => ({ at: new Date(n.at).toISOString(), kind: NAME[n.tone] || 'Done', read: !!n.read, text: n.text, ...(n.action ? { button: n.action } : {}) })) }, null, 2) + '\n';
  }
  function fileName(kind, now = Date.now()) {
    const hm = timeFmt.format(new Date(now)).replace(':', '');
    return `notices-${dayKey(now)}-${hm}.${kind === 'json' ? 'json' : 'csv'}`;
  }

  const api = { MAX, SHOW, toneOf, parse, add, counts, filter, groups, dayKey, time, removeMany, restore, toCsv, toJson, fileName };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BsgNotices = api;
})(typeof window !== 'undefined' ? window : globalThis);
