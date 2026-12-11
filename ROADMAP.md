# Roadmap

Ticked items are built and checked. Unticked items are not done, or not proved yet; the note says which.

## Engine (C++)

- [x] Read binary and ASCII STL, and OBJ
- [x] Slice into layers and write G-code walls
- [x] Read G-code back for the preview
- [ ] Infill
- [ ] Top and bottom surfaces
- [ ] Supports
- [ ] Bambu Lab printer start and end G-code and Ink settings
- [ ] Print melodies in the G-code (`M1006` lines for each print stage), with Express print mode and Lubricate mode from the source fork (see `docs/move-map.md`)
- [ ] Multi-plate and `.3mf` project files

## Interface

- [x] Prepare workspace with the 3D plate view
- [x] Preview workspace, layer by layer
- [x] Device workspace (LAN printers and Bambu account)
- [x] Settings: theme, glass, motion, plugin download, region
- [x] First-start terms dialog
- [ ] Fresh screenshots of Prepare and Preview for the README
- [x] "Ink Dispenser" for the AMS and "Ink" for filament everywhere in the interface. `app/tests/wording.test.cjs` fails if either old word shows up in interface text; setting keys and code identifiers keep their real names
- [ ] Screens and required features drawn in `design/screen-map` built (designs only so far; stages in `docs/move-map.md`)
- [ ] Melody list in Send print and the Melody creator dialog (in the source fork only so far; drawn as `Melodies` and `MelodyCreator` in `design/screen-map/screens`, not built)
- [ ] Every interface text available in every required language mode
- [ ] Accessibility review of every screen
- [ ] Automatic updates with a ready banner, "Restart to install update" and "Later", over an unsigned Squirrel feed
- [ ] Release code name and photo on an About screen
- [ ] Built-in API running machine at parity with Postman, with the app's own collection as the example (designed first)

## Printers on your network (LAN mode)

- [x] Connect over MQTT/TLS, check the certificate against the serial, remember its fingerprint
- [x] Live status, pause, resume, stop, chamber light
- [x] Send a `.gcode` or `.3mf` over FTPS and start it
- [x] Access code stored with the system key store
- [ ] Tested against a real printer (only tested against the fake printer so far)
- [ ] Camera view
- [ ] Ink Dispenser status (the unit Bambu Lab calls the AMS)
- [ ] Find printers on the network automatically (SSDP)

## Bambu account (Bambu Lab's network plugin)

- [x] Terms on first start; nothing from Bambu Lab is used before they are agreed
- [x] Background plugin download from Bambu Lab's servers, with a notice instead of a dialog, and a setting to turn it off
- [x] Plugin checks: Bambu Lab HTTPS hosts only, safe unzip, Authenticode signature from Bambu Lab on Windows
- [x] No usage statistics from the app; plugin tracking turned off and its files removed
- [x] Sign-in with Bambu Lab's page, handed to the plugin in the C++ host (tested with a fake plugin)
- [ ] Download proved end to end against Bambu Lab's real server
- [ ] Sign-in proved with a real Bambu Lab account
- [ ] Cloud printer list and cloud printing
- [ ] Plugin signature check on systems other than Windows

## Building and releases

- [x] `build.bat` with silent and run-after-build modes, pinned and hash-checked tools, build receipt
- [x] `build-installer.bat` with Squirrel.Windows, SHA-256 list, refusal checks and release read-back
- [x] Installer adds a `bambu-studio-glass` command to the user PATH and removes it on uninstall (logic tested; not yet run on Windows)
- [x] Build assistant app with Build, Build and run, Build installer, Stop, Copy log, Open output folder
- [x] Build assistant carries its source with a SHA-256 per file
- [x] Release workflow on every push: normal release, exact commit check, timing, code name, hashes, evidence upload
- [x] Every package and tool installs in full with no extra step: `npm ci` also downloads the desktop runtime binary, `npm start` and every `npm run dist*` repair a missing or outdated install first, and the build scripts fetch every pinned tool on every run and stop if a package is missing (`scripts/ensure-deps.cjs`; checked on Linux, the PowerShell lines have not been run on Windows)
- [ ] `build.bat` and `build-installer.bat` proved on a fresh Windows machine
- [ ] Release workflow proved green on GitHub, and a downloaded release checked
- [ ] Build assistant proved as a single exe from a real release
- [ ] Squirrel delta packages in releases
- [ ] Fresh-runner bootstrap test that proves the workflow dependency list is complete
- [ ] Self-hosted runner check before falling back to GitHub-hosted runners
- [ ] Publication-language check in GitHub Actions (needs the protected word list secret)

## Records and publishing

- [x] `README.md`, `AGENTS.md`, `HANDOFF.md`, `CLOSEOUT_PROMPT.md`
- [x] Feature docs by category in `docs/` (API collections: not applicable, no HTTP API)
- [x] Design boards in `design/`, one category per page
- [ ] Wiki published (pages ready in `docs/wiki/pending`; the wiki needs its first page)
- [ ] Project website, with the repository's About link pointing to it
- [ ] Hosted and appliance delivery forms: not applicable so far. This is a desktop app that drives a local printer, so a container or server form would have nothing to run; to be decided with a written reason per form.
