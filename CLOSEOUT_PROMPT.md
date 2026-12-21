# Closeout prompt

## Current handoff, 2026-12-21 14:35 EST

```text
Resume Ding-Ding-Projects/bambu-studio-glass-desktop on main (5118551 or later).
The engine source fork is Ding-Ding-Projects/BambuStudio, pinned in
engine/slicer/fork.json at 8e788c67.

Done on main today:
- 79eeb48: support, seam and colour painting reach the full engine
  (positioned plate version 3). Tests: app/tests/plate-paint.test.cjs.
- 9993f24: Send print starts jobs through Bambu's network plugin, as Bambu
  Studio does (bsg-cloud connect, access check, start_local_print,
  disconnect); the old direct route is the fallback. PrintParams matches the
  fork field for field (46 fields, same order and types). Docs:
  docs/printers/plugin-send-route.md. Never tried with the real plugin or a
  real printer.
- 046bc3a: objects keep the settings their Bambu Studio project gives them
  (own infill, walls, layer height): project import keeps them, positioned
  plate version 4 carries them, bsg-slicer applies the object and region
  settings and lists any it skips. This was the cause of the biggest slice
  differences against Bambu Studio (a solid base sliced at 15%).
  Tests: app/tests/plate-object-settings.test.cjs.
- Fork 8e788c67 and Glass 4680956: the homing tune now plays at every home of
  the start G-code, not only the first; it goes before the H2C's M1009 window.
  Checked against all 31 Bambu Lab start templates in the fork's
  tests/lubricate_routine_test.cpp.
- 5f548f2: Heat the chamber first, a plate setting. The start G-code's first
  command sets the chamber heater to the chamber temperature (M141, no wait).
  Tests: app/tests/plate-chamber.test.cjs.
- c968b2f: the Cloudflare publish now names the step it stopped at.
- 5118551: the plugin article is listed on the website, which had stopped the
  site build.

Open:
1. Engine builds. The painting build for 79eeb48 failed downloading OpenCV
   (network). Newer Slicer runs for 046bc3a and 5f548f2 carry all engine
   changes. When one publishes bsg-slicer-8e788c67-r<N>, pin it in
   build.manifest.json and app/destinations/engine-release.json, then run the
   real-engine checks in plate-paint, plate-object-settings and plate-chamber
   with BSG_SLICER_REAL and BSG_SLICER_RESOURCES_REAL.
2. Slice parity: rerun the Bambu Studio command line reference against the
   new engine on the Downloads projects. Before today: 4 matched; MACETA (both
   copies) differed through per-object infill (now carried);
   self_watering_pot_v3 was 15 to 20 percent low (5 Inks, wrapping detection);
   Fruit_Trap had a longer start sequence.
3. Website: watch the Cloudflare publish; it now reports its failing step.
4. Plugin send: try a real print on the H2C with the real plugin.
5. 14 older desktop test failures (website copy drift, Ink Sync, GitHub
   stand-in, VMware, Make versions) predate this work.
```
