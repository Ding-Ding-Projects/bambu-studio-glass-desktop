# Earlier screenshots and recorded tour

The original README at [e7ea9cf](https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/blob/e7ea9cf/README.md) showed the material below. Links now resolve from this archive. The images and video are unchanged. The earlier descriptions refer to those builds. A capture time is unavailable unless the original source gives it.

## Desktop and video

![Prepare, with a model on the plate](screenshots/prepare.png)

| Home | Preview | Device | Preferences |
| --- | --- | --- | --- |
| ![Home](screenshots/home.png) | ![Preview](screenshots/preview.png) | ![Device](screenshots/device.png) | ![Preferences](screenshots/preferences.png) |

More pictures, all taken from the running app by `npm run shots`, are in [docs/screenshots](screenshots).

[![A film of the app: first start, a project, Prepare, Melodies, slicing, Preview and Device. Select to play it](recording/app-tour.png)](recording/app-tour.webm)

The film above (1 min 56 s, no sound) was made at commit `9f94849` by `node tools/recording/record.mjs`, which runs the app from its source on Linux in a virtual screen with stand-in printers and clicks through the same steps as the captures. [How it was made](recording/README.md)

## Documentation website

![The website's Home page in the dark theme, with a real capture of the app, the release state and the roadmap count](screenshots/website/home-dark.png)

These pictures were taken from the built pages by `site/capture.cjs`, in the desktop runtime under a virtual display on Linux. No other browser was tried.

<details>
<summary>Desktop, 1440 x 900</summary>

| | |
| --- | --- |
| ![Home in the light theme](screenshots/website/home-light.png) | ![The Screens page with every capture of the app](screenshots/website/screens-dark.png) |
| ![The Screens page in the light theme with the surface list open and a pattern typed into its filter](screenshots/website/screens-surface-list-light.png) | ![The capture viewer open on the Prepare capture](screenshots/website/screens-viewer-dark.png) |
| ![The Roadmap page with every item and a progress bar per section](screenshots/website/roadmap-dark.png) | ![The Roadmap page filtered with the pattern ink or printer](screenshots/website/roadmap-filter-dark.png) |
| ![The Move map page with the third stage chosen on the route](screenshots/website/move-map-dark.png) | ![A docs article, Building, with its contents list](screenshots/website/docs-article-dark.png) |
| ![The Download page in the dark theme with a checked release, its checks and its hash](screenshots/website/download-dark.png) | ![The Download page in the light theme](screenshots/website/download-light.png) |
| ![The Settings page with theme, accent colour, motion, glass and text size, and a live preview](screenshots/website/settings-dark.png) | ![The Settings page in the light theme with the violet accent colour](screenshots/website/settings-violet-light.png) |
| ![The search dialog with results for the word ink](screenshots/website/search-dark.png) | ![The page shown for an address that does not exist](screenshots/website/not-found-dark.png) |
| ![The Features page listing every feature in groups, each with its state, beside a count of how many work on the website](screenshots/website/features-dark.png) | ![The Features page in the light theme with the state list set to Works here](screenshots/website/features-works-here-light.png) |
| ![A feature article, Search with patterns, with its state, its sections and suggested articles](screenshots/website/feature-article-dark.png) | ![The Tools page, Base64: text typed on the left, options on the right, and the result with Round trip checked](screenshots/website/tools-base64-dark.png) |
| ![The Tools page in the light theme decoding Base64 that has a line break inside, with the error naming character 17, line 1, column 17](screenshots/website/tools-base64-error-light.png) | ![The Tools page decoding a data: address back into the picture it holds](screenshots/website/tools-base64-picture-dark.png) |
| ![The Tools page, One-time codes: two accounts with their current codes, countdown rings and the next code shown for one, beside the form to add an account](screenshots/website/tools-codes-dark.png) | ![The Changes page: every release with its code name, date, build time and the commits it brought](screenshots/website/changes-dark.png) |
| ![The Changes page in the light theme showing only releases whose changes are on GitHub alone](screenshots/website/changes-only-github-light.png) | ![The Download page with What changed in the newest release beside the installer](screenshots/website/download-changes-dark.png) |
| ![Settings, Reset opened: two keys to turn and a locked slide, nothing to type](screenshots/website/settings-two-key-open-dark.png) | ![Settings in the light theme with both keys turned and the slide armed](screenshots/website/settings-two-key-armed-light.png) |
| ![Settings with both keys turned and the slide pulled to 72 percent, its stripes and sparks speeding up](screenshots/website/settings-two-key-sliding-dark.png) | ![The Screens page with the surface list set to Door monitor](screenshots/website/screens-door-monitor-dark.png) |
| ![The docs article on the door monitor and its deployment assistant](screenshots/website/docs-door-monitor-dark.png) | |
| ![Settings, Language and voice: English, Cantonese or both, playful level and narrator](screenshots/website/settings-language-dark.png) | ![Settings in the light theme with English and Cantonese shown together](screenshots/website/settings-both-languages-light.png) |
| ![Home in the dark theme with the website in Cantonese](screenshots/website/home-cantonese-dark.png) | ![Home in the light theme with English and Cantonese side by side](screenshots/website/home-both-languages-light.png) |
| ![Settings, School mode, which leaves out every Cantonese, words file and dim sum part](screenshots/website/settings-school-mode-dark.png) | ![The Features page in the light theme with School mode on](screenshots/website/features-school-mode-light.png) |
| ![A feature article with School mode on](screenshots/website/feature-dim-sum-school-mode-dark.png) | ![Home with the dim sum surprise showing](screenshots/website/home-dim-sum-dark.png) |
| ![Settings, Schedules: a rule that turns the dark theme on in the evening](screenshots/website/settings-schedule-dark.png) | ![Settings, Focus modes in the light theme with the time and momentum helpers on](screenshots/website/settings-focus-light.png) |
| ![The Activity page: the notification centre with kind chips beside the history of changes with Restore on each entry](screenshots/website/activity-dark.png) | ![The Activity page in the light theme](screenshots/website/activity-light.png) |
| ![Three notifications picked with a shift-click, the selection bar offering the page, invert, none, mark read, export and clear](screenshots/website/activity-selected-dark.png) | ![A history entry opened to show each setting before and after, in the light theme](screenshots/website/activity-history-diff-light.png) |
| ![The export dialog: JSON, CSV, TSV, YAML, XML, Markdown, HTML, plain text and ZIP, each saying what it loses](screenshots/website/activity-export-dark.png) | ![Clearing a notification behind two turned keys and the slide at 70 percent, with the list of what goes](screenshots/website/activity-clear-two-key-light.png) |
| ![The menu of a panel on the Features page: a filter field, copy, read aloud, restyle, fold, lock, what is this, search and the theme, each with its keys](screenshots/website/controls-menu-dark.png) | ![The same menu in the light theme narrowed to two actions by its filter, with the pattern builder open](screenshots/website/controls-menu-filter-light.png) |
| ![Restyling the Home hero in the light theme: the fill colour picker with quick hues, the colour in HSL, OKLCH and HWB, and its contrast](screenshots/website/controls-restyle-light.png) | ![The colour translator on the Tools page](screenshots/website/tools-colour-dark.png) |
| ![Step 1 of 2 of the lock wizard, with the dropdown of six ways to open a lock](screenshots/website/controls-lock-new-dark.png) | ![A locked panel on Home in the light theme, covered until it is unlocked](screenshots/website/controls-locked-light.png) |
| ![The unlock dialog after a wrong PIN](screenshots/website/controls-unlock-wrong-dark.png) | ![The 30-second wait after five wrong tries, with whack-a-mole open to clear it](screenshots/website/controls-lock-wait-dark.png) |
| ![The clock game in the light theme: what time does the clock show](screenshots/website/controls-lock-clock-light.png) | ![The help desk form inside the unlock dialog, answered with the steps for a forgotten PIN](screenshots/website/controls-help-desk-dark.png) |
| ![Step 2 of 2 of the lock wizard in the light theme, with the QR code and key for an authenticator app](screenshots/website/controls-lock-qr-light.png) | ![The same step on a phone, 390 pixels wide, with a PIN, a password and a one-time code](screenshots/website/controls-lock-qr-phone-dark.png) |
| ![Settings, Parts you changed: the logo, restyled parts, locked parts, folded panels and every key](screenshots/website/settings-parts-dark.png) | ![Settings in the light theme with the own accent colour picker open](screenshots/website/settings-own-accent-light.png) |
| ![The website with a pink accent of the visitor's own](screenshots/website/settings-own-accent-on-dark.png) | ![The info button on a Settings row opened, with what it does and the steps](screenshots/website/settings-info-dark.png) |
| ![The Features page in the light theme with its filters folded](screenshots/website/features-folded-light.png) | ![The colour translator in the light theme](screenshots/website/tools-colour-light.png) |
| ![The file converter on the Tools page: the drop card on the left and every conversion listed on the right, the ready ones with a green dot and the missing ones in grey with what they need](screenshots/website/tools-converter-light.png) | ![A CSV of Inks converted to a JSON list of records, with the rows that fit this file marked](screenshots/website/tools-converter-csv-dark.png) |
| ![A broken CSV in the converter: the error names line 2, marks the character, and offers Read quotes as plain text, Try again and Choose another file](screenshots/website/tools-converter-fix-dark.png) | ![A picture converted to WebP at quality 72 in the light theme, with its size before and after](screenshots/website/tools-converter-picture-light.png) |
| ![A 3MF project opened in the converter, listing the files inside with Save and Convert for each](screenshots/website/tools-converter-zip-dark.png) | ![The Base64 history with two results, Undo clear ready, and Save as JSON or ZIP](screenshots/website/tools-base64-history-light.png) |
| ![Adding an account: the QR code of its setup address for a phone to scan, the code typed back, and the error when it does not match](screenshots/website/tools-codes-check-light.png) | ![The accounts kept in this browser, sealed with a passphrase, with Lock now and Stop keeping](screenshots/website/tools-codes-kept-dark.png) |
| ![The kept accounts locked in the light theme, after a wrong passphrase that changed nothing](screenshots/website/tools-codes-locked-light.png) | ![A setup QR code read from a picture: the address filled in, its account named and its QR drawn again](screenshots/website/tools-codes-read-light.png) |
| ![The camera reading a QR code inside the glowing frame, saying the code is a web address and not a setup address](screenshots/website/tools-codes-camera-dark.png) | ![The camera view on a phone in the dark theme](screenshots/website/phone-codes-camera-dark.png) |
| ![The Types tab: the sample print job as a tree with its layer height selected, and the TypeScript it makes](screenshots/website/tools-types-dark.png) | ![Split view in the light theme, tree beside the JSON text, writing Rust with serde](screenshots/website/tools-types-split-light.png) |
| ![The shape lock flagging layer height turned from a number into text, with Change it back, and the Python it makes](screenshots/website/tools-types-lock-dark.png) | ![A GraphQL source read into Kotlin data classes](screenshots/website/tools-types-graphql-light.png) |
| ![Go types made from the selected plate only](screenshots/website/tools-types-node-dark.png) | ![The table view of the plates on a phone in the dark theme](screenshots/website/phone-types-table-dark.png) |
| ![The Draw tab: a ring, an arrow, a brush loop, neon, a highlighter and pencil drawn on an opened picture](screenshots/website/tools-draw-dark.png) | ![The pens arranged as a disc in the light theme, with SVG export picked](screenshots/website/tools-draw-disc-light.png) |
| ![Clear every stroke asks for two keys and a full slide](screenshots/website/tools-draw-clear-dark.png) | ![The pens, colours and board on a phone in the dark theme](screenshots/website/phone-draw-dark.png) |
| ![The Web app tab: elements, layers, a live preview of a print farm page with printer cards and a queue table, and Make version](screenshots/website/tools-webapp-dark.png) | ![The phone-width preview with the Element menu open and its keys, in the light theme](screenshots/website/tools-webapp-phone-menu-light.png) |
| ![Version 1 is ready: the ZIP's files, with Docker run steps](screenshots/website/tools-webapp-done-dark.png) | ![The live preview and Make version on a phone in the dark theme](screenshots/website/phone-webapp-dark.png) |
| ![Settings: a name of your own, with earlier names, and Action sounds with a volume and a button for each sound, in the dark theme](screenshots/website/settings-name-sounds-dark.png) | ![A words file held over the Home page: the glass panel that takes it](screenshots/website/words-drop-light.png) |
| ![A name of your own on a phone in the light theme](screenshots/website/phone-settings-name-light.png) | ![A notice that names a setting, with its switch and Save right in it](screenshots/website/quick-fix-toast-light.png) |
| ![A schedule rule that checks itself while typing: how long it runs, and dates the wrong way round](screenshots/website/settings-guided-rule-dark.png) | ![School mode's PIN and its repeat checked while typing, on a phone](screenshots/website/phone-guided-pin-light.png) |
| ![The web app's data folder field with the drop spot beside it](screenshots/website/tools-webapp-path-light.png) | ![The setup guide offered on a first visit, in the dark theme](screenshots/website/setup-invite-dark.png) |
| ![Setup step 2, Choose a look: theme, accent colour and text size, with a sample panel](screenshots/website/setup-look-light.png) | ![Setup finished: every choice listed, with All settings and Close](screenshots/website/setup-done-dark.png) |
| ![Setup step 1, Pick a language, on a phone](screenshots/website/phone-setup-language-light.png) | ![The Setup guide on Settings, paused at step 3 with Pick up at step 3](screenshots/website/settings-setup-guide-light.png) |
| ![Page tabs on top: a pinned Home tab, a violet group named Make things with two tabs, and two loose tabs](screenshots/website/tabs-group-dark.png) | ![A tab's own menu: pin, move, groups and close](screenshots/website/tabs-menu-light.png) |
| ![Page tabs docked to the left edge as a column](screenshots/website/tabs-left-light.png) | ![The Page tabs section on Settings, with the strip docked to the bottom](screenshots/website/settings-tabs-light.png) |
| ![Page tabs on a phone, always on top](screenshots/website/phone-tabs-dark.png) | ![The drumroll on the Download page: the drum shaking and the bar filling](screenshots/website/download-drumroll-rolling-dark.png) |
| ![The drumroll's reveal: the account with GitHub Actions turned off](screenshots/website/download-drumroll-reveal-light.png) | ![The drumroll's reveal on a phone](screenshots/website/phone-download-drumroll-dark.png) |

</details>

<details>
<summary>Phone, 390 x 844</summary>

| | | |
| --- | --- | --- |
| ![Home on a phone in the dark theme, with the bottom bar](screenshots/website/phone-home-dark.png) | ![Home on a phone in the light theme](screenshots/website/phone-home-light.png) | ![The Roadmap page on a phone](screenshots/website/phone-roadmap-dark.png) |
| ![The Download page on a phone](screenshots/website/phone-download-dark.png) | ![The More sheet on a phone, with the rest of the pages](screenshots/website/phone-more-dark.png) | ![The Features page on a phone, with the count first and the groups below](screenshots/website/phone-features-dark.png) |
| ![A feature article on a phone in the light theme](screenshots/website/phone-feature-article-light.png) | ![The Tools page on a phone with text typed for Base64](screenshots/website/phone-tools-dark.png) | ![One-time codes on a phone in the light theme with the test account](screenshots/website/phone-codes-light.png) |
| ![The Changes page on a phone](screenshots/website/phone-changes-dark.png) | ![The Reset slide on a phone in the light theme, both keys turned and the slide at 72 percent](screenshots/website/phone-two-key-light.png) | |
| ![The language settings on a phone with both languages on](screenshots/website/phone-settings-language-dark.png) | ![Home on a phone in Cantonese, light theme](screenshots/website/phone-home-cantonese-light.png) | ![The Activity page on a phone](screenshots/website/phone-activity-dark.png) |
| ![The menu of a part on a phone, opened as a sheet from the bottom](screenshots/website/phone-controls-menu-dark.png)  | ![The file converter on a phone](screenshots/website/phone-converter-dark.png) | ![Adding a one-time code account on a phone, with the QR code of its setup address](screenshots/website/phone-codes-check-dark.png) |

</details>

<details>
<summary>Narrow phone, 320 x 640</summary>

| | | |
| --- | --- | --- |
| ![Home at 320 pixels wide](screenshots/website/narrow-home-dark.png) | ![The Screens page at 320 pixels wide](screenshots/website/narrow-screens-dark.png) | ![The Settings page at 320 pixels wide in the light theme](screenshots/website/narrow-settings-light.png) |
| ![The Features page at 320 pixels wide](screenshots/website/narrow-features-dark.png) | ![The Tools page at 320 pixels wide in the light theme](screenshots/website/narrow-tools-light.png) | ![The Changes page at 320 pixels wide in the light theme](screenshots/website/narrow-changes-light.png) |
| ![The Reset keys at 320 pixels wide with one key turned](screenshots/website/narrow-two-key-dark.png) | | |
| ![Home at 320 pixels wide with both languages](screenshots/website/narrow-home-both-languages-dark.png) | ![Schedules at 320 pixels wide in the light theme](screenshots/website/narrow-settings-schedule-light.png) | ![The Activity page at 320 pixels wide in the light theme](screenshots/website/narrow-activity-light.png) |
| ![The colour translator at 320 pixels wide in the light theme](screenshots/website/narrow-tools-colour-light.png)  | ![The file converter at 320 pixels wide in the light theme](screenshots/website/narrow-converter-light.png) | |

</details>

## Other earlier views

The remaining historical views and their original descriptions are available in the [screen inventory](../site/src/screens.json) and [screenshot folder](screenshots/). See the [current desktop views](../README.md) and [source records](capture-inventory.json).
