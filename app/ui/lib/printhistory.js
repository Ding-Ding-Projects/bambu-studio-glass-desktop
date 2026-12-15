// Print history for the window: filters, sorting, paging and the numbers that describe the list.
// No page code here; app/ui/printhistory.js draws it.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgPrintHistory = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  const RESULTS = [
    { id: 'finished', label: 'Finished', tone: 'ok' },
    { id: 'failed', label: 'Failed', tone: 'danger' },
    { id: 'cancelled', label: 'Cancelled', tone: 'muted' },
    { id: 'printing', label: 'Printing', tone: 'acc' },
    { id: 'sent', label: 'Sent, not started', short: 'Sent', tone: 'warn' },
  ];
  const resultOf = (id) => RESULTS.find((r) => r.id === id) || RESULTS[0];
  const SORTS = [
    { id: 'newest', label: 'Newest first' },
    { id: 'oldest', label: 'Oldest first' },
    { id: 'longest', label: 'Longest first' },
    { id: 'shortest', label: 'Shortest first' },
    { id: 'name', label: 'File name' },
  ];
  const DATES = [
    { id: 'any', label: 'Any time', days: 0 },
    { id: 'today', label: 'Today', days: 1 },
    { id: 'week', label: '7 days', days: 7 },
    { id: 'month', label: '30 days', days: 30 },
  ];
  const PAGE = 10;

  const when = (e) => e.startedAt || e.sentAt || e.endedAt || 0;
  // Seconds the print ran; a print still running counts up to now.
  function seconds(e, now = Date.now()) {
    if (!e.startedAt) return null;
    const end = e.endedAt || (e.result === 'printing' ? now : null);
    return end && end >= e.startedAt ? Math.round((end - e.startedAt) / 1000) : null;
  }
  function fmtDuration(s) {
    if (s == null) return '';
    const m = Math.round(s / 60);
    return m < 60 ? `${m} m` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} m`;
  }
  const fmtGrams = (g) => (g == null ? '' : g >= 1000 ? `${(g / 1000).toFixed(2)} kg` : `${Math.round(g)} g`);
  const title = (e) => `${e.file || e.job || 'Unnamed print'}${e.plate ? `, plate ${e.plate}` : ''}`;
  const inkNames = (e) => (e.inks || []).map((i) => i.name);
  const searchText = (e) => [title(e), e.job, e.printer, ...inkNames(e), resultOf(e.result).label].filter(Boolean).join('\n');

  // Start of the day, n days back from now (1 is today).
  function since(days, now = Date.now()) {
    if (!days) return 0;
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (days - 1));
    return d.getTime();
  }

  // filters: { test(text), printers: [], inks: [], results: [], date: 'any' }
  function filter(entries, f = {}, now = Date.now()) {
    const from = since((DATES.find((d) => d.id === f.date) || DATES[0]).days, now);
    const has = (list, v) => !list || !list.length || list.includes(v);
    return (entries || []).filter((e) => (!f.test || f.test(searchText(e)))
      && has(f.printers, e.printer)
      && (!f.inks || !f.inks.length || inkNames(e).some((n) => f.inks.includes(n)))
      && has(f.results, e.result)
      && when(e) >= from);
  }
  const conditions = (f = {}) => ['printers', 'inks', 'results'].filter((k) => f[k] && f[k].length).length + (f.date && f.date !== 'any' ? 1 : 0);

  function sort(list, by = 'newest', now = Date.now()) {
    const out = list.slice();
    const dur = (e) => seconds(e, now) ?? -1;
    const cmp = {
      newest: (a, b) => when(b) - when(a),
      oldest: (a, b) => when(a) - when(b),
      longest: (a, b) => dur(b) - dur(a) || when(b) - when(a),
      shortest: (a, b) => (dur(a) < 0) - (dur(b) < 0) || dur(a) - dur(b) || when(b) - when(a),
      name: (a, b) => title(a).localeCompare(title(b), undefined, { numeric: true }) || when(b) - when(a),
    }[by] || ((a, b) => when(b) - when(a));
    return out.sort(cmp);
  }

  // The numbers for the Statistics section.
  function stats(list, now = Date.now()) {
    const ended = list.filter((e) => ['finished', 'failed', 'cancelled'].includes(e.result));
    const finished = list.filter((e) => e.result === 'finished').length;
    const secs = list.reduce((t, e) => t + (seconds(e, now) || 0), 0);
    const grams = list.filter((e) => e.result === 'finished').reduce((t, e) => t + (e.grams || 0), 0);
    const by = Object.fromEntries(RESULTS.map((r) => [r.id, list.filter((e) => e.result === r.id).length]));
    return { count: list.length, finished, ended: ended.length, rate: ended.length ? Math.round((finished / ended.length) * 100) : null, seconds: secs, grams, by };
  }

  function page(list, n, size = PAGE) {
    const pages = Math.max(1, Math.ceil(list.length / size));
    const at = Math.min(Math.max(1, n || 1), pages);
    return { rows: list.slice((at - 1) * size, at * size), page: at, pages };
  }

  // The printers, Ink and results the list holds, for the filter chips.
  function options(entries) {
    const uniq = (a) => [...new Set(a.filter(Boolean))].sort((x, y) => x.localeCompare(y));
    return {
      printers: uniq((entries || []).map((e) => e.printer)),
      inks: uniq((entries || []).flatMap(inkNames)),
      results: RESULTS.filter((r) => (entries || []).some((e) => e.result === r.id)).map((r) => r.id),
    };
  }

  // A short line for a collapsed Filters header: "1 active: X1 Carbon, workshop".
  function filterSummary(f = {}) {
    const parts = [...(f.printers || []), ...(f.inks || []), ...(f.results || []).map((r) => resultOf(r).label)];
    if (f.date && f.date !== 'any') parts.push((DATES.find((d) => d.id === f.date) || DATES[0]).label);
    const n = conditions(f);
    return n ? `${n} active: ${parts.join(', ')}` : 'None active';
  }

  // The list as a file. Times are ISO, Ink is "name #colour" joined by "; ", and a cell that a
  // spreadsheet would run as a formula starts with a quote mark.
  const iso = (t) => (t ? new Date(t).toISOString() : '');
  const COLS = ['File', 'Plate', 'Printer', 'Ink', 'Grams', 'Result', 'Sent', 'Started', 'Ended', 'Seconds', 'From'];
  function rowOf(e, now = Date.now()) {
    const s = seconds(e, now);
    return [title(e), e.plate == null ? '' : e.plate, e.printer || '', (e.inks || []).map((k) => `${k.name}${k.colour ? ` ${k.colour}` : ''}`).join('; '),
      e.grams == null ? '' : e.grams, resultOf(e.result).label, iso(e.sentAt), iso(e.startedAt), iso(e.endedAt), s == null ? '' : Math.round(s), e.from === 'app' ? 'This app' : 'The printer'];
  }
  function cell(v) {
    let t = String(v);
    if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
    return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  }
  function toCsv(list, now = Date.now()) {
    return [COLS, ...(list || []).map((e) => rowOf(e, now))].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
  }
  function toJson(list, now = Date.now()) {
    const prints = (list || []).map((e) => {
      const r = rowOf(e, now);
      return { file: r[0], plate: e.plate == null ? null : e.plate, printer: r[2], inks: (e.inks || []).map((k) => ({ name: k.name, colour: k.colour || '' })),
        grams: e.grams == null ? null : e.grams, result: e.result, sent: r[6] || null, started: r[7] || null, ended: r[8] || null, seconds: r[9] === '' ? null : r[9], from: e.from === 'app' ? 'app' : 'printer' };
    });
    return `${JSON.stringify({ kind: 'bambu-studio-glass print history', version: 1, exported: iso(now), count: prints.length, prints }, null, 2)}\n`;
  }
  // A file name for the export: print-history-2026-12-15-1835.csv, in local time.
  function fileName(kind, now = Date.now()) {
    const d = new Date(now);
    const p = (n) => String(n).padStart(2, '0');
    return `print-history-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.${kind === 'json' ? 'json' : 'csv'}`;
  }

  return { RESULTS, SORTS, DATES, PAGE, resultOf, when, seconds, fmtDuration, fmtGrams, title, inkNames, searchText, since, filter, conditions, sort, stats, page, options, filterSummary, COLS, toCsv, toJson, fileName };
}));
