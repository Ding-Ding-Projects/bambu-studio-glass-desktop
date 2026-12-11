# Interface

HTML and CSS in an Electron window, with the Bambu Studio Glass design kit (Material Design 3 with glass surfaces). Every screen was drawn first in Claude Design; the boards are in `design/`.

- **Prepare:** open or drop an STL or OBJ, see it on the plate, set the process and slice.
- **Preview:** the sliced G-code layer by layer.
- **Device:** printers on your network and your Bambu account.
- **Settings:** theme, glass, motion, automatic plugin download and region.

The window uses `contextIsolation` and `sandbox`; the page reaches the app only through `window.bsg` in `app/preload.cjs`.
