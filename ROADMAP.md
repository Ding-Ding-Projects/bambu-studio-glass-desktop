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

## Full slicing engine (the source fork's own, `engine/slicer/`)

The items above are for the small built-in engine. The full engine is the source fork's slicing library behind a small driver, `bsg-slicer`. The app slices with it when it is present and falls back to the small engine when it is not.

- [x] Driver `bsg-slicer` over the fork's slicing library at a pinned commit, built inside the fork's own build with no fork file changed (built and run on Linux)
- [x] The fork's profiles: 64 Bambu Lab printers listed, with the process and Ink presets that fit each one and its defaults (checked on Linux)
- [x] Infill, top and bottom surfaces, bridges, and the printer's own start and end G-code (a 20 mm cube sliced on Linux for 11 printer presets, among them A1, A1 mini, P1S, X1 Carbon, X1E, P2S, H2S, H2D and H2C)
- [x] Named process and Ink presets, one to three Inks, and single settings changed on top (`--set`), with a clear error for a wrong name or value (checked on Linux)
- [x] The app slices with the full engine when it is present, reports its progress, remembers the chosen presets, and Preview reads its G-code (`app/slicer.cjs`, `app/tests/slicer.test.cjs`, and one run of the real window on Linux, see `docs/slicing/README.md`)
- [x] Windows build in GitHub Actions (`slicer.yml`): builds, slices a cube on the runner and publishes `bsg-slicer-<fork commit>-r<run>` (runs 3 and 4 green)
- [x] Shipped inside the Windows releases: `build.manifest.json` pins `bsg-slicer-c97a7f6e-r4`; the Release run for v0.1.0-ci.50 fetched it, checked it, and sliced the test cube with it from inside the packaged app (20m 30s, 3.7 g of Ink)
- [ ] Printer, process and Ink pickers in the window (the calls exist as `window.bsg.slicer`; the screen is not built)
- [x] Slice somewhere else and fetch the result back: a slice service in Docker with its own drag-and-drop page, a Docker host or a Windows machine over SSH, a Windows server on AWS, and GitHub Actions with files sealed on this computer (`app/destinations/`, `docs/slicing/destinations.md`; every route tested end to end against stand-ins, none against the real service)
- [ ] Screens for those places: the list and its settings, the guided GitHub sign-in and set up, sending, slicing and downloading in Prepare, failures with Try again and Slice on this computer, and the drumroll when GitHub Actions is turned off for an account (calls exist as `window.bsg.destinations`. Built in `app/ui/destinations.js` on 12 December 2026: the list, the settings, a real failure and the drumroll with a sample answer were checked in pictures; the GitHub sign-in, the set up and a far slice were never run from the screens, so this stays open)
- [ ] Supports switched on from the window (the engine slices with `enable_support=1`; no control in the window yet)
- [ ] Other vendors' profiles (only Bambu Lab's were tried)
- [ ] `.gcode.3mf` output with thumbnails, and multi-plate projects
- [ ] Print melodies, Express print mode and Lubricate mode from the source fork
- [ ] A print on a real printer from G-code made by the full engine

## Interface

