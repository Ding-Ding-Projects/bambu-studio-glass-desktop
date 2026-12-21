# Closeout prompt

## Current handoff, 2026-12-21 13:40 EST

```text
Resume Ding-Ding-Projects/bambu-studio-glass-desktop on main (fe665e0 or later).

Done on main:
- 79eeb48: support, seam and colour painting reach the full slicing engine.
  The positioned plate has a version 3 (BSGPLT03) with one byte per triangle
  per painted kind after the object's extra parts; bsg-slicer applies it with
  TriangleSelector and reports plate_paint and painted_objects. Prepare sends
  painting; an engine or slice service that cannot read it is refused.
  Tests: app/tests/plate-paint.test.cjs.
- fe665e0: README tab row regenerated, which had stopped the Website and
  Release runs since the README gained its condition sections.

Open:
1. The Slicer workflow run for 79eeb48 builds the engine with painting. When it
   publishes bsg-slicer-c97a7f6e-r<N>, pin it in build.manifest.json (url and
   sha256), then run the two real-engine checks in plate-paint.test.cjs with
   BSG_SLICER_REAL and BSG_SLICER_RESOURCES_REAL pointing at it.
2. Slice parity with Bambu Studio: tools/slice-match/compare.cjs needs projects
   that Bambu Studio itself sliced. The recent H2C projects in Downloads were
   saved but never sliced, so every plate was skipped. Plan: slice them with the
   native BambuStudio command line (release md3-v365 package) and compare.
3. Send through Bambu's network plug-in (start_local_print and related, as
   PrintJob.cpp does) is being built on a separate branch; integrate after
   review. The Send dialog keeps its current look by the owner's choice.
4. npm test in app/ has 14 failures that also fail on untouched main (website
   copies, Ink Sync, GitHub stand-in, VMware). Not yet investigated.

Carried from the 2026-12-13 handoff: the native product is
Ding-Ding-Projects/BambuStudio, checked separately from Glass. Do not delete its
gap/b26-quick (ee23e39f3) or gap/b26-vault (1d70e145e) branches; neither is
integrated. The earlier Send and preview export notes are in this file's history.
```
