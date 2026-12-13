<!-- Made from the repository by site/wiki.mjs. Change the file it is made from, then run the script. -->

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

![Build assistant, dark](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/build-assistant-dark.png)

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

![A build running](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/build-assistant-running.png)

![A build that stopped](https://raw.githubusercontent.com/Ding-Ding-Projects/bambu-studio-glass-desktop/main/docs/screenshots/build-assistant-failed.png)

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

The packaged exe carries the full source of the commit it was built from, so
building is one click: open the exe and press Build. Nothing is cloned or
downloaded to get the source.

- The source is one archive, `resources/source/source.pack`: the committed
  bytes of the same files as the deployment tool, including both assistants.
  The two tools honor `export-ignore` and exclude local configuration, private
  keys and credentials. Next to the compressed archive,
  `source-manifest.json` gives the archive's SHA-256 and every file's path,
  size and SHA-256, and `SOURCE_COMMIT` gives the commit. One file instead of
  hundreds keeps the portable exe quick to start, because it unpacks its
  resources each time it starts.
- When no checkout is found next to the exe, the assistant checks the archive,
  unpacks it to `%LOCALAPPDATA%\BambuStudioGlass\source\<commit>`, checks every
  file against its hash, writes `SOURCE_COMMIT` and builds there. "Use the
  source built into this app" does the same after another folder was chosen.
  A copy with matching files and revision is reused. A changed copy stays in
  a sibling folder named `<commit>.previous-<id>`. The build reads the exact
  revision from the unpacked source even if another checkout surrounds it.
- Each release names the assistant after the app's version
  (`BambuStudio-Glass-Build-Assistant-<version>.exe`), and the release run
  checks that the archive is inside and is that commit.
- The build tools (Node.js, CMake, the GitHub CLI, the C++ compiler), the app's
  npm packages and the prebuilt slicer are still downloaded on the first build
  and checked against pinned hashes; they are not source and are not carried.

Publishing a release still needs a real git checkout, so installers built from
the bundled source are built only.

## Developing

```
npm ci
npm test
npm start
npm run dist
```

`npm run dist` first runs `scripts/bundle-source.cjs`, which packs the
committed bytes of every tracked file (not the working copy) into
`source-bundle/source.pack` and refuses to run on uncommitted changes unless
given `--allow-dirty`. `BA_CHECK_BUNDLE=1 npm test` then unpacks that archive
into a scratch folder and checks every file. The exe is unsigned.
