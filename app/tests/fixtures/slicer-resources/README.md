# Test presets

A small copy of Bambu Lab's presets from the source fork's `resources/profiles` folder, for the tests and the pictures.

- `profiles/BBL.json` lists only the presets copied here.
- Printers: X1 Carbon, P1S, A1 and A1 mini with the 0.4 mm nozzle, and the common presets they inherit.
- Processes and Inks: X1 Carbon ones only (seven processes; PLA Basic, Matte and Silk, PETG HF, ABS and TPU 95A), with the presets they inherit.

`app/profiles.cjs` reads them in `app/tests/prepare.test.cjs`. `app/tests/stand-in-slicer.cjs` lists them in place of the full slicing engine, and the pictures in `tools/screenshots/plan.cjs` start on the X1 Carbon for that reason.

The files are unchanged copies and keep the source fork's license (AGPL-3.0).
