# Website

The project website, published on GitHub Pages at
<https://ding-ding-projects.github.io/bambu-studio-glass-desktop/>.

It is a website about the app. It does not run the app, and nothing on it stands in for the app's own windows.

## How it is made

`build.mjs` reads the repository and writes plain pages into `site/dist`:

| Page | Built from |
| --- | --- |
| Home | `README.md`, `ROADMAP.md`, `docs/move-map.md`, and the lead picture named in `site/src/screens.json` |
| Screens | every picture in `docs/screenshots`, `docs/screenshots/door-monitor` and `docs/screenshots/door-monitor/assistant` (not the website's own pictures); `site/src/screens.json` gives titles, alt text and order |
| Roadmap | `ROADMAP.md` |
| Move map | the stage table in `docs/move-map.md` |
| Docs | the articles in `docs/`, `tools/build-assistant/README.md` and `door-monitor/README.md` |
| Features | `site/src/features.json`: 139 features in 13 groups, each with a state, plus one article page per feature under `features/` |
| Tools | `site/src/tools.js`: Base64 for text and files, and one-time codes; `site/src/controls.js`: the colour translator. Everything runs in the browser and nothing is kept |
| Download | the newest GitHub release, checked by `release.mjs`, with what changed in it |
| Changes | every app release, newest first, with its code name, date, build time, the commit it was built from and the commits since the release before it, read from GitHub when the page is built |
| Activity | the notification centre behind the bell, the history of every change to what the site saves with Restore, export in nine formats and import back, and select many; clearing and pruning ask for the two keys |
| Settings | theme, accent colour (or your own, with the colour picker), motion, glass and text size, the logo, and the parts you restyled, locked or folded, kept in the browser; Reset asks for two keys and a full slide, with nothing to type |
| Every page | `site/src/controls.js`: the menu on every part (right-click, long press, Shift+F10), restyling one part, folding filters and panels, locks with a PIN, password or one-time code, and info buttons on Settings rows |
| Page not found | `404.html` |

The look follows the boards in [`design/website`](../design/website/README.md).

Rules the build holds itself to:

- No package is installed. The build is plain Node.js.
- Nothing loads from another site: no hosted fonts, scripts, styles or statistics. The build fails if a page tries to. Inter and Manrope ship in `site/fonts` with their licences.
- Every button and every link that looks like a button carries an icon. The icons are Material Symbols Rounded (weight 400, Apache-2.0), kept as plain paths in `site/src/icons.json`; `site/src/icons.source.json` says which symbol each short name stands for, and the licence ships with the build as `LICENSE-material-symbols.txt`. The build fails if a page or the script asks for an icon that is not in the file.
- The download button appears only when the newest release passes every check in `release.mjs`: it is published, the installer is fully uploaded, `SHA256SUMS.txt` lists it, the link points at that exact release, and GitHub's own hash of the file matches. Otherwise the page says "no release" or "check failed" and gives the reason. Only app releases count (tags that start with `v` and a digit, such as `v0.1.0-ci.15`), so another release in the repository, such as an engine package, never hides the button.
- Every page shows the app version, when the page was built (Eastern time on a 24-hour clock, with seconds and EST or EDT) and the commit. Every other time the website shows is Eastern time too, and each roadmap item shows when it was ticked or added, read from git (the Pages job checks out the full history for this).
- Every picture in `docs/screenshots` is shown. One that `site/src/screens.json` does not list still appears, after the listed ones, with a title made from its file name, so a new capture never breaks the build. Add it to `screens.json` to give it a proper title and alt text. A listed picture that is gone is skipped.
- Every feature that has a design board in `design/screen-map/features-*` is on the Features page with an article of its own. A feature that has no board yet carries a `noBoard` sentence saying so, and the build stops if such a feature later gets a board. The build stops, naming the feature, if the list and the boards disagree, if an entry has no title, summary or note, or if one marked "Works here" does not say how it was checked. A feature is never taken off the list.
- A feature's state says what this website does, never what the app does: "Works here", "Partly here", "Article only" (the website only describes it) or "Not built yet" (it is meant to work on the website and does not yet).
- Every search field has a pattern builder for regular expressions, and every drop-down list is the house list with its own filter field.
- Motion follows the device's reduced-motion setting unless the visitor chooses otherwise in Settings. Reduced keeps short fades only; Off stops every animation.
- Without JavaScript every page still reads in full: lists are unfiltered, and the search, the settings and the pattern builder are hidden. The Tools page says that its tools need JavaScript.
- The tools keep nothing: no secret, text or file is written to the browser's storage, and a test fails if `tools.js` names a storage API. The sums are tested against published values (RFC 4648, RFC 4226, RFC 6238) and SHA-256 against Node's own.

## Changing a feature's state

Edit its entry in `site/src/features.json`: `state` is `here`, `part`, `article` or `todo`; `site` says in a sentence or two what the website does for it; `link` names the page where it can be tried; `checked` says how it was checked and is required for `here`. `set`, `wrong` and `privacy` add the article's settings, "when something goes wrong" and privacy sections. Change a state to `here` only after the feature was tried on the built pages.

## Commands

```
node site/fetch-release.mjs      # optional: checks the newest release and reads the release history
node site/build.mjs              # writes site/dist
node site/serve.mjs 4173         # http://127.0.0.1:4173/bambu-studio-glass-desktop/
node --test site/tests/*.test.mjs
```

Without `fetch-release.mjs` the Download page says the check did not run and shows no button, and the Changes page has no releases. `SITE_RELEASES_FILE`, `SITE_SUMS_FILE` and `SITE_COMMITS_FILE` point it at saved copies of GitHub's answers instead, for a build with no network.

## Publishing

`.github/workflows/pages.yml` builds and publishes on every push to `main`, and again after each Release run so that the Download page checks the newest release. The repository's Pages source has to be "GitHub Actions".

## Screen captures of the website

`capture.cjs` opens the built pages in the desktop runtime that the app already installs and saves what the window shows, at 1440 x 900, 390 x 844 and 320 x 640, in the dark and the light theme. The pictures are in `docs/screenshots/website`. To retake them:

```
node site/build.mjs
node site/serve.mjs 4173 &
xvfb-run -a -s "-screen 0 1600x1200x24" app/node_modules/electron/dist/electron --no-sandbox site/capture.cjs http://127.0.0.1:4173 docs/screenshots/website
```

Settings for language, words file, School mode, narrator, schedule, focus modes and the dim sum surprise are in `src/prefs.js`; the checks that must stay strict (words file limits, schedule rules) are in `src/prefs-core.js` and tested in `tests/prefs.test.mjs`. The build writes `words.js` with the Cantonese strings and the dim sum dishes. `fetch-dimsum.mjs` keeps up to eight dish photos in `.cache/dimsum`, only from the public catalogue's release files (`PHOTO` in `release.mjs`); with none, a dish shows by name. Each capture starts with empty storage, and the script records console errors.

On a machine with a screen, leave out `xvfb-run`. The script also prints, for each picture, whether the page scrolls sideways and whether any label is cut off.

## Not done

- Of the 139 listed features, 106 work on the website, 33 work in part, 0 are described only and none is left unbuilt (the Features page keeps the live count). The Tools page has Base64 with a history, Undo and JSON or ZIP export, a file converter that works in this browser (PDF, audio and video, 7z and fonts stay listed in grey as not bundled), one-time codes and a colour translator; one-time code accounts can be kept in this browser sealed with a passphrase, and a setup QR code can be read from a picture or the camera by the website's own reader (`src/qr-read.js`). The Types tab (`src/types-core.js`) edits JSON and writes types in nine languages, and the Draw tab (`src/draw-core.js`) draws on pictures or a blank board with pens, shapes and an eraser. The Web app tab (`src/webapp-core.js`) builds a page from eight elements with a live preview at three widths and saves it as a ZIP project with a Dockerfile and a Compose file; the made site's own script (`src/webapp-app.js`) is kept as text in the page and never runs on the website. Export and select many work on the Activity page and on the Features, Screens, Changes and Roadmap lists (`src/lists.js`), and encrypted 7z export is not built.
- The Cantonese covers about 970 strings and 34 patterns (`src/yue.json`), about 91 in 100 words shown across the built pages; article bodies and long paragraphs stay in English, and no speaker has reviewed it. The playful levels change messages and notices only.
- A capture that `site/src/screens.json` does not list gets a plain title and plain alt text made from its file name until someone describes it there.
- Without JavaScript the website stays in the dark theme.
- The pages were looked at in one browser engine (Chromium, through the desktop runtime). Firefox and Safari were not tried.
