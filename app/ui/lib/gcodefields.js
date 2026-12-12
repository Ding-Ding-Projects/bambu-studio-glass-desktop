// The printer's G-code fields for the Machine G-code page: their names, what each one does, the
// starting points an empty editor offers, and which edits go with a slice. No page code here.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgGcode = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  // The longest value one slice can carry for a field (the slicing bridge drops longer ones).
  const MAX_SENT = 2000;
  const PAUSE_LAYER = 42;

  const FIELDS = [
    { key: 'machine_start_gcode', label: 'Machine start G-code', short: 'Machine start', about: 'Runs once, before the first layer.' },
    { key: 'machine_end_gcode', label: 'Machine end G-code', short: 'Machine end', about: 'Runs once, after the last layer.' },
    { key: 'before_layer_change_gcode', label: 'Before layer change G-code', short: 'Before layer change', about: 'Runs right before the Z move of every layer.', layer: true },
    { key: 'layer_change_gcode', label: 'Layer change G-code', short: 'Layer change', about: 'Runs right after the Z move of every layer.', layer: true },
    { key: 'change_filament_gcode', label: 'Change Ink G-code', short: 'Change Ink', about: 'Runs each time the print swaps to another Ink.' },
    { key: 'machine_pause_gcode', label: 'Pause G-code', short: 'Pause', about: 'Runs where the print pauses.' },
    { key: 'time_lapse_gcode', label: 'Timelapse G-code', short: 'Timelapse', about: 'Runs where a timelapse picture is taken.' },
  ];
  const field = (key) => FIELDS.find((f) => f.key === key) || null;

  const normal = (text) => String(text == null ? '' : text).replace(/\r\n?/g, '\n');
  const isEmpty = (text) => normal(text).trim() === '';
  // Lines as the editor shows them, without a last empty one.
  function lines(text) {
    const t = normal(text);
    if (isEmpty(t)) return 0;
    const parts = t.split('\n');
    while (parts.length && parts[parts.length - 1].trim() === '') parts.pop();
    return parts.length;
  }
  const countLabel = (text) => {
    const n = lines(text);
    return n === 0 ? 'Empty' : `${n} ${n === 1 ? 'line' : 'lines'}`;
  };

  // The value a field has now: your edit for this printer if there is one, else the preset's.
  const current = (key, preset, edits) => (edits && Object.prototype.hasOwnProperty.call(edits, key) ? normal(edits[key]) : normal(preset && preset[key]));
  const changed = (key, preset, edits) => !!edits && Object.prototype.hasOwnProperty.call(edits, key) && normal(edits[key]) !== normal(preset && preset[key]);

  // A pause at one layer, put after the field's own lines. layer_num counts from 0.
  function pauseTemplate(base, pauseCode, layer = PAUSE_LAYER) {
    const head = normal(base).replace(/\s+$/, '');
    const pause = normal(pauseCode).trim() || 'M400 U1';
    return `${head ? `${head}\n` : ''}; pause at layer ${layer}\n{if layer_num == ${layer - 1}}\n${pause}\n{endif}\n`;
  }

  // What an empty editor offers, built only from the printer presets and these templates.
  function starts(key, { preset = {}, presetName = '', other = null } = {}) {
    const f = field(key);
    if (!f) return [];
    const out = [];
    const own = normal(preset[key]);
    if (!isEmpty(own)) {
      out.push({ id: 'preset', title: 'Printer default', about: `Exactly the ${countLabel(own)} Reset to defaults writes for ${f.label}.`, text: own, note: 'Sets nothing else' });
    }
    if (other && !isEmpty(other.value)) {
      out.push({ id: 'other', title: `From ${other.label || other.printer}`, about: `${f.label} as the ${other.label || other.printer} preset has it.`, text: normal(other.value), note: 'Check it suits this printer before you print' });
    }
    if (f.layer) {
      out.push({ id: 'pause', title: 'Template: pause at a layer', about: `${isEmpty(own) ? 'A' : 'The printer default plus a'} pause at layer ${PAUSE_LAYER} from the pause template.`, text: pauseTemplate(own, preset.machine_pause_gcode), note: `Change ${PAUSE_LAYER} after applying` });
    }
    out.push({ id: 'comment', title: 'A plain comment', about: 'One comment line, so the field is empty on purpose and says why.', text: `; ${f.label} left empty on purpose${presetName ? ` for ${presetName}` : ''}\n`, note: 'Runs nothing' });
    return out;
  }

  // The edits that go with a slice, and those too long to go. Only changed fields count.
  function overrides(preset, edits) {
    const set = {};
    const long = [];
    for (const f of FIELDS) {
      if (!changed(f.key, preset, edits)) continue;
      const v = normal(edits[f.key]);
      if (v.length > MAX_SENT || v.includes('\0')) long.push(f.key); else set[f.key] = v;
    }
    return { set, long };
  }

  // The stored edits: { printers: { name: { key: text } } }. Anything else is dropped.
  function tidyStore(raw) {
    const out = { printers: {} };
    const src = raw && typeof raw === 'object' && raw.printers && typeof raw.printers === 'object' ? raw.printers : {};
    for (const [name, edits] of Object.entries(src)) {
      if (!name || typeof edits !== 'object' || !edits) continue;
      const keep = {};
      for (const f of FIELDS) if (typeof edits[f.key] === 'string') keep[f.key] = normal(edits[f.key]).slice(0, 200000);
      if (Object.keys(keep).length) out.printers[name] = keep;
    }
    return out;
  }

  // Local history, newest first, 60 kept.
  function pushHistory(list, entry, max = 60) {
    const clean = { at: Number(entry.at) || Date.now(), text: String(entry.text || '').slice(0, 200) };
    return [clean, ...(Array.isArray(list) ? list : [])].slice(0, max);
  }

  return { FIELDS, MAX_SENT, PAUSE_LAYER, field, normal, isEmpty, lines, countLabel, current, changed, pauseTemplate, starts, overrides, tidyStore, pushHistory };
}));
