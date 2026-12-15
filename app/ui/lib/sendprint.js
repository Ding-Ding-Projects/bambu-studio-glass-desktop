// Send print: the wording and the small rules of the Send print window (which printer,
// which Ink goes to which Ink Dispenser slot, what runs before the print, what the banner
// says). Shared by the page and the tests. It never touches a file, a printer or the network.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./printer-models.js'));
  else root.BsgSend = factory(root.BsgPrinterModels);
})(typeof self !== 'undefined' ? self : this, function (Models) {
  'use strict';

  const BUSY = ['RUNNING', 'PREPARE', 'PAUSE', 'SLICING'];
  const STATE_WORD = { IDLE: 'idle', FINISH: 'idle', FAILED: 'idle', RUNNING: 'printing', PREPARE: 'preparing', PAUSE: 'paused', SLICING: 'slicing', OFFLINE: 'not connected' };

  const baseName = (p) => String(p || '').split(/[\\/]/).pop();
  function kindOf(p) {
    const m = /\.(gcode|3mf)$/i.exec(String(p || ''));
    return m ? m[1].toLowerCase() : null;
  }
  const jobNameFrom = (p) => baseName(p).replace(/\.(gcode|3mf)$/i, '');

  // An unavailable list must never look like an empty workshop or select a
  // different machine after a refresh in an already-reviewed print dialog.
  function savedPrinters(list, selected = null) {
    if (!Array.isArray(list)) return 'unavailable';
    const ids = new Set();
    for (const p of list) {
      if (![p?.id, p?.host, p?.serial].every((v) => typeof v === 'string' && v.trim()) || ids.has(p.id)) return 'unavailable';
      ids.add(p.id);
    }
    if (selected && !list.some((p) => p.id === selected.id && p.serial === selected.serial && p.host === selected.host &&
      p.binding === selected.binding && p.model === selected.model && p.model_id === selected.model_id && p.printer_type === selected.printer_type)) return 'changed';
    return 'ok';
  }

  function fmtTime(sec) {
    const s = Math.round(Number(sec) || 0);
    if (s <= 0) return '';
    if (s < 60) return `${s} s`;
    const h = Math.floor(s / 3600);
    const m = Math.round((s % 3600) / 60);
    return h ? `${h} h ${m} min` : `${m} min`;
  }
  const fmtGrams = (g) => (Number(g) > 0 ? `${Number(g).toFixed(1)} g` : '');
  function fmtBytes(n) {
    const b = Number(n) || 0;
    if (b >= 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
    if (b >= 1024) return `${Math.round(b / 1024)} KB`;
    return `${b} bytes`;
  }

  // One line for a printer in the list: its name and what it is doing now.
  function printerLine(p, connected) {
    const st = connected ? ((p.status && p.status.state) || 'IDLE') : 'OFFLINE';
    const word = STATE_WORD[st] || 'idle';
    return { label: `${Models.label(p)} (${word})`, state: st, busy: BUSY.includes(st), connected: !!connected };
  }

  const norm = (s) => String(s || '').trim().toLowerCase();

  // CIE Lab and DeltaE76, as Bambu Studio's calc_color_distance (GuiColor.cpp) measures two colours.
  function lab(hex) {
    const m = /^#?([0-9a-f]{6})/i.exec(String(hex || ''));
    if (!m) return null;
    const n = parseInt(m[1], 16);
    const lin = (c) => { const v = c / 255; return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92; };
    const [r, g, b] = [lin((n >> 16) & 255), lin((n >> 8) & 255), lin(n & 255)];
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const x = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047);
    const y = f(r * 0.2126 + g * 0.7152 + b * 0.0722);
    const z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }
  function colourDistance(a, b) {
    const p = lab(a), q = lab(b);
    if (!p || !q) return 1000;
    return Math.min(1000, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
  }

  // The first guess for each Ink, as Bambu Studio's ams_filament_mapping makes it (DevMapping.cpp):
  // the tray's Ink type must match; a tray of the same Ink class (GFA00 and so on) ranks before one of
  // the type alone, and the nearest colour decides between equals. A tray on the other extruder of a
  // two-extruder printer cannot feed it. The closest pair over all Inks is picked first, then the next.
  // Each tray is used once; null where nothing fits.
  const CLASS = 10000, TYPE_ONLY = 20000;
  function pairDistance(ink, tray) {
    if (!ink.type || norm(ink.type) !== norm(tray.type)) return null;
    // filament_map 1 is the left extruder (the printer's extruder 1), 2 the right (extruder 0).
    if ((ink.map === 1 || ink.map === 2) && (tray.extruder === 0 || tray.extruder === 1) && tray.extruder !== (ink.map === 1 ? 1 : 0)) return null;
    const sameClass = !!ink.idx && !!tray.idx && ink.idx === tray.idx;
    return colourDistance(ink.colour, tray.colour) + (sameClass ? CLASS : TYPE_ONLY);
  }
  function autoMap(inks, trays) {
    const list = inks || [];
    const usable = (trays || []).filter((t) => !t.empty);
    const out = list.map(() => null);
    const taken = new Set();
    for (;;) {
      let best = null;
      list.forEach((ink, n) => {
        if (out[n] !== null) return;
        for (const t of usable) {
          if (taken.has(t.index)) continue;
          const d = pairDistance(ink, t);
          if (d !== null && (!best || d < best.d)) best = { n, t, d };
        }
      });
      if (!best) break;
      out[best.n] = best.t.index;
      taken.add(best.t.index);
    }
    return out;
  }

  // What the printer takes: one entry for each Ink slot of the file, in slot order, -1 where unused.
  function mappingArray(inks, picks) {
    const max = (inks || []).reduce((a, i) => Math.max(a, Number(i.slot) || 0), 0);
    const arr = Array.from({ length: max }, () => -1);
    (inks || []).forEach((ink, n) => {
      const slot = Number(ink.slot);
      const pick = picks ? picks[n] : null;
      if (slot >= 1 && Number.isInteger(pick)) arr[slot - 1] = pick;
    });
    return arr;
  }

  // A plain colour word for a hex colour: the nearest of a short list, so two trays of the same Ink can be told apart.
  const NAMED = [['white', 244, 244, 244], ['black', 20, 20, 20], ['grey', 128, 128, 128], ['red', 210, 40, 40], ['orange', 240, 130, 30],
    ['yellow', 240, 210, 40], ['green', 30, 170, 70], ['teal', 0, 150, 140], ['blue', 40, 90, 210], ['purple', 130, 60, 180],
    ['pink', 240, 130, 180], ['brown', 120, 75, 40], ['beige', 220, 200, 160]];
  function colourName(hex) {
    const m = /^#?([0-9a-f]{6})/i.exec(String(hex || ''));
    if (!m) return '';
    const n = parseInt(m[1], 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    let best = NAMED[0]; let bd = Infinity;
    for (const c of NAMED) { const d = (c[1] - r) ** 2 * 2 + (c[2] - g) ** 2 * 4 + (c[3] - b) ** 2 * 3; if (d < bd) { bd = d; best = c; } }
    return best[0];
  }

  function trayLabel(t) {
    if (!t) return 'No slot';
    const what = [t.name || t.type, colourName(t.colour)].filter(Boolean).join(', ');
    return t.empty ? `${t.label}, empty` : `${t.label}: ${what || 'unknown Ink'}`;
  }

  // Provenance belongs to the exported job. Opening a file never inherits the current Prepare choice.
  function preparation(from, mode) {
    const startupMode = from === 'full' && ['normal', 'express', 'super-express'].includes(mode) ? mode : null;
    const fast = startupMode === 'express' || startupMode === 'super-express';
    return { startupMode, fast };
  }

  function setupOptions(preparation, three, values) {
    return {
      ...(preparation.startupMode ? { startupMode: preparation.startupMode } : {}),
      levelling: !preparation.fast && (!three || values.levelling),
      flowCali: !preparation.fast && three && values.flowCali,
    };
  }

  // What happens before the print, in one sentence.
  function plan({ kind, start = true, levelling = true, flowCali = false, timelapse = false } = {}) {
    if (!start) return 'The file is uploaded and waits on the printer. Nothing starts.';
    if (kind !== '3mf') return 'The print starts as soon as the upload finishes. A G-code file runs as it is, with its own start sequence.';
    const steps = [];
    if (levelling) steps.push('bed levelling');
    if (flowCali) steps.push('flow calibration');
    const first = steps.length ? `${steps.join(' and ').replace(/^./, (c) => c.toUpperCase())} ${steps.length > 1 ? 'run' : 'runs'} first. ` : '';
    return `${first}The print starts when the upload finishes${timelapse ? ', and the chamber camera records a timelapse' : ''}.`;
  }

  // The line above Send: ok, a warning that still lets the person send, or a stop.
  function banner({ printer, connected, kind, useAms, inks, picks, trays, nozzleFile, hotends, from, fast, slicedFor } = {}) {
    if (!printer) return { tone: 'danger', stop: true, text: 'Use Quick add printer to save a printer on this network.' };
    if (!kind) return { tone: 'danger', stop: true, text: 'Only .gcode and .3mf files can be sent to a printer.' };
    if (fast && !Models.compatible(printer, Models.profile(slicedFor), connected)) {
      return { tone: 'danger', stop: true, text: 'Quick preparation requires a matching printer and nozzle. Select the sliced model or reslice for this printer.' };
    }
    const line = printerLine(printer, connected);
    if (line.busy) return { tone: 'danger', stop: true, text: `${printer.name} is ${STATE_WORD[line.state]}. Wait until it finishes, or queue this plate.` };
    if (kind === '3mf' && useAms && (inks || []).length) {
      if (!(trays || []).length) return { tone: 'warn', stop: !!connected, text: connected ? `${printer.name} reports no Ink Dispenser. Turn off Use the Ink Dispenser to print from the outside spool.` : 'Send connects first, then reads the Ink Dispenser slots.' };
      const missing = (inks || []).filter((_, n) => !Number.isInteger(picks && picks[n])).length;
      if (missing) return { tone: 'warn', stop: true, text: `Pick a slot for ${missing === 1 ? 'one more Ink' : `${missing} more Inks`}, or turn off Use the Ink Dispenser.` };
    }
    // Hotends, checked as Bambu Studio checks them before a print: each extruder the plate uses
    // needs a hotend of the sliced size and flow type; the right one of a printer with a hotend
    // rack may take it from the rack instead.
    const need = (hotends || []).length ? hotends : nozzleFile > 0 ? [{ extruder: 0, diameter: Number(nozzleFile), flow: null }] : [];
    const check = connected || (printer.status && (printer.status.nozzles || printer.status.nozzleDiameter)) ? Models.hotendCheck(printer, need) : null;
    if (check && !check.ok) {
      const p0 = check.problems[0];
      const side = (need.length > 1 || p0.extruder === 1) ? `${Models.sideOf(p0.extruder)} ` : '';
      const have = p0.have && Models.holds(p0.have) ? Models.describe(p0.have) : '';
      const want = Models.wanted(p0.need);
      if (p0.why === 'rack') {
        return { tone: 'danger', stop: true, text: `No hotend on ${printer.name}, mounted or in the rack, is a ${want} one, which this plate was sliced for. Put one in the rack, or reslice for the hotends it has.` };
      }
      if (p0.why === 'none') return { tone: 'danger', stop: true, text: `${printer.name} reports no hotend on its ${side}extruder, and this plate uses it. Fit a ${want} hotend, or reslice.` };
      if (p0.why === 'unknown') return { tone: 'warn', stop: false, text: `${printer.name} cannot read the hotend on its ${side}extruder. Check that it is a ${want} hotend before sending, or read it again on the printer screen.` };
      return { tone: 'danger', stop: true, text: `The ${side}hotend does not match. This plate was sliced for ${want}, and ${printer.name} has ${have}. Reslice for that hotend, or change it.` };
    }
    // Nozzle hardness, as Bambu Studio warns: an Ink harder than the hotend that prints it wears
    // the hotend. Sending stays allowed.
    const s0 = check && check.ok && (check.soft || [])[0];
    const softText = s0 ? `${s0.need.ink || 'This Ink'} is harder than the ${s0.have.rack ? `${s0.have.label} ` : (need.length > 1 || s0.extruder === 1) ? `${Models.sideOf(s0.extruder)} ` : ''}hotend (${s0.have.material}). It can wear the hotend, which leads to Ink leaks and uneven flow. A hardened steel hotend is safer for it.` : '';
    if (check && check.ok && check.rack) {
      const mounted = (printer.status.nozzles || []).find((n) => n.id === 0);
      const now = mounted && Models.holds(mounted) ? `a ${Models.describe(mounted)} hotend` : 'no hotend';
      if (kind === '3mf') return { tone: softText ? 'warn' : 'ok', stop: false, text: `${printer.name} has ${now} mounted and picks the ${Models.wanted(need.find((h) => h.extruder === 0) || need[0])} one from its rack (${check.rack.label}) for this print.${softText ? ` ${softText}` : ''}` };
      return { tone: 'warn', stop: false, text: `${printer.name} has ${now} mounted. The one this plate needs is in its rack (${check.rack.label}). A G-code file may not change it, so mount ${check.rack.label} on the printer screen first, or send the .3mf project so the printer picks it.${softText ? ` ${softText}` : ''}` };
    }
    if (softText) return { tone: 'warn', stop: false, text: softText };
    if (from === 'walls-only') return { tone: 'warn', stop: false, text: 'This G-code comes from the built-in walls-only slicer. It has no printer start sequence and may not print well.' };
    if (!connected) return { tone: 'ok', stop: false, text: `Send connects to ${printer.name} first, then uploads.` };
    return { tone: 'ok', stop: false, text: `Ready to send to ${printer.name}.` };
  }

  function sentNote({ kind, start, levelling, flowCali }) {
    if (!start) return 'The file is on the printer. Start it from the printer screen when you are ready.';
    if (kind === '3mf') {
      const steps = [];
      if (levelling) steps.push('Bed levelling');
      if (flowCali) steps.push('flow calibration');
      return `${steps.length ? `${steps.join(' and ')} ${steps.length > 1 ? 'run' : 'runs'} first, then the print starts. ` : 'The print is starting. '}Watch it on Device.`;
    }
    return 'The print is starting. Watch it on Device.';
  }

  // What the Device page's Ink Dispenser card shows, from the trays a printer reports.
  function dispenser(trays) {
    const all = Array.isArray(trays) ? trays : [];
    const slots = all.filter((t) => t.index !== 254);
    const outside = all.find((t) => t.index === 254) || null;
    const units = [...new Set(slots.map((t) => t.unit))].length;
    const loaded = slots.filter((t) => !t.empty).length;
    const hums = slots.map((t) => t.humidity).filter((h) => typeof h === 'number');
    const hum = hums.length ? Math.max(...hums) : null;
    const air = hum === null ? 'The printer does not report the humidity inside.'
      : `Humidity ${Math.round(hum)} %, ${hum <= 20 ? 'dry' : hum <= 40 ? 'fine' : 'damp: dry the Ink before printing'}.`;
    const chip = !slots.length ? 'None found' : `${loaded} of ${slots.length} slots loaded`;
    const remain = (t) => (typeof t.remain === 'number' && t.remain >= 0 && t.remain <= 100 ? t.remain : null);
    const rows = all.map((t) => ({
      index: t.index,
      label: t.label,
      empty: !!t.empty,
      colour: t.colour || '',
      title: t.empty ? 'Empty' : [t.name || t.type || 'Ink', colourName(t.colour)].filter(Boolean).join(', '),
      name: t.empty ? 'Empty' : (t.name || t.type || 'Ink'),
      colourText: t.empty ? '' : colourName(t.colour),
      type: t.empty ? '' : (t.type || ''),
      remain: t.empty ? null : remain(t),
      search: [t.label, t.name, t.type, colourName(t.colour), t.empty ? 'empty' : 'loaded'].filter(Boolean).join(' '),
    }));
    const note = !slots.length ? (outside ? 'Only the outside spool is set up.' : 'This printer reports no Ink Dispenser.')
      : `${units === 1 ? 'One Ink Dispenser' : `${units} Ink Dispensers`}${outside ? ', plus the outside spool' : ''}. The amount left is the printer's own guess.`;
    return { rows, units, loaded, slots: slots.length, humidity: hum, damp: hum !== null && hum > 40, air, chip, note };
  }

  return { savedPrinters, preparation, setupOptions, BUSY, colourName, dispenser, kindOf, jobNameFrom, baseName, fmtTime, fmtGrams, fmtBytes, printerLine, autoMap, mappingArray, trayLabel, plan, banner, sentNote };
});
