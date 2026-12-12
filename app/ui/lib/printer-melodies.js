// SPDX-License-Identifier: AGPL-3.0-only
// "Add to start G-code" and "Add to end G-code" from the Melody creator. The source fork writes
// the creator's block (between ";===== melody start =====" and ";===== melody end =====") into
// the printer preset's start or end G-code, and its slicing library then plays that block in
// place of the start or finish tune (apply_print_start_melody and apply_print_finish_melody in
// src/libslic3r/GCode/LubricateRoutine.cpp). Here the block is kept for each printer preset and
// put into the sliced G-code where the slicing library would have played it:
//   start: in place of the start tune the library wrote ("; start melody: <id>" and its notes),
//          or at the top of the printing commands when that tune was silent;
//   end:   in place of the printer's own finish tune, or of the finish cue the library wrote,
//          or after the last printing command when neither is there.
// No DOM here: the main process runs it on every slice and the tests run it on their own.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgPrinterMelodies = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const START_MARKER = ';===== melody start =====';
  const END_MARKER = ';===== melody end =====';
  const SIDES = ['start', 'end'];

  // The fork's melody_insert_block: replace the marker block, or append when there is none.
  function insertBlock(gcode, block) {
    const text = String(gcode || '');
    const start = text.indexOf(START_MARKER);
    const end = start < 0 ? -1 : text.indexOf(END_MARKER, start);
    if (start >= 0 && end >= 0) {
      let stop = end + END_MARKER.length;
      if (text[stop] === '\n') stop += 1;
      return { text: text.slice(0, start) + block + text.slice(stop), replaced: true };
    }
    return { text: (text && !text.endsWith('\n') ? text + '\n' : text) + block, replaced: false };
  }

  // Splits text into lines that keep their line ends, with each line's start offset.
  function lines(text) {
    const out = [];
    for (let pos = 0; pos < text.length;) {
      const nl = text.indexOf('\n', pos);
      const next = nl < 0 ? text.length : nl + 1;
      out.push({ pos, next, line: text.slice(pos, next) });
      pos = next;
    }
    return out;
  }
  const command = (line) => {
    const i = line.indexOf(';');
    return (i < 0 ? line : line.slice(0, i)).trim();
  };

  // The fork's replace_vendor_melody: a printer's own start or finish tune sits under a comment
  // such as ";=====printer finish sound=========", then M17, M400 S1 or M104 lines, then
  // "M1006 S1", note lines and "M1006 W". Returns null when there is no such tune.
  function replaceVendor(text, finish, replacement) {
    const marker = finish ? 'printerfinishsound' : 'printerstartsound';
    let armed = false;
    let sequence = -1;
    for (const { pos, next, line } of lines(text)) {
      const t = line.trim();
      if (!t) continue;
      if (t[0] === ';') {
        if (sequence < 0) {
          const bare = t.replace(/[;=\s]/g, '');
          armed = bare === marker || (!finish && bare === 'startprintersound');
        }
        continue;
      }
      const c = command(t);
      if (sequence >= 0) {
        if (c === 'M1006 W') return text.slice(0, sequence) + replacement + text.slice(next);
        if (!c.startsWith('M1006 ')) { sequence = -1; armed = false; }
      } else if (armed && c === 'M1006 S1') {
        sequence = pos;
      } else if (c !== 'M17' && c !== 'M400 S1' && !c.startsWith('M104 ')) {
        armed = false;
      }
    }
    return null;
  }

  // A tune the slicing library wrote under a comment of its own ("; start melody: copper_sunrise",
  // "; print melody: print_finish"): that comment line through its "M1006 W".
  function replaceTagged(text, test, replacement) {
    const all = lines(text);
    for (let i = 0; i < all.length; i++) {
      if (!test(all[i].line.trim())) continue;
      for (let j = i + 1; j < all.length && j < i + 600; j++) {
        const c = command(all[j].line);
        if (c === 'M1006 W') return text.slice(0, all[i].pos) + replacement + text.slice(all[j].next);
        if (c && c !== 'M17' && c !== 'M400 S1' && !c.startsWith('M1006 ')) break;
      }
    }
    return null;
  }

  // A creator block already in the sliced file (a start G-code that carried one) is left alone.
  const hasBlock = (text) => { const s = text.indexOf(START_MARKER); return s >= 0 && text.indexOf(END_MARKER, s) >= 0; };
  const firstLine = (text, re) => lines(text).find((l) => re.test(l.line.trim()));

  function placeStart(text, block) {
    const tagged = replaceTagged(text, (t) => /^; start melody: \S+$/.test(t), block);
    if (tagged !== null) return { text: tagged, how: 'replaced-tune' };
    const vendor = replaceVendor(text, false, block);
    if (vendor !== null) return { text: vendor, how: 'replaced-tune' };
    const at = firstLine(text, /^; EXECUTABLE_BLOCK_START\b/) || firstLine(text, /^; CONFIG_BLOCK_END\b/) || firstLine(text, /^; HEADER_BLOCK_END\b/);
    if (at) return { text: text.slice(0, at.next) + block + text.slice(at.next), how: 'added' };
    return { text: block + text, how: 'added' };
  }

  function placeEnd(text, block) {
    const vendor = replaceVendor(text, true, block);
    if (vendor !== null) return { text: vendor, how: 'replaced-tune' };
    const cue = replaceTagged(text, (t) => t === '; print melody: print_finish', block);
    if (cue !== null) return { text: cue, how: 'replaced-tune' };
    const at = firstLine(text, /^; EXECUTABLE_BLOCK_END\b/);
    if (at) return { text: text.slice(0, at.pos) + block + text.slice(at.pos), how: 'added' };
    return { text: (text && !text.endsWith('\n') ? text + '\n' : text) + block, how: 'added' };
  }

  // blocks: { start, end }, each the creator's G-code (MM.toGcode) or empty.
  // Returns the new text and, for each side, how the block went in (or null).
  function apply(text, blocks) {
    let out = String(text || '');
    const done = { start: null, end: null };
    const b = blocks || {};
    if (b.start || b.end) {
      if (hasBlock(out)) return { text: out, start: null, end: null, skipped: 'The sliced G-code already holds a melody block.' };
    }
    if (b.start) { const r = placeStart(out, b.start); out = r.text; done.start = r.how; }
    if (b.end) { const r = placeEnd(out, b.end); out = r.text; done.end = r.how; }
    return { text: out, ...done };
  }

  return { START_MARKER, END_MARKER, SIDES, insertBlock, replaceVendor, replaceTagged, apply };
});
