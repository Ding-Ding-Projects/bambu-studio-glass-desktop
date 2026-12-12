// SPDX-License-Identifier: AGPL-3.0-only
// The Melody creator's rules: a tune the printer plays through M1006 lines, with three voices
// per step. Follows the source fork's MelodyModel.hpp (src/slic3r/GUI/Melody), so a file saved
// here opens there and the other way round. No DOM here: the window and the main process both
// load it, and app/tests/melody-creator.test.cjs runs it on its own.
//
// Each M1006 line is one time step: (A, B, L), (C, D, M) and (E, F, N) are the pitch, the
// duration in ticks and the volume (0 to 100) of a voice, and a pitch of 0 keeps that voice
// silent. The creator keeps MIDI note numbers; the printer's scale starts at C1 = 1, so the
// wire pitch is the note number less 23. One firmware tick is ten milliseconds.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgMelodyModel = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_STEPS = 256;
  const MAX_PITCH = 127;
  const MAX_TICKS = 255;
  const MAX_VOLUME = 100;
  const MIN_TICK_MS = 5;
  const MAX_TICK_MS = 1000;
  const MAX_NAME = 64;
  const PRINTER_LOW = 24;   // C1
  const PRINTER_HIGH = 95;  // B6
  const START_MARKER = ';===== melody start =====';
  const END_MARKER = ';===== melody end =====';
  const NAME_PREFIX = '; melody name: ';
  const SCHEMA = 'bambustudio-melody/1';
  const FILE_LIMIT = 256 * 1024;

  const int = (v) => (typeof v === 'number' && Number.isInteger(v) ? v : NaN);
  const voice = (pitch = 0, ticks = 10, volume = 100) => ({ pitch, ticks, volume });
  const silentStep = (ticks = 10) => ({ voices: [voice(0, ticks, 0), voice(0, ticks, 0), voice(0, ticks, 0)] });
  const copyStep = (s) => ({ voices: s.voices.map((v) => ({ ...v })) });
  const blank = () => ({ name: '', tickMs: 10, steps: [] });

  // ---------- Checks ----------
  // The first problem with a tune, or '' when there is none. forPrinter also asks for notes
  // the printer can play.
  function problem(melody, forPrinter = false) {
    const m = melody || blank();
    if (!Array.isArray(m.steps) || !m.steps.length) return 'no-steps';
    if (m.steps.length > MAX_STEPS) return 'too-many-steps';
    if (typeof m.name !== 'string' || [...m.name].length > MAX_NAME) return 'name-too-long';
    const t = int(m.tickMs);
    if (!(t >= MIN_TICK_MS && t <= MAX_TICK_MS)) return 'tick-length';
    for (const step of m.steps) {
      if (!step || !Array.isArray(step.voices) || step.voices.length !== 3) return 'pitch';
      for (const v of step.voices) {
        const p = int(v.pitch), k = int(v.ticks), vol = int(v.volume);
        if (!(p >= 0 && p <= MAX_PITCH)) return 'pitch';
        if (forPrinter && p !== 0 && (p < PRINTER_LOW || p > PRINTER_HIGH)) return 'printer-pitch';
        if (!(k >= 0 && k <= MAX_TICKS)) return 'ticks';
        if (!(vol >= 0 && vol <= MAX_VOLUME)) return 'volume';
      }
    }
    return '';
  }
  const PROBLEM_TEXT = {
    'no-steps': 'Add at least one step.',
    'too-many-steps': `A melody can have at most ${MAX_STEPS} steps.`,
    'name-too-long': `The name can have at most ${MAX_NAME} characters.`,
    'tick-length': `The tick length must be between ${MIN_TICK_MS} and ${MAX_TICK_MS} milliseconds.`,
    pitch: 'Every note must be between C#-1 and G9, or empty for silence.',
    'printer-pitch': 'The printer plays C1 to B6. Move notes outside that range before sending or copying.',
    ticks: `Every duration must be between 0 and ${MAX_TICKS} ticks.`,
    volume: 'Every volume must be between 0 and 100.',
  };
  const problemText = (code) => PROBLEM_TEXT[code] || '';

  // ---------- Note names ----------
  const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  // 60 -> "C4", 61 -> "C#4", 0 -> "" (silent).
  function noteName(pitch) {
    if (!(pitch > 0 && pitch <= MAX_PITCH)) return '';
    return NAMES[pitch % 12] + String(Math.floor(pitch / 12) - 1);
  }
  // "C4" -> 60, "c#4" -> 61, "Db4" -> 61, "r", "-" or "" -> 0 (silent), anything else -> -1.
  function noteNumber(text) {
    const s = String(text == null ? '' : text).replace(/[ \t]/g, '');
    if (s === '' || s === 'r' || s === 'R' || s === '-') return 0;
    const m = /^([A-Ga-g])([#sbf]?)(-?\d+)$/.exec(s);
    if (!m) return -1;
    const base = { A: 9, B: 11, C: 0, D: 2, E: 4, F: 5, G: 7 }[m[1].toUpperCase()];
    const semitone = base + (m[2] === '#' || m[2] === 's' ? 1 : m[2] === 'b' || m[2] === 'f' ? -1 : 0);
    const pitch = (Number(m[3]) + 1) * 12 + semitone;
    return pitch >= 1 && pitch <= MAX_PITCH ? pitch : -1;
  }

  // ---------- G-code ----------
  const wirePitch = (midi) => (midi === 0 ? 0 : midi - 23);
  // The block the printer plays: motors on, queue drained, the tune, then the motors released,
  // inside markers that the source fork's creator finds again on import.
  function toGcode(melody) {
    if (problem(melody, true)) return '';
    const out = [START_MARKER];
    if (melody.name) out.push(NAME_PREFIX + melody.name.replace(/[\r\n]+/g, ' '));
    out.push('M17', 'M400 S1', 'M1006 S1');
    for (const step of melody.steps) {
      const [a, c, e] = step.voices;
      out.push(`M1006 A${wirePitch(a.pitch)} B${a.ticks} L${a.volume} C${wirePitch(c.pitch)} D${c.ticks} M${c.volume} E${wirePitch(e.pitch)} F${e.ticks} N${e.volume}`);
    }
    out.push('M1006 W', 'M18', END_MARKER);
    return out.join('\n') + '\n';
  }
  // The same commands without the comment lines, as the printer gets them live.
  const toPrinterGcode = (melody) => toGcode(melody).split('\n').filter((l) => l.trim() && !l.trim().startsWith(';')).map((l) => l + '\n').join('');

  // Reads every M1006 note line of text (a stock start G-code, a finish G-code or a block written
  // above) into steps; S1 and W lines are skipped, and a "; melody name:" line sets the name.
  // Returns null when no note line was found.
  function parseGcode(text, name = '') {
    const steps = [];
    let found = false;
    let master = [100, 100, 100];
    const LETTERS = ['A', 'B', 'L', 'C', 'D', 'M', 'E', 'F', 'N'];
    for (let line of String(text || '').split('\n')) {
      line = line.replace(/\r$/, '').replace(/^[ \t]+/, '');
      if (!line) continue;
      if (line.startsWith(NAME_PREFIX)) { name = line.slice(NAME_PREFIX.length).replace(/[ \t]+$/, ''); continue; }
      if (!line.startsWith('M1006')) continue;
      const semi = line.indexOf(';');
      if (semi >= 0) line = line.slice(0, semi);
      const values = new Array(9).fill(0);
      const have = new Array(9).fill(false);
      for (const word of line.slice(5).trim().split(/\s+/)) {
        if (word.length < 2) continue;
        const k = LETTERS.indexOf(word[0].toUpperCase());
        if (k < 0 || !/^-?\d+$/.test(word.slice(1))) continue;
        values[k] = Number(word.slice(1)); have[k] = true;
      }
      if (!have[0] && !have[3] && !have[6]) {
        if (line.trim() === 'M1006 S1') master = [100, 100, 100];
        for (let v = 0; v < 3; v++) if (have[3 * v + 2]) master[v] = Math.min(100, Math.max(0, values[3 * v + 2]));
        continue;
      }
      let valid = true, any = false;
      for (const k of [0, 3, 6]) {
        // A missing voice queues no time; an explicit zero pitch queues a rest.
        if (!have[k] && !have[k + 1]) continue;
        if (!have[k] || !have[k + 1] || values[k] < 0 || values[k] > 72 || values[k + 1] < 0 || values[k + 1] > MAX_TICKS) { valid = false; break; }
        if (!have[k + 2] && values[k] !== 0) values[k + 2] = master[k / 3];
        if (values[k] !== 0) values[k] += 23;
        any = true;
      }
      if (!valid || !any) continue;
      steps.push({ voices: [voice(values[0], values[1], values[2]), voice(values[3], values[4], values[5]), voice(values[6], values[7], values[8])] });
      found = true;
    }
    return found ? { name, steps } : null;
  }

  // ---------- Quick notation ----------
  // Space-separated notes such as "c4 d4/8 e4/20 r/5 g#4": /n is the length in ticks (10 when
  // left out) and r is a rest. Every note goes to the first voice at full volume.
  // Returns { steps } or { bad: n }, the number of the first word that could not be read.
  function parseNotation(text, defaultTicks = 10) {
    const steps = [];
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    for (let i = 0; i < words.length; i++) {
      let note = words[i], ticks = defaultTicks;
      const slash = note.indexOf('/');
      if (slash >= 0) {
        const t = note.slice(slash + 1);
        if (!/^\d+$/.test(t) || Number(t) < 1 || Number(t) > MAX_TICKS) return { bad: i + 1 };
        ticks = Number(t); note = note.slice(0, slash);
      }
      const pitch = noteNumber(note);
      if (pitch < 0) return { bad: i + 1 };
      steps.push({ voices: [voice(pitch, ticks, pitch ? MAX_VOLUME : 0), voice(0, ticks, 0), voice(0, ticks, 0)] });
    }
    return { steps };
  }

  // ---------- Files ----------
  // The source fork's own small format, so a tune moves between the two apps.
  function toJson(melody) {
    const rows = melody.steps.map((s) => '    [' + s.voices.map((v) => `[${v.pitch}, ${v.ticks}, ${v.volume}]`).join(', ') + ']');
    return `{\n  "schema": "${SCHEMA}",\n  "name": ${JSON.stringify(melody.name || '')},\n  "tick_ms": ${melody.tickMs},\n  "steps": [\n${rows.join(',\n')}${rows.length ? '\n' : ''}  ]\n}\n`;
  }
  // Reads what toJson writes; unknown keys are skipped. Throws with a reason on bad input.
  function fromJson(text) {
    if (typeof text !== 'string') throw new Error('This is not a melody file.');
    if (text.length > FILE_LIMIT) throw new Error('The file is too big to be a melody.');
    let raw;
    try { raw = JSON.parse(text); } catch { throw new Error('This is not a melody file.'); }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Array.isArray(raw.steps)) throw new Error('This is not a melody file.');
    if (raw.schema !== undefined && raw.schema !== SCHEMA) throw new Error('This melody file is from a newer version.');
    const out = { name: typeof raw.name === 'string' ? raw.name : '', tickMs: raw.tick_ms === undefined ? 10 : int(raw.tick_ms), steps: [] };
    for (const row of raw.steps) {
      if (!Array.isArray(row) || row.length !== 3) throw new Error('This is not a melody file.');
      const voices = row.map((v) => {
        if (!Array.isArray(v) || v.length !== 3 || !v.every((n) => Number.isInteger(n))) throw new Error('This is not a melody file.');
        return voice(v[0], v[1], v[2]);
      });
      out.steps.push({ voices });
    }
    const p = problem(out);
    if (p && p !== 'no-steps') throw new Error(problemText(p));
    return out;
  }

  // A tune that came from outside this file (the window, a saved draft): copied into plain
  // numbers, or null when it cannot be one. No steps is allowed, for a tune being started.
  function clean(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.steps) || raw.steps.length > MAX_STEPS) return null;
    const out = { name: typeof raw.name === 'string' ? raw.name : '', tickMs: int(raw.tickMs), steps: [] };
    for (const s of raw.steps) {
      if (!s || !Array.isArray(s.voices) || s.voices.length !== 3) return null;
      out.steps.push({ voices: s.voices.map((v) => voice(int(v && v.pitch), int(v && v.ticks), int(v && v.volume))) });
    }
    // A tune with no steps yet is still checked for its name and tick length.
    return problem(out.steps.length ? out : { ...out, steps: [silentStep()] }) ? null : out;
  }

  // ---------- Timing and sound ----------
  const stepMs = (step, tickMs) => Math.max(0, ...step.voices.map((v) => v.ticks)) * tickMs;
  // Each voice keeps its own clock, as the printer does.
  function totalMs(melody) {
    const t = [0, 0, 0];
    for (const s of melody.steps) s.voices.forEach((v, i) => { t[i] += v.ticks * melody.tickMs; });
    return Math.max(...t);
  }
  const frequency = (pitch) => 440 * Math.pow(2, (pitch - 69) / 12);
  // The notes to play, voice by voice, as { voice, at, ms, hz, gain } in milliseconds.
  function schedule(melody) {
    const out = [];
    for (let ch = 0; ch < 3; ch++) {
      let at = 0;
      for (const s of melody.steps) {
        const v = s.voices[ch];
        const ms = v.ticks * melody.tickMs;
        if (v.pitch > 0 && v.volume > 0 && v.ticks > 0) out.push({ voice: ch, at, ms, hz: frequency(v.pitch), gain: v.volume / 100 });
        at += ms;
      }
    }
    return out.sort((a, b) => a.at - b.at || a.voice - b.voice);
  }
  // Where each step starts, by the first voice's clock, for the playing highlight.
  function stepStarts(melody) {
    let at = 0;
    return melody.steps.map((s) => { const here = at; at += s.voices[0].ticks * melody.tickMs; return here; });
  }
  const lengthText = (ms) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);

  // ---------- Starting points ----------
  // The stock tunes of the Bambu Lab start and finish G-code, and a scale, as the source fork
  // carries them. Read through parseGcode like any import.
  const PRESETS = [
    { id: 'x1_start', name: 'Bambu Lab X1 start', notes:
      'M1006 A0 B10 L100 C37 D10 M60 E37 F10 N60\nM1006 A0 B10 L100 C41 D10 M60 E41 F10 N60\nM1006 A0 B10 L100 C44 D10 M60 E44 F10 N60\n' +
      'M1006 A0 B10 L100 C0 D10 M60 E0 F10 N60\nM1006 A46 B10 L100 C43 D10 M70 E39 F10 N100\nM1006 A0 B10 L100 C0 D10 M60 E0 F10 N100\n' +
      'M1006 A43 B10 L100 C0 D10 M60 E39 F10 N100\nM1006 A0 B10 L100 C0 D10 M60 E0 F10 N100\nM1006 A41 B10 L100 C0 D10 M100 E41 F10 N100\n' +
      'M1006 A44 B10 L100 C0 D10 M100 E44 F10 N100\nM1006 A49 B10 L100 C0 D10 M100 E49 F10 N100\nM1006 A0 B10 L100 C0 D10 M100 E0 F10 N100\n' +
      'M1006 A48 B10 L100 C44 D10 M60 E39 F10 N100\nM1006 A0 B10 L100 C0 D10 M60 E0 F10 N100\nM1006 A44 B10 L100 C0 D10 M90 E39 F10 N100\n' +
      'M1006 A0 B10 L100 C0 D10 M60 E0 F10 N100\nM1006 A46 B10 L100 C43 D10 M60 E39 F10 N100\n' },
    { id: 'x1_finish', name: 'Bambu Lab X1 finish', notes:
      'M1006 A0 B20 L100 C37 D20 M40 E42 F20 N60\nM1006 A0 B10 L100 C44 D10 M60 E44 F10 N60\nM1006 A0 B10 L100 C46 D10 M80 E46 F10 N80\n' +
      'M1006 A44 B20 L100 C39 D20 M60 E48 F20 N60\nM1006 A0 B10 L100 C44 D10 M60 E44 F10 N60\nM1006 A0 B10 L100 C0 D10 M60 E0 F10 N60\n' +
      'M1006 A0 B10 L100 C39 D10 M60 E39 F10 N60\nM1006 A0 B10 L100 C0 D10 M60 E0 F10 N60\nM1006 A0 B10 L100 C44 D10 M60 E44 F10 N60\n' +
      'M1006 A0 B10 L100 C0 D10 M60 E0 F10 N60\nM1006 A0 B10 L100 C39 D10 M60 E39 F10 N60\nM1006 A0 B10 L100 C0 D10 M60 E0 F10 N60\n' +
      'M1006 A0 B10 L100 C48 D10 M60 E44 F10 N100\nM1006 A0 B10 L100 C0 D10 M60 E0 F10 N100\nM1006 A49 B20 L100 C44 D20 M100 E41 F20 N100\n' +
      'M1006 A0 B20 L100 C0 D20 M60 E0 F20 N100\nM1006 A0 B20 L100 C37 D20 M30 E37 F20 N60\n' },
    { id: 'a1_start', name: 'Bambu Lab A1 start', notes:
      'M1006 A0 B10 L100 C37 D10 M60 E37 F10 N60\nM1006 A0 B10 L100 C41 D10 M60 E41 F10 N60\nM1006 A0 B10 L100 C44 D10 M60 E44 F10 N60\n' +
      'M1006 A0 B10 L100 C0 D10 M60 E0 F10 N60\nM1006 A43 B10 L100 C46 D10 M70 E39 F10 N80\nM1006 A0 B10 L100 C0 D10 M60 E0 F10 N80\n' +
      'M1006 A0 B10 L100 C43 D10 M60 E39 F10 N80\nM1006 A0 B10 L100 C0 D10 M60 E0 F10 N80\nM1006 A0 B10 L100 C41 D10 M80 E41 F10 N80\n' +
      'M1006 A0 B10 L100 C44 D10 M80 E44 F10 N80\nM1006 A0 B10 L100 C49 D10 M80 E49 F10 N80\nM1006 A0 B10 L100 C0 D10 M80 E0 F10 N80\n' +
      'M1006 A44 B10 L100 C48 D10 M60 E39 F10 N80\nM1006 A0 B10 L100 C0 D10 M60 E0 F10 N80\nM1006 A0 B10 L100 C44 D10 M80 E39 F10 N80\n' +
      'M1006 A0 B10 L100 C0 D10 M60 E0 F10 N80\nM1006 A43 B10 L100 C46 D10 M60 E39 F10 N80\n' },
    { id: 'a1_mini_start', name: 'Bambu Lab A1 mini start', notes:
      'M1006 A0 B0 L100 C37 D10 M100 E37 F10 N100\nM1006 A0 B0 L100 C41 D10 M100 E41 F10 N100\nM1006 A0 B0 L100 C44 D10 M100 E44 F10 N100\n' +
      'M1006 A0 B10 L100 C0 D10 M100 E0 F10 N100\nM1006 A43 B10 L100 C39 D10 M100 E46 F10 N100\nM1006 A0 B0 L100 C0 D10 M100 E0 F10 N100\n' +
      'M1006 A0 B0 L100 C39 D10 M100 E43 F10 N100\nM1006 A0 B0 L100 C0 D10 M100 E0 F10 N100\nM1006 A0 B0 L100 C41 D10 M100 E41 F10 N100\n' +
      'M1006 A0 B0 L100 C44 D10 M100 E44 F10 N100\nM1006 A0 B0 L100 C49 D10 M100 E49 F10 N100\nM1006 A0 B0 L100 C0 D10 M100 E0 F10 N100\n' +
      'M1006 A44 B10 L100 C39 D10 M100 E48 F10 N100\nM1006 A0 B0 L100 C0 D10 M100 E0 F10 N100\nM1006 A0 B0 L100 C39 D10 M100 E44 F10 N100\n' +
      'M1006 A0 B0 L100 C0 D10 M100 E0 F10 N100\nM1006 A43 B10 L100 C39 D10 M100 E46 F10 N100\n' },
    { id: 'h2d_start', name: 'Bambu Lab H2D start', notes:
      'M1006 A53 B9 L99 C53 D9 M99 E53 F9 N99\nM1006 A56 B9 L99 C56 D9 M99 E56 F9 N99\nM1006 A61 B9 L99 C61 D9 M99 E61 F9 N99\n' +
      'M1006 A53 B9 L99 C53 D9 M99 E53 F9 N99\nM1006 A56 B9 L99 C56 D9 M99 E56 F9 N99\nM1006 A61 B18 L99 C61 D18 M99 E61 F18 N99\n' },
    { id: 'h2d_finish', name: 'Bambu Lab H2D finish', notes:
      'M1006 A53 B10 L99 C53 D10 M99 E53 F10 N99\nM1006 A57 B10 L99 C57 D10 M99 E57 F10 N99\nM1006 A0 B15 L0 C0 D15 M0 E0 F15 N0\n' +
      'M1006 A53 B10 L99 C53 D10 M99 E53 F10 N99\nM1006 A57 B10 L99 C57 D10 M99 E57 F10 N99\nM1006 A0 B15 L0 C0 D15 M0 E0 F15 N0\n' +
      'M1006 A48 B10 L99 C48 D10 M99 E48 F10 N99\nM1006 A0 B15 L0 C0 D15 M0 E0 F15 N0\nM1006 A60 B10 L99 C60 D10 M99 E60 F10 N99\n' },
    { id: 'c_major_scale', name: 'C major scale', notes:
      'M1006 A37 B10 L100 C0 D10 M0 E0 F10 N0\nM1006 A39 B10 L100 C0 D10 M0 E0 F10 N0\nM1006 A41 B10 L100 C0 D10 M0 E0 F10 N0\n' +
      'M1006 A42 B10 L100 C0 D10 M0 E0 F10 N0\nM1006 A44 B10 L100 C0 D10 M0 E0 F10 N0\nM1006 A46 B10 L100 C0 D10 M0 E0 F10 N0\n' +
      'M1006 A48 B10 L100 C0 D10 M0 E0 F10 N0\nM1006 A49 B20 L100 C0 D20 M0 E0 F20 N0\n' },
  ];
  function fromPreset(id) {
    const p = PRESETS.find((x) => x.id === id);
    if (!p) return null;
    const parsed = parseGcode(p.notes, p.name);
    return { name: p.name, tickMs: 10, steps: parsed ? parsed.steps : [] };
  }

  return {
    MAX_STEPS, MAX_PITCH, MAX_TICKS, MAX_VOLUME, MIN_TICK_MS, MAX_TICK_MS, MAX_NAME, PRINTER_LOW, PRINTER_HIGH,
    START_MARKER, END_MARKER, SCHEMA, FILE_LIMIT, PRESETS,
    blank, voice, silentStep, copyStep, problem, problemText, noteName, noteNumber,
    toGcode, toPrinterGcode, parseGcode, parseNotation, toJson, fromJson, clean,
    stepMs, totalMs, frequency, schedule, stepStarts, lengthText, fromPreset,
  };
});
