# Closeout prompt

Copy this into a new session to pick the work up.

```
Repository: Ding-Ding-Projects/bambu-studio-glass-desktop (public, branch main).
Bambu Studio Glass: Windows desktop port of Bambu Studio. Electron app with a glass HTML UI
(app/), C++17 engine (engine/), build assistant app (tools/build-assistant/).

Done in this round:
- build.bat, build-installer.bat, download-dependencies.bat (pinned, SHA-256 checked tools).
- LAN mode: MQTT/TLS status and controls, FTPS upload, print start, certificate pinning.
  Tested against the fake printer only.
- Bambu account: first-start terms; Bambu Lab's network plugin downloads in the background
  from Bambu Lab's servers (Bambu-only HTTPS hosts, safe unzip, Authenticode on Windows),
  setting to turn it off; sign-in through the C++ host bsg-cloud; plugin tracking turned off.
  Tested with a fake plugin and fake server only.
- Build assistant app over the root scripts, carrying its own source with per-file SHA-256.
  Its window is on the same glass kit as the app (copy in tools/build-assistant/ui/kit, kept
  current by scripts/sync-kit.cjs), with a strip of build steps read from the scripts' output.
  Pictures: tools/screenshots/build-assistant.cjs. Not opened on Windows, no real build run.
- Important buttons are filled buttons and every filled button carries the shiny highlight;
  danger buttons and the button that agrees to Bambu Lab's terms never do.
- Release workflow on every push: normal release bound to the exact commit, code name,
  timing, hashes, evidence upload. No tests or lint in GitHub Actions by design.
- ROADMAP.md, HANDOFF.md, docs/ by category, wiki pages made by site/wiki.mjs in docs/wiki (GitHub's Wiki tab is off).
- docs/move-map.md: what the move from Bambu Studio takes, in stages. design/screen-map/: 151
  Claude Design boards (15 screens, 136 required features), designs only, look unchecked.
- Wording rule: the AMS is shown as "Ink Dispenser" and filament as "Ink".
- docs/move-map.md also covers how slicing works (today and planned) and the source fork's
  print melodies, drawn as the Melodies and MelodyCreator boards. The melody list and
  keeping the picks for the next project, with Import and Export, are now built, and so
  is the Melody creator (Add to start or end G-code is not).
- Prepare holds several objects on one plate with Add model, Arrange all, Undo and Redo, and
  the Move, Rotate, Scale, Lay on face (with Auto orient) and Measure tools (app/ui/plate.js,
  app/ui/lib/plate.js, app/plate.cjs), more than one plate, Cut (app/ui/lib/cut.js), Supports,
  Seam and Colour painting (app/ui/lib/paint.js) and Text (app/ui/lib/text.js). Painting is
  kept with the plate but not sent to the slicing engines yet. Canvas pages are numbered and
  labelled, the regex builder toggle sits inside each search field, and buttons carry icons.
- Board match: every built screen compared with its board and fixed; Prepare's print settings
  rebuilt to the board. Open gaps are listed in HANDOFF.md under Board match.
- Home's update card checks GitHub for a newer Release build; release builds are numbered
  0.1.<run> through scripts/package-app.cjs. A real Windows self-update is not tried yet.
- Look review: tools/screenshots/review.cjs takes every picture at a set size and theme
  (BSG_REVIEW_SIZE, BSG_REVIEW_THEME). Every screen was looked at in light and dark at
  1440x900 and 1040x700; fixes went into app/ui/app.css (notices, Selected card, Preview
  line types, Melodies lists, Slice places dialog).

- Interface rebuilt on the glass kit: title bar with command search, left rail, Home (recent
  files), Preferences (nine categories, search, defaults, backup), house dropdowns and search
  with a regex builder, right-click menu, two-key confirmation (turn two keys, then slide to the end; nothing typed), dark and light themes.
  First start in six steps (region, terms the person ticks, printers owned, plug-in or own
  network only); nothing is saved before the last step. npm run shots in app/ retakes
  docs/screenshots from the running app. Problems screen (title-bar button with a count): each
  open problem says what happened, what was kept and how to recover, with a code and a session
  event log; blocking ones open as a full-screen alarm; damaged settings are restored from the
  backup or reset with two keys. Pictures of it come from tools/screenshots/plan-damaged.cjs
  (set BSG_SHOTS_PLAN). Not built: Ink runout problems.
  Project screen (rail tab): opens a .3mf project and shows its cover and description, print
  profile, plates, bill of materials (sets to make, Copy as CSV) and stored files (Save a
  copy). Reading only, through app/project.cjs in the main process; nothing changes the file.
  Tried with a generated sample project only. Not built: changing a project, opening a plate
  from a project in Prepare. Every text button carries an icon (a test checks it).
  Preview: built to its board. G-code is read in the main process by app/gcode-reader.cjs
  (speed, width, flow, fan, temperature, Ink slot and time per move, arcs, the file's totals);
  the page is app/ui/previewpage.js, drawing app/ui/preview.js, wording app/ui/lib/gcodeview.js.
  Nine Colour by choices, line type list with search and switches, layer and move sliders,
  Play the build, totals, time per layer chart, Ink by slot. Tests: app/tests/gcode.test.cjs.
  Not tried with G-code from Bambu Studio itself. Not built: a 3D toolpath view.
  Prepare: built to its board. Objects list, Selected card with Object actions, printer,
  plate type, Ink slot and process presets of the full engine (values read from the preset
  files by app/profiles.cjs), where each value comes from, All process settings, the slicing
  card with steps and result. Panel app/ui/preparepanel.js, logic app/ui/lib/prepare.js,
  tests app/tests/prepare.test.cjs with a stand-in engine. Not tried with the real full
  engine. Not built: several objects, the 3D tools, Sync from Ink Dispenser.

- Project website: site/ (plain Node.js build, no package, fonts shipped in site/fonts) makes
  Home, Screens, Roadmap, Features, Tools, Move map, Docs, Download, Changes, Activity, Settings and a not-found page from the
  repository's own documents, pictures and newest release. .github/workflows/pages.yml
  publishes it to GitHub Pages on each push to main and after each Release run. The download
  button shows only for a release that passes every check in site/release.mjs. Boards in
  design/website/. Pictures of the built pages in docs/screenshots/website (site/capture.cjs).
  The Features page comes from site/src/features.json: 138 features, each with a state that says
  what the website does for it (88 work there, 15 in part, 35 described only, none left unbuilt)
  and an article page. The build stops if that list and the boards in
  design/screen-map/features-* disagree. Never take a feature off the list. The Tools page
  now ends with the Installer, Models and Build tabs (12 December 2026). Most of the 35 features
  still described only need a machine, a server or release records the website cannot reach, so
  read each one's article before building it there. Next for the
  website, in ROADMAP.md: the rest of the tools page (reading a QR code from a picture or the camera, a JSON
  editor, drawing on pictures; Base64 with its history, the file converter in site/src/convert-core.js,
  one-time codes with accounts kept sealed by a passphrase (site/tests/otp-keep.test.mjs), a setup QR code
  read from a picture or the camera by site/src/qr-read.js (site/tests/qr-read.test.mjs) and the
  colour translator are in site/src/tools.js), export and select many on the other lists and encrypted 7z (the Activity
  page in site/src/activity.js, record.js and exports-core.js has them for notices, history and settings;
  tests in site/tests/activity.test.mjs) (menus, restyling, colours, folds, the two-step lock wizard with its QR code
  and the help desk form are in site/src/controls.js and site/src/qr-core.js, tests in site/tests/controls.test.mjs and qr.test.mjs),
  the accessibility tools menu and action sounds. Language, playful levels, the
  words file, School mode, focus modes, the narrator, schedules, the dim sum surprise and the
  clean-up reminder are in site/src/prefs.js (tests in site/tests/prefs.test.mjs); set a feature to "here" only after trying it
  on the built pages. site/src/screens.json names all 142 pictures in docs/screenshots and its door-monitor folders.
  Tests: node --test site/tests/*.test.mjs. Home and Download were opened at the published address
  (https://ding-ding-projects.github.io/bambu-studio-glass-desktop/). Not checked: the other
  pages at that address, Firefox and Safari, the boards in the Claude Design viewer.

- Full slicing engine: engine/slicer/ holds bsg-slicer, a driver over the source fork's
  slicing library (pinned in engine/slicer/fork.json), built inside the fork's own build.
  It lists the fork's printer, process and Ink presets and slices with infill, top and
  bottom, and the printer's own start and end G-code. app/slicer.cjs uses it when present
  and falls back to the small engine; the window calls it through window.bsg.slicer.
  Checked on Linux only. .github/workflows/slicer.yml builds and packages it on Windows and
  publishes the zip as a prerelease bsg-slicer-<fork commit>-r<run>; the build scripts fetch
  such a zip once build.manifest.json pins one under "slicer" (bsg-slicer-c97a7f6e-r4 is pinned).
  Not built: preset pickers in the window; Prepare, Home and Device still say walls only.
  A slice can also be sent elsewhere and fetched back (app/destinations/, window.bsg.destinations):
  a slice service in Docker (engine/slice-service, with its own drag-and-drop page), a Docker
  host or a Windows machine over SSH, a Windows server on AWS, and GitHub Actions in a public
  repository the app makes, with files sealed on this computer. Tested against stand-ins only;
  see docs/slicing/destinations.md. Screens in app/ui/destinations.js: Where to slice, Slice
  places, far slice steps, failures and the drumroll; never run against a real place.

- Door monitor (door-monitor/): the source project's printer door monitor as a web app in
  Docker, page on the glass kit. Dockerfile and compose.yaml build and start it (checked on
  Linux with a stand-in base image); host.bat and scripts/host.ps1 host it from Windows or over
  SSH (not run). door-monitor/assistant is the deployment assistant window (this computer or
  SSH, Docker check, build or pull, start, health, hand over the printer, open signed in,
  password, logs, update, stop, remove); run on Linux against a local Docker engine and a
  stand-in printer only. Captures in docs/screenshots/door-monitor(/assistant). The app's Door chime
  card, Door monitor section and Queue button (beside Send on Device, and in Send print) are
  on the Device page (app/door.cjs, app/door-monitor.cjs, app/ui/doorcards.js),
  tested against the real door monitor server, not a real printer.
- Send print (app/ui/sendprint.js): printer, job name, plate, bed levelling, flow calibration,
  timelapse, Ink Dispenser on or off with Ink to slot picks, start after upload, Queue, upload
  progress and a sent view. Tried against the stand-in printer only. Not built: Bambu Cloud
  route.
- Ink Dispenser card on Device (app/ui/device.js, dispenser() in app/ui/lib/sendprint.js): slots,
  outside spool, amount left, humidity, slot search. Stand-in printer only.
- Camera card on Device (app/ui/camera.js, app/printer/camera.cjs): P1/A1 pictures on port 6000,
  X1/H2 stream address only. Stand-in camera only.
- Multi-device tab (app/ui/farm.js, rules in app/ui/lib/farm.js): every printer as tiles or a list,
  state and model filters, search, pause, resume and send the plate to several, door monitor
  queue. Pause selected and Send plate not run end to end; stand-in printer only.
- Melodies (app/ui/melodies.js, rules in app/ui/lib/melodies.js, catalogue from the source fork
  by tools/melodies/build-catalog.mjs): 312 tunes over 19 stages, previews on this computer,
  seasonal themes, picks kept for the next project (app/melodies.cjs), Import, Export and Undo
  import, sent to the full engine as phase_melodies. Stand-in slicer only; the real engine was
  not run with picks and no printer has played them.
- Melody creator (app/ui/melodycreator.js, rules in app/ui/lib/melody-model.js): three-voice
  steps, presets, quick notation, preview, Save and Open, G-code block, Play on printer.
  Stand-in only. Add to start or end G-code not built (needs a preset G-code editor or a
  longer override than app/slicer.cjs allows).
- Setup started the app with --squirrel-firstrun and the old handler quit on it, so setup
  looked like it did nothing. Fixed in app/squirrel.cjs; the Release workflow now opens the
  packaged app (as setup does, and plain) with BSG_START_CHECK before publishing.
- State at the early closeout on 12 December 2026, 16:02 Eastern (full build task): every piece of
  work is on main, nothing parked. Newest pieces: Print history page (app/print-history.cjs,
  app/ui/printhistory.js), path boxes with a drop helper (app/paths.cjs, app/ui/pathfield.js),
  and board likeness passes on Printer farm, Send print job and Melody creator. Stages on main:
  8 of 11 (1 to 5, 7, 8 and 9, 11); stage 10 (the 136 features) is under way; stage 6 cloud
  printers waits on the owner's own Bambu sign-in and terms, which come last, then the full
  testing pass. Next likeness passes: Preferences and Problems (render the board with
  site/board-shots.cjs and the screen with tools/screenshots, then change the screen without
  removing features). After that: the web app version, the appliance version, a deployment
  app, and hosting the web app on AWS with a one-click deploy that returns the load balancer
  link (the owner presses deploy, since it runs in their AWS account and costs money).

Not proved yet: any GitHub Actions run (not visible from the last environment), the scripts
on a real Windows machine, Bambu Lab's real plugin download and sign-in, a real printer, the door monitor's
host script, assistant on Windows, SSH deployment and portable .exe.

Next: check the first release run and download it; run build.bat --run on fresh Windows;
try a real printer and a real Bambu Lab account; get slicer.yml green and pin its zip in
build.manifest.json (see HANDOFF.md, Next 5); then continue ROADMAP.md.
Local checks: ctest in build/, npm test in app/, tools/build-assistant/,
door-monitor/server/ and door-monitor/assistant/,
node --test site/tests/*.test.mjs.
```
