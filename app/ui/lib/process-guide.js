// What the info button above each process setting explains: a longer explanation, a worked
// example, guided steps, and a playground that works out what a value means without touching the
// project. Shared by the window and the tests. Every number the playground shows is worked out
// here from the value tried and the project's own values; nothing is measured from a print.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgProcessGuide = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // The part the layer playground counts for: a fixed sample, named in every result.
  const SAMPLE_HEIGHT = 20;
  const fix = (n, d = 2) => String(Number(Number(n).toFixed(d)));
  const secs = (s) => (s >= 90 ? `${fix(s / 60, 1)} min` : `${fix(s, 1)} s`);

  // play.kind: 'number' (a slider over the value), 'choice' (one line per choice) or 'switch'.
  const GUIDE = {
    layer_height: {
      what: 'How tall each printed layer is. Thinner layers hide the stepped look on curves and slopes, but a part needs more of them, so the print takes longer.',
      example: `a ${SAMPLE_HEIGHT} mm tall part needs 100 layers at 0.20 mm and about 167 at 0.12 mm.`,
      steps: ['Decide what matters more for this part: speed or a smooth surface.', 'Try a value in the playground and compare the layer count.', 'Slice, check the time in Preview, then keep the value or press Reset.'],
      play: { kind: 'number', from: 0.08, to: 0.32, result: (v) => `${Math.ceil(SAMPLE_HEIGHT / v - 1e-9)} layers for a ${SAMPLE_HEIGHT} mm tall part` },
    },
    initial_layer_print_height: {
      what: 'The height of the very first layer only. A slightly thicker first layer grips the plate better and forgives a plate that is not perfectly level.',
      example: 'a first layer of 0.24 mm sticks more easily than 0.16 mm on a plate that is a little uneven.',
      steps: ['Raise it a little if corners lift; lower it if the first layer looks squashed or rough.'],
      play: { kind: 'number', from: 0.1, to: 0.4, result: (v) => (v >= 0.24 ? `${fix(v)} mm: grips better, the first line shows a little more` : `${fix(v)} mm: a finer bottom, it needs a level plate`) },
    },
    line_width: {
      what: 'How wide each printed line is when no other width applies. Wider lines are stronger and faster to lay down; narrower lines show finer detail.',
      example: 'with a 0.4 mm nozzle, 0.42 mm is the usual width; 0.5 mm makes sturdier parts.',
      steps: ['Keep it near the nozzle size unless you have a reason.', 'Go wider for strength, narrower for small text and fine detail.'],
      play: { kind: 'number', from: 0.2, to: 1, result: (v) => `${Math.floor(10 / v + 1e-9)} lines side by side across a 10 mm face` },
    },
    seam_position: {
      what: 'Where each outer wall starts and ends. That spot leaves a small mark, so this decides whether the marks line up in one place or spread out.',
      example: 'Back hides the seam on the side of a bracket that faces the wall; Random avoids a line down a round cup.',
      steps: ['Pick the side people will not see, then look for the seam line in Preview.'],
      play: { kind: 'choice', lines: { nearest: 'Each layer starts where the nozzle is closest: short moves, seams may wander.', aligned: 'Seams line up into one straight line.', back: 'Seams go to the back of the part.', random: 'No line; small marks are spread all over.' } },
    },
    ironing_type: {
      what: 'After a top surface, the hot nozzle passes over it again with almost no Ink flowing, to smooth it flat. Good for lids and labels, slow on large tops.',
      example: 'ironing the flat top of a name tag removes the visible top lines and adds a few minutes.',
      steps: ['Turn it on for flat tops that people touch or read.', 'Choose Topmost surface if only the very top needs it.'],
      play: { kind: 'choice', lines: { 'no ironing': 'No ironing: top lines stay visible.', top: 'Every top surface is smoothed.', topmost: 'Only the highest surface is smoothed.', solid: 'Every solid layer is smoothed: the slowest choice.' } },
    },
    wall_loops: {
      what: 'How many lines make the outside of each layer. More loops make a part stronger against bending and screws, and use more time and Ink.',
      example: 'a bracket that takes a screw holds better with 4 loops; a display model is fine with 2.',
      steps: ['Think about how the part is loaded: screws, bending or display only.', 'Try a count in the playground and see how thick the walls get.', 'Slice and keep it, or press Reset.'],
      play: { kind: 'number', from: 1, to: 8, result: (v, ctx) => `Walls ${fix(v * ctx.lineWidth)} mm thick with ${fix(ctx.lineWidth)} mm lines` },
    },
    top_shell_layers: {
      what: 'How many solid layers close the top of the print. Too few can leave gaps over the infill; more make a stronger, smoother top.',
      example: 'a flat lid with 15% infill usually needs at least 5 top layers to close without gaps.',
      steps: ['Raise it if you see infill showing through the top.'],
      play: { kind: 'number', from: 0, to: 12, result: (v, ctx) => (v === 0 ? 'No solid top: the inside stays open' : `${fix(v * ctx.layerHeight)} mm of solid top at ${fix(ctx.layerHeight)} mm layers`) },
    },
    bottom_shell_layers: {
      what: 'How many solid layers make the bottom of the print, before the infill starts.',
      example: '3 bottom layers are enough for most parts; a watertight base wants more.',
      steps: ['Raise it for parts that must hold water or take weight on their base.'],
      play: { kind: 'number', from: 0, to: 12, result: (v, ctx) => (v === 0 ? 'No solid bottom' : `${fix(v * ctx.layerHeight)} mm of solid bottom at ${fix(ctx.layerHeight)} mm layers`) },
    },
    sparse_infill_density: {
      what: 'How full the inside of the part is. More infill is stronger and heavier, and takes longer and uses more Ink.',
      example: '15% suits most parts; a part that takes load does better with 30% to 40%.',
      steps: ['Pick how the part is used: looks, everyday use or load.', 'Try a value in the playground.', 'Slice and check the Ink use in Preview.'],
      play: { kind: 'number', from: 0, to: 100, result: (v) => (v === 0 ? 'Hollow inside, walls and shells only' : v < 10 ? 'Light: for looks only' : v <= 25 ? 'Everyday parts' : v <= 50 ? 'Strong parts that take load' : 'Very strong and heavy') },
    },
    sparse_infill_pattern: {
      what: 'The shape the inside is printed in. Some shapes are quick, some are strong in every direction, some use little Ink.',
      example: 'Gyroid is strong in every direction; Lightning only holds up the top and uses the least Ink.',
      steps: ['Choose a quick pattern for looks, a strong one for load.'],
      play: { kind: 'choice', lines: { grid: 'Grid: quick and simple.', gyroid: 'Gyroid: strong in every direction.', cubic: 'Cubic: strong and quick.', 'zig-zag': 'Rectilinear: fast, weaker across layers.', crosshatch: 'Cross hatch: strong, changes direction as it goes up.', honeycomb: 'Honeycomb: strong, slow.', adaptivecubic: 'Adaptive cubic: denser near the walls, uses less Ink.', triangles: 'Triangles: stiff against bending.', 'tri-hexagon': 'Tri-hexagon: stiff, even strength.', lightning: 'Lightning: only holds up the top, the least Ink.', line: 'Line: fast, weak.', concentric: 'Concentric: follows the outline, flexible.', '3dhoneycomb': '3D honeycomb: springy, slow.' } },
    },
    outer_wall_speed: {
      what: 'How fast the outside wall is printed. It is the surface you see, so slower usually looks cleaner.',
      example: 'lowering it makes the outside of a glossy Ink look smoother.',
      steps: ['Lower it a little if the outside shows ripples.'],
      play: { kind: 'number', from: 10, to: 500, result: (v) => `1 m of outer wall takes ${secs(1000 / v)} at ${fix(v, 0)} mm/s, before speed-up limits` },
    },
    inner_wall_speed: {
      what: 'How fast the walls inside the part are printed. They are hidden, so they can go faster than the outer wall.',
      example: 'raising it shortens prints with many wall loops.',
      steps: ['Raise it to save time; lower it if the walls lose strength.'],
      play: { kind: 'number', from: 10, to: 600, result: (v) => `1 m of inner wall takes ${secs(1000 / v)} at ${fix(v, 0)} mm/s, before speed-up limits` },
    },
    sparse_infill_speed: {
      what: 'How fast the infill inside the part is printed.',
      example: 'a high infill speed saves the most time on large, mostly hollow parts.',
      steps: ['Raise it to save time; lower it if the infill looks stringy.'],
      play: { kind: 'number', from: 10, to: 600, result: (v) => `1 m of infill takes ${secs(1000 / v)} at ${fix(v, 0)} mm/s, before speed-up limits` },
    },
    initial_layer_speed: {
      what: 'How fast the first layer is printed. A slow first layer sticks better to the plate.',
      example: 'lowering it helps small parts and smooth plates hold on.',
      steps: ['Lower it if the first layer peels or does not stick.'],
      play: { kind: 'number', from: 10, to: 200, result: (v) => `1 m of first layer takes ${secs(1000 / v)} at ${fix(v, 0)} mm/s` },
    },
    travel_speed: {
      what: 'How fast the nozzle moves when it is not printing, between parts and across gaps.',
      example: 'a fast travel speed leaves less time for Ink to ooze between parts.',
      steps: ['Leave it high unless the printer shakes on long moves.'],
      play: { kind: 'number', from: 50, to: 1000, result: (v) => `A 200 mm move takes ${secs(200 / v)} at ${fix(v, 0)} mm/s, before speed-up limits` },
    },
    enable_support: {
      what: 'Prints supports under overhangs so they do not droop. You remove the supports after printing.',
      example: 'a hook with a flat arm sticking out needs support under the arm.',
      steps: ['Turn it on if the model has overhangs or bridges in the air.', 'Choose a support type, then check the supports in Preview.'],
      play: { kind: 'switch', on: 'Supports are added under overhangs.', off: 'No supports: overhangs print in the air.' },
    },
    support_type: {
      what: 'The kind of support. Normal supports are blocks under the overhang; tree supports branch out from a few points and come off more easily.',
      example: 'tree supports suit figures; normal supports suit flat overhangs on brackets.',
      steps: ['Choose auto to let the slicer find overhangs, or manual to paint where support goes.'],
      play: { kind: 'choice', lines: { 'normal(auto)': 'Blocks under every overhang the slicer finds.', 'tree(auto)': 'Branches from a few points to every overhang it finds.', 'normal(manual)': 'Blocks only where you painted support.', 'tree(manual)': 'Branches only where you painted support.' } },
    },
    support_threshold_angle: {
      what: 'Which overhangs get support: those whose slope is below this angle.',
      example: 'a higher angle adds support to more of the part; a lower one supports only the flattest overhangs.',
      steps: ['Raise it if overhangs droop; lower it to use less support.'],
      play: { kind: 'number', from: 0, to: 90, result: (v) => (v === 0 ? '0: the engine picks the angle itself' : `Overhangs with a slope below ${fix(v, 0)}° get support`) },
    },
    brim_type: {
      what: 'A brim is extra lines around the base of the part on the first layer. It helps tall or small parts stay on the plate.',
      example: 'a tall, thin vase is less likely to tip over with an outer brim.',
      steps: ['Use Auto for most parts; choose No brim for wide, flat parts.'],
      play: { kind: 'choice', lines: { auto_brim: 'Auto: the slicer adds a brim where the part needs one.', outer_only: 'A brim around the outside only.', inner_only: 'A brim inside holes only.', outer_and_inner: 'A brim outside and inside holes.', brim_ears: 'Only where you painted brim ears.', no_brim: 'No brim.' } },
    },
    brim_width: {
      what: 'How far the brim reaches out from the part.',
      example: 'a 5 mm brim is usually enough to hold a small part down.',
      steps: ['Widen it if the part still lifts at the corners.'],
      play: { kind: 'number', from: 0, to: 20, result: (v, ctx) => (v === 0 ? 'No brim width' : `About ${Math.max(1, Math.round(v / ctx.lineWidth))} brim lines with ${fix(ctx.lineWidth)} mm lines`) },
    },
    skirt_loops: {
      what: 'Lines printed around the parts before they start, to get the Ink flowing evenly.',
      example: 'one skirt loop is enough to prime the nozzle on most prints.',
      steps: ['Use 1 or 2 to prime the nozzle; 0 to skip it.'],
      play: { kind: 'number', from: 0, to: 10, result: (v) => (v === 0 ? 'No skirt' : `${fix(v, 0)} line${v === 1 ? '' : 's'} around the parts first`) },
    },
    print_sequence: {
      what: 'Whether all parts on the plate are printed together, layer by layer, or one whole part after another.',
      example: 'By object lets one part finish even if another fails, but the parts need room around them for the print head.',
      steps: ['Use By object only for short parts with space between them.'],
      play: { kind: 'choice', lines: { 'by layer': 'All parts rise together, one layer at a time.', 'by object': 'Each part is finished before the next starts.' } },
    },
    spiral_mode: {
      what: 'Prints one continuous wall that rises in a spiral, with no top and no seam. For vases and lamp shades.',
      example: 'a vase printed in spiral mode has no seam line and prints quickly.',
      steps: ['Turn it on only for single-walled shapes with no top.'],
      play: { kind: 'switch', on: 'One continuous wall, no top, no seam.', off: 'Normal walls, top and infill.' },
    },
    enable_prime_tower: {
      what: 'A small tower printed beside the parts. When the Ink changes, the nozzle cleans itself on the tower so the old colour does not reach the part.',
      example: 'a two-colour print needs a prime tower to keep the colours clean.',
      steps: ['Keep it on for prints with more than one Ink.'],
      play: { kind: 'switch', on: 'A tower cleans the nozzle at each Ink change.', off: 'No tower: colours may mix at changes.' },
    },
    startupMode: {
      what: 'How much the printer does before it starts: Normal runs every routine; Express and Super Express skip optional ones to start sooner.',
      example: 'Normal runs levelling and flow calibration; Express skips those optional steps.',
      steps: ['Use Normal after moving the printer or changing the plate; a faster choice when it was calibrated recently.'],
      play: { kind: 'choice', lines: { normal: 'Every start routine runs.', express: 'The express start: optional levelling and flow calibration are skipped.', 'super-express': 'The shortest start: the prime line and optional routines are skipped.' } },
    },
  };

  const guideFor = (key) => GUIDE[key] || null;
  // The playground's range for a setting: its own range clipped to sensible values.
  function range(def) {
    const g = guideFor(def.key);
    if (!g || g.play.kind !== 'number') return null;
    const lo = Math.max(def.min ?? g.play.from, g.play.from);
    const hi = Math.min(def.max ?? g.play.to, g.play.to);
    return { min: lo, max: hi, step: def.step || 1 };
  }
  const clamp = (r, v) => Math.min(r.max, Math.max(r.min, Number(v)));
  // The value the playground starts on: the project's own value, kept inside the range.
  function start(def, value) {
    const g = guideFor(def.key);
    if (!g) return null;
    if (g.play.kind === 'switch') return value === '1' || value === 1 || value === true;
    if (g.play.kind === 'choice') return def.choices.some((c) => c.value === value) ? value : def.choices[0].value;
    const r = range(def);
    const n = parseFloat(value);
    return Number.isFinite(n) ? clamp(r, n) : r.min;
  }
  // One line that says what a tried value means. ctx: { lineWidth, layerHeight } from the project.
  function result(def, v, ctx = {}) {
    const g = guideFor(def.key);
    if (!g) return '';
    const c = { lineWidth: Number(ctx.lineWidth) > 0 ? Number(ctx.lineWidth) : 0.42, layerHeight: Number(ctx.layerHeight) > 0 ? Number(ctx.layerHeight) : 0.2 };
    if (g.play.kind === 'switch') return v ? g.play.on : g.play.off;
    if (g.play.kind === 'choice') return g.play.lines[v] || '';
    return g.play.result(Number(v), c);
  }
  // How full the strip of bars is: the share of the range, or the place of the choice.
  function share(def, v) {
    const g = guideFor(def.key);
    if (!g) return 0;
    if (g.play.kind === 'switch') return v ? 1 : 0;
    if (g.play.kind === 'choice') { const i = def.choices.findIndex((c) => c.value === v); return def.choices.length > 1 ? Math.max(0, i) / (def.choices.length - 1) : 1; }
    const r = range(def);
    return r.max > r.min ? (clamp(r, v) - r.min) / (r.max - r.min) : 1;
  }

  return { GUIDE, SAMPLE_HEIGHT, guideFor, range, start, result, share };
});
