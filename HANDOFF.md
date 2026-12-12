# Handoff

## Where it stands

- Engine, Prepare and Preview work for walls-only slicing with the small engine (`engine/`).
- Full slicing engine: `engine/slicer/` holds `bsg-slicer`, a driver over the source fork's slicing library at the commit in `engine/slicer/fork.json`, built inside the fork's own build with no fork file changed. It lists the fork's printers, process and Ink presets and slices with infill, top and bottom surfaces and the printer's own start and end G-code. `app/slicer.cjs` uses it when it is present (`resources/engine/slicer/`, or `BSG_SLICER` and `BSG_SLICER_RESOURCES`) and falls back to the small engine; the window reaches it through `window.bsg.slicer`. Checked on Linux only, with a developer build against system packages (see `engine/slicer/README.md`). The window has no printer, process or Ink pickers yet, and Prepare, Home and Device still say slicing is walls only whatever engine ran; those texts belong to the screen work. See `docs/slicing/README.md`.
- Full engine on Windows: `.github/workflows/slicer.yml` builds the fork's dependencies (cached), the library and the driver, packages them with `engine/slicer/package.ps1`, slices a cube, and publishes the package zip as a prerelease `bsg-slicer-<fork commit>-r<run>`. The build scripts fetch such a zip when `build.manifest.json` pins one under `slicer`; none is pinned yet, so releases still ship the small engine only. Neither the workflow nor the script lines had finished a run on Windows when this was written.
- Interface: the window is rebuilt on the glass kit (`app/ui/kit.css`, `app/ui/kit.js`, `app/ui/shell.js`): title bar with command search, a left rail, Home, Prepare, Preview, Device and Preferences. Settings and recent files are saved by `app/store.cjs` and `app/shell-ipc.cjs`; the logic shared by the page and the main process is in `app/ui/lib/`. See `docs/interface/README.md`. First start (`app/ui/firststart.js`, logic in `app/ui/lib/firststart.js`) walks a new profile through six steps and saves nothing until the last one; Preferences, General can run it again. Problems (`app/ui/problems.js`, catalogue in `app/ui/lib/problems.js`): a title-bar button with a count opens the Problems screen, where each open problem has three parts (what happened, what was kept, how to recover), its actions and a code, beside an "In focus" panel and a session event log. Blocking problems (damaged settings, a printer fault during a print) open as a full-screen alarm. The damaged-settings notice at start is now that alarm: restore from the backup, or discard and reset with two keys. `app.js`, `device.js` and `cloud.js` report into it. Walked through in the running app: damaged settings (restore and reset), a refused access code, an unreadable file, a printer fault. Not walked through: a lost printer, a failed send, a failed slice, a missing engine, plug-in and sign-in failures. Not built: the Project screen, Ink runout problems.
- Pictures: `npm run shots` in `app/` retakes `docs/screenshots/` from the running app (`tools/screenshots/`). They were taken on Linux under a virtual display with software drawing; the look on Windows has not been checked.
- LAN mode works end to end against the fake printer in `app/tests/fake-printer.cjs` (status, controls, FTPS upload, print start, certificate pinning).
- Bambu account: the plug-in's terms are shown after first start when the person picks the plug-in (or from Preferences), never accepted by the app; background download of Bambu Lab's plugin with checks, sign-in through the C++ host `bsg-cloud`, tracking turned off. Tested with a fake plugin and a fake server; Bambu Lab's real server has not been reached from the development machine.
- `build.bat`, `build-installer.bat`, `download-dependencies.bat` and the build assistant are written. The PowerShell scripts have not been run on Windows yet.
- Installs: `scripts/ensure-deps.cjs` checks that every package in a lock file is installed and that the desktop runtime binary is downloaded. It runs after `npm ci`, before `npm start` and before every `npm run dist*` in `app/` and `tools/build-assistant/`, and the build scripts call it with `--check`. `download-dependencies.bat` now fetches every pinned tool on every run.
- GitHub Actions: `release.yml` publishes a normal release on every push; `engine.yml` and `app.yml` build on Windows. No tests run in Actions by design.
- Move map: `docs/move-map.md` says what the move from Bambu Studio takes. `design/screen-map/` holds 151 design boards for it (15 screens, 136 required features). They are designs only and were not rendered, so their look is unchecked.
- Wording: the interface shows the AMS as "Ink Dispenser" and filament as "Ink". `app/tests/wording.test.cjs` checks every interface file for the two old words on each `npm test`.
- Slicing and melodies: `docs/move-map.md` now says how slicing works today and how it is planned, and what the source fork's print melodies need. No melody code exists here. The melody list and the Melody creator are drawn in `design/screen-map/screens` (`Melodies`, `MelodyCreator`), from the fork's guides, look unchecked.
- Website: `site/` builds the project website with plain Node.js (no package) from `README.md`, `ROADMAP.md`, `docs/`, `docs/screenshots` and the newest release; `.github/workflows/pages.yml` publishes it to GitHub Pages on every push to `main` and after each Release run. The download button shows only when the newest release passes every check in `site/release.mjs`. Its boards are in `design/website/` (designs only, look in the viewer unchecked). `site/capture.cjs` took the pictures in `docs/screenshots/website` from the built pages at 1440, 390 and 320 pixels wide; only Chromium was tried. The published address was opened on 11 December 2026 (Home and Download, from commit `d220a84`, with the checked release `v0.1.0-ci.15`); the other pages were not opened there. A new picture in `docs/screenshots` shows up on the Screens page by itself; add it to `site/src/screens.json` for a proper title and alt text.

## Next

1. Check the first Release workflow run on GitHub, download the release and check its hashes and that it is a normal release.
2. Run `build.bat --run` and `build-installer.bat --no-publish` on a fresh Windows machine; fix what breaks.
3. Try the plugin download and sign-in with a real Bambu Lab account; try LAN mode on a real printer.
4. Build the Project screen (the rest of stage 4 in `docs/move-map.md`), then Preview and Prepare parity. `docs/screenshots/damaged-settings.png` now shows the alarm; the website's `site/src/screens.json` still titles it "Damaged settings notice", and the four new problem pictures show there with titles made from their file names until that file names them.
5. Full engine: get `slicer.yml` green, pin the published zip in `build.manifest.json` (`slicer`: version, url, sha256, `"root": ""`, `"check": "bsg-slicer.exe"`, `"stageTo": "app\\resources\\engine\\slicer"`; the release notes of the package print the block), and check that the Release workflow slices the test cube from inside the packaged app. Then build the printer, process and Ink pickers on `window.bsg.slicer` and drop the walls-only texts when `mode` is `full`.
6. Continue down `ROADMAP.md`: cloud printing, automatic updates.

## Local checks

```
cmake -S engine -B build && cmake --build build && ctest --test-dir build
cd app && npm ci && BSG_ENGINE=../build/bsg-engine npm test
cd tools/build-assistant && npm ci && npm test
node --test site/tests/*.test.mjs
```

For the full engine test also set `BSG_SLICER` to a built `bsg-slicer` and `BSG_SLICER_RESOURCES` to a folder holding the fork's `profiles`, `info`, `flush` and `filament_mixing` folders; without them that one test is skipped.

For the cloud host test also set `BSG_CLOUD=../build/bsg-cloud` and `BSG_FAKE_PLUGIN_DIR` to a folder holding the fake plugin from the build renamed to `libbambu_networking.so`.
