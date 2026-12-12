# Website

The project website, published on GitHub Pages at
<https://ding-ding-projects.github.io/bambu-studio-glass-desktop/>.

It is a website about the app. It does not run the app, and nothing on it stands in for the app's own windows.

## How it is made

`build.mjs` reads the repository and writes plain pages into `site/dist`:

| Page | Built from |
| --- | --- |
| Home | `README.md`, `ROADMAP.md`, `docs/move-map.md`, and the lead picture named in `site/src/screens.json` |
| Screens | every picture in `docs/screenshots`; `site/src/screens.json` gives titles, alt text and order |
| Roadmap | `ROADMAP.md` |
| Move map | the stage table in `docs/move-map.md` |
| Docs | the articles in `docs/` and `tools/build-assistant/README.md` |
| Download | the newest GitHub release, checked by `release.mjs` |
| Settings | theme, accent colour, motion, glass and text size, kept in the browser |
| Page not found | `404.html` |

The look follows the boards in [`design/website`](../design/website/README.md).

Rules the build holds itself to:

- No package is installed. The build is plain Node.js.
- Nothing loads from another site: no hosted fonts, scripts, styles or statistics. The build fails if a page tries to. Inter and Manrope ship in `site/fonts` with their licences.
- Every button and every link that looks like a button carries an icon. The icons are Material Symbols Rounded (weight 400, Apache-2.0), kept as plain paths in `site/src/icons.json`; `site/src/icons.source.json` says which symbol each short name stands for, and the licence ships with the build as `LICENSE-material-symbols.txt`. The build fails if a page or the script asks for an icon that is not in the file.
- The download button appears only when the newest release passes every check in `release.mjs`: it is published, the installer is fully uploaded, `SHA256SUMS.txt` lists it, the link points at that exact release, and GitHub's own hash of the file matches. Otherwise the page says "no release" or "check failed" and gives the reason. Only app releases count (tags that start with `v` and a digit, such as `v0.1.0-ci.15`), so another release in the repository, such as an engine package, never hides the button.
- Every page shows the app version, when the page was built (UTC, with seconds) and the commit.
- Every picture in `docs/screenshots` is shown. One that `site/src/screens.json` does not list still appears, after the listed ones, with a title made from its file name, so a new capture never breaks the build. Add it to `screens.json` to give it a proper title and alt text. A listed picture that is gone is skipped.
- Every search field has a pattern builder for regular expressions, and every drop-down list is the house list with its own filter field.
- Motion follows the device's reduced-motion setting unless the visitor chooses otherwise in Settings. Reduced keeps short fades only; Off stops every animation.
- Without JavaScript every page still reads in full: lists are unfiltered, and the search, the settings and the pattern builder are hidden.

## Commands

```
node site/fetch-release.mjs      # optional: checks the newest release
node site/build.mjs              # writes site/dist
node site/serve.mjs 4173         # http://127.0.0.1:4173/bambu-studio-glass-desktop/
node --test site/tests/*.test.mjs
```

Without `fetch-release.mjs` the Download page says the check did not run and shows no button.

## Publishing

`.github/workflows/pages.yml` builds and publishes on every push to `main`, and again after each Release run so that the Download page checks the newest release. The repository's Pages source has to be "GitHub Actions".

## Screen captures of the website

`capture.cjs` opens the built pages in the desktop runtime that the app already installs and saves what the window shows, at 1440 x 900, 390 x 844 and 320 x 640, in the dark and the light theme. The pictures are in `docs/screenshots/website`. To retake them:

```
node site/build.mjs
node site/serve.mjs 4173 &
xvfb-run -a -s "-screen 0 1600x1200x24" app/node_modules/electron/dist/electron --no-sandbox site/capture.cjs http://127.0.0.1:4173 docs/screenshots/website
```

On a machine with a screen, leave out `xvfb-run`. The script also prints, for each picture, whether the page scrolls sideways and whether any label is cut off.

## Not done

- The website does not carry every required feature of the app's own catalogue (right-click menus, the appearance editor and the rest belong to the app).
- A capture that `site/src/screens.json` does not list gets a plain title and plain alt text made from its file name until someone describes it there.
- Without JavaScript the website stays in the dark theme.
- The pages were looked at in one browser engine (Chromium, through the desktop runtime). Firefox and Safari were not tried.
