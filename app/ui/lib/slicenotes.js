// Slice notes: what the slicing engine found while it sliced, in the words Bambu Studio uses
// after a slice (GLCanvas3D warning notifications and Plater::get_slice_warning_string), with
// this app's names: Ink for filament, Ink Dispenser for AMS, hotend for nozzle.
// Shared by the window and the tests.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgSliceNotes = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // The engine's own sentences still say filament and AMS.
  function words(text) {
    return String(text == null ? '' : text)
      .replace(/\bAMS\b/g, 'Ink Dispenser')
      .replace(/\bFilaments\b/g, 'Inks').replace(/\bfilaments\b/g, 'Inks')
      .replace(/\bFilament\b/g, 'Ink').replace(/\bfilament\b/g, 'Ink')
      .replace(/\s+/g, ' ').trim();
  }
  const list = (v) => (Array.isArray(v) ? v : []);
  const count = (n) => Number.isInteger(n) && n >= 0;
  // Bambu Studio names the nozzles of a two-hotend printer left (extruder 0) and right (extruder 1).
  const hotend = (i) => (i === 0 ? 'left hotend' : i === 1 ? 'right hotend' : `hotend ${Number(i) + 1}`);
  const inkList = (ids) => ids.map((i) => Number(i) + 1).join(', ');
  const inkWord = (ids) => (ids.length === 1 ? 'Ink' : 'Inks');

  // GCodeProcessorResult::warnings, as Plater::get_slice_warning_string words them.
  const KNOWN = {
    the_actual_nozzle_hrc_smaller_than_the_required_nozzle_hrc: 'The hotend hardness an Ink needs is higher than the hotend this printer has by default. Fit a hardened steel hotend or pick another Ink, or the hotend will wear or be damaged.',
    not_support_traditional_timelapse: 'Instant timelapse can leave marks on the surface. Smooth timelapse is recommended (Process, Others, Special mode, Timelapse).',
    not_generate_timelapse: '',
    smooth_timelapse_without_prime_tower: 'Smooth timelapse is on but the prime tower is off, which can cause print defects. Turn the prime tower on, slice again and print.',
  };
  // GCodeCheckResult::error_code bits that have no list of Inks of their own.
  const CHECK_BITS = [
    [1 << 2, 'error', 'A G-code path goes beyond the boundary of the plate.'],
    [1 << 3, 'error', 'A G-code path goes beyond the max print height.'],
    [1 << 11, 'warn', "The total printed weight exceeds this printer's recommended capacity and may cause slower printing or print defects."],
  ];

  const plain = (v) => String(v == null ? '' : v).replace(/[^\w .+\-]/g, '').slice(0, 40);
  const PLATE_CHECKS = {
    'mix-pla-petg': () => 'PLA and PETG Inks are mixed on this plate. Adjust the settings for that mix (Bambu Lab wiki) to avoid print quality problems.',
    brittle: (p) => `A brittle Ink is on this plate${p.type ? ` (${plain(p.type)})` : ''}. Place the models at the centre of the plate and keep the Ink path short to avoid breaks.`,
    'no-prime-tower': () => 'The prime tower improves multi-colour print quality and is recommended.',
    mixture: (p) => `Mixing ${plain(p.first) || 'these Inks'} with ${plain(p.second) || 'each other'} in one print is not recommended.`,
    'tpu-nozzle-many': (p) => `The ${plain(p.nozzle) || 'TPU'} nozzle does not support automatic Ink switching. Change the nozzle type or move the Inks to other nozzles and slice again.`,
    'high-temp-wrapping': (p) => `Risk of nozzle clumping with the high-temperature Ink on this plate${list(p.types).length ? ` (${list(p.types).map(plain).join(', ')})` : ''}. Turning on clumping detection is recommended.`,
    'mixed-single-nozzle': () => 'A mixed-colour Ink on a single-nozzle printer needs many Ink changes and flushes, which can waste Ink and clog the nozzle or waste chute.',
    'flush-zero': () => 'Some flushing volumes are set to 0. Multi-colour prints may mix colours in the models. Check the flushing volumes.',
  };

  function notes(result) {
    const r = result && typeof result === 'object' ? result : {};
    const out = [];
    const seen = new Set();
    const add = (id, level, text) => {
      const t = words(text);
      if (!t || seen.has(t)) return;
      seen.add(t);
      out.push({ id, level, text: t });
    };

    if (r.conflict && typeof r.conflict === 'object') {
      const layer = Number(r.conflict.layer);
      add('conflict', 'error', `G-code paths cross at layer ${Number.isFinite(layer) ? layer + 1 : '?'}. Move those objects further apart (${words(r.conflict.object1) || 'an object'} and ${words(r.conflict.object2) || 'another object'}).`);
    }
    if (r.toolpath_outside === true) add('toolpath-outside', 'error', 'A G-code path goes beyond the boundary of the plate.');
    const code = Number(r.gcode_check) || 0;
    // The per-hotend lists also hold plate-wide misses; Bambu Studio names hotends only when bit 0 or 1 is set.
    for (const e of code & 1 ? list(r.gcode_check_area) : []) {
      const ids = list(e && e.filaments).filter(count);
      if (!ids.length) continue;
      const where = hotend(Number(e.extruder));
      add('area', 'error', `${inkWord(ids)} ${inkList(ids)} ${ids.length === 1 ? 'is' : 'are'} on the ${where}, but the G-code path goes beyond what the ${where} can reach.`);
    }
    for (const e of code & 2 ? list(r.gcode_check_height) : []) {
      const ids = list(e && e.filaments).filter(count);
      if (!ids.length) continue;
      const where = hotend(Number(e.extruder));
      add('height', 'error', `${inkWord(ids)} ${inkList(ids)} ${ids.length === 1 ? 'is' : 'are'} on the ${where}, but the G-code path goes higher than the ${where} can print.`);
    }
    // Bits 0 and 1 come with the lists above; an engine that sent only the bits still gets a note.
    if (code & 1 && !list(r.gcode_check_area).length) add('area', 'error', 'A G-code path goes beyond what one of the hotends can reach.');
    if (code & 2 && !list(r.gcode_check_height).length) add('height', 'error', 'A G-code path goes higher than one of the hotends can print.');
    for (const [bit, level, text] of CHECK_BITS) if (code & bit) add(`check-${bit}`, level, text);
    const unprintable = list(r.unprintable_filaments).filter(count);
    if (unprintable.length) add('first-layer', 'error', `${inkWord(unprintable)} ${inkList(unprintable)} cannot be printed straight onto this plate's surface.`);
    // The plate notes Bambu Studio shows beside the 3D view (GLCanvas3D, the PartPlate checks).
    for (const c of list(r.plate_checks)) {
      if (!c || typeof c !== 'object') continue;
      const p = c.params && typeof c.params === 'object' ? c.params : {};
      const text = PLATE_CHECKS[c.id] ? PLATE_CHECKS[c.id](p) : '';
      if (text) add(`plate-${c.id}`, 'warn', text);
    }
    for (const w of list(r.slice_warnings)) {
      if (!w || typeof w !== 'object') continue;
      const msg = String(w.msg || '');
      const text = Object.prototype.hasOwnProperty.call(KNOWN, msg) ? KNOWN[msg] : msg;
      add(`engine-${msg || 'note'}`, Number(w.level) >= 2 ? 'error' : Number(w.level) === 1 ? 'warn' : 'info', text);
    }
    for (const w of list(r.step_warnings)) {
      if (!w || typeof w !== 'object') continue;
      add('step', w.critical ? 'warn' : 'info', w.text);
    }
    for (const w of list(r.warnings)) if (typeof w === 'string') add('engine', 'warn', w);
    const rank = { error: 0, warn: 1, info: 2 };
    return out.sort((a, b) => rank[a.level] - rank[b.level]);
  }

  // The one line the slice card shows above its list.
  function headline(items) {
    const errors = items.filter((n) => n.level === 'error').length;
    const warns = items.filter((n) => n.level === 'warn').length;
    if (!items.length) return '';
    if (errors) return `${errors} ${errors === 1 ? 'problem' : 'problems'} to fix before printing`;
    if (warns) return `${warns} ${warns === 1 ? 'thing' : 'things'} to check before printing`;
    return `${items.length} ${items.length === 1 ? 'note' : 'notes'} from the slicer`;
  }

  // Bambu Studio will not send or export a plate whose slice left a toolpath outside the plate,
  // set any G-code check bit but the weight warning, or put an Ink on a surface it cannot print on
  // (PartPlate::is_slice_result_ready_for_print). Crossing paths may still print.
  function blocks(result) {
    const r = result && typeof result === 'object' ? result : {};
    const code = (Number(r.gcode_check) || 0) & ~(1 << 11);
    if (r.toolpath_outside === true) return 'A G-code path goes beyond the boundary of the plate. Move the objects onto the plate and slice again.';
    if (code & 1 || code & 4) return 'A G-code path goes beyond what a hotend can reach. Move the objects, or put their Inks on the other hotend, and slice again.';
    if (code & 2 || code & 8) return 'A G-code path goes higher than a hotend can print. Make the objects shorter, or put their Inks on the other hotend, and slice again.';
    if (code) return 'The slicer found a problem with this plate. Fix the problems it lists and slice again.';
    if (Array.isArray(r.unprintable_filaments) && r.unprintable_filaments.length) return "An Ink on this plate cannot be printed straight onto the plate's surface. Pick another plate type or Ink and slice again.";
    return '';
  }

  return { notes, headline, words, blocks };
});
