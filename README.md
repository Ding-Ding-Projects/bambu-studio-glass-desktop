# Bambu Studio Glass Desktop

<!-- tabs: written by node site/readme-tabs.mjs -->
**Overview** · [Build it](#build-it) · [Releases](#releases) · [Website](#website) · [Status](#status) · [License](#license)
<!-- /tabs -->

A port of Bambu Studio to a Windows desktop app with a glass HTML interface and a C++ engine.

![Prepare, with a model on the plate](docs/screenshots/prepare.png)

| Home | Preview | Device | Preferences |
| --- | --- | --- | --- |
| ![Home](docs/screenshots/home.png) | ![Preview](docs/screenshots/preview.png) | ![Device](docs/screenshots/device.png) | ![Preferences](docs/screenshots/preferences.png) |

More pictures, all taken from the running app by `npm run shots`, are in [docs/screenshots](docs/screenshots).

[![A film of the app: first start, a project, Prepare, Melodies, slicing, Preview and Device. Select to play it](docs/recording/app-tour.png)](docs/recording/app-tour.webm)

The film above (1 min 56 s, no sound) was made at commit `9f94849` by `node tools/recording/record.mjs`, which runs the app from its source on Linux in a virtual screen with stand-in printers and clicks through the same steps as the captures. [How it was made](docs/recording/README.md)

- **Interface (`app/`):** HTML and CSS in an Electron window, styled with the Bambu Studio Glass design kit (Material Design 3 with glass surfaces). Home lists recent files and printers, Prepare shows the model on the plate, Preview shows the sliced G-code layer by layer, Device talks to your printers, and Preferences holds every setting with a search. [More](docs/interface/README.md)
- **Engine (`engine/`):** a C++17 program with no outside dependencies. It reads STL and OBJ, slices into layers, writes G-code (walls only for now) and reads G-code back for the preview.
- **Full slicing engine (`engine/slicer/`):** `bsg-slicer`, a small driver over the source fork's own slicing library and profiles: infill, top and bottom surfaces, supports and the printer's own start and end G-code. The app slices with it when it is present. It works on Linux; the Windows build and its place in the releases are not proved yet. [More](docs/slicing/README.md)
- **Printers on your network:** live status, pause, resume, stop, light, and sending a file to print, over the printer's own LAN protocol. [More](docs/printers/README.md)
- **Bambu account:** sign-in and cloud features through Bambu Lab's official network plugin, which the app downloads from Bambu Lab only after you choose it during first start and agree to its terms. The app sends no usage statistics. [More](docs/bambu-account/README.md)
- **Build assistant (`tools/build-assistant/`):** a small app with Build, Build and run, and Build installer buttons. [More](tools/build-assistant/README.md)

## Build it

On Windows, from a fresh machine:

```
.\build.bat --run
```

That installs what is missing (pinned versions, checked by SHA-256), builds the engine and the app, and starts it. `.\build-installer.bat` makes the Squirrel.Windows installer and publishes a GitHub release. See [Building](docs/building/README.md) for every flag.

By hand, with CMake 3.16+, a C++17 compiler and Node.js 22:

```
cmake -S engine -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release
ctest --test-dir build -C Release

cd app
npm ci
npm test
npm start
```

`npm ci` also downloads the desktop runtime binary, and `npm start` and every `npm run dist:*` first check that every package is fully installed and install whatever is missing (`scripts/ensure-deps.cjs`).

## Releases

Every push builds on GitHub Actions and publishes a normal release with the installer (`Setup.exe`, `RELEASES`, `.nupkg`), the portable app, the build assistant and `SHA256SUMS.txt`. Nothing is signed, so Windows may warn about an unknown publisher. Actions runs no tests; they are run locally before each push.

## Website

The project website is built from this repository by [`site/`](site/README.md) and published on GitHub Pages at <https://ding-ding-projects.github.io/bambu-studio-glass-desktop/>. It shows the pictures above, the roadmap, the move map, the docs, a Features page that says for each of the 138 listed features whether it works on the website yet, a Tools page with Base64 and one-time codes that run in the browser and keep nothing, and, only when the newest release passes every check, a download button. It is a website about the app; it does not run the app.

![The website's Home page in the dark theme, with a real capture of the app, the release state and the roadmap count](docs/screenshots/website/home-dark.png)

These pictures were taken from the built pages by `site/capture.cjs`, in the desktop runtime under a virtual display on Linux. No other browser was tried.

<details>
<summary>Desktop, 1440 x 900</summary>

| | |
| --- | --- |
| ![Home in the light theme](docs/screenshots/website/home-light.png) | ![The Screens page with every capture of the app](docs/screenshots/website/screens-dark.png) |
| ![The Screens page in the light theme with the surface list open and a pattern typed into its filter](docs/screenshots/website/screens-surface-list-light.png) | ![The capture viewer open on the Prepare capture](docs/screenshots/website/screens-viewer-dark.png) |
| ![The Roadmap page with every item and a progress bar per section](docs/screenshots/website/roadmap-dark.png) | ![The Roadmap page filtered with the pattern ink or printer](docs/screenshots/website/roadmap-filter-dark.png) |
| ![The Move map page with the third stage chosen on the route](docs/screenshots/website/move-map-dark.png) | ![A docs article, Building, with its contents list](docs/screenshots/website/docs-article-dark.png) |
| ![The Download page in the dark theme with a checked release, its checks and its hash](docs/screenshots/website/download-dark.png) | ![The Download page in the light theme](docs/screenshots/website/download-light.png) |
| ![The Settings page with theme, accent colour, motion, glass and text size, and a live preview](docs/screenshots/website/settings-dark.png) | ![The Settings page in the light theme with the violet accent colour](docs/screenshots/website/settings-violet-light.png) |
| ![The search dialog with results for the word ink](docs/screenshots/website/search-dark.png) | ![The page shown for an address that does not exist](docs/screenshots/website/not-found-dark.png) |
| ![The Features page listing every feature in groups, each with its state, beside a count of how many work on the website](docs/screenshots/website/features-dark.png) | ![The Features page in the light theme with the state list set to Works here](docs/screenshots/website/features-works-here-light.png) |
| ![A feature article, Search with patterns, with its state, its sections and suggested articles](docs/screenshots/website/feature-article-dark.png) | ![The Tools page, Base64: text typed on the left, options on the right, and the result with Round trip checked](docs/screenshots/website/tools-base64-dark.png) |
| ![The Tools page in the light theme decoding Base64 that has a line break inside, with the error naming character 17, line 1, column 17](docs/screenshots/website/tools-base64-error-light.png) | ![The Tools page decoding a data: address back into the picture it holds](docs/screenshots/website/tools-base64-picture-dark.png) |
| ![The Tools page, One-time codes: two accounts with their current codes, countdown rings and the next code shown for one, beside the form to add an account](docs/screenshots/website/tools-codes-dark.png) | ![The Changes page: every release with its code name, date, build time and the commits it brought](docs/screenshots/website/changes-dark.png) |
| ![The Changes page in the light theme showing only releases whose changes are on GitHub alone](docs/screenshots/website/changes-only-github-light.png) | ![The Download page with What changed in the newest release beside the installer](docs/screenshots/website/download-changes-dark.png) |
| ![Settings, Reset opened: two keys to turn and a locked slide, nothing to type](docs/screenshots/website/settings-two-key-open-dark.png) | ![Settings in the light theme with both keys turned and the slide armed](docs/screenshots/website/settings-two-key-armed-light.png) |
| ![Settings with both keys turned and the slide pulled to 72 percent, its stripes and sparks speeding up](docs/screenshots/website/settings-two-key-sliding-dark.png) | ![The Screens page with the surface list set to Door monitor](docs/screenshots/website/screens-door-monitor-dark.png) |
| ![The docs article on the door monitor and its deployment assistant](docs/screenshots/website/docs-door-monitor-dark.png) | |
| ![Settings, Language and voice: English, Cantonese or both, playful level and narrator](docs/screenshots/website/settings-language-dark.png) | ![Settings in the light theme with English and Cantonese shown together](docs/screenshots/website/settings-both-languages-light.png) |
| ![Home in the dark theme with the website in Cantonese](docs/screenshots/website/home-cantonese-dark.png) | ![Home in the light theme with English and Cantonese side by side](docs/screenshots/website/home-both-languages-light.png) |
| ![Settings, School mode, which leaves out every Cantonese, words file and dim sum part](docs/screenshots/website/settings-school-mode-dark.png) | ![The Features page in the light theme with School mode on](docs/screenshots/website/features-school-mode-light.png) |
| ![A feature article with School mode on](docs/screenshots/website/feature-dim-sum-school-mode-dark.png) | ![Home with the dim sum surprise showing](docs/screenshots/website/home-dim-sum-dark.png) |
| ![Settings, Schedules: a rule that turns the dark theme on in the evening](docs/screenshots/website/settings-schedule-dark.png) | ![Settings, Focus modes in the light theme with the time and momentum helpers on](docs/screenshots/website/settings-focus-light.png) |
| ![The Activity page: the notification centre with kind chips beside the history of changes with Restore on each entry](docs/screenshots/website/activity-dark.png) | ![The Activity page in the light theme](docs/screenshots/website/activity-light.png) |
| ![Three notifications picked with a shift-click, the selection bar offering the page, invert, none, mark read, export and clear](docs/screenshots/website/activity-selected-dark.png) | ![A history entry opened to show each setting before and after, in the light theme](docs/screenshots/website/activity-history-diff-light.png) |
| ![The export dialog: JSON, CSV, TSV, YAML, XML, Markdown, HTML, plain text and ZIP, each saying what it loses](docs/screenshots/website/activity-export-dark.png) | ![Clearing a notification behind two turned keys and the slide at 70 percent, with the list of what goes](docs/screenshots/website/activity-clear-two-key-light.png) |
| ![The menu of a panel on the Features page: a filter field, copy, read aloud, restyle, fold, lock, what is this, search and the theme, each with its keys](docs/screenshots/website/controls-menu-dark.png) | ![The same menu in the light theme narrowed to two actions by its filter, with the pattern builder open](docs/screenshots/website/controls-menu-filter-light.png) |
| ![Restyling the Home hero in the light theme: the fill colour picker with quick hues, the colour in HSL, OKLCH and HWB, and its contrast](docs/screenshots/website/controls-restyle-light.png) | ![The colour translator on the Tools page](docs/screenshots/website/tools-colour-dark.png) |
| ![Step 1 of 2 of the lock wizard, with the dropdown of six ways to open a lock](docs/screenshots/website/controls-lock-new-dark.png) | ![A locked panel on Home in the light theme, covered until it is unlocked](docs/screenshots/website/controls-locked-light.png) |
| ![The unlock dialog after a wrong PIN](docs/screenshots/website/controls-unlock-wrong-dark.png) | ![The 30-second wait after five wrong tries, with whack-a-mole open to clear it](docs/screenshots/website/controls-lock-wait-dark.png) |
| ![The clock game in the light theme: what time does the clock show](docs/screenshots/website/controls-lock-clock-light.png) | ![The help desk form inside the unlock dialog, answered with the steps for a forgotten PIN](docs/screenshots/website/controls-help-desk-dark.png) |
| ![Step 2 of 2 of the lock wizard in the light theme, with the QR code and key for an authenticator app](docs/screenshots/website/controls-lock-qr-light.png) | ![The same step on a phone, 390 pixels wide, with a PIN, a password and a one-time code](docs/screenshots/website/controls-lock-qr-phone-dark.png) |
| ![Settings, Parts you changed: the logo, restyled parts, locked parts, folded panels and every key](docs/screenshots/website/settings-parts-dark.png) | ![Settings in the light theme with the own accent colour picker open](docs/screenshots/website/settings-own-accent-light.png) |
| ![The website with a pink accent of the visitor's own](docs/screenshots/website/settings-own-accent-on-dark.png) | ![The info button on a Settings row opened, with what it does and the steps](docs/screenshots/website/settings-info-dark.png) |
| ![The Features page in the light theme with its filters folded](docs/screenshots/website/features-folded-light.png) | ![The colour translator in the light theme](docs/screenshots/website/tools-colour-light.png) |
| ![The file converter on the Tools page: the drop card on the left and every conversion listed on the right, the ready ones with a green dot and the missing ones in grey with what they need](docs/screenshots/website/tools-converter-light.png) | ![A CSV of Inks converted to a JSON list of records, with the rows that fit this file marked](docs/screenshots/website/tools-converter-csv-dark.png) |
| ![A broken CSV in the converter: the error names line 2, marks the character, and offers Read quotes as plain text, Try again and Choose another file](docs/screenshots/website/tools-converter-fix-dark.png) | ![A picture converted to WebP at quality 72 in the light theme, with its size before and after](docs/screenshots/website/tools-converter-picture-light.png) |
| ![A 3MF project opened in the converter, listing the files inside with Save and Convert for each](docs/screenshots/website/tools-converter-zip-dark.png) | ![The Base64 history with two results, Undo clear ready, and Save as JSON or ZIP](docs/screenshots/website/tools-base64-history-light.png) |
| ![Adding an account: the QR code of its setup address for a phone to scan, the code typed back, and the error when it does not match](docs/screenshots/website/tools-codes-check-light.png) | ![The accounts kept in this browser, sealed with a passphrase, with Lock now and Stop keeping](docs/screenshots/website/tools-codes-kept-dark.png) |
| ![The kept accounts locked in the light theme, after a wrong passphrase that changed nothing](docs/screenshots/website/tools-codes-locked-light.png) | ![A setup QR code read from a picture: the address filled in, its account named and its QR drawn again](docs/screenshots/website/tools-codes-read-light.png) |
| ![The camera reading a QR code inside the glowing frame, saying the code is a web address and not a setup address](docs/screenshots/website/tools-codes-camera-dark.png) | ![The camera view on a phone in the dark theme](docs/screenshots/website/phone-codes-camera-dark.png) |
| ![The Types tab: the sample print job as a tree with its layer height selected, and the TypeScript it makes](docs/screenshots/website/tools-types-dark.png) | ![Split view in the light theme, tree beside the JSON text, writing Rust with serde](docs/screenshots/website/tools-types-split-light.png) |
| ![The shape lock flagging layer height turned from a number into text, with Change it back, and the Python it makes](docs/screenshots/website/tools-types-lock-dark.png) | ![A GraphQL source read into Kotlin data classes](docs/screenshots/website/tools-types-graphql-light.png) |
| ![Go types made from the selected plate only](docs/screenshots/website/tools-types-node-dark.png) | ![The table view of the plates on a phone in the dark theme](docs/screenshots/website/phone-types-table-dark.png) |
| ![The Draw tab: a ring, an arrow, a brush loop, neon, a highlighter and pencil drawn on an opened picture](docs/screenshots/website/tools-draw-dark.png) | ![The pens arranged as a disc in the light theme, with SVG export picked](docs/screenshots/website/tools-draw-disc-light.png) |
| ![Clear every stroke asks for two keys and a full slide](docs/screenshots/website/tools-draw-clear-dark.png) | ![The pens, colours and board on a phone in the dark theme](docs/screenshots/website/phone-draw-dark.png) |
| ![The Web app tab: elements, layers, a live preview of a print farm page with printer cards and a queue table, and Make version](docs/screenshots/website/tools-webapp-dark.png) | ![The phone-width preview with the Element menu open and its keys, in the light theme](docs/screenshots/website/tools-webapp-phone-menu-light.png) |
| ![Version 1 is ready: the ZIP's files, with Docker run steps](docs/screenshots/website/tools-webapp-done-dark.png) | ![The live preview and Make version on a phone in the dark theme](docs/screenshots/website/phone-webapp-dark.png) |
| ![Settings: a name of your own, with earlier names, and Action sounds with a volume and a button for each sound, in the dark theme](docs/screenshots/website/settings-name-sounds-dark.png) | ![A words file held over the Home page: the glass panel that takes it](docs/screenshots/website/words-drop-light.png) |
| ![A name of your own on a phone in the light theme](docs/screenshots/website/phone-settings-name-light.png) | ![A notice that names a setting, with its switch and Save right in it](docs/screenshots/website/quick-fix-toast-light.png) |
| ![A schedule rule that checks itself while typing: how long it runs, and dates the wrong way round](docs/screenshots/website/settings-guided-rule-dark.png) | ![School mode's PIN and its repeat checked while typing, on a phone](docs/screenshots/website/phone-guided-pin-light.png) |
| ![The web app's data folder field with the drop spot beside it](docs/screenshots/website/tools-webapp-path-light.png) | ![The setup guide offered on a first visit, in the dark theme](docs/screenshots/website/setup-invite-dark.png) |
| ![Setup step 2, Choose a look: theme, accent colour and text size, with a sample panel](docs/screenshots/website/setup-look-light.png) | ![Setup finished: every choice listed, with All settings and Close](docs/screenshots/website/setup-done-dark.png) |
| ![Setup step 1, Pick a language, on a phone](docs/screenshots/website/phone-setup-language-light.png) | ![The Setup guide on Settings, paused at step 3 with Pick up at step 3](docs/screenshots/website/settings-setup-guide-light.png) |
| ![Page tabs on top: a pinned Home tab, a violet group named Make things with two tabs, and two loose tabs](docs/screenshots/website/tabs-group-dark.png) | ![A tab's own menu: pin, move, groups and close](docs/screenshots/website/tabs-menu-light.png) |
| ![Page tabs docked to the left edge as a column](docs/screenshots/website/tabs-left-light.png) | ![The Page tabs section on Settings, with the strip docked to the bottom](docs/screenshots/website/settings-tabs-light.png) |
| ![Page tabs on a phone, always on top](docs/screenshots/website/phone-tabs-dark.png) | ![The drumroll on the Download page: the drum shaking and the bar filling](docs/screenshots/website/download-drumroll-rolling-dark.png) |
| ![The drumroll's reveal: the account with GitHub Actions turned off](docs/screenshots/website/download-drumroll-reveal-light.png) | ![The drumroll's reveal on a phone](docs/screenshots/website/phone-download-drumroll-dark.png) |

</details>

<details>
<summary>Phone, 390 x 844</summary>

| | | |
| --- | --- | --- |
| ![Home on a phone in the dark theme, with the bottom bar](docs/screenshots/website/phone-home-dark.png) | ![Home on a phone in the light theme](docs/screenshots/website/phone-home-light.png) | ![The Roadmap page on a phone](docs/screenshots/website/phone-roadmap-dark.png) |
| ![The Download page on a phone](docs/screenshots/website/phone-download-dark.png) | ![The More sheet on a phone, with the rest of the pages](docs/screenshots/website/phone-more-dark.png) | ![The Features page on a phone, with the count first and the groups below](docs/screenshots/website/phone-features-dark.png) |
| ![A feature article on a phone in the light theme](docs/screenshots/website/phone-feature-article-light.png) | ![The Tools page on a phone with text typed for Base64](docs/screenshots/website/phone-tools-dark.png) | ![One-time codes on a phone in the light theme with the test account](docs/screenshots/website/phone-codes-light.png) |
| ![The Changes page on a phone](docs/screenshots/website/phone-changes-dark.png) | ![The Reset slide on a phone in the light theme, both keys turned and the slide at 72 percent](docs/screenshots/website/phone-two-key-light.png) | |
| ![The language settings on a phone with both languages on](docs/screenshots/website/phone-settings-language-dark.png) | ![Home on a phone in Cantonese, light theme](docs/screenshots/website/phone-home-cantonese-light.png) | ![The Activity page on a phone](docs/screenshots/website/phone-activity-dark.png) |
| ![The menu of a part on a phone, opened as a sheet from the bottom](docs/screenshots/website/phone-controls-menu-dark.png)  | ![The file converter on a phone](docs/screenshots/website/phone-converter-dark.png) | ![Adding a one-time code account on a phone, with the QR code of its setup address](docs/screenshots/website/phone-codes-check-dark.png) |

</details>

<details>
<summary>Narrow phone, 320 x 640</summary>

| | | |
| --- | --- | --- |
| ![Home at 320 pixels wide](docs/screenshots/website/narrow-home-dark.png) | ![The Screens page at 320 pixels wide](docs/screenshots/website/narrow-screens-dark.png) | ![The Settings page at 320 pixels wide in the light theme](docs/screenshots/website/narrow-settings-light.png) |
| ![The Features page at 320 pixels wide](docs/screenshots/website/narrow-features-dark.png) | ![The Tools page at 320 pixels wide in the light theme](docs/screenshots/website/narrow-tools-light.png) | ![The Changes page at 320 pixels wide in the light theme](docs/screenshots/website/narrow-changes-light.png) |
| ![The Reset keys at 320 pixels wide with one key turned](docs/screenshots/website/narrow-two-key-dark.png) | | |
| ![Home at 320 pixels wide with both languages](docs/screenshots/website/narrow-home-both-languages-dark.png) | ![Schedules at 320 pixels wide in the light theme](docs/screenshots/website/narrow-settings-schedule-light.png) | ![The Activity page at 320 pixels wide in the light theme](docs/screenshots/website/narrow-activity-light.png) |
| ![The colour translator at 320 pixels wide in the light theme](docs/screenshots/website/narrow-tools-colour-light.png)  | ![The file converter at 320 pixels wide in the light theme](docs/screenshots/website/narrow-converter-light.png) | |

</details>

## Status

Work in progress. See [ROADMAP.md](ROADMAP.md) for what is done and what is not, and [docs/](docs/README.md) for each feature. LAN mode has been tested against a simulated printer, not a real one yet.

## License

GNU Affero General Public License, version 3. See `LICENSE` and `NOTICE.md`. Bambu Lab's network plugin is Bambu Lab's own closed software under Bambu Lab's terms; it is downloaded from Bambu Lab, never included here.
