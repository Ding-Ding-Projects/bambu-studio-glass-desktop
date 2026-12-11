# Handoff

## Where it stands

- Engine, Prepare and Preview work for walls-only slicing.
- LAN mode works end to end against the fake printer in `app/tests/fake-printer.cjs` (status, controls, FTPS upload, print start, certificate pinning).
- Bambu account: first-start terms, background download of Bambu Lab's plugin with checks, sign-in through the C++ host `bsg-cloud`, tracking turned off. Tested with a fake plugin and a fake server; Bambu Lab's real server has not been reached from the development machine.
- `build.bat`, `build-installer.bat`, `download-dependencies.bat` and the build assistant are written. The PowerShell scripts have not been run on Windows yet.
- Installs: `scripts/ensure-deps.cjs` checks that every package in a lock file is installed and that the desktop runtime binary is downloaded. It runs after `npm ci`, before `npm start` and before every `npm run dist*` in `app/` and `tools/build-assistant/`, and the build scripts call it with `--check`. `download-dependencies.bat` now fetches every pinned tool on every run.
- GitHub Actions: `release.yml` publishes a normal release on every push; `engine.yml` and `app.yml` build on Windows. No tests run in Actions by design.
- Move map: `docs/move-map.md` says what the move from Bambu Studio takes. `design/screen-map/` holds 151 design boards for it (15 screens, 136 required features). They are designs only and were not rendered, so their look is unchecked.
- Wording: the interface shows the AMS as "Ink Dispenser" and filament as "Ink". `app/tests/wording.test.cjs` checks every interface file for the two old words on each `npm test`.
- Slicing and melodies: `docs/move-map.md` now says how slicing works today and how it is planned, and what the source fork's print melodies need. No melody code exists here. The melody list and the Melody creator are drawn in `design/screen-map/screens` (`Melodies`, `MelodyCreator`), from the fork's guides, look unchecked.
- Website: GitHub Pages is switched on and the About link points to it, but no site is built.

## Next

1. Check the first Release workflow run on GitHub, download the release and check its hashes and that it is a normal release.
2. Run `build.bat --run` and `build-installer.bat --no-publish` on a fresh Windows machine; fix what breaks.
3. Try the plugin download and sign-in with a real Bambu Lab account; try LAN mode on a real printer.
4. Retake the Prepare and Preview screenshots.
5. Continue down `ROADMAP.md`: infill and top/bottom surfaces, cloud printing, automatic updates.

## Local checks

```
cmake -S engine -B build && cmake --build build && ctest --test-dir build
cd app && npm ci && BSG_ENGINE=../build/bsg-engine npm test
cd tools/build-assistant && npm ci && npm test
```

For the cloud host test also set `BSG_CLOUD=../build/bsg-cloud` and `BSG_FAKE_PLUGIN_DIR` to a folder holding the fake plugin from the build renamed to `libbambu_networking.so`.
