// Wording: the Cantonese wording file and how one English text shows in each language mode.
// The words live in ui/i18n/yue-HK.json, apart from the code; English is the text in the code.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgWording = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const FORMAT = 'bambu-studio-glass-wording';
  const MODES = ['en', 'yue', 'both'];
  const LAYOUTS = ['under', 'beside', 'hover'];
  const MAX_STRINGS = 20000;

  // Checks a wording file and returns { ok, words } with a Map and compiled patterns, or { ok: false, error }.
  function load(data) {
    if (!data || data.format !== FORMAT || data.version !== 1) return { ok: false, error: 'This is not a wording file for this app.' };
    const strings = data.strings && typeof data.strings === 'object' && !Array.isArray(data.strings) ? data.strings : null;
    if (!strings) return { ok: false, error: 'The wording file has no strings.' };
    const map = new Map();
    for (const [k, v] of Object.entries(strings)) {
      if (map.size >= MAX_STRINGS) break;
      if (typeof k === 'string' && typeof v === 'string' && k.length <= 400 && v.length <= 400 && v.trim()) map.set(k, v);
    }
    const patterns = [];
    for (const p of Array.isArray(data.patterns) ? data.patterns.slice(0, 200) : []) {
      if (!p || typeof p.re !== 'string' || typeof p.yue !== 'string' || p.re.length > 200) continue;
      try { patterns.push({ re: new RegExp(p.re), yue: p.yue }); } catch { /* a broken pattern is skipped */ }
    }
    return { ok: true, words: { map, patterns, locale: String(data.locale || 'yue-HK') } };
  }

  // The Cantonese for one English text, or null when there is none yet (English then shows instead).
  function yueOf(words, text) {
    if (!words || typeof text !== 'string') return null;
    const core = text.trim();
    if (!core || !/[A-Za-z]/.test(core)) return null;
    if (words.map.has(core)) return keepSpace(text, words.map.get(core));
    if (core.length > 80) return null;
    for (const p of words.patterns) {
      const m = p.re.exec(core);
      if (m) return keepSpace(text, p.yue.replace(/\$(\d)/g, (_, i) => m[Number(i)] || ''));
    }
    return null;
  }
  // The spaces around a text stay where they were, so words do not run together.
  function keepSpace(text, out) {
    const lead = /^\s*/.exec(text)[0];
    const tail = /\s*$/.exec(text)[0];
    return lead + out + tail;
  }

  // What a text node shows: { text, hint } where hint is Cantonese for a hover label, or ''.
  // opts.display is the English to draw (a playful wording or your own words) when it differs
  // from the text that is looked up; opts.yue is a Cantonese wording that wins over the file's.
  function show(words, text, mode, layout, opts) {
    const en = opts && typeof opts.display === 'string' ? opts.display : text;
    if (mode === 'en' || !MODES.includes(mode)) return { text: en, hint: '' };
    const y = opts && typeof opts.yue === 'string' ? opts.yue : yueOf(words, text);
    if (y == null || y.trim() === en.trim()) return { text: en, hint: '' };
    if (mode === 'yue') return { text: y, hint: '' };
    if (layout === 'hover') return { text: en, hint: y.trim() };
    if (layout === 'beside') return { text: `${en.replace(/\s+$/, '')} · ${y.trim()}${/\s*$/.exec(en)[0]}`, hint: '' };
    return { text: `${en.replace(/\s+$/, '')}\n${y.trim()}${/\s*$/.exec(en)[0]}`, hint: '' };
  }

  // How much of a list of English texts has Cantonese: { done, total, missing }.
  function coverage(words, texts) {
    const missing = [];
    let done = 0;
    for (const t of texts) { if (yueOf(words, t) != null) done++; else missing.push(t); }
    return { done, total: texts.length, missing };
  }

  return { FORMAT, MODES, LAYOUTS, load, yueOf, show, coverage };
});
