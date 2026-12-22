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

  // The notes as the printer plays them: the engine repeats a tune of fewer than 20 entries twice
  // (tune_block in the fork), so the preview and the shown length do too.
  const played = (notes) => (notes.length >= 20 ? notes : [...notes, ...notes]);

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

  // One stage's tune in a theme. Year-round is each stage's usual tune; a season gives its pick for
  // the stage, else another tune of that season for the stage, else the stage's usual tune.
  function themeTune(stage, season) {
    const s = byStage.get(stage);
    if (!s) return null;
    if (season && season !== 'classic') {
      const own = C.tunes.filter((t) => t.stage === stage && t.season === season);
      const best = own.find((t) => t.recommended) || own[0];
      if (best) return best.id;
    }
    return s.defaultTune || (tunesOf(stage)[0] || null);
  }
  // Fill silent stages: a tune of the chosen theme for every stage that plays nothing now. A stage
  // that already has a melody, is on Random or plays the printer's own melody keeps it.
  function fillSilent(picks, r, ctx = {}, own = {}, season = 'classic') {
    const out = {};
    for (const row of checklist(picks, r, ctx, own)) {
      if (row.on) continue;
      const id = themeTune(row.id, season);
      if (id) out[row.id] = id;
    }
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

  const ms = (id) => (byTune.has(id) ? played(byTune.get(id).notes).reduce((a, n) => a + n[1] * 10, 0) : 0);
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

  // ---------- Random stages ----------
  // A stage on Random plays a different tune from its own list at every slice. The state is
  // { stages: [stage ids], next: { stage: tune }, last: { stage: tune } }: next is the tune the
  // next slice plays (shown before slicing, so a preview is the truth), last the one before.
  const tunesOf = (stage) => C.tunes.filter((t) => t.stage === stage).map((t) => t.id);
  const canRandom = (stage) => byStage.has(stage) && tunesOf(stage).length >= 2;
  // A tune of the stage that is none of avoid. With too few tunes, only the first rule holds.
  function rollTune(stage, avoid = [], rand = Math.random) {
    const all = tunesOf(stage);
    const not = new Set((Array.isArray(avoid) ? avoid : [avoid]).filter(Boolean));
    let opts = all.filter((id) => !not.has(id));
    if (!opts.length && avoid && avoid[0]) opts = all.filter((id) => id !== avoid[0]);
    if (!opts.length) opts = all;
    if (!opts.length) return null;
    const r = Number(rand());
    return opts[Math.min(opts.length - 1, Math.max(0, Math.floor((Number.isFinite(r) ? r : 0) * opts.length)))];
  }
  const stageTune = (stage, id) => typeof id === 'string' && id !== 'silent' && isPick(stage, id);
  function cleanRandom(r) {
    const out = { stages: [], next: {}, last: {} };
    if (!r || typeof r !== 'object' || Array.isArray(r)) return out;
    const want = new Set(Array.isArray(r.stages) ? r.stages.filter((x) => typeof x === 'string') : []);
    out.stages = C.stages.map((s) => s.id).filter((id) => want.has(id) && canRandom(id));
    for (const id of out.stages) {
      if (r.next && stageTune(id, r.next[id])) out.next[id] = r.next[id];
      if (r.last && stageTune(id, r.last[id])) out.last[id] = r.last[id];
    }
    return out;
  }
  // Every random stage gets a next tune, never the one it played last.
  function readyRandom(r, rand = Math.random) {
    const out = cleanRandom(r);
    for (const id of out.stages) if (!out.next[id] || out.next[id] === out.last[id]) out.next[id] = rollTune(id, [out.last[id]], rand);
    return out;
  }
  function setRandom(r, stage, on, rand = Math.random) {
    const out = cleanRandom(r);
    if (on && canRandom(stage) && !out.stages.includes(stage)) out.stages = C.stages.map((s) => s.id).filter((id) => id === stage || out.stages.includes(id));
    if (!on) { out.stages = out.stages.filter((id) => id !== stage); delete out.next[stage]; delete out.last[stage]; }
    return readyRandom(out, rand);
  }
  // The picks a slice uses: the kept picks, with each random stage's next tune in its place.
  function slicePicks(picks, r) {
    const out = { ...clean(picks).picks };
    const ready = cleanRandom(r);
    for (const id of ready.stages) if (ready.next[id]) out[id] = ready.next[id];
    return out;
  }
  // After a slice: what it played becomes last, and each random stage rolls a new next.
  function afterSlice(r, rand = Math.random) {
    const out = readyRandom(r, rand);
    for (const id of out.stages) { out.last[id] = out.next[id]; out.next[id] = rollTune(id, [out.last[id]], rand); }
    return out;
  }
  // Preview next slice: a new next for each random stage, unlike the one shown and the last one.
  function rerollRandom(r, rand = Math.random) {
    const out = readyRandom(r, rand);
    for (const id of out.stages) out.next[id] = rollTune(id, [out.next[id], out.last[id]], rand);
    return out;
  }

  // The Melody creator's checklist: every stage, whether it plays something, and what.
  // own: the printer's own melodies in its start and end G-code ({ start: { name }, end: { name } }).
  function checklist(picks, r, ctx = {}, own = {}) {
    const ready = cleanRandom(r);
    return C.stages.map((s) => {
      const random = ready.stages.includes(s.id);
      const side = s.id === 'start' ? 'start' : s.id === 'print_finish' ? 'end' : '';
      const mine = side && own && own[side] ? (own[side].name || 'Untitled tune') : '';
      const now = effective(picks, s.id, ctx);
      const next = random ? ready.next[s.id] || '' : '';
      const on = random || now !== 'silent' || !!mine;
      const tune = random ? (next ? `Next slice: ${tuneName(next)}` : 'A new tune each slice')
        : now === 'silent' ? (mine ? `Your melody: ${mine}` : 'No melody, silent')
          : mine ? `${tuneName(now)}, then your melody ${mine}` : tuneName(now);
      return { id: s.id, name: stageName(s.id), on, random, canRandom: canRandom(s.id), next, now, own: mine, side, tune, usual: !random && now === s.defaultTune };
    });
  }

  return { catalog: C, FORMAT, words, tunesOf, canRandom, rollTune, cleanRandom, readyRandom, setRandom, slicePicks, afterSlice, rerollRandom, checklist, themeTune, fillSilent, stageName, tuneName, seasonName, isPick, clean, serialize, parse, effective, theme, stages, filter, played, ms, lengthText, hz, exportText, importText, diff };
});
