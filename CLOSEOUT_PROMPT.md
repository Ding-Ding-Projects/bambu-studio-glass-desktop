# Closeout prompt

## Current handoff, 2026-12-21 22:46 EST

```text
Resume Ding-Ding-Projects/bambu-studio-glass-desktop on main.
The engine source fork is Ding-Ding-Projects/BambuStudio, pinned in
engine/slicer/fork.json at 08c92cb7. Engine bsg-slicer-08c92cb7-r24 is pinned
in build.manifest.json and app/destinations/engine-release.json.

Done:
- Slice parity: seven real projects (24 plates, H2C and A1) all match Bambu
  Studio's own command line with r24. Ink within 0.21 percent, time within
  0.31 percent. Causes fixed: per-nozzle speed and printer lists were cut down
  twice, and mesh points were rounded to three decimals.
- Homing plays the whole Westminster chime (16 bells, once) before every home
  by default. Westminster chimes (Short Version) keeps the two-phrase one.
  Released in the fork as md3-v368. md3-v369 adds the tune to Lubricate on the
  Device page.
- Painting, per-object settings and Heat the chamber first are in the pinned
  engine and pass their real-engine checks.
- Send print starts jobs through Bambu's network plugin, with the direct
  route as fallback (docs/printers/plugin-send-route.md).

Open:
1. A real print on the H2C: plugin send, homing tunes, Heat the chamber first.
2. A project's changed Ink lists that differ per nozzle are still cut twice in
   engine/slicer/src/main.cpp.
3. "Maceta con sistema de autorriego" had no Bambu Studio reference: its
   command line exported nothing for it.
4. 13 older desktop test failures (website copy drift, GitHub stand-in,
   VMware, Make versions) predate this work.
```
