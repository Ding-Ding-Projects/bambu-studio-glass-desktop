# Build assistant

A small Windows app that runs the repository's own `build.bat` and
`build-installer.bat` and shows their output. It adds no build logic of its
own: every button runs one of those scripts with fixed flags.

| Button | Runs |
| --- | --- |
| Build | `build.bat /s` |
| Build and run | `build.bat /s /run` |
| Build installer | `build-installer.bat /s` (adds `--no-publish` when the box is off) |

Stop ends the whole process tree. Copy log copies the output, and Open output
folder opens `app\dist`.

![Build assistant, dark](../../docs/screenshots/build-assistant-dark.png)

## The window

The window uses the same glass interface kit as the desktop app: a floating
title bar, a side panel with the source folder, the tools and the three build
buttons, and the log on the right.

- Build is the important button, so it carries the shiny highlight. Stop is a
  danger button and never shines; it turns solid red while a build runs.
- The strip above the log shows the steps of the build as the scripts print
  them (`== Step name`), with the time each one took. It shows nothing the
  scripts did not print. A line that starts with `FAILED:` marks the step red
  and is repeated in a notice.
- The button in the title bar switches between the system theme, dark and
  light, and the choice is kept for next time.
- Motion is off when the system asks for reduced motion.

![A build running](../../docs/screenshots/build-assistant-running.png)

![A build that stopped](../../docs/screenshots/build-assistant-failed.png)

The kit files in `ui/kit/` are copies of `app/ui/kit.css`, `app/ui/kit.js`,
`app/ui/lib/match.js` and the fonts, because the build assistant is packaged
by itself. After changing any of those in the app, run
`node scripts/sync-kit.cjs` from the repository root; `npm test` here fails
while a copy is out of date.

The pictures are taken from the real window by
`tools/screenshots/build-assistant.cjs`, which stands in for the build scripts
with a process that only prints, so nothing is built:

```
cd tools/build-assistant
xvfb-run -a node_modules/.bin/electron --no-sandbox ../screenshots/build-assistant.cjs ../../docs/screenshots
```

## Building with no checkout

The packaged exe carries the full source of the commit it was built from in
`resources/source`, with a SHA-256 for every file in `source-manifest.json`.
When no checkout is found next to the exe, "Use the source built into this
app" copies those files to `%LOCALAPPDATA%\BambuStudioGlass\source\<commit>`,
checks every file against its hash, writes `SOURCE_COMMIT`, and builds there.
A copy that no longer matches is replaced. Publishing a release still needs a
real git checkout, so installers built from the bundled source are built only.

## Developing

```
npm ci
npm test
npm start
npm run dist
```

`npm run dist` first runs `scripts/bundle-source.cjs`, which copies the
committed bytes of every tracked file (not the working copy) and refuses to
run on uncommitted changes unless given `--allow-dirty`. The exe is unsigned.
