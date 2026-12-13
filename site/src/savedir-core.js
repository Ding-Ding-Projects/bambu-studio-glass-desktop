/* Saving into a folder chosen with the browser's own folder picker. A file of the same name is
   never overwritten: the new one gets a number, the way a downloads folder does it.
   SPDX-License-Identifier: AGPL-3.0-only */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BSG_SAVEDIR = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const canPick = (w) => !!w && typeof w.showDirectoryPicker === 'function' && w.isSecureContext !== false;
  /** A name a folder can hold: no slashes or characters Windows refuses, never empty, never dots only. */
  function safeName(name) {
    let n = String(name == null ? '' : name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^[\s.]+|[\s.]+$/g, '');
    if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n)) n = '_' + n;
    return n.slice(0, 180) || 'file';
  }
  /** The n-th other name for a file: "report.json" becomes "report (2).json". */
  function numbered(name, n) {
    if (n < 2) return name;
    const dot = name.lastIndexOf('.');
    return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`;
  }
  async function exists(dir, name) {
    try { await dir.getFileHandle(name); return true; } catch (e) { if (e && e.name === 'NotFoundError') return false; throw e; }
  }
  /** Writes blob into dir under a free name and gives back the name used. */
  async function write(dir, name, blob) {
    const base = safeName(name);
    let n = 1;
    while (await exists(dir, numbered(base, n))) {
      n++;
      if (n > 999) throw new Error('Too many files of that name.');
    }
    const used = numbered(base, n);
    const fh = await dir.getFileHandle(used, { create: true });
    const w = await fh.createWritable();
    try { await w.write(blob); await w.close(); } catch (e) { try { await w.abort(); } catch { /* already closed */ } throw e; }
    return used;
  }

  return Object.freeze({ canPick, safeName, numbered, write });
});
