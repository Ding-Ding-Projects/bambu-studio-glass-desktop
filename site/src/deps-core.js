// The downloads a Windows build fetches, read from build.manifest.json, and checks of a file or a
// receipt against them. Used by the Downloads tab on the Tools page and by its tests. No network.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BSG_DEPS = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LABELS = { node: 'Node.js', cmake: 'CMake', gh: 'GitHub CLI', slicer: 'Slicing engine' };
  const WHY = {
    node: 'Runs the app\'s build and packaging scripts.',
    cmake: 'Configures and builds the C++ engine.',
    gh: 'Publishes a release, only when you ask build-installer.bat to.',
    slicer: 'The prebuilt slicing engine the app ships with.',
  };
  const HEX = /^[0-9a-f]{64}$/;

  const isHex = (s) => HEX.test(String(s || '').trim().toLowerCase());
  const tidyHex = (s) => String(s || '').trim().toLowerCase().replace(/^sha-?256[:=\s]*/, '').replace(/\s+/g, '');
  const baseName = (url) => {
    const path = String(url || '').split(/[?#]/)[0];
    return decodeURIComponent(path.slice(path.lastIndexOf('/') + 1));
  };

  // Every pinned download in the manifest: the tools, then the slicing engine.
  const fromManifest = (m) => {
    if (!m || typeof m !== 'object') return { root: '', list: [] };
    const root = String(m.toolchainRoot || '');
    const list = [];
    const add = (id, t) => {
      if (!t || typeof t !== 'object' || !isHex(t.sha256) || !/^https:\/\//.test(String(t.url || ''))) return;
      list.push({
        id,
        label: LABELS[id] || id,
        why: WHY[id] || '',
        version: String(t.version || ''),
        url: String(t.url),
        file: baseName(t.url),
        sha256: String(t.sha256).toLowerCase(),
        check: String(t.check || ''),
        folder: root ? `${root}\\${id}-${t.version}` : '',
      });
    };
    for (const [id, t] of Object.entries(m.tools || {})) add(id, t);
    add('slicer', m.slicer);
    return { root, list };
  };

  // What a hashed file is. name and size are only used to say more.
  const matchFile = (list, file) => {
    const hex = tidyHex(file && file.hex);
    const name = String((file && file.name) || '');
    const byHash = list.find((t) => t.sha256 === hex);
    if (byHash) return { kind: 'match', tool: byHash, nameOk: !name || name === byHash.file };
    const byName = list.find((t) => t.file === name);
    if (byName) return { kind: 'mismatch', tool: byName, hex };
    return { kind: 'unknown', hex };
  };

  // A typed or pasted SHA-256, with or without a tool chosen.
  const matchHex = (list, text, id) => {
    const hex = tidyHex(text);
    if (!hex) return { kind: 'empty' };
    if (!HEX.test(hex)) return { kind: 'bad', text: 'A SHA-256 is 64 letters and digits, 0 to 9 and a to f.' };
    const tool = id ? list.find((t) => t.id === id) : null;
    if (tool) return tool.sha256 === hex ? { kind: 'match', tool } : { kind: 'mismatch', tool, hex };
    const any = list.find((t) => t.sha256 === hex);
    return any ? { kind: 'match', tool: any } : { kind: 'unknown', hex };
  };

  // The .receipt.json that download-dependencies.ps1 writes in each tool's folder.
  const readReceipt = (list, text) => {
    let r;
    try { r = JSON.parse(String(text).replace(/^﻿/, '')); } catch (e) { return { kind: 'bad', text: 'This is not a receipt: it is not JSON.' }; }
    if (!r || typeof r !== 'object' || typeof r.name !== 'string' || !isHex(r.archiveSha256)) {
      return { kind: 'bad', text: 'This is not a receipt: it has no tool name or no archiveSha256.' };
    }
    const tool = list.find((t) => t.id === r.name);
    const got = { name: r.name, version: String(r.version || ''), sha256: String(r.archiveSha256).toLowerCase(), at: String(r.at || '') };
    if (!tool) return { kind: 'unknown', got };
    if (got.sha256 === tool.sha256 && got.version === tool.version) return { kind: 'current', tool, got };
    return { kind: 'stale', tool, got };
  };

  return { LABELS, WHY, isHex, tidyHex, baseName, fromManifest, matchFile, matchHex, readReceipt };
});
