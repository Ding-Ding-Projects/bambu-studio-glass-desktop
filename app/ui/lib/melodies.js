// SPDX-License-Identifier: AGPL-3.0-only
// Print melodies: the tune the printer plays at each print stage. The rules here are
// shared by the window and the main process, so a pick is checked the same way in both.
// The tunes come from the source fork (melody-catalog.js); a pick is a tune of that
// stage, or 'silent'. Picks are kept with the app's settings, so the next project
// starts with them, and can be saved to a file and read back.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./melody-catalog.js'));
  else root.BsgMelody = factory(root.BsgMelodyCatalog);
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';
  const FORMAT = 'bambu-studio-glass-melodies';
  const MAX_FILE = 256 * 1024;
  const byStage = new Map(C.stages.map((s) => [s.id, s]));
  const byTune = new Map(C.tunes.map((t) => [t.id, t]));
  const bySeason = new Map(C.seasons.map((s) => [s.id, s]));

  // This app says Ink, never filament.
  const words = (s) => String(s).replace(/\bfilament\b/g, 'Ink').replace(/\bFilament\b/g, 'Ink').replace(/\bAMS\b/g, 'Ink Dispenser')
    .replace(/^Ink load and ink dispense$/, 'Ink load and dispense');

  const stageName = (id) => (byStage.has(id) ? words(byStage.get(id).name) : '');
  const tuneName = (id) => (id === 'silent' ? 'Silent' : byTune.has(id) ? words(byTune.get(id).name) : '');
  const seasonName = (id) => (bySeason.has(id) ? bySeason.get(id).name : '');

  function isPick(stage, id) {
    if (!byStage.has(stage)) return false;
    if (id === 'silent') return true;
    const t = byTune.get(id);
    return !!t && t.stage === stage;
  }

  // Keeps the picks that fit; counts the rest.
  function clean(picks) {
    const out = {};
    let dropped = 0;
    if (!picks || typeof picks !== 'object' || Array.isArray(picks)) return { picks: out, dropped: 0 };
    for (const [stage, id] of Object.entries(picks)) {
      if (typeof id === 'string' && isPick(stage, id)) out[stage] = id; else dropped += 1;
    }
    return { picks: out, dropped };
  }

  // The engine's own format: stage=tune pairs in stage order, separated by semicolons.
  function serialize(picks) {
    const { picks: ok } = clean(picks);
    return C.stages.filter((s) => ok[s.id]).map((s) => `${s.id}=${ok[s.id]}`).join(';');
  }
  function parse(text) {
    const picks = {};
    for (const pair of String(text || '').split(';')) {
      const i = pair.indexOf('=');
      if (i > 0 && isPick(pair.slice(0, i), pair.slice(i + 1))) picks[pair.slice(0, i)] = pair.slice(i + 1);
    }
    return picks;
  }

  // The tune a stage plays, as the engine works it out (resolve_score in the fork):
  // a pick wins; otherwise the lubrication settings can mute the start or set the
  // start and lubrication tunes; otherwise the stage's usual tune.
  function effective(picks, stage, ctx = {}) {
    if (picks && isPick(stage, picks[stage])) return picks[stage];
    if (!byStage.has(stage)) return 'silent';
    const lm = typeof ctx.lubricateMelody === 'string' ? ctx.lubricateMelody : 'truck_backup';
    const mode = typeof ctx.lubricateMode === 'boolean' ? ctx.lubricateMode : true;
    if (lm === 'silent' || (stage === 'start' && mode)) return 'silent';
    if ((stage === 'start' || stage === 'lubricate') && isPick(stage, lm)) return lm;
    return byStage.get(stage).defaultTune;
  }

  // A seasonal theme: the recommended tune of that set for each stage that has one.
  function theme(season) {
    const out = {};
    for (const t of C.tunes) if (t.recommended && t.season === season) out[t.stage] = t.id;
    return out;
  }

  // Every stage with the tune it plays now, the tune it would play after pending
  // changes, and whether that is its usual tune.
  function stages(picks, pending, ctx) {
    return C.stages.map((s) => {
      const now = effective(picks, s.id, ctx);
      const next = pending && pending[s.id] ? pending[s.id] : now;
      return { id: s.id, name: stageName(s.id), now, next, tune: tuneName(next), usual: next === s.defaultTune, changed: next !== now };
    });
  }

  const textOf = (t) => [words(t.name), ...t.aliases, t.nameYue, ...t.aliasesYue, stageName(t.stage), seasonName(t.season)].join(' ');
  function filter({ stage, season, children, test } = {}) {
    return C.tunes.filter((t) => (!stage || t.stage === stage) && (!season || t.season === season)
      && (!children || t.children) && (!test || test(textOf(t))));
  }

  const ms = (id) => (byTune.has(id) ? byTune.get(id).notes.reduce((a, n) => a + n[1] * 10, 0) : 0);
  const lengthText = (id) => { const s = Math.max(1, Math.round(ms(id) / 1000)); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; };
  const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

  function exportText(picks) {
    return JSON.stringify({ format: FORMAT, version: 1, picks: clean(picks).picks }, null, 2) + '\n';
  }
  // Checks a file before it replaces anything. A file from another app, a newer
  // version or one with no usable pick is refused with a reason.
  function importText(text) {
    if (typeof text !== 'string' || text.length > MAX_FILE) return { ok: false, error: 'This file is too big to be a melody file.' };
    let data;
    try { data = JSON.parse(text); } catch { return { ok: false, error: 'This file is not a melody file: it is not JSON.' }; }
    if (!data || data.format !== FORMAT) return { ok: false, error: 'This file is not a melody file from Bambu Studio Glass.' };
    if (data.version !== 1) return { ok: false, error: 'This melody file comes from a newer version of the app.' };
    const { picks, dropped } = clean(data.picks);
    const count = Object.keys(picks).length;
    if (!count) return { ok: false, error: dropped ? 'None of the tunes in this file is known to this version.' : 'This melody file has no picks in it.' };
    return { ok: true, picks, count, dropped };
  }

  function diff(a, b, ctx) {
    return C.stages.filter((s) => effective(a, s.id, ctx) !== effective(b, s.id, ctx)).length;
  }

  return { catalog: C, FORMAT, words, stageName, tuneName, seasonName, isPick, clean, serialize, parse, effective, theme, stages, filter, ms, lengthText, hz, exportText, importText, diff };
});
