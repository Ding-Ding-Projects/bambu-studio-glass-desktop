// Pure identity and upgrade rules shared by the two strips.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgTabState = factory();
})(this, function () {
  'use strict';
  function key(path) {
    // The native picker returns an absolute path. Hosted files have opaque, case-sensitive handles.
    const raw = String(path);
    return /^(?:[a-z]:[\\/]|\\\\)/i.test(raw) ? raw.replaceAll('\\', '/').toLowerCase() : raw;
  }
  function additions(ids, known, open) {
    const seen = new Set(Array.isArray(known) ? known : []);
    return ids.filter((id) => !seen.has(id) && !open.includes(id));
  }
  function startup(requested, open, restored) {
    if (requested !== 'last' && open.includes(requested)) return requested;
    return open.includes(restored) ? restored : open[0];
  }
  return { key, additions, startup };
});
