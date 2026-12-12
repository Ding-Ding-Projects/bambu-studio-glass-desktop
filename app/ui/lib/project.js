// The Project screen's own arithmetic and wording: times, weights, the parts list and its CSV.
// Shared by the page and the tests. It never touches a file.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgProject = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // "41 min", "1 h 52 min", "2 d 3 h".
  function duration(seconds) {
    const s = seconds === null || seconds === undefined || seconds === '' ? NaN : Number(seconds);
    if (!Number.isFinite(s) || s < 0) return 'Not sliced';
    const min = Math.round(s / 60);
    if (min < 1) return 'Under a minute';
    if (min < 60) return `${min} min`;
    const h = Math.floor(min / 60);
    if (h < 24) return `${h} h ${String(min % 60).padStart(2, '0')} min`;
    return `${Math.floor(h / 24)} d ${h % 24} h`;
  }

  // "9 g", "58.2 g", "1.25 kg".
  function grams(g) {
    const n = Number(g);
    if (!Number.isFinite(n) || n < 0) return '';
    if (n >= 1000) return `${(n / 1000).toFixed(2)} kg`;
    return `${n >= 100 ? Math.round(n) : Math.round(n * 10) / 10} g`;
  }

  function fileSize(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n < 0) return '';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
    if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
    return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
  }

  const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;
  const plateName = (p) => (p.name ? p.name : `Plate ${p.index}`);

  // "2 x Bracket body" or "4 x Hinge leaf, 2 x Hinge pin"; long lists end with "and N more".
  function objectsText(plate, most = 3) {
    const o = plate.objects || [];
    if (!o.length) return 'Nothing on this plate';
    const shown = o.slice(0, most).map((x) => `${x.count} x ${x.name}`);
    return o.length > most ? `${shown.join(', ')} and ${o.length - most} more` : shown.join(', ');
  }

  // The Ink of a plate in words: "PLA, 58.2 g".
  function inkText(ink) {
    const w = grams(ink.grams);
    return [ink.type || 'Ink', w].filter(Boolean).join(', ');
  }

  // How many sets to make: a whole number from 1 to 999.
  function clampSets(v) {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) ? Math.min(999, Math.max(1, n)) : 1;
  }

  // Printed parts, one row for each part on each plate.
  function partRows(project, sets) {
    const k = clampSets(sets);
    const rows = [];
    for (const p of project.plates || []) {
      for (const o of p.objects || []) rows.push({ part: o.name, plate: plateName(p), perSet: o.count, total: o.count * k });
    }
    return rows;
  }

  // Ink needed, one row for each Ink slot that a sliced plate uses.
  function inkRows(project, sets) {
    const k = clampSets(sets);
    const bySlot = new Map();
    for (const p of project.plates || []) {
      for (const i of p.inks || []) {
        const key = `${i.slot}|${i.type}|${i.colour}`;
        const row = bySlot.get(key) || { slot: i.slot, type: i.type || 'Ink', colour: i.colour, name: '', perSet: 0, plates: 0 };
        row.perSet += Number(i.grams) || 0;
        row.plates += 1;
        bySlot.set(key, row);
      }
    }
    const named = new Map((project.inks || []).map((i) => [i.slot, i.name]));
    return [...bySlot.values()].sort((a, b) => (a.slot || 0) - (b.slot || 0)).map((r) => ({ ...r, name: named.get(r.slot) || '', perSet: Math.round(r.perSet * 10) / 10, total: Math.round(r.perSet * k * 10) / 10 }));
  }

  // Time and Ink for the whole project, and how many plates have no estimate yet.
  function totals(project, sets) {
    const k = clampSets(sets);
    const plates = project.plates || [];
    const known = plates.filter((p) => Number.isFinite(p.seconds) && p.seconds !== null);
    return {
      plates: plates.length, known: known.length, missing: plates.length - known.length,
      seconds: known.reduce((a, p) => a + p.seconds, 0) * k,
      grams: Math.round(known.reduce((a, p) => a + (Number(p.grams) || 0), 0) * k * 10) / 10,
      parts: partRows(project, k).reduce((a, r) => a + r.total, 0),
    };
  }

  function totalsText(project, sets) {
    const t = totals(project, sets);
    if (!t.plates) return 'This project has no plates.';
    const head = plural(t.plates, 'plate');
    if (!t.known) return `${head}. None of them has been sliced, so there is no time or Ink estimate.`;
    const rest = t.missing ? ` ${plural(t.missing, 'plate')} ${t.missing === 1 ? 'has' : 'have'} no estimate yet and ${t.missing === 1 ? 'is' : 'are'} not counted.` : '';
    return `${head}, ${duration(t.seconds)} and ${grams(t.grams)} of Ink in total.${rest}`;
  }

  // A value for one CSV cell. Text that a spreadsheet would run as a formula gets a leading apostrophe.
  function cell(v) {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function csv(project, sets) {
    const k = clampSets(sets);
    const lines = [['Kind', 'Name', 'Plate or Ink', 'Per set', `Total for ${plural(k, 'set')}`, 'Unit']];
    for (const r of partRows(project, k)) lines.push(['Printed part', r.part, r.plate, r.perSet, r.total, 'pieces']);
    for (const r of inkRows(project, k)) lines.push(['Ink', r.type, [r.name, r.colour].filter(Boolean).join(' '), r.perSet, r.total, 'g']);
    return lines.map((l) => l.map(cell).join(',')).join('\r\n') + '\r\n';
  }

  return { duration, grams, fileSize, plural, plateName, objectsText, inkText, clampSets, partRows, inkRows, totals, totalsText, cell, csv };
});