- [x] Prepare workspace with the 3D plate view
- [x] Preview workspace, layer by layer
- [x] Preview reads speed, line width, flow, fan, nozzle temperature, Ink slot and time for every move, and arcs, in the main process (`app/gcode-reader.cjs`, `app/tests/gcode.test.cjs`)
- [x] Preview colours by line type, speed, layer height, line width, flow, fan speed, nozzle temperature, layer time or Ink, with a scale or an Ink key, kept as a preference
- [x] Preview line type list with search and a switch for each type, only the current layer, the nozzle mark and travel moves
- [x] Preview layer slider, moves slider, Play the build, zoom and fit, and keys (arrows, Space, plus, minus, 0)
- [x] Preview totals: print time, Ink, length, Ink cost, colour changes, time per layer chart, Ink by slot, Print plate
- [ ] Preview tried with G-code from Bambu Studio itself and from the full engine
- [ ] Preview in 3D: the toolpaths seen from any side
- [ ] Preview opens the G-code of a sliced plate inside a `.gcode.3mf` project
- [ ] Print times worked out with acceleration when the file states no total
- [x] Device workspace (LAN printers and Bambu account)
- [x] Settings: theme, glass, motion, plugin download, region
- [x] Glass window: title bar with the command search, accessibility, notices and Preferences, and the workspaces in a rail on the left
- [x] Home: quick starts, recent files (search, All, Pinned, This week, pin and remove), printers, account and build cards
- [x] Preferences: nine categories, a search across all rows, a help line and a "where this value comes from" line on every row, "Use the default", restore from the backup, reset with two keys
- [x] Settings saved safely: atomic writes, a backup of the last good file, a damaged file set aside and reported (`app/tests/store.test.cjs`)
- [x] House dropdown and house search (filter, regex builder, "N of M shown") on every dropdown and search field; `app/tests/ui-static.test.cjs` fails on a plain one
- [x] Right-click menu with a filter, ending with "Edit appearance" and "Lock this element"
- [x] Two-key confirmation for removing a printer, stopping a print and resetting settings
- [x] Two-key confirmation with no typing, as the redrawn board: turn key 1 and key 2 (Armed), then slide all the way, and reaching the end is the go-ahead; the glow, stripes, shake and red edge grow with the slide, and reduced motion keeps the colours only (`app/tests/ui-static.test.cjs`, pictures `two-key.png`, `two-key-turning.png`, `two-key-sliding.png`, `two-key-open.png`)
- [x] Dark and light themes, four accent colours, glass strength, reduced motion, interface size, compact lists
- [x] First start in six steps: welcome, region, the app's terms (the box is ticked only by the person), printers owned, plug-in or own network only, summary. Nothing is saved before the last step (`app/tests/firststart.test.cjs`)
- [x] Problems screen and the damaged-settings alarm: every open problem says what happened, what was kept and how to recover; a blocking one opens as a full-screen alarm; a damaged settings file is restored from the backup or reset with two keys (`app/tests/problems.test.cjs`, pictures `problems.png`, `damaged-settings.png`, `problem-reset.png`, `problem-printer-fault.png`)
- [ ] Problems seen in the running app for a lost printer, a failed send, a failed slice, a missing engine, a failed plug-in download and a failed sign-in (reported by the code and covered by the catalogue tests; only damaged settings, a refused access code, an unreadable file and a printer fault were walked through in the app)
- [ ] Ink runout and other Ink Dispenser problems on the Problems screen (drawn on the `Problems` board, not built: the app does not read those reports yet)
- [x] Project screen, reading only: open a `.3mf` project and see its cover and description, print profile, plates with a search, bill of materials with sets to make and "Copy as CSV", and the stored files and pictures with "Save a copy". Nothing changes the file (`app/project.cjs`, `app/ui/project.js`, `app/tests/project.test.cjs`; tried in the running app with a generated sample project on Linux, not with a project saved by Bambu Studio)
- [ ] Project screen for `.3mf` files, the parts that change the project: add a plate, attach a file, edit the title and description, keep the cover choice, versions (drawn, not built)
- [x] Prepare to its board: objects list with a search and hide, Selected card with Object actions, printer, plate type, Ink slot and process presets of the full engine, where each value comes from, wall loops, infill, supports, temperatures per Ink, "All process settings" (24 settings), the slicing card with its steps and result (`app/profiles.cjs`, `app/ui/preparepanel.js`, `app/ui/lib/prepare.js`, `app/tests/prepare.test.cjs`; tried in the running app with a stand-in engine and a small copy of the presets, not with the real full engine)
- [ ] Process presets of your own: Save as on Process settings keeps the values you changed on top of the printer's process preset, for that printer, shown in the process lists as yours and remembered as the pick (12 December 2026: `app/userpresets.cjs`, tests in `app/tests/userpresets.test.cjs`; tried in the running app with the stand-in engine, which got the base preset and the kept values. Not built yet: renaming or removing one of your own; not tried with the real full engine)
- [ ] Compare to preset time and Ink bars: Estimate both on Process settings slices the plate twice on this computer, with your values and with the chosen preset, each into a file of its own, and draws the two bars with time and grams as the board shows (12 December 2026; tried in the running app with the stand-in engine. Not tried with the real full engine)
- [ ] Project versions: the Project page's Versions tab keeps a copy and a summary each time a 3MF opens with new bytes (up to 30 per file, in the app's data folder), says what changed between versions, and saves an older one as a copy without touching the project file (12 December 2026: `app/project-history.cjs`, tests in `app/tests/project-history.test.cjs`; tried in the running app. Not built yet: Open in Prepare for a version)
- [ ] Open a project in Prepare: Open in Prepare, Open plate and Add a plate on the Project page bring the 3MF's plates into Prepare, one STL per object instance with the file's turns and scales (12 December 2026: `app/project-meshes.cjs`, tests in `app/tests/project-meshes.test.cjs`; tried in the running app with the stand-in engine. Not yet: the saved place on the plate, the profile, Ink and painting from the file)
- [ ] Prepare tried with the real full engine on Windows, including temperatures for several Inks
- [x] Prepare: several objects on a plate, move, turn and scale, more than one plate (12 December 2026: several objects on one plate, Add model, Arrange all, Undo and Redo, and the Move, Rotate and Scale tools with typed values and dragging on the plate are built; `app/ui/plate.js`, rules in `app/ui/lib/plate.js`, the plate written as one STL by `app/plate.cjs`, tests in `app/tests/plate.test.cjs`, pictures `prepare-plate`, `prepare-move`, `prepare-rotate`, `prepare-scale`, `prepare-off-plate`, `prepare-arranged`, `prepare-plate-narrow`. The walls-only engine read a written plate; the full engine was not run with one. Then Lay on face, Auto orient (the biggest flat side goes down) and Measure, pictures `prepare-lay-flat` and `prepare-measure`. Then more than one plate: the plate strip with Add plate, Delete plate with Undo, Move to plate in Object actions, the plate shown now is the one sliced, picture `prepare-plates`. Tried in the running app with the walls-only engine; not with the full engine)
- [x] Prepare: Cut (12 December 2026: the Cut tool, key C, cuts the picked object flat at a height into a top and a bottom part, each closed again with a flat face, holes kept; keep either part, and the top part can be turned over onto its cut face; Undo brings the whole object back. `app/ui/lib/cut.js`, tests in `app/tests/cut.test.cjs`, pictures `prepare-cut` and `prepare-cut-done`. The parts go to the engines inside the plate's STL file. Tried in the running app with the walls-only engine; not with the full engine. Not built: cutting along a slanted plane, connectors (pins and dowels) and Split to objects)
- [x] Prepare: Supports, Seam and Colour painting, and Text (12 December 2026: the Paint tool, key P, paints Supports here or No supports, Seam here or No seam, and an Ink slot per face with a brush from 0.5 to 40 mm; Shift rubs out; Clear this painting has Undo; painting follows the parts after a Cut. The Text tool, key T, adds a word or line of up to 60 characters as its own object in a picked font, size and depth, bold or italic, and can update it later. `app/ui/lib/paint.js`, `app/ui/lib/text.js`, tests in `app/tests/paint.test.cjs`, pictures `prepare-paint`, `prepare-paint-colour` and `prepare-text`. Text goes to the engines inside the plate's STL file. The painting is kept with the plate but is not sent to the slicing engines yet: that needs a 3MF plate writer, which the engine work owns. Tried in the running app with the walls-only engine; not with the full engine)
- [ ] Prepare: send Supports, Seam and Colour painting to the full engine in a 3MF plate (needs the engine work)
- [ ] Sync from Ink Dispenser in Prepare (needs the printer's Ink Dispenser report read; the button only says so for now)
- [ ] Open a plate from a `.3mf` project in Prepare (needs the model read from the project; not built)
- [ ] Project screen tried with projects saved by Bambu Studio itself, including large ones
- [x] Every text button carries an icon, in the page, the dialogs, the notices and the build assistant (`app/tests/shine.test.cjs` checks the page and the scripts)
- [x] First-start terms dialog
- [x] Fresh screenshots of Prepare and Preview for the README (`npm run shots` retakes every picture in `docs/screenshots` from the running app)
- [x] Look review of every screen in light and dark at 1440 by 900 and 1040 by 700 (12 December 2026: `tools/screenshots/review.cjs` takes all the pictures at one size and theme. Fixed: notices covered Slice plate and Print plate; the Selected card size wrapped and the plate chip cut mid-word on narrow windows; Preview's line type names and times were cut on narrow windows; the Melodies stage list shrank to nothing on short windows; the Slice places editor ran over the options under it on short windows. Seen on Linux only)
- [x] "Ink Dispenser" for the AMS and "Ink" for filament everywhere in the interface. `app/tests/wording.test.cjs` fails if either old word shows up in interface text; setting keys and code identifiers keep their real names
- [ ] Screens and required features drawn in `design/screen-map` built (designs only so far; stages in `docs/move-map.md`)
- [ ] Melody list in Send print and the Melody creator dialog (in the source fork only so far; drawn as `Melodies` and `MelodyCreator` in `design/screen-map/screens`, not built; 12 December 2026: the melody list is built as the Melodies dialog, opened from Prepare's Melodies card, from Send print and from the command search, with all 312 tunes of the source fork for its 19 stages read by `tools/melodies/build-catalog.mjs`; the picks go to the full engine as `phase_melodies`. Seen with the stand-in slicer only: the real engine was not run with picks and no printer has played them. Later that day the Melody creator was built as its own page (`app/ui/melodycreator.js`, rules in `app/ui/lib/melody-model.js` ported from the fork's `MelodyModel`): up to 256 steps of three voices, the fork's seven presets, quick notation, a preview on this computer, Save and Open of the fork's JSON file, the G-code block and Play on printer. Tried with the stand-in only; Play on printer has not been tried on a real printer, and Save and Open were not tried through their file dialogs. The fork's Add to start or end G-code is not built: it writes into the printer preset's G-code, the app has no preset editor, and `app/slicer.cjs`, which the engine work owns, caps an override at 2000 characters. Later still the melody list became its own page, as on its board, and Escape leaves it. On 12 December 2026 Add to start G-code and Add to end G-code were built: the tune is kept per printer preset and put into each slice for that printer where the fork's slicing library plays a creator block; tried with the shape of the engine's output only, not with a real slice or printer)
- [ ] Keep the chosen melodies for the next project, with Import and Export of the choices (asked by the owner; drawn on `Melodies`, not built; 12 December 2026: built. Kept picks are saved with the app's settings in `melody-picks.json`, and Import, Export and Undo import use a small JSON file (`bambu-studio-glass-melodies`, version 1). The tests cover the file format; Import and Export were not tried through the file dialogs)
- [ ] Every interface text available in every required language mode
- [ ] Accessibility review of every screen
- [ ] Automatic updates with a ready banner, "Restart to install update" and "Later", over an unsigned Squirrel feed (12 December 2026, partly done: Home shows the board's Update coming soon card while a Release run on main builds a newer copy, with its four stages, minutes so far and an estimate from the last finished run, and What it brings from the commits; then Update ready with Restart and update, which downloads the newer setup, checks it against SHA256SUMS.txt, starts it and quits, and Not now. A General preference turns the check off. Release builds are numbered 0.1.<run> so setup replaces an older copy. `app/updates.cjs`, `scripts/package-app.cjs`, tests in `app/tests/updates.test.cjs` with a stand-in GitHub, pictures `home-update-coming` and `home-update-ready`, not yet on the website. Not tried: a real Windows install updating itself, and the first numbered Release run)
- [ ] Release code name and photo on an About screen
- [ ] Built-in API running machine at parity with Postman, with the app's own collection as the example (designed first)

## Printers on your network (LAN mode)

- [x] Connect over MQTT/TLS, check the certificate against the serial, remember its fingerprint
- [x] Live status, pause, resume, stop, chamber light
- [x] Send a `.gcode` or `.3mf` over FTPS and start it
- [x] Access code stored with the system key store
- [ ] Tested against a real printer (only tested against the fake printer so far)
- [ ] Camera view (12 December 2026: the Camera card on Device shows the pictures a P1 or A1 printer sends on port 6000, with Live, offline, full screen and Save picture; X1 and H2 printers get the stream address to open in a video player, because the app cannot show their video yet. Tried against the stand-in camera only, never a real printer)
- [ ] Ink Dispenser status (the unit Bambu Lab calls the AMS) (12 December 2026: the trays' Ink type, colour and amount left are read from the printer's reports for Send print; later that day the Ink Dispenser card on Device shows each slot, the outside spool, the amount left and the humidity, tried against the stand-in printer only. Left open until a real printer's report is seen in it, and drying and changing Ink from the card are not built)
- [x] Send print window: printer, job name, plate of a `.3mf`, bed levelling, flow calibration, timelapse, Ink Dispenser on or off, start after upload, a banner that stops a send to a busy printer, upload progress and a sent view (12 December 2026; tested against the stand-in printer only)
- [x] Ink to Ink Dispenser slot for a `.3mf`, guessed by Ink type and colour and changeable, sent as the print's Ink mapping (12 December 2026; tested against the stand-in printer only, never against a real printer)
- [ ] Find printers on the network automatically (SSDP)
- [ ] Multi-device: every printer side by side as tiles or a list, with state and model filters, a search, pause, resume and send the sliced plate to several printers at once, and the door monitor queue (12 December 2026: built; the page, the filters, the selection and the list were seen with the stand-in printer and two unreachable ones; Pause selected and Send plate were not run end to end, and no real printer has been tried)
- [ ] Multi-device moments: a finish burst and a jam alarm on a printer's tile, and Preview the moments to play them on a tile without sending anything (12 December 2026: built to the board; seen with the preview on the stand-in printer, not with a real print finishing or stopping)
- [ ] Calibration workspace: flow dynamics, flow rate, max volumetric speed, temperature tower and retraction; read the test print, save a value per printer and Ink, Prepare slices with it, history with a small chart (12 December 2026; stand-in slicer and printer only, the test plates are not sliced here yet)
- [ ] Preview in 3D: the layer stack on the plate as on the board, turn, move and zoom, and a switch to the view from above (12 December 2026; seen with the walls-only engine's G-code only)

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
- [x] Build assistant window on the glass interface kit: icons on every button, the shiny highlight on Build, a strip of the build steps with their times, a failure notice, dark, light and system themes (pictures taken on Linux with a stand-in for the build scripts; not run on Windows, no real build run through it)
- [ ] Build assistant's new window tried on Windows with a real build
- [x] Release workflow on every push: normal release, exact commit check, timing, code name, hashes, evidence upload
- [x] Every package and tool installs in full with no extra step: `npm ci` also downloads the desktop runtime binary, `npm start` and every `npm run dist*` repair a missing or outdated install first, and the build scripts fetch every pinned tool on every run and stop if a package is missing (`scripts/ensure-deps.cjs`; checked on Linux, the PowerShell lines have not been run on Windows)
- [ ] `build.bat` and `build-installer.bat` proved on a fresh Windows machine
- [ ] Release workflow proved green on GitHub, and a downloaded release checked
- [ ] Build assistant proved as a single exe from a real release
- [ ] Squirrel delta packages in releases
- [ ] Fresh-runner bootstrap test that proves the workflow dependency list is complete
- [ ] Self-hosted runner check before falling back to GitHub-hosted runners
- [ ] Publication-language check in GitHub Actions (needs the protected word list secret)

## Door monitor (Docker web app, `door-monitor/`)

The source fork sets up a separate web app, the Printer Door Monitor, from its Device page. It moves into this repository with every feature it has (see "Door chimes and the door monitor" in `docs/move-map.md`). Boards: `design/door-monitor`.

- [x] Boards for the door monitor pages, the deployment assistant and the Door chime card, drawn before the build (twelve boards in `design/door-monitor`; checked by script, not yet seen in the canvas viewer)
- [x] The door monitor server in `door-monitor/server` with all of its features: four doors, the door log, chimes for each door and movement, cool down, the print queue, the history kept in Git, the page password, first-run setup, setup from another app, three language modes, light and dark (the source project's server and its tests; run against a stand-in printer, not a real one)
- [x] Its page in this app's glass look, with the house dropdown and the house search on every list (the app's own kit, a regex builder on every regex search, command search, motion for door events; every screen captured in `docs/screenshots/door-monitor` and checked for overflow and cut-off parts)
- [x] Image built from `door-monitor/Dockerfile` and started with `door-monitor/compose.yaml`; the page answers on the network address and the health check passes (built on a Linux machine that could not reach the Alpine package host, so from a stand-in base that already had Git; the default base was not built there)
- [ ] `host.bat` for the door monitor (menu, background, logs, stop, set password, over SSH) (written in `door-monitor/host.bat` and `door-monitor/scripts/host.ps1`; not run yet, no PowerShell was available)
- [x] Deployment assistant (`door-monitor/assistant`): this computer or a Docker host over SSH, Docker check, build from the carried source or pull, start, health, reach, open signed in, update, stop, remove, logs (run on Linux against a local Docker engine and a stand-in printer; the SSH path, pulling a published image and Windows were not tried; captures in `docs/screenshots/door-monitor/assistant`)
- [ ] Deployment assistant shipped as one portable `.exe` in the releases
- [ ] Image published to a registry
- [x] Door chime card and its Door monitor section on the Device page (12 December 2026: the chime plays through a G-code line over the LAN route while this app is open and the printer is idle; picks are kept between starts; the Door monitor section connects to a running door monitor, keeps its password encrypted, opens it, copies the password, sets a new one, turns cool down on and off, shows the queue and forgets it. Tested against the real door monitor server and a stand-in printer; not on a real printer. Pictures: `device-door`, `device-door-chime`, `device-door-monitor`, `device-queued`)
- [x] Queue button in Send print that hands a job to the door monitor (12 December 2026: the Queue button sits beside Send on the Device page, because the Send print window is not built yet; it wraps the sliced G-code in a .3mf and hands it to the door monitor queue, tested against the real door monitor server. Move it into Send print when that window is built. Done the same day: Send print has Queue beside Send for G-code files, and the Device button stays)
- [ ] Door readings, chimes, cool down and the print queue confirmed on a real printer (the source project has not confirmed them either)

## Records and publishing

- [x] `README.md`, `AGENTS.md`, `HANDOFF.md`, `CLOSEOUT_PROMPT.md`
- [x] Feature docs by category in `docs/` (API collections: not applicable, no HTTP API)
- [x] Design boards in `design/`, one category per page
- [ ] Wiki published (pages ready in `docs/wiki/pending`; the wiki needs its first page)
- [x] Project website, with the repository's About link pointing to it (`site/`, published by `.github/workflows/pages.yml`; Home and Download were opened at the published address on 11 December 2026, in Chromium only)
- [x] Website: a Features page that lists every feature (138 now) with a state each, one article per feature, and a build check that stops when the list and the feature boards disagree (`site/src/features.json`; 21 work on the website, 15 in part, checked on the built pages on 12 December 2026 in Chromium only)
- [x] Website: tools page (Base64, file converter, authenticator codes, QR, colour values). Base64, the file converter, one-time codes with reading a QR code, and the colour translator are built and listed below
- [x] Website: Tools page with Base64 (standard, URL-safe and MIME, padding, lines of 76, strict reading with the exact error position, UTF-8, UTF-16 and Latin-1, data: addresses, files in pieces with pause and cancel, a SHA-256 round trip) and one-time codes (otpauth:// addresses and base32 secrets, SHA-1, SHA-256 and SHA-512, 6 to 8 digits, any period), tested against the published RFC values (`site/src/tools.js`)
- [x] Website: file converter on the Tools page that tells the type from the first bytes and runs in this browser (pictures, tables, STL, hex and bits, text encodings, GZIP, ZIP and 3MF contents; missing libraries listed in grey with what they need), with progress and fix buttons in its own card, and a Base64 history with Undo and JSON or ZIP export (`site/src/convert-core.js`, `site/tests/convert.test.mjs`)
- [x] Website: one-time codes to the board: search, the QR code of the setup address, adding only after one current code is typed back, and accounts kept in this browser sealed with a passphrase (AES-256-GCM, PBKDF2 with 600,000 rounds), locked and unlocked again (`site/tests/otp-keep.test.mjs`)
- [x] Website: the website's own QR reader (`site/src/qr-read.js`: finder squares, perspective from the alignment square, format and version, mask, Reed-Solomon correction, numeric, alphanumeric and byte text) reads a setup QR code from a picture, a pasted or dropped picture or the camera into the one-time codes card, tested on codes the site's own maker drew turned, tilted, noisy, blurred and inverted (`site/tests/qr-read.test.mjs`)
- [x] Website: the Tools page's Types tab (`site/src/types-core.js`) edits JSON in Tree, Code, Split and Table views with a JSONPath filter, a type picker per node, a shape lock and Undo, and writes types for TypeScript, Python, Rust, C#, Go, Kotlin, Swift, Java and JSON Schema from JSON, JSON Schema, TypeScript or GraphQL (`site/tests/types.test.mjs`; TypeScript, Python, Go and Rust output compiled and read back while it was built, Java types only, C#, Kotlin and Swift not compiled)
- [x] Website: the Tools page's Draw tab (`site/src/draw-core.js`) draws on a blank board or an opened, pasted or dropped picture with seven pens, four shapes and an eraser that splits strokes, keys for each, a searchable list of named strokes, Undo and Redo, three toolbar shapes, SVG and PNG export at 1x to 3x, and Clear behind two keys (`site/tests/draw.test.mjs`; mouse drawing, keys, eraser, history, both exports and Clear tried in a browser, stylus pressure not tried)
- [x] Website: the Tools page's Web app tab (`site/src/webapp-core.js`) builds a page from eight elements by click or drag, with a layers list, an inspector for content, style and data, previews at desktop, tablet and phone widths, an Element menu with keys, Undo and Redo, Make version (a ZIP with the site, its data files, nginx, a Dockerfile, a Compose file and a README for the chosen place to run), Roll back and Open project (`site/tests/webapp.test.mjs`; adding, editing, keys, history, widths, binding, both ZIPs, roll back and opening a ZIP tried in a browser; dragging by hand and running the ZIP in Docker not tried; deploying, Git repositories and appliance or cloud images stay in the app)
- [x] Website: Settings has A name of your own (every page, the side menu and the tab title use it, with Undo, earlier names and the shipped name back in one step) and Action sounds (made in the browser, one switch, a volume, a test for each sound, quiet in Low stimulation), and a words file dropped anywhere on the window is checked and used at once with Undo (`site/src/prefs.js`).
- [x] Website: notices that name a setting carry its own control and Save (`fixRow` in `site/src/prefs.js`); fields on Settings and the Web app tab check what is typed while it is typed, with a plain line under each (`guide`); and the web app's data folder for Compose has a spot that takes a dropped folder or file (`dataPath` in `site/src/webapp-core.js`).
- [x] Website: a first-run setup guide (language, look, comfort, a name) offered on a first visit, applying each choice at once, with Skip setup, Finish later and Pick up at step N, also on the Settings page (`openSetup` in `site/src/prefs.js`, record `bsg-setup`).
- [x] Website: page tabs like a browser's, pinned, moved, grouped in coloured groups that fold, and docked to any edge, with a menu on each tab and a Page tabs section in Settings (`visitTab` and the other tab helpers in `site/src/controls-core.js`, the strip in `site/src/controls.js`, record `bsg-tabs`).
- [x] Website: a drumroll on the Download page when GitHub says Actions is turned off for the account, ending on the account's name, with sound on a press (`actionsState` in `site/release.mjs`, `site/src/drumroll.js`).
- [x] Website: in the web app builder the right-click menu and long press lead with the builder's own actions (edit its settings, select the parent, add one before or after, duplicate, group in a section, move, copy and paste style, hide, lock, save as a component, undo, delete), and every website action waits behind one row, More from this site, which opens below on a computer and as a second page with Back on a phone (`builder()` in `site/src/controls.js`, the web app's in `site/src/tools.js`, `addNear`, `flag`, `component` and `insertComponent` in `site/src/webapp-core.js`).
- [x] Website: on a phone a long press opens the part menu without selecting the page's text, and the house dropdowns open as a solid sheet at the bottom of the screen without bringing up the keyboard (`site/src/controls.js`, `wireCombo` in `site/src/site.js`).
- [x] Website: the Screens page and the guides show small copies of the captures (480 pixels wide, made at build time with Node's own zlib in `site/thumbs.mjs`) and open the full capture on a tap, and the grid skips drawing cards that are off screen, so a phone no longer runs out of memory on the Screens page.
- [x] Website: every roadmap item shows when it was ticked, or when an open item was added, read from git's history of ROADMAP.md, and the Roadmap page says when it last changed. Every time the website shows is Eastern time (Toronto) on a 24-hour clock with EST or EDT (`stamp` and `roadmapTimes` in `site/build.mjs`, `when` in `site/src/site.js`).
- [x] Website: Rainbow accent, drawn first on the Settings board (`design/website/SiteSettings.dc.html`): a sixth swatch walks the accent round the colour wheel, with a panel for speed (13 steps, one lap a minute to one every two seconds), the way round, every colour, warm, cool or a range of your own, saturation, brightness and smooth or eight held steps. It holds its first colour when motion is reduced or off and pauses while the tab is hidden; the setup guide and Settings on a schedule offer it too (`cleanRainbow`, `rainbowHue` and `rainbowVars` in `site/src/controls-core.js`, tests in `site/tests/rainbow.test.mjs`).
- [x] Website: the Home page reads like a product page, drawn first in the website design boards (`design/website/`): a headline with a tilted stack of real captures, a strip of real numbers (roadmap items built, features that work here, captures, stages), four showcase rows (slicing, preview, printers, melodies) that each say how far that part is proved, three reasons to pick it, and a closing download band. The download button still shows only for a checked release, and the motion has a still path.
- [ ] Website: activity panel (notifications, local history with restore, bulk actions, exports) (12 December 2026: the Activity page and the bell are built. Notifications and the history of changes with Restore, labels, date filters and prune work; export in nine formats with import back, and select many with shift ranges, work on the Activity lists. Not yet: encrypted 7z, and export and select many on the Features, Changes and Screens lists)
- [x] Website: right-click menus with shortcuts, the appearance editor, locks with the unlock steps and the help desk form (12 December 2026: menus on every part with a filter and their keys, restyling one part with the colour picker, folds, the two-step lock wizard with the six mixes and a QR code for a one-time code, the wait games and the help desk form, built and checked in Chromium)
- [x] Website: English, Cantonese or both, a playful level from 1 to 5 for each language, the words file, School mode (renamable, PIN or password to turn off, every Cantonese and dim sum part left out site-wide), focus modes, the narrator, settings on a schedule, the dim sum surprise with photos from the public catalogue, and the clean-up reminder with quiet hours (`site/src/prefs.js`, `site/src/prefs-core.js`, `site/src/yue.json`; checked on the built pages at 1440, 390 and 320 pixels wide on 12 December 2026, Chromium only)
- [ ] Website: the one-press accessibility tools menu and action sounds
- [x] Website: the door monitor's captures on the Screens page (its own captures and the deployment assistant's, each with a written title and alt text, and a Surface list entry for each; checked on the built Screens page on 12 December 2026 in Chromium only)
- [x] Website: a Changes page with every app release, its code name, date, build time and the commits it brought, and What changed in the newest release on the Download page (`site/release.mjs`, `changelog`; checked on the built pages on 12 December 2026 in Chromium only)
- [x] Website: Reset on the Settings page asks for two turned keys and a full slide, with nothing to type, and the motion grows with the slide (checked on the built Settings page at three widths on 12 December 2026 in Chromium only)
- [ ] Website: the notice on the Download page for when the build service is switched off for the account, with its drumroll
- [ ] Hosted and appliance delivery forms. Decided on 12 December 2026 for one form: the door monitor runs as a Docker web app on the network, because it has to keep watching the printer while this desktop app is closed (see "Door monitor" below). The other forms are not applicable so far: the desktop app itself drives a local printer, so a server form of it would have nothing to run; to be decided with a written reason per form.
