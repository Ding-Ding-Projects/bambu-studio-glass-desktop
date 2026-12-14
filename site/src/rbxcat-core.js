// The shared model catalogue rule for Roblox games: every model in the catalogue, nested ones included,
// counts as used only with a native place in the game, a working interaction and evidence of it, and
// only while its original is in the manifest. A copy that only sits in storage never proves use.
// Pure functions, no DOM.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BSG_RBXCAT = api;
})(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  const STORAGE = /^\s*(game\.)?(ServerStorage|ReplicatedStorage|Lighting|StarterPack|ServerScriptService)\b/i;
  const HASH = /^[0-9a-f]{8,64}$/i;
  const isStorage = (dest) => STORAGE.test(String(dest || ''));
  const clean = (v) => String(v == null ? '' : v).trim();

  // One row, nested ones included: { name, destination, interaction, evidence, hash, note, nested: [] }
  const norm = (m) => ({
    name: clean(m && m.name) || 'Unnamed model',
    destination: clean(m && (m.destination || m.place)),
    interaction: clean(m && m.interaction),
    evidence: clean(m && m.evidence),
    hash: clean(m && (m.hash || m.original)).toLowerCase(),
    note: clean(m && m.note),
    nested: Array.isArray(m && m.nested) ? m.nested.map(norm) : [],
  });

  // What one model (and its nested ones) still needs.
  const judge = (m, manifest, opts = {}) => {
    const have = new Set((manifest || []).map((h) => String(h).toLowerCase()));
    const own = [];
    if (!m.hash || !have.has(m.hash)) own.push('Original missing from the manifest');
    if (!m.destination) own.push('No native place in the game');
    else if (isStorage(m.destination)) own.push(opts.countStorage ? 'Storage-only copy, refused as proof of use' : 'Only a storage copy, which never proves use');
    if (!m.interaction) own.push('No working interaction');
    if (!m.evidence) own.push('No evidence of the interaction');
    const nested = m.nested.map((n) => judge(n, manifest, opts));
    const nestedBad = nested.filter((n) => n.state !== 'integrated');
    const missingOriginal = own[0] === 'Original missing from the manifest';
    const state = missingOriginal ? 'unavailable' : own.length || nestedBad.length ? 'pending' : 'integrated';
    const needs = own.concat(nestedBad.map((n) => `Nested ${n.name}: ${n.state === 'unavailable' ? 'original missing' : 'not finished'}`));
    return { ...m, state, needs, nested };
  };

  const check = (ledger, opts = {}) => {
    const models = (ledger && ledger.models ? ledger.models : []).map(norm);
    const rows = models.map((m) => judge(m, ledger.manifest || [], opts));
    const flat = rows.flatMap((r) => [r, ...r.nested]);
    const count = (s) => rows.filter((r) => r.state === s).length;
    return {
      rows,
      total: rows.length,
      everything: flat.length,
      integrated: count('integrated'),
      pending: count('pending'),
      unavailable: count('unavailable'),
      storageRefused: flat.filter((r) => isStorage(r.destination)).length,
      passed: rows.length > 0 && rows.every((r) => r.state === 'integrated'),
    };
  };

  // Turning on "count a storage-only copy as used" is always refused; it changes nothing.
  const countStorage = () => ({ ok: false, reason: 'Refused: a storage-only row never proves use.' });

  // CSV with name,parent,destination,interaction,evidence,hash columns (parent names a nested model's owner),
  // or JSON {models, manifest}.
  const parse = (text, manifestText = '') => {
    const t = String(text || '').trim();
    const manifest = String(manifestText || '').split(/[\s,;]+/).map((h) => h.trim().toLowerCase()).filter((h) => HASH.test(h));
    if (t.startsWith('{') || t.startsWith('[')) {
      const j = JSON.parse(t);
      const models = Array.isArray(j) ? j : j.models;
      if (!Array.isArray(models)) throw new Error('The JSON has no models list.');
      return { models, manifest: Array.isArray(j.manifest) ? j.manifest.concat(manifest) : manifest };
    }
    const lines = t.split(/\r?\n/).filter((l) => l.trim());
    if (!lines.length) throw new Error('The ledger is empty.');
    const cells = (l) => { const out = []; let cur = ''; let q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map((c) => c.trim()); };
    const head = cells(lines[0]).map((h) => h.toLowerCase());
    const col = (n) => head.indexOf(n);
    if (col('name') < 0) throw new Error('The first line needs a name column.');
    const all = lines.slice(1).map(cells).map((c) => ({ name: c[col('name')], parent: col('parent') >= 0 ? c[col('parent')] : '', destination: c[col('destination')] || '', interaction: c[col('interaction')] || '', evidence: c[col('evidence')] || '', hash: c[col('hash')] || '', nested: [] }));
    const byName = new Map(all.filter((m) => !m.parent).map((m) => [m.name, m]));
    for (const m of all) if (m.parent) { const p = byName.get(m.parent); if (p) p.nested.push(m); else throw new Error(`${m.name} names a parent that is not in the ledger: ${m.parent}`); }
    return { models: [...byName.values()], manifest };
  };

  const toCsv = (ledger) => {
    const q = (v) => (/[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const rows = [['name', 'parent', 'destination', 'interaction', 'evidence', 'hash']];
    for (const m of (ledger.models || []).map(norm)) {
      rows.push([m.name, '', m.destination, m.interaction, m.evidence, m.hash]);
      for (const n of m.nested) rows.push([n.name, m.name, n.destination, n.interaction, n.evidence, n.hash]);
    }
    return rows.map((r) => r.map(q).join(',')).join('\n') + '\n';
  };

  const H = (n) => (n.toString(16).padStart(8, '0') + 'a1b2c3d4').slice(0, 16);
  const SAMPLE = {
    models: [
      { name: 'Water wheel mill', destination: 'Workspace.Village.Mill', interaction: 'Wheel turns the millstone when the river runs', evidence: 'mill-turning.png', hash: H(0x11), nested: [
        { name: 'Axle', destination: 'Workspace.Village.Mill.Axle', interaction: 'Spins with the wheel', evidence: 'mill-axle.png', hash: H(0x12) },
        { name: 'Millstone', destination: 'Workspace.Village.Mill.Stone', interaction: 'Grinds grain into flour', evidence: 'mill-flour.png', hash: H(0x13) },
      ] },
      { name: 'Market stall', destination: 'Workspace.Village.Market', interaction: 'Players buy bread at the counter', evidence: 'stall-buy.png', hash: H(0x21), nested: [
        { name: 'Lantern', destination: 'Workspace.Village.Market.Lantern', interaction: 'Lights up at dusk', evidence: 'lantern-dusk.png', hash: H(0x22) },
      ] },
      { name: 'Street lamp', destination: 'Workspace.Village.Road', interaction: 'Turns on at night', evidence: 'lamp-night.png', hash: H(0x31) },
      { name: 'Fishing boat', destination: 'Workspace.Harbour', interaction: '', evidence: '', hash: H(0x41), note: 'Restore not finished' },
      { name: 'Delivery cart', destination: 'Workspace.Village.Road', interaction: 'Carries flour from the mill to the stall', evidence: 'cart-route.png', hash: H(0x51), nested: [
        { name: 'Wheel set', destination: 'Workspace.Village.Road.Cart.Wheels', interaction: 'Rolls along the road', evidence: 'cart-wheels.png', hash: H(0x52) },
      ] },
      { name: 'Clock tower', destination: 'Workspace.Village.Square', interaction: 'Chimes on the hour', evidence: 'tower-chime.png', hash: H(0x61), note: 'Original missing from the manifest' },
      { name: 'Spare barrel', destination: 'ServerStorage.Props', interaction: 'None yet', evidence: 'barrel.png', hash: H(0x71), note: 'Copied into storage only' },
    ],
    manifest: [0x11, 0x12, 0x13, 0x21, 0x22, 0x31, 0x41, 0x51, 0x52, 0x71].map(H),
  };

  return { STORAGE, isStorage, norm, judge, check, countStorage, parse, toCsv, SAMPLE };
});
