// Text and regex matching shared by every search bar, dropdown filter and menu filter.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgMatch = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Plain text: every word must appear, in any order, ignoring case.
  // Regex: ECMAScript with the i and u flags. A bad pattern matches nothing and reports why.
  function makeMatcher(query, { regex = false } = {}) {
    const q = String(query == null ? '' : query);
    if (!q.trim()) return { test: () => true, error: null, empty: true };
    if (regex) {
      let re;
      try { re = new RegExp(q, 'iu'); } catch (e) { return { test: () => false, error: e.message, empty: false }; }
      return { test: (s) => re.test(String(s)), error: null, empty: false };
    }
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return {
      test: (s) => { const t = String(s).toLowerCase(); return words.every((w) => t.includes(w)); },
      error: null, empty: false,
    };
  }

  function filterList(items, matcher, textOf = String) {
    return items.filter((it) => matcher.test(textOf(it)));
  }

  function countText(shown, total) { return `${shown} of ${total} shown`; }

  // The building blocks the regex builder offers.
  const BLOCKS = [
    { label: 'Any character', token: '.' },
    { label: 'Digits', token: '\\d+' },
    { label: 'Letters or digits', token: '\\w+' },
    { label: 'Space', token: '\\s' },
    { label: 'Starts with', token: '^' },
    { label: 'Ends with', token: '$' },
    { label: 'Either', token: '|' },
    { label: 'Optional', token: '?' },
  ];

  // Puts a token into the text at the cursor and says where the cursor goes next.
  function insertToken(text, start, end, token) {
    const s = Math.max(0, Math.min(text.length, start)), e = Math.max(s, Math.min(text.length, end));
    return { text: text.slice(0, s) + token + text.slice(e), cursor: s + token.length };
  }

  function escapeRegex(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  return { makeMatcher, filterList, countText, BLOCKS, insertToken, escapeRegex };
});
